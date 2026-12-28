'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mapEntryPreview}=require('../../themes/lotm/lib/map-entry-preview');
const {createEntryDetail}=require('../../themes/lotm/lib/entry-detail');
test('the selected place shares its precise target with the article, while section anchors survive',()=>{
 const page={content:'<h2 id="城市与地区">城市与地区</h2><ul><li><p><strong>米洛村</strong>：滨海村庄。（《宿命之环》第四卷第53章）</p></li><li>另一处：其他记载。</li></ul>'};
 const view=createEntryDetail(page,'country');
 const preview=mapEntryPreview(page,'米洛村','城市与地区');
 assert.equal(preview.anchor,'地点-米洛村');
 assert.ok(view.body.includes('id="'+preview.anchor+'"')&&view.body.includes('id="城市与地区"'));
 assert.deepEqual(preview.excerptSources,['《宿命之环》第四卷第53章']);
});
test('preview follows entry edits and uses only sources of the selected paragraph',()=>{
 const source='《诡秘之主》第一卷第9章';
 const page={content:`<p>一座古国（推定）。（${source}）</p><p>后续事件。（《诡秘之主》第二卷第30章）</p>`};
 assert.deepEqual(mapEntryPreview(page),{excerpt:'一座古国（推定）。',excerptSources:[source]});
 assert.equal(mapEntryPreview({...page,content:page.content.replace('一座古国','一座城邦')}).excerpt,'一座城邦（推定）。');
});
test('city preview keeps its own citations and does not fall back to country prose',()=>{
 const page={content:'<p>国家简介。（《诡秘之主》第一卷第9章）</p><ul><li><strong>特里尔</strong>：首都。（《宿命之环》第三卷第93章；第四纪）</li><li>特里尔旧城：遗迹。</li></ul>'};
 assert.deepEqual(mapEntryPreview(page,'特里尔'),{excerpt:'特里尔：首都。（第四纪）',excerptSources:['《宿命之环》第三卷第93章']});
 assert.deepEqual(mapEntryPreview(page,'不存在的城市'),{excerpt:'',excerptSources:[]});
});
test('unparsed evidence remains visible instead of being discarded',()=>{
 assert.ok(mapEntryPreview({content:'<p>资料。（作者说明，篇章待核）</p>'}).excerpt.includes('作者说明，篇章待核'));
});
test('a historical capital uses its own named paragraph and never a later capital',()=>{
 const page={content:'<h2 id="城市与地区">城市与地区</h2><p>另一座城。</p><p>贝克兰德地下发现遗迹。（《诡秘之主》第三卷第1章）</p>'};
 assert.deepEqual(mapEntryPreview(page,'贝克兰德','城市与地区'),{excerpt:'贝克兰德地下发现遗迹。',excerptSources:['《诡秘之主》第三卷第1章']});
 assert.equal(mapEntryPreview(page,'特里尔','城市与地区').excerpt,'');
});
test('a named ruin can use the cited paragraph at its existing section anchor',()=>{
 const page={content:'<p>国家简介。</p><h2 id="遗址">遗址</h2><p>主峰有古建筑。（《诡秘之主》第一卷第82章）</p>'};
 assert.deepEqual(mapEntryPreview(page,'古城遗址','遗址'),{excerpt:'主峰有古建筑。',excerptSources:['《诡秘之主》第一卷第82章']});
 assert.equal(mapEntryPreview(page,'古城遗址','其他').excerpt,'');
});
