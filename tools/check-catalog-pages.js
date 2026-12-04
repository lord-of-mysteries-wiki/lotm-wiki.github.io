'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseDocument,DomUtils}=require('htmlparser2');
const {selectEntries,catalogResults}=require('../source/js/catalog');
const {loadModel}=require('./lib/content-model');
const classes=(node,name)=>(node.attribs?.class||'').split(/\s+/).includes(name);
let pages=0,links=0;
for(const index of ['worldview','characters','artifacts','en-characters']){
 const data=JSON.parse(fs.readFileSync('public/catalog-data/'+index+'.json','utf8'));
 const owner = data.id;
 const expected=new Map([[data.path,{count:data.entries.length}]]);
 for(const branch of data.branches){expected.set(branch.path,{branch,count:selectEntries(data,branch.id).length});for(const group of branch.groups)expected.set(group.path,{branch,group:group.id,count:selectEntries(data,branch.id,group.id).length});}
 for(const [route,view]of expected){
  const file=path.join('public',route,'index.html'),html=fs.readFileSync(file,'utf8'),dom=parseDocument(html);
  assert.ok(html.includes('/css/character-profile.css'),file+' missing shared card styles');
  const main=DomUtils.findOne(n=>classes(n,'catalog-directory'),dom.children,true);assert.ok(main,file);
  const results=DomUtils.findOne(n=>n.attribs?.['data-catalog-results']!==undefined,main.children,true);
  const entries=DomUtils.findAll(n=>n.name==='a',results.children);assert.equal(entries.length,view.count,file+' must show all entries without pagination');
  const targets=new Set();for(const a of entries){const href=a.attribs.href,u=new URL(href,'https://wiki.invalid/lotm-wiki.github.io/'+route);assert.ok(u.pathname.startsWith('/lotm-wiki.github.io/'),file);const target=decodeURIComponent(u.pathname.slice('/lotm-wiki.github.io/'.length));assert.ok(!targets.has(target),file+' duplicate entry');targets.add(target);assert.ok(fs.existsSync(path.join('public',target,u.pathname.endsWith('/')?'index.html':'')),file+' invalid '+href);assert.ok(u.searchParams.has('from'),file+' missing return context');links++;}
  const expectedRows = catalogResults(data, view.branch, {group: view.group}).groups;
  const rows = DomUtils.findAll(node => classes(node, 'catalog-result-group'), results.children);
  const actualGroups = rows.map(row => {
    const heading = DomUtils.findOne(node => node.name === 'h2', row.children);
    const urls = DomUtils.findAll(node => node.name === 'a', row.children).map(link => {
      const pathname = new URL(link.attribs.href, 'https://wiki.invalid/').pathname;
      return decodeURIComponent(pathname.slice('/lotm-wiki.github.io/'.length)).replace(/index\.html$/, '');
    });
    return {heading: heading ? DomUtils.textContent(heading) : '', urls};
  });
  assert.deepEqual(actualGroups, expectedRows.map(({definition, entries}) => ({
    heading: definition?.title || '', urls: entries.map(entry => entry.url.replace(/index\.html$/, ''))
  })), file + ' initial groups and entry order differ from the interactive directory');
  const nav=DomUtils.findOne(n=>n.attribs?.['data-catalog-navigation']!==undefined,dom.children,true);assert.ok(nav,file);const active=DomUtils.findAll(n=>n.name==='a'&&n.attribs?.['aria-current']==='page',nav.children);assert.equal(active.length,owner==='characters'?0:1,file+' active tab');if(owner==='characters'){assert.ok(Object.hasOwn(nav.attribs,'hidden'),file+' duplicate character navigation');const heading=DomUtils.findOne(n=>n.name==='h1',main.children,true);assert.equal(DomUtils.textContent(heading),data.title,file+' shared character heading');assert.equal(DomUtils.findAll(n=>n.attribs?.['data-catalog-work-filter']!==undefined,main.children).length,3,file+' shared work filters');assert.equal(DomUtils.findAll(n=>n.name==='button'&&(n.attribs?.['data-catalog-sort']!==undefined||n.attribs?.['data-catalog-view']!==undefined),main.children).length,4,file+' original character button group');}
  assert.ok(!html.includes('data-catalog-pagination'),file+' pagination was removed');pages++;
 }
}
console.log(`目录生成校验通过：${pages} 个目录页、${links} 个正式词条链接，当前分类全部列出、无分页、无重复词条，返回上下文及子路径有效。`);

const zh = JSON.parse(fs.readFileSync('public/catalog-data/characters.json','utf8'));
const en = JSON.parse(fs.readFileSync('public/catalog-data/en-characters.json','utf8'));
const chineseEntries = new Map(zh.entries.map(entry => [entry.id, entry]));
const root = '/lotm-wiki.github.io/';
const klein = en.entries.find(entry => entry.id === 'klein');
assert.deepEqual(new Set(en.entries.map(entry => entry.id)), new Set(chineseEntries.keys()));
assert.equal(en.entries.length, zh.entries.length);
for (const entry of en.entries) {
 const source = chineseEntries.get(entry.id);
 assert.deepEqual(entry.works, source.works);
 assert.equal(entry.mentions, source.mentions);
 assert.equal(entry.order, source.order);
 assert.deepEqual(entry.memberships.map(group => [group.branch, group.group]), source.memberships.map(group => [group.branch, group.group]));
 if (entry.id !== klein.id) {
  assert.equal(entry.url, source.url);
  assert.equal(entry.language, 'zh-CN');
 }
}
for (const query of ['Klein Moretti', '克莱恩·莫雷蒂', '周明瑞', 'Sherlock Moriarty']) {
 for (const data of [zh, en]) {
  const view = catalogResults(data, data.branches.find(branch => branch.id === 'all'), {q:query});
  assert.equal(view.groups.flatMap(group => group.entries).filter(entry => entry.id === klein.id).length, 1, query);
 }
}

const canonicalKlein = chineseEntries.get(klein.id);
function parseRoute(route) {
 return parseDocument(fs.readFileSync(path.join('public', route, route.endsWith('/') ? 'index.html' : ''), 'utf8'));
}
function find(dom, predicate) { return DomUtils.findOne(predicate, dom.children); }
function decodedHref(href) { return decodeURIComponent(href).replace(/index\.html$/, ''); }
const chineseDoc = parseRoute(canonicalKlein.url);
const englishDoc = parseRoute(klein.url);
const allIds = dom => new Set(DomUtils.findAll(node => node.attribs?.id, dom.children).map(node => node.attribs.id));
const sourceKlein = loadModel().profiles.find(person => person.entry_id === klein.id);
const sourcePage = require('hexo-front-matter').parse(fs.readFileSync(path.join('source', sourceKlein.source), 'utf8'));
const chineseIds = allIds(chineseDoc);
const englishIds = allIds(englishDoc);
for (const [dom, language] of [[englishDoc, 'en'], [chineseDoc, 'zh-CN']]) {
 assert.equal(find(dom, node => node.name === 'html').attribs.lang, language);
 const alt = DomUtils.findAll(node => node.name === 'link' && node.attribs.rel === 'alternate', dom.children);
 assert.deepEqual(alt.map(node => [node.attribs.hreflang, decodedHref(node.attribs.href)]),
  [['zh-CN', root + decodedHref(canonicalKlein.url)], ['en', root + klein.url]]);
 const toggle = find(dom, node => Object.hasOwn(node.attribs || {}, 'data-language-switch'));
 const counterpart = language === 'en' ? canonicalKlein : klein;
 assert.equal(decodedHref(toggle.attribs.href), root + decodedHref(counterpart.url));
 for (const [key, value] of Object.entries(JSON.parse(toggle.attribs['data-sections']))) {
  assert.ok((language === 'en' ? englishIds : chineseIds).has(key), key);
  assert.ok((language === 'en' ? chineseIds : englishIds).has(value), value);
 }
 const rows = id => DomUtils.findAll(node => node.name === 'td' && node.parent.children.filter(child => child.name === 'td')[0] === node,
  find(dom, node => node.attribs?.id === id).children);
 assert.equal(rows('progression').length, sourcePage.graph_profile.progression.filter(stage => !stage.relation || stage.relation === 'member').length);
 assert.equal(rows('relationships').length, sourcePage.profile_featured_relations.length);
 assert.ok(find(dom, node => node.attribs?.id === 'character-sources'));
}
const paths = new Map();
for (const link of DomUtils.findAll(node => node.name === 'a', find(englishDoc, node => classes(node,'character-profile')).children)) {
 const href = link.attribs.href;
 if (!href) continue;
 const url = new URL(href, 'https://wiki.invalid' + root + klein.url);
 if (url.origin !== 'https://wiki.invalid' || !url.pathname.startsWith(root)) continue;
 const route = decodeURIComponent(url.pathname.slice(root.length));
 if (!paths.has(route)) paths.set(route, allIds(parseRoute(route)));
 if (url.hash) assert.ok(paths.get(route).has(decodeURIComponent(url.hash.slice(1))), href);
 if (route !== klein.url && !route.startsWith('en/')) assert.equal(link.attribs.hreflang, 'zh-CN', href);
}
console.log('双语角色校验通过：目录计数、跨语检索、正式地址、切换锚点、晋升表、主要关系及来源。');
