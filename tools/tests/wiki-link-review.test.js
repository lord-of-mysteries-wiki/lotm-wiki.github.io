const {test} = require('node:test');
const assert = require('node:assert/strict');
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
