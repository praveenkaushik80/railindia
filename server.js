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

// Friendly URLs for the two pages; everything else is looked up as a file.
const PAGES = { '/': 'index.html', '/map': 'map.html', '/insights': 'insights.html' };

function serveStatic(res, pathname) {
  const file = path.join(PUBLIC, PAGES[pathname] || pathname);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, 'not found', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const station = (param) => net.codeToIdx.get((url.searchParams.get(param) || '').toUpperCase());

  if (url.pathname === '/health') return send(res, 200, '{"ok":true}');
  if (url.pathname === '/api/stations') return send(res, 200, stationsBody);

  // Demand forecasting: five models over the same simulated history, scored against each other.
  if (url.pathname === '/api/forecast') {
    const from = station('from'), to = station('to');
    if (from === undefined || to === undefined) return send(res, 404, JSON.stringify({ error: 'unknown station code' }));
    if (from === to) return send(res, 400, JSON.stringify({ error: 'starting and destination stations must be different' }));
    const horizon = Math.max(7, Math.min(56, Number(url.searchParams.get('horizon')) || demand.HORIZON));
    return send(res, 200, JSON.stringify(demand.forecast(from, to, { horizon })));
  }

  // Will a waitlisted booking clear? Logistic regression, plus its own test report.
  if (url.pathname === '/api/booking') {
    const out = booking.predict({
      from: url.searchParams.get('from'), to: url.searchParams.get('to'),
      date: url.searchParams.get('date'),
      cls: (url.searchParams.get('class') || 'SL').toUpperCase(),
      quota: (url.searchParams.get('quota') || 'GN').toUpperCase(),
      waitlist: Number(url.searchParams.get('waitlist')) || 20,
      type: url.searchParams.get('type') || 'express',
    });
    return send(res, out.error ? 400 : 200, JSON.stringify(out));
  }
  if (url.pathname === '/api/booking/report') return send(res, 200, JSON.stringify(booking.report()));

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

  return serveStatic(res, url.pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`listening on :${PORT} — ${net.stations.length} stations, ${net.trains.length} trains`);
});
