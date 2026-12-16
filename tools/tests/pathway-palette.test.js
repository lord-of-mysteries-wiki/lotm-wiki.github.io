'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { pathwayPalette, pathwayPrimary } = require('../../source/relationships/pathway-palette');

assert.equal(Object.keys(pathwayPalette).length, 32);
for (const entry of Object.values(pathwayPalette)) {
  assert.deepEqual(Object.keys(entry).sort(), ['day', 'night']);
  assert.match(entry.day, /^#[0-9A-F]{6}$/);
  assert.match(entry.night, /^#[0-9A-F]{6}$/);
}
assert.equal(pathwayPrimary('舞蹈家', 'day'), '#9DA7AA');
assert.equal(pathwayPrimary('舞蹈家', 'night'), '#9DA7AA');

// Cache pathway membership, then switch theme without rebuilding the person.
const script = fs.readFileSync('source/relationships/graph.js', 'utf8');
const context = {
  groupPalette: {}, pathwayPrimary,
  document: { documentElement: { dataset: { theme: 'day' } } },
  canvasTheme: { label: '#24292c' }, groupMode: 'pathway',
  nodeMap: new Map([['example',{peakRank:{level:0,pathways:['偷盗者']}}]]),
  pathways: p => p.facts,
  person: { id: 'example', facts: [
    { value: '偷盗者', relation: 'member', primary: true },
    { value: '学徒', relation: 'member' }
  ] }
};
vm.createContext(context);
vm.runInContext(script.slice(script.indexOf('const palettes='), script.indexOf('function pathwayStatus(')), context);
assert.equal(vm.runInContext('personColor(person)', context), '#626B53');
assert.equal(vm.runInContext('ringColor("学徒")', context), '#71DAF2');
context.document.documentElement.dataset.theme = 'night';
context.canvasTheme.label = '#e6edf3';
assert.equal(vm.runInContext('personColor(person)', context), '#E2E3D5');
assert.equal(vm.runInContext('ringColor("学徒")', context), '#71DAF2');
assert.equal(vm.runInContext('personAccent(person)', context), '#e6edf3');
assert.equal(vm.runInContext('categoryColors("pathway", "占卜家").primary', context), '#B99AE4');
console.log('PASS: 32 main-only palettes; pathway and neutral detail colors follow theme changes');

const {test} = require('node:test');
const data = {layoutTransition: null, groupMode: 'pathway', pathwayPrimary, document: context.document};
vm.createContext(data);
vm.runInContext([
  script.match(/^const pathwayNames=.+$/m)[0],
  script.slice(script.indexOf('function attainedSequenceLevel('), script.indexOf('for(const n of nodes)n.peakRank')),
  script.slice(script.indexOf('function nodeRadius('), script.indexOf('function outerRadius(')),
  script.match(/^function currentPathwayColor.+$/m)[0]
].join('\n'), data);

const rankOf = stages => JSON.parse(JSON.stringify(data.highestPathwayRank({progression: stages})));
test('peak size and colours survive demotion, pathway changes and later unknown stages', () => {
  const stages = [
    {pathway:'黑夜', sequence:'序列2“隐秘之仆”'},
    {pathway:'死神', sequence:'序列0“死神”'},
    {pathway:'猎人', sequence:'序列1“征服者”', primary:true},
    {pathway:'不眠者', sequence:'天使（具体序列不详）'}
  ];
  assert.deepEqual(rankOf(stages), {level:0, pathways:['收尸人']});
  assert.deepEqual(rankOf(stages.toReversed()), rankOf(stages));
  const radius = level => data.nodeRadius({peakRank:{level}});
  for (let level=0; level<9; level++) assert.ok(radius(level)>radius(level+1));
  assert.ok(radius(9)>data.nodeRadius({peakRank:null}));
});

test('only attained personal levels and confirmed peak pathways contribute', () => {
  assert.deepEqual(rankOf([
    {pathway:'药师', sequence:'序列4', certainty:'inferred', sequenceCertainty:'confirmed'},
    {pathway:'占卜家', sequence:'序列7'},
    {pathway:'学徒', sequence:'序列0', sequenceCertainty:'inferred'},
    {pathway:'舞蹈家', sequence:'序列1“救赎天使”非凡特性（仪式未完成）'},
    {pathway:'药师', sequence:'序列1“美神”（暂时保管的恩赐）'},
    ...['authority','ability','sefirah','context'].map(relation=>({relation, pathway:'偷盗者', sequence:'序列0'}))
  ]), {level:4,pathways:[]});
  assert.equal(rankOf([{pathway:'学徒', sequence:'序列不详'}]),null);
  assert.deepEqual(rankOf([{pathway:'战士',sequence:'圣者（具体序列不详）'}]),{level:4,pathways:['战士']});
});

test('equal peaks split the node face equally and repeated aliases occupy just one sector', () => {
  const peakRank=rankOf([
    {pathway:'错误',sequence:'序列0“错误”'},
    {pathway:'偷盗者',sequence:'序列0“错误”'},
    {pathway:'门',sequence:'序列0“门”'},
    {scopeLabel:'序列之上',sequence:'旧日“诡秘之主”'}
  ]);
  assert.deepEqual(new Set(peakRank.pathways),new Set(['偷盗者','学徒']));
  const stops=[];
  const gradient={addColorStop:(position,color)=>stops.push([position,color])};
  data.ctx={createConicGradient:()=>gradient};
  assert.equal(data.pathwayNodeFill({peakRank},{x:12,y:18},'#ffffff',null),gradient);
  const [first,second]=peakRank.pathways.map(k=>pathwayPrimary(k,'night'));
  assert.deepEqual(stops,[[0,first],[0.5,first],[0.5,second],[1,second]]);
  assert.equal(data.pathwayNodeFill({peakRank:{level:1,pathways:['猎人']}},{x:0,y:0},'#123456',null),'#123456');
});
