// Suggestions left in the footer box.
//
// Each suggestion is kept as one small JSON object so nothing is ever rewritten.
// In the deployed container the writable filesystem is temporary, so the objects go to the
// project's durable storage under a private prefix (`private/feedback/v1/000001.json`, …).
// Nothing there is reachable from the web: the platform gateway returns 404 for `private/*`,
// and the suggestions are read back with the project's server credential — by tools/read-feedback.js
// from a terminal, or by GET /api/feedback when RAILINDIA_ADMIN_TOKEN is set.
// Without those credentials (a plain `node server.js` on a laptop, or the test suite) the same
// records are appended to a local JSONL file instead.

const fs = require('fs');
const path = require('path');

const PREFIX = process.env.RAILINDIA_FEEDBACK_PREFIX || 'private/feedback/v1/';
const FILE = process.env.RAILINDIA_FEEDBACK_FILE || path.join(__dirname, '..', 'data', 'feedback.jsonl');
const BACKEND = process.env.RAILINDIA_FEEDBACK_BACKEND
  || (process.env.MANUS_API_URL && process.env.MANUS_API_KEY ? 'storage' : 'file');

const MIN_MESSAGE = 4;
const MAX_MESSAGE = 2000;
const MAX_EMAIL = 200;
const MAX_CONTEXT = 120;
// A suggestion box on a public page: a handful per address per window is plenty.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 5;

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

// ---------------------------------------------------------------- validation

const clean = (value, max) => String(value == null ? '' : value)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
  .trim()
  .slice(0, max);

// Returns either { error } with a key the page can translate, or the record to store.
function validate(input = {}) {
  if (clean(input.website, 40)) return { error: 'rejected' }; // honeypot field, only bots fill it
  const message = clean(input.message, MAX_MESSAGE + 1);
  if (message.length < MIN_MESSAGE) return { error: 'tooShort' };
  if (message.length > MAX_MESSAGE) return { error: 'tooLong' };
  const email = clean(input.email, MAX_EMAIL + 1);
  if (email && (email.length > MAX_EMAIL || !EMAIL.test(email))) return { error: 'badEmail' };
  return {
    record: {
      at: new Date().toISOString(),
      email: email || null,
      message,
      page: clean(input.page, MAX_CONTEXT) || null,
      lang: clean(input.lang, 8) || null,
    },
  };
}

// ------------------------------------------------------------- rate limiting

const seen = new Map();

function allow(who) {
  const now = Date.now();
  const hits = (seen.get(who) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) { seen.set(who, hits); return false; }
  hits.push(now);
  seen.set(who, hits);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.some((t) => now - t < RATE_WINDOW_MS)) seen.delete(k);
  return true;
}

// ------------------------------------------------------------- the two stores

const keyFor = (seq) => `${PREFIX}${String(seq).padStart(6, '0')}.json`;

async function presign(kind, objectPath, extra = '') {
  const url = `${process.env.MANUS_API_URL}/v1/storage/presign/${kind}?path=${encodeURIComponent(objectPath)}${extra}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.MANUS_API_KEY}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error(body.error || `presign ${kind} failed with ${res.status}`);
  return body.url;
}

// null when the object is not there; the storage CDN answers 403 or 404 for a key never written.
async function readObject(seq) {
  const res = await fetch(await presign('get', keyFor(seq), '&expires=300'));
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`reading ${keyFor(seq)} failed with ${res.status}`);
  return JSON.parse(await res.text());
}

async function writeObject(seq, record) {
  const res = await fetch(await presign('put', keyFor(seq)), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record),
  });
  if (!res.ok) throw new Error(`storing ${keyFor(seq)} failed with ${res.status}`);
}

// Everything already read, plus the first sequence number known to be free.
let cache = [];
let next = 1;

async function syncFromStorage() {
  for (;;) {
    const record = await readObject(next);
    if (!record) return;
    cache.push({ seq: next, ...record });
    next += 1;
  }
}

function readFile() {
  let text = '';
  try { text = fs.readFileSync(FILE, 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).map((line, i) => {
    try { return { seq: i + 1, ...JSON.parse(line) }; } catch { return null; }
  }).filter(Boolean);
}

async function add(record) {
  if (BACKEND === 'file') {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.appendFileSync(FILE, `${JSON.stringify(record)}\n`);
    return { seq: readFile().length, ...record };
  }
  await syncFromStorage();
  const stored = { seq: next, ...record };
  await writeObject(next, record);
  cache.push(stored);
  next += 1;
  return stored;
}

// Newest first, so a quick look shows what just came in.
async function list({ limit = 200 } = {}) {
  if (BACKEND === 'file') return readFile().reverse().slice(0, limit);
  await syncFromStorage();
  return cache.slice(-limit).reverse();
}

module.exports = {
  validate, allow, add, list,
  BACKEND, FILE, PREFIX, MIN_MESSAGE, MAX_MESSAGE, RATE_LIMIT,
  _reset: () => { cache = []; next = 1; seen.clear(); },
};
