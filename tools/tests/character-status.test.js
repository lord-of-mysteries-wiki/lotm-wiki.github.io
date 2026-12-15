'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {ordinaryStatus}=require('../lib/character-status');

test('ordinary summary distinguishes confirmed, inferred, historical and planned states',()=>{
 assert.equal(ordinaryStatus({}),undefined);
 assert.equal(ordinaryStatus({ordinary_in_cited_period:true}),'confirmed');
 assert.equal(ordinaryStatus({ordinary_in_cited_period:'inferred'}),'inferred');
 assert.throws(()=>ordinaryStatus({ordinary_in_cited_period:'yes'}),/标记无效/);
 const profile=graph=>({ordinary_in_cited_period:true,graph_profile:graph});
 assert.equal(ordinaryStatus(profile({progression:[{pathway:'占卜家',sequence:'序列9'}]})),undefined);
 assert.equal(ordinaryStatus(profile({progression:[{scopeLabel:'非凡者身份',sequence:'途径与序列不详'}]})),undefined);
 assert.equal(ordinaryStatus(profile({progression:[{relation:'context',scopeLabel:'污染后的状态',sequence:'异变'}]})),undefined);
 assert.equal(ordinaryStatus(profile({classificationEvidence:[{kind:'pathway',value:'猎人'}]})),undefined);
 assert.equal(ordinaryStatus(profile({progression:[{scopeLabel:'计划中的途径',candidatePathways:['药师'],sequence:'寻找材料'}]})),'confirmed');
 assert.equal(ordinaryStatus(profile({progression:[{relation:'ability',pathway:'仲裁人',sequence:'书中虚假力量'}]})),'confirmed');
});

test('ordinary people have no pathway hub or pathway colour, including unfulfilled plans',()=>{
 const script=fs.readFileSync('source/relationships/graph.js','utf8');
 const single=name=>script.match(new RegExp('^function '+name+'\\(.+$','m'))[0];
 const context={pathwayStyles:new WeakMap(),pathwayFromSequence:{}};
 vm.createContext(context);
 vm.runInContext([
  script.match(/^const pathwayNames=.+$/m)[0],
  single('pathways'),single('pathwayStatus'),single('groupKeys'),
  script.slice(script.indexOf('function pathwayStyle('),script.indexOf('function personAccent(')),
  script.slice(script.indexOf('function pathwayDescription('),script.indexOf('let expandedOrganization=')),
  script.slice(script.indexOf('function attainedSequenceLevel('),script.indexOf('for(const n of nodes)n.peakRank'))
 ].join('\n'),context);
 for(const status of ['confirmed','inferred']){
  const person={ordinaryStatus:status,classificationEvidence:[],progression:[{scopeLabel:'计划中的途径',candidatePathways:['药师']}]};
  assert.equal(context.groupKeys(person,'pathway').length,0);
  assert.equal(context.pathwayStyle(person).core,null);
  assert.equal(context.highestPathwayRank({...person,progression:[{pathway:'仲裁人',relation:'ability',sequence:'序列5“惩戒骑士”'}]}),null);
  assert.equal(context.pathwayDescription(person),'普通人');
 }
 assert.deepEqual(Array.from(context.groupKeys({classificationEvidence:[{kind:'pathway',value:'占卜家'}]},'pathway')),['占卜家']);
 assert.deepEqual(Array.from(context.groupKeys({},'pathway')),['途径待核实']);
});

test('graph group labels show names and counts without inferred parenthetical notes',()=>{
 const script=fs.readFileSync('source/relationships/graph.js','utf8');
 const legend={replaceChildren(){},dataset:{}},size={lastElementChild:{}};
 const context={groupMode:'nationality',expandedOrganization:null,
  document:{getElementById:id=>id==='palette-legend'?legend:size},
  activeNodes:()=>[{p:{groups:['鲁恩']}},{p:{groups:['鲁恩']}}],
  groupKeys:p=>p.groups,inferredGroup:()=>true,
  categoryColors:()=>({primary:'#123456',accent:'#654321'}),esc:String};
 vm.createContext(context);
 vm.runInContext(script.match(/^function graphLabel\(.+$/m)[0],context);
 vm.runInContext(script.slice(script.indexOf('function renderPalette()'),script.indexOf('function pathwayFact(')),context);
 context.renderPalette();
 assert.match(legend.innerHTML,/鲁恩 <small>2<\/small>/);
 assert.doesNotMatch(legend.innerHTML,/含推定|[（()）]/);
 vm.runInContext(script.slice(script.indexOf('function groupSummary('),script.indexOf('function hubColor(')),context);
 assert.equal(context.groupSummary({groups:['鲁恩']},'nationality'),'鲁恩');
 assert.equal(context.graphLabel('安托万（议员护卫）'),'安托万');
 assert.equal(context.graphLabel('安托万(议员护卫)'),'安托万');
 assert.equal(context.graphLabel('安托万（护卫（议员））'),'安托万');
});

test('search rows, person details and relationship chains share plain display names without changing identity',()=>{
 const script=fs.readFileSync('source/relationships/graph.js','utf8');
 const first={id:'a',name:'安托万（议员护卫）',short:'安托万（议员护卫）',group:'宿命之环'};
 const second={id:'b',name:'罗讷（议员秘书）',short:'罗讷（议员秘书）',group:'宿命之环'};
 const content={innerHTML:''};
 const connection={status:'connected',degrees:1,intermediaries:0,withinSixDegrees:true,paths:[{personIds:['a','b'],segments:[]}]};
 const context={a:'a',b:null,characters:[first,second],relations:[],byId:new Map([['a',first],['b',second]]),
  content,search:{value:''},expandedOrganization:null,groupMode:'network',esc:String,avatar:()=>'',
  renderVersion:0,loadedDetails:new Map(),
  organizationNames:()=>[],activeNodes:()=>[first,second],edgesOf:()=>[],classification:()=>'',relationshipList:()=>'',
  relationshipQuery:{queryPair:()=>({connection,directRelations:[]})},document:{getElementById:()=>({})}};
 vm.createContext(context);
 for(const name of ['graphLabel','row'])vm.runInContext(script.match(new RegExp('^function '+name+'\\(.+$','m'))[0],context);
 vm.runInContext(script.slice(script.indexOf('function matchesSearch('),script.indexOf('function searchResults(')),context);
 vm.runInContext(script.slice(script.indexOf('function renderRelationshipPaths('),script.indexOf('function relationshipTimeText(')),context);
 vm.runInContext(script.slice(script.indexOf('function render(){'),script.indexOf('function hitHub(')),context);
 assert.match(context.row(first,''),/<strong>安托万<\/strong>/);
 assert.match(context.row(first,''),/data-id="a"/);
 assert.equal(context.matchesSearch(first,'议员护卫'),true);
 context.render();
 assert.match(content.innerHTML,/<h3>安托万<\/h3>/);
 assert.doesNotMatch(content.innerHTML,/议员护卫/);
 context.b='b';context.render();
 assert.match(content.innerHTML,/<h3>安托万 × 罗讷<\/h3>/);
 assert.match(content.innerHTML,/安托万 → 罗讷/);
 assert.doesNotMatch(content.innerHTML,/议员护卫|议员秘书/);
 assert.equal(first.name,'安托万（议员护卫）');
 assert.equal(second.name,'罗讷（议员秘书）');
});
