#!/usr/bin/env node
// Longitudinal collector: read seat availability and waitlist position for a watchlist of
// departures at fixed points before travel, and keep every reading.
//
// The point is the join, not the poll: a single reading says nothing, but a reading at T-30 and
// again after the chart tells you what a WL number at T-30 was actually worth. Run this on a
// schedule (cron, a systemd timer, or a Manus scheduled task); it decides by itself which rows
// are due, so running it more often than needed costs nothing.
//
//   node tools/collect-availability.js                 # poll everything due now
//   node tools/collect-availability.js --watchlist f   # use another watchlist
//   node tools/collect-availability.js --all           # ignore the schedule, poll every row
//
// Supply the data source yourself. `fetchAvailability` below is the only function to replace:
// point it at an IRCTC availability endpoint (a RapidAPI listing, an open-source wrapper, or
// your own), set AVAILABILITY_URL and AVAILABILITY_KEY in the environment, and respect whatever
// terms that source sets. Nothing here scrapes anything on its own.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OBS_DIR = process.env.OBSERVATIONS_DIR || path.join(ROOT, 'data', 'observations');
const WATCHLIST = path.join(ROOT, 'data', 'watchlist.json');

// Readings are taken once inside each of these windows before departure, matching the time
// windows the published confirmation-rate table uses.
const CHECKPOINTS = [30, 15, 7, 3, 1, 0.3];
const AFTER_CHART_HOURS = 2; // the reading that gives the label

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? (process.argv[i + 1] || true) : fallback;
};
const ALL = process.argv.includes('--all');

// ---- the data source (replace this) -----------------------------------------

async function fetchAvailability({ train, from, to, date, cls, quota }) {
  const url = process.env.AVAILABILITY_URL;
  if (!url) {
    throw new Error('Set AVAILABILITY_URL (and AVAILABILITY_KEY if the source needs one) to an '
      + 'availability endpoint before collecting. See the comment at the top of this file.');
  }
  const query = new URLSearchParams({ train, from, to, date, class: cls, quota });
  const res = await fetch(`${url}?${query}`, {
    headers: process.env.AVAILABILITY_KEY ? { 'x-api-key': process.env.AVAILABILITY_KEY } : {},
  });
  if (!res.ok) throw new Error(`availability source answered ${res.status}`);
  const body = await res.json();
  // Normalise whatever the source returns into the two fields that matter.
  // `status` is the raw string ("AVAILABLE-0021", "RAC 12", "WL 46", "CURR_AVBL"), `waitlist`
  // the number parsed out of it when the status is a waiting list.
  const status = String(body.status ?? body.current_status ?? body.availability ?? '').toUpperCase();
  const wl = /(?:WL|WAITLIST)[^\d]*(\d+)/.exec(status);
  return {
    status,
    waitlist: wl ? Number(wl[1]) : null,
    available: /AVAILABLE|AVBL/.test(status) ? Number((/(\d+)/.exec(status) || [0, 0])[1]) : null,
    rac: /RAC/.test(status) ? Number((/(\d+)/.exec(status) || [0, 0])[1]) : null,
    raw: body,
  };
}

// ---- watchlist and schedule --------------------------------------------------

// Each row is one (train, date, class, quota) departure to follow.
// [{ "train": "12951", "from": "MMCT", "to": "NDLS", "date": "2026-12-21", "class": "3A", "quota": "GNWL" }]
function watchlist() {
  const file = typeof arg('watchlist') === 'string' ? arg('watchlist') : WATCHLIST;
  if (!fs.existsSync(file)) {
    console.error(`No watchlist at ${file}. Write one as a JSON array of departures:`);
    console.error('  [{"train":"12951","from":"MMCT","to":"NDLS","date":"2026-12-21","class":"3A","quota":"GNWL"}]');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const obsFile = (row) => path.join(OBS_DIR, `${row.train}-${row.date}-${row.cls || row.class}-${row.quota}.jsonl`);

function readings(row) {
  const file = obsFile(row);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

// Days until departure, in whole-ish days.
const daysUntil = (date) => (Date.parse(date + 'T08:00:00+05:30') - Date.now()) / 864e5;

// A row is due when it has entered a checkpoint window it has no reading for yet,
// or when the chart has been prepared and the labelling reading is still missing.
function due(row) {
  if (ALL) return 'forced';
  const left = daysUntil(row.date);
  const seen = readings(row);
  if (left < -AFTER_CHART_HOURS / 24) {
    return seen.some((r) => r.phase === 'after-chart') ? null : 'after-chart';
  }
  for (const c of CHECKPOINTS) {
    if (left <= c && !seen.some((r) => r.checkpoint === c)) return c;
  }
  return null;
}

// ---- collect ----------------------------------------------------------------

async function main() {
  fs.mkdirSync(OBS_DIR, { recursive: true });
  const rows = watchlist();
  let polled = 0, skipped = 0, failed = 0;

  for (const row of rows) {
    const cls = row.cls || row.class;
    const checkpoint = due({ ...row, cls });
    if (checkpoint === null) { skipped++; continue; }
    try {
      const reading = await fetchAvailability({
        train: row.train, from: row.from, to: row.to, date: row.date, cls, quota: row.quota,
      });
      const record = {
        at: new Date().toISOString(),
        train: row.train, from: row.from, to: row.to, date: row.date, cls, quota: row.quota,
        daysBeforeDeparture: Math.round(daysUntil(row.date) * 100) / 100,
        checkpoint: checkpoint === 'after-chart' || checkpoint === 'forced' ? null : checkpoint,
        phase: checkpoint === 'after-chart' ? 'after-chart' : 'before-chart',
        ...reading,
      };
      fs.appendFileSync(obsFile({ ...row, cls }), JSON.stringify(record) + '\n');
      polled++;
      console.log(`${row.train} ${row.date} ${cls} ${row.quota} → ${reading.status || '?'} (${record.phase})`);
      await new Promise((r) => setTimeout(r, Number(process.env.POLL_DELAY_MS || 1500))); // be gentle
    } catch (e) {
      failed++;
      console.error(`${row.train} ${row.date} ${cls}: ${e.message}`);
    }
  }
  console.log(`\npolled ${polled}, not due ${skipped}, failed ${failed} — readings in ${OBS_DIR}`);
}

if (require.main === module) main();
module.exports = { fetchAvailability, due, readings, CHECKPOINTS };
