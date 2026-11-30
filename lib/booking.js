// Will a waitlisted ticket clear? Fitted on measured outcomes, not guesses.
//
// Training data: PNR Predict's public "Waitlist confirmation rates" dataset — 5,952 waitlisted
// passengers on 2,824 waitlists across 1,379 trains, each read before the chart was prepared and
// again after it (journeys 11 Oct – 14 Nov 2026, CC BY 4.0, cached in
// data/waitlist-confirmation-rates.csv). Each row of that file is a cell: waiting list × class ×
// time window × WL band, with the passenger counts that confirmed, went RAC or stayed waitlisted.
//
// The published table is a lookup: thin cells are suppressed and nothing sits between the bands.
// This module fits two binomial logistic regressions over the same counts, so any WL number, class,
// list and lead time gets an answer, and the fit is reported against the observed cells.
//   1. could travel  — a confirmed berth or RAC at the chart (a fully waitlisted e-ticket is cancelled)
//   2. confirmed berth — a berth of your own

const fs = require('fs');
const path = require('path');
const net = require('./network');

const SOURCE = {
  name: 'PNR Predict — Waitlist confirmation rates',
  url: 'https://pnrpredict.com/data/waitlist-confirmation-rates/',
  licence: 'CC BY 4.0',
  updated: '2026-11-14',
  window: '2026-10-11 to 2026-11-14',
};

const CLASSES = ['SL', '3A', '3E', '2A', '1A', 'CC', '2S'];
const LISTS = ['GNWL', 'RLWL', 'PQWL', 'TQWL', 'RQWL'];

// ---- the dataset ------------------------------------------------------------

function parseCsv(text) {
  const [head, ...lines] = text.trim().split('\n');
  const cols = head.split(',');
  return lines.map((line) => Object.fromEntries(line.split(',').map((v, i) => [cols[i], v])));
}

const RAW = parseCsv(fs.readFileSync(path.join(__dirname, '..', 'data', 'waitlist-confirmation-rates.csv'), 'utf8'));

// Cells with a real waiting list, class, WL band and time window — the ones we can learn from.
const CELLS = RAW.filter((r) => r.waiting_list !== 'all' && r.class !== 'all'
  && r.current_wl_from !== 'all' && r.days_from !== 'all' && Number(r.passengers) > 0)
  .map((r) => {
    const wlFrom = Number(r.current_wl_from);
    const wlTo = r.current_wl_to ? Number(r.current_wl_to) : wlFrom * 1.4;
    const dFrom = Number(r.days_from);
    const dTo = r.days_to ? Number(r.days_to) : dFrom * 1.5;
    return {
      list: r.waiting_list, cls: r.class, className: r.class_name,
      window: r.days_before_chart, wlFrom, wlTo, dFrom, dTo,
      wlMid: Math.sqrt(wlFrom * wlTo), dMid: (dFrom + dTo) / 2,
      passengers: Number(r.passengers), waitlists: Number(r.train_runs), trains: Number(r.trains),
      confirmed: Number(r.confirmed), rac: Number(r.rac), notConfirmed: Number(r.not_confirmed),
      couldTravelPct: r.could_travel_pct === '' ? null : Number(r.could_travel_pct),
      ci: [Number(r.could_travel_ci95_low), Number(r.could_travel_ci95_high)],
      berthPct: r.confirmed_berth_pct === '' ? null : Number(r.confirmed_berth_pct),
      enough: r.enough_data === 'yes',
    };
  });

// Headline numbers for the dataset. The CSV has no single total row and its cells overlap
// (a passenger read twice appears in two time windows), so the study totals are taken from the
// source page, and `observations` counts the passenger-readings actually fitted.
const TOTALS = {
  passengers: 5952, waitlists: 2824, trains: 1379, gnwlCouldTravelPct: 67,
  cells: CELLS.length,
  observations: CELLS.reduce((s, c) => s + c.passengers, 0),
};

// ---- features ---------------------------------------------------------------

const FEATURES = [
  'intercept', 'waitlist', 'leadTime', 'waitlistXlead',
  ...CLASSES.map((c) => 'class_' + c),
  ...LISTS.slice(1).map((l) => 'list_' + l),
];
const P = FEATURES.length;

function vector({ wlMid, dMid, cls, list }) {
  const v = new Float64Array(P);
  const lw = Math.log(Math.max(wlMid, 1));
  const ld = Math.log1p(Math.max(dMid, 0));
  v[0] = 1; v[1] = lw; v[2] = ld; v[3] = lw * ld;
  const ci = CLASSES.indexOf(cls);
  if (ci >= 0) v[4 + ci] = 1;
  const li = LISTS.indexOf(list);
  if (li > 0) v[4 + CLASSES.length + li - 1] = 1;
  return v;
}

const logistic = (z) => 1 / (1 + Math.exp(-z));
const dot = (w, x) => { let s = 0; for (let j = 0; j < P; j++) s += w[j] * x[j]; return s; };

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-9;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (M[i][i] || 1e-9));
}

// Binomial logistic regression by IRLS (Newton steps) on cell counts, with ridge shrinkage
// so the thin cells cannot run away.
function fit(cells, successOf, lambda = 1.5, steps = 40) {
  const X = cells.map((c) => vector(c));
  const succ = cells.map(successOf);
  const n = cells.map((c) => c.passengers);
  const w = new Float64Array(P);
  for (let it = 0; it < steps; it++) {
    const H = Array.from({ length: P }, () => new Array(P).fill(0));
    const g = new Array(P).fill(0);
    for (let i = 0; i < cells.length; i++) {
      const p = logistic(dot(w, X[i]));
      const resid = succ[i] - n[i] * p;
      const weight = n[i] * p * (1 - p) + 1e-9;
      for (let a = 0; a < P; a++) {
        g[a] += resid * X[i][a];
        for (let b = 0; b < P; b++) H[a][b] += weight * X[i][a] * X[i][b];
      }
    }
    for (let a = 1; a < P; a++) { g[a] -= lambda * w[a]; H[a][a] += lambda; }
    const step = solve(H, g);
    let move = 0;
    for (let a = 0; a < P; a++) { w[a] += step[a]; move += Math.abs(step[a]); }
    if (move < 1e-7) break;
  }
  return w;
}

// ---- scoring ----------------------------------------------------------------

function metrics(cells, prob, successOf) {
  let n = 0, succ = 0, ll = 0, brier = 0, baseLl = 0, gap = 0, gapN = 0;
  cells.forEach((c, i) => { n += c.passengers; succ += successOf(c); });
  const base = succ / n;
  cells.forEach((c, i) => {
    const p = Math.min(Math.max(prob[i], 1e-6), 1 - 1e-6);
    const s = successOf(c), f = c.passengers - s;
    ll -= s * Math.log(p) + f * Math.log(1 - p);
    baseLl -= s * Math.log(base) + f * Math.log(1 - base);
    brier += s * (1 - p) ** 2 + f * p ** 2;
    if (c.enough && c.couldTravelPct !== null) { gap += Math.abs(p * 100 - c.couldTravelPct) * c.passengers; gapN += c.passengers; }
  });
  // AUC over the passengers the cells stand for: sort cells by prediction, accumulate.
  const order = cells.map((c, i) => [prob[i], successOf(c), c.passengers - successOf(c)]).sort((a, b) => a[0] - b[0]);
  let negSoFar = 0, area = 0, pos = 0, neg = 0;
  for (const [, s, f] of order) { area += s * (negSoFar + f / 2); negSoFar += f; pos += s; neg += f; }
  // Calibration in ten bins, weighted by passengers.
  const bins = Array.from({ length: 10 }, (_, i) => ({ bin: i / 10, n: 0, predicted: 0, actual: 0 }));
  cells.forEach((c, i) => {
    const b = bins[Math.min(9, Math.floor(prob[i] * 10))];
    b.n += c.passengers; b.predicted += prob[i] * c.passengers; b.actual += successOf(c);
  });
  for (const b of bins) if (b.n) { b.predicted /= b.n; b.actual /= b.n; }
  return {
    observations: n, baseRate: base,
    logLoss: ll / n, baselineLogLoss: baseLl / n,
    skill: 1 - (ll / n) / (baseLl / n),
    brier: brier / n, auc: pos && neg ? area / (pos * neg) : 0.5,
    meanGapToObserved: gapN ? gap / gapN : null,
    calibration: bins.filter((b) => b.n > 0),
  };
}

// Four-fold cross-validation, folds split by cell so no cell is scored by a fit that saw it.
function crossValidate(successOf) {
  const folds = 4;
  const prob = new Array(CELLS.length);
  for (let f = 0; f < folds; f++) {
    const train = CELLS.filter((_, i) => i % folds !== f);
    const w = fit(train, successOf);
    CELLS.forEach((c, i) => { if (i % folds === f) prob[i] = logistic(dot(w, vector(c))); });
  }
  return metrics(CELLS, prob, successOf);
}

const COULD = (c) => c.confirmed + c.rac;
const BERTH = (c) => c.confirmed;

let MODEL = null;
function model() {
  if (MODEL) return MODEL;
  const wCould = fit(CELLS, COULD);
  const wBerth = fit(CELLS, BERTH);
  // Passenger-weighted feature means, so a contribution reads as "versus the average booking".
  const mu = new Float64Array(P);
  let total = 0;
  for (const c of CELLS) { const x = vector(c); total += c.passengers; for (let j = 0; j < P; j++) mu[j] += x[j] * c.passengers; }
  for (let j = 0; j < P; j++) mu[j] /= total;
  MODEL = {
    wCould, wBerth, mu,
    cv: { couldTravel: crossValidate(COULD), confirmedBerth: crossValidate(BERTH) },
    inSample: metrics(CELLS, CELLS.map((c) => logistic(dot(wCould, vector(c)))), COULD),
  };
  return MODEL;
}

// ---- lookup against the published table -------------------------------------

const WINDOWS = [
  { max: 1, label: 'Under 1 day', dMid: 0.5 },
  { max: 3, label: '1–3 days', dMid: 2 },
  { max: 7, label: '3–7 days', dMid: 5 },
  { max: 14, label: '1–2 weeks', dMid: 10.5 },
  { max: Infinity, label: '2+ weeks', dMid: 21 },
];
const windowFor = (days) => WINDOWS.find((w) => days < w.max) || WINDOWS[WINDOWS.length - 1];

function observedCell(list, cls, wl, days) {
  const win = windowFor(days);
  const hit = CELLS.find((c) => c.list === list && c.cls === cls && c.window === win.label
    && wl >= c.wlFrom && wl <= (c.wlTo >= c.wlFrom ? Math.ceil(c.wlTo) : Infinity));
  if (!hit) return null;
  return {
    window: hit.window,
    band: hit.wlTo > hit.wlFrom ? `${hit.wlFrom}–${Math.round(hit.wlTo)}` : `${hit.wlFrom}+`,
    passengers: hit.passengers, waitlists: hit.waitlists, trains: hit.trains,
    couldTravelPct: hit.couldTravelPct, berthPct: hit.berthPct,
    ci: hit.ci, enough: hit.enough,
  };
}

// ---- prediction -------------------------------------------------------------

function bandOf(p) {
  if (p >= 0.8) return 'likely';
  if (p >= 0.55) return 'probable';
  if (p >= 0.3) return 'borderline';
  return 'unlikely';
}

function predict({ from, to, date, cls = 'SL', quota = 'GNWL', waitlist = 20, days = null }) {
  if (!CLASSES.includes(cls)) return { error: 'class must be one of ' + CLASSES.join(', ') };
  if (!LISTS.includes(quota)) return { error: 'quota must be one of ' + LISTS.join(', ') };
  const list = quota;
  const wl = Math.max(1, Math.min(300, Math.round(Number(waitlist) || 20)));

  const today = net.todayIndia();
  let day = null, leadDays;
  if (days !== null && days !== undefined && days !== '') leadDays = Math.max(0, Math.min(120, Number(days)));
  else {
    day = date ? net.parseDate(date) : today + 7;
    if (day === null) return { error: 'date must be a real date as YYYY-MM-DD' };
    // The chart is prepared the evening before a morning train, so a travel date is
    // roughly half a day closer to the chart than it is to departure.
    leadDays = Math.max(0, day - today - 0.5);
  }

  const m = model();
  const x = vector({ wlMid: wl, dMid: leadDays, cls, list });
  const pCould = logistic(dot(m.wCould, x));
  // First AC, chair car and second sitting have no RAC, so "could travel" is the berth.
  const hasRac = !['1A', 'CC', '2S'].includes(cls);
  const pBerth = hasRac ? logistic(dot(m.wBerth, x)) : pCould;

  const contributions = [];
  for (let j = 1; j < P; j++) {
    // A one-hot only explains the ticket when the ticket is in that category.
    if (/^(class|list)_/.test(FEATURES[j]) && x[j] === 0) continue;
    const effect = m.wCould[j] * (x[j] - m.mu[j]);
    if (Math.abs(effect) > 0.03) contributions.push({ feature: FEATURES[j], effect });
  }
  contributions.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));

  let breakeven = null;
  for (let n = 1; n <= 300; n++) {
    if (logistic(dot(m.wCould, vector({ wlMid: n, dMid: leadDays, cls, list }))) < 0.5) { breakeven = n - 1; break; }
  }
  const curve = [1, 3, 5, 8, 12, 18, 25, 35, 50, 70, 100, 140, 200].map((n) => ({
    waitlist: n,
    probability: logistic(dot(m.wCould, vector({ wlMid: n, dMid: leadDays, cls, list }))),
    berth: logistic(dot(m.wBerth, vector({ wlMid: n, dMid: leadDays, cls, list }))),
  }));
  // What waiting changes: the same ticket seen at each published time window.
  const overTime = WINDOWS.map((w) => ({
    window: w.label, days: w.dMid,
    probability: logistic(dot(m.wCould, vector({ wlMid: wl, dMid: w.dMid, cls, list }))),
  }));

  // Route context from the timetable — not a model input, the dataset has no route in it.
  let context = null;
  const a = net.codeToIdx.get(String(from || '').toUpperCase());
  const b = net.codeToIdx.get(String(to || '').toUpperCase());
  if (a !== undefined && b !== undefined && day !== null) {
    context = { from: net.stations[a][0], to: net.stations[b][0], fromName: net.stations[a][1], toName: net.stations[b][1],
      directTrains: net.directTrains(a, b, day).length };
  }

  return {
    cls, quota: list, waitlist: wl, leadDays: Math.round(leadDays * 10) / 10,
    date: day === null ? null : net.dayToIso(day),
    window: windowFor(leadDays).label,
    probability: pCould, berthProbability: pBerth, band: bandOf(pCould),
    hasRac,
    observed: observedCell(list, cls, wl, leadDays),
    contributions: contributions.slice(0, 6),
    breakeven, curve, overTime, context,
    model: { auc: m.cv.couldTravel.auc, skill: m.cv.couldTravel.skill, observations: TOTALS.observations },
    source: SOURCE,
  };
}

function report() {
  const m = model();
  return {
    source: SOURCE, totals: TOTALS, features: P,
    metrics: m.cv.couldTravel, berthMetrics: m.cv.confirmedBerth,
    weights: FEATURES.map((f, j) => ({ feature: f, weight: m.wCould[j] }))
      .filter((w) => w.feature !== 'intercept')
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 10),
    classes: CLASSES, lists: LISTS,
    // The observed table beside the fitted curve, for the classes with the most data.
    observed: CELLS.filter((c) => c.enough && c.list === 'GNWL')
      .map((c) => ({ cls: c.cls, window: c.window, wl: `${c.wlFrom}–${c.wlTo ? Math.round(c.wlTo) : ''}`,
        observedPct: c.couldTravelPct, modelPct: Math.round(logistic(dot(m.wCould, vector(c))) * 100),
        passengers: c.passengers })),
  };
}

module.exports = {
  predict, report, CLASSES, LISTS, FEATURES, SOURCE, TOTALS,
  // internals shared with lib/tsfm.js and the tests
  CELLS, WINDOWS, fit, vector, logistic, dot, COULD, BERTH, observedCell, bandOf,
};
