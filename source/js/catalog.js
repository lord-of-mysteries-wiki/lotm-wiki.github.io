'use strict';
(async () => {
 function defaultCatalogSort(owner, branchId) {
   if (owner === 'characters' && branchId === 'all') return 'mentions';
   if (owner === 'artifacts' && (!branchId || branchId === 'overview' || branchId === 'sealed')) return 'number';
   return 'name';
 }

 function selectEntries(section, branchId = 'all', group = '') {
   return section.entries.filter(entry =>
     (branchId === 'all' && !group) ||
     entry.memberships.some(membership => membership.branch === branchId && (!group || membership.group === group))
   );
 }

 function catalogResults(section, branch, {group = '', work = '', q = '', sort = defaultCatalogSort(section.id, branch?.id)} = {}) {
   let items = selectEntries(section, branch?.id || 'all', group);
   if (work) items = items.filter(entry => entry.works.includes(work));
   if (q) {
     const query = q.trim().toLocaleLowerCase();
     items = items.filter(entry => {
       const groups = entry.memberships.map(membership => {
         const owner = section.branches.find(candidate => candidate.id === membership.branch);
         const groupTitle = membership.label || owner?.groups.find(candidate => candidate.id === membership.group)?.title || '';
         return (owner?.title || '') + ' ' + groupTitle;
       });
       return [entry.title, entry.aliases, ...entry.works, ...(entry.searchTerms || []), ...groups].join(' ').toLocaleLowerCase().includes(query);
     });
   }

   // The build emits name order (or story order for worldview). Stable sorting keeps that order for ties.
   if (section.id !== 'worldview') {
     const ranks = {
       number: entry => entry.numberOrder ?? Infinity,
       chapters: entry => entry.referenceOrder ?? Infinity,
       mentions: entry => -entry.mentions,
       order: entry => work && work !== entry.orderWork ? Infinity : (entry.order ?? Infinity)
     };
     if (Object.hasOwn(ranks, sort)) {
       const rank = ranks[sort];
       items.sort((a, b) => rank(a) - rank(b));
     }
   }

   const grouped = !group && !q && section.id !== 'characters' && (sort === 'name' || sort === 'number');
   if (!grouped) return {count: items.length, groups: items.length ? [{entries: items}] : []};

   const definitions = branch?.groups || section.overviewGroups || section.branches;
   const buckets = new Map();
   for (const entry of items) {
     const membership = entry.memberships.find(candidate => !branch || candidate.branch === branch.id);
     const id = branch ? membership.group : (entry.overviewGroup || membership.branch);
     if (!buckets.has(id)) buckets.set(id, []);
     buckets.get(id).push(entry);
   }
   const groups = definitions.filter(definition => buckets.has(definition.id))
     .map(definition => ({definition, entries: buckets.get(definition.id)}));
   return {count: items.length, groups};
 }

 function renderCatalogResults(view, {label, href, openLabel, emptyLabel, fallbackLabel}) {
   const replacements = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
   const escape = value => String(value).replace(/[&<>"']/g, ch => replacements[ch]);
   function card(entry) {
     const title = escape(entry.historyHint || openLabel + entry.title);
     const name = entry.displayName ? '<span class="artifact-name">' + escape(entry.displayName) + '</span>' : '';
     const content = entry.displayNumber
       ? '<span class="artifact-number">' + escape(entry.displayNumber) + '</span>' + name
       : '<span>' + escape(entry.title) + '</span>';
     const fallback = entry.language ? ' hreflang="' + escape(entry.language) + '" data-language-fallback="' + escape(fallbackLabel) + '"' : '';
     return '<a href="' + escape(href(entry)) + '" title="' + title + '"' + fallback + '>' + content + '</a>';
   }
   if (!view.count) return '<p>' + escape(emptyLabel) + '</p>';
   return view.groups.map(({definition, entries}) => {
     const heading = definition ? '<h2>' + escape(label(definition)) + '</h2>' : '';
     return '<section class="catalog-result-group">' + heading + '<div class="directory-list catalog-results">' +
       entries.map(card).join('') + '</div></section>';
   }).join('');
 }

 function catalogBreadcrumbs(section, branchId, groupId) {
   const branch = section.branches.find(item => item.id === branchId);
   const group = branch?.groups.find(item => item.id === groupId);
   return [section, ...(branch && branch.path !== section.path ? [branch] : []), ...(group ? [group] : [])];
 }

 if (typeof module !== 'undefined' && module.exports) {
   module.exports = {defaultCatalogSort, selectEntries, catalogResults, catalogBreadcrumbs, renderCatalogResults};
   return;
 }
 const nav=document.querySelector('[data-catalog-navigation]'),directory=document.querySelector('[data-catalog-directory]');
 if(!nav)return;
 try {
  const response=await fetch(nav.dataset.source);if(!response.ok)throw Error(response.status);
  const data=await response.json(),t=key=>data.text[key]||key,root=new URL('../',new URL(nav.dataset.source,location.href));
  const url=path=>new URL(path.replace(/^\//,''),root);
  const path=value=>decodeURIComponent(new URL(value,location.href).pathname).replace(/index\.html$/,'');
  const node=(tag,text)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;return element;};
  const branchById=id=>data.branches.find(branch=>branch.id===id);
  function route(locationURL){
   let match={branch:'overview',group:''};
   for(const branch of data.branches)for(const item of [branch,...branch.groups])if(path(locationURL)===path(url(item.path)))match={branch:branch.id,group:item===branch?'':item.id};
   return match;
  }
  function updateBreadcrumbs(context) {
    const trail = document.querySelector('.breadcrumbs');
    const separator = trail.querySelector('[aria-hidden="true"]');
    const current = trail.querySelector('[aria-current="page"]');
    const links = document.createDocumentFragment();
    for (const item of catalogBreadcrumbs(data, context.branch, context.group)) {
      const link = node('a', item.title);
      link.href = url(item.path);
      links.append(link, separator.cloneNode(true));
    }
    trail.replaceChildren(links, current);
  }
  if (!directory) {
    const from = new URL(location.href).searchParams.get('from');
    let context = {branch: nav.dataset.branch || 'all', group: nav.dataset.group || ''};
    if (from) {
      const target = new URL(from, location.href);
      const currentRoot = url(data.path);
      const alternateRoot = nav.dataset.alternateDirectory;
      const parsedTarget = alternateRoot && target.pathname.startsWith(alternateRoot)
        ? new URL(target.pathname.slice(alternateRoot.length), currentRoot) : target;
      const parsed = route(parsedTarget);
      if (target.origin === location.origin && (path(parsedTarget) === path(currentRoot) || parsed.branch !== 'overview')) {
        if (parsed.branch !== context.branch || parsed.group !== context.group) updateBreadcrumbs(parsed);
        context = parsed;
        const back = nav.querySelector('[data-catalog-back]');
        back.href = target.pathname + target.search;
        back.title = back.getAttribute('aria-label') || t('catalog_back');
      }
    }
    const activePath = url(branchById(context.branch)?.path || data.path);
    for (const link of nav.querySelectorAll('nav a')) {
      if (path(link.href) === path(activePath)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    return;
  }
  const branch=branchById(directory.dataset.branch),search=directory.querySelector('[data-catalog-search]'),groupSelect=directory.querySelector('[data-catalog-group]');
  const results=directory.querySelector('[data-catalog-results]'),count=directory.querySelector('[data-catalog-count]');
  const defaultSort = defaultCatalogSort(data.id, branch?.id);
  function state(){const current=new URL(location.href),base=route(current);return {group:base.group,q:current.searchParams.get('q')||'',work:current.searchParams.get('work')||'',sort:current.searchParams.get('sort')||defaultSort};}
  let current=state();
  let rendered = {group: nav.dataset.group || '', q: '', work: '', sort: defaultSort, search: ''};
  function navigate(next,replace=false){current={...current,...next};const group=branch?.groups.find(g=>g.id===current.group),target=url(group?.path||branch?.path||data.path);for(const key of ['q','work','sort'])if(current[key]&&!(key==='sort'&&current[key]===defaultSort))target.searchParams.set(key,current[key]);history[replace?'replaceState':'pushState']({},'',target.pathname+target.search);render();document.dispatchEvent(new Event('wiki-catalog-state-changed'));}
  function render(){
   const selected=branch?.groups.find(g=>g.id===current.group);if(!selected)current.group='';
   for(const link of directory.querySelectorAll('[data-catalog-side-group]')){if(link.dataset.catalogSideGroup===current.group)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
   const heading=data.id==='characters'?data.title:selected?.title||(!current.group&&branch?.path===data.path?data.title:branch?.title)||data.title;
   directory.querySelector('h1').textContent=heading;
   const viewTitle=directory.querySelector('[data-catalog-view-title]');if(viewTitle)viewTitle.textContent=selected?.title||branch.title;for(const link of directory.querySelectorAll('[data-catalog-work-filter]')){const active=current.work||(branch?.id==='all'?current.group:'');if(link.dataset.catalogWorkFilter===active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
   search.value=current.q;if(groupSelect){groupSelect.disabled=false;groupSelect.value=current.group;}for(const button of directory.querySelectorAll('[data-catalog-sort],[data-catalog-view]')){const mode=branch?.id==='organizations'||branch?.id==='pathways'?branch.id:current.sort;button.setAttribute('aria-pressed',String((button.dataset.catalogSort||button.dataset.catalogView)===mode));}
   if (rendered.group === current.group && rendered.q === current.q && rendered.work === current.work &&
       rendered.sort === current.sort && rendered.search === location.search) return;
   const view = catalogResults(data, branch, current);
   rendered = {...current, search: location.search};
   results.innerHTML = renderCatalogResults(view, {
     label: definition => definition.title, openLabel: t('catalog_open'), emptyLabel: t('catalog_empty'), fallbackLabel: t('language_chinese_short'),
     href(entry) {
       const target = url(entry.url);
       target.searchParams.set('from', location.pathname + location.search);
       return target.href;
     }
   });
   count.textContent = view.count + ' ' + t('catalog_entries');
  }
  directory.querySelector('form').onsubmit=event=>{event.preventDefault();navigate({q:search.value});};search.oninput=()=>navigate({q:search.value},true);
  if(groupSelect)groupSelect.onchange=()=>navigate({group:groupSelect.value});for(const button of directory.querySelectorAll('[data-catalog-sort]'))button.onclick=()=>{if(data.id==='characters'&&branch?.id!=='all'){const target=url(data.path);target.searchParams.set('sort',button.dataset.catalogSort);if(current.q)target.searchParams.set('q',current.q);if(current.work)target.searchParams.set('work',current.work);location.assign(target);}else navigate({sort:button.dataset.catalogSort});};
  for(const button of directory.querySelectorAll('[data-catalog-view]'))button.onclick=()=>{const target=url(branchById(button.dataset.catalogView).path);if(current.q)target.searchParams.set('q',current.q);const work=current.work||(branch?.id==='all'?current.group:'');if(work)target.searchParams.set('work',work);location.assign(target);};
  for(const link of directory.querySelectorAll('[data-catalog-work-filter]'))link.onclick=event=>{if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();navigate({work:link.dataset.catalogWorkFilter,...(branch?.id==='all'?{group:''}:{})});};
  for(const link of directory.querySelectorAll('[data-catalog-side-group]'))link.onclick=event=>{if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();navigate({group:link.dataset.catalogSideGroup});};
  const groupSearch=directory.querySelector('[data-catalog-group-search]');if(groupSearch)groupSearch.oninput=event=>{const q=event.target.value.trim().toLocaleLowerCase();for(const link of directory.querySelectorAll('[data-catalog-side-group]'))link.hidden=!link.textContent.toLocaleLowerCase().includes(q);};
  addEventListener('popstate',()=>{current=state();render();});render();
 } catch(error){console.warn('目录索引加载失败，保留基础分类目录。',error);}
})();
