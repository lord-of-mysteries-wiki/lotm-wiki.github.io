'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {encode,splitArchive,decode}=require('../../source/js/map-data');
const atlas=require('../../source/_data/world_map_atlas.json');

function split(book){
  const geometry={viewBox:book.viewBox,shapes:{},arcs:[]};
  const checkpoints=book.scenes.map((_,atlas)=>({atlas}));
  return splitArchive(encode({geometry,variants:{},basemaps:{},atlas:book,checkpoints}));
}

test('the opening and archived contours restore every atlas path byte for byte',()=>{
  const {initial,archive}=split(atlas);
  const wire=JSON.stringify(initial),first=initial.atlas.lines.length;
  assert.ok(JSON.stringify(initial.atlas.lines).length<JSON.stringify(atlas.lines.slice(0,first)).length);
  assert.ok(JSON.stringify(archive.fourth.lines).length<JSON.stringify(atlas.lines.slice(first)).length);
  const {checkpoints,restore}=decode(JSON.parse(wire));
  const seen=new Set();
  function compare(loaded){
    for(const [index,{atlas:scene}] of checkpoints.entries()){
      const source=atlas.scenes[index];
      assert.equal(scene.needsLines,!loaded&&source.era===4);
      for(const key of ['areas','borders','routes','contacts']){
        for(const [i,part] of source[key].entries()){
          const id=key==='contacts'?part.clip:part.d;
          const path=key==='contacts'?scene[key][i].mask:scene[key][i].d;
          assert.equal(path,loaded||id<first?atlas.lines[id]:undefined,'scene '+index+' '+key+' '+i);
          if(id!=null)seen.add(id);
        }
      }
    }
  }
  compare(false);
  restore(JSON.parse(JSON.stringify(archive.fourth)));
  restore(archive.fourth);
  compare(true);
  assert.equal(seen.size,atlas.lines.length);
});

test('clip references alone determine whether a scene needs extra lines, including legacy SVG',()=>{
  const lines=['M100.00 200.00L100.01 199.90Z','M90.01 120.02L89.99 120Z','M1 2Q3 4 5 6'];
  const scene=(era,clip)=>({era,contacts:[{clip}],areas:[],borders:[],routes:[],labels:[]});
  const {initial,archive}=split({...atlas,lines,scenes:[scene(5,0),scene(2,1),scene(4,2)]});
  assert.equal(initial.atlas.lines.length,1);
  assert.equal(archive.fourth.lines[1],lines[2],'Curved paths remain plain SVG');
  for(const legacy of [false,true]){
    const payload=structuredClone(initial);
    if(legacy)payload.atlas.lines=lines.slice(0,1);
    const {checkpoints,restore}=decode(payload);
    const scenes=checkpoints.map(c=>c.atlas);
    assert.deepEqual(scenes.map(s=>s.needsLines),[false,true,true]);
    assert.throws(()=>{scenes[1].needsLines=false;},TypeError);
    assert.equal(scenes[1].contacts[0].mask,undefined);
    restore(legacy?{lines:lines.slice(1)}:archive.fourth);
    assert.deepEqual(scenes.map(s=>s.contacts[0].mask),lines);
    assert.ok(scenes.every(s=>!s.needsLines));
  }
});
