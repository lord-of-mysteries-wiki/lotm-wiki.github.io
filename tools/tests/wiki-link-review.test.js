const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {pageReviewId, reviewKey, destinationKey} = require('../lib/wiki-link-review');

test('review identity survives source moves and display-title changes with a permanent ID', () => {
  const old = {entry_id: 'event-0361', title: '旧标题'};
  assert.equal(pageReviewId(old, 'timeline'), pageReviewId({...old, title: '新标题'}, 'timeline'));
  assert.equal(pageReviewId({title: '物品', permalink: 'artifacts/entries/物品/'}, 'artifacts'),
    pageReviewId({title: '正式名', permalink: 'artifacts/entries/物品/'}, 'artifacts'));
});

test('a review covers the exact line, term, source and full set of targets', () => {
  const row = {source: 'entry:event-0361', term: '甲', targets: ['entry:a', 'entry:b'], excerpt: '甲在这里。'};
  assert.equal(reviewKey(row), reviewKey({...row, targets: [...row.targets].reverse()}));
  for (const delta of [{source: 'entry:event-0026'}, {term: '乙'}, {targets: ['entry:a']}, {excerpt: '甲在别处。'}]) {
    assert.notEqual(reviewKey(row), reviewKey({...row, ...delta}));
  }
});

test('sequences in a pathway have distinct destinations and review IDs', () => {
  const url = '/worldview/pathways/途径/途径.html';
  assert.notEqual(destinationKey(url), destinationKey(url + '#sequence-0'));
  assert.notEqual(destinationKey(url + '#sequence-0'), destinationKey(url + '#sequence-1'));
  assert.equal(destinationKey(url + '?x=1#sequence-1'), destinationKey(url + '#sequence-1'));
  assert.equal(destinationKey('characters/entries/甲/index.html#经历'), destinationKey('characters/entries/甲/'));
  const identity = level => pageReviewId({pathway: '途径', 'sequence-level': level}, 'worldview/pathways');
  assert.notEqual(identity(0), identity(1));
});

test('automatic links honor reviewed rejections in bodies and event summaries', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-link-review-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  function write(relative, contents) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, contents);
    return file;
  }
  for (const script of ['tools/auto-link-sequences.js', 'tools/lib/wiki-link-review.js']) {
    write(script, fs.readFileSync(script, 'utf8'));
  }
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
  write('source/characters/entries/菲利普.md', '---\ntitle: 菲利普\nentry_id: philippe\npermalink: characters/entries/菲利普/\n---\n');
  const place = '他沿菲利普斯街走去。';
  const summaryLine = 'event_summary: "' + place + '"';
  const article = write('source/characters/entries/旅客.md',
    '---\ntitle: 旅客\nentry_id: traveler\n---\n' + place + '\n他随后见到菲利普本人。\n');
  const event = write('source/timeline/出门.md',
    '---\ntitle: 出门\nentry_id: trip\ntimeline_event: true\n' + summaryLine + '\n---\n');
  const reviewed = new Map([['entry:traveler', place], ['entry:trip', summaryLine]]);
  write('tools/wiki-link-rejections.json', JSON.stringify([...reviewed].map(([source, excerpt]) => ({
    source, excerpt, term: '菲利普', targets: ['entry:philippe']
  }))));
  execFileSync(process.execPath, ['tools/auto-link-sequences.js', '--apply'], {cwd: root});
  const body = fs.readFileSync(article, 'utf8');
  assert.ok(body.includes(place));
  assert.ok(body.includes('他随后见到[菲利普](菲利普/)本人。'));
  assert.doesNotMatch(fs.readFileSync(event, 'utf8'), /event_summary_links:/);
});
