// Demand forecasting for a route, in the shape of the Grid Dynamics TSFM benchmark:
// several forecasters run over the same history and are scored against each other
// with MAE, RMSE, MAPE, MASE and a quantile (pinball) loss.
//
// Indian Railways does not publish seat-demand history, so the daily series here is
// *simulated*: a level taken from the real timetable (how many trains actually serve the
// route and its two stations) shaped by weekly, yearly and festival effects. Every number
// the UI shows is labelled as a simulation. The algorithms below are the real thing and
// would run unchanged on a booking feed.

const net = require('./network');

const HISTORY = 728;   // days of history fed to the models (104 weeks)
const HORIZON = 28;    // days forecast ahead
const SEASON = 7;      // weekly seasonality
const CONTEXT = 28;    // context window used by the patch-retrieval model

// ---- deterministic randomness, so a route always looks the same ----
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// ---- what the timetable says about a route ----
const trainsAt = new Int32Array(net.stations.length);
for (const t of net.trains) {
  const stops = t[3];
  for (let p = 0; p < stops.length; p += 3) trainsAt[stops[p]]++;
}
const directCache = new Map();
function directCount(a, b) {
  const key = a + ':' + b;
  if (directCache.has(key)) return directCache.get(key);
  let n = 0;
  for (const t of net.trains) {
    const stops = t[3];
    let seen = -1;
    for (let p = 0; p < stops.length; p += 3) {
      if (stops[p] === a) seen = p;
      else if (stops[p] === b && seen >= 0) { n++; break; }
    }
  }
  directCache.set(key, n);
  return n;
}

// ---- calendar effects ----
// Approximate dates of the travel peaks; good enough to shape a demo series.
const FESTIVALS = [
  ['2025-03-14', 'Holi'], ['2025-10-20', 'Diwali'], ['2025-10-28', 'Chhath'],
  ['2026-03-04', 'Holi'], ['2026-03-21', 'Eid'], ['2026-08-28', 'Raksha Bandhan'],
  ['2026-10-19', 'Durga Puja'], ['2026-11-08', 'Diwali'], ['2026-11-16', 'Chhath'],
  ['2027-03-23', 'Holi'], ['2027-10-29', 'Diwali'],
].map(([iso, name]) => ({ day: net.parseDate(iso), name }));

// How strongly a day sits inside a festival rush: 1 on the day, fading over a week.
function festivalPull(day) {
  let best = 0, name = null;
  for (const f of FESTIVALS) {
    const d = day - f.day;
    if (d < -8 || d > 4) continue;
    const pull = d <= 0 ? 1 - Math.abs(d) / 9 : 1 - d / 5;
    if (pull > best) { best = pull; name = f.name; }
  }
  return { pull: best, name };
}
const weekday = (day) => ((day + 4) % 7 + 7) % 7; // 0 = Sunday
const WEEKLY = [1.12, 0.92, 0.86, 0.88, 0.96, 1.18, 1.08]; // Sun..Sat
function yearly(day) {
  const doy = ((day % 365.25) + 365.25) % 365.25;
  // Summer holidays (May–June) and the winter break lift leisure travel.
  return 1
    + 0.22 * Math.exp(-((doy - 140) ** 2) / 1600)
    + 0.10 * Math.exp(-((doy - 358) ** 2) / 400)
    - 0.08 * Math.cos((2 * Math.PI * doy) / 365.25);
}

// A route's simulated daily seat demand, ending the day before `end`.
function series(a, b, end, length = HISTORY + HORIZON) {
  const direct = directCount(a, b);
  const reach = Math.sqrt(trainsAt[a] * trainsAt[b]);
  const base = 55 + 26 * direct + 4.5 * Math.sqrt(reach);
  const r = rng(hashStr(net.stations[a][0] + '>' + net.stations[b][0]));
  const drift = 0.00018 + 0.00012 * r();
  const out = new Float64Array(length);
  const start = end - length + 1;
  let shock = 0;
  for (let i = 0; i < length; i++) {
    const day = start + i;
    const { pull } = festivalPull(day);
    shock = shock * 0.75 + 0.05 * gauss(r);               // short-lived demand swings
    const level = base * (1 + drift * (day - start))
      * WEEKLY[weekday(day)] * yearly(day) * (1 + 0.85 * pull * pull)
      * (1 + shock) * (1 + 0.06 * gauss(r));
    out[i] = Math.max(4, Math.round(level));
  }
  return { values: out, start, direct, base };
}

// ---------------------------------------------------------------- forecasters

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// 1. Seasonal naive: repeat the last week. The baseline MASE is scaled against.
function seasonalNaive(y, h) {
  const out = new Float64Array(h);
  for (let i = 0; i < h; i++) out[i] = y[y.length - SEASON + (i % SEASON)];
  return out;
}

// Multiplicative weekly indices estimated from the tail of the history.
function weeklyIndex(y, weeks = 16) {
  const n = Math.min(y.length, weeks * SEASON);
  const tail = Array.from(y.slice(y.length - n));
  const avg = mean(tail) || 1;
  const idx = new Array(SEASON).fill(0), cnt = new Array(SEASON).fill(0);
  for (let i = 0; i < tail.length; i++) {
    const s = (y.length - n + i) % SEASON;
    idx[s] += tail[i] / avg; cnt[s]++;
  }
  for (let s = 0; s < SEASON; s++) idx[s] = cnt[s] ? idx[s] / cnt[s] : 1;
  const m = mean(idx) || 1;
  return idx.map((v) => v / m);
}

// 2. Theta: deseasonalise, blend a linear trend with simple exponential smoothing,
//    then put the seasonality back. A strong and very cheap classical benchmark.
function theta(y, h) {
  const idx = weeklyIndex(y);
  const d = Array.from(y, (v, i) => v / idx[i % SEASON]);
  const n = d.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += i; sy += d[i]; sxx += i * i; sxy += i * d[i]; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  const intercept = (sy - slope * sx) / n;
  const alpha = 0.2;
  let ses = d[0];
  for (let i = 1; i < n; i++) ses = alpha * d[i] + (1 - alpha) * ses;
  const out = new Float64Array(h);
  for (let i = 0; i < h; i++) {
    const trend = intercept + slope * (n + i);
    out[i] = (0.5 * trend + 0.5 * (ses + 0.5 * slope * (i + 1))) * idx[(n + i) % SEASON];
  }
  return out;
}

// 3. Holt-Winters with a damped trend and weekly seasonality (classic ETS).
function holtWinters(y, h, alpha = 0.18, beta = 0.03, gamma = 0.12, phi = 0.96) {
  const n = y.length;
  const idx = weeklyIndex(y);
  let level = mean(Array.from(y.slice(0, SEASON))), trend = 0;
  const seas = idx.slice();
  for (let i = 0; i < n; i++) {
    const s = i % SEASON;
    const prev = level;
    level = alpha * (y[i] / (seas[s] || 1)) + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prev) + (1 - beta) * phi * trend;
    seas[s] = gamma * (y[i] / (level || 1)) + (1 - gamma) * seas[s];
  }
  const out = new Float64Array(h);
  let damp = 0;
  for (let i = 0; i < h; i++) {
    damp += Math.pow(phi, i + 1);
    out[i] = (level + damp * trend) * seas[(n + i) % SEASON];
  }
  return out;
}

// 4. Ridge regression on calendar and lag features — the "feature engineering" approach
//    most demand teams run today. Solved in closed form with Gaussian elimination.
function featureRow(y, i, start) {
  const day = start + i;
  const dow = weekday(day);
  const doy = (2 * Math.PI * (day % 365.25)) / 365.25;
  const { pull } = festivalPull(day);
  const row = new Array(SEASON + 6).fill(0);
  row[dow] = 1;
  row[SEASON] = 1;
  row[SEASON + 1] = i / 365;
  row[SEASON + 2] = Math.sin(doy);
  row[SEASON + 3] = Math.cos(doy);
  row[SEASON + 4] = pull;
  row[SEASON + 5] = pull * pull;
  return row;
}
function solve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    const d = A[c][c] || 1e-9;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => v / (A[i][i] || 1e-9));
}
function ridge(y, h, start, lambda = 2) {
  const n = y.length, p = SEASON + 6;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const rhs = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const x = featureRow(y, i, start);
    const w = Math.exp(-(n - 1 - i) / 365); // recent days matter more
    for (let a = 0; a < p; a++) {
      rhs[a] += w * x[a] * Math.log(y[i]);
      for (let b2 = 0; b2 < p; b2++) A[a][b2] += w * x[a] * x[b2];
    }
  }
  for (let a = 0; a < p; a++) A[a][a] += lambda;
  const beta = solve(A, rhs);
  const out = new Float64Array(h);
  for (let i = 0; i < h; i++) {
    const x = featureRow(y, n + i, start);
    let s = 0;
    for (let a = 0; a < p; a++) s += x[a] * beta[a];
    out[i] = Math.exp(s);
  }
  return out;
}

// 5. Patch retrieval — the idea behind foundation models such as Chronos and TimesFM,
//    in miniature. A library of windows from *other* routes is kept in memory; the last
//    28 days are normalised, the closest library windows are found, and their own
//    continuations are averaged. Nothing is fitted to the route being forecast, so it
//    also works on a route with no history of its own (the cold-start case).
let LIBRARY = null;
function library(end) {
  if (LIBRARY && LIBRARY.end === end) return LIBRARY;
  const popular = Array.from(trainsAt.keys())
    .sort((x, z) => trainsAt[z] - trainsAt[x]).slice(0, 14);
  const windows = [];
  for (let i = 0; i < popular.length; i += 2) {
    const a = popular[i], b = popular[(i + 3) % popular.length];
    if (a === b) continue;
    const { values } = series(a, b, end - HORIZON, HISTORY);
    for (let s = 0; s + CONTEXT + HORIZON <= values.length; s += 3) {
      const ctx = values.slice(s, s + CONTEXT);
      const m = mean(Array.from(ctx));
      const sd = Math.sqrt(mean(Array.from(ctx, (v) => (v - m) ** 2))) || 1;
      const norm = Float64Array.from(ctx, (v) => (v - m) / sd);
      const next = Float64Array.from(values.slice(s + CONTEXT, s + CONTEXT + HORIZON), (v) => (v - m) / sd);
      windows.push({ norm, next });
    }
  }
  LIBRARY = { end, windows };
  return LIBRARY;
}
function patchModel(y, h, end, k = 24) {
  const { windows } = library(end);
  const ctx = y.slice(y.length - CONTEXT);
  const m = mean(Array.from(ctx));
  const sd = Math.sqrt(mean(Array.from(ctx, (v) => (v - m) ** 2))) || 1;
  const q = Float64Array.from(ctx, (v) => (v - m) / sd);
  const best = [];
  for (const w of windows) {
    let d = 0;
    for (let i = 0; i < CONTEXT; i++) { const e = q[i] - w.norm[i]; d += e * e; }
    if (best.length < k) { best.push([d, w]); best.sort((x, z) => x[0] - z[0]); }
    else if (d < best[k - 1][0]) { best[k - 1] = [d, w]; best.sort((x, z) => x[0] - z[0]); }
  }
  const scale = best[0][0] + 1e-6;
  let wsum = 0;
  const out = new Float64Array(h);
  for (const [d, w] of best) {
    const weight = Math.exp(-d / (3 * scale));
    wsum += weight;
    for (let i = 0; i < h && i < HORIZON; i++) out[i] += weight * w.next[i];
  }
  for (let i = 0; i < h; i++) out[i] = Math.max(1, out[i] / wsum * sd + m);
  return out;
}

const MODELS = [
  { id: 'seasonal_naive', family: 'baseline', run: (y, h) => seasonalNaive(y, h) },
  { id: 'theta', family: 'classical', run: (y, h) => theta(y, h) },
  { id: 'ets_hw', family: 'classical', run: (y, h) => holtWinters(y, h) },
  { id: 'ridge_calendar', family: 'ml', run: (y, h, ctx) => ridge(y, h, ctx.start) },
  { id: 'patch_retrieval', family: 'foundation', run: (y, h, ctx) => patchModel(y, h, ctx.end) },
];

// ---------------------------------------------------------------- scoring

function score(actual, pred, scaleMae) {
  let mae = 0, mse = 0, mape = 0, pinball = 0;
  for (let i = 0; i < actual.length; i++) {
    const e = actual[i] - pred[i];
    mae += Math.abs(e); mse += e * e; mape += Math.abs(e) / Math.max(actual[i], 1);
    const q90 = pred[i] * 1.12; // the 90th-percentile forecast the planner would order against
    const d = actual[i] - q90;
    pinball += d >= 0 ? 0.9 * d : 0.1 * -d;
  }
  const n = actual.length;
  return {
    mae: mae / n,
    rmse: Math.sqrt(mse / n),
    mape: (100 * mape) / n,
    mase: mae / n / scaleMae,
    pinball: pinball / n,
  };
}

// Mean absolute seasonal-naive error over the training part of the series: the MASE denominator.
function scaleMae(values, folds = 6, h = 14) {
  let s = 0, n = 0;
  for (let i = SEASON; i < values.length - h * folds; i++) { s += Math.abs(values[i] - values[i - SEASON]); n++; }
  return s / n || 1;
}

// Rolling-origin backtest: each model forecasts the same held-out windows.
function backtest(values, start, end, folds = 6, h = 14) {
  const naiveScale = scaleMae(values, folds, h);
  const rows = MODELS.map((m) => ({ id: m.id, family: m.family, mae: 0, rmse: 0, mape: 0, mase: 0, pinball: 0 }));
  for (let f = folds; f >= 1; f--) {
    const cut = values.length - f * h;
    const train = values.slice(0, cut);
    const actual = values.slice(cut, cut + h);
    const ctx = { start, end: start + cut - 1 };
    MODELS.forEach((m, i) => {
      const pred = m.run(train, h, ctx);
      const s = score(actual, pred, naiveScale);
      for (const k of ['mae', 'rmse', 'mape', 'mase', 'pinball']) rows[i][k] += s[k] / folds;
    });
  }
  rows.sort((a, b) => a.mase - b.mase);
  const baseline = rows.find((r) => r.id === 'seasonal_naive');
  for (const r of rows) r.gain = (1 - r.mae / baseline.mae) * 100; // % error cut vs the baseline
  return rows;
}

// ---------------------------------------------------------------- public API

const cache = new Map();

function forecast(a, b, { horizon = HORIZON } = {}) {
  const end = net.todayIndia();
  const key = `${a}:${b}:${horizon}:${end}`;
  if (cache.has(key)) return cache.get(key);

  const { values, start, direct } = series(a, b, end, HISTORY);
  const leaderboard = backtest(values, start, end);
  const bestId = leaderboard[0].id;
  const ctx = { start, end };
  const history = Array.from(values, (v, i) => ({ day: start + i, value: v }));

  const forecasts = {};
  for (const m of MODELS) forecasts[m.id] = Array.from(m.run(values, horizon, ctx));

  // An 80% band from how wrong the winning model was in the backtest, widening with horizon.
  const sigma = leaderboard[0].rmse;
  const points = forecasts[bestId].map((v, i) => {
    const day = end + 1 + i;
    const spread = 1.2816 * sigma * Math.sqrt(1 + i / horizon);
    const { pull, name } = festivalPull(day);
    return {
      day, iso: net.dayToIso(day), value: Math.round(v),
      low: Math.max(0, Math.round(v - spread)), high: Math.round(v + spread),
      festival: pull > 0.45 ? name : null,
    };
  });
  const recent = Array.from(values.slice(-28));
  const out = {
    from: net.stations[a][0], to: net.stations[b][0],
    fromName: net.stations[a][1], toName: net.stations[b][1],
    directTrains: direct,
    horizon,
    best: bestId,
    history: history.slice(-182).map((p) => ({ iso: net.dayToIso(p.day), value: p.value })),
    forecast: points,
    alternatives: Object.fromEntries(Object.entries(forecasts).map(([k, v]) => [k, v.map((x) => Math.round(x))])),
    leaderboard,
    summary: {
      recentAverage: Math.round(mean(recent)),
      forecastAverage: Math.round(mean(points.map((p) => p.value))),
      peak: points.reduce((m, p) => (p.value > m.value ? p : m), points[0]),
      quietest: points.reduce((m, p) => (p.value < m.value ? p : m), points[0]),
    },
    simulated: true,
  };
  out.summary.change = Math.round(((out.summary.forecastAverage / out.summary.recentAverage) - 1) * 100);
  cache.set(key, out);
  if (cache.size > 120) cache.delete(cache.keys().next().value);
  return out;
}

// Demand pressure on a date, 0..1 — fed to the booking model as a feature.
function pressure(a, b, day) {
  const { values, start } = series(a, b, Math.max(day, net.todayIndia()), HISTORY);
  const base = mean(Array.from(values.slice(-56)));
  const { pull } = festivalPull(day);
  const expected = base * WEEKLY[weekday(day)] * yearly(day) * (1 + 0.85 * pull * pull) / mean(WEEKLY);
  return { ratio: expected / (base || 1), festival: pull, festivalName: festivalPull(day).name };
}

module.exports = {
  forecast, pressure, series, festivalPull, MODELS, HORIZON, HISTORY, SEASON,
  // scoring helpers shared with lib/tsfm.js
  score, scaleMae, seasonalNaive,
};
