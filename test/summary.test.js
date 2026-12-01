// The weekly digest: keyword grouping, repair of a model answer and the rendered page.
const test = require('node:test');
const assert = require('node:assert/strict');

const { fallbackThemes, keywordTheme, normalize, render } = require('../tools/summarize-feedback');

const items = [
  { seq: 1, at: '2026-11-25T06:00:00.000Z', email: 'a@example.com', message: 'Vande Bharat 22439 is missing from the map.', lang: 'en' },
  { seq: 2, at: '2026-11-26T06:00:00.000Z', email: null, message: 'नक्शे पर हिंदी में स्टेशन के नाम दिखाइए।', lang: 'hi' },
  { seq: 3, at: '2026-11-27T06:00:00.000Z', email: 'b@example.com', message: 'Let the planner pick a departure time.', lang: 'en' },
];

test('keyword grouping reads both scripts', () => {
  assert.equal(keywordTheme('The map colours are hard to read'), 'The map');
  assert.equal(keywordTheme('नक्शे पर हिंदी में नाम दिखाइए'), 'Language and translation');
  assert.equal(keywordTheme('यात्रा प्लानर में समय चुनने दीजिए'), 'Journeys and the planner');
  assert.equal(keywordTheme('Something entirely unrelated.'), 'Everything else');

  const themes = fallbackThemes(items);
  assert.equal(themes.reduce((n, t) => n + t.seqs.length, 0), 3, 'every suggestion lands somewhere');
  assert.equal(new Set(themes.flatMap((t) => t.seqs)).size, 3, 'and only once');
});

test('a model answer is repaired, never trusted with the bookkeeping', () => {
  const themes = normalize([
    { theme: 'Missing trains', summary: 'One train is absent.', priority: 'high', action: 'Add 22439.', seqs: [1, 1, 99] },
    { theme: 'Empty', summary: 'Nothing here.', seqs: [] },
    { theme: 'Bad priority', summary: '', priority: 'urgent', seqs: [3] },
  ], items);

  const placed = themes.flatMap((t) => t.seqs);
  assert.deepEqual([...placed].sort(), [1, 2, 3], 'duplicates and unknown numbers dropped, the forgotten one added');
  assert.equal(themes[0].priority, 'high');
  assert.equal(themes.find((t) => t.theme === 'Bad priority').priority, null, 'an invalid priority is dropped');
  assert.ok(!themes.some((t) => t.theme === 'Empty'), 'an empty theme is left out');
});

test('the digest names the window, the count and the addresses to reply to', () => {
  const page = render({
    items,
    themes: fallbackThemes(items),
    from: '2026-11-24T00:00:00.000Z',
    to: '2026-12-01T00:00:00.000Z',
    grouping: 'llm',
  });
  assert.match(page, /# RailIndia suggestions, 24 Nov to 1 Dec/);
  assert.match(page, /3 new suggestions in \d+ themes/);
  assert.match(page, /a@example\.com, b@example\.com/);
  assert.match(page, /22439/);
});
