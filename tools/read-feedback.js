#!/usr/bin/env node
// Print the suggestions left in the footer box, newest first.
//
//   node tools/read-feedback.js            # readable
//   node tools/read-feedback.js --json     # one JSON array
//   node tools/read-feedback.js --limit 20
//
// Reads the project's durable storage with MANUS_API_KEY when it is in the environment
// (the sandbox and the deployed container both have it), otherwise the local JSONL file.

const feedback = require('../lib/feedback');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};

(async () => {
  const items = await feedback.list({ limit: Number(arg('--limit', 200)) });
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(items, null, 2));
    return;
  }
  const where = feedback.BACKEND === 'storage' ? `storage ${feedback.PREFIX}` : feedback.FILE;
  console.log(`${items.length} suggestion${items.length === 1 ? '' : 's'} in ${where}\n`);
  for (const item of items) {
    const when = new Date(item.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    console.log(`#${item.seq}  ${when} IST  ${item.email || 'no address'}${item.lang ? `  [${item.lang}]` : ''}`);
    console.log(`${item.message.split('\n').map((line) => `    ${line}`).join('\n')}\n`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
