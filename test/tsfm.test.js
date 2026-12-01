// Tests for lib/tsfm.js: the offline trajectory benchmark always runs; the language-model
// parts are exercised only when the platform LLM is configured.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const tsfm = require('../lib/tsfm');
const net = require('../lib/network');

test('LLMTime encoding scales the 90th percentile to about 150 and parses numbers back', () => {
  const { scale, text } = tsfm.encode([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  const nums = text.split(', ').map(Number);
  assert.equal(nums.length, 10);
  assert.ok(Math.abs(nums[8] - 150) <= 1, `90th percentile -> ${nums[8]}`);
  assert.ok(scale > 0);
  assert.deepEqual(tsfm.parseNumbers('here: 12, 13.5 and -2; done 7', 3), [12, 13.5, -2]);
  assert.deepEqual(tsfm.parseNumbers('no numbers', 3), []);
});

test('trajectories: every series has five windows far-to-near with rates in 0..100', () => {
  const series = tsfm.trajectories();
  assert.ok(series.length >= 50, `series ${series.length}`);
  for (const s of series) {
    assert.equal(s.values.length, 5);
    assert.equal(s.cells.length, 5);
    assert.deepEqual(s.cells.map((c) => c.window), tsfm.ORDER);
    for (const v of s.values) assert.ok(v >= 0 && v <= 100);
    assert.match(s.band, /^\d+(–\d+|\+)$/);
  }
});

test('trajectory benchmark: persistence is the MASE unit and the learned models beat it', () => {
  const b = tsfm.trajectoryBenchmark();
  const offline = b.models.filter((m) => m.offline);
  assert.equal(b.models.length, tsfm.TRAJECTORY_MODELS.length + offline.length);
  const base = b.models.find((m) => m.id === 'persistence');
  assert.ok(Math.abs(base.mase - 1) < 1e-9);
  assert.ok(Math.abs(base.gain) < 1e-9);
  const mae = b.models.map((m) => m.mae);
  assert.deepEqual(mae, [...mae].sort((x, y) => x - y), 'sorted by MAE');
  for (const id of ['logistic_model', 'pooled_shift', 'patch_retrieval']) {
    const row = b.models.find((m) => m.id === id);
    assert.ok(row.mase < 1, `${id} MASE ${row.mase}`);
    assert.ok(row.withinCi > base.withinCi, `${id} lands inside the CI more often than persistence`);
  }
  assert.ok(b.models[0].mae < 10, `best MAE ${b.models[0].mae} pp`);
  assert.equal(b.examples.length, 8);
  for (const e of b.examples) {
    assert.equal(e.actual.length, 5);
    for (const m of tsfm.TRAJECTORY_MODELS) assert.equal(e.predictions[m.id].length, 2, m.id);
    for (const m of offline) assert.equal(e.predictions[m.id].length, 2, m.id);
  }
  assert.ok(b.targetPassengers > 5000);
});

test('trajectory scoring: a perfect forecast scores zero error and full CI hits', () => {
  const series = tsfm.trajectories();
  const preds = new Map(series.map((s) => [s.key, s.values.slice(3)]));
  const s = tsfm.scoreTrajectories(series, preds);
  assert.equal(s.mae, 0);
  assert.equal(s.rmse, 0);
  assert.equal(s.directionHit, 1);
  assert.equal(s.scored, series.length);
});

test('trajectory report without the LLM strips internals and keeps the offline rows', async () => {
  const r = await tsfm.trajectoryReport({ withLlm: false });
  assert.equal(r._preds, undefined);
  assert.equal(r.llm.available, false);
  assert.equal(r.models.length, tsfm.trajectoryBenchmark().models.length);
  assert.ok(r.source && r.source.url);
});

test('offline forecasts join the leaderboard and are scored like the rest', () => {
  const bench = tsfm.trajectoryBenchmark();
  const row = bench.models.find((m) => m.id === 'chronos_bolt_tiny');
  assert.ok(row, 'the stored Chronos-Bolt run competes');
  assert.equal(row.scored, bench.series, 'it forecast every series');
  assert.ok(row.offline && row.offline.model && row.offline.device === 'cpu');
  assert.ok(row.mase > 0 && row.mase < 1, `MASE ${row.mase}: it beats carrying the last value forward`);

  // The stored file must cover the same series the benchmark runs on, with usable percentages.
  const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'offline-forecasts.json'), 'utf8'));
  const stored = doc.models.find((m) => m.id === 'chronos_bolt_tiny');
  for (const s of tsfm.trajectories()) {
    const p = stored.predictions[s.key];
    assert.ok(Array.isArray(p) && p.length === 2, `a forecast for ${s.key}`);
    assert.ok(p.every((v) => Number.isFinite(v) && v >= 0 && v <= 100), `${s.key} is a percentage`);
  }

  // Every offline model needs a name on the page, in both languages.
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');
  for (const m of doc.models) {
    assert.equal(i18n.split(`'ml.model.${m.id}'`).length - 1, 2, `ml.model.${m.id} in en and hi`);
  }
});

const live = tsfm.llmAvailable() && !process.env.SKIP_LLM_TESTS;

test('LLM zero-shot route forecast returns a scored row and a full horizon', { skip: !live, timeout: 120000 }, async () => {
  const f = await tsfm.llmForecast(net.codeToIdx.get('NDLS'), net.codeToIdx.get('MMCT'), { horizon: 14 });
  assert.equal(f.available, true);
  assert.equal(f.forecast.length, 14);
  for (const v of f.forecast) assert.ok(Number.isInteger(v) && v >= 0);
  assert.equal(f.leaderboardRow.id, 'llm_zero_shot');
  assert.equal(f.leaderboardRow.folds, 2);
  for (const k of ['mae', 'rmse', 'mape', 'mase', 'pinball', 'gain']) assert.ok(Number.isFinite(f.leaderboardRow[k]), k);
});

test('LLM zero-shot trajectories join the benchmark', { skip: !live, timeout: 120000 }, async () => {
  const r = await tsfm.trajectoryReport({ withLlm: true });
  assert.equal(r.llm.available, true, r.llm.error);
  const row = r.models.find((m) => m.id === 'llm_zero_shot');
  assert.ok(row, 'llm row present');
  assert.ok(row.scored >= 40, `scored ${row.scored} series`);
  assert.ok(row.mae > 0 && row.mae < 25, `MAE ${row.mae}`);
});

test('cpuComparison covers leaderboard and comparison-only models alike', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const c = tsfm.cpuComparison();
  const ids = c.models.map((m) => m.id);
  assert.ok(ids.includes('persistence') && ids.includes('chronos_bolt_tiny'));
  assert.ok(ids.includes('gpt2_124m'), 'a comparison-only text model is listed');
  assert.equal(new Set(ids).size, ids.length, 'no duplicate rows');
  // Comparison-only runs are kept off the in-app leaderboard.
  const board = tsfm.trajectoryBenchmark().models.map((m) => m.id);
  for (const m of c.models) {
    assert.equal(board.includes(m.id), m.onLeaderboard, m.id);
    assert.ok(Number.isFinite(m.mae) && Number.isFinite(m.mase), m.id);
    assert.ok(m.withinCi >= 0 && m.withinCi <= 1, m.id);
  }
  // Every row needs a name on the page, in both languages.
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'i18n.js'), 'utf8');
  for (const id of ids) {
    assert.equal(i18n.split(`'ml.model.${id}'`).length - 1, 2, `ml.model.${id} in en and hi`);
  }
});
