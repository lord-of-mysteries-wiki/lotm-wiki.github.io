'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const fm = require('hexo-front-matter');
const { marked } = require('marked');
const { buildPathwayView, translatePathwayView } = require('../themes/lotm/lib/pathway-view');

const root = path.resolve(__dirname, '..');

function markdownFiles(directory) {
  return fs.readdirSync(directory, { recursive: true })
    .filter(file => file.endsWith('.md') && fs.statSync(path.join(directory, file)).isFile())
    .sort();
}

const sourceDirectory = path.join(root, 'source');
const entries = new Map();
for (const file of markdownFiles(sourceDirectory)) {
  const contents = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
  const page = fm.parse(contents);
  const key = page.entry_id || file;
  if (entries.has(key)) throw new Error('Duplicate canonical translation target: ' + key);
  const revision = createHash('sha256').update(contents).digest('hex');
  entries.set(key, { file, page, revision });
}

const translationsRoot = path.join(root, 'translations');
const requireComplete = process.argv.includes('--complete');
const englishPathwaySections = new Map([
  ['魔药配方', 'Potion formula'],
  ['晋升仪式', 'Advancement ritual'],
  ['晋升仪式条件', 'Advancement ritual'],
  ['魔药配方、晋升仪式', 'Potion formula and advancement ritual'],
  ['能力', 'Abilities'],
  ['名称与别名', 'Names and aliases'],
  ['序列名称与能力', 'Sequence names and abilities'],
  ['途径资料', 'Pathway overview'],
  ['序列 3 及以上人物', 'Beyonders at Sequence 3 and above'],
  ['来源说明', 'Source'],
  ['斯蒂亚诺受箓', 'Stiano’s ordination'],
  ['天师提出的两种箓与斯蒂亚诺的选择', 'The Celestial Master’s two registers and Stiano’s choice'],
  ['非凡特性与恩赐', 'Beyonder characteristics and boons'],
  ['吉达斯的献祭与罗教圣女的特性', 'Zedus’s offering and the characteristic of the Luo Sect’s Holy Maidens']
]);

function verifyEnglishPathways(entries, drafts, terms) {
  const isCurrent = id => drafts.get(id)?.source_revision === entries.get(id).revision;
  for (const [key, { page }] of entries) {
    if (!page.pathway_page || !isCurrent(key)) continue;
    const members = [...entries].filter(([, entry]) => entry.page.pathway === page.title && entry.page['sequence-name']);
    if (members.length !== 10 || members.some(([id]) => !isCurrent(id))) continue;
    const canonical = buildPathwayView(
      { ...page, content: marked.parse(page._content) },
      members.map(([, { page }]) => ({ ...page, content: marked.parse(page._content) }))
    );
    const localized = id => ({
      name: terms[id]?.name || drafts.get(id).title,
      html: marked.parse(drafts.get(id)._content)
    });
    const sequences = new Map(members.map(([id, entry]) => [Number(entry.page['sequence-level']), localized(id)]));
    const view = translatePathwayView(canonical, localized(key), sequences, englishPathwaySections);
    console.log(view.title + ': ' + view.sequences.length + ' translated sequences, ' + view.references.length + ' reused sources');
  }
}

for (const language of fs.readdirSync(translationsRoot, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
  const termsPath = path.join(translationsRoot, 'terms.' + language.name + '.json');
  const terms = fs.existsSync(termsPath) ? JSON.parse(fs.readFileSync(termsPath, 'utf8')) : {};
  const nonempty = value => typeof value === 'string' && value.trim();
  for (const [key, { name, aliases = [] }] of Object.entries(terms)) {
    if (!entries.has(key) || !nonempty(name) || !Array.isArray(aliases) || !aliases.every(nonempty)
        || new Set([name, ...aliases]).size !== aliases.length + 1) {
      throw new Error('Invalid localized term or target: ' + key);
    }
  }
  const directory = path.join(translationsRoot, language.name);
  const covered = new Map();
  const stale = [];
  for (const file of markdownFiles(directory)) {
    const draft = fm.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
    const key = draft.translation_of;
    const target = entries.get(key);
    if (!target || covered.has(key)) throw new Error('Unknown or duplicate translation target: ' + language.name + '/' + file);
    if (Object.hasOwn(terms, key) ? Object.hasOwn(draft, 'title') : !nonempty(draft.title)) {
      throw new Error('Keep a single translation title in the terminology file or draft: ' + file);
    }
    if (Object.keys(draft).some(field => !['translation_of', 'title', 'aliases', 'source_revision', 'event_summary', 'event_calendar_label', '_content', '_delimiter'].includes(field))) {
      throw new Error('Translation metadata contains a field outside the draft contract: ' + file);
    }
    if (draft.aliases !== undefined && (!Array.isArray(draft.aliases) || !draft.aliases.every(nonempty)
        || new Set(draft.aliases).size !== draft.aliases.length || Object.hasOwn(terms, key))) {
      throw new Error('Invalid aliases or aliases already maintained in the glossary: ' + file);
    }
    for (const field of ['event_summary', 'event_calendar_label']) {
      if (!target.page[field] && !Object.hasOwn(draft, field)) continue;
      if (!target.page[field] || typeof draft[field] !== 'string' || !draft[field].trim()) {
        throw new Error('Translation must match the source event text fields: ' + file + ' / ' + field);
      }
    }
    if (target.page._content.trim() && !draft._content.trim()) {
      throw new Error('Source page has content, but its translation is empty: ' + file);
    }
    if (typeof draft.source_revision !== 'string' || !/^[0-9a-f]{64}$/.test(draft.source_revision)) {
      throw new Error('Missing or invalid source revision: ' + file);
    }
    if (draft.source_revision !== target.revision) stale.push(file);
    covered.set(key, draft);
  }

  console.log(language.name + ': ' + covered.size + ' drafts for ' + entries.size + ' Markdown sources; '
    + Object.keys(terms).length + ' localized terms');
  for (const file of stale) console.error('Source changed since translation: ' + language.name + '/' + file);
  if (language.name === 'en') verifyEnglishPathways(entries, covered, terms);
  const missing = [...entries].filter(([key]) => !covered.has(key));
  if (requireComplete && (missing.length || stale.length)) {
    console.error(language.name + ': ' + missing.length + ' missing drafts and ' + stale.length + ' stale drafts');
    process.exitCode = 1;
  }
  if (process.argv.includes('--missing')) {
    for (const [key, { file, page }] of missing) {
      console.log([key, file, page.title || ''].join('\t'));
    }
  }
}
