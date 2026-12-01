// Translations: English and Hindi must carry the same keys, placeholders and markup,
// and every key the pages ask for must exist. Plus the data-collection tools.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

function parseBlock(src, lang) {
  const block = src.split(`  ${lang}: {`)[1].split('\n  },')[0];
  const out = {};
  for (const m of block.matchAll(/'([^']+)': '((?:[^'\\]|\\.)*)'/g)) out[m[1]] = m[2];
  return out;
}

const src = fs.readFileSync(path.join(PUB, 'i18n.js'), 'utf8');
const en = parseBlock(src, 'en');
const hi = parseBlock(src, 'hi');
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const tags = (s) => [...s.matchAll(/<(\/?\w+)/g)].map((m) => m[1]).join(' ');

test('en and hi have identical key sets', () => {
  assert.ok(Object.keys(en).length > 400);
  const onlyEn = Object.keys(en).filter((k) => !(k in hi));
  const onlyHi = Object.keys(hi).filter((k) => !(k in en));
  assert.deepEqual(onlyEn, [], 'missing in hi');
  assert.deepEqual(onlyHi, [], 'missing in en');
});

test('placeholders and HTML tags survive translation', () => {
  for (const k of Object.keys(en)) {
    assert.equal(placeholders(hi[k]), placeholders(en[k]), `placeholders of ${k}`);
    assert.equal(tags(hi[k]), tags(en[k]), `tags of ${k}`);
    assert.ok(hi[k].length > 0, `empty hi: ${k}`);
  }
});

test('every key referenced by the pages exists in en', () => {
  const missing = [];
  for (const file of ['index.html', 'map.html', 'insights.html', 'compare.html']) {
    const html = fs.readFileSync(path.join(PUB, file), 'utf8');
    for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) if (!(m[1] in en)) missing.push(`${file}:${m[1]}`);
    for (const m of html.matchAll(/\bt\('([^']+)'/g)) if (!m[1].endsWith('.') && !(m[1] in en)) missing.push(`${file}:${m[1]}`); // prefixes are checked below
  }
  for (const file of ['chat.js', 'isochrone.js']) {
    const js = fs.readFileSync(path.join(PUB, file), 'utf8');
    for (const m of js.matchAll(/\bt\('([^']+)'/g)) if (!m[1].endsWith('.') && !(m[1] in en)) missing.push(`${file}:${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

// A browser that kept an old copy of i18n.js against newer markup would print raw keys on the
// page, so every importer asks for the same versioned URL and the version moves with the file.
test('every page imports the same versioned copy of i18n.js', () => {
  const versions = new Set();
  for (const file of ['index.html', 'map.html', 'insights.html', 'compare.html', 'chat.js']) {
    const text = fs.readFileSync(path.join(PUB, file), 'utf8');
    const m = text.match(/from '\/i18n\.js(\?v=[^']+)?'/);
    assert.ok(m, `${file} imports i18n.js`);
    assert.ok(m[1], `${file} imports it with a version`);
    versions.add(m[1]);
  }
  assert.equal(versions.size, 1, 'one version everywhere, or the module loads twice');
});

test('dynamic key families used by the insights page are complete', () => {
  const tsfm = require('../lib/tsfm');
  const demand = require('../lib/demand');
  const booking = require('../lib/booking');
  const ids = [...demand.MODELS.map((m) => m.id), ...tsfm.TRAJECTORY_MODELS.map((m) => m.id), 'llm_zero_shot'];
  for (const id of ids) assert.ok(`ml.model.${id}` in en, `ml.model.${id}`);
  for (const fam of ['baseline', 'classical', 'ml', 'foundation', 'llm']) assert.ok(`ml.family.${fam}` in en, fam);
  for (const w of tsfm.ORDER) assert.ok(`ml.window.${w}` in en, w);
  for (const c of booking.CLASSES) assert.ok(`ml.class.${c}` in en, c);
  for (const l of booking.LISTS) assert.ok(`ml.list.${l}` in en, l);
  for (const f of booking.FEATURES.slice(1)) assert.ok(`ml.feature.${f}` in en, f);
  for (const b of ['likely', 'probable', 'borderline', 'unlikely']) assert.ok(`ml.band.${b}` in en, b);
});

// ---------------------------------------------------------------- tools

test('collector schedule: checkpoints fire once each and the label reading comes after the chart', () => {
  process.env.OBSERVATIONS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-'));
  delete require.cache[require.resolve('../tools/collect-availability')];
  const col = require('../tools/collect-availability');
  const iso = (daysAhead) => new Date(Date.now() + daysAhead * 864e5).toISOString().slice(0, 10);
  assert.deepEqual(col.CHECKPOINTS, [30, 15, 7, 3, 1, 0.3]);
  assert.equal(col.due({ train: '1', date: iso(45), cls: 'SL', quota: 'GNWL' }), null, 'too early');
  assert.equal(col.due({ train: '1', date: iso(29), cls: 'SL', quota: 'GNWL' }), 30, 'inside T-30');
  assert.equal(col.due({ train: '1', date: iso(6), cls: 'SL', quota: 'GNWL' }), 30, 'earliest missing checkpoint first');
  const row = { train: '2', date: iso(6), cls: 'SL', quota: 'GNWL' };
  const file = path.join(process.env.OBSERVATIONS_DIR, '2-' + row.date + '-SL-GNWL.jsonl');
  fs.writeFileSync(file, [30, 15].map((c) => JSON.stringify({ checkpoint: c, phase: 'before-chart' })).join('\n') + '\n');
  assert.equal(col.due(row), 7, 'next unseen checkpoint');
  assert.equal(col.readings(row).length, 2);
  const past = { train: '3', date: iso(-2), cls: 'SL', quota: 'GNWL' };
  assert.equal(col.due(past), 'after-chart');
  fs.writeFileSync(path.join(process.env.OBSERVATIONS_DIR, '3-' + past.date + '-SL-GNWL.jsonl'), JSON.stringify({ phase: 'after-chart' }) + '\n');
  assert.equal(col.due(past), null, 'labelled, nothing left to do');
});

test('build-training-set joins readings into the published cell schema', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-'));
  process.env.OBSERVATIONS_DIR = dir;
  const out = path.join(dir, 'out.csv');
  const mk = (train, date, wl, result) => {
    const rows = [
      { at: '2026-11-01T00:00:00Z', phase: 'before-chart', daysBeforeDeparture: 20, waitlist: wl, train, date, cls: 'SL', quota: 'GNWL' },
      { at: '2026-11-10T00:00:00Z', phase: 'before-chart', daysBeforeDeparture: 2, waitlist: wl - 10, train, date, cls: 'SL', quota: 'GNWL' },
      { at: '2026-11-12T00:00:00Z', phase: 'after-chart', status: result, train, date, cls: 'SL', quota: 'GNWL' },
    ];
    fs.writeFileSync(path.join(dir, `${train}-${date}-SL-GNWL.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  };
  mk('12951', '2026-11-12', 25, 'CNF');
  mk('12952', '2026-11-12', 28, 'RAC 4');
  mk('12953', '2026-11-12', 22, 'WL 3');
  fs.writeFileSync(path.join(dir, '12954-2026-11-12-SL-GNWL.jsonl', ), JSON.stringify({ at: '2026-11-01T00:00:00Z', phase: 'before-chart', daysBeforeDeparture: 20, waitlist: 5 }) + '\n');
  delete require.cache[require.resolve('../tools/build-training-set')];
  process.argv.push('--out', out);
  const bts = require('../tools/build-training-set');
  const log = console.log; console.log = () => {};
  try { bts.main(); } finally { console.log = log; process.argv.splice(process.argv.indexOf('--out'), 2); }
  const lines = fs.readFileSync(out, 'utf8').trim().split('\n');
  assert.match(lines[0], /^waiting_list,class,days_before_chart/);
  assert.equal(lines.length, 3, 'two cells: 2+ weeks WL 21–30 and 1–3 days WL 11–20');
  const far = lines.find((l) => l.includes('2+ weeks'));
  assert.ok(far.startsWith('GNWL,SL,2+ weeks,14,,21,30,3,3,3,1,1,1,67,33,no'), far);
  assert.equal(bts.outcome('CONFIRMED'), 'confirmed');
  assert.equal(bts.outcome('RAC 12'), 'rac');
  assert.equal(bts.outcome('WL 7'), 'not_confirmed');
  assert.equal(bts.outcome('??'), null);
  assert.equal(bts.windowOf(10).label, '1–2 weeks');
  assert.deepEqual(bts.bandOf(130), [121, null]);
});

test('export-trajectories writes one row per series and window', () => {
  const { build } = require('../tools/export-trajectories');
  const tsfm = require('../lib/tsfm');
  const lines = build().trim().split('\n');
  assert.equal(lines.length, 1 + 5 * tsfm.trajectories().length);
  assert.match(lines[0], /^series_id,waiting_list,class/);
  assert.equal(lines.filter((l) => l.endsWith(',target')).length, 2 * tsfm.trajectories().length);
});
