#!/usr/bin/env node
// Turn the readings collected by tools/collect-availability.js into a training set in the same
// shape as data/waitlist-confirmation-rates.csv, so lib/booking.js can be refitted on your own
// data by pointing it at the new file.
//
//   node tools/build-training-set.js                       # writes data/own-confirmation-rates.csv
//   node tools/build-training-set.js --out data/mine.csv
//
// One passenger-reading becomes one row: a waitlisted status seen before the chart, labelled by
// the first status read after the chart. Readings are then grouped into the same cells the
// published dataset uses — waiting list × class × time window × WL band — and counted.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OBS_DIR = process.env.OBSERVATIONS_DIR || path.join(ROOT, 'data', 'observations');
const argOut = process.argv.indexOf('--out');
const OUT = argOut >= 0 ? process.argv[argOut + 1] : path.join(ROOT, 'data', 'own-confirmation-rates.csv');

const WINDOWS = [
  { label: 'Under 1 day', from: 0, to: 1 },
  { label: '1–3 days', from: 1, to: 3 },
  { label: '3–7 days', from: 3, to: 7 },
  { label: '1–2 weeks', from: 7, to: 14 },
  { label: '2+ weeks', from: 14, to: null },
];
const BANDS = [[1, 5], [6, 10], [11, 20], [21, 30], [31, 50], [51, 80], [81, 120], [121, null]];

const windowOf = (days) => WINDOWS.find((w) => days < (w.to ?? Infinity)) || WINDOWS[WINDOWS.length - 1];
const bandOf = (wl) => BANDS.find(([lo, hi]) => wl >= lo && (hi === null || wl <= hi));

function outcome(status) {
  if (/^CNF|CONFIRM/.test(status)) return 'confirmed';
  if (/^RAC/.test(status)) return 'rac';
  if (/^(WL|CAN|WAIT)/.test(status)) return 'not_confirmed';
  return null; // anything we cannot read is left out rather than guessed
}

function main() {
  if (!fs.existsSync(OBS_DIR)) {
    console.error(`No readings in ${OBS_DIR}. Run tools/collect-availability.js first.`);
    process.exit(1);
  }
  const cells = new Map();
  let files = 0, labelled = 0, unlabelled = 0;

  for (const name of fs.readdirSync(OBS_DIR).filter((f) => f.endsWith('.jsonl'))) {
    files++;
    const rows = fs.readFileSync(path.join(OBS_DIR, name), 'utf8').trim().split('\n')
      .filter(Boolean).map((l) => JSON.parse(l))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const after = rows.find((r) => r.phase === 'after-chart');
    if (!after) { unlabelled++; continue; }
    const result = outcome(after.status || '');
    if (!result) { unlabelled++; continue; }

    // One reading per time window: the first one inside it, as the published method does.
    const used = new Set();
    for (const r of rows) {
      if (r.phase !== 'before-chart' || !r.waitlist) continue;
      const win = windowOf(Math.max(0, r.daysBeforeDeparture));
      if (used.has(win.label)) continue;
      used.add(win.label);
      const band = bandOf(r.waitlist);
      if (!band) continue;
      const key = [r.quota, r.cls, win.label, band[0]].join('|');
      const cell = cells.get(key) || {
        waiting_list: r.quota, class: r.cls, days_before_chart: win.label,
        days_from: win.from, days_to: win.to ?? '',
        current_wl_from: band[0], current_wl_to: band[1] ?? '',
        passengers: 0, train_runs: new Set(), trains: new Set(),
        confirmed: 0, rac: 0, not_confirmed: 0,
      };
      cell.passengers++;
      cell[result]++;
      cell.train_runs.add(`${r.train}|${r.date}`);
      cell.trains.add(r.train);
      cells.set(key, cell);
      labelled++;
    }
  }

  const header = ['waiting_list', 'class', 'days_before_chart', 'days_from', 'days_to',
    'current_wl_from', 'current_wl_to', 'passengers', 'train_runs', 'trains',
    'confirmed', 'rac', 'not_confirmed', 'could_travel_pct', 'confirmed_berth_pct', 'enough_data'];
  const lines = [header.join(',')];
  for (const c of [...cells.values()].sort((a, b) => b.passengers - a.passengers)) {
    const could = Math.round(((c.confirmed + c.rac) / c.passengers) * 100);
    const berth = Math.round((c.confirmed / c.passengers) * 100);
    const enough = c.passengers >= 15 && c.train_runs.size >= 6 ? 'yes' : 'no';
    lines.push([c.waiting_list, c.class, c.days_before_chart, c.days_from, c.days_to,
      c.current_wl_from, c.current_wl_to, c.passengers, c.train_runs.size, c.trains.size,
      c.confirmed, c.rac, c.not_confirmed, could, berth, enough].join(','));
  }
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(`${files} departures read, ${labelled} labelled readings, ${unlabelled} without a post-chart status`);
  console.log(`${cells.size} cells written to ${OUT}`);
  console.log('Refit by pointing lib/booking.js at this file instead of waitlist-confirmation-rates.csv.');
}

if (require.main === module) main();
module.exports = { main, outcome, windowOf, bandOf };
