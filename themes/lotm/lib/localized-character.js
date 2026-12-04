'use strict';

const {createHash} = require('node:crypto');
const {parseDocument, DomUtils} = require('htmlparser2');
const {createCharacterReferences} = require('./character-references');

const chineseNumber = value => {
  const [tens, units] = value.split('十');
  const digit = char => '零一二三四五六七八九'.indexOf(char || '零');
  return units === undefined ? digit(tens) : (digit(tens) || 1) * 10 + digit(units);
};

function englishSource(source) {
  return String(source || '')
    .replace(/《诡秘之主》/g, 'Lord of Mysteries, ')
    .replace(/《宿命之环》/g, 'Circle of Inevitability, ')
    .replace(/第([一二三四五六七八九十]+)[卷部]/g, (_, number) => 'vol. ' + chineseNumber(number) + ', ')
    .replace(/(?:第)?(\d+)章?\s*[至—–-]\s*第?(\d+)章/g, 'ch. $1–$2')
    .replace(/第(\d+)章/g, 'ch. $1')
    .replace(/(?:、|，)\s*ch\. (\d+)/g, ', $1')
    .replace(/、\s*(?=vol\.)/g, '; ')
    .replace(/；/g, '; ');
}

function structuralBlocks(html) {
  return DomUtils.findAll(node => /^h[2-6]$/.test(node.name) ||
    ['p', 'li', 'blockquote'].includes(node.name), parseDocument(html, {withEndIndices: true}).children)
    .filter(node => !insideLeaf(node));
}

function insideLeaf(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (['li', 'blockquote'].includes(parent.name)) return true;
  }
  return false;
}

// Pair the existing draft to its reviewed source structure. A changed source
// or a changed block shape requires review before chapter evidence can move.
function projectCharacter(canonical, englishHTML, references) {
  const original = createCharacterReferences(canonical);
  const oldBlocks = [];
  for (const node of structuralBlocks(original.body)) {
    const ids = DomUtils.findAll(child => child.attribs?.['data-source-target'], node.children || [])
      .map(child => Number(child.attribs['data-source-target'].split('-').at(-1)) - 1);
    if (!DomUtils.textContent(node).trim() && node.name === 'p' && oldBlocks.length) {
      oldBlocks.at(-1).ids.push(...ids);
    } else {
      oldBlocks.push({node, ids});
    }
  }
  const newBlocks = structuralBlocks(englishHTML);
  if (newBlocks.length !== oldBlocks.length) throw Error('English character draft has a different block structure: ' + canonical.entry_id);
  const sections = {}, chineseHeadings = {}, inserts = [];
  const scope = [];
  for (const [index, node] of newBlocks.entries()) {
    const {node: old, ids} = oldBlocks[index];
    if (old.name !== node.name) throw Error('English character block type differs: ' + canonical.entry_id + ' / ' + index);
    if (/^h[2-6]$/.test(node.name)) {
      if (!old.attribs.id || !node.attribs.id || Object.hasOwn(sections, old.attribs.id)) throw Error('Missing or duplicate localized heading: ' + canonical.entry_id);
      sections[old.attribs.id] = node.attribs.id;
      chineseHeadings[DomUtils.textContent(node)] = DomUtils.textContent(old);
      const level = Number(node.name[1]);
      scope.length = level;
      scope[level] = DomUtils.textContent(node);
    }
    const label = scope.filter(Boolean).join(' / ') || 'Overview';
    const markers = [...new Set(ids)].map(id => references.citeWhole(englishSource(original.refs[id].source), label)).join('');
    if (markers) inserts.push({at: englishHTML.lastIndexOf('</' + node.name + '>', node.endIndex), markers});
  }
  let body = englishHTML;
  for (const {at, markers} of inserts.reverse()) {
    if (at < 0) throw Error('Cannot attach character citation: ' + canonical.entry_id);
    body = body.slice(0, at) + markers + body.slice(at);
  }
  return {body, sections, chineseHeadings};
}

function noteRevision(note) {
  return createHash('sha256').update(note).digest('hex');
}

function relationTranslationRevision(relation, row) {
  const {a, b, categories = [], tags = [], direction} = relation;
  return noteRevision(JSON.stringify([
    a, b, [...categories].sort(), [...tags].sort(), Object.entries(direction || {}).sort(),
    row.label, row.description
  ]));
}

module.exports = {englishSource, projectCharacter, noteRevision, relationTranslationRevision};
