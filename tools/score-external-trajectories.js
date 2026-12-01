#!/usr/bin/env node
// Score predictions produced outside this app against the trajectory benchmark.
//
//   node tools/score-external-trajectories.js results/smollm2-135m.json [more.json …]
//
// Each file is {model, predictions: {series_key: [two numbers]}, …} as written by
// tools/micro-llm-trajectories.py or tools/chronos-trajectories.py. The rows are scored with
// lib/tsfm.js's own scoreTrajectories, on the same series, the same passenger weights and the
// same MASE denominator as the leaderboard on /insights, so an outside model can be put next
// to the ones that ship.
//
// Add `--save <id>` to keep a result for good: its forecasts are written into
// data/offline-forecasts.json under that id, and lib/tsfm.js then scores it as an ordinary
// competitor on /insights, labelled as an offline run. Only one result file at a time.
// Add `--compare-only` to keep a run that should not join the leaderboard — a model that was
// tried and lost. It is still scored and shown on /compare.

const fs = require('fs');
const path = require('path');
const tsfm = require('../lib/tsfm');

const OFFLINE_FILE = path.join(__dirname, '..', 'data', 'offline-forecasts.json');
const pct = (x) => (x === null || x === undefined ? '    —' : `${(100 * x).toFixed(0)}%`.padStart(5));

function save(id, data, preds, series, compareOnly) {
  let doc = { note: 'Forecasts from models that need a runtime this app does not ship. See tools/chronos-trajectories.py.', models: [] };
  try { doc = JSON.parse(fs.readFileSync(OFFLINE_FILE, 'utf8')); } catch { /* first one */ }
  const entry = {
    id,
    model: data.model,
    family: data.family || 'foundation',
    parameters: data.parameters || null,
    device: data.device || 'cpu',
    seconds: Number.isFinite(data.seconds) ? data.seconds : null,
    secondsPerSeries: Number.isFinite(data.seconds_per_series) ? data.seconds_per_series : null,
    unreadable: Number.isFinite(data.unparseable) ? data.unparseable : null,
    ...(compareOnly ? { compareOnly: true } : {}),
    ran: new Date().toISOString().slice(0, 10),
    predictions: Object.fromEntries(series.map((s) => [s.key, (preds.get(s.key) || []).map((v) => Math.round(v * 100) / 100)])),
  };
  doc.models = (doc.models || []).filter((m) => m.id !== id).concat([entry]);
  fs.writeFileSync(OFFLINE_FILE, JSON.stringify(doc, null, 1) + '\n');
  console.log(`\nsaved "${id}" to data/offline-forecasts.json — ${compareOnly ? 'shown on /compare only' : 'it now competes on /insights'}`);
}

(async () => {
  const argv = process.argv.slice(2);
  const saveAt = argv.indexOf('--save');
  const saveAs = saveAt === -1 ? null : argv[saveAt + 1];
  const compareOnly = argv.includes('--compare-only');
  const files = argv.filter((a, i) => !a.startsWith('-') && i !== saveAt + 1);
  if (!files.length) {
    console.error('usage: node tools/score-external-trajectories.js <results.json> [...]');
    process.exit(1);
  }
  if (saveAs && files.length !== 1) {
    console.error('--save takes exactly one result file');
    process.exit(1);
  }

  const series = tsfm.trajectories();
  const bench = tsfm.trajectoryBenchmark();
  const baseline = bench.models.find((m) => m.id === 'persistence');
  // The CSV calls a series GNWL-1A-1; inside the app the same one is GNWL|1A|1.
  const keyFor = new Map(series.map((s) => [s.key.split('|').join('-'), s.key]));

  const rows = bench.models.map((m) => ({
    id: m.id, family: m.family, mae: m.mae, rmse: m.rmse, mase: m.mase,
    withinCi: m.withinCi, directionHit: m.directionHit, note: '',
  }));

  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const preds = new Map();
    for (const [key, value] of Object.entries(data.predictions || {})) {
      const target = keyFor.get(key) || (series.some((s) => s.key === key) ? key : null);
      if (!target) continue;
      if (Array.isArray(value) && value.length >= 2 && value.every((v) => Number.isFinite(Number(v)))) {
        preds.set(target, value.slice(0, 2).map(Number));
      }
    }
    const missing = series.filter((s) => !preds.has(s.key)).length;
    const score = tsfm.scoreTrajectories(series, preds);
    const notes = [];
    if (data.seconds_per_series) notes.push(`${data.seconds_per_series}s/series on ${data.device || 'cpu'}`);
    if (data.unparseable) notes.push(`${data.unparseable} unreadable`);
    if (missing) notes.push(`${missing} missing`);
    rows.push({
      id: data.model || file,
      family: data.family || 'external',
      ...score,
      mase: score.mae / baseline.mae,
      note: notes.join(', '),
    });
    if (saveAs) {
      if (missing) {
        console.error(`not saved: ${missing} of ${series.length} series have no forecast`);
        process.exitCode = 1;
      } else {
        save(saveAs, data, preds, series, compareOnly);
      }
    }
  }

  rows.sort((a, b) => a.mae - b.mae);
  const width = Math.max(...rows.map((r) => r.id.length));
  console.log(`${'model'.padEnd(width)}  ${'MAE'.padStart(5)} ${'RMSE'.padStart(5)} ${'MASE'.padStart(5)}  ${'inCI'.padStart(5)} ${'dir'.padStart(5)}  note`);
  for (const r of rows) {
    console.log(`${r.id.padEnd(width)}  ${r.mae.toFixed(1).padStart(5)} ${r.rmse.toFixed(1).padStart(5)} ${r.mase.toFixed(2).padStart(5)}  ${pct(r.withinCi)} ${pct(r.directionHit)}  ${r.note}`);
  }
  if (process.argv.includes('--json')) {
    fs.writeFileSync('results/external-leaderboard.json', JSON.stringify(rows, null, 1) + '\n');
    console.log('\nwrote results/external-leaderboard.json');
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
