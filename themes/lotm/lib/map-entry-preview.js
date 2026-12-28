'use strict';
const {stripHTML,unescapeHTML}=require('hexo-util');
const {createEntryDetail,entrySections}=require('./entry-detail');
const plain=html=>unescapeHTML(stripHTML(html)).replace(/\s+/g,' ').trim();
// Derived at build time from the same body and citation collector as entries.
// A preview carries only the sources attached to its selected content block.
function mapEntryPreview(page,cityName,anchor){
  const view=createEntryDetail(page,'country');
  const items=view.body.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi)||[];
  const paragraphs=view.body.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi)||[];
  let block=cityName&&cityName!==page.title
    ?items.find(item=>plain(item).startsWith(cityName+'：')||plain(item).startsWith(cityName+':'))
    :paragraphs.find(item=>plain(item)&&!plain(item).startsWith('返回'));
  if(!block&&anchor){
    const section=entrySections(view.body).find(s=>s.title===anchor);
    const subsection=view.body.split(/(?=<h[23]\b)/i).find(s=>plain(s.match(/^<h3\b[^>]*>[\s\S]*?<\/h3>/i)?.[0]||'')===anchor);
    const text=section?.body||subsection||'';
    const paragraphs=text.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi)||[];
    block=paragraphs.find(p=>cityName&&plain(p).split('。').some(s=>s.trim().startsWith(cityName)));
    if(!block&&anchor!=='城市与地区')block=paragraphs.find(p=>cityName&&plain(p).includes(cityName))||paragraphs[0];
  }
  if(!block)return {excerpt:'',excerptSources:[]};
  const ids=new Set([...block.matchAll(/data-source-target="character-source-(\d+)"/g)].map(m=>Number(m[1])-1));
  const target=block.match(/^<li id="(地点-[^"]+)"/)?.[1];
  return {...(target?{anchor:target}:{}),excerpt:plain(block),excerptSources:view.references.refs.filter((ref,i)=>ids.has(i)).map(ref=>ref.source)};
}
module.exports={mapEntryPreview};
