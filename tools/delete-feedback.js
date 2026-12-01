#!/usr/bin/env node
// Remove suggestions from the store by sequence number.
//
//   node tools/delete-feedback.js 1 2 3 4     # ask first, then remove
//   node tools/delete-feedback.js 1 2 --yes   # no question
//
// The platform's runtime storage API cannot delete an object, so each removed suggestion is
// overwritten by a tombstone: the message, the address and the page are gone and only the
// sequence number and the date of removal remain. Tombstones keep the numbering intact and
// are skipped everywhere a suggestion is read, including the weekly digest.

const readline = require('readline');
const feedback = require('../lib/feedback');

(async () => {
  const seqs = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
  const yes = process.argv.includes('--yes') || process.argv.includes('-y');
  if (!seqs.length) {
    console.error('usage: node tools/delete-feedback.js <seq> [<seq> …] [--yes]');
    process.exit(1);
  }

  const items = await feedback.list({ limit: 500 });
  const matched = seqs.map((seq) => items.find((item) => item.seq === seq)).filter(Boolean);
  const missing = seqs.filter((seq) => !items.some((item) => item.seq === seq));
  if (missing.length) console.log(`not in the store (already removed?): ${missing.join(', ')}`);
  if (!matched.length) return;

  console.log(`about to remove ${matched.length} suggestion${matched.length === 1 ? '' : 's'}:\n`);
  for (const item of matched) {
    console.log(`#${item.seq}  ${item.at}  ${item.email || 'no address'}`);
    console.log(`    ${item.message.replace(/\s+/g, ' ').slice(0, 120)}\n`);
  }

  if (!yes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((resolve) => rl.question('remove them? [y/N] ', resolve));
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) { console.log('left alone.'); return; }
  }

  const removed = await feedback.remove(matched.map((item) => item.seq));
  console.log(`removed ${removed.length}: ${removed.join(', ')}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
