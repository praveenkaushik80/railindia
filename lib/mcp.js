// RailIndia as an MCP server: the four timetable tools of the in-app assistant plus the
// booking-chance model, offered to outside AI clients (Claude, ChatGPT, Cursor, …) over the
// Model Context Protocol's Streamable HTTP transport.
//
// The transport is stateless. Every POST /mcp carries one JSON-RPC message (or a batch) and is
// answered with plain JSON; no session id is issued, and GET/DELETE /mcp answer 405 because the
// server never pushes messages of its own. Every tool is read-only and answers from memory.

const { TOOLS, runners } = require('./chat');
const booking = require('./booking');
const pkg = require('../package.json');

// Newest first; an older client gets its own version back if we know it.
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const RATE_LIMIT = Number(process.env.RAILINDIA_MCP_RPM) || 120;   // requests per minute per client
const RATE_WINDOW_MS = 60 * 1000;
const PUBLIC_URL = 'https://railindia-v4zcf6q9.manus.space';

const INSTRUCTIONS = `RailIndia answers questions about Indian Railways from a timetable of about 8,500 stations and 9,800 trains, and estimates waitlisted-ticket chances from 5,952 measured PNRs.
- Resolve place names with find_stations first; every other tool takes station codes such as NDLS or MMCT.
- Dates are YYYY-MM-DD and default to today in India.
- fastest_journey includes changes and waiting time. reachable_within ignores waiting, so its times are optimistic.
- booking_chance is a statistical estimate, not a guarantee; it says nothing about a specific PNR.
- RailIndia has no live seat availability, fares, PNR lookup or live running status, and cannot book. Do not offer to check those; point people to IRCTC or NTES instead.
- The timetable is a community feed, not official Indian Railways data. Tell people to confirm timings, fares and live status on IRCTC or NTES.`;

// ------------------------------------------------------------------ tools

const CLASSES = ['SL', '3A', '3E', '2A', '1A', 'CC', '2S'];
const QUOTAS = ['GNWL', 'RLWL', 'PQWL', 'TQWL', 'RQWL'];

const TITLES = {
  find_stations: 'Find stations',
  direct_trains: 'Direct trains between two stations',
  fastest_journey: 'Fastest journey, with changes',
  reachable_within: 'Stations reachable within some hours',
  booking_chance: 'Chance a waitlisted ticket confirms',
};

const bookingTool = {
  name: 'booking_chance',
  description: 'Estimate the chance that a waitlisted Indian Railways ticket ends up able to travel (confirmed or RAC) and the chance of a full berth, from a logistic model fitted on 5,952 measured PNRs. Give either the travel date or the days left before departure. Also returns the measured share for similar tickets, the waitlist number where the odds fall below 50%, and how the chance changes closer to departure.',
  inputSchema: {
    type: 'object',
    properties: {
      waitlist: { type: 'integer', minimum: 1, maximum: 300, description: 'Current waitlist number, e.g. 12 for WL 12.' },
      class: { type: 'string', enum: CLASSES, description: 'Travel class. Default SL.' },
      quota: { type: 'string', enum: QUOTAS, description: 'Waitlist type printed on the ticket. Default GNWL.' },
      date: { type: 'string', description: 'Travel date as YYYY-MM-DD. Use this or days_before_departure.' },
      days_before_departure: { type: 'number', minimum: 0, maximum: 120, description: 'Days left until the train leaves. Use this or date.' },
      from: { type: 'string', description: 'Optional starting station code, for route context only.' },
      to: { type: 'string', description: 'Optional destination station code, for route context only.' },
    },
    required: ['waitlist'],
    additionalProperties: false,
  },
};

const pct = (p) => Math.round(p * 1000) / 10;

function runBooking(args) {
  if (!Number.isFinite(Number(args.waitlist))) throw new Error('waitlist must be a number');
  const out = booking.predict({
    waitlist: Number(args.waitlist),
    cls: String(args.class || 'SL').toUpperCase(),
    quota: String(args.quota || 'GNWL').toUpperCase(),
    date: args.date,
    days: args.days_before_departure,
    from: args.from, to: args.to,
  });
  if (out.error) throw new Error(out.error);
  return {
    class: out.cls, quota: out.quota, waitlist: out.waitlist,
    date: out.date, days_before_departure: out.leadDays, booking_window: out.window,
    chance_to_travel_pct: pct(out.probability),
    chance_of_full_berth_pct: pct(out.berthProbability),
    verdict: out.band,
    has_rac: out.hasRac,
    measured_for_similar_tickets: out.observed && out.observed.enough ? {
      window: out.observed.window, waitlist_band: out.observed.band,
      could_travel_pct: out.observed.couldTravelPct, full_berth_pct: out.observed.berthPct,
      ci95_pct: out.observed.ci, passengers: out.observed.passengers,
    } : null,
    waitlist_where_odds_drop_below_half: out.breakeven,
    same_ticket_by_booking_window: out.overTime.map((w) => ({ window: w.window, chance_to_travel_pct: pct(w.probability) })),
    route: out.context,
    model: { cross_validated_auc: Math.round(out.model.auc * 1000) / 1000, measured_pnrs: out.model.observations },
    source: `${out.source.name} (${out.source.licence}), ${out.source.url}`,
    note: 'A statistical estimate for tickets like this one, not a prediction for a specific PNR.',
  };
}

// The timetable tools are the assistant's own, reshaped from OpenAI function format to MCP.
const TOOL_LIST = [
  ...TOOLS.map(({ function: f }) => ({ name: f.name, description: f.description, inputSchema: f.parameters })),
  bookingTool,
].map((t) => ({
  ...t,
  title: TITLES[t.name],
  annotations: { title: TITLES[t.name], readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}));

// The map links let a person open the answer the model just gave them.
function callTool(name, args, base) {
  if (name === 'booking_chance') return runBooking(args);
  const run = runners[name];
  if (!run) return null;
  const { result, action } = run(args);
  if (action && action.type === 'journey') result.map_url = `${base}/map#${action.from}/${action.to}/${action.date}`;
  if (action && action.type === 'reach') result.map_url = `${base}/map#${action.from}`;
  return result;
}

// ------------------------------------------------------------------ JSON-RPC

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });

function handleMessage(msg, base) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    // A response sent to us (we never ask the client anything) is simply ignored.
    if (msg && msg.jsonrpc === '2.0' && ('result' in msg || 'error' in msg)) return null;
    return rpcError(msg && msg.id, -32600, 'invalid JSON-RPC request');
  }
  const isNotification = !('id' in msg);
  if (isNotification) return null;   // notifications/initialized, notifications/cancelled, …
  const { id, method } = msg;
  const params = msg.params || {};

  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'railindia', title: 'RailIndia', version: pkg.version || '1.0.0', websiteUrl: PUBLIC_URL },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOL_LIST });
    case 'tools/call': {
      const name = params.name;
      if (!TOOL_LIST.some((t) => t.name === name)) return rpcError(id, -32602, `unknown tool "${name}"`);
      try {
        const out = callTool(name, params.arguments || {}, base);
        return rpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(out, null, 1) }],
          structuredContent: out,
          isError: false,
        });
      } catch (e) {
        // A bad argument is the model's to fix, so it comes back as a tool result, not a protocol error.
        return rpcResult(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
      }
    }
    case 'resources/list':
      return rpcResult(id, { resources: [] });
    case 'resources/templates/list':
      return rpcResult(id, { resourceTemplates: [] });
    case 'prompts/list':
      return rpcResult(id, { prompts: [] });
    default:
      return rpcError(id, -32601, `method not found: ${method}`);
  }
}

// ------------------------------------------------------------------ HTTP

const seen = new Map();
function allow(who) {
  const now = Date.now();
  const hits = (seen.get(who) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) { seen.set(who, hits); return false; }
  hits.push(now);
  seen.set(who, hits);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.some((t) => now - t < RATE_WINDOW_MS)) seen.delete(k);
  return true;
}

// Browsers send Origin; server-side clients (Claude's connector, Claude Code, SDKs) do not.
// A web page on another site must not be able to drive the endpoint through a visitor's browser.
function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const extra = (process.env.RAILINDIA_MCP_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || host === new URL(PUBLIC_URL).host || extra.includes(origin);
  } catch { return false; }
}

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!host) return PUBLIC_URL;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
    || (/^(localhost|127\.|\[::1\])/.test(host) ? 'http' : 'https');
  return `${proto}://${host}`;
}

function reply(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
    ...extraHeaders,
  });
  res.end(body === null ? undefined : JSON.stringify(body));
}

async function handleMcp(req, res, readJsonBody) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }
  if (!originAllowed(req)) return reply(res, 403, rpcError(null, -32000, 'origin not allowed'));
  if (req.method !== 'POST') {
    // No server-initiated stream and no sessions to end.
    return reply(res, 405, rpcError(null, -32000, 'method not allowed; POST JSON-RPC messages to /mcp'), { Allow: 'POST, OPTIONS' });
  }
  const who = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  if (!allow(who)) return reply(res, 429, rpcError(null, -32000, 'too many requests; try again in a minute'), { 'Retry-After': '60' });

  let payload;
  try { payload = await readJsonBody(req); }
  catch (e) { return reply(res, 400, rpcError(null, -32700, `parse error: ${e.message}`)); }

  const base = baseUrl(req);
  if (Array.isArray(payload)) {
    if (!payload.length) return reply(res, 400, rpcError(null, -32600, 'empty batch'));
    const out = payload.map((m) => handleMessage(m, base)).filter(Boolean);
    return out.length ? reply(res, 200, out) : reply(res, 202, null);
  }
  const out = handleMessage(payload, base);
  // Notifications and responses are acknowledged with 202 and no body.
  return out ? reply(res, 200, out) : reply(res, 202, null);
}

module.exports = { handleMcp, handleMessage, TOOL_LIST, PROTOCOL_VERSIONS };
