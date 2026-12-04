// "Ask RailIndia": a chat assistant powered by the platform's built-in LLM.
//
// The whole conversation loop runs here on the server: the model asks for timetable facts
// through tools, this module answers them straight from the in-memory network, and the
// browser receives server-sent events (text deltas, tool activity and map actions).
// Visitors need no API key of their own.

const net = require('./network');

// Override with RAILINDIA_CHAT_MODEL; the platform catalog changes and may alias retired IDs.
const MODEL = process.env.RAILINDIA_CHAT_MODEL || 'claude-sonnet-4-6';
const MAX_TOKENS = 4000;
const MAX_ROUNDS = 6;          // model turns per question, tool rounds included
const MAX_HISTORY = 24;        // messages of context kept from the browser

const fmt = (min) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;
const clock = (min) => {
  const day = Math.floor(min / 1440), m = min % 1440;
  const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return day ? `${t} (+${day} day${day > 1 ? 's' : ''})` : t;
};
// Date and time `min` minutes after midnight starting `dateIso`, e.g. "Fri, 27 Nov, 16:55".
const when = (min, dateIso) => new Date(Date.parse(`${dateIso}T00:00:00Z`) + min * 60000)
  .toLocaleString('en-GB', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });

const todayIso = () => net.dayToIso(net.todayIndia());

function systemPrompt(lang) {
  const today = todayIso();
  const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long' });
  return `You are the assistant inside RailIndia, a map of Indian Railways travel times.
Help people plan train travel in India: fastest journeys, direct trains, and how far they can get in a given time.

Data and tools:
- Use the tools for any timetable fact. Never invent train numbers, names or times; if the tools don't have it, say so.
- Station codes are needed for most tools. Resolve every place name with find_stations first, and if a city has several stations, pick the main one or ask.
- The timetable is a community feed (not official Indian Railways data). It includes each train's running days, but tell people to confirm timings, fares, seat availability and live status on IRCTC or NTES before travelling.
- direct_trains and fastest_journey take an optional travel date (YYYY-MM-DD; default today). Today in India is ${today} (${weekday}); work out dates like "next Friday" from it.
- fastest_journey includes waiting for connections (at least 30 minutes to change). reachable_within uses a quicker estimate that ignores waiting time, so its times are optimistic.
- fastest_journey and reachable_within also update the map the person is looking at; mention that the route or area is now on the map.

${lang === 'hi' ? `Language: the visitor is reading RailIndia in Hindi. Write every answer in Hindi (Devanagari), keeping train numbers, station codes and 24-hour times as they are. Station names may stay in their usual English form.` : 'Language: answer in English.'}

Style: be brief and concrete. Use 24-hour times like 16:55, durations like 15h 40m, and short bullet lists. Do not use tables or headings.
General questions about Indian trains are fine to answer from your own knowledge; say when an answer is general knowledge rather than from the timetable.`;
}

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'find_stations',
      description: 'Search stations by name or code. Returns up to 8 matches with their codes. Use this to turn place names into station codes.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Station or city name, or a station code, e.g. "Mumbai" or "NDLS".' } },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'direct_trains',
      description: 'List trains that stop at both stations in that order (no change needed), with departure and arrival clock times and the days each runs. Trains running on the travel date come first.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Starting station code.' },
          to: { type: 'string', description: 'Destination station code.' },
          date: { type: 'string', description: 'Travel date as YYYY-MM-DD. Optional; defaults to today.' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fastest_journey',
      description: 'Find the shortest real journey leaving on the travel date, using only trains that run on those days, including changes and waiting time, and show it on the map.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Starting station code.' },
          to: { type: 'string', description: 'Destination station code.' },
          date: { type: 'string', description: 'Travel date as YYYY-MM-DD. Optional; defaults to today.' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reachable_within',
      description: 'Count the stations reachable from a station within some hours and list the farthest of them; also shows that area on the map. Times ignore waiting for connections, so they are optimistic.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Starting station code.' },
          hours: { type: 'number', description: 'Time limit in hours, 1 to 36.' },
        },
        required: ['from', 'hours'],
        additionalProperties: false,
      },
    },
  },
];

const TOOL_LABELS = {
  find_stations: (i) => `Searching stations for “${i.query}”`,
  direct_trains: (i) => `Looking up direct trains ${i.from} → ${i.to}${i.date ? ` on ${i.date}` : ''}`,
  fastest_journey: (i) => `Finding the fastest journey ${i.from} → ${i.to}${i.date ? ` on ${i.date}` : ''}`,
  reachable_within: (i) => `Mapping where you can reach from ${i.from} in ${i.hours}h`,
};

// Turn a station code given by the model into an index, or explain what went wrong.
function stationIndex(code) {
  const c = String(code || '').trim().toUpperCase();
  const idx = net.codeToIdx.get(c);
  if (idx === undefined) throw new Error(`unknown station code "${code}"; use find_stations first`);
  return idx;
}

function travelDay(date) {
  if (!date) return net.todayIndia();
  const day = net.parseDate(date);
  if (day === null) throw new Error('date must be a real date as YYYY-MM-DD');
  return day;
}

// Each tool returns { result, action? }: `result` goes back to the model, `action` to the map.
const runners = {
  find_stations({ query }) {
    if (typeof query !== 'string' || !query.trim()) throw new Error('query is required');
    return {
      result: {
        matches: net.findStations(query).slice(0, 8)
          .map((i) => ({ code: net.stations[i][0], name: net.stations[i][1] })),
      },
    };
  },

  direct_trains({ from, to, date }) {
    const a = stationIndex(from), b = stationIndex(to);
    if (a === b) throw new Error('starting and destination stations must be different');
    const day = travelDay(date);
    const trains = net.directTrains(a, b, day);
    return {
      result: {
        date: net.dayToIso(day),
        running_on_date: trains.filter((t) => t.runsOnDate).length,
        count: trains.length,
        trains: trains.slice(0, 15).map((t) => ({
          train: t.train, name: t.name, departs: clock(t.departs), arrives: clock(t.arrives),
          duration: fmt(t.minutes), runs: t.runs, runs_on_date: t.runsOnDate,
        })),
      },
    };
  },

  fastest_journey({ from, to, date }) {
    const a = stationIndex(from), b = stationIndex(to);
    if (a === b) throw new Error('starting and destination stations must be different');
    const day = travelDay(date);
    const j = net.journey(a, b, day);
    if (!j) throw new Error(`no train journey within ${net.JOURNEY_MAX_MIN / 1440} days`);
    return {
      action: {
        type: 'journey',
        from: net.stations[a][0], to: net.stations[b][0], date: net.dayToIso(day),
      },
      result: {
        date: j.date,
        leaves_on_date: j.leavesOnDate,
        total: fmt(j.minutes),
        changes: j.legs.length - 1,
        legs: j.legs.map((l, n) => ({
          train: l.train, name: l.name, runs: l.runs,
          from: `${l.stops[0].name} (${l.stops[0].code})`, departs: when(l.departs, j.date),
          to: `${l.stops.at(-1).name} (${l.stops.at(-1).code})`, arrives: when(l.arrives, j.date),
          ride: fmt(l.arrives - l.departs),
          ...(n > 0 ? { wait_before: fmt(l.departs - j.legs[n - 1].arrives) } : {}),
        })),
        ...(j.leavesOnDate ? {} : { note: 'No journey leaves on the requested date; this is the next one.' }),
      },
    };
  },

  reachable_within({ from, hours }) {
    const a = stationIndex(from);
    if (typeof hours !== 'number' || !Number.isFinite(hours)) throw new Error('hours must be a number');
    const h = Math.max(1, Math.min(36, Math.round(hours)));
    const times = net.cachedSearch(a).best;
    const within = [];
    times.forEach((t, i) => { if (t > 0 && t <= h * 60) within.push(i); });
    within.sort((x, y) => times[y] - times[x]);
    return {
      action: { type: 'reach', from: net.stations[a][0], hours: h },
      result: {
        hours: h,
        reachable_stations: within.length,
        farthest: within.slice(0, 25).map((i) => ({
          code: net.stations[i][0], name: net.stations[i][1], time: fmt(times[i]),
        })),
        note: 'Estimate: fastest ride per leg plus 30 min per change, waiting for connections not counted.',
      },
    };
  },
};

// ---- Server-sent events ----
function sse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  return (event, data) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

// One streamed model turn. Forwards text deltas through `send` and returns the
// assistant message (text plus any tool calls the model asked for).
async function modelTurn(messages, send, signal) {
  const body = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    stream: true,
    messages,
    tools: TOOLS,
    tool_choice: 'auto',
  };
  const res = await fetch(`${process.env.MANUS_API_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.MANUS_API_KEY}`,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let message = `the assistant service returned ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) message = parsed.error.message;
    } catch { /* keep the status message */ }
    throw new Error(message);
  }

  let text = '';
  const calls = [];   // [{ id, name, args }] assembled from the streamed deltas
  let current = null; // the call whose arguments are streaming now
  let finish = null;
  let buffer = '';

  const handleChunk = (payload) => {
    if (payload === '[DONE]') return;
    let chunk;
    try { chunk = JSON.parse(payload); } catch { return; }
    if (chunk.error) throw new Error(chunk.error.message || 'the assistant service failed');
    const choice = chunk.choices && chunk.choices[0];
    if (!choice) return;
    if (choice.finish_reason) finish = choice.finish_reason;
    const delta = choice.delta || {};
    if (typeof delta.content === 'string' && delta.content) {
      text += delta.content;
      send('delta', { text: delta.content });
    }
    // A fresh `id` starts a new call. Parallel calls can repeat `index`, so the id, not the
    // index, decides where the streamed name and argument fragments belong.
    for (const call of delta.tool_calls || []) {
      if (!current || (call.id && call.id !== current.id)) {
        current = { id: call.id || `call_${calls.length}`, name: '', args: '' };
        calls.push(current);
      }
      if (call.function?.name) current.name += call.function.name;
      if (call.function?.arguments) current.args += call.function.arguments;
    }
  };

  for await (const part of res.body) {
    buffer += Buffer.from(part).toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:')) handleChunk(line.slice(5).trim());
    }
  }

  return { text, calls: calls.filter(Boolean), finish };
}

// Run one tool call and report what happened to the browser.
function runTool(call, send) {
  let input = {};
  try {
    input = call.args ? JSON.parse(call.args) : {};
  } catch {
    send('activity', { label: `Could not read the input for ${call.name}`, status: 'failed' });
    return { content: 'INVALID_JSON: tool input was malformed; call the tool again with all required fields.' };
  }
  const label = (TOOL_LABELS[call.name] || (() => `Running ${call.name}`))(input);
  const runner = runners[call.name];
  if (!runner) {
    send('activity', { label, status: 'failed' });
    return { content: `unknown tool "${call.name}"` };
  }
  try {
    const { result, action } = runner(input);
    send('activity', { label, status: 'done' });
    if (action) send('action', action);
    return { content: JSON.stringify(result) };
  } catch (e) {
    send('activity', { label, status: 'failed' });
    return { content: `error: ${e.message}` };
  }
}

// Only plain user/assistant text comes from the browser; tool traffic stays on the server.
function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
}

// POST /api/chat  { messages: [{ role, content }] }  ->  text/event-stream
async function handleChat(req, res, payload) {
  const history = sanitizeHistory(payload && payload.messages);
  if (!history.length || history[history.length - 1].role !== 'user') {
    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    return res.end(JSON.stringify({ error: 'messages must end with a user message' }));
  }

  const send = sse(res);
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });

  const lang = payload && payload.lang === 'hi' ? 'hi' : 'en';
  const messages = [{ role: 'system', content: systemPrompt(lang) }, ...history];
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const turn = await modelTurn(messages, send, controller.signal);
      if (!turn.calls.length) {
        if (!turn.text.trim()) send('error', { message: 'The assistant returned an empty answer. Try asking again.' });
        break;
      }
      messages.push({
        role: 'assistant',
        content: turn.text || null,
        tool_calls: turn.calls.map((c) => ({
          id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' },
        })),
      });
      for (const call of turn.calls) {
        const { content } = runTool(call, send);
        messages.push({ role: 'tool', tool_call_id: call.id, content });
      }
      if (round === MAX_ROUNDS - 1) {
        send('error', { message: 'The assistant needed too many lookups for this question. Try a narrower one.' });
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') send('error', { message: e.message || 'Something went wrong.' });
  } finally {
    send('done', {});
    res.end();
  }
}

// The tool definitions and runners are shared with the MCP endpoint (lib/mcp.js), so the
// in-app assistant and outside AI clients get exactly the same answers.
module.exports = { handleChat, TOOLS, runners };
