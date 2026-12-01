// The suggestion store: validation, the rate limit and the file round-trip.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE = path.join(os.tmpdir(), `railindia-feedback-unit-${process.pid}.jsonl`);
process.env.RAILINDIA_FEEDBACK_BACKEND = 'file';
process.env.RAILINDIA_FEEDBACK_FILE = FILE;

const feedback = require('../lib/feedback');

test.after(() => { try { fs.unlinkSync(FILE); } catch { /* already gone */ } });

test('validation keeps what is usable and names what is not', () => {
  assert.equal(feedback.validate({ message: 'no' }).error, 'tooShort');
  assert.equal(feedback.validate({ message: 'x'.repeat(2001) }).error, 'tooLong');
  assert.equal(feedback.validate({ message: 'A fine suggestion.', email: 'nope' }).error, 'badEmail');
  assert.equal(feedback.validate({ message: 'A fine suggestion.', website: 'bot' }).error, 'rejected');

  const { record } = feedback.validate({ message: '  Add Vande Bharat times.\u0007  ', email: ' Rider@Example.com ', lang: 'hi' });
  assert.equal(record.message, 'Add Vande Bharat times.');
  assert.equal(record.email, 'Rider@Example.com');
  assert.equal(record.lang, 'hi');
  assert.ok(!Number.isNaN(Date.parse(record.at)));
  assert.equal(feedback.validate({ message: 'No address at all, fine.' }).record.email, null);
});

test('the rate limit lets a few through and then stops', () => {
  feedback._reset();
  for (let i = 0; i < feedback.RATE_LIMIT; i += 1) assert.equal(feedback.allow('1.2.3.4'), true, `attempt ${i + 1}`);
  assert.equal(feedback.allow('1.2.3.4'), false);
  assert.equal(feedback.allow('5.6.7.8'), true, 'another visitor is unaffected');
});

test('suggestions are appended and read back newest first', async () => {
  feedback._reset();
  fs.rmSync(FILE, { force: true });
  await feedback.add(feedback.validate({ message: 'First one.' }).record);
  const second = await feedback.add(feedback.validate({ message: 'Second one.', email: 'a@b.co' }).record);
  assert.equal(second.seq, 2);
  const items = await feedback.list();
  assert.equal(items.length, 2);
  assert.equal(items[0].message, 'Second one.');
  assert.equal(items[1].message, 'First one.');
  assert.equal(items[0].email, 'a@b.co');
});

test('removed suggestions disappear from the list and keep the numbering', async () => {
  feedback._reset();
  fs.rmSync(FILE, { force: true });
  await feedback.add(feedback.validate({ message: 'Keep this one.' }).record);
  await feedback.add(feedback.validate({ message: 'Remove this one.', email: 'a@b.co' }).record);

  assert.deepEqual(await feedback.remove([2]), [2]);
  assert.deepEqual(await feedback.remove([2]), [], 'removing twice changes nothing');
  assert.deepEqual(await feedback.remove([99]), [], 'a number that was never used is ignored');

  const items = await feedback.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].message, 'Keep this one.');
  assert.equal(items[0].seq, 1);
  assert.ok(!fs.readFileSync(FILE, 'utf8').includes('a@b.co'), 'the text and the address are gone');

  const third = await feedback.add(feedback.validate({ message: 'A later one.' }).record);
  assert.equal(third.seq, 3, 'a removed suggestion does not free its number');
});
