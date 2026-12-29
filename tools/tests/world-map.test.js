'use strict';
const assert=require('node:assert/strict');
const {buildWorldMap}=require('../lib/world-map');
const geometry={version:2,viewBox:[0,0,100,100],coasts:['land'],arcs:[{points:[[0,0],[100,0],[100,100],[0,0]]}],shapes:{land:{rings:[[1]],label:[50,50]}}};
const events=[{entry_id:'old',map_checkpoint:true,event_era:4,event_era_order:10},{entry_id:'end',map_checkpoint:true,event_era:4,event_era_order:20},{entry_id:'new',map_checkpoint:true,event_time_period:'1349'}];
const countries=[{title:'test',path:'country/',map_palette:{group:'nationality',key:'鲁恩'},map_placements:[{event:'old',until:'end',shape:'land'}]}];
const result=buildWorldMap({geometry,countries,events});
assert.equal(result.checkpoints[0].regions.length,1);
assert.equal(result.checkpoints[0].regions[0].colors.primary,require('../../source/relationships/group-palette').nationality['鲁恩'].primary);
assert.equal(result.checkpoints[1].regions.length,0,'End checkpoint must exclude the expired region');
assert.equal(result.checkpoints[2].regions.length,0,'A region must not leak into a later epoch');
for (const bad of [{event:'missing',shape:'land'},{event:'old',shape:'missing'},{event:'old',until:'new',shape:'land'},{event:'old',shape:'land',source:'重复来源'}]) {
 assert.throws(()=>buildWorldMap({geometry,countries:[{...countries[0],map_placements:[bad]}],events}),/地图数据/);
}
assert.throws(()=>buildWorldMap({geometry,countries:[...countries,...countries],events}),/轮廓重复/);
console.log('World map: period boundaries, missing references, source requirements and duplicate assignments pass.');

const {compileGeometry}=require('../lib/map-geometry');
const shared={version:2,arcs:[{points:[[0,0],[5,5],[0,10]]},{points:[[0,10],[-10,10],[-10,0],[0,0]]},{points:[[0,0],[10,0],[10,10],[0,10]]}],shapes:{left:{rings:[[1,2]],label:[-5,5]},right:{rings:[[-1,3]],label:[5,5]}}};
const compiled=compileGeometry(shared);
assert.deepEqual(compiled.shapes.left.arcIds,[0,1]);
assert.deepEqual(compiled.shapes.right.arcIds,[0,2]);
assert.equal(compiled.arcs.length,3,'Neighbors reference a single shared curve');
assert.throws(()=>compileGeometry({...shared,shapes:{bad:{rings:[[1,3]],label:[0,0]}}}),/未闭合/);
assert.throws(()=>compileGeometry({...shared,shapes:{bad:{rings:[[99]],label:[0,0]}}}),/未知边界/);
const actual=compileGeometry(require('../../source/_data/world_map_geometry.json'));
const owners=new Map();
for(const [id,shape] of Object.entries(actual.shapes))if(id.startsWith('north-'))for(const ref of shape.rings.flat()){
 const uses=owners.get(Math.abs(ref))||[];uses.push(ref);owners.set(Math.abs(ref),uses);
}
let sharedCount=0;
for(const uses of owners.values())if(uses.length>1){assert.equal(uses.length,2);assert.equal(uses[0],-uses[1]);sharedCount++;}
assert.ok(sharedCount>0,'Actual adjacent regions must use reversed shared arcs');
console.log('Shared topology: exact reversed boundaries, closed rings and invalid references pass.');
const cityCountry={...countries[0],source:'country.md',map_cities:[{id:'city',name:'城市',point:'city',event:'old'}]};
const cityGeometry={...geometry,points:{city:[20,20]}};
const cityModel=buildWorldMap({geometry:cityGeometry,countries:[cityCountry],events});
assert.equal(cityModel.checkpoints[0].cities.length,1);
assert.equal(cityModel.checkpoints[1].cities.length,0,'City markers follow the active country period');
assert.equal(cityModel.checkpoints[2].cities.length,0,'Cities cannot leak into another epoch');
for(const bad of [{point:'missing'},{event:'missing'}])assert.throws(()=>buildWorldMap({geometry:cityGeometry,countries:[{...cityCountry,map_cities:[{...cityCountry.map_cities[0],...bad}]}],events}),/无效城市/);
console.log('City markers: geometry, source, event references and period filtering pass.');
const earth=require('../../source/_data/world_map_earth.json');
const withEarth=buildWorldMap({geometry,earth,countries,events});
assert.equal(withEarth.checkpoints[0].era,0);
assert.equal(withEarth.checkpoints[0].basemap,'earth');
assert.deepEqual(withEarth.checkpoints[0].regions,[]);
assert.deepEqual(withEarth.checkpoints[0].cities,[]);
assert.equal(withEarth.checkpoints[1].regions.length,1,'Prehistory does not shift historical placement indexes');
assert.ok(withEarth.basemaps.earth.shapes.earth.path.length>1000);
assert.equal(withEarth.basemaps.earth.smoothing,'none','Real coastlines must not undergo fictional smoothing');
console.log('Prehistory: real land data, separate basemap, no modern political borders or historical marker leakage pass.');
const fs=require('node:fs');
const currentGeometry=require('../../source/_data/world_map_geometry.json');
const referenceLayout=require('../../source/_data/world_map_reference_layout.json');
assert.deepEqual(currentGeometry.points,referenceLayout.points,'Rebuild the map after editing city layout');
assert.deepEqual(currentGeometry.pointLabels,referenceLayout.pointLabels);
function inPolygon(p,poly){
 let hit=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];
  if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
 }
 return hit;
}
function inShape(p,id,raw=currentGeometry){
 return raw.shapes[id].rings.reduce((hit,ring)=>{
  const poly=ring.flatMap(ref=>{const points=raw.arcs[Math.abs(ref)-1].points;return ref>0?points:points.slice().reverse();});
  return inPolygon(p,poly)?!hit:hit;
 },false);
}
const coverageModel=require('../lib/content-model').loadModel().worldMap;
for(const checkpoint of coverageModel.checkpoints){
 if(checkpoint.basemap)continue;
 const raw=currentGeometry.variants?.[checkpoint.geometryVariant]||currentGeometry;
 for(const city of checkpoint.cities){
  if(city.region_required===false){assert.ok(raw.coasts.some(id=>inShape(city.at,id,raw)),'Independent city must lie on land: '+city.name);continue;}
  const regions=checkpoint.regions.filter(r=>r.sourcePath===city.sourcePath);
  assert.ok(regions.some(r=>inShape(city.at,r.shape,raw)),'City outside assigned map region: '+city.name+' '+checkpoint.id);
 }
}
console.log('Reference redraw: generated coordinates match the layout and every city lies inside its assigned region.');

// A loop touching another coast at its endpoint must not move that junction.
const touching={version:2,arcs:[{points:[[0,0],[10,0],[10,10],[0,0]]},{points:[[0,0],[-10,0],[-10,-10],[0,0]]}],shapes:{land:{rings:[[1,2]],label:[0,0]}}};
assert.doesNotThrow(()=>compileGeometry(touching));
assert.equal(currentGeometry.provenance.asset,'docs/maps/world-land-concept-v4.png');
assert.ok(currentGeometry.coasts.includes('old-world'));
assert.ok(!currentGeometry.coasts.includes('east')&&!currentGeometry.coasts.includes('west'));
console.log('V4 baseline and joined closed-arc smoothing pass.');

assert.deepEqual(currentGeometry.focus,currentGeometry.points.backlund,'Default historical view must center Backlund');
assert.ok(Math.abs(earth.focus[0]-(105+180)/360*1240)<.01,'Prehistory focuses China longitude');
assert.ok(inShape([700,170],'north-north'),'Sonia island belongs wholly to Feysac at the default checkpoint');
assert.throws(()=>compileGeometry({...geometry,focus:[NaN,0]}),/无效初始视点/);
const terrainCountry={...countries[0],map_landforms:[{name:'山脉',geometry:'ridge',type:'mountain',event:'old',certainty:'inferred'}]};
const terrainGeometry={...geometry,landformPaths:{ridge:[[10,10],[20,20]]}};
const terrainModel=buildWorldMap({geometry:terrainGeometry,countries:[terrainCountry],events});
assert.equal(terrainModel.checkpoints[0].landforms.length,1);
assert.equal(terrainModel.checkpoints[2].landforms.length,0);
for(const schematic_eras of [[0],[6],[1,1],[],'all'])assert.throws(()=>buildWorldMap({geometry:terrainGeometry,countries:[{...terrainCountry,map_landforms:[{...terrainCountry.map_landforms[0],schematic_eras}]}],events}),/无效地形示意时期/);
assert.doesNotThrow(()=>buildWorldMap({geometry:terrainGeometry,countries:[{...terrainCountry,map_landforms:[{...terrainCountry.map_landforms[0],schematic_eras:[1,2]}]}],events}));

assert.throws(()=>buildWorldMap({geometry,countries:[terrainCountry],events}),/无效地形/);
assert.throws(()=>buildWorldMap({geometry:terrainGeometry,countries:[{...terrainCountry,map_landforms:[{...terrainCountry.map_landforms[0],certainty:'stated'}]}],events}),/无效地形/);
assert.ok(currentGeometry.arcs.some(a=>a.smoothing==='light'&&a.curveTension===.45),'Internal borders use local detail with restrained corner rounding');

assert.ok(!currentGeometry.shapes['north-unmapped'],'The highland states must not leave an unassigned ribbon');
for(const id of ['north-lenburg','north-masik','north-segar'])assert.ok(currentGeometry.shapes[id]?.rings.length,'Missing highland state '+id);

// COI I.9 names Intis's southern neighbors; LOTM V.139 preserves a direct
// Loen–Feynapotter border on the bay even after the small states split off.
function shareLandBorder(raw, first, second){
  const arcs=new Set(raw.shapes[first].rings.flat());
  return raw.shapes[second].rings.flat().some(ref=>arcs.has(-ref));
}
for(const neighbor of ['north-north','north-east','north-south','north-lenburg','north-masik']){
  assert.ok(shareLandBorder(currentGeometry,'north-west',neighbor),'Missing Intis border: '+neighbor);
}
assert.ok(!shareLandBorder(currentGeometry,'north-west','north-segar'));
for(const neighbor of ['north-east','north-south'])assert.ok(shareLandBorder(currentGeometry,'north-segar',neighbor));
assert.ok(shareLandBorder(currentGeometry,'north-east','north-south'));
for(const variant of ['before-island','prewar']){
  assert.ok(shareLandBorder(currentGeometry.variants[variant],'north-east','prewar-feynapotter'));
}

// Historical masks are independently partitioned and cannot leak across checkpoints.
const historicalFixture={...geometry,variants:{old:{...geometry,shapes:{historical:{rings:[[1]],label:[50,50]}}}}};
const periodFixture=[{...events[0],map_geometry:'old'},events[1],events[2]];
const historic=buildWorldMap({geometry:historicalFixture,countries:[{...countries[0],map_placements:[{event:'old',until:'end',shape:'historical',name:'旧势力'}]}],events:periodFixture});
assert.equal(historic.checkpoints[0].geometryVariant,'old');
assert.equal(historic.checkpoints[0].regions[0].title,'旧势力');
assert.equal(historic.checkpoints[1].regions.length,0);
assert.throws(()=>buildWorldMap({geometry:historicalFixture,countries:[],events:[{...events[0],map_geometry:'missing'}]}),/未知历史地图/);
assert.throws(()=>buildWorldMap({geometry:historicalFixture,countries:[{...countries[0],map_placements:[{event:'old',shape:'historical'}]}],events:periodFixture}),/历史截面缺少轮廓/);
for(const [name,variant] of Object.entries(currentGeometry.variants)) {
 const result=compileGeometry(variant), coastal=new Set(variant.coasts.flatMap(id=>result.shapes[id].arcIds));
 const ownership=new Map();
 for(const [id,shape] of Object.entries(variant.shapes))if(!variant.coasts.includes(id))for(const ref of shape.rings.flat()){
  if(coastal.has(Math.abs(ref)-1))continue;
  const uses=ownership.get(Math.abs(ref))||[];uses.push(ref);ownership.set(Math.abs(ref),uses);
 }
 for(const uses of ownership.values()){assert.equal(uses.length,2,name+' shared boundary');assert.equal(uses[0],-uses[1]);}
 assert.ok(variant.arcs.some(a=>a.smoothing==='light'&&a.curveTension===.45),name+' uses approved border finish');
}
console.log('Historical variants: independent masks, shared borders and checkpoint isolation pass.');

const transition={from:'old',kind:'collapse',before:['land'],after:[],geometry:'schematic'};
const changeEvents=[events[0],{...events[1],event_source:'原文章节',map_transition:transition},events[2]];
assert.deepEqual(buildWorldMap({geometry,countries,events:changeEvents}).checkpoints[1].transition,{...transition,source:'原文章节'});
for(const bad of [{origins:[]},{origins:['missing']},{origins:['land','land']},{from:'new'},{before:['unknown']},{after:['land']},{kind:'split'},{geometry:'official'}]) {
 assert.throws(()=>buildWorldMap({geometry,countries,events:[events[0],{...events[1],event_source:'原文章节',map_transition:{...transition,...bad}},events[2]]}),/过渡/);
}
const {loadModel}=require('../lib/content-model');
const live=loadModel().worldMap;
assert.equal(live.checkpoints[0].landforms.length,0,'Prehistory must not inherit fictional terrain');
const terrainIds=live.checkpoints.at(-1).landforms.map(f=>f.geometry).sort();
for(const c of live.checkpoints.slice(1)){
 assert.deepEqual(c.landforms.map(f=>f.geometry).sort(),terrainIds.filter(id=>c.era>=2||id!=='giant-court-ridge'),'Shared terrain missing at '+c.id);
 assert.ok(c.landforms.every(f=>f.certainty==='inferred'&&(f.era===c.era||f.schematic)),'Terrain reused outside its source epoch must retain its schematic qualification');
}

const at=id=>live.checkpoints.find(c=>c.id===id);
assert.equal(at('event-history-sonia-cession').transition.from,'event-history-twenty-years-war');
assert.equal(at('event-history-highland-independence').date,'0743');
assert.equal(at('event-history-highland-independence').dateInferred,true);
for(const name of ['伦堡','马锡','塞加尔']){
 assert.ok(!at('event-history-broken-oath-war').regions.some(r=>r.title===name));
 assert.ok(at('event-history-highland-independence').regions.some(r=>r.title===name));
}
assert.equal(at('event-history-roselle-assassination').transition,undefined,'1198 must not replay the earlier independence');
console.log('Sourced transitions: chronology, source guards and war-result checkpoints pass.');
const motion=require('../../source/js/map-transition');
assert.ok(motion.canScrub(.4,.4,3)&&motion.canScrub(-.4,-.4,-3),'A short move inside a tick works at any sampling rate');
assert.ok(motion.canScrub(1.2,1.3,7),'A phone touch can span more than one narrow tick');
assert.ok(!motion.canScrub(1.4,1.4,64),'A large displacement in a single sample skips the intervening maps');
assert.ok(!motion.canScrub(.1,-2,1),'Do not play catch-up after a burst of input');
assert.ok(!motion.canScrub(3,3,20),'A large jump never queues the intervening scenes');
assert.equal(motion.followFrame(0,1,16,false,1750),16/1750,'Single steps use the scene duration');
assert.equal(motion.followFrame(.5,0,400,true,4200),.5-50/4200,'Reversing a step resumes at the displayed frame and caps long frames');
{
 let position=0;
 for(const target of [1,0])for(let frame=0;frame<5;frame++)
  position=motion.followFrame(position,target,16,true,4200);
 assert.equal(position,0,'A reversed migration must release the active scene exactly at the origin');
}
assert.equal(motion.followFrame(0,1,150,true),.04,'Texture upload stalls must not skip plate drift');
assert.equal(motion.followFrame(.5,.5,500),.5,'A held thumb must hold its frame');
assert.equal(motion.followFrame(.5,.75,1000),.7,'A slow frame cannot skip the interval');
assert.equal(motion.followFrame(.5,.25,1000),.3,'Reversing uses the same speed cap');
assert.equal(motion.followFrame(.5,.55,16),.55);
assert.ok(motion.followFrame(0,1,16,true)<motion.followFrame(0,1,16));
{
  // A rotated influence must fit without a world-sized background.
  const bounds=motion.ellipseBounds([100,100,40,10,Math.PI/2]);
  assert.ok(Math.abs(bounds.width-20)<1e-8&&Math.abs(bounds.height-80)<1e-8);
  assert.equal(bounds.x,90);
  assert.equal(bounds.y,60);
  const view={x:30,y:40,width:160,height:80};
  assert.equal(motion.maskBounds([bounds],{...view,x:200}),null,'A hidden front needs no mask');
  assert.deepEqual(motion.maskBounds([bounds],view),{x:85,y:55,width:30,height:65},
    'Clip one front to its own extent and the viewport, including the boundary stroke');
  assert.deepEqual(motion.maskBounds([bounds,{x:48,y:45,width:4,height:20}],view),
    {x:43,y:40,width:72,height:80},'Consecutive strokes share a single local mask');
}
{
  const box=(left,top,right,bottom)=>({left,top,right,bottom});
  const ridge=box(115,61,181,77),from=box(141,81,185,96),to=box(213,51,257,67);
  const old=box(400,400,440,420),replacement=box(420,405,460,421),other=box(500,500,540,515);
  const fixed={from:ridge,to:ridge};
  const {bends,span}=motion.planCaptions([old],[replacement,other],[fixed,{from,to,canBend:true}]);
  assert.equal(span.get(old),.5);
  assert.equal(span.get(replacement),.5);
  assert.ok(!span.has(other),'Unrelated names must not disappear together at the midpoint');
  assert.equal(bends.get(to),1,'A moving name clears the mountain label before moving north');
  const reverse=motion.planCaptions([],[],[fixed,{from:to,to:from,canBend:true}]);
  assert.equal(reverse.bends.get(from),-1,'The return trip follows the same path');

  const near={from:box(328,137,372,153),to:box(328,134,372,149),canBend:true};
  const far={from:box(251,148,317,163),to:box(319,153,385,168),canBend:true};
  const moving=motion.planCaptions([],[],[far,near]);
  assert.equal(moving.bends.get(near.to),0);
  assert.equal(moving.bends.get(far.to),-1,'Allow for the other moving name on a narrow screen');

  // 2348 aftermath to the declining court. A straight line crosses the
  // wolves and the steep detour clips the fog barrier on the opposite side.
  const barrier=box(865,304.5,909,320.5);
  const passage=[
    {from:barrier,to:barrier},
    {from:box(717.8,268.4,761.8,284.4),to:box(709.7,268.4,753.7,284.4),canBend:true},
    {from:box(772.7,254.2,877.6,275.2),to:box(678.5,304.2,783.4,325.2),canBend:true}
  ];
  const returning=passage.map(({from,to,canBend})=>({from:to,to:from,canBend}));
  assert.equal(motion.planCaptions([],[],passage).bends.get(passage[2].to),-.5);
  assert.equal(motion.planCaptions([],[],returning).bends.get(passage[2].from),.5);
}
{
  // A split between two neighbours, with only the northern side involved.
  const w=11,n=w*w,old=new Uint8Array(n),next=new Uint8Array(n),cost=new Uint8Array(n);
  const at=(x,y)=>y*w+x;
  for(let y=1;y<10;y++)for(let x=1;x<10;x++){
    const i=at(x,y);
    old[i]=y===1?1:y===9?2:3;
    next[i]=y>1&&y<9&&x>1&&x<9?4:old[i];
    if(y===4&&x!==3)cost[i]=18;
  }
  const front=motion.arrivalTimes(w,old,next,cost,[1]);
  assert.ok(front[at(5,2)]<front[at(5,5)]&&front[at(5,5)]<front[at(5,8)]);
  assert.ok(front[at(3,5)]<front[at(7,5)],'The valley opens before the ridge');
  assert.equal(front[at(1,4)],Infinity,'Retained land is outside the front');
  const retreat=motion.arrivalTimes(w,old,new Uint8Array(next.map(v=>v===4?0:v)),cost,[1]);
  assert.equal(retreat[at(5,5)],front[at(5,5)]);
  for(let x=2;x<=8;x++)old[at(x,1)]=next[at(x,1)]=4;
  const expansion=motion.arrivalTimes(w,old,next,cost);
  assert.ok(expansion[at(5,2)]<expansion[at(5,7)],'Advance starts on the existing frontier');
}
assert.equal(motion.between(null,{id:'initial'}),null,'First render must not start an empty transition');
assert.equal(motion.between({id:'initial'},{id:'initial'}),null);
assert.equal(motion.between({id:'other'},{id:'next',transition}),null,'Jumping over an intermediate node is not a historical transition');
assert.equal(motion.between({id:'old'},{id:'next',transition}).reverse,false);
assert.equal(motion.between({id:'next',transition},{id:'old'}).reverse,true);
const prehistoric=live.checkpoints[0],firstEra=live.checkpoints[1];
assert.equal(firstEra.era,1);
assert.equal(motion.between(prehistoric,firstEra).transition.kind,'migration');
assert.equal(motion.between(firstEra,prehistoric).reverse,true);
assert.equal(motion.between(prehistoric,live.checkpoints[2]),null,'Migration only joins prehistory and the first era');
assert.ok(firstEra.transition.splits.every(s=>Number.isInteger(s.ring)&&s.at.length===2&&s.at.every(n=>n>=0&&n<=1)));
const {phases,migrationLimiter}=require('../../source/js/map-migration');
const migrationMesh=require('../lib/atlas-mesh');
const plates=firstEra.transition.plates;
const mesh=migrationMesh(plates,live.geometry.viewBox);
assert.ok(mesh.vertices.some(([x,y,u,v,dx,dy])=>Math.hypot(dx,dy)>50&&Math.hypot(u-dx-x,v-dy-y)>50));
assert.throws(()=>migrationMesh({...plates,duplicate:plates.north},live.geometry.viewBox),/重合/);
assert.deepEqual(phases(0),{shape:0,shift:0,labels:0});
assert.deepEqual(phases(1),{shape:1,shift:1,labels:1});
assert.ok(phases(.3).shape>0&&phases(.3).shape<1&&phases(.3).shift===0);
assert.ok(phases(.8).shape===1&&phases(.8).shift>0&&phases(.8).shift<1);
for(let i=0;i<=100;i++){
 const forward=phases(i/100),back=phases(1-i/100,true);
 assert.ok(!forward.shift||forward.shape===1,'Translation must follow deformation');
 assert.ok(!forward.labels||forward.shift===1,'Do not pin labels onto moving land');
 for(const key of Object.keys(forward))assert.ok(Math.abs(forward[key]-back[key])<1e-12);
}
for(const reverse of [true,false])for(const scale of [.7,2.2,5]){
 const limit=migrationLimiter(mesh,scale,reverse);
 let t=0;
 for(const goal of [.95,.17,1,0]){
  for(let frame=0;t!==goal;frame++){
   assert.ok(frame<300,'The slider must reach the requested position');
   const next=limit(t,motion.followFrame(t,goal,120,true));
   const a=phases(t,reverse),b=phases(next,reverse);
   assert.ok(Math.abs(a.labels-b.labels)<=.14,'First epoch captions must not flash at the endpoint');
   for(const [x,y,u,v,dx,dy] of mesh.vertices){
    const delta=(start,end,offset)=>(end-offset-start)*(b.shape-a.shape)+offset*(b.shift-a.shift);
    assert.ok(scale*Math.hypot(delta(x,u,dx),delta(y,v,dy))<=12.00001,'A long frame skipped a coast position');
   }
   t=next;
  }
  assert.equal(limit(t,t),t);
 }
}
assert.equal(motion.travelDuration(0,50,'atlas-migration'),4200);
console.log('Animation routing: initial load, skipped nodes and reverse playback pass.');

const independentCity={...cityCountry,map_cities:[{...cityCountry.map_cities[0],event:undefined,region_required:false,periods:[{event:'old',until:'end'},{event:'new',name:'新城名'}]}]};
const cityPeriods=buildWorldMap({geometry:cityGeometry,countries:[independentCity],events});
assert.equal(cityPeriods.checkpoints[0].cities.length,1);
assert.equal(cityPeriods.checkpoints[1].cities.length,0,'City period end is exclusive');
assert.equal(cityPeriods.checkpoints[2].cities[0].name,'新城名','City survives absent country polygon only when explicitly declared');
assert.throws(()=>buildWorldMap({geometry:cityGeometry,countries:[{...independentCity,map_cities:[{...independentCity.map_cities[0],periods:[{event:'old'},{event:'old'}]}]}],events}),/城市时期重叠/);
assert.throws(()=>buildWorldMap({geometry:cityGeometry,countries:[{...independentCity,map_cities:[{...independentCity.map_cities[0],periods:[{event:'old',until:'new'}]}]}],events}),/城市时期/);
const annotationsCountry={...countries[0],map_annotations:[{name:'旧国名',point:'city',event:'old',until:'end'}]};
const annotationPeriods=buildWorldMap({geometry:cityGeometry,countries:[annotationsCountry],events});
assert.equal(annotationPeriods.checkpoints[0].annotations.length,1);
assert.equal(annotationPeriods.checkpoints[1].annotations.length,0);
assert.ok(at('event-history-human-ascendancy').cities.some(c=>c.id==='moon-city'));
assert.ok(at('event-history-twenty-years-war').regions.some(a=>a.title==='神弃之地'));
assert.ok(at('event-history-tudor-ascension').cities.some(c=>c.id==='fourth-trier'));
assert.equal(at('event-0012').cities.find(c=>c.id==='fourth-trier').name,'地下旧特里尔');
assert.ok(!at('event-0012').cities.some(c=>c.id==='trier'),'Modern Trier must not leak into fourth epoch');
console.log('Historical labels: city survival, renamed ruins, annotation expiry and organization sources pass.');

assert.equal(motion.between({id:'era2',era:2},{id:'era3',era:3}).transition.kind,'presentation','An epoch change blends presentation without inventing territorial motion');
assert.equal(motion.between({id:'same',era:2},{id:'same',era:2}),null);
assert.ok(at('event-0012').annotations.filter(a=>a.outline).length===3,'Fallen empires retain their former boundary outlines');
assert.ok(at('event-0012').annotations.filter(a=>a.outline).every(a=>a.outlinePaths.length>0));


// Southern inferred territories must tessellate the continent, sharing each
// interior arc in reverse, with labels inside their own regions in all variants.
const southernShapes=['south-highland','south-paz','south-hagati','south-balam'];
for(const raw of [currentGeometry,currentGeometry.variants.prewar,currentGeometry.variants['before-island']]){
 const coast=new Set(raw.shapes.south.rings.flat().map(Math.abs)),owners=new Map();
 for(const id of southernShapes){
  assert.ok(inShape(raw.shapes[id].label,id,raw),'Southern label outside '+id);
  for(const ref of raw.shapes[id].rings.flat()){const id=Math.abs(ref);if(!owners.has(id))owners.set(id,[]);owners.get(id).push(Math.sign(ref));}
 }
 for(const id of coast)assert.equal(owners.get(id)?.length,1,'Southern coastline must have one territory');
 for(const [id,signs] of owners)if(!coast.has(id)){assert.equal(signs.length,2,'Missing adjacent southern territory');assert.equal(signs[0]+signs[1],0,'Southern shared border must reverse exactly');}
}
for(const c of live.checkpoints.filter(c=>c.era===5)){
 assert.equal(c.regions.filter(r=>southernShapes.includes(r.shape)).length,4,'Missing southern territory at '+c.id);
 assert.ok(c.regions.filter(r=>southernShapes.includes(r.shape)).every(r=>r.certainty==='inferred'));
}
assert.ok(!at('event-history-joint-empire').regions.some(r=>southernShapes.includes(r.shape)),'Later southern kingdoms must not leak into the unified empire');
console.log('Southern inferred territories: shared borders, coast coverage, labels and historical isolation pass.');

const frameClock={elapsed:0,last:null};
assert.equal(motion.advanceFrame(frameClock,1000,2800),0);
assert.equal(motion.advanceFrame(frameClock,1016,2800),16/2800);
assert.equal(motion.advanceFrame(frameClock,11016,2800),66/2800,'A ten-second stall must not skip to the final map');
frameClock.last=null;
assert.equal(motion.advanceFrame(frameClock,21016,2800),66/2800,'Resuming a hidden tab must not consume animation time');
assert.equal(motion.advanceFrame({elapsed:2790,last:0},16,2800),1,'Displayed frame budget reaches the exact endpoint');
console.log('Animation clock: long frames and background suspension do not force completion.');

assert.ok(!at('event-history-ancient-alliances').annotations.some(a=>a.name==='白银之国'),'Giant rule alone does not date Silver Kingdom to the early ancient-alliance checkpoint');
assert.ok(at('event-history-human-ascendancy').annotations.some(a=>a.name==='白银之国'),'Keep the attested kingdom before the Cataclysm');

assert.equal(at('event-history-primordial-divides').barriers.length,0,'Do not put the later seal at the beginning of the First Epoch');
assert.equal(at('event-history-pillars').barriers.length,1,'The First Epoch sealing checkpoint must expose the barrier');
for(const c of live.checkpoints.filter(c=>c.era>=2))assert.equal(c.barriers.length,1,'Western seal missing at '+c.id);
const ancientCheckpoint=at('event-history-ancient-alliances');
assert.equal(ancientCheckpoint.regions.length,8,'Restore all eight inferred ancient powers');
assert.ok(ancientCheckpoint.regions.every(r=>r.certainty==='inferred'));
const ancientMasks=referenceLayout.historicalLayouts.ancient.partitions['old-world'];
assert.deepEqual(Object.entries(ancientMasks).filter(([,polygons])=>!polygons.length).map(([name])=>name),['ancient-unassigned'],'Unassigned land must never default to an ancient faction');
for(const region of ancientCheckpoint.regions)assert.ok(ancientMasks[region.shape].length,'Every faction needs a bounded candidate polygon');
assert.ok(currentGeometry.variants.ancient.shapes['ancient-unassigned']);
assert.ok(!ancientCheckpoint.regions.some(r=>r.shape==='ancient-unassigned'));
const ancientRaw=currentGeometry.variants.ancient;
// The seaward extent of a territory is clipped by the shared land mask,
// not by a second hand-drawn line parallel to the shore.
for(const [id,box] of [['ancient-giant',[950,245,1010,290]],['ancient-blood',[1000,298,1080,335]],['ancient-mutant',[1230,360,1460,500]]]){
 let checked=0;
 for(let x=box[0];x<box[2];x+=3)for(let y=box[1];y<box[3];y+=3){
  const p=[x,y];
  if(!inShape(p,'old-world',ancientRaw)||inPolygon(p,referenceLayout.barrierShapes['western-seal'].polygon))continue;
  checked++;
  assert.ok(inShape(p,id,ancientRaw),'Unassigned coastal strip: '+id+' '+p);
 }
 assert.ok(checked>0,'Coast coverage check needs land samples');
}

// Land powers need a dominant connected core; remote large fragments require
// evidence rather than being accepted merely because every polygon is valid.
function ringArea(ring,raw){
 const p=ring.flatMap(ref=>{const a=raw.arcs[Math.abs(ref)-1].points;return ref>0?a:a.slice().reverse();});
 return Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0)/2);
}
for(const id of ['ancient-giant','ancient-blood','ancient-mutant','ancient-phoenix']){
 const areas=ancientRaw.shapes[id].rings.map(r=>ringArea(r,ancientRaw));
 assert.ok(Math.max(...areas)/areas.reduce((a,b)=>a+b,0)>.95,'Unsupported distant territory in '+id);
}
assert.ok(!inShape([873,209],'ancient-blood',ancientRaw),'Do not restore the unsupported overseas blood territory');
assert.ok(!inShape([1150,354],'ancient-phoenix',ancientRaw),'Do not restore the isolated northern phoenix territory');

for(const point of ['silver-city','giant-court','nost'])assert.ok(inShape(currentGeometry.points[point],'ancient-giant',ancientRaw),'Giant anchors must remain on the giant side: '+point);
assert.ok(!inShape(currentGeometry.points.nost,'ancient-wolf',ancientRaw),'Nost is a giant city near the wolf realm, not a wolf possession');
assert.ok(inShape([700,170],'ancient-elf',ancientRaw),'Keep the inferred Sonia island foothold when merging continental rings');
assert.ok(ancientRaw.shapes['ancient-elf'].rings.some(ring=>ring.some(ref=>ancientRaw.arcs[Math.abs(ref)-1].points.some(p=>p[0]>775))),'Keep the eastern littoral as well as the overseas island');
assert.ok(inShape([1450,583],'ancient-devil',ancientRaw),'Abyss core follows the Australian landmass');
assert.ok(!inShape([1305,440],'ancient-devil',ancientRaw),'Do not retain the arbitrary southeast mainland devil territory');
assert.ok(inShape([980,555],'eastern-open'),'The southern eastern landmass must inherit its ancient territories');
assert.ok(inShape([980,555],'ancient-phoenix',ancientRaw),'Do not leave the southern landmass without inferred history');
assert.ok(!inShape([1540,625],'old-world'),'The Abyss interior must no longer retain the unmodified Australian land silhouette');
assert.ok(!inShape([1540,625],'eastern-open'),'The Abyss is not the Forsaken Land');
assert.ok(!inShape([1560,130],'eastern-open'),'Restore the previous Western seal footprint');
const giantArcs=new Set(ancientRaw.shapes['ancient-giant'].rings.flat().map(Math.abs));
assert.ok(ancientRaw.shapes['ancient-wolf'].rings.flat().some(r=>giantArcs.has(Math.abs(r))),'Giant and wolf realms must share a border');

const sealed=referenceLayout.barrierShapes['western-seal'].polygon;
for(const region of ancientCheckpoint.regions){
 const raw=currentGeometry.variants.ancient;
 assert.ok(inShape(raw.shapes[region.shape].label,region.shape,raw),'Ancient label must lie within territory: '+region.shape);
 const vertices=raw.shapes[region.shape].rings.flat().flatMap(ref=>raw.arcs[Math.abs(ref)-1].points);
 assert.ok(!vertices.some(p=>inPolygon([p[0]+8,p[1]],sealed)&&inPolygon([p[0]-8,p[1]],sealed)&&inPolygon([p[0],p[1]+8],sealed)&&inPolygon([p[0],p[1]-8],sealed)),'Ancient polity must not cross the Western seal');
}
assert.ok(at('event-history-human-ascendancy').regions.some(r=>r.shape==='eastern-open'),'Solar rule must inherit the unsealed eastern territory');
// Test geographical continuity, not just the presence of a successor's name.
const solarShapes=at('event-history-human-ascendancy').regions.map(r=>r.shape);
for(const region of ancientCheckpoint.regions.filter(r=>r.shape!=='ancient-devil')){
 let sampled=0;
 for(let x=650;x<1774;x+=12)for(let y=40;y<742;y+=12){
  const p=[x,y];
  if(![[0,0],[-4,0],[4,0],[0,-4],[0,4]].every(([dx,dy])=>inShape([x+dx,y+dy],region.shape,ancientRaw)))continue;
  sampled++;
  assert.ok(solarShapes.some(id=>inShape(p,id)),'Conquered territory lost at the epoch change: '+region.shape+' '+p);
 }
 assert.ok(sampled>0,'Continuity check must sample '+region.shape);
}
assert.ok(!solarShapes.some(id=>inShape([1450,583],id)),'Retreat into the Abyss is not conquest of the Abyss itself');

for(const c of live.checkpoints.filter(c=>c.era>=3))assert.ok(c.regions.some(r=>r.shape==='eastern-open'),'Eastern territory must persist after the Cataclysm: '+c.id);
for(const id of ['event-0138','event-0012','event-0104'])assert.ok(at(id).regions.length>=3,'A fallen ruler must not empty the world map');
assert.throws(()=>buildWorldMap({geometry,countries:[{...countries[0],map_placements:[{...countries[0].map_placements[0],certainty:'guess'}]}],events}),/确定性/);
console.log('Ancient inference: eight powers, seal exclusion, labels and successor geography pass.');

// Only explicitly sourced adjacent events may animate, in either direction.
for(let i=1;i<live.checkpoints.length;i++){
 const before=live.checkpoints[i-1],after=live.checkpoints[i];
 for(const [from,to] of [[before,after],[after,before]]){
  const change=motion.between(from,to);
  if(after.transition){assert.ok(change);assert.equal(change.transition.kind,after.transition.kind);}
  else {assert.equal(change.transition.kind,'presentation');assert.equal(change.transition.before,undefined);assert.equal(change.transition.after,undefined);}
 }
}
assert.equal(at('event-0012').transition,undefined,'Changing imperial names to former territory does not move borders');
console.log('Historical animation gates: sourced adjacent events only.');

const compact=motion.compactCheckpoints(live.checkpoints);
assert.equal(compact.length,16,'Only the identical 642/738 map states should merge');
assert.equal(compact.find(c=>c.id==='event-history-sonia-cession').mergedThrough.id,'event-history-broken-oath-war');
assert.equal(compact.find(c=>c.id==='event-history-highland-independence').transition.from,'event-history-sonia-cession','Merged snapshots must preserve the following sourced transition');
assert.equal(live.checkpoints.length,17,'Compaction must not modify historical events');
for(let i=1;i<compact.length;i++){
 assert.ok(motion.between(compact[i-1],compact[i]));
 assert.ok(motion.between(compact[i],compact[i-1]));
}
assert.deepEqual([...new Set(compact.map(c=>c.era))],[0,1,2,3,4,5]);
console.log('Single timeline: identical snapshots compact without losing epochs, dates or transition routing.');

const transport=require('../../source/js/map-data');
const packed=transport.encode(live),decoded=transport.decode(JSON.parse(JSON.stringify(packed)));
assert.ok(packed.records.every(record=>!('outlinePaths' in record)),'Historical outlines must reuse the geometry pool');
const lazyTransport=JSON.parse(JSON.stringify(packed));
lazyTransport.basemaps.earth.arcs[0]=-1;
const lazyDecoded=transport.decode(lazyTransport);
assert.equal(lazyDecoded.variants.imperial,lazyDecoded.variants.imperial,'Compile each historical geometry just once');
assert.throws(()=>lazyDecoded.basemaps.earth,/arc reference/,'Compile unused basemaps only on demand');
assert.deepEqual(decoded.checkpoints,JSON.parse(JSON.stringify(live.checkpoints)),'Shared records must preserve all historical facts and qualifiers');
for(const [key,original] of Object.entries({base:live.geometry,...live.variants,...live.basemaps})){
 const restored=key==='base'?decoded.geometry:decoded.variants[key]||decoded.basemaps[key];
 assert.deepEqual(restored.viewBox,original.viewBox);
 assert.deepEqual(restored.coasts,original.coasts);
 for(const id of Object.keys(original.shapes)){
  assert.equal(restored.shapes[id].path,original.shapes[id].path,'Shared compiler changed geometry '+key+'/'+id);
  assert.deepEqual(restored.shapes[id].arcIds,original.shapes[id].arcIds);
 }
}
assert.equal(new Set(packed.arcs.map(a=>JSON.stringify(a))).size,packed.arcs.length,'Boundary pool must contain no duplicates');
assert.equal(new Set(packed.records.map(a=>JSON.stringify(a))).size,packed.records.length,'Record pool must contain no duplicates');
assert.ok(JSON.stringify(packed).length<JSON.stringify(live).length*.3,'Transport must remove the repeated compiled geometry');
const badTransport=JSON.parse(JSON.stringify(packed));badTransport.geometry.arcs[0]=-1;
assert.throws(()=>transport.decode(badTransport),/arc reference/);
console.log('Shared payload: exact geometry round-trip, historical records and deduplicated pools pass.');

// Catastrophe geography must not leak backward through the shared base map.
assert.ok(!live.geometry.labels.some(l=>l.key==='map_berserk'));
const pale=live.checkpoints.findIndex(c=>c.id==='event-0104'),cataclysm=live.checkpoints.findIndex(c=>c.id==='event-0138');
for(const [i,c] of live.checkpoints.entries()){
 assert.equal(c.geography.some(g=>g.id==='berserk-sea'),i>=pale,'Raging Sea chronology: '+c.id);
 assert.equal(c.geography.some(g=>g.id==='divine-battle-sea'),i>=cataclysm,'Divine battlefield chronology: '+c.id);
}
assert.ok(live.checkpoints.filter(c=>c.era===5).every(c=>c.cities.some(city=>city.id==='fourth-trier'&&city.name==='地下旧特里尔')));
console.log('Catastrophe geography: separate Third/Fourth Epoch onset and buried Trier survival pass.');

const axis=motion.timelineLayout(compact);
assert.deepEqual(motion.yearRange({era:2,label:'564—566年'}),[564,566]);
assert.equal(motion.yearRange({era:0}),null);
assert.deepEqual(motion.yearRange(compact.find(c=>c.id==='event-history-sonia-cession')),[642,738],
 'A merged tick shows its first year while layout retains the full span');
assert.equal(motion.between(prehistoric,compact.at(-1),firstEra.transition).reverse,false);
assert.equal(motion.between(compact.at(-1),prehistoric,firstEra.transition).reverse,true);
assert.equal(axis.positions[0],0);
assert.equal(axis.positions.at(-1),1000);
assert.ok(axis.positions.every((p,i)=>!i||p>axis.positions[i-1]),'Timeline stops remain ordered and distinct');
assert.ok(Math.abs(axis.bands.reduce((sum,b)=>sum+b.width,0)-1000)<1e-8);
assert.ok(new Set(axis.bands.map(b=>b.width)).size>2,'Epoch widths reflect available year spans');
const sampleAxis=motion.timelineLayout([0,10,110,111].map((y,i)=>({id:String(i),era:5,date:String(y)})));
assert.ok(sampleAxis.positions[2]-sampleAxis.positions[1]>sampleAxis.positions[3]-sampleAxis.positions[2],'Long intervals get more space than nearby dates');
assert.ok(motion.travelDuration(0,800,'scene')>motion.travelDuration(0,50,'scene'));
assert.equal(motion.travelDuration(0,50,'migration'),2800,'Coast deformation retains its two-stage timing');
assert.deepEqual(motion.timelineLayout([]),{positions:[],bands:[]});
assert.ok(motion.timelineLayout([{era:0},{era:1}]).positions.every(Number.isFinite),'Unknown dates never manufacture years or NaN positions');
console.log('Timeline: duration-weighted bands, ordered stops, unknown years and synchronized travel timing pass.');

const geometryFor=c=>c.basemap?live.basemaps[c.basemap]:(live.variants[c.geometryVariant]||live.geometry);
const beforeIndependence=at('event-history-broken-oath-war'),afterIndependence=at('event-history-highland-independence');
assert.deepEqual(afterIndependence.transition.origins,['north-west','north-east']);
const expansion=motion.territorialChanges(beforeIndependence,afterIndependence,geometryFor(beforeIndependence),geometryFor(afterIndependence));
for(const shape of ['north-south','north-lenburg','north-masik','north-segar'])assert.ok(expansion.entering.includes(shape));
assert.ok(expansion.leaving.includes('prewar-feynapotter'));
const contraction=motion.territorialChanges(afterIndependence,beforeIndependence,geometryFor(afterIndependence),geometryFor(beforeIndependence));
assert.deepEqual(contraction.entering,expansion.leaving);
assert.deepEqual(contraction.leaving,expansion.entering);
assert.deepEqual(motion.territorialChanges(afterIndependence,afterIndependence,geometryFor(afterIndependence),geometryFor(afterIndependence)),{entering:[],leaving:[]});
console.log('Territorial motion: independence reveals successor regions, reverses contraction and leaves identical territories stable.');

const {visibleAnnotations}=require('../../source/js/map-data');
for(const id of ['event-0012','event-0104']){
 const c=at(id),original=JSON.stringify(c.annotations),annotations=visibleAnnotations(c);
 for(const name of ['图铎帝国旧境','所罗门帝国旧境','特伦索斯特帝国旧境']){
  assert.equal(c.regions.filter(r=>r.title===name).length+annotations.filter(a=>a.name===name).length,1,'Former empire name must render once: '+id+' '+name);
 }
 assert.equal(JSON.stringify(c.annotations),original,'Source annotations must not be deleted');
 assert.equal(visibleAnnotations({...c,regions:[]}).length,c.annotations.length,'Unfilled former territories retain their labels');
 const unrelated={...c.annotations[0],sourcePath:'another-entry.md'};
 assert.ok(visibleAnnotations({...c,annotations:[unrelated]}).includes(unrelated),'Same name belonging to another entry is not discarded');
}
console.log('Map labels: former-territory fills suppress duplicate annotations without deleting sources or unrelated labels.');

const {selectLabels}=require('../../source/js/map-data');
const continent={name:'北大陆',layer:'regions',at:[100,100],size:15};
const river={name:'河流',layer:'terrain',at:[100,100],size:11};
const realm={name:'帝国',layer:'countries',at:[100,100],size:15};
const sparse={atlas:{labels:[continent,river]}},dense={atlas:{labels:[continent,river,realm]}};
const common=transport.overviewPositions([sparse,dense],.8);
assert.deepEqual(common,transport.overviewPositions([dense,sparse],.8),'A shared position cannot depend on traversal order');
assert.deepEqual([...common.keys()],['北大陆'],'Keep short-lived terrain names at their authored positions');
assert.notDeepEqual(common.get('北大陆'),realm.at);
assert.deepEqual(transport.overviewPositions([sparse],.8).get('北大陆'),[100,100],'Keep the original anchor if there is room');
const ridge={name:'山脉',layer:'terrain',at:[120,120],size:11};
const portCaption={name:'港口',layer:'cities',point:[120,106],at:[120,116],size:10};
const island={name:'海岛',layer:'regions',at:[200,130],size:11};
const coast={atlas:{labels:[ridge,portCaption,island]}};
const war={atlas:{labels:[ridge,portCaption,island,{name:'北进',layer:'countries',at:[120,120],size:11}],
 routes:[{name:'渡海',at:[200,130]}]}};
const positions=transport.overviewPositions([coast,war,coast],1);
assert.deepEqual(positions.get('山脉'),ridge.at,'Move the temporary note before moving the mountains');
assert.notDeepEqual(positions.get('北进'),ridge.at);
assert.notDeepEqual(positions.get('渡海'),island.at);
assert.ok(!positions.has('海岛')&&!positions.has('港口'),'Pins and port captions keep their own anchor');
const moved={atlas:{labels:[{...ridge,at:[220,222]}]}};
assert.ok(!transport.overviewPositions([coast,moved,moved],1).has('山脉'),'A real terrain change must retain both positions');
{
 const temporary={...realm,at:[120,139]};
 const frames=[[ridge],[ridge,temporary],[ridge]];
 const plan=transport.captionLayout(frames,new Map(),1,false,{left:0,right:300},(name,em)=>[name.length*em,1.4*em]);
 for(const scene of plan){
  const {visible,dx,dy}=scene.get(ridge.name);
  assert.deepEqual([visible,dx,dy],[true,0,0],'A temporary country must not hide or shift the ridge');
 }
 const country=plan[1].get(temporary.name);
 assert.ok(country.visible&&!transport.captionOverlap(country,plan[1].get(ridge.name)));
 assert.ok(!plan[0].has(temporary.name)&&!plan[2].has(temporary.name),'A real single-period name must stay confined to its own date');
 assert.deepEqual(temporary.at,[120,139],'Displacing text must not rewrite source positions');
}
const box=(left,top,right,bottom)=>({left,top,right,bottom});
const collision=[{index:0,priority:3,box:box(0,0,60,20)},{index:1,priority:1,box:box(10,5,80,25)},{index:2,priority:1,box:box(100,0,160,20)}];
assert.deepEqual(selectLabels(collision),[1,2],'Country names take precedence over colliding continental labels');
const seamOffsets=new Map();
const seamLabel={index:0,priority:1,area:true,box:{...box(-2,0,38,20),width:40,height:20}};
assert.deepEqual(selectLabels([seamLabel],3,seamOffsets,{left:0,right:100}),[0]);
assert.deepEqual(seamOffsets.get(0),[6,0],'Keep captions clear of the neighbouring world copy');
assert.deepEqual(selectLabels([{...seamLabel,area:false}],3,seamOffsets,{left:0,right:100}),[],'Never show half a fixed caption at the seam');
for(const list of [[0,1],[1,0]]){
 const rivals=list.map((id,index)=>({index,priority:1,box:box(0,0,40,20),key:['B','A'][id],frequency:[30,3][id]}));
 assert.deepEqual(selectLabels(rivals),[list.indexOf(0)],'Prefer recurring names regardless of export order');
 assert.deepEqual(selectLabels(rivals.map(r=>({...r,frequency:1}))),[list.indexOf(1)],'Ties use a stable name');
}
const capitalOffsets=new Map();
const capitalLabel={index:3,priority:2,point:{x:40,y:30},box:{...box(25,10,55,20),width:30,height:10}};
assert.deepEqual(selectLabels([collision[1],capitalLabel],6,capitalOffsets),[1,3]);
assert.deepEqual(capitalOffsets.get(3),[0,28],'A covered capital can move its label below a fixed city point');
assert.deepEqual(selectLabels([{...collision[0],priority:0},...collision.slice(1)]),[0,2],'Focused labels remain accessible');
assert.deepEqual(selectLabels([{index:0,priority:1,box:box(0,0,30,10)},{index:1,priority:1,box:box(100,0,130,10)}]),[0,1],'Separated same-name territories can retain both labels');
for(let frame=0;frame<=60;frame++){
 const moving=[{index:0,priority:1,box:box(frame,0,frame+30,10)},{index:1,priority:2,box:box(40,0,70,10)}];
 const kept=selectLabels(moving);
 if(frame<73&&frame+33>40)assert.equal(kept.length,1,'Moving labels cannot overlap at frame '+frame);
}
console.log('Shared label layout: country priority, focus, distinct places and every sampled moving frame pass.');

const {cityHit,interactionLevel,zoomPercent}=transport;
for(const [zoom,percent,level] of [[1,100,0],[1.4999,149,0],[1.5,150,1],[1.8999,189,1],
  [1.9,190,2],[5,500,2],[1.736,173,1],[1.25,125,0]]){
  assert.equal(zoomPercent(zoom),percent);
  assert.equal(interactionLevel(zoom),level);
}
console.log('Zoom thresholds: fitted view, continuous zoom, exact boundaries and zooming back out pass.');
const nearbyCities=[{at:[10,0]},{at:[16,0]},{at:[16,0]}];
const [capital,port]=nearbyCities;
assert.equal(cityHit(nearbyCities,[14,0],100,1,capital),capital,'A small midpoint wobble must keep the active city');
assert.equal(cityHit(nearbyCities,[16,0],100,1,capital),port,'Moving deliberately to the adjacent city must work');
assert.equal(cityHit(nearbyCities,[16,0],100,1,nearbyCities[2]),nearbyCities[2],'A manually chosen co-located city stays selected');
assert.equal(cityHit(nearbyCities,[14,0],100,1,null,true),port,'Tap the nearest city, regardless of record order');
assert.equal(cityHit(nearbyCities,[10,11],100,2),null);
assert.equal(cityHit(nearbyCities,[10,11],100,2,null,true),capital,'A touch target has a 22 CSS pixel radius at any zoom');
assert.equal(cityHit(nearbyCities,[10,12],100,2,null,true),null);
assert.equal(cityHit(nearbyCities,[99,0],100,1),capital,'The nearest marker may belong to the adjacent world copy');
assert.equal(cityHit(nearbyCities,[310,0],100,3),capital);
console.log('City picking: adjacent points, repeated worlds, co-located places and scaled touch radii pass.');

assert.deepEqual(motion.territorialChanges(afterIndependence,{...afterIndependence,regions:afterIndependence.regions.map(r=>({...r,title:r.title+'旧境',colors:{fill:'red'},certainty:'inferred'}))},geometryFor(afterIndependence),geometryFor(afterIndependence)),{entering:[],leaving:[]},'Names, palettes and certainty do not change territory');

// Projection closure remains available for fill, but is never painted as coast.
const framed=compileGeometry({version:2,viewBox:[0,0,100,100],smoothing:'none',curveTension:0,arcs:[{points:[[0,20],[0,100],[100,100],[100,20],[60,25],[0,20]]}],shapes:{land:{rings:[[1]],label:[50,60]}}});
assert.ok(framed.arcs[0].path.includes('100 100'));
assert.ok(!framed.arcs[0].strokePath.includes('100 100'),'Map frame is not a coastline');
assert.ok(framed.arcs[0].strokePath.includes('60 25'),'Real coastal sections remain visible');
assert.ok(packed.arcs.every(a=>!('strokePath' in a)),'Derived coast strokes must not be serialized as another geometry source');

// Source-era labels must not masquerade as names attested in earlier epochs.
assert.equal(at('event-history-human-ascendancy').landforms.find(f=>f.geometry==='antares').name,'北方背脊山脉');
assert.equal(at('event-0002').landforms.find(f=>f.geometry==='antares').name,'安塔尔斯山脉');
assert.equal(at('event-history-ancient-alliances').landforms.find(f=>f.geometry==='tussock').name,'河流');
assert.ok(!at('event-history-human-ascendancy').cities.some(c=>c.id==='silver-city'),'Do not project the post-cataclysm refuge back into the Sun God era');
assert.ok(at('event-0138').cities.some(c=>c.id==='silver-city'));
for(const era_names of [[],null,{'6':'山'},{'3':''}])assert.throws(()=>buildWorldMap({geometry:terrainGeometry,countries:[{...terrainCountry,map_landforms:[{...terrainCountry.map_landforms[0],era_names}]}],events}),/无效地形时期名称/);
// A shared coastal island must not be split by the abyss mask's bounding box.
for(let x=1378;x<1440;x+=3)for(let y=505;y<550;y+=3){
 const p=[x,y];if(!inShape(p,'old-world',ancientRaw))continue;
 assert.ok(inShape(p,'ancient-devil',ancientRaw),'Artificial boundary across abyss island: '+p);
}
// The southern coastal horn belongs to the adjacent phoenix core, not a mutant enclave.
for(let x=1115;x<1180;x+=3)for(let y=478;y<505;y+=3){
 const p=[x,y];if(!inShape(p,'old-world',ancientRaw))continue;
 assert.ok(!inShape(p,'ancient-mutant',ancientRaw),'Mutant coastal enclave: '+p);
}

// The northern succession must include the first empire before the joint empire.
const firstEmpire=at('event-history-solomon-first-empire');
assert.equal(firstEmpire.regions.find(r=>r.shape==='north').title,'所罗门第一帝国');
assert.equal(at('event-history-joint-empire').regions.find(r=>r.shape==='north').title,'图铎-特伦索斯特联合帝国');
assert.ok(firstEmpire.regions.some(r=>r.title==='神弃之地'));
assert.ok(firstEmpire.regions.every(r=>r.title!=='所罗门第一帝国'||r.shape==='north'));
assert.ok(live.checkpoints.indexOf(firstEmpire)<live.checkpoints.indexOf(at('event-history-joint-empire')));

// Fourth-Epoch territories preserve the attested city anchors and shared coverage.
const imperialRaw=currentGeometry.variants.imperial;
for(const [point,owner] of [['trier','imperial-tudor'],['backlund','imperial-trunsoest']]){
 assert.ok(inShape(currentGeometry.points[point],owner,imperialRaw),'Fourth-Epoch city outside its candidate realm: '+point);
}
const imperialOwners=['imperial-solomon','imperial-tudor','imperial-trunsoest'];
for(const owner of imperialOwners){
 assert.ok(inShape(imperialRaw.shapes[owner].label,owner,imperialRaw),'Imperial label must remain inside its territory: '+owner);
}
for(let x=100;x<750;x+=9)for(let y=65;y<390;y+=9){
 const p=[x,y];if(!inShape(p,'north',imperialRaw))continue;
 assert.equal(imperialOwners.filter(owner=>inShape(p,owner,imperialRaw)).length,1,'Fourth-Epoch gap/overlap: '+p);
}
// A later epoch must not expand the Forsaken Land into the excluded Abyss.
for(const [variant,raw] of Object.entries(currentGeometry.variants)){
 if(raw.shapes['eastern-open'])assert.ok(!inShape([1450,583],'eastern-open',raw),'Abyss claimed by eastern fallback: '+variant);
}
// The offshore northern island belongs to one candidate polity, not a cut mask.
for(let x=665;x<745;x+=4)for(let y=135;y<285;y+=4){
 const p=[x,y];if(!inShape(p,'north',imperialRaw))continue;
 assert.ok(inShape(p,'imperial-solomon',imperialRaw),'Offshore island split by a mask: '+p);
}
