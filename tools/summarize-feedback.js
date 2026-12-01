#!/usr/bin/env node
// Weekly digest of the suggestions left in the footer box, grouped by theme.
//
//   node tools/summarize-feedback.js              # the last 7 days, as Markdown
//   node tools/summarize-feedback.js --days 30
//   node tools/summarize-feedback.js --since 2026-11-01
//   node tools/summarize-feedback.js --out reports/feedback-2026-12-01.md
//   node tools/summarize-feedback.js --json       # the grouping as JSON
//   node tools/summarize-feedback.js --no-llm     # keyword grouping only
//
// Themes come from the platform language model when it is reachable; when it is not, the
// entries are grouped by keyword so the digest still arrives. Suggestions themselves are read
// through lib/feedback.js, so this works against durable storage or the local JSONL file.

const fs = require('fs');
const path = require('path');

const feedback = require('../lib/feedback');

const MODEL = process.env.RAILINDIA_SUMMARY_MODEL || 'gpt-6-luna';
const MAX_QUOTE = 600;

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name, fallback) => {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1];
};

// ------------------------------------------------------------------ grouping

// Keyword grouping: the fallback, and also what the digest falls back to per entry if the
// model leaves one out. Order matters — the first matching theme wins.
const KEYWORDS = [
  // Word boundaries do not work around Devanagari in JavaScript regular expressions, so those
  // terms are matched on their own.
  ['Language and translation', /\b(hindi|english|language|translat)\b|हिंदी|अंग्रेज़ी|भाषा|अनुवाद/i],
  ['The map', /\b(map|isochrone|surface|colour|color|zoom|pan|tile|marker|legend)\b|नक्श/i],
  ['Journeys and the planner', /\b(journey|planner|route|connection|change|itinerary|leg)\b|यात्रा|मार्ग/i],
  ['Timetable data', /\b(train|timetable|station|schedule|halt|platform|gtfs|missing|wrong time|number)\b|ट्रेन|रेल|स्टेशन|समय-सारणी/i],
  ['The assistant', /\b(assistant|chat|chatbot|ask|answer|prompt)\b|सहायक|चैट/i],
  ['Forecasts and models', /\b(forecast|model|insight|waitlist|wl|pnr|booking|probability|confirm)\b|पूर्वानुमान|प्रतीक्षा|बुकिंग/i],
  ['Speed and reliability', /\b(slow|crash|error|broken|fail|bug|stuck|loading|mobile|phone)\b|धीमा|ख़राब|गड़बड़/i],
];

const keywordTheme = (message) => (KEYWORDS.find(([, re]) => re.test(message)) || ['Everything else'])[0];

function fallbackThemes(items) {
  const groups = new Map();
  for (const item of items) {
    const theme = keywordTheme(item.message);
    if (!groups.has(theme)) groups.set(theme, []);
    groups.get(theme).push(item.seq);
  }
  return [...groups.entries()]
    .map(([theme, seqs]) => ({ theme, summary: `${seqs.length} suggestion${seqs.length === 1 ? '' : 's'} matching this theme by keyword.`, seqs }))
    .sort((a, b) => b.seqs.length - a.seqs.length);
}

const SYSTEM = `You read suggestions left by visitors to RailIndia, a travel-time map of the Indian
Railways network with a journey planner, a chat assistant and a page of demand and waitlist models.
Group the suggestions into a few themes a maintainer would act on. Suggestions may be in English or
Hindi; write the digest in English. Answer with JSON only, no code fence, in this shape:
{"themes":[{"theme":"short title","summary":"one or two sentences on what these visitors are asking for","seqs":[1,2],"priority":"high|medium|low","action":"the one change this theme asks for"}]}
Every suggestion number must appear in exactly one theme. Use between one and six themes, the
smallest number that still separates genuinely different asks. Order them by priority, then size.`;

async function llmThemes(items) {
  const listing = items
    .map((item) => `#${item.seq} (${item.at.slice(0, 10)}${item.lang ? `, ${item.lang}` : ''}): ${item.message.slice(0, MAX_QUOTE)}`)
    .join('\n');
  const res = await fetch(`${process.env.MANUS_API_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.MANUS_API_KEY}` },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: listing }],
      max_tokens: 2000,
    }),
  });
  if (!res.ok) throw new Error(`the model answered ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message || 'the model returned an error');
  const text = (body.choices?.[0]?.message?.content || '').replace(/^```(?:json)?|```$/gm, '').trim();
  const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  if (!Array.isArray(parsed.themes) || !parsed.themes.length) throw new Error('no themes in the answer');
  return normalize(parsed.themes, items);
}

// The model is not trusted with bookkeeping: unknown numbers are dropped, duplicates keep their
// first theme, and anything it forgot is grouped by keyword so no suggestion disappears.
function normalize(themes, items) {
  const known = new Map(items.map((item) => [item.seq, item]));
  const placed = new Set();
  const out = [];
  for (const theme of themes) {
    const seqs = [];
    for (const raw of Array.isArray(theme.seqs) ? theme.seqs : []) {
      const seq = Number(raw);
      if (!known.has(seq) || placed.has(seq)) continue;
      placed.add(seq);
      seqs.push(seq);
    }
    if (!seqs.length) continue;
    out.push({
      theme: String(theme.theme || 'Untitled').slice(0, 80),
      summary: String(theme.summary || '').slice(0, 600),
      priority: ['high', 'medium', 'low'].includes(theme.priority) ? theme.priority : null,
      action: theme.action ? String(theme.action).slice(0, 300) : null,
      seqs,
    });
  }
  const missed = items.filter((item) => !placed.has(item.seq));
  if (missed.length) out.push(...fallbackThemes(missed));
  return out;
}

// ------------------------------------------------------------------ the page

const istDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

function render({ items, themes, from, to, grouping }) {
  const bySeq = new Map(items.map((item) => [item.seq, item]));
  const lines = [];
  lines.push(`# RailIndia suggestions, ${istDate(from)} to ${istDate(to)}`);
  lines.push('');
  lines.push(`${items.length} new suggestion${items.length === 1 ? '' : 's'} in ${themes.length} theme${themes.length === 1 ? '' : 's'}, grouped ${grouping === 'llm' ? 'by the language model' : 'by keyword (the language model was not reachable)'}.`);
  const replies = items.filter((item) => item.email);
  if (replies.length) lines.push(`${replies.length} left an address for a reply: ${replies.map((item) => item.email).join(', ')}.`);
  lines.push('');
  for (const theme of themes) {
    lines.push(`## ${theme.theme} (${theme.seqs.length})`);
    if (theme.priority) lines.push(`*Priority: ${theme.priority}.*`);
    if (theme.summary) lines.push('', theme.summary);
    if (theme.action) lines.push('', `**What it asks for:** ${theme.action}`);
    lines.push('');
    for (const seq of theme.seqs) {
      const item = bySeq.get(seq);
      const quote = item.message.replace(/\s+/g, ' ').slice(0, 280);
      lines.push(`- **#${seq}, ${istDate(item.at)}${item.email ? `, ${item.email}` : ''}:** ${quote}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// ----------------------------------------------------------------- the digest

async function main() {
  const to = new Date();
  const from = value('--since')
    ? new Date(`${value('--since')}T00:00:00+05:30`)
    : new Date(to.getTime() - Number(value('--days', 7)) * 86400000);
  if (Number.isNaN(from.getTime())) throw new Error('--since needs a date as YYYY-MM-DD');

  const all = await feedback.list({ limit: 500 });
  const items = all.filter((item) => new Date(item.at) >= from).sort((a, b) => a.seq - b.seq);

  if (!items.length) {
    const empty = `No new suggestions between ${istDate(from.toISOString())} and ${istDate(to.toISOString())}.`;
    console.log(flag('--json') ? JSON.stringify({ from, to, items: [], themes: [] }, null, 2) : empty);
    return;
  }

  let themes;
  let grouping = 'keywords';
  if (!flag('--no-llm') && process.env.MANUS_API_URL && process.env.MANUS_API_KEY) {
    try { themes = await llmThemes(items); grouping = 'llm'; }
    catch (e) { console.error(`grouping by model failed (${e.message}); falling back to keywords`); }
  }
  if (!themes) themes = fallbackThemes(items);

  const report = flag('--json')
    ? JSON.stringify({ from, to, grouping, items, themes }, null, 2)
    : render({ items, themes, from: from.toISOString(), to: to.toISOString(), grouping });

  const out = value('--out');
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, `${report}\n`);
    console.error(`written to ${out}`);
  }
  console.log(report);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { fallbackThemes, keywordTheme, normalize, render };
