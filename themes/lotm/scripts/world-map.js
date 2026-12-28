const {applyAtlas}=require('../lib/map-atlas');
const {encode,splitArchive}=require('../../../source/js/map-data');
const atlas=require('../../../source/_data/world_map_atlas.json');
const {createHash}=require('node:crypto');
const {mapEntryPreview}=require('../lib/map-entry-preview');
hexo.extend.helper.register('world_map_data', function () {
  const model=this.wiki_model();
  const countryPages=new Map(this.site.pages.toArray().map(p=>[p.source,p]));
  const previewCache=new Map();
  const excerpt=(page,cityName,anchor)=>{
    const key=[page.source,cityName,anchor].join('\0');
    if(!previewCache.has(key))previewCache.set(key,mapEntryPreview(page,cityName,anchor));
    return previewCache.get(key);
  };
  const pages=new Map(this.site.pages.toArray().map(p=>[p.entry_id,p]));
  const project=(item,isCity=false)=>{
    const page=countryPages.get(item.sourcePath);
    if(!page)throw Error('地图缺少正式页面：'+item.sourcePath);
    const url=this.url_for('/'+page.path);
    if(isCity){
      const detail=excerpt(page,item.name,item.anchor);
      return {...item,...detail,url:url+'#'+encodeURIComponent(detail.anchor||item.anchor||'城市与地区')};
    }
    return {...item,...excerpt(page),url};
  };
  const projection={...model.worldMap,checkpoints:model.worldMap.checkpoints.map(c=>({
    ...c,
    label:c.labelKey?this.__(c.labelKey):c.label,
    title:c.titleKey?this.__(c.titleKey):c.title,
    url:c.basemap?null:this.wiki_event_url(pages.get(c.id)),
    barriers:(c.barriers||[]).map(b=>project(b)),
    annotations:c.annotations.map(a=>project(a)),
    cities:c.cities.map(city=>project(city,true)),
    regions:c.regions.map(r=>({...project(r),path:countryPages.get(r.sourcePath).path}))
  }))};
  return applyAtlas(projection,countryPages,excerpt,path=>this.url_for(path),id=>{
    if(!id)return null;
    const page=pages.get(id);
    if(!page?.timeline_event)throw Error('地图分期缺少对应事件 '+id);
    return {id,title:page.title,url:this.wiki_event_url(page)};
  });
});

function archiveFiles(archive){
  return Object.entries(archive).map(([era,geometry])=>{
    const data=JSON.stringify(geometry);
    const version=createHash('sha256').update(data).digest('hex').slice(0,12);
    return {era,path:'images/maps/'+era+'-'+version+'.json',data};
  });
}
hexo.extend.generator.register('world-map-archive',function(){
  const model=hexo.extend.helper.get('wiki_model')().worldMap;
  const {archive}=splitArchive(encode({...model,atlas,checkpoints:[]}));
  return archiveFiles(archive).map(({path,data})=>({path,data}));
});
hexo.extend.helper.register('world_map_payload',function(data){
  const {initial,archive}=splitArchive(encode(data));
  const urls=Object.fromEntries(archiveFiles(archive).map(({era,path})=>[era,this.url_for('/'+path)]));
  return {...initial,archive:urls};
});
hexo.extend.helper.register('world_map_overview',()=>'/'+atlas.editions[5].surface);
