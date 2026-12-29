'use strict';
const assert = require('node:assert/strict');
const atlas = require('../../../source/_data/world_map_atlas.json');
const atlasMesh = require('../../../tools/lib/atlas-mesh');
const {stripHTML,unescapeHTML} = require('hexo-util');
const {entrySections,placeName} = require('./entry-detail');

const aliases = new Map([
  ['白银之城','白银城'],['康斯顿城','康斯顿'],['康纳特市','康纳特'],
  ['库克瓦城','库克瓦'],['古拉因城','古拉因'],['凡尔特克城','凡尔特克'],
  ['巨人王庭废墟','巨人王庭'],['诺斯城','诺斯遗迹'],['罗思德群岛与拜亚姆','拜亚姆']
]);
const shortName = name => aliases.get(name) || name;
const isPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

// These labels describe reconstructed sites. A river or a later settlement
// supplies context, not evidence for the existence or age of a village.
const relatedSites=new Map([
  ['间海南岸聚落','间海'],['间海北岸聚落','间海'],['两河汇口','霍伊河'],
  ['塔索克河下游','塔索克河'],['塞伦佐河畔','塞伦佐河'],['迪西海湾聚落','迪西海湾的精灵'],
  ['精灵聚落','苏尼亚岛的精灵'],['精灵遗址','苏尼亚岛的精灵'],['梅迪奇聚落','梅迪奇家族'],
  ['远古森林聚落','远古森林'],['丰收平原村落','丰收平原'],['高地湖村','达尔什湖'],
  ['河谷村落','帕斯河谷'],['帕斯河畔','帕斯河谷'],['哈加提牧地','哈加提草原'],
  ['河谷聚落','隐秘河流'],['河谷聚落旧址','隐秘河流']
]);

// Use only named list entries or geography sentences about the feature itself.
// A passing mention elsewhere in an article is not enough to make a label a link.
function placeIndex(pages) {
  const cities=new Map(),topics=new Map();
  const names=new Set(atlas.labels.filter(l=>l.layer!=='cities').map(l=>l.name));
  function addTopic(name,record){
    if(!names.has(name))return;
    if(!topics.has(name))topics.set(name,[]);
    topics.get(name).push(record);
  }
  for(const page of pages.values()){
    if(!page.source.startsWith('worldview/countries/entries/'))continue;
    if(page.catalog_groups?.includes('worldview/countries/regions')){
      addTopic(page.title,{page,name:page.title,scope:/(大陆|海)$/.test(page.title)?'geography':'region'});
    }
    const sections=entrySections(page.content);
    const geography=sections.find(s=>s.title==='地理与疆域');
    if(geography){
      // Named list items are indexed below. Only prose can introduce a
      // second topic through the opening words of a sentence.
      const paragraphs=geography.body.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi)||[];
      const sentences=unescapeHTML(stripHTML(paragraphs.join('\n'))).split(/[。\n]/).map(s=>s.trim());
      for(const name of names){
        if(/(海|海湾|山脉|河|湖|高原)$/.test(name)&&sentences.some(s=>s.startsWith(name))){
          addTopic(name,{page,name,anchor:geography.title,scope:'geography'});
        }
      }
    }
    for(const section of sections.filter(s=>['城市与地区','地理与疆域'].includes(s.title))){
      for(const [item] of section.body.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/gi)){
        const name=placeName(item);
        if(!name)continue;
        const record={page,name,anchor:section.title};
        if(section.title==='城市与地区'){
          const key=shortName(name);
          cities.set(key,cities.has(key)?null:record);
        }
        for(const part of name.split('与')){
          const geographic=section===geography||/(草原|山脉|河|湖|高原|平原|森林|河流|河床|沟壑|沼泽)$/.test(part);
          addTopic(part,{...record,scope:geographic?'geography':'region'});
        }
      }
    }
  }
  // Pasu's sanctuary is documented by the church. Its earlier name and the
  // cathedral have different paragraphs under the same history heading.
  const church=pages.get('worldview/organizations/风暴教会/index.md');
  for(const [label,name] of [['风暴圣坛','圣坛'],['风暴之渊教堂','风暴之渊教堂']]){
    assert(church&&!cities.has(label),'帕苏岛地标缺少唯一来源 '+label);
    cities.set(label,{page:church,name,anchor:'圣坛迁移与第四纪遗存'});
  }
  cities.set('梅迪奇家族',{page:pages.get('worldview/organizations/梅迪奇家族/index.md'),name:'班西港',anchor:'班西与北大陆后裔'});
  const storm={page:church,name:'帕苏岛的“风暴之渊”',anchor:'圣坛迁移与第四纪遗存',scope:'region'};
  addTopic('帕苏岛',storm);
  addTopic('帕苏岛·风暴之渊',storm);
  // Secondary subjects must be named in the same cited paragraph.
  for(const [subject,part] of [['明尔明斯克山脉','塔索克河'],['约克山','霍伊河'],['深黯天国','安曼达山脉']]){
    const candidates=topics.get(part);
    if(candidates?.length===1)addTopic(subject,candidates[0]);
  }
  addTopic('蓝山岛',{...cities.get('拜亚姆'),scope:'region'});
  addTopic('精灵聚居地',{...cities.get('苏尼亚岛的精灵'),scope:'region'});
  return {cities,topics};
}

// Match the two relocated cities to their own settlement paragraphs. The old
// sites keep the original entries and coordinates on the eastern continent.
const historicNames=new Map([
  ['白银城旧址','白银城'],['月城旧址','月城'],['夜之国旧址','夜之国遗址'],
  ['宾西镇','班西港'],['班西废港','班西港'],['所罗门帝都','第一帝国旧都'],
  ['米洛村一带','米洛村'],['晨曦镇旧址','晨曦镇']
]);
const settlements=new Map([
  ['新白银城',['白银城','经济与物产']],
  ['新月城',['月城','在罗思德群岛定居']]
]);

// The offline drawings fit text separately. For a shared site use the
// opening map's layout, then the most common layout in the other scenes.
// Keep the historical role, owner, and physical point on the original row.
function sharedLayouts(openingScene){
  const groups=new Map();
  // The entrance on the island and the opening left after its submergence
  // use different terrain anchors. Keep both as drawn in the atlas.
  const key=l=>[l.layer,l.name,l.point,l.name==='深渊入口'?l.at:null].join('|');
  const siteKey=l=>'site|'+l.point;
  function vote(id,layout,opening){
    if(!groups.has(id))groups.set(id,new Map());
    const choices=groups.get(id);
    const k=[layout.at,layout.size,!!layout.detail].join('|');
    if(!choices.has(k))choices.set(k,{layout,count:0});
    const choice=choices.get(k);
    choice.count++;
    if(opening)choice.opening=true;
  }
  for(const [sceneId,scene] of atlas.scenes.entries()){
    for(const index of scene.labels){
      const row=atlas.labels[index],id=key(row);
      vote(id,row,sceneId===openingScene);
      if(row.point)vote(siteKey(row),row,sceneId===openingScene);
      if(row.political?.at)vote(id+'|political',row.political,sceneId===openingScene);
    }
  }
  function preferred(id){
    const choices=groups.get(id);
    if(!choices||choices.size===1)return;
    return [...choices.values()].sort((a,b)=>
      Number(!!b.opening)-Number(!!a.opening)||b.count-a.count)[0].layout;
  }
  return atlas.labels.map(row=>{
    const id=key(row),base=preferred(id);
    const political=row.political?.at&&preferred(id+'|political');
    const site=row.point&&preferred(siteKey(row));
    if(!base&&!political&&!site)return row;
    const result={...row};
    if(base){
      // Keep real movement of political centres, not small typesetting shifts.
      if(row.layer!=='countries'||Math.hypot(row.at[0]-base.at[0],row.at[1]-base.at[1])<=10)result.at=base.at;
      result.size=base.size;
      result.detail=base.detail;
    }
    // A settlement can become a capital or a ruin at the same location.
    // Share the text anchor only, preserving its own name, rank and link.
    if(site)result.at=site.at;
    if(political)result.political={...row.political,at:political.at,size:political.size};
    return result;
  });
}

function attachPlaces(pages,existing,excerpt,urlFor,openingScene){
  const {cities:index,topics}=placeIndex(pages);
  const cities=new Map();
  const layouts=sharedLayouts(openingScene);
  const labels=layouts.map((label,i)=>{
    const {name,layer,point,...layout}=label;
    assert(isPoint(label.at)&&label.size>0&&['regions','terrain','countries','cities'].includes(layer),'无效地图标注 '+name);
    if(layer!=='cities')return label;
    assert(isPoint(point),'缺少城址 '+name);
    const related=relatedSites.get(name);
    const key=related||historicNames.get(name)||shortName(name);
    const old=!related&&existing.get(key);
    const match=index.get(key)||(related&&topics.get(key)?.length===1&&topics.get(key)[0]);
    let city;
    if(settlements.has(name)){
      const [origin,anchor]=settlements.get(name);
      const page=pages.get(existing.get(origin).sourcePath);
      const detail=excerpt(page,name,anchor);
      assert(detail.excerpt.includes(name),'新城缺少对应的迁居段落 '+name);
      city={id:'place-'+name,name,anchor,at:point,sourcePath:page.source,certainty:'inferred',
        url:urlFor('/'+page.path)+'#'+encodeURIComponent(detail.anchor||anchor),...detail};
    }else if(old){
      city={...old,name:historicNames.has(name)?name:old.name,at:point};
    }else if(match){
      const {page,name:full,anchor}=match;
      const detail=excerpt(page,full,anchor);
      assert(detail.excerpt.includes(full)&&detail.excerptSources.length,'缺少地标原段或出处 '+name);
      city={
        id:'place-'+(related?name:key),name,at:point,anchor,sourcePath:page.source,certainty:'inferred',
        ...(related?{related}:{}),
        url:urlFor('/'+page.path)+'#'+encodeURIComponent(detail.anchor||anchor),...detail
      };
    }
    if(!city)return label;
    cities.set(atlas.labels[i],city);
    return {name,layer,...layout,city:city.id};
  });
  function topicsForScene(scene,regions,barriers){
    const result=[];
    const entries=scene.labels.map(i=>labels[i]);
    for(const {name,layer} of entries){
      if(layer==='cities')continue;
      if(regions.some(r=>r.title===name))continue;
      if(name==='灰雾屏障'){
        const seal=barriers.find(b=>b.geometry==='western-seal');
        if(seal){
          const {sourcePath,url,excerpt,excerptSources}=seal;
          result.push({name,scope:'geography',sourcePath,url,excerpt,excerptSources});
        }
        continue;
      }
      const candidates=topics.get(name);
      if(!candidates)continue;
      // For a shared island, use the owner displayed in this edition.
      let matches=candidates.length===1?candidates:candidates.filter(({page})=>
        entries.some(l=>l.layer==='countries'&&l.name.endsWith('属地')&&page.title.startsWith(l.name.slice(0,-2))));
      if(!matches.length&&name==='苏尼亚岛'&&scene.era===4)matches=[{...index.get('苏尼亚岛的精灵'),scope:'region'}];
      if(matches.length!==1)continue;
      const {page,name:full,anchor,scope}=matches[0];
      const detail=excerpt(page,full,anchor);
      if(name.split('·').every(part=>detail.excerpt.includes(part))&&detail.excerptSources.length)result.push({
        name,scope,sourcePath:page.source,url:urlFor('/'+page.path)+(anchor?'#'+encodeURIComponent(detail.anchor||anchor):''),...detail
      });
    }
    return result;
  }
  // A single position may need different articles across a change of capital.
  const variants=new Map();
  return {labels,topicsForScene,forScene(scene,overrides){
    const placed=[];
    const indices=scene.labels.map(i=>{
      const original=atlas.labels[i];
      if(original.layer!=='cities')return i;
      const city=overrides?.has(original.name)?overrides.get(original.name):cities.get(original);
      if(city){
        const place={...city,at:original.point};
        const authority=original.seat&&original.political.name?.match(/（([^）]+)）$/)?.[1];
        if(authority){
          const owner=scene.labels.map(id=>atlas.labels[id]).find(l=>l.layer==='countries'&&
            l.name.replace(/(王国|帝国|共和国)$/,'')===authority);
          assert(owner,'据点缺少当期归属 '+original.name);
          place.country=owner.name;
        }
        placed.push(place);
      }
      if(labels[i].city===city?.id)return i;
      const key=i+':'+(city?.id||'');
      if(!variants.has(key)){
        const {city:unused,...text}=labels[i];
        variants.set(key,labels.push(city?{...text,city:city.id}:{...text,point:original.point})-1);
      }
      return variants.get(key);
    });
    const trier=placed.find(city=>city.id==='trier');
    if(trier&&existing.has('地下旧特里尔'))placed.push({...existing.get('地下旧特里尔'),at:trier.at});
    assert.equal(new Set(placed.map(c=>c.id)).size,placed.length,'同期城市入口重复');
    return {indices,placed};
  }};
}

// A map edition can be a historical cross-section with no single timeline event.
// Only link existing events, and keep the event index independent of map editions.
const eventIds=new Map([
  ['1:564年','event-history-primordial-divides'],['1:566年','event-history-pillars'],
  ['2:火之初耀末','event-history-ancient-alliances'],
  ['3:光辉年代','event-history-human-ascendancy'],['3:1086年','event-0138'],
  ['5:1173年','event-history-roselle-consul'],['5:1352年初','event-0219'],
  ['5:1352年','event-0232'],['5:1358年','event-0245']
]);
// The illustrated editions use the eve of each change. The event snapshots
// in the timeline describe its outcome, so match article identities by shape
// and the displayed polity, never by taking the snapshot of the same year.
function fourthEdition(model,pages,excerpt,urlFor){
  const fourth=model.checkpoints.filter(c=>c.era===4);
  const reference=fourth.flatMap(c=>c.regions);
  const successor=model.checkpoints.filter(c=>c.era===5).flatMap(c=>c.regions);
  const byShape=shape=>[...reference,...successor].find(r=>r.shape===shape&&!r.title.endsWith('旧境'));
  const priorCities=new Map(fourth.flatMap(c=>c.cities).map(c=>[c.name,c]));
  const united=reference.find(r=>r.title.includes('联合帝国'));
  const first=reference.find(r=>r.title.includes('第一帝国'));
  const balam=byShape('south');
  const article=(sourcePath,title,shape)=>{
    const page=pages.get(sourcePath);
    assert(page,'缺少地图来源 '+sourcePath);
    return {shape,title,sourcePath,certainty:'inferred',url:urlFor('/'+page.path),...excerpt(page)};
  };
  const oldCity=(sourcePath,name,anchor)=>{
    const page=pages.get(sourcePath);
    const detail=excerpt(page,name,anchor);
    assert(detail.excerpt.includes(name),'缺少当期城址资料 '+name);
    return {id:'fourth-'+name,name,sourcePath,certainty:'inferred',...detail,
      url:urlFor('/'+page.path)+(anchor?'#'+encodeURIComponent(detail.anchor||anchor):'')};
  };
  return (drawing,names)=>{
    const regions=[];
    const shapes=new Set([...drawing.areas,...drawing.contacts].map(a=>a.shape).filter(Boolean));
    const joint=names.some(n=>n.includes('联合帝国'));
    const divided=shapes.has('imperial-tudor');
    const kingdoms=shapes.has('north-west');
    for(const shape of shapes){
      // A small settlement has a map symbol but no corresponding polity entry.
      if(shape==='western-seal'||shape==='elf-settlement')continue;
      if(shape==='solomon-domain'){
        regions.push(article('characters/entries/所罗门.md',names.find(n=>n.startsWith('所罗门')),shape));
        continue;
      }
      if(shape==='south-core'&&!names.includes('拜朗王国')){
        regions.push(article('characters/entries/萨林格尔.md',names.find(n=>/^(萨林格尔|死神)/.test(n)),shape));
        continue;
      }
      const entry=shape==='north'?(joint?united:first):shape==='south-core'||shape==='south-balam'?balam:byShape(shape);
      assert(entry,'第四纪缺少政区来源 '+shape);
      const title=names.find(n=>n.replace('—','-').replace('第二帝国','帝国').replace('拜朗王国','拜朗帝国')===entry.title||
        n===entry.title+'王国')||entry.title;
      regions.push({shape,title,sourcePath:entry.sourcePath,url:entry.url,excerpt:entry.excerpt,
        excerptSources:entry.excerptSources,certainty:'inferred'});
    }
    const overrides=new Map([
      ['夜之国',oldCity('worldview/countries/entries/夜之国.md','夜之国')],
      ['旧特里尔',priorCities.get('地下旧特里尔')]
    ]);
    if(joint)overrides.set('贝克兰德',oldCity(united.sourcePath,'贝克兰德','城市与地区'));
    if(divided){
      for(const name of ['贝克兰德','特里尔'])overrides.set(name,priorCities.get(name));
    }
    // Before the four kingdoms, do not project the modern capital description.
    if(!kingdoms)overrides.set('圣密隆',divided?oldCity(first.sourcePath,'圣密隆','城市与地区'):null);
    return {regions,overrides,barriers:fourth[0].barriers};
  };
}

function applyAtlas(model,pages,excerpt,urlFor,eventFor){
  const fifth=model.checkpoints.filter(c=>c.era===5);
  const opening=fifth.find(c=>c.id==='event-0002');
  assert(opening,'缺少《诡秘之主》开篇地图事件');
  assert.deepEqual(model.geometry.viewBox,atlas.viewBox,'地图分期与主画布坐标不符');
  const existing=new Map(opening.cities.map(c=>[shortName(c.name),c]));
  const openingScene=atlas.periods.find(p=>p.era===opening.era&&parseInt(p.key,10)===parseInt(opening.date,10)).scene;
  const places=attachPlaces(pages,existing,excerpt,urlFor,openingScene);
  const fourth=fourthEdition(model,pages,excerpt,urlFor);
  const {sea,lines,scenes}=atlas;
  const editions=Object.fromEntries(Object.entries(atlas.editions).map(([era,assets])=>[era,
    Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,typeof v==='string'?urlFor('/'+v):v]))]));
  for(const scene of scenes){
    const names=scene.labels.map(i=>places.labels[i].name);
    assert.equal(new Set(names).size,names.length,'分期标注重复');
    for(const {shape,d} of scene.areas)assert(/^M[MLZ0-9 .,\-]+Z$/.test(lines[d]),'无效地图轮廓 '+shape);
    for(const {d} of scene.borders)assert(lines[d]?.startsWith('M'),'无效分界线');
    for(const {d,at,points} of scene.routes)assert(isPoint(at)&&points.every(isPoint)&&
      lines[d]==='M'+points.map(p=>p.join(' ')).join('L'),'无效迁徙路线');
    for(const index of scene.labels){
      const label=places.labels[index];
      if(label.seat)assert(label.layer==='cities'&&isPoint(label.political.at),'据点没有对应城址 '+label.name);
      if(label.islet)assert(isPoint(label.islet),'岛址无效 '+label.name);
    }
  }
  model.atlas={sea,lines,editions,scenes:scenes.slice(),labels:places.labels};
  const year=c=>parseInt(c.date,10);
  const earlySeal=model.checkpoints.find(c=>c.era===4)?.barriers||[];
  const forsakenLand=model.checkpoints.find(c=>c.era===4)?.regions.find(r=>r.shape==='eastern-open');
  const nightCountry=pages.get('worldview/countries/entries/夜之国.md');
  const earlyOverrides=new Map(nightCountry?[['夜之国',{
    id:'early-夜之国',name:'夜之国',sourcePath:nightCountry.source,certainty:'inferred',
    url:urlFor('/'+nightCountry.path),...excerpt(nightCountry,'夜之国')
  }]]:[]);
  const frames=atlas.periods.map(({era,key,scene,stage})=>{
    const value=Number(key.match(/\d+/)?.[0]||0);
    const drawing=scenes[scene];
    const names=drawing.labels.map(i=>places.labels[i]).filter(l=>l.layer==='countries').map(l=>l.name);
    if(era===0){
      return {id:'map-prehistory',era:0,date:null,label:key,title:key,basemap:'earth',atlas:scene,
        regions:[],cities:[],barriers:[],landforms:[],annotations:[],geography:[]};
    }
    if(era<4){
      const event=eventFor(eventIds.get(era+':'+key));
      const {indices,placed}=places.forScene(drawing,earlyOverrides);
      model.atlas.scenes[scene]={...drawing,labels:indices};
      const barriers=drawing.areas.some(a=>a.shape==='western-seal')?earlySeal:[];
      const regions=drawing.areas.some(a=>a.shape==='eastern-open')&&forsakenLand?[forsakenLand]:[];
      return {id:event?.id||'map-'+era+'-'+key,era,date:value?String(value):null,
        label:key,title:stage||event?.title||key,url:event?.url||null,atlas:scene,
        regions,cities:placed,barriers,landforms:[],
        annotations:places.topicsForScene(drawing,regions,barriers),geography:[]};
    }
    if(era===4){
      const {regions,barriers,overrides}=fourth(drawing,names);
      const {indices,placed}=places.forScene(drawing,overrides);
      model.atlas.scenes[scene]={...drawing,labels:indices};
      return {id:'map-4-'+key,era,date:value?String(value):null,label:key,title:stage,atlas:scene,
        regions,cities:placed,barriers,landforms:[],annotations:places.topicsForScene(drawing,regions,barriers),geography:[]};
    }
    const exact=fifth.find(c=>year(c)===value);
    const event=exact||eventFor(eventIds.get('5:'+key));
    const source=fifth.findLast(c=>year(c)<=value)||fifth[0];
    const shapes=new Set(drawing.areas.map(a=>a.shape));
    const {indices,placed}=places.forScene(drawing);
    const regions=[];
    for(const region of source.regions){
      const shape=region.shape==='prewar-feynapotter'?'north-south':region.shape;
      if(!shapes.delete(shape))continue;
      const title=names.find(name=>name.startsWith(region.title)&&/(王国|共和国|帝国)$/.test(name))||region.title;
      regions.push({...region,shape,title});
    }
    for(const barrier of source.barriers)shapes.delete(barrier.geometry);
    assert.equal(shapes.size,0,key+' 缺少词条 '+[...shapes].join(','));
    model.atlas.scenes[scene]={...drawing,labels:indices};
    const label=key==='1352年'?'1352年9月':key;
    return {id:event?.id||'map-5-'+key,era:5,date:exact?.date||(value?String(value):null),
      frontOrigins:exact?.transition?.origins,
      label,title:event?.title||label,url:event?.url||null,atlas:scene,defaultView:exact===opening,
      regions,cities:placed,barriers:source.barriers,landforms:[],
      annotations:places.topicsForScene(drawing,regions,source.barriers),geography:[]};
  });
  // A region may be identified only by its physical name in this period.
  // Reuse that exact topic for the polygon as well as the text hit target.
  for(const frame of frames){
    const captions=model.atlas.scenes[frame.atlas].labels.map(i=>places.labels[i]);
    const locations=new Set(captions.filter(l=>l.layer==='terrain'&&l.political).map(l=>l.name));
    if(!locations.size)continue;
    frame.regions=frame.regions.map(region=>{
      if(captions.some(l=>l.layer==='countries'&&l.name===region.title))return region;
      const matches=frame.annotations.filter(a=>a.sourcePath===region.sourcePath&&locations.has(a.name));
      if(matches.length!==1)return region;
      const {name,url,excerpt,excerptSources}=matches[0];
      return {...region,title:name,url,excerpt,excerptSources};
    });
  }
  const openingChange=model.checkpoints.find(c=>c.transition?.kind==='migration');
  assert(openingChange?.id===frames[1].id&&openingChange.transition.from===frames[0].id&&editions[0].distances,
    '史前迁移必须连接图集的前两个节点');
  frames[1].transition={kind:'atlas-migration',from:frames[0].id,
    mesh:atlasMesh(openingChange.transition.plates,atlas.viewBox)};
  model.checkpoints=frames;
  return model;
}
module.exports={applyAtlas};
