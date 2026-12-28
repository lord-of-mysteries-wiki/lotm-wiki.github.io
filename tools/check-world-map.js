'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const html=fs.readFileSync('public/index.html','utf8');
const match=html.match(/<script type="application\/json" data-map-data>([\s\S]*?)<\/script>/);
assert.ok(match,'首页缺少共享地图数据');
const data=require('../source/js/map-data').decode(JSON.parse(match[1]));
const motion=require('../source/js/map-transition');
const timeline=motion.compactCheckpoints(data.checkpoints);
const prehistory=timeline.filter(c=>c.era===0);
const first=timeline.filter(c=>c.era===1);
const second=timeline.filter(c=>c.era===2);
const third=timeline.filter(c=>c.era===3);
const fourth=timeline.filter(c=>c.era===4);
const fifth=timeline.filter(c=>c.era===5);
assert.deepEqual(prehistory.map(c=>c.label),['史前']);
assert.deepEqual(first.map(c=>c.label),['564年','566年']);
const migration=motion.between(prehistory[0],first[0]);
assert.equal(migration.transition.kind,'atlas-migration','图集不能用整图淡化替代地形迁移');
assert.equal(migration.reverse,false);
assert.deepEqual(motion.between(first[0],prehistory[0]),{...migration,reverse:true});
assert.equal(motion.between(prehistory[0],first[1]).transition.kind,'atlas','跨节点不重演迁移');
assert.deepEqual(timeline.filter(c=>c.transition?.kind==='atlas-migration'),[first[0]]);
assert.ok(prehistory[0].atlas.distances&&html.includes('/js/map-migration.js?'),'迁移资源缺失');
const coastUrl=new URL(prehistory[0].atlas.distances,'https://localhost/lotm-wiki.github.io/');
const coastFile=fs.readFileSync(path.join('public',coastUrl.pathname.slice('/lotm-wiki.github.io/'.length)));
assert.equal(coastUrl.searchParams.get('v'),require('node:crypto').createHash('sha256').update(coastFile).digest('hex').slice(0,12));
const [,,mapWidth,mapHeight]=data.geometry.viewBox;
assert.deepEqual([coastFile.readUInt32BE(16),coastFile.readUInt32BE(20),coastFile[24],coastFile[25]],
 [mapWidth,2*mapHeight,8,0],'两期海岸距离图应为上下排列的 8 位灰度图');
const mesh=migration.transition.mesh;
assert.ok(mesh.indices.length>0&&mesh.indices.length%3===0&&
 mesh.indices.every(i=>Number.isInteger(i)&&mesh.vertices[i]?.length===6),'无效迁移网格');
assert.deepEqual(second.map(c=>c.label),['1268年','火之初耀末','1730年','双生年代中期','1960年','2348年','2348年战后','王庭衰落','约2509年','2561年']);
assert.deepEqual(third.map(c=>c.label),['隐秘传教','光辉年代','1086年','大灾变']);
assert.deepEqual(fourth.map(c=>c.label),['纷争年代','112年','396年','510年','1047年','1053年','1210年']);
assert.ok(timeline.every(c=>c.atlas&&c.atlas.surface&&c.atlas.detail),'全部 38 期应接入新版图集');
assert.equal(third.find(c=>c.label==='大灾变').atlas.surface,fourth[0].atlas.surface,'大灾变应与第四纪共用灾后底图');
assert.equal(first.find(c=>c.label==='566年').atlas.surface,second[0].atlas.surface,'第一纪 566 年应与第二纪共用封印后底图');
assert.equal(second.find(c=>c.label==='2561年').atlas.surface,third[0].atlas.surface,'第二纪 2561 年应与第三纪灾前共用底图');
assert.ok(first[0].barriers.length===0&&first[1].barriers.length===1,'西大陆封印应从第一纪 566 年起出现');
assert.ok(third.find(c=>c.label==='大灾变').regions.some(r=>r.title==='神弃之地'),'大灾变应标出神弃之地');
assert.equal(new Set(fourth.map(c=>c.atlas.surface)).size,1);
assert.notEqual(fourth[0].atlas.surface,fifth[0].atlas.surface);
assert.ok(!fourth.some(c=>c.atlas.labels.some(l=>l.name==='狂暴海')));
assert.ok(fifth[0].atlas.labels.some(l=>l.name==='狂暴海'));
assert.ok(!fourth[1].regions.some(r=>r.title.includes('第一帝国')));
assert.ok(fourth[2].regions.some(r=>r.title==='所罗门第一帝国'));
assert.ok(fourth[3].regions.some(r=>r.title.includes('联合帝国')));
assert.ok(fourth[3].cities.find(c=>c.name==='贝克兰德').sourcePath.includes('联合帝国'));
for(const title of ['所罗门第二帝国','图铎帝国','特伦索斯特帝国'])
 assert.ok(fourth[4].regions.some(r=>r.title===title),title);
assert.equal(fourth[4].cities.find(c=>c.name==='贝克兰德').country,'特伦索斯特帝国');
assert.equal(fourth[5].cities.find(c=>c.name==='贝克兰德').country,'鲁恩王国');
for(const frame of fourth.slice(5)){
 for(const title of ['弗萨克帝国','费内波特王国','鲁恩王国','因蒂斯王国'])
  assert.ok(frame.regions.some(r=>r.title===title),title);
}
assert.ok(fifth.every(c=>c.atlas.areas.every(a=>a.d)&&c.atlas.borders.every(b=>b.d)),'第五纪图形应在首屏可用');
for(const url of Object.values(data.archive))assert.ok(url.startsWith('/lotm-wiki.github.io/images/maps/'));
const loadArchive=url=>data.restore(JSON.parse(fs.readFileSync(path.join('public',url.slice('/lotm-wiki.github.io/'.length)),'utf8')));
loadArchive(data.archive.fourth);
assert.ok(!data.geometry.shapes&&fourth.every(c=>c.atlas.areas.every(a=>a.d)),'第四纪不依赖前三纪几何');
for(const frame of timeline){
 assert.deepEqual(frame.atlas.viewBox,data.geometry.viewBox,frame.label+' 底图应沿用统一画幅');
}
assert.equal(prehistory[0].atlas.labels.length,0,'史前底图不显示无词条标注');
loadArchive(data.archive.early);
assert.ok(data.geometry.shapes&&data.basemaps.earth);
assert.deepEqual(fifth.map(c=>c.label),['初期','621年','642年','738年','743年','1173年','1193年',
 '约1224年','1299年','1349年','1352年初','1352年9月','约1354年','1358年']);
assert.deepEqual(fifth.filter(c=>c.defaultView).map(c=>c.id),['event-0002']);
assert.equal(new Set(fifth.map(c=>c.atlas.surface)).size,1,'第五纪应共用底图');
assert.equal(new Set(timeline.map(c=>c.id)).size,timeline.length);
for(const current of [...fourth,...fifth]){
 const other=timeline[timeline.indexOf(current)-1];
 if(other.atlas===current.atlas)assert.equal(motion.between(other,current),null);
 else for(const [a,b] of [[current,other],[other,current]])assert.equal(motion.between(a,b).transition.kind,'atlas');
 assert.ok(current.cities.length&&current.cities.every(city=>city.url&&city.excerpt),current.label+' 缺少城市预览');
 assert.equal(new Set(current.cities.map(c=>c.id)).size,current.cities.length,'城市标识重复');
 const shapes=new Set([...current.regions.map(r=>r.shape),...current.barriers.map(b=>b.geometry)]);
 const {areas,contacts,borders}=current.atlas;
 assert.ok(areas.every(a=>a.d)&&borders.every(b=>b.d)&&contacts.every(c=>c.clip==null||c.mask));
 assert.deepEqual(new Set([...areas,...contacts].map(a=>a.shape).filter(s=>s&&s!=='elf-settlement')),shapes);
 for(const label of current.atlas.labels){
  if(label.city)assert.ok(current.cities.some(c=>c.id===label.city),'未关联城市 '+label.name);
 }
 assert.deepEqual(new Set(current.atlas.labels.map(l=>l.layer)),new Set(['regions','terrain','countries','cities']));
 if(other.era===current.era)assert.ok((motion.yearRange(other)?.[0]??0)<=motion.yearRange(current)[0]);
}
const at=label=>fifth.find(c=>c.label===label);
const names=label=>new Set(at(label).atlas.labels.map(t=>t.name));
const topic=(label,name)=>at(label).annotations.find(a=>a.name===name);
assert.equal(topic('1349年','间海').scope,'geography');
assert.equal(topic('1349年','托斯卡特岛').scope,'region');
assert.match(decodeURIComponent(topic('1349年','巴纳摩').url),/巴纳摩\.html$/);
assert.equal(topic('1349年','神弃之地'),undefined,'有独立面域的地理名称不应另设地区入口');
assert.match(decodeURIComponent(topic('621年','苏尼亚岛').url),/鲁恩王国\.html#地点-苏尼亚岛$/);
assert.match(decodeURIComponent(topic('642年','苏尼亚岛').url),/弗萨克帝国\.html#地点-苏尼亚岛$/);
assert.equal(at('642年').atlas,at('738年').atlas);
assert.ok(names('621年').has('鲁恩属地')&&names('642年').has('弗萨克属地'));
for(const name of ['伦堡','马锡','塞加尔'])assert.ok(!names('738年').has(name)&&names('743年').has(name));
assert.ok(names('1193年').has('因蒂斯帝国')&&names('约1224年').has('因蒂斯共和国'));
assert.ok(names('1349年').has('白银城')&&!names('1349年').has('新白银城'));
assert.ok(names('1352年初').has('新白银城')&&!names('1352年初').has('新月城'));
assert.ok(names('1352年9月').has('新月城')&&names('1358年').has('马塔尼邦'));
// These anonymous sites have only a drawing. Don't substitute a country
// overview, a modern settlement, or an unrelated settlement in the same area.
const sketchOnly=new Set(['林缘聚落','林间渡口','东河渡口','河湾渡口','西海湾聚落',
 '东岸渔村','平原河湾','山前湖畔','南麓聚落']);
const earlyFrames=new Set([...fourth,...fifth.slice(0,fifth.indexOf(at('1349年')))]);
for(const frame of earlyFrames){
 for(const label of frame.atlas.labels.filter(l=>l.layer==='regions')){
  const item=frame.regions.find(r=>r.title===label.name)||frame.annotations.find(a=>a.name===label.name);
  assert.ok(item?.url&&item.excerpt&&item.excerptSources.length,frame.label+' 地区缺少正文或出处 '+label.name);
 }
}
for(const frame of [...fourth,...fifth]){
 for(const label of frame.atlas.labels.filter(l=>l.layer==='cities')){
  if(earlyFrames.has(frame)&&sketchOnly.has(label.name)){
   assert.ok(!label.city&&label.point,frame.label+' 未考定聚落错误关联 '+label.name);
   continue;
  }
  const city=frame.cities.find(c=>c.id===label.city);
  assert.ok(city?.excerpt&&city.excerptSources?.length,frame.label+' 缺少地点正文或出处 '+label.name);
  if(city.related){
   assert.ok(earlyFrames.has(frame)&&city.certainty==='inferred',frame.label+' 相关地点需标为推演 '+label.name);
   assert.ok(city.excerpt.includes(city.related)||city.sourcePath.endsWith('/'+city.related+'/index.md'),label.name+' 关联对象不符');
  }
 }
}
const historicSite=(frame,name)=>frame.cities.find(c=>c.name===name);
assert.match(historicSite(fourth[2],'所罗门帝都').excerpt,/第一帝国.*间海南岸/);
assert.equal(historicSite(fourth[3],'第一帝国旧都').url,historicSite(fourth[2],'所罗门帝都').url);
assert.match(historicSite(fourth[4],'圣密隆').excerpt,/所罗门第二帝国/);
assert.match(historicSite(fourth[5],'圣密隆').excerpt,/弗萨克首都/);
assert.equal(historicSite(fourth[4],'梅迪奇聚落').related,'梅迪奇家族');
assert.equal(historicSite(fourth[4],'河谷聚落').related,'隐秘河流');
assert.match(historicSite(at('621年'),'河谷聚落旧址').excerpt,/一千六百年/);
assert.match(historicSite(at('621年'),'河谷外城邦').excerpt,/不死鸟/);
assert.match(historicSite(at('621年'),'旷野城址').excerpt,/异种王/);
const siteAt=(year,name)=>at(year).cities.find(c=>c.name===name);
assert.match(siteAt('1299年','风暴圣坛').excerpt,/圣坛迁至帕苏岛/);
assert.match(siteAt('1358年','风暴之渊教堂').excerpt,/风暴之渊教堂/);
assert.match(siteAt('1352年9月','乌托邦').excerpt,/秘偶城镇/);
assert.match(siteAt('1358年','乌托邦遗址').excerpt,/废墟/);
assert.deepEqual(fifth.filter(c=>c.atlas.routes.length).map(c=>c.label),['1352年初']);
assert.ok(names('1358年').has('哈加提王国')&&at('1358年').regions.some(r=>r.title==='哈加提王国'));
const seats=frame=>frame.atlas.labels.filter(l=>l.seat).map(l=>l.political.name||l.name).sort();
assert.deepEqual(seats(at('约1354年')),['派洛斯港']);
assert.deepEqual(seats(at('1358年')),['派洛斯港','德维斯','拉普斯（因蒂斯）','拉克雷（弗萨克）'].sort());
for(const [name,country] of [['拉普斯','因蒂斯共和国'],['拉克雷','弗萨克帝国']]){
 assert.equal(at('1358年').cities.find(c=>c.name===name).country,country);
 assert.ok(!at('1349年').cities.find(c=>c.name===name).country);
}
// Optional local audit against the original drawings, independent of importer
// intern tables. CI and ordinary website builds do not use the offline files.
if(process.argv.includes('--compare-atlas')){
 const {JSDOM}=require('jsdom');
 const {createHash}=require('node:crypto');
 const frames=[...prehistory,...first,...second,...third,...fourth,...fifth];
 const folder=c=>c.era===0?'史前':'第'+'一二三四五'[c.era-1]+'纪·'+c.label.replace('年9月','年');
 assert.deepEqual(new Set(fs.readdirSync('地图推演').filter(s=>/^(史前|第[一二三四五]纪·)/.test(s))),new Set(frames.map(folder)));
 for(const frame of frames){
  const id=folder(frame),atlas=frame.atlas;
  const dom=new JSDOM(fs.readFileSync(path.join('地图推演',id,'世界地图.html'),'utf8'));
  const svg=dom.window.document.querySelector('main > svg');
  assert.equal(svg.getAttribute('viewBox'),atlas.viewBox.join(' '),id+' 画幅与离线稿不符');
  const terrain=svg.querySelector('[data-terrain]');
  const revision=createHash('sha256').update(terrain.outerHTML).digest('hex').slice(0,12);
  for(const url of [atlas.surface,atlas.detail]){
   assert.equal(new URL(url,'https://localhost').searchParams.get('v'),revision,id+' 底图有更新，请重新导入图集');
  }
  const read=selector=>[...svg.querySelectorAll(selector)];
  const texts=selector=>read(selector).map(t=>t.textContent.trim());
  const point=n=>n.getAttribute('transform').match(/translate\(([^)]+)\)/)[1].split(' ').map(Number);
  const compare=(actual,expected,kind)=>assert.deepEqual(actual.sort(),expected.sort(),id+' '+kind);
  if(frame.era===0){
   assert.equal(atlas.labels.length,0);
   dom.window.close();
   continue;
  }
  const cities=atlas.labels.filter(l=>l.layer==='cities');
  const site=l=>l.city?frame.cities.find(c=>c.id===l.city).at:l.point;
  const caption=l=>l.political?.name||l.name;
  compare(cities.map(l=>l.name),texts('#city-text text'),'城市名称');
  compare([...new Set(atlas.labels.filter(l=>l.political||l.layer==='countries').map(caption))],
    [...new Set(texts('#country-text text,#journey-text text'))],'政区与据点归属');
  compare([...new Set(atlas.labels.flatMap(l=>[l.name,caption(l)]))],
    [...new Set(texts('#physical-text text,#city-text text,#country-text text,#journey-text text'))],'分期标注');
  const key=(name,xy)=>name+'@'+xy.join(',');
  compare(cities.map(l=>key(l.name,site(l))),
    read('[data-view=cities] > :is([data-city],[data-place],[data-site])')
      .map(n=>key(n.dataset.city||n.dataset.place||n.dataset.site+'旧址',point(n))),'城址');
  compare(cities.filter(l=>l.seat).map(l=>key(l.name,site(l))),
    read('[data-view=countries] > g[data-region][transform]:not([data-sanctuary])')
      .map(n=>key(n.querySelector('title').textContent.split(' · ')[0],point(n))),'政区据点');
  compare(atlas.labels.filter(l=>l.islet).map(l=>key(l.name,l.islet)),
    read('[data-view=terrain] g[data-islet]').map(n=>key(n.dataset.islet,point(n))),'岛址');
  if(frame.era>=4){
   compare(atlas.marks.map(String),read('[data-view=countries] [data-sanctuary]').map(n=>String(point(n))),'圣所');
   compare(atlas.routes.map(r=>r.name+' '+r.d),read('[data-passage]').map(n=>
     n.parentElement.querySelector(':scope > text').textContent+' '+n.querySelector('path').getAttribute('d')),'迁居路线');
   compare(atlas.contacts.map(c=>c.transform),read('[data-view=countries] radialGradient').map(n=>n.getAttribute('gradientTransform')),'势力覆盖');
   for(const n of read('[data-view=countries] > path')){
    const fill=n.getAttribute('fill'),area=atlas.areas.find(a=>a.d===n.getAttribute('d'));
    assert.ok(area,id+' 缺少政区');
    if(fill.startsWith('url('))assert.equal(area.opacity,0,id+' 势力范围重复填色');
    else assert.deepEqual([area.fill,area.opacity],[fill,Number(n.getAttribute('fill-opacity'))],id+' 政区填色');
   }
   for(const n of read('[data-view=countries] > g[stroke] > path')){
    assert.ok(atlas.borders.some(b=>b.d===n.getAttribute('d')),id+' 缺少边界');
   }
  }
  dom.window.close();
 }
 console.log(frames.length+' 期网页地图与本地推演稿对照通过。');
}
const unique=new Set(Object.values(data.archive));
for(const checkpoint of data.checkpoints){
 for(const url of [checkpoint.atlas?.surface,checkpoint.atlas?.detail,checkpoint.atlas?.distances,checkpoint.atlas?.towns,checkpoint.atlas?.politics,checkpoint.url,...(checkpoint.barriers||[]).map(b=>b.url),...checkpoint.annotations.map(a=>a.url),...checkpoint.regions.map(r=>r.url),...checkpoint.cities.map(city=>city.url)].filter(Boolean)){
  if(unique.has(url))continue;
  unique.add(url);
  assert.ok(url.startsWith('/lotm-wiki.github.io/'),'部署子路径错误：'+url);
  const [target,hash]=url.slice('/lotm-wiki.github.io/'.length).split('#');
  const relative=target.split('?')[0];
  const filename=path.join('public',decodeURIComponent(relative),relative.endsWith('/')?'index.html':'');
  assert.ok(fs.existsSync(filename),'目标文件不存在：'+filename);
  if(hash)assert.ok(fs.readFileSync(filename,'utf8').includes(`id="${decodeURIComponent(hash)}"`),'地图资料锚点不存在：'+hash);
 }
}
assert.ok(!html.includes('class="home-hero"'),'旧首页主体未移除');
console.log("地图滑轨共 "+timeline.length+" 个节点（史前 "+prehistory.length+"、第一纪 "+first.length+"、第二纪 "+second.length+"、第三纪 "+third.length+"、第四纪 "+fourth.length+"、第五纪 "+fifth.length+"）。"+unique.size+" 个独立资源和词条链接通过。");
