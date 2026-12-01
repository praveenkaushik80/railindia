// HTTP tests: the real server on a random port, every JSON endpoint, every page.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

// The suggestion box must not write to the project's real storage while testing.
process.env.RAILINDIA_FEEDBACK_BACKEND = 'file';
process.env.RAILINDIA_FEEDBACK_FILE = path.join(os.tmpdir(), `railindia-feedback-${process.pid}.jsonl`);
process.env.RAILINDIA_ADMIN_TOKEN = 'test-token';

const { server } = require('../server');

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));

const get = async (p) => {
  const res = await fetch(base + p);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, type: res.headers.get('content-type'), text, json };
};

test('health and stations', async () => {
  assert.deepEqual((await get('/health')).json, { ok: true });
  const s = await get('/api/stations');
  assert.equal(s.status, 200);
  assert.ok(s.json.stations.length > 8000);
  assert.ok(s.json.meta.trainCount > 9000);
});

test('pages are served with HTML and static files with the right types', async () => {
  for (const p of ['/', '/map', '/insights', '/compare']) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.match(r.type, /text\/html/);
    assert.match(r.text, /<html/);
  }
  assert.match((await get('/i18n.js')).type, /javascript/);
  assert.equal((await get('/nope.html')).status, 404);
  assert.equal((await get('/../server.js')).status, 404, 'no path traversal');
});

test('static files revalidate with an ETag and ignore a cache-busting query', async () => {
  const first = await fetch(base + '/i18n.js?v=whatever');
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'an ETag is sent');
  assert.match(first.headers.get('cache-control'), /no-cache/);
  assert.match(await first.text(), /home\.footer\.suggest\.intro/, 'the query does not change the file served');

  const again = await fetch(base + '/i18n.js', { headers: { 'If-None-Match': etag } });
  assert.equal(again.status, 304, 'an unchanged file revalidates cheaply');

  const changed = await fetch(base + '/i18n.js', { headers: { 'If-None-Match': '"stale"' } });
  assert.equal(changed.status, 200, 'a stale validator gets the new file');
});

test('/api/times, /api/direct and /api/journey', async () => {
  assert.equal((await get('/api/times?from=NDLS')).status, 200);
  assert.equal((await get('/api/times?from=ZZZZ')).status, 404);
  const d = await get('/api/direct?from=NDLS&to=HWH');
  assert.equal(d.status, 200);
  assert.ok(d.json.trains.length > 0);
  assert.equal((await get('/api/direct?from=NDLS&to=NDLS')).status, 400);
  assert.equal((await get('/api/journey?from=NDLS&to=HWH&date=2026-13-01')).status, 400);
  const j = await get('/api/journey?from=ndls&to=mas');
  assert.equal(j.status, 200, 'codes are case-insensitive');
  assert.ok(j.json.legs.length >= 1);
});

test('/api/forecast validates and answers', async () => {
  const f = await get('/api/forecast?from=NDLS&to=MMCT&horizon=14');
  assert.equal(f.status, 200);
  assert.equal(f.json.forecast.length, 14);
  assert.equal(f.json.leaderboard.length, 5);
  assert.equal((await get('/api/forecast?from=NDLS&to=XXXX')).status, 404);
  assert.equal((await get('/api/forecast?from=NDLS&to=NDLS')).status, 400);
  const clamped = await get('/api/forecast?from=NDLS&to=MMCT&horizon=999');
  assert.equal(clamped.json.forecast.length, 56, 'horizon clamps to 56');
});

test('/api/forecast/llm reports availability honestly', { timeout: 120000 }, async () => {
  const r = await get('/api/forecast/llm?from=NDLS&to=MMCT&horizon=7');
  if (process.env.MANUS_API_URL && process.env.MANUS_API_KEY) {
    assert.ok([200, 502].includes(r.status), `status ${r.status}`);
    if (r.status === 200) { assert.equal(r.json.available, true); assert.equal(r.json.forecast.length, 7); }
  } else {
    assert.equal(r.status, 503);
    assert.equal(r.json.available, false);
  }
  assert.equal((await get('/api/forecast/llm?from=NDLS&to=NDLS')).status, 400);
});

test('/api/booking and its reports', async () => {
  const b = await get('/api/booking?class=3a&quota=gnwl&waitlist=22&days=12&from=NDLS&to=MMCT');
  assert.equal(b.status, 200);
  assert.ok(b.json.probability > 0 && b.json.probability < 1);
  assert.equal(b.json.overTime.length, 5);
  assert.equal((await get('/api/booking?class=ZZ')).status, 400);
  assert.equal((await get('/api/booking?class=SL&quota=ZZZZ')).status, 400);
  const rep = await get('/api/booking/report');
  assert.equal(rep.status, 200);
  assert.ok(rep.json.metrics.auc > 0.7);
  const tr = await get('/api/booking/trajectory?llm=0');
  assert.equal(tr.status, 200);
  assert.equal(tr.json.llm.available, false);
  assert.ok(tr.json.models.length >= 5);
  assert.equal(tr.json.models.find((m) => m.id === 'persistence').mase, 1);
});

test('/api/chat rejects GET and bad bodies', async () => {
  assert.equal((await get('/api/chat')).status, 405);
  const res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not json' });
  assert.equal(res.status, 400);
  const empty = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"messages":[]}' });
  assert.equal(empty.status, 400);
});

test('/api/feedback stores a suggestion and reads it back with the token', async () => {
  const raw = (body) => fetch(base + '/api/feedback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  // Every suggestion needs a solved challenge, so each call fetches a fresh one.
  const post = async (body) => {
    const challenge = (await get('/api/feedback/challenge')).json;
    const [a, op, b] = challenge.question.split(' ');
    const answer = op === '+' ? Number(a) + Number(b) : Number(a) - Number(b);
    return raw({ captchaToken: challenge.token, captchaAnswer: answer, ...body });
  };

  const ok = await post({ email: 'rider@example.com', message: 'Please add Konkan Railway halts.', lang: 'en' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ok, true);

  assert.equal((await post({ message: 'hi' })).status, 400, 'too short');
  assert.equal((await post({ email: 'not-an-address', message: 'A real suggestion.' })).status, 400, 'bad email');
  assert.equal((await post({ message: 'A real suggestion.', website: 'spam' })).status, 400, 'honeypot');

  const noCaptcha = await raw({ message: 'A real suggestion with no spam check.' });
  assert.equal(noCaptcha.status, 400, 'a suggestion without a solved challenge is refused');
  assert.equal((await noCaptcha.json()).error, 'captcha');

  assert.equal((await get('/api/feedback')).status, 401, 'reading needs the token');
  const read = await get('/api/feedback?token=test-token');
  assert.equal(read.status, 200);
  assert.equal(read.json.items[0].email, 'rider@example.com');
  assert.match(read.json.items[0].message, /Konkan/);
});

test('the rate limit answers 429 before anything is stored', async () => {
  // The limit is five per visitor per ten minutes; the test above already spent some of them.
  let last;
  for (let i = 0; i < 8; i += 1) {
    const challenge = (await get('/api/feedback/challenge')).json;
    const [a, op, b] = challenge.question.split(' ');
    last = await fetch(base + '/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Flood attempt number ${i}.`,
        captchaToken: challenge.token,
        captchaAnswer: op === '+' ? Number(a) + Number(b) : Number(a) - Number(b),
      }),
    });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  assert.equal((await last.json()).error, 'tooMany');
});

test('/api/compare lists every scored model with accuracy and runtime', async () => {
  const r = await get('/api/compare');
  assert.equal(r.status, 200);
  assert.ok(r.json.models.length >= 10, `${r.json.models.length} models`);
  assert.equal(r.json.series, 59);
  for (const m of r.json.models) {
    for (const k of ['mae', 'rmse', 'withinCi', 'directionHit', 'mase']) {
      assert.ok(Number.isFinite(m[k]), `${m.id}.${k}`);
    }
    assert.equal(typeof m.onLeaderboard, 'boolean', m.id);
    assert.ok(m.msPerSeries === null || m.msPerSeries >= 0, `${m.id} runtime`);
  }
  // Sorted by error, with the persistence baseline scoring exactly 1.
  const maes = r.json.models.map((m) => m.mae);
  assert.deepEqual(maes, [...maes].sort((a, b) => a - b));
  assert.equal(Math.round(r.json.models.find((m) => m.id === 'persistence').mase * 100), 100);
});
