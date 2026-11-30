// Turns the community Indian Railways GTFS feed into the compact network file
// the server loads: data/network.json.gz
//
// Feed: https://github.com/Neo2308/indianrailways-gtfs (by P. Radha Krishna; no licence stated),
// packaged by https://github.com/reclaimchennai/India_GTFS (india/indian-railways.zip).
//
// Usage: node scripts/build-network.js <unzipped-gtfs-dir> [YYYYMMDD]
// Special trains whose calendar ended before the date (default: today) are left out.
//
// Output shape:
//   meta:     { feedVersion, builtFor }
//   stations: [[code, name, lon, lat], ...]
//   trains:   [[number, name, firstDepartureClockMin, [stationIdx, arrMin, depMin, ...],
//               runningDaysMask (bit 0 = Sunday), [startYYYYMMDD, endYYYYMMDD] or null], ...]
// Stop times are minutes since the train's first departure; the clock time of
// that departure (minutes after midnight) turns them back into timetable times.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const [dir, dateArg] = process.argv.slice(2);
if (!dir) {
  console.error('usage: node scripts/build-network.js <gtfs-dir> [YYYYMMDD]');
  process.exit(1);
}
const today = dateArg || new Date().toISOString().slice(0, 10).replace(/-/g, '');

// Minimal CSV reader (handles quoted fields) returning objects keyed by header.
function readCsv(name) {
  const lines = fs.readFileSync(path.join(dir, name), 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const split = (line) => {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const header = split(lines[0]);
  return lines.slice(1).map((l) => {
    const v = split(l);
    return Object.fromEntries(header.map((h, i) => [h, v[i]]));
  });
}

// GTFS times may exceed 24:00 for overnight trains, which is what we want.
const toMin = (t) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

// Running days as a 7-bit mask, bit 0 = Sunday ... bit 6 = Saturday (JavaScript's getUTCDay order),
// for the day the train leaves its first station.
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const calendars = new Map(readCsv('calendar.txt').map((c) => [c.service_id, {
  mask: DAYS.reduce((m, d, i) => m | (c[d] === '1' ? 1 << i : 0), 0),
  start: c.start_date,
  end: c.end_date,
}]));
const routeName = new Map(readCsv('routes.txt').map((r) => [r.route_id, r.route_long_name]));
const trips = new Map();
let expired = 0;
for (const t of readCsv('trips.txt')) {
  const name = routeName.get(t.route_id) || t.trip_headsign;
  // Special trains (numbers starting with 0, or "SPL") really stop at their calendar's end.
  // Regular trains often carry a seasonal window (e.g. the Konkan monsoon timetable)
  // that lapses while the train keeps running, so they are kept.
  const special = t.trip_id.startsWith('0') || /\bSPL\b/.test(name);
  const cal = calendars.get(t.service_id);
  if (special && (!cal || cal.end < today)) { expired++; continue; }
  trips.set(t.trip_id, {
    number: t.trip_id, name, rows: [],
    days: cal && cal.mask ? cal.mask : 127, // no usable calendar: treat as daily
    window: special ? [cal.start, cal.end] : null, // only specials are limited to their dates
  });
}

for (const st of readCsv('stop_times.txt')) {
  const trip = trips.get(st.trip_id);
  if (trip) trip.rows.push(st);
}

const stops = new Map(readCsv('stops.txt').map((s) => [s.stop_id, s]));
const stationIdx = new Map();
const stations = [];
const indexOf = (id) => {
  if (!stationIdx.has(id)) {
    const s = stops.get(id);
    stationIdx.set(id, stations.length);
    stations.push([id, s.stop_name, s.stop_lon ? +s.stop_lon : null, s.stop_lat ? +s.stop_lat : null]);
  }
  return stationIdx.get(id);
};

const trains = [];
let dropped = 0;
for (const trip of trips.values()) {
  trip.rows.sort((a, b) => a.stop_sequence - b.stop_sequence);
  const seq = [];
  let start = null, last = -Infinity, ok = true;
  for (const r of trip.rows) {
    if (!stops.has(r.stop_id)) continue;
    let arr = toMin(r.arrival_time), dep = toMin(r.departure_time);
    if (arr === null) arr = dep;
    if (dep === null) dep = arr;
    if (arr === null) continue;
    if (arr < last || dep < arr) { ok = false; break; } // times must not go backwards
    last = dep;
    if (start === null) start = dep;
    seq.push(indexOf(r.stop_id), arr - start, dep - start);
  }
  // Need at least two stops, and a plausible run (the longest Indian services take ~3 days).
  if (!ok || seq.length < 6 || seq[seq.length - 2] > 4 * 1440) { dropped++; continue; }
  trains.push([trip.number, trip.name, start % 1440, seq, trip.days, trip.window]);
}

const feedVersion = fs.existsSync(path.join(dir, 'feed_info.txt')) ? readCsv('feed_info.txt')[0].feed_version : null;
const out = path.join(__dirname, '..', 'data', 'network.json.gz');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zlib.gzipSync(JSON.stringify({ meta: { feedVersion, builtFor: today }, stations, trains })));
console.log(`${trains.length} trains (${expired} expired, ${dropped} unusable), ${stations.length} stations, feed ${feedVersion} -> ${out}`);
