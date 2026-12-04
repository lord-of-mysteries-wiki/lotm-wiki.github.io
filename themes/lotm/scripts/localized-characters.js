'use strict';

const fs = require('node:fs');
const path = require('node:path');
const fm = require('hexo-front-matter');
const {parseDocument, DomUtils} = require('htmlparser2');
const {normalize} = require('../lib/wiki-links');
const {createCharacterReferences} = require('../lib/character-references');
const {englishSource, projectCharacter, noteRevision, relationTranslationRevision} = require('../lib/localized-character');
const {characterRelationRows, progressionRows} = require('../lib/character-records');

// Published routes are explicit. Drafts alone supply names and search terms.
const publications = new Map([['klein', 'en/characters/klein/']]);
const englishCatalog = 'en/characters/';
const chineseCatalog = 'characters/';
const zh = 'zh-CN';
let data;

function get() {
  if (data) return data;
  const pages = hexo.locals.get('pages').toArray();
  const byId = new Map(pages.map(page => [page.entry_id || page.source, page]));
  const byPath = new Map(pages.map(page => [normalize(page.path), page]));
  const directory = path.join(hexo.base_dir, 'translations');
  const terms = JSON.parse(fs.readFileSync(path.join(directory, 'terms.en.json'), 'utf8'));
  const drafts = new Map();
  for (const file of fs.readdirSync(path.join(directory, 'en')).filter(file => file.endsWith('.md'))) {
    const draft = fm.parse(fs.readFileSync(path.join(directory, 'en', file), 'utf8'));
    if (!byId.has(draft.translation_of) || drafts.has(draft.translation_of)) throw Error('Invalid English draft target: ' + file);
    drafts.set(draft.translation_of, draft);
  }
  const englishName = id => terms[id]?.name || drafts.get(id)?.title;
  const nameIndexes = new Map();
  for (const [id, page] of byId) {
    const name = englishName(id);
    if (!name) continue;
    const setName = (type, key) => {
      if (!key) return;
      if (!nameIndexes.has(type)) nameIndexes.set(type, new Map());
      const names = nameIndexes.get(type);
      if (names.has(key) && names.get(key) !== name) names.set(key, '');
      else names.set(key, name);
    };
    if (page.pathway_page) setName('pathway', page.title.replace(/途径$/, ''));
    if (page.path.startsWith('worldview/organizations/')) setName('organization', page.title);
    if (page['sequence-name']) setName('sequence', page.pathway + '/' + page['sequence-level']);
  }
  const releases = new Map();
  const existing = new Set(byPath.keys());
  for (const [id, route] of publications) {
    const canonical = byId.get(id);
    const draft = drafts.get(id);
    if (!canonical?.character_profile || !draft || !englishName(id) || existing.has(normalize(route))) throw Error('Invalid translated character route: ' + id);
    const revision = noteRevision(fs.readFileSync(path.join(hexo.source_dir, canonical.source), 'utf8'));
    if (revision !== draft.source_revision) throw Error('Review published English character after source changes: ' + id);
    const html = hexo.render.renderSync({text: draft._content, engine: 'markdown'});
    const refs = createCharacterReferences({});
    const projection = projectCharacter(canonical, html, refs);
    releases.set(normalize(canonical.path), {canonical, route, projection, refs});
    existing.add(normalize(route));
  }
  data = {byId, byPath, drafts, terms, englishName, nameIndexes, releases, directory};
  return data;
}

function term(type, value) {
  const key = type === 'pathway' ? value?.replace(/途径$/, '') : value;
  return get().nameIndexes.get(type)?.get(key) || hexo.theme.i18n.get('en')[type + '_name.' + key] || value;
}

function translateCatalog(section, language) {
  const {byId, drafts, englishName, terms} = get();
  const book = key => hexoLabel(language, key === '诡秘之主' ? 'timeline_phase_lotm' : 'timeline_phase_coi');
  const localGroup = (branch, label) => {
    if (branch === 'all') return book(label);
    return term(branch === 'pathways' ? 'pathway' : 'organization', label);
  };
  return {...section, path: language === 'en' ? englishCatalog : section.path,
    branches: section.branches.map(branch => ({...branch, path: language === 'en' ? 'en/' + branch.path : branch.path,
      groups: branch.groups.map(group => ({...group, path: language === 'en' ? 'en/' + group.path : group.path,
        label: language === 'en' && group.label ? localGroup(branch.id, group.label) : group.label}))})),
    entries: section.entries.map(entry => {
      const url = language === 'en' ? publications.get(entry.id) : null;
      const name = englishName(entry.id);
      if (!byId.has(entry.id)) throw Error('Character catalog entry has no source: ' + entry.id);
      return {...entry, url: url || entry.url, title: language === 'en' ? name || entry.title : entry.title,
        language: language === 'en' && !url ? zh : undefined,
        aliases: [entry.title, entry.aliases, name, ...(terms[entry.id]?.aliases || drafts.get(entry.id)?.aliases || [])].filter(Boolean).join(' '),
        searchTerms: [...(entry.searchTerms || []), ...entry.works.map(book)],
        memberships: entry.memberships.map(group => ({...group, label: language === 'en' && group.label
          ? localGroup(group.branch, group.label) : group.label}))};
    })};
}

function hexoLabel(language, key) {
  return hexo.theme.i18n.__([language, zh])(key);
}

function localizedLink(href, base, context) {
  const root = context.config.root;
  const origin = new URL(context.config.url).origin;
  const url = new URL(href, origin + root + base);
  if (url.origin !== origin || !url.pathname.startsWith(root)) return {href};
  const sourcePath = normalize(url.pathname.slice(root.length));
  const canonical = get().byPath.get(sourcePath);
  const release = get().releases.get(sourcePath);
  // A self-link in a draft uses the draft heading. Other internal links are
  // written in terms of the canonical source and its canonical headings.
  const hash = release && url.hash && !href.startsWith('#')
    ? (release.projection.sections[decodeURIComponent(url.hash.slice(1))] || url.hash.slice(1))
    : url.hash.slice(1);
  return {href: context.url_for('/' + (release?.route || url.pathname.slice(root.length))) + url.search +
      (hash ? '#' + encodeURI(decodeURIComponent(hash)) : ''),
    language: release ? 'en' : zh, title: canonical && get().englishName(canonical.entry_id || canonical.source)};
}

function localRelations(page) {
  const translation = JSON.parse(fs.readFileSync(path.join(get().directory, 'relations.en.json'), 'utf8'));
  const model = this.wiki_model();
  const relations = new Map(model.relations.map(relation => [relation.id, relation]));
  return characterRelationRows(model, page.entry_id, page.profile_featured_relations).map(row => {
    const draft = translation[row.relationId];
    const revision = relationTranslationRevision(relations.get(row.relationId), row);
    if (!draft?.label?.trim() || !draft?.description?.trim() || draft.source_revision !== revision) {
      throw Error('Review published English relationship: ' + row.relationId);
    }
    return {...row, label: draft.label, description: draft.description, stages: [], groupLabel: '',
      time: {...row.time, label: row.time.label.replace(/(\d+)年(\d+)月(\d+)日/g, (_, year, month, day) =>
        new Intl.DateTimeFormat('en', {dateStyle: 'long', timeZone: 'UTC'}).format(new Date(Date.UTC(year, month - 1, day))))
        .replace('时期未定', hexoLabel('en', 'character_time_unknown')).replace('相对阶段', hexoLabel('en', 'character_time_relative'))},
      source: englishSource(row.source), sourceHint: englishSource(row.sourceHint)};
  });
}

function localProgression(stages) {
  return progressionRows(stages).map(stage => {
    const rank = stage.rank.replace(/^序列(\d+)$/, 'Sequence $1').replace(/^旧日$/, 'Great Old One');
    const numbered = /^序列(\d+)$/.exec(stage.rank);
    const name = numbered ? term('sequence', stage.pathway + '途径/' + numbered[1])
      : {'诡秘之主': 'Lord of Mysteries', '回收“错误”唯一性': 'Reclaimed the Error Uniqueness',
        '回收“门”唯一性': 'Reclaimed the Door Uniqueness'}[stage.name] || stage.name;
    return {...stage, rank, name, pathway: term('pathway', stage.pathway), sequence: name,
      source: englishSource(stage.source), sourceLabel: englishSource(stage.source)};
  });
}

hexo.extend.filter.register('before_generate', () => { data = undefined; });
hexo.extend.helper.register('localized_character_catalog', translateCatalog);
hexo.extend.helper.register('localized_character_catalog_root', lang => lang === 'en' ? englishCatalog : chineseCatalog);
hexo.extend.helper.register('localized_character_name', function (type, value) {
  return this.page.lang === 'en' ? term(type, value) : value;
});
hexo.extend.helper.register('localized_character_source', function (value) {
  return this.page.lang === 'en' ? englishSource(value) : value;
});
hexo.extend.helper.register('localized_character_link', function (href, base) {
  return this.page.lang === 'en' ? localizedLink(href, base, this) : {href};
});
hexo.extend.helper.register('localized_character_relations', localRelations);
hexo.extend.helper.register('localized_character_progression', localProgression);
hexo.extend.helper.register('localized_character_book', function (name) {
  if (this.page.lang !== 'en') return name;
  return name.split('、').map(book => {
    if (book === '诡秘之主') return this.__('timeline_phase_lotm');
    if (book === '宿命之环') return this.__('timeline_phase_coi');
    return book;
  }).join(this.__('character_list_separator'));
});
hexo.extend.helper.register('character_language_pair', function (page) {
  const current = normalize(page.path);
  const release = get().releases.get(normalize(page.localized_from || page.path));
  if (release) return {zh: release.canonical.path, en: release.route, sections: release.projection.sections};
  if (current === 'characters' || page.catalog_view?.owner === 'characters' && page.catalog_view.directory) {
    const relative = String(page.path).replace(/^en\//, '').replace(/index\.html$/, '');
    return {zh: relative, en: 'en/' + relative, sections: {}};
  }
  return null;
});

hexo.extend.generator.register('localized-character-profiles', function () {
  return [...get().releases.values()].map(({canonical, route, projection, refs}) => ({
    path: route + 'index.html', layout: ['index'],
    data: {...canonical, lang: 'en', path: route, title: get().englishName(canonical.entry_id),
      content: projection.body, profile_alias: get().drafts.get(canonical.entry_id).aliases?.[0], localized_from: canonical.path, localized_sections: projection.sections,
      localized_headings: projection.chineseHeadings, localized_references: refs.refs,
      catalog_view: {owner: 'characters', branch: 'all', directory: false}}
  }));
});

hexo.extend.helper.register('localized_character_body', function (page) {
  const document = parseDocument(page.content, {withStartIndices: true, withEndIndices: true});
  const links = DomUtils.findAll(node => node.name === 'a' && node.attribs.href && !node.attribs.href.startsWith('#'), document.children);
  let html = page.content;
  for (const node of links.reverse()) {
    const localized = localizedLink(node.attribs.href, page.localized_from, this);
    node.attribs.href = localized.href;
    if (localized.language) node.attribs.hreflang = localized.language;
    if (localized.language === zh) node.attribs['data-language-fallback'] = this.__('language_chinese_short');
    html = html.slice(0, node.startIndex) + DomUtils.getOuterHTML(node, {encodeEntities: 'utf8'}) + html.slice(node.endIndex + 1);
  }
  return html;
});
