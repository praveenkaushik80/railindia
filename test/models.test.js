// Unit tests for the data modules. Run with `npm test` (node --test, no dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');

const net = require('../lib/network');
const demand = require('../lib/demand');
const booking = require('../lib/booking');

const idx = (code) => net.codeToIdx.get(code);

// ---------------------------------------------------------------- network

test('network loads the GTFS feed with stations and trains', () => {
  assert.ok(net.stations.length > 8000, `stations: ${net.stations.length}`);
  assert.ok(net.trains.length > 9000, `trains: ${net.trains.length}`);
  for (const code of ['NDLS', 'HWH', 'MAS', 'MMCT']) assert.equal(typeof idx(code), 'number', code);
  assert.equal(net.stations[idx('NDLS')][0], 'NDLS');
});

test('date helpers round-trip and reject nonsense', () => {
  const today = net.todayIndia();
  assert.equal(net.parseDate(net.dayToIso(today)), today);
  assert.equal(net.parseDate('2026-02-30'), null);
  assert.equal(net.parseDate('not a date'), null);
  assert.equal(net.parseDate('2026-12-01') - net.parseDate('2026-11-30'), 1);
});

test('direct trains and journeys exist between the big four', () => {
  const day = net.todayIndia() + 7;
  const direct = net.directTrains(idx('NDLS'), idx('HWH'), day);
  assert.ok(direct.length > 0, 'NDLS→HWH has direct trains');
  for (const tr of direct) assert.ok(tr.minutes === undefined || tr.minutes > 0);
  const j = net.journey(idx('NDLS'), idx('MAS'), day);
  assert.ok(j, 'NDLS→MAS journey found');
  assert.ok(Array.isArray(j.legs) && j.legs.length >= 1);
});

test('cachedSearch returns reachable times from a station', () => {
  const s = net.cachedSearch(idx('NDLS'));
  assert.ok(s.timesBody.length > 1000);
  const parsed = JSON.parse(s.timesBody);
  assert.ok(parsed.times || parsed.minutes || Object.keys(parsed).length > 0);
});

// ---------------------------------------------------------------- demand

test('demand forecast has the documented shape and is deterministic', () => {
  const a = idx('NDLS'), b = idx('MMCT');
  const f1 = demand.forecast(a, b, { horizon: 14 });
  assert.equal(f1.forecast.length, 14);
  assert.equal(f1.leaderboard.length, demand.MODELS.length);
  assert.equal(f1.simulated, true);
  assert.ok(f1.history.length >= 90);
  for (const m of demand.MODELS) assert.equal(f1.alternatives[m.id].length, 14, m.id);
  for (const p of f1.forecast) {
    assert.ok(p.low <= p.value && p.value <= p.high, 'band contains the point');
    assert.match(p.iso, /^\d{4}-\d{2}-\d{2}$/);
  }
  const f2 = demand.forecast(a, b, { horizon: 14 });
  assert.deepEqual(f1.alternatives, f2.alternatives, 'same inputs, same numbers');
});

test('leaderboard is sorted by MASE and the baseline has zero gain', () => {
  const f = demand.forecast(idx('HWH'), idx('MAS'), { horizon: 28 });
  const mase = f.leaderboard.map((r) => r.mase);
  assert.deepEqual(mase, [...mase].sort((x, y) => x - y));
  const base = f.leaderboard.find((r) => r.id === 'seasonal_naive');
  assert.ok(Math.abs(base.gain) < 1e-9);
  assert.equal(f.best, f.leaderboard[0].id);
  for (const r of f.leaderboard) for (const k of ['mae', 'rmse', 'mape', 'mase', 'pinball']) assert.ok(r[k] >= 0 && Number.isFinite(r[k]), `${r.id}.${k}`);
});

test('score() matches hand-computed metrics', () => {
  const s = demand.score([10, 20, 30], [12, 18, 30], 2);
  assert.equal(s.mae, 4 / 3);
  assert.equal(s.rmse, Math.sqrt(8 / 3));
  assert.equal(s.mase, (4 / 3) / 2);
  assert.ok(s.mape > 0 && s.pinball >= 0);
});

test('pressure() rises around a major festival', () => {
  const a = idx('NDLS'), b = idx('PNBE');
  const today = net.todayIndia();
  let peak = 0;
  for (let d = today; d < today + 400; d++) peak = Math.max(peak, demand.pressure(a, b, d).ratio);
  assert.ok(peak > 1.2, `peak ratio ${peak}`);
  assert.ok(demand.festivalPull(today).pull >= 0 && demand.festivalPull(today).pull <= 1);
});

// ---------------------------------------------------------------- booking

test('booking model: probability falls as the waitlist number grows', () => {
  let prev = 1;
  for (const wl of [1, 5, 10, 20, 40, 80, 150]) {
    const p = booking.predict({ cls: 'SL', quota: 'GNWL', waitlist: wl, days: 10 }).probability;
    assert.ok(p <= prev + 1e-9, `WL ${wl}: ${p} <= ${prev}`);
    assert.ok(p > 0 && p < 1);
    prev = p;
  }
});

test('booking model: berth probability never exceeds travel probability, equal where there is no RAC', () => {
  for (const cls of booking.CLASSES) {
    const r = booking.predict({ cls, quota: 'GNWL', waitlist: 15, days: 5 });
    assert.ok(r.berthProbability <= r.probability + 1e-9, cls);
    if (!r.hasRac) assert.equal(r.berthProbability, r.probability, `${cls} has no RAC`);
  }
  assert.equal(booking.predict({ cls: '1A', quota: 'GNWL', waitlist: 3, days: 2 }).hasRac, false);
  assert.equal(booking.predict({ cls: 'SL', quota: 'GNWL', waitlist: 3, days: 2 }).hasRac, true);
});

test('booking model: response shape, bands and curves', () => {
  const r = booking.predict({ cls: '3A', quota: 'GNWL', waitlist: 22, date: net.dayToIso(net.todayIndia() + 12), from: 'NDLS', to: 'MMCT' });
  assert.ok(['likely', 'probable', 'borderline', 'unlikely'].includes(r.band));
  assert.equal(r.overTime.length, 5);
  assert.ok(r.curve.length > 10);
  assert.ok(r.breakeven === null || r.breakeven > 0);
  assert.ok(Array.isArray(r.contributions) && r.contributions.length > 0);
  assert.ok(r.context && r.context.fromName, 'route context attached when a date is given');
  assert.equal(booking.predict({ cls: '3A', quota: 'GNWL', waitlist: 22, days: 12, from: 'NDLS', to: 'MMCT' }).context, null, 'no date, no route context');
  assert.equal(booking.bandOf(0.9), 'likely');
  assert.equal(booking.bandOf(0.1), 'unlikely');
});

test('booking model: observed cell lookup matches the published table', () => {
  const cell = booking.observedCell('GNWL', 'SL', 15, 0.5);
  assert.ok(cell, 'GNWL SL 11–20 under a day is published');
  assert.equal(cell.window, 'Under 1 day');
  assert.equal(cell.band, '11–20');
  assert.ok(cell.ci[0] <= cell.couldTravelPct && cell.couldTravelPct <= cell.ci[1]);
  assert.equal(booking.observedCell('RQWL', '1A', 300, 0.5), null, 'absent cells are null');
});

test('booking model: bad input is rejected', () => {
  assert.ok(booking.predict({ cls: 'XX', quota: 'GNWL', waitlist: 5 }).error);
  assert.ok(booking.predict({ cls: 'SL', quota: 'NOPE', waitlist: 5 }).error);
});

test('booking report: cross-validated quality clears the documented floor', () => {
  const r = booking.report();
  assert.ok(r.metrics.auc > 0.72, `AUC ${r.metrics.auc}`);
  assert.ok(r.metrics.skill > 0.10, `skill ${r.metrics.skill}`);
  assert.ok(r.metrics.brier < 0.22, `Brier ${r.metrics.brier}`);
  assert.ok(r.metrics.meanGapToObserved < 12, `gap ${r.metrics.meanGapToObserved}`);
  assert.equal(r.totals.passengers, 5952);
  assert.ok(booking.TOTALS.cells > 500 && booking.TOTALS.observations > 10000);
  assert.ok(r.weights.length >= 10 && !r.weights.some((w) => w.feature === 'intercept'));
  const wl = r.weights.find((w) => w.feature === 'waitlist');
  assert.ok(wl.weight < 0, 'a higher WL number lowers the odds');
});
