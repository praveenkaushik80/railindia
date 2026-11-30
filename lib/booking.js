// "Will this booking actually get a seat?" — a logistic-regression classifier that turns a
// waitlist position into a confirmation probability, with the usual classification report
// (accuracy, ROC AUC, log loss, Brier score, calibration) and per-booking explanations.
//
// Indian Railways does not publish historical PNR outcomes, so the training set is simulated
// from the timetable and the demand model in lib/demand.js: lead time, quota, class, how
// crowded the route is on that date, and how far down the waitlist the passenger sits. The
// training loop, the metrics and the explanations are ordinary machine learning and would run
// unchanged on real PNR history.

const net = require('./network');
const demand = require('./demand');

const CLASSES = ['SL', '3A', '2A', '1A', 'CC', '2S'];
const QUOTAS = ['GN', 'TQ', 'LD', 'SS'];
const TRAIN_TYPES = ['superfast', 'express', 'passenger'];

// Seats that typically clear from a waitlist before the chart is prepared, by class.
const CLEARANCE = { SL: 1.0, '3A': 0.72, '2A': 0.5, '1A': 0.3, CC: 0.78, '2S': 1.25 };
const QUOTA_EFFECT = { GN: 0, TQ: 0.9, LD: 0.45, SS: 0.35 };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const logistic = (z) => 1 / (1 + Math.exp(-z));

// ---- features -------------------------------------------------------------
// Names are kept alongside the vector so a prediction can be explained.
const FEATURES = [
  'leadTime', 'waitlist', 'waitlistPerDay', 'demandRatio', 'festival',
  'weekend', 'routeSupply', 'clearance',
  ...CLASSES.map((c) => 'class_' + c),
  ...QUOTAS.slice(1).map((q) => 'quota_' + q),
  ...TRAIN_TYPES.slice(1).map((t) => 'type_' + t),
];

function vector({ leadDays, waitlist, demandRatio, festival, weekend, directTrains, cls, quota, type }) {
  const v = new Float64Array(FEATURES.length);
  v[0] = Math.log1p(leadDays);
  v[1] = Math.log1p(waitlist);
  v[2] = waitlist / Math.max(leadDays, 1);
  v[3] = demandRatio;
  v[4] = festival;
  v[5] = weekend;
  v[6] = Math.log1p(directTrains);
  v[7] = CLEARANCE[cls];
  v[8 + CLASSES.indexOf(cls)] = 1;
  const qi = QUOTAS.indexOf(quota);
  if (qi > 0) v[8 + CLASSES.length + qi - 1] = 1;
  const ti = TRAIN_TYPES.indexOf(type);
  if (ti > 0) v[8 + CLASSES.length + QUOTAS.length - 1 + ti - 1] = 1;
  return v;
}

// The ground truth the classifier has to recover: how much of the waitlist clears.
function label(row, r) {
  const seatsFreed = CLEARANCE[row.cls] * (14 + 1.6 * row.leadDays) / Math.max(row.demandRatio, 0.4);
  const tatkal = QUOTA_EFFECT[row.quota] * 18;
  const crowd = 26 * row.festival + 7 * row.weekend;
  const margin = seatsFreed + tatkal + 2.2 * Math.log1p(row.directTrains) - row.waitlist - crowd;
  return logistic(margin / 9 + 0.55 * (r() - 0.5)) > 0.5 ? 1 : 0;
}

function sampleRow(r, today) {
  const cls = CLASSES[Math.floor(r() * CLASSES.length)];
  const quota = QUOTAS[Math.floor(r() * (r() < 0.75 ? 1 : QUOTAS.length))];
  const type = TRAIN_TYPES[Math.floor(r() * TRAIN_TYPES.length)];
  const leadDays = Math.floor(r() ** 1.7 * 60);
  const day = today + leadDays;
  const festival = Math.max(0, demand.festivalPull(day).pull);
  const dow = ((day + 4) % 7 + 7) % 7;
  return {
    leadDays,
    waitlist: 1 + Math.floor(r() ** 1.5 * 120),
    demandRatio: 0.75 + 0.6 * r() + 0.5 * festival,
    festival,
    weekend: dow === 0 || dow === 5 ? 1 : 0,
    directTrains: Math.floor(r() * 18),
    cls, quota, type,
  };
}

// ---- training -------------------------------------------------------------

function train({ rows = 12000, epochs = 160, lr = 0.35, l2 = 1e-3 } = {}) {
  const r = rng(0x5eed1234);
  const today = net.todayIndia();
  const X = [], y = [];
  for (let i = 0; i < rows; i++) {
    const row = sampleRow(r, today);
    X.push(vector(row));
    y.push(label(row, r));
  }
  // Standardise so the learned weights are comparable and can be read as importances.
  const p = FEATURES.length;
  const mu = new Float64Array(p), sd = new Float64Array(p).fill(1);
  for (const x of X) for (let j = 0; j < p; j++) mu[j] += x[j] / X.length;
  for (const x of X) for (let j = 0; j < p; j++) sd[j] += ((x[j] - mu[j]) ** 2) / X.length;
  for (let j = 0; j < p; j++) sd[j] = Math.sqrt(Math.max(sd[j] - 1, 1e-6)) || 1;
  const Z = X.map((x) => Float64Array.from(x, (v, j) => (v - mu[j]) / sd[j]));

  const cut = Math.floor(rows * 0.75);          // chronological-style holdout
  const w = new Float64Array(p); let b = 0;
  for (let e = 0; e < epochs; e++) {
    const gw = new Float64Array(p); let gb = 0;
    for (let i = 0; i < cut; i++) {
      let z = b;
      for (let j = 0; j < p; j++) z += w[j] * Z[i][j];
      const err = logistic(z) - y[i];
      for (let j = 0; j < p; j++) gw[j] += err * Z[i][j];
      gb += err;
    }
    for (let j = 0; j < p; j++) w[j] -= (lr * (gw[j] / cut + l2 * w[j]));
    b -= lr * (gb / cut);
  }

  const predict = (z) => { let s = b; for (let j = 0; j < p; j++) s += w[j] * z[j]; return logistic(s); };
  const test = Z.slice(cut).map(predict);
  const truth = y.slice(cut);
  return { w, b, mu, sd, metrics: evaluate(truth, test), rows, holdout: truth.length,
    weights: FEATURES.map((f, j) => ({ feature: f, weight: w[j] }))
      .sort((a, c) => Math.abs(c.weight) - Math.abs(a.weight)) };
}

function evaluate(truth, prob) {
  const n = truth.length;
  let tp = 0, fp = 0, tn = 0, fn = 0, ll = 0, brier = 0;
  for (let i = 0; i < n; i++) {
    const p = Math.min(Math.max(prob[i], 1e-6), 1 - 1e-6);
    ll -= truth[i] ? Math.log(p) : Math.log(1 - p);
    brier += (p - truth[i]) ** 2;
    if (p >= 0.5) { truth[i] ? tp++ : fp++; } else { truth[i] ? fn++ : tn++; }
  }
  // ROC AUC from the rank of the positive cases.
  const order = prob.map((p, i) => [p, truth[i]]).sort((a, b) => a[0] - b[0]);
  let rankSum = 0, pos = 0;
  order.forEach(([, t], i) => { if (t) { rankSum += i + 1; pos++; } });
  const neg = n - pos;
  const auc = pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;
  // Calibration: in each probability bin, does the predicted rate match the real one?
  const bins = Array.from({ length: 10 }, (_, i) => ({ bin: i / 10, n: 0, predicted: 0, actual: 0 }));
  for (let i = 0; i < n; i++) {
    const b = bins[Math.min(9, Math.floor(prob[i] * 10))];
    b.n++; b.predicted += prob[i]; b.actual += truth[i];
  }
  for (const b of bins) { if (b.n) { b.predicted /= b.n; b.actual /= b.n; } }
  return {
    accuracy: (tp + tn) / n,
    precision: tp / (tp + fp || 1),
    recall: tp / (tp + fn || 1),
    f1: (2 * tp) / (2 * tp + fp + fn || 1),
    auc, logLoss: ll / n, brier: brier / n,
    confusion: { tp, fp, tn, fn },
    calibration: bins.filter((b) => b.n > 0),
    positiveRate: pos / n,
  };
}

let MODEL = null;
const model = () => (MODEL || (MODEL = train()));

// ---- prediction -----------------------------------------------------------

function band(p) {
  if (p >= 0.8) return 'likely';
  if (p >= 0.55) return 'probable';
  if (p >= 0.3) return 'borderline';
  return 'unlikely';
}

function predict({ from, to, date, cls = 'SL', quota = 'GN', waitlist = 20, type = 'express' }) {
  const a = net.codeToIdx.get(String(from || '').toUpperCase());
  const b = net.codeToIdx.get(String(to || '').toUpperCase());
  if (a === undefined || b === undefined) return { error: 'unknown station code' };
  if (!CLASSES.includes(cls)) return { error: 'class must be one of ' + CLASSES.join(', ') };
  if (!QUOTAS.includes(quota)) return { error: 'quota must be one of ' + QUOTAS.join(', ') };
  const today = net.todayIndia();
  const day = date ? net.parseDate(date) : today + 7;
  if (day === null) return { error: 'date must be a real date as YYYY-MM-DD' };

  const press = demand.pressure(a, b, day);
  const directTrains = net.directTrains(a, b, day).length;
  const dow = ((day + 4) % 7 + 7) % 7;
  const row = {
    leadDays: Math.max(0, day - today),
    waitlist: Math.max(1, Math.min(300, Math.round(waitlist))),
    demandRatio: press.ratio,
    festival: press.festival,
    weekend: dow === 0 || dow === 5 ? 1 : 0,
    directTrains, cls, quota, type,
  };
  const m = model();
  const x = vector(row);
  const z = Float64Array.from(x, (v, j) => (v - m.mu[j]) / m.sd[j]);
  let s = m.b;
  const contrib = [];
  for (let j = 0; j < FEATURES.length; j++) {
    const c = m.w[j] * z[j];
    s += c;
    if (Math.abs(c) > 0.02) contrib.push({ feature: FEATURES[j], effect: c });
  }
  contrib.sort((p, q) => Math.abs(q.effect) - Math.abs(p.effect));
  const p = logistic(s);

  // How far down the list the model still says yes, and what waiting a week would do.
  let breakeven = null;
  for (let wl = 1; wl <= 300; wl += 1) {
    const zz = Float64Array.from(vector({ ...row, waitlist: wl }), (v, j) => (v - m.mu[j]) / m.sd[j]);
    let t = m.b; for (let j = 0; j < FEATURES.length; j++) t += m.w[j] * zz[j];
    if (logistic(t) < 0.5) { breakeven = wl - 1; break; }
  }
  const curve = [];
  for (const wl of [5, 10, 20, 30, 45, 60, 80, 100, 130, 160, 200]) {
    const zz = Float64Array.from(vector({ ...row, waitlist: wl }), (v, j) => (v - m.mu[j]) / m.sd[j]);
    let t = m.b; for (let j = 0; j < FEATURES.length; j++) t += m.w[j] * zz[j];
    curve.push({ waitlist: wl, probability: logistic(t) });
  }
  return {
    from: net.stations[a][0], to: net.stations[b][0],
    fromName: net.stations[a][1], toName: net.stations[b][1],
    date: net.dayToIso(day), leadDays: row.leadDays,
    cls, quota, type, waitlist: row.waitlist,
    probability: p, band: band(p),
    directTrains,
    demandRatio: press.ratio, festival: press.festivalName,
    contributions: contrib.slice(0, 6),
    breakeven, curve,
    model: { auc: m.metrics.auc, accuracy: m.metrics.accuracy, trainedOn: m.rows },
    simulated: true,
  };
}

const report = () => {
  const m = model();
  return {
    features: FEATURES.length, trainedOn: m.rows, holdout: m.holdout,
    metrics: m.metrics, weights: m.weights.slice(0, 10), simulated: true,
    classes: CLASSES, quotas: QUOTAS, trainTypes: TRAIN_TYPES,
  };
};

module.exports = { predict, report, CLASSES, QUOTAS, TRAIN_TYPES, FEATURES };
