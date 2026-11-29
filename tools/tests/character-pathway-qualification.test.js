const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const model = require('../lib/content-model').loadModel();
const helpers = new Map();
const filters = new Map();
const hexo = {extend: {
  helper: {register: (name, fn) => helpers.set(name, fn)},
  filter: {register: (name, fn) => filters.set(name, fn)},
  generator: {register() {}}
}};
const script = path.resolve('themes/lotm/scripts/content-model.js');
new Function('hexo', 'require', fs.readFileSync(script, 'utf8'))(hexo, name => {
  if (name === '../../../tools/lib/content-model') return {loadModel: () => model};
  if (name === '../../../tools/lib/event-presentation') return {isBriefEvent: () => false};
  return require('node:module').createRequire(script)(name);
});
filters.get('before_generate')();
const profileScript = path.resolve('themes/lotm/scripts/character-profile.js');
new Function('hexo', 'require', fs.readFileSync(profileScript, 'utf8'))(hexo, require('node:module').createRequire(profileScript));
const organizationContext = {site: {pages: {toArray: () => [{title: '贝利亚家族', path: 'worldview/organizations/贝利亚家族/index.html'}]}}};
const template = fs.readFileSync('themes/lotm/layout/_partials/character-profile.ejs', 'utf8');
function render(name) {
  const profile = model.profiles.find(profile => path.basename(profile.source, '.md') === name);
  assert.ok(profile, name);
  return ejs.render(template, {
    page: {...profile, content: ''},
    character_pathways: helpers.get('character_pathways'),
    character_profile_facts: helpers.get('character_profile_facts'),
    character_body_sections: require('../../themes/lotm/lib/character-records').splitCharacterBody,
    character_reference_view: () => ({body: '', text: value => value, cite: () => ''}),
    character_has_section: () => false,
    character_organization_pages: (...args) => helpers.get('character_organization_pages').call(organizationContext, ...args),
    url_for: value => '/lotm-wiki.github.io' + value,
    partial: () => '',
    __: key => ({character_pathway: '途径', character_inferred_suffix: '（推定）'})[key] || key
  });
}
test('infobox retains inferred pathway qualification from the shared directory', () => {
  assert.doesNotMatch(render('克雷斯泰·塞西玛'), /<dt>途径<\/dt>/);
  assert.match(render('洛克哈德·西亚卡姆'), /<dt>途径<\/dt><dd>律师途径（推定）<\/dd>/);
});
test('confirmed pathway is not weakened by a later inferred promotion stage', () => {
  assert.match(render('艾德雯娜·爱德华兹'), /<dt>途径<\/dt><dd>阅读者途径<\/dd>/);
});

test('organization link retains inference while a confirmed affiliation does not gain it', () => {
  assert.match(render('“欲望使徒”'), />贝利亚家族<\/a>（推定）/);
  assert.doesNotMatch(render('艾德雯娜·爱德华兹'), /知识教会（推定）/);
});
test('confirmed evidence for the same organization overrides an inferred episode', () => {
  const result = helpers.get('character_organization_pages').call(organizationContext, ['贝利亚家族'], [{value: '贝利亚家族', certainty: 'inferred'}, {value: '贝利亚家族'}]);
  assert.equal(result[0].inferred, false);
  assert.ok(result[0].path);
});

test('organization units remain attached to their actual organization', () => {
  const result=helpers.get('character_organization_pages').call(organizationContext,['黑夜女神教会','塔罗会'],[
    {value:'黑夜女神教会',unit:'值夜者'},{value:'黑夜女神教会',unit:'红手套'},{value:'黑夜女神教会',unit:'值夜者'},
    {value:'塔罗会'}
  ]);
  assert.deepEqual(result[0].units,['值夜者','红手套']);
  assert.deepEqual(result[1].units,[]);
});

test('shared infobox lists complete affiliations and links long body facts without truncation', () => {
  const {parseDocument,DomUtils}=require('htmlparser2');
  const {createCharacterReferences}=require('../../themes/lotm/lib/character-references');
  const longName='很长的正式组织名称'.repeat(8);
  const longBody='早年的职务与身份变化。'.repeat(8)+'仅在该时期借用力量，尚未晋升。';
  const page={title:'测试人物',entry_id:'fixture',character_record_tables:true,profile_work:'诡秘之主',
    profile_facts:[{label:'身份',source_section:'早年经历'}],
    graph_classifications:{organization:[{value:longName,unit:'地方教区',source:'《诡秘之主》第一卷第9章',certainty:'inferred'},{value:'塔罗会',source:'《诡秘之主》第一卷第5章'}]},
    content:`<p>导语。</p><h2 id="早年经历">早年经历</h2><p>${longBody}（《诡秘之主》第一卷第9章）</p>`};
  const refs=createCharacterReferences(page);
  const html=ejs.render(template,{page,
    character_reference_view:()=>refs,character_pathways:()=>[],
    character_profile_facts:helpers.get('character_profile_facts'),
    character_has_section:helpers.get('character_has_section'),character_fact_text:helpers.get('character_fact_text'),
    character_body_sections:require('../../themes/lotm/lib/character-records').splitCharacterBody,
    character_organization_pages:(...args)=>helpers.get('character_organization_pages').call(organizationContext,...args),
    url_for:value=>'/lotm-wiki.github.io'+value,partial:()=>'',__:key=>({character_inferred_suffix:'（推定）'})[key]||key});
  const dom=parseDocument(html),box=DomUtils.findOne(n=>n.attribs?.class==='character-profile__facts',dom.children,true);
  const items=DomUtils.findAll(n=>n.name==='li',box.children);
  assert.equal(items.length,2);
  assert.equal(DomUtils.textContent(items[0]),longName+'（推定）（地方教区）');
  assert.equal(DomUtils.textContent(items[1]),'塔罗会');
  assert.ok(!DomUtils.textContent(box).includes(longBody));
  const detail=DomUtils.findOne(n=>n.name==='a'&&n.attribs.href==='#'+encodeURIComponent('早年经历'),box.children,true);
  assert.ok(detail,'long narrative keeps a working section link');
  assert.ok(DomUtils.textContent(dom).includes(longBody),'full period and borrowing qualifier stay in the body');
  assert.ok(refs.refs.some(ref=>ref.source.includes('第9章')),'affiliation evidence stays in shared references');
});
