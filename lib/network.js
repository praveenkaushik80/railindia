// RailIndia timetable network: the GTFS-derived data plus the searches over it.
// Loaded once at startup from data/network.json.gz (built by scripts/build-network.js).

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TRANSFER_MIN = 30;          // assumed time lost per change of train
const MAX_MIN = 48 * 60;          // map: stop searching beyond 48 hours
const JOURNEY_MAX_MIN = 4 * 1440; // start-to-destination: the longest Indian trips take ~3 days

const { meta, stations, trains } = JSON.parse(
  zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'data', 'network.json.gz')))
);
const codeToIdx = new Map(stations.map((s, i) => [s[0], i]));

// ---- Dates and running days ----
// Days are counted as whole days since 1970-01-01 ("epoch days"); 1970-01-01 was a Thursday.
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekday = (day) => ((day + 4) % 7 + 7) % 7; // 0 = Sunday, matching the running-days mask
const ymdToDay = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) / 864e5;
const dayToIso = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
// Today in India (IST, UTC+5:30), whatever the server's own time zone.
const todayIndia = () => Math.floor((Date.now() + 330 * 60000) / 864e5);

// `YYYY-MM-DD` -> epoch day, or null if it isn't a real date.
function parseDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const day = ymdToDay(s.replace(/-/g, ''));
  return Number.isInteger(day) && dayToIso(day) === s ? day : null;
}

// Special trains only run between their calendar dates.
const windows = trains.map((t) => (t[5] ? [ymdToDay(t[5][0]), ymdToDay(t[5][1])] : null));

// Does train `t` leave its first station on `day`?
function runs(t, day) {
  const w = windows[t];
  return (trains[t][4] >> weekday(day)) & 1 && (!w || (day >= w[0] && day <= w[1]));
}

// The days a train leaves a given stop: its first-station days shifted by the days spent en route.
function daysLabel(t, stopOffset) {
  const shift = Math.floor((trains[t][2] + stopOffset) / 1440) % 7;
  const mask = trains[t][4];
  const m = ((mask << shift) | (mask >> (7 - shift))) & 127;
  return m === 127 ? 'Daily' : DAY_NAMES.filter((_, i) => (m >> i) & 1).join(', ');
}

// For each station: the (train, stop position) pairs that halt there.
const halts = stations.map(() => []);
trains.forEach(([, , , stops], t) => {
  for (let p = 0; p < stops.length; p += 3) halts[stops[p]].push(t, p);
});

// Min-heap of [cost, station].
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(x) {
    const a = this.a; a.push(x);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

// Fastest travel time (minutes) from `origin` to every station.
// Each leg is the fastest scheduled ride between two halts of one train; every
// boarding costs TRANSFER_MIN, which is refunded for the first train.
// Waiting for a connection beyond that is not modelled (it depends on the time of day).
function search(origin) {
  const n = stations.length;
  const best = new Int32Array(n).fill(-1);
  const cost = new Float64Array(n).fill(Infinity);
  const legTrain = new Int32Array(n).fill(-1);
  const legBoard = new Int32Array(n);
  const legAlight = new Int32Array(n);
  const heap = new Heap();
  cost[origin] = -TRANSFER_MIN;
  heap.push([-TRANSFER_MIN, origin]);
  while (heap.size) {
    const [c, u] = heap.pop();
    if (best[u] !== -1) continue;
    best[u] = Math.max(0, c);
    const h = halts[u];
    for (let i = 0; i < h.length; i += 2) {
      const stops = trains[h[i]][3];
      const board = h[i + 1];
      const dep = stops[board + 2];
      for (let p = board + 3; p < stops.length; p += 3) {
        const nc = c + TRANSFER_MIN + stops[p + 1] - dep;
        if (nc > MAX_MIN) break;
        const v = stops[p];
        if (nc < cost[v]) {
          cost[v] = nc;
          legTrain[v] = h[i]; legBoard[v] = board; legAlight[v] = p;
          heap.push([nc, v]);
        }
      }
    }
  }
  return { best, legTrain, legBoard, legAlight };
}

const cache = new Map(); // origin -> search result, small LRU
function cachedSearch(origin) {
  if (cache.has(origin)) {
    const r = cache.get(origin);
    cache.delete(origin); cache.set(origin, r);
    return r;
  }
  const r = search(origin);
  r.timesBody = JSON.stringify({ origin, transferMinutes: TRANSFER_MIN, times: Array.from(r.best) });
  cache.set(origin, r);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return r;
}

// Earliest arrival at `to` when ready to leave `from` at minute `t0`, counted from midnight
// at the start of epoch day `baseDay`. Unlike search(), this follows the clock and the calendar:
// you wait for each train's next departure on a day it actually runs, and a change of train
// needs at least TRANSFER_MIN. Returns the legs, or null if `to` can't be reached in time.
function earliestArrival(from, to, t0, baseDay) {
  const n = stations.length;
  const arr = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  const legTrain = new Int32Array(n), legBoard = new Int32Array(n), legAlight = new Int32Array(n);
  const legDepart = new Float64Array(n);
  // Allow up to a week's wait for the first train (weekly trains), plus the journey itself.
  const horizon = t0 + 7 * 1440 + JOURNEY_MAX_MIN;
  const heap = new Heap();
  arr[from] = t0;
  heap.push([t0, from]);
  while (heap.size) {
    const [t, u] = heap.pop();
    if (done[u]) continue;
    done[u] = 1;
    if (u === to) break;
    const ready = u === from ? t : t + TRANSFER_MIN;
    const h = halts[u];
    for (let i = 0; i < h.length; i += 2) {
      const [, , startClock, stops] = trains[h[i]];
      const board = h[i + 1];
      const depOffset = stops[board + 2];
      const depClock = (startClock + depOffset) % 1440;
      let departAt = ready + ((depClock - ready) % 1440 + 1440) % 1440;
      // Skip to the next day this train actually runs (this departure belongs to the run
      // that left the first station (departAt - depOffset) minutes in).
      let tries = 0;
      while (tries < 8 && !runs(h[i], baseDay + (departAt - depOffset - startClock) / 1440)) { departAt += 1440; tries++; }
      if (tries === 8) continue; // doesn't run in the coming week
      for (let p = board + 3; p < stops.length; p += 3) {
        const at = departAt + stops[p + 1] - stops[board + 2];
        if (at > horizon) break;
        const v = stops[p];
        if (at < arr[v]) {
          arr[v] = at;
          legTrain[v] = h[i]; legBoard[v] = board; legAlight[v] = p; legDepart[v] = departAt;
          heap.push([at, v]);
        }
      }
    }
  }
  if (!done[to]) return null;
  const legs = [];
  for (let v = to; v !== from;) {
    const [number, name, , stops] = trains[legTrain[v]];
    const board = legBoard[v], alight = legAlight[v];
    const halt = [];
    for (let p = board; p <= alight; p += 3) {
      const s = stations[stops[p]];
      halt.push({ code: s[0], name: s[1], lon: s[2], lat: s[3] });
    }
    legs.unshift({
      train: number, name, departs: legDepart[v], arrives: arr[v],
      runs: daysLabel(legTrain[v], stops[board + 2]), stops: halt,
    });
    v = stops[board];
  }
  return legs;
}

// The shortest journey from `from` to `to` leaving on epoch day `day`, counting time from the
// first train's departure to the final arrival. Tries a start at every hour of that day and
// keeps the shortest. If nothing leaves that day, returns the first journey after it
// (leavesOnDate: false). Times are minutes from midnight at the start of `day`.
const journeyCache = new Map();
function journey(from, to, day) {
  const key = `${from}-${to}-${day}`;
  if (journeyCache.has(key)) return journeyCache.get(key);
  let best = null, firstLater = null;
  for (let h = 0; h < 24; h++) {
    const legs = earliestArrival(from, to, h * 60, day);
    if (!legs) continue;
    const minutes = legs[legs.length - 1].arrives - legs[0].departs;
    if (minutes > JOURNEY_MAX_MIN) continue;
    const j = { date: dayToIso(day), minutes, minTransferMinutes: TRANSFER_MIN, legs };
    if (legs[0].departs < 1440) {
      if (!best || minutes < best.minutes) best = { ...j, leavesOnDate: true };
    } else if (!firstLater || legs[0].departs < firstLater.legs[0].departs) {
      firstLater = { ...j, leavesOnDate: false };
    }
  }
  const result = best || firstLater;
  journeyCache.set(key, result);
  if (journeyCache.size > 500) journeyCache.delete(journeyCache.keys().next().value);
  return result;
}

// Every train that stops at `from` and later at `to`: those leaving `from` on epoch day `day`
// first, then the rest, each fastest first. Clock times are minutes after midnight on the day
// the train leaves `from`; `runs` lists the days it leaves `from`.
function directTrains(from, to, day) {
  const out = [];
  for (let i = 0; i < halts[from].length; i += 2) {
    const t = halts[from][i], board = halts[from][i + 1];
    const [number, name, startClock, stops] = trains[t];
    for (let p = board + 3; p < stops.length; p += 3) {
      if (stops[p] !== to) continue;
      const departs = startClock + stops[board + 2];
      const dayOffset = Math.floor(departs / 1440); // days between leaving the first station and `from`
      out.push({
        train: number, name,
        departs: departs - dayOffset * 1440,
        arrives: startClock + stops[p + 1] - dayOffset * 1440,
        minutes: stops[p + 1] - stops[board + 2],
        runs: daysLabel(t, stops[board + 2]),
        runsOnDate: Boolean(runs(t, day - dayOffset)),
      });
      break;
    }
  }
  return out.sort((a, b) => b.runsOnDate - a.runsOnDate || a.minutes - b.minutes);
}

// Station search, same ranking as the browser's combobox: exact code, then name prefix,
// then code prefix, then a word in the name, then anywhere in the name.
function findStations(query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return [];
  const scored = [];
  stations.forEach((s, i) => {
    const code = s[0].toUpperCase(), name = s[1].toUpperCase();
    let score;
    if (code === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (code.startsWith(q)) score = 2;
    else if (name.includes(' ' + q)) score = 3;
    else if (name.includes(q)) score = 4;
    else return;
    scored.push([score, name.length, i]);
  });
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return scored.map((x) => x[2]);
}

module.exports = {
  TRANSFER_MIN, MAX_MIN, JOURNEY_MAX_MIN,
  meta, stations, trains, codeToIdx,
  dayToIso, parseDate, todayIndia,
  cachedSearch, journey, directTrains, findStations,
};
