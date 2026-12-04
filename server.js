// RailIndia: how far can you go by train from a station?
// Zero-dependency Node server. The timetable lives in lib/network.js
// (loaded from data/network.json.gz); the chat assistant lives in lib/chat.js.

const http = require('http');
const fs = require('fs');
const path = require('path');

const net = require('./lib/network');
const { handleChat } = require('./lib/chat');
const demand = require('./lib/demand');
const booking = require('./lib/booking');
const tsfm = require('./lib/tsfm');
const feedback = require('./lib/feedback');
const captcha = require('./lib/captcha');
const { handleMcp } = require('./lib/mcp');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_BODY = 256 * 1024;

const stationsBody = JSON.stringify({
  meta: { ...net.meta, trainCount: net.trains.length },
  stations: net.stations,
});
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Browsers revalidate everything so a redeploy with new data or code shows up at once;
// travel times are cached in memory on the server instead.
function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('request body too large')); req.destroy(); return; }
      parts.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); }
      catch { reject(new Error('body must be JSON')); }
    });
    req.on('error', reject);
  });
}

// Friendly URLs for the pages; everything else is looked up as a file.
const PAGES = {
  '/': 'index.html', '/map': 'map.html', '/insights': 'insights.html', '/compare': 'compare.html',
};

// Everything is served `no-cache`, so a browser must revalidate before reusing its copy. An
// ETag gives it something to revalidate against: unchanged files come back as a cheap 304, and
// a file changed by a deploy can never be served from a stale cache. Page scripts additionally
// import `/i18n.js?v=…`, so a browser that ignores revalidation still fetches new translations.
function serveStatic(req, res, pathname) {
  const file = path.join(PUBLIC, PAGES[pathname] || pathname);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, 'not found', 'text/plain');
  fs.stat(file, (statErr, stat) => {
    if (statErr || !stat.isFile()) return send(res, 404, 'not found', 'text/plain');
    const etag = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        ETag: etag,
      });
      res.end(data);
    });
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const station = (param) => net.codeToIdx.get((url.searchParams.get(param) || '').toUpperCase());

  if (url.pathname === '/health') return send(res, 200, '{"ok":true}');
  if (url.pathname === '/api/stations') return send(res, 200, stationsBody);

  // Model Context Protocol: the timetable tools and the booking model for outside AI clients.
  if (url.pathname === '/mcp' || url.pathname === '/mcp/') return handleMcp(req, res, readJsonBody);

  // Demand forecasting: five models over the same simulated history, scored against each other,
  // plus a language model used zero-shot as a time-series foundation model (/api/forecast/llm).
  if (url.pathname === '/api/forecast' || url.pathname === '/api/forecast/llm') {
    const from = station('from'), to = station('to');
    if (from === undefined || to === undefined) return send(res, 404, JSON.stringify({ error: 'unknown station code' }));
    if (from === to) return send(res, 400, JSON.stringify({ error: 'starting and destination stations must be different' }));
    const horizon = Math.max(7, Math.min(56, Number(url.searchParams.get('horizon')) || demand.HORIZON));
    if (url.pathname === '/api/forecast') return send(res, 200, JSON.stringify(demand.forecast(from, to, { horizon })));
    if (!tsfm.llmAvailable()) return send(res, 503, JSON.stringify({ available: false, error: 'language model not configured' }));
    try { return send(res, 200, JSON.stringify(await tsfm.llmForecast(from, to, { horizon }))); }
    catch (e) { return send(res, 502, JSON.stringify({ available: false, error: e.message })); }
  }

  // Will a waitlisted booking clear? Logistic regression, plus its own test report.
  if (url.pathname === '/api/booking') {
    const out = booking.predict({
      from: url.searchParams.get('from'), to: url.searchParams.get('to'),
      date: url.searchParams.get('date'),
      cls: (url.searchParams.get('class') || 'SL').toUpperCase(),
      quota: (url.searchParams.get('quota') || 'GNWL').toUpperCase(),
      waitlist: Number(url.searchParams.get('waitlist')) || 20,
      days: url.searchParams.get('days'),
    });
    return send(res, out.error ? 400 : 200, JSON.stringify(out));
  }
  if (url.pathname === '/api/booking/report') return send(res, 200, JSON.stringify(booking.report()));
  // Every model ever scored on the trajectory split, with what each one costs to run.
  if (url.pathname === '/api/compare') return send(res, 200, JSON.stringify(tsfm.cpuComparison()));
  // Chart-approach trajectories from the PNR Predict table: six forecasters, leave-one-series-out.
  if (url.pathname === '/api/booking/trajectory') {
    const withLlm = url.searchParams.get('llm') !== '0';
    return send(res, 200, JSON.stringify(await tsfm.trajectoryReport({ withLlm })));
  }

  if (url.pathname === '/api/times') {
    const from = station('from');
    if (from === undefined) return send(res, 404, JSON.stringify({ error: 'unknown station code' }));
    return send(res, 200, net.cachedSearch(from).timesBody);
  }

  if (url.pathname === '/api/direct' || url.pathname === '/api/journey') {
    const from = station('from'), to = station('to');
    if (from === undefined || to === undefined) return send(res, 404, JSON.stringify({ error: 'unknown station code' }));
    if (from === to) return send(res, 400, JSON.stringify({ error: 'starting and destination stations must be different' }));
    // Travel date, YYYY-MM-DD; defaults to today in India.
    const dateParam = url.searchParams.get('date');
    const day = dateParam ? net.parseDate(dateParam) : net.todayIndia();
    if (day === null) return send(res, 400, JSON.stringify({ error: 'date must be a real date as YYYY-MM-DD' }));
    if (url.pathname === '/api/direct') {
      return send(res, 200, JSON.stringify({ date: net.dayToIso(day), trains: net.directTrains(from, to, day) }));
    }
    const j = net.journey(from, to, day);
    if (!j) return send(res, 404, JSON.stringify({ error: `no train journey within ${net.JOURNEY_MAX_MIN / 1440} days` }));
    return send(res, 200, JSON.stringify(j));
  }

  if (url.pathname === '/api/chat') {
    if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'use POST' }));
    let payload;
    try { payload = await readJsonBody(req); }
    catch (e) { return send(res, 400, JSON.stringify({ error: e.message })); }
    return handleChat(req, res, payload);
  }

  // The suggestion box in the footer. POST leaves one; GET reads them back and exists only
  // when RAILINDIA_ADMIN_TOKEN is configured, so nothing is readable from the web by default.
  // A challenge from /api/feedback/challenge must be solved with each suggestion.
  if (url.pathname === '/api/feedback/challenge') return send(res, 200, JSON.stringify(captcha.issue()));

  if (url.pathname === '/api/feedback') {
    if (req.method === 'GET') {
      const token = process.env.RAILINDIA_ADMIN_TOKEN;
      if (!token) return send(res, 404, JSON.stringify({ error: 'not found' }));
      const given = req.headers['x-admin-token'] || url.searchParams.get('token') || '';
      if (given !== token) return send(res, 401, JSON.stringify({ error: 'bad token' }));
      const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 200));
      const items = await feedback.list({ limit });
      return send(res, 200, JSON.stringify({ count: items.length, items }));
    }
    if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'use POST' }));
    let payload;
    try { payload = await readJsonBody(req); }
    catch (e) { return send(res, 400, JSON.stringify({ error: e.message })); }
    const who = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    if (!feedback.allow(who)) return send(res, 429, JSON.stringify({ error: 'tooMany' }));
    const failed = captcha.verify(payload.captchaToken, payload.captchaAnswer);
    if (failed) return send(res, 400, JSON.stringify({ error: 'captcha', reason: failed }));
    const { error, record } = feedback.validate(payload);
    if (error) return send(res, 400, JSON.stringify({ error }));
    try {
      const stored = await feedback.add(record);
      return send(res, 200, JSON.stringify({ ok: true, seq: stored.seq }));
    } catch (e) {
      console.error('storing a suggestion failed:', e);
      return send(res, 502, JSON.stringify({ error: 'notStored' }));
    }
  }

  return serveStatic(req, res, url.pathname);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(`${req.method} ${req.url} failed:`, e);
    if (!res.headersSent) send(res, 500, JSON.stringify({ error: 'internal error' }));
    else res.end();
  });
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`listening on :${PORT} — ${net.stations.length} stations, ${net.trains.length} trains`);
  });
}

module.exports = { server, handle };
