'use strict';
const fs=require('node:fs'),path=require('node:path'),yaml=require('js-yaml');
const {buildCatalog,contextFor}=require('../../../tools/lib/catalog');
const {defaultCatalogSort,catalogResults,catalogBreadcrumbs,renderCatalogResults}=require('../../../source/js/catalog');
const {loadModel}=require('../../../tools/lib/content-model');

let catalog,labels,characterCatalogs;
function get(){
 if(!catalog){
  const language=String(hexo.config.language).startsWith('en')?'en':'zh-CN';
  labels=yaml.load(fs.readFileSync(path.join(hexo.theme_dir,'languages',language+'.yml'),'utf8'));
  catalog=buildCatalog(hexo.locals.get('pages').toArray(),loadModel().directory);
  for(const entry of catalog.worldview.entries){
   const history=entry.history;
   if(!history?.kind)continue;
   const era=labels.catalog_history_era.replace('{era}',history.era);
   const basis=[era,history.date?.replace(/^0+(?=\d)/,''),history.eventTitle].filter(Boolean).join(' · ');
   entry.historyHint=labels['catalog_history_'+history.kind]+basis;
  }
 }
 return catalog;
}
function sectionFor(owner, language) {
 const section = get()[owner];
 if (owner !== 'characters') return section;
 characterCatalogs ||= new Map();
 if (!characterCatalogs.has(language)) characterCatalogs.set(language, hexo.extend.helper.get('localized_character_catalog')(section, language));
 return characterCatalogs.get(language);
}
function label(item, language=hexo.config.language){
 return item.label || (item.key && hexo.theme.i18n.__([language,hexo.config.language])(item.key)) || item.id || '';
}
function selection(view) {
 const section = sectionFor(view.owner, view.language);
 const branch = section.branches.find(branch => branch.id === view.branch);
 const group = branch?.groups.find(group => group.id === view.group);
 const sort = defaultCatalogSort(section.id, branch?.id);
 const results = catalogResults(section, branch, {group: view.group, sort});
 return {...results, section, branch, group, sort, overview: !branch, base: group?.path || branch?.path || section.path};
}
hexo.extend.filter.register('before_generate',()=>{catalog=labels=characterCatalogs=undefined;});
hexo.extend.helper.register('catalog_context',page=>{
 const view=contextFor(page,get());
 return view && {...view, language: page.lang || hexo.config.language};
});
hexo.extend.helper.register('catalog_section',sectionFor);
hexo.extend.helper.register('catalog_breadcrumbs',context=>catalogBreadcrumbs(sectionFor(context.owner,context.language),context.branch,context.group));
hexo.extend.helper.register('catalog_label',label);
hexo.extend.helper.register('render_catalog_results',renderCatalogResults);
hexo.extend.helper.register('catalog_selection',selection);
hexo.extend.generator.register('catalog-directories',function(){
 const data=get(),routes=[],existing=new Set(this.locals.get('pages').toArray().map(page=>page.path.replace(/index\.html$/,'')));
 function add(base,view,title,lang){
  if(existing.has(base))return;
  routes.push({path:base+'index.html',layout:['index'],data:{title,path:base,lang,catalog_view:{...view,directory:true},content:''}});
  existing.add(base);
 }
 const localized = [
  ...Object.keys(data).map(owner => [sectionFor(owner, hexo.config.language), hexo.config.language]),
  [sectionFor('characters', 'en'), 'en']
 ];
 for(const [section, lang] of localized){
  const localizedLabel = item => label(item, lang);
  const text = Object.fromEntries(Object.entries(hexo.theme.i18n.get([lang,hexo.config.language])).filter(([key])=>key.startsWith('catalog_')||key.startsWith('language_')));
  const payload={...section,title:localizedLabel(section),branches:section.branches.map(branch=>({...branch,title:localizedLabel(branch),groups:branch.groups.map(group=>({...group,title:localizedLabel(group)}))})),text};
  if(section.overviewGroups)payload.overviewGroups=section.overviewGroups.map(group=>({...group,title:localizedLabel(group)}));
  routes.push({path:'catalog-data/'+(lang==='en'?'en-':'')+section.id+'.json',data:JSON.stringify(payload)});
  for(const branch of section.branches){
   const title = branch.path === section.path ? localizedLabel(section) : localizedLabel(branch);
   add(branch.path,{owner:section.id,branch:branch.id},title,lang);
   for(const group of branch.groups)add(group.path,{owner:section.id,branch:branch.id,group:group.id},localizedLabel(group),lang);
  }
 }
 return routes;
});
