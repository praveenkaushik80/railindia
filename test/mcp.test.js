// The MCP endpoint: the real server on a random port, spoken to the way an MCP client does.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
process.env.RAILINDIA_FEEDBACK_BACKEND = 'file';
process.env.RAILINDIA_FEEDBACK_FILE = path.join(os.tmpdir(), `railindia-feedback-mcp-${process.pid}.jsonl`);
const { server } = require('../server');
const { TOOLS } = require('../lib/chat');

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));

let nextId = 1;
async function rpc(method, params, headers = {}) {
  const res = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, ...(params ? { params } : {}) }),
  });
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).body.result;

test('initialize negotiates a protocol version and offers tools only', async () => {
  const { status, body } = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' },
  });
  assert.equal(status, 200);
  assert.equal(body.result.protocolVersion, '2025-03-26', 'a known version is echoed');
  assert.equal(body.result.serverInfo.name, 'railindia');
  assert.deepEqual(Object.keys(body.result.capabilities), ['tools']);
  assert.match(body.result.instructions, /find_stations/);
  const unknown = await rpc('initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(unknown.body.result.protocolVersion, '2025-06-18', 'an unknown version gets our newest');
  // The initialized notification has no id and is acknowledged with 202 and no body.
  const res = await fetch(base + '/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  assert.equal(res.status, 202);
  assert.equal(await res.text(), '');
  assert.deepEqual((await rpc('ping')).body.result, {});
});

test('tools/list offers the four assistant tools and the booking model, all read-only', async () => {
  const { tools } = (await rpc('tools/list')).body.result;
  assert.deepEqual(tools.map((t) => t.name),
    ['find_stations', 'direct_trains', 'fastest_journey', 'reachable_within', 'booking_chance']);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.ok(t.description.length > 40, t.name);
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.destructiveHint, false, t.name);
  }
  // The same definitions the in-app assistant uses, so the two can never drift apart.
  for (const { function: f } of TOOLS) {
    assert.deepEqual(tools.find((t) => t.name === f.name).inputSchema, f.parameters, f.name);
  }
});

test('every tool answers with text and structured content', async () => {
  const s = await call('find_stations', { query: 'Mumbai' });
  assert.equal(s.isError, false);
  assert.ok(s.structuredContent.matches.some((m) => m.code === 'MMCT'));
  assert.deepEqual(JSON.parse(s.content[0].text), s.structuredContent);

  const d = await call('direct_trains', { from: 'NDLS', to: 'MMCT' });
  assert.ok(d.structuredContent.count > 0);

  const j = await call('fastest_journey', { from: 'NDLS', to: 'MMCT', date: '2026-12-10' });
  assert.ok(j.structuredContent.legs.length >= 1);
  assert.match(j.structuredContent.map_url, /\/map#NDLS\/MMCT\/2026-12-10$/);

  const r = await call('reachable_within', { from: 'NDLS', hours: 5 });
  assert.ok(r.structuredContent.reachable_stations > 10);
  assert.match(r.structuredContent.map_url, /\/map#NDLS$/);

  const b = await call('booking_chance', { waitlist: 10, class: '3A', days_before_departure: 14 });
  assert.equal(b.isError, false);
  const p = b.structuredContent.chance_to_travel_pct;
  assert.ok(p > 0 && p <= 100, `chance ${p}`);
  assert.ok(b.structuredContent.chance_of_full_berth_pct <= p, 'a berth is never likelier than travelling');
  assert.equal(b.structuredContent.class, '3A');
  // A longer waitlist never helps.
  const worse = await call('booking_chance', { waitlist: 120, class: '3A', days_before_departure: 14 });
  assert.ok(worse.structuredContent.chance_to_travel_pct < p);
});

test('bad arguments come back as tool errors the model can fix', async () => {
  const unknownStation = await call('direct_trains', { from: 'NOPE', to: 'MMCT' });
  assert.equal(unknownStation.isError, true);
  assert.match(unknownStation.content[0].text, /find_stations/);
  const badClass = await call('booking_chance', { waitlist: 5, class: 'ZZ' });
  assert.equal(badClass.isError, true);
  assert.match(badClass.content[0].text, /class must be one of/);
  const badDate = await call('fastest_journey', { from: 'NDLS', to: 'MMCT', date: '2026-02-31' });
  assert.equal(badDate.isError, true);
});

test('protocol errors, batches and the HTTP edges', async () => {
  assert.equal((await rpc('tools/call', { name: 'book_ticket', arguments: {} })).body.error.code, -32602);
  assert.equal((await rpc('sampling/createMessage')).body.error.code, -32601);
  const bad = await fetch(base + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);

  const batch = await fetch(base + '/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([
      { jsonrpc: '2.0', id: 'a', method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'b', method: 'tools/list' },
    ]),
  });
  const out = await batch.json();
  assert.deepEqual(out.map((m) => m.id), ['a', 'b'], 'notifications get no reply in a batch');

  assert.equal((await fetch(base + '/mcp')).status, 405, 'no server-initiated stream');
  assert.equal((await fetch(base + '/mcp', { method: 'DELETE' })).status, 405);
  assert.equal((await fetch(base + '/mcp', { method: 'OPTIONS' })).status, 204);
  const foreign = await rpc('ping', null, { Origin: 'https://evil.example' });
  assert.equal(foreign.status, 403, 'a page on another site cannot drive the endpoint');
  const own = await rpc('ping', null, { Origin: base });
  assert.equal(own.status, 200);
});
