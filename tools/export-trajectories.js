#!/usr/bin/env node
// Export the chart-approach trajectories (lib/tsfm.js) as a long-format CSV that time-series
// foundation models such as Chronos, TimesFM or TTM can read directly: one row per series ×
// time step, far-to-near, with the passenger count as a weight. Those checkpoints need a Python
// runtime, so they are run offline; the first three steps of each series are the context and
// the last two are the targets, exactly as the in-app benchmark scores them.
//
//   node tools/export-trajectories.js [--out data/trajectories.csv]
//
// Source: PNR Predict, "Waitlist confirmation rates" (CC BY 4.0) — see lib/booking.js.

const fs = require('fs');
const path = require('path');
const tsfm = require('../lib/tsfm');

const argOut = process.argv.indexOf('--out');
const OUT = argOut >= 0 ? process.argv[argOut + 1] : path.join(__dirname, '..', 'data', 'trajectories.csv');

function build() {
  const header = ['series_id', 'waiting_list', 'class', 'wl_from', 'wl_to', 'step', 'window', 'days_before_chart_mid',
    'passengers', 'could_travel_rate', 'confirmed_berth_rate', 'role'];
  const lines = [header.join(',')];
  for (const s of tsfm.trajectories()) {
    s.cells.forEach((c, i) => {
      lines.push([
        s.key.replace(/\|/g, '-'), s.list, s.cls, c.wlFrom, c.wlTo > c.wlFrom ? Math.round(c.wlTo) : '',
        i, c.window, c.dMid, c.passengers,
        (100 * (c.confirmed + c.rac) / c.passengers).toFixed(2), (100 * c.confirmed / c.passengers).toFixed(2),
        i < 3 ? 'context' : 'target',
      ].join(','));
    });
  }
  return lines.join('\n') + '\n';
}

if (require.main === module) {
  const csv = build();
  fs.writeFileSync(OUT, csv);
  console.log(`${csv.split('\n').length - 2} rows (${tsfm.trajectories().length} series × 5 windows) written to ${OUT}`);
}
module.exports = { build };
