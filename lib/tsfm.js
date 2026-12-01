// Foundation-model forecasting for RailIndia.
//
// Two things live here, both zero-dependency and both honest about what they are:
//
// 1. An LLM used as a time-series foundation model (the "LLMTime" recipe, Gruver et al. 2023):
//    the series is rescaled, written out as comma-separated integers and the language model is
//    asked to continue it. No training, no features — pure in-context forecasting. It is scored
//    with exactly the same rolling-origin metrics as the five in-process models in lib/demand.js,
//    on the last two folds (each fold is one model call), and then asked for the forecast itself.
//    It needs the platform LLM (MANUS_API_URL / MANUS_API_KEY); without it the API says so.
//
// 2. A "chart-approach trajectory" benchmark on the PNR Predict dataset
//    (https://pnrpredict.com/data/waitlist-confirmation-rates/, CC BY 4.0). For every
//    waiting list × class × WL band the dataset publishes the measured could-travel rate in
//    five time windows before the chart: 2+ weeks, 1–2 weeks, 3–7 days, 1–3 days, under 1 day.
//    Read far-to-near, that is a short time series. The task: given the first three windows,
//    forecast the last two. Six forecasters compete, leave-one-series-out, weighted by the
//    passengers the target cells stand for:
//      persistence       last value carried forward (the baseline for MASE)
//      drift             straight-line extrapolation of the three context points
//      pooled_shift      persistence plus the average far-to-near change of all other series
//      patch_retrieval   foundation-style: nearest neighbours over the other series' z-normalised
//                        contexts, their continuations averaged (same idea as lib/demand.js)
//      logistic_model    the lib/booking.js regression refitted without the held-out series
//      llm_zero_shot     the language model continuing every series in one batched prompt
//
//    Pretrained checkpoints (Chronos, TimesFM, TTM) cannot run in this process: they need a
//    Python runtime and this app deliberately ships with none. They compete anyway, offline:
//    tools/chronos-trajectories.py runs one on the CPU, tools/score-external-trajectories.js
//    stores its forecasts in data/offline-forecasts.json, and those are scored here by the
//    same code, on the same series and the same weights, as every model above. The dataset is
//    fixed, so a stored forecast is as good as a live one — and the page says it was run
//    offline, with the model, its size and how long it took.

const fs = require('fs');
const path = require('path');
const demand = require('./demand');
const booking = require('./booking');
const net = require('./network');

const OFFLINE_FILE = path.join(__dirname, '..', 'data', 'offline-forecasts.json');

const TSFM_MODEL = process.env.RAILINDIA_TSFM_MODEL || 'gemini-3.5-flash-lite';
const CONTEXT_DAYS = 112;   // 16 weeks of history shown to the language model
const LLM_FOLDS = 2;        // backtest folds scored for the LLM (each is one model call)
const FOLD_H = 14;          // same fold length as lib/demand.js
const LLM_TIMEOUT_MS = 45000;

// ---------------------------------------------------------------- LLM plumbing

function llmAvailable() {
  return Boolean(process.env.MANUS_API_URL && process.env.MANUS_API_KEY);
}

async function complete(messages, { maxTokens = 600, temperature = 0, signal } = {}) {
  if (!llmAvailable()) throw Object.assign(new Error('language model not configured'), { code: 'unavailable' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const res = await fetch(`${process.env.MANUS_API_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.MANUS_API_KEY}` },
      body: JSON.stringify({ model: TSFM_MODEL, max_tokens: maxTokens, temperature, messages }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`model call failed: HTTP ${res.status}`);
    const data = await res.json();
    const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof text !== 'string') throw new Error('model returned no text');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// LLMTime encoding: scale so the 90th percentile lands near 150, round, comma-join.
function encode(values) {
  const sorted = Array.from(values).sort((a, b) => a - b);
  const q90 = sorted[Math.floor(0.9 * (sorted.length - 1))] || 1;
  const scale = 150 / q90;
  return { scale, text: Array.from(values, (v) => Math.round(v * scale)).join(', ') };
}

function parseNumbers(text, count) {
  const nums = (text.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter((x) => Number.isFinite(x));
  return nums.slice(0, count);
}

// One zero-shot continuation of a daily series. Small models sometimes stop short, so the
// call is retried a couple of times and the longest answer kept; any positions still missing
// fall back to seasonal naive, so the caller always gets `h` numbers.
async function llmContinue(values, h) {
  const context = Array.from(values.slice(-CONTEXT_DAYS));
  const { scale, text } = encode(context);
  let got = [];
  let lastError = null;
  for (let attempt = 0; attempt < 3 && got.length < h; attempt++) {
    try {
      const reply = await complete([
        { role: 'system', content: 'You are a time-series forecasting engine. You receive a daily series of non-negative integers with weekly seasonality and reply with its continuation only: comma-separated integers, no words, no explanation, no searching.' },
        { role: 'user', content: `Series (one value per day, oldest first):\n${text}\n\nContinue the series with exactly ${h} more values.` },
      ], { maxTokens: Math.max(400, 24 * h), temperature: attempt ? 0.2 : 0 });
      const nums = parseNumbers(reply, h);
      if (nums.length > got.length) got = nums;
    } catch (e) { lastError = e; }
  }
  if (!got.length && lastError) throw lastError;
  got = got.map((x) => Math.max(0, x / scale));
  const fallback = demand.seasonalNaive(Float64Array.from(values), h);
  const out = new Array(h);
  for (let i = 0; i < h; i++) out[i] = got[i] !== undefined ? got[i] : fallback[i];
  return { values: out, returned: got.length };
}

const llmCache = new Map();

// Zero-shot LLM forecast for a route, scored like the leaderboard models.
async function llmForecast(a, b, { horizon = demand.HORIZON } = {}) {
  const end = net.todayIndia();
  const key = `${a}:${b}:${horizon}:${end}:${TSFM_MODEL}`;
  if (llmCache.has(key)) return llmCache.get(key);
  const job = (async () => {
    const { values } = demand.series(a, b, end, demand.HISTORY);
    const naiveScale = demand.scaleMae(values, 6, FOLD_H); // same denominator as the leaderboard
    const foldJobs = [];
    for (let f = LLM_FOLDS; f >= 1; f--) {
      const cut = values.length - f * FOLD_H;
      foldJobs.push(llmContinue(values.slice(0, cut), FOLD_H).then((r) => ({ cut, pred: r.values, returned: r.returned })));
    }
    const [folds, final] = await Promise.all([Promise.all(foldJobs), llmContinue(values, horizon)]);
    const row = { id: 'llm_zero_shot', family: 'llm', mae: 0, rmse: 0, mape: 0, mase: 0, pinball: 0 };
    const base = { mae: 0 };
    for (const f of folds) {
      const actual = values.slice(f.cut, f.cut + FOLD_H);
      const s = demand.score(actual, f.pred, naiveScale);
      for (const k of ['mae', 'rmse', 'mape', 'mase', 'pinball']) row[k] += s[k] / folds.length;
      base.mae += demand.score(actual, demand.seasonalNaive(values.slice(0, f.cut), FOLD_H), naiveScale).mae / folds.length;
    }
    row.gain = (1 - row.mae / base.mae) * 100;
    row.folds = LLM_FOLDS;
    row.model = TSFM_MODEL;
    const out = {
      from: net.stations[a][0], to: net.stations[b][0],
      horizon, model: TSFM_MODEL, contextDays: CONTEXT_DAYS, folds: LLM_FOLDS,
      returned: final.returned,
      forecast: final.values.map((x) => Math.round(x)),
      leaderboardRow: row,
      available: true,
    };
    llmCache.set(key, out);
    if (llmCache.size > 60) llmCache.delete(llmCache.keys().next().value);
    return out;
  })();
  llmCache.set(key, job);
  try { return await job; }
  catch (e) { llmCache.delete(key); throw e; }
}

// ---------------------------------------------------------------- trajectories

const ORDER = ['2+ weeks', '1–2 weeks', '3–7 days', '1–3 days', 'Under 1 day'];
const CONTEXT = 3;  // windows given
const TARGET = 2;   // windows to forecast
const rateOf = (c) => (100 * (c.confirmed + c.rac)) / c.passengers;

let SERIES = null;
// Every list × class × WL band that was measured in all five windows, far-to-near.
function trajectories() {
  if (SERIES) return SERIES;
  const groups = new Map();
  for (const c of booking.CELLS) {
    const k = `${c.list}|${c.cls}|${c.wlFrom}`;
    if (!groups.has(k)) groups.set(k, { key: k, list: c.list, cls: c.cls, className: c.className, wlFrom: c.wlFrom, wlTo: c.wlTo, cells: {} });
    groups.get(k).cells[c.window] = c;
  }
  SERIES = [...groups.values()]
    .filter((g) => ORDER.every((w) => g.cells[w]))
    .map((g) => ({
      key: g.key, list: g.list, cls: g.cls, className: g.className,
      band: g.wlTo > g.wlFrom ? `${g.wlFrom}–${Math.round(g.wlTo)}` : `${g.wlFrom}+`,
      cells: ORDER.map((w) => g.cells[w]),
      values: ORDER.map((w) => rateOf(g.cells[w])),
      passengers: ORDER.map((w) => g.cells[w].passengers),
    }));
  return SERIES;
}

const clip = (x) => Math.max(0, Math.min(100, x));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);

function zNorm(ctx) {
  const m = mean(ctx);
  const sd = Math.max(Math.sqrt(mean(ctx.map((x) => (x - m) ** 2))), 2); // floor so flat series do not blow up
  return { m, sd, z: ctx.map((x) => (x - m) / sd) };
}

// Each model: (series, others) -> TARGET predictions, where `others` excludes the series itself.
const TRAJECTORY_MODELS = [
  { id: 'persistence', family: 'baseline', run: (s) => [s.values[CONTEXT - 1], s.values[CONTEXT - 1]] },
  {
    id: 'drift', family: 'classical',
    run: (s) => {
      const c = s.values.slice(0, CONTEXT);
      const slope = (c[CONTEXT - 1] - c[0]) / (CONTEXT - 1);
      return [clip(c[CONTEXT - 1] + slope), clip(c[CONTEXT - 1] + 2 * slope)];
    },
  },
  {
    id: 'pooled_shift', family: 'classical',
    run: (s, others) => {
      const last = s.values[CONTEXT - 1];
      const out = [];
      for (let t = 0; t < TARGET; t++) {
        let num = 0, den = 0;
        for (const o of others) { const w = o.passengers[CONTEXT + t]; num += w * (o.values[CONTEXT + t] - o.values[CONTEXT - 1]); den += w; }
        out.push(clip(last + (den ? num / den : 0)));
      }
      return out;
    },
  },
  {
    id: 'patch_retrieval', family: 'foundation',
    run: (s, others, k = 8) => {
      const { m, sd, z } = zNorm(s.values.slice(0, CONTEXT));
      // class and list are part of the "patch": neighbours from the same class/list count more
      const scored = others.map((o) => {
        const oz = zNorm(o.values.slice(0, CONTEXT));
        let d = 0;
        for (let i = 0; i < CONTEXT; i++) d += (z[i] - oz.z[i]) ** 2;
        d += (o.cls === s.cls ? 0 : 0.6) + (o.list === s.list ? 0 : 0.6);
        return { o, oz, d };
      }).sort((x, y) => x.d - y.d).slice(0, k);
      const out = [];
      for (let t = 0; t < TARGET; t++) {
        let num = 0, den = 0;
        for (const { o, oz, d } of scored) {
          const w = Math.exp(-d) * Math.sqrt(o.passengers[CONTEXT + t]);
          num += w * ((o.values[CONTEXT + t] - oz.m) / oz.sd); den += w;
        }
        out.push(clip(m + sd * (den ? num / den : 0)));
      }
      return out;
    },
  },
  {
    id: 'logistic_model', family: 'ml',
    run: (s) => {
      const held = new Set(s.cells);
      const w = booking.fit(booking.CELLS.filter((c) => !held.has(c)), booking.COULD);
      return s.cells.slice(CONTEXT).map((c) => clip(100 * booking.logistic(booking.dot(w, booking.vector(c)))));
    },
  },
];

function scoreTrajectories(series, preds) {
  // preds: Map(key -> [TARGET numbers]); passenger-weighted over the target cells.
  let mae = 0, mse = 0, wsum = 0, within = 0, withinN = 0, dirHit = 0, dirN = 0;
  series.forEach((s) => {
    const p = preds.get(s.key);
    if (!p) return;
    for (let t = 0; t < TARGET; t++) {
      const cell = s.cells[CONTEXT + t], actual = s.values[CONTEXT + t], w = cell.passengers;
      const e = actual - p[t];
      mae += w * Math.abs(e); mse += w * e * e; wsum += w;
      if (cell.enough && cell.couldTravelPct !== null) { withinN += w; if (p[t] >= cell.ci[0] && p[t] <= cell.ci[1]) within += w; }
      const last = s.values[CONTEXT - 1];
      if (Math.abs(actual - last) >= 3) { dirN += w; if (Math.sign(actual - last) === Math.sign(p[t] - last)) dirHit += w; }
    }
  });
  return {
    mae: mae / wsum, rmse: Math.sqrt(mse / wsum),
    withinCi: withinN ? within / withinN : null,
    directionHit: dirN ? dirHit / dirN : null,
    scored: preds.size,
  };
}

let TRAJ = null;
// Forecasts produced outside this process and checked in. A model only joins the leaderboard
// if the file covers every series with two usable numbers: a partial run would be scored on an
// easier subset than everything it is compared with.
function offlineModels(series) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(OFFLINE_FILE, 'utf8')); } catch { return []; }
  return (doc.models || []).map((m) => {
    const preds = m.predictions || {};
    const usable = series.every((s) => Array.isArray(preds[s.key]) && preds[s.key].length >= TARGET
      && preds[s.key].slice(0, TARGET).every((v) => Number.isFinite(Number(v))));
    if (!m.id || !usable) return null;
    return {
      id: m.id,
      family: m.family || 'foundation',
      // Tried and kept out of the leaderboard, but still shown on the comparison page.
      compareOnly: Boolean(m.compareOnly),
      offline: {
        model: m.model || m.id,
        parameters: m.parameters || null,
        device: m.device || 'cpu',
        seconds: Number.isFinite(m.seconds) ? m.seconds : null,
        secondsPerSeries: Number.isFinite(m.secondsPerSeries) ? m.secondsPerSeries : null,
        ran: m.ran || null,
        unreadable: Number.isFinite(m.unreadable) ? m.unreadable : null,
      },
      run: (s) => preds[s.key].slice(0, TARGET).map((v) => clip(Number(v))),
    };
  }).filter(Boolean);
}

function trajectoryBenchmark() {
  if (TRAJ) return TRAJ;
  const series = trajectories();
  const offline = offlineModels(series).filter((m) => !m.compareOnly);
  const models = [...TRAJECTORY_MODELS, ...offline];
  const predsByModel = new Map(models.map((m) => [m.id, new Map()]));
  // Wall time of the forecasts themselves, so the page can say what each model costs.
  const nanos = new Map(models.map((m) => [m.id, 0n]));
  for (const s of series) {
    const others = series.filter((o) => o !== s);
    for (const m of models) {
      const t0 = process.hrtime.bigint();
      const p = m.run(s, others);
      nanos.set(m.id, nanos.get(m.id) + (process.hrtime.bigint() - t0));
      predsByModel.get(m.id).set(s.key, p);
    }
  }
  const rows = models.map((m) => ({
    id: m.id, family: m.family, ...scoreTrajectories(series, predsByModel.get(m.id)),
    // An offline model's own measured time, not the microseconds it costs to read it back here.
    msPerSeries: m.offline
      ? (m.offline.secondsPerSeries === null ? null : m.offline.secondsPerSeries * 1000)
      : Number(nanos.get(m.id)) / 1e6 / series.length,
    ...(m.offline ? { offline: m.offline } : {}),
  }));
  const baseline = rows.find((r) => r.id === 'persistence');
  for (const r of rows) { r.mase = r.mae / baseline.mae; r.gain = (1 - r.mae / baseline.mae) * 100; }
  rows.sort((a, b) => a.mae - b.mae);
  // A few well-measured series to draw, with every model's continuation.
  const examples = [...series].sort((a, b) => b.passengers[CONTEXT + 1] - a.passengers[CONTEXT + 1]).slice(0, 8)
    .map((s) => ({
      key: s.key, list: s.list, cls: s.cls, className: s.className, band: s.band,
      windows: ORDER, actual: s.values.map((v) => Math.round(v * 10) / 10), passengers: s.passengers,
      predictions: Object.fromEntries(models.map((m) => [m.id, predsByModel.get(m.id).get(s.key).map((v) => Math.round(v * 10) / 10)])),
    }));
  const targetPassengers = series.reduce((s, x) => s + x.passengers[CONTEXT] + x.passengers[CONTEXT + 1], 0);
  TRAJ = {
    series: series.length, context: ORDER.slice(0, CONTEXT), target: ORDER.slice(CONTEXT), targetPassengers,
    models: rows, examples, llm: { available: false, model: TSFM_MODEL },
    source: booking.SOURCE,
  };
  TRAJ._preds = predsByModel; // kept for the LLM merge below, stripped before sending
  return TRAJ;
}

let llmTrajPromise = null;
// Adds the language model as a sixth competitor, one batched prompt for all series.
async function llmTrajectories(attempt = 0) {
  const series = trajectories();
  const lines = series.map((s, i) => `S${i + 1}: ${s.values.slice(0, CONTEXT).map((v) => Math.round(v)).join(', ')}`).join('\n');
  let parsed;
  try {
    const reply = await complete([
      { role: 'system', content: 'You are a time-series forecasting engine. Each line is a short series of percentages measured at 2+ weeks, 1–2 weeks and 3–7 days before an event. Forecast the next two readings (1–3 days and under 1 day) for every line. Reply with JSON only: an object mapping each series id to an array of two numbers.' },
      { role: 'user', content: lines },
    ], { maxTokens: Math.max(1500, 30 * series.length) });
    parsed = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
  } catch (e) {
    if (attempt < 2) return llmTrajectories(attempt + 1);
    throw e;
  }
  const preds = new Map();
  series.forEach((s, i) => {
    const p = parsed[`S${i + 1}`];
    if (Array.isArray(p) && p.length >= TARGET && p.slice(0, TARGET).every((x) => Number.isFinite(Number(x)))) preds.set(s.key, p.slice(0, TARGET).map((x) => clip(Number(x))));
  });
  return preds;
}

async function trajectoryReport({ withLlm = true } = {}) {
  const base = trajectoryBenchmark();
  const out = { ...base };
  delete out._preds;
  out.models = base.models.map((r) => ({ ...r }));
  out.examples = base.examples.map((e) => ({ ...e, predictions: { ...e.predictions } }));
  if (!withLlm || !llmAvailable()) return out;
  try {
    if (!llmTrajPromise) llmTrajPromise = llmTrajectories().catch((e) => { llmTrajPromise = null; throw e; });
    const preds = await llmTrajPromise;
    const series = trajectories();
    const row = { id: 'llm_zero_shot', family: 'llm', ...scoreTrajectories(series, preds) };
    const baseline = out.models.find((r) => r.id === 'persistence');
    row.mase = row.mae / baseline.mae; row.gain = (1 - row.mae / baseline.mae) * 100;
    out.models.push(row);
    out.models.sort((a, b) => a.mae - b.mae);
    for (const e of out.examples) if (preds.has(e.key)) e.predictions.llm_zero_shot = preds.get(e.key).map((v) => Math.round(v * 10) / 10);
    out.llm = { available: true, model: TSFM_MODEL, scored: preds.size };
  } catch (e) {
    out.llm = { available: false, model: TSFM_MODEL, error: e.message };
  }
  return out;
}

// ------------------------------------------------------- the comparison page

// Every model that has ever been scored on this split, in-process or stored, including the
// ones that did badly enough to be kept off the leaderboard. Each row carries the accuracy
// numbers, how often it lands inside the published interval, and what it costs to run: the
// in-process models are timed here, a stored model reports the time its own run took.
function cpuComparison() {
  const series = trajectories();
  const bench = trajectoryBenchmark();
  const baseline = bench.models.find((r) => r.id === 'persistence');
  const rows = bench.models.map((r) => ({ ...r, onLeaderboard: true }));

  for (const m of offlineModels(series).filter((m) => m.compareOnly)) {
    const preds = new Map(series.map((s) => [s.key, m.run(s)]));
    const score = scoreTrajectories(series, preds);
    rows.push({
      id: m.id, family: m.family, ...score,
      mase: score.mae / baseline.mae, gain: (1 - score.mae / baseline.mae) * 100,
      msPerSeries: m.offline.secondsPerSeries === null ? null : m.offline.secondsPerSeries * 1000,
      offline: m.offline, onLeaderboard: false,
    });
  }

  rows.sort((a, b) => a.mae - b.mae);
  return {
    series: series.length,
    targetPassengers: bench.targetPassengers,
    context: bench.context,
    target: bench.target,
    models: rows,
    source: bench.source,
    llm: { model: TSFM_MODEL },
  };
}

module.exports = {
  llmForecast, llmAvailable, trajectoryReport, trajectoryBenchmark, trajectories, cpuComparison,
  TRAJECTORY_MODELS, TSFM_MODEL, CONTEXT_DAYS, ORDER,
  // for tests
  encode, parseNumbers, scoreTrajectories,
};
