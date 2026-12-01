// A small spam check for the suggestion box.
//
// The server issues an arithmetic challenge and a signed token. The token carries only the
// expiry, a nonce and a hash of the expected answer, so nothing has to be remembered between
// the two requests and the answer cannot be read out of the token. Spent nonces are held in
// memory for as long as a token can live, so one solved challenge posts one suggestion.
//
// This is a speed bump for scripted spam, not an identity check: it sits alongside the
// honeypot field and the per-visitor rate limit in lib/feedback.js.

const crypto = require('crypto');

const TTL_MS = 10 * 60 * 1000;
const SECRET = process.env.RAILINDIA_CAPTCHA_SECRET
  || process.env.MANUS_JWT_SECRET
  || crypto.randomBytes(32).toString('hex');

const b64 = (value) => Buffer.from(value).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
const answerHash = (answer, nonce) => crypto.createHmac('sha256', SECRET).update(`${nonce}:${answer}`).digest('base64url');

// Nonces already redeemed, and when they stop mattering.
const spent = new Map();

function sweep(now = Date.now()) {
  for (const [nonce, expiry] of spent) if (expiry < now) spent.delete(nonce);
}

// Small numbers, a sum or a difference, never negative: readable in any language, and the
// question travels as digits so it needs no translation.
function issue() {
  const op = Math.random() < 0.5 ? '+' : '−';
  let a = 2 + Math.floor(Math.random() * 8);
  let b = 1 + Math.floor(Math.random() * 7);
  if (op === '−' && b > a) [a, b] = [b, a];
  const answer = op === '+' ? a + b : a - b;

  const nonce = crypto.randomBytes(9).toString('base64url');
  const expires = Date.now() + TTL_MS;
  const payload = b64(JSON.stringify({ nonce, expires, hash: answerHash(answer, nonce) }));
  return { question: `${a} ${op} ${b}`, token: `${payload}.${sign(payload)}`, expires };
}

// Returns null when it is good, or a short reason for the log.
function verify(token, given) {
  sweep();
  if (typeof token !== 'string' || !token.includes('.')) return 'malformed';
  const [payload, signature] = token.split('.', 2);
  const expected = sign(payload);
  if (signature.length !== expected.length
    || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return 'bad signature';

  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
  catch { return 'malformed'; }
  if (!data || typeof data.nonce !== 'string') return 'malformed';
  if (!(data.expires > Date.now())) return 'expired';
  if (spent.has(data.nonce)) return 'already used';

  const answer = String(given ?? '').trim().replace(/[٠-٩۰-۹]/g, (d) => '0123456789'['٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(d) % 10]);
  if (!/^-?\d{1,3}$/.test(answer)) return 'not a number';
  if (answerHash(Number(answer), data.nonce) !== data.hash) return 'wrong answer';

  spent.set(data.nonce, data.expires);
  return null;
}

module.exports = { issue, verify, TTL_MS, _spent: spent };
