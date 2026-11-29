const {test}=require('node:test');
const assert=require('node:assert/strict');
const {characterFactText,characterHasSection,characterProfileFacts}=require('../../themes/lotm/lib/character-facts');
const {createCharacterReferences}=require('../../themes/lotm/lib/character-references');

test('project the existing labelled attribute rather than an unrelated introduction',()=>{
  const page={content:'<h2 id="身份">身份</h2><p>早期经历。</p><p><strong>职业：</strong>医生（自述，仅限早期身份）。</p><h2>其他</h2><p>后来的经历。</p>'};
  assert.equal(characterFactText(page,{label:'职业',source_section:'身份'}),'医生（自述，仅限早期身份）。');
  assert.equal(characterFactText({...page,content:page.content.replace('医生','教师')},{label:'职业',source_section:'身份'}),'教师（自述，仅限早期身份）。');
});
test('keep complete uncertainty and every attached citation without duplicating citation ids',()=>{
  const source='《诡秘之主》第一卷第9章；《宿命之环》第三卷第1章';
  const page={content:`<h2 id="国籍">国籍</h2><ul><li>国籍：鲁恩（推定，仅适用于当时身份）。见${source}。</li></ul>`};
  const value=characterFactText(page,{label:'国籍',source_section:'国籍'});
  assert.equal(value,`鲁恩（推定，仅适用于当时身份）。见${source}。`);
  const refs=createCharacterReferences(page),inline=refs.text(value,'信息栏：国籍');
  assert.equal(refs.refs.length,2);
  const ids=[...(refs.body+inline).matchAll(/id="(character-citation-[^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(inline.includes('鲁恩（推定，仅适用于当时身份）。'));
});
test('two complete citations do not consume the short attribute allowance',()=>{
  const value='医生（自述，仅适用于早年的公开身份；后来在其他地方另有不同身份与职责）。';
  const source='《诡秘之主》第一卷第一百二十九章；《宿命之环》第三卷第二百一十二章';
  const page={content:`<h2>身份</h2><p>职业：${value}（${source}）</p>`};
  assert.ok([...(value+source)].length>56);
  assert.equal(characterFactText(page,{label:'职业',source_section:'身份'}),`${value}（${source}）`);
});
test('citation length projection preserves literal special characters without creating HTML',()=>{
  const source='《诡秘之主》第一卷第9章；《宿命之环》第三卷第1章';
  const page={content:`<h2>身份</h2><p>别名：A &amp; B &lt;匿名&gt;（自述，仅限早年）。（${source}）</p>`};
  const value=characterFactText(page,{label:'别名',source_section:'身份'},40);
  assert.equal(value,`A & B <匿名>（自述，仅限早年）。（${source}）`);
  const refs=createCharacterReferences({content:''}),inline=refs.text(value,'信息栏：别名');
  assert.ok(inline.includes('A &amp; B &lt;匿名&gt;'));
  assert.ok(!inline.includes('<匿名>'));
  assert.equal(refs.refs.length,2);
});
test('a long block is never truncated before a later qualification',()=>{
  const content='<h2>能力</h2><p>'+'很长的描述'.repeat(40)+'；仅为借用，尚未晋升。</p>';
  assert.equal(characterFactText({content},{label:'能力',source_section:'能力'}),'');
});
test('sidebar projections keep compact complete attributes and leave narrative in its section',()=>{
  const attribute='年轻医生，曾在廷根行医（自述，仅适用于早期身份）。';
  assert.equal(characterFactText({content:`<h2>身份</h2><p>职业：${attribute}</p>`},{label:'职业',source_section:'身份'}),attribute);
  const narrative='他以不同身份先后在廷根、贝克兰德和海上活动，加入数个组织，参与调查并经历数次身份变化；这一段仅限早期经历，后来的身份另述。';
  assert.ok([...narrative].length>56 && [...narrative].length<140);
  assert.equal(characterFactText({content:`<h2>早年经历</h2><p>${narrative}</p>`},{label:'身份',source_section:'早年经历'}),'');
  assert.ok(characterHasSection(`<h2>早年经历</h2><p>${narrative}</p>`,'早年经历'));
});
test('available pathways and affiliations do not require duplicate infobox fields',()=>{
  const original=[{label:'外貌',source_section:'身份与外貌'}];
  const page={profile_facts:original,graph_classifications:{organization:[{value:'塔罗会'}],nationality:[{value:'鲁恩',certainty:'inferred',note:'仅适用于原身。'}]}};
  assert.deepEqual(characterProfileFacts(page,[{name:'占卜家途径'}]),[{label:'途径与序列'},...original,{label:'所属组织'}]);
  assert.deepEqual(original,[{label:'外貌',source_section:'身份与外貌'}]);
  assert.ok(!characterProfileFacts(page).some(fact=>/国籍/.test(fact.label)),'do not discard nationality identity/period limits');
  const authored=[{label:'途径与序列'},{label:'所属组织',source_section:'组织经历'}];
  assert.deepEqual(characterProfileFacts({...page,profile_facts:authored},[{name:'占卜家途径'}]),authored);
  assert.deepEqual(characterProfileFacts({}),[]);
});
test('use the final complete block for outcomes and never cross section boundaries',()=>{
  const page={content:'<h2 id="末日">末日</h2><p>早期遭遇袭击。</p><p>结局不详，最后一次出现于海上。</p><h2>其他</h2><p>不是此项资料。</p>'};
  assert.equal(characterFactText(page,{label:'结局',source_section:'末日'}),'结局不详，最后一次出现于海上。');
  assert.equal(characterFactText(page,{label:'外貌',source_section:'不存在'}),'');
  assert.equal(characterFactText({content:'<h2>身份</h2><p>待核实。</p>'},{label:'身份',source_section:'身份'}),'');
});

test('nested life sections retain precise fact targets without taking the life introduction',()=>{
  const content='<h2>生平经历</h2><p>无关的早年经历。</p><h3 id="信使">信使与书信</h3><p>信使：一位灵界生物（仅限该时期）。</p><h4>后续</h4><p>后来解除契约。</p><h3>战斗</h3><p>无关的战斗。</p><h2>其他</h2><p>无关的现状。</p>';
  assert.equal(characterFactText({content},{label:'信使',source_section:'信使'}),'一位灵界生物（仅限该时期）。');
  assert.equal(characterFactText({content},{label:'状态',source_section:'信使与书信'}),'后来解除契约。');
  assert.ok(characterHasSection(content,'信使'));
  assert.ok(characterHasSection(content,'信使与书信'));
  assert.ok(!characterHasSection('<h2>生平</h2><h3 id="空">空</h3><h3>其他</h3><p>有内容。</p>','空'));
  assert.equal(characterFactText({content},{label:'身份',source_section:'不存在'}),'');
  const table='<h2>身份</h2><table><tr><td>阶段</td><td>旧身份（推定）</td></tr></table><h2>其他</h2><p>别的说明。</p>';
  assert.ok(characterHasSection(table,'身份'));
  assert.equal(characterFactText({content:table},{label:'身份',source_section:'身份'}),'');
});
