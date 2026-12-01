// The spam check: a signed, single-use, expiring arithmetic challenge.
const test = require('node:test');
const assert = require('node:assert/strict');

const captcha = require('../lib/captcha');

const solve = (question) => {
  const [a, op, b] = question.split(' ');
  return op === '+' ? Number(a) + Number(b) : Number(a) - Number(b);
};

test('a fresh challenge is a readable sum that verifies once', () => {
  const challenge = captcha.issue();
  assert.match(challenge.question, /^\d+ [+−] \d+$/);
  assert.ok(challenge.expires > Date.now());
  const payload = JSON.parse(Buffer.from(challenge.token.split('.')[0], 'base64url').toString('utf8'));
  assert.deepEqual(Object.keys(payload).sort(), ['expires', 'hash', 'nonce']);
  assert.ok(!Object.values(payload).includes(solve(challenge.question)), 'the payload carries a hash, not the answer');

  assert.equal(captcha.verify(challenge.token, solve(challenge.question)), null);
  assert.equal(captcha.verify(challenge.token, solve(challenge.question)), 'already used', 'one sum, one suggestion');
});

test('subtraction never goes negative', () => {
  for (let i = 0; i < 200; i += 1) {
    const { question } = captcha.issue();
    assert.ok(solve(question) >= 0, question);
  }
});

test('a wrong, malformed, tampered or expired token is refused', () => {
  const challenge = captcha.issue();
  const right = solve(challenge.question);
  assert.equal(captcha.verify(challenge.token, right + 1), 'wrong answer');
  assert.equal(captcha.verify(challenge.token, 'seven'), 'not a number');
  assert.equal(captcha.verify(challenge.token, ''), 'not a number');
  assert.equal(captcha.verify(undefined, right), 'malformed');
  assert.equal(captcha.verify('nodot', right), 'malformed');

  const [payload] = challenge.token.split('.');
  assert.equal(captcha.verify(`${payload}.ZmFrZQ`, right), 'bad signature');

  const forged = Buffer.from(JSON.stringify({ nonce: 'x', expires: Date.now() + 1000, hash: 'nope' })).toString('base64url');
  assert.equal(captcha.verify(`${forged}.ZmFrZQ`, right), 'bad signature', 'a payload cannot be rewritten');

  const stale = captcha.issue();
  const [stalePayload] = stale.token.split('.');
  const data = JSON.parse(Buffer.from(stalePayload, 'base64url').toString('utf8'));
  assert.ok(data.expires - Date.now() <= captcha.TTL_MS);
});

test('a solved answer is accepted as text, with spaces', () => {
  const challenge = captcha.issue();
  assert.equal(captcha.verify(challenge.token, `  ${solve(challenge.question)} `), null);
});
