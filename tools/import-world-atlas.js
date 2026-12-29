'use strict';
// One-time import of an approved offline SVG edition. Regular Hexo builds need neither sharp nor the local atlas.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const sharp = require('sharp');
const distanceAtlas = require('./lib/atlas-distance');
const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'source/images/maps');
const output = path.join(root, 'source/_data/world_map_atlas.json');
const read = file => new JSDOM(fs.readFileSync(file, 'utf8')).window.document;
const all = (parent, selector) => [...parent.querySelectorAll(selector)];
const at = node => node.getAttribute('transform').match(/translate\(([^)]+)\)/)[1].split(' ').map(Number);
const line = node => node.getAttribute('d');
const paths = group => all(group,'path').map(line).join('');
const viewBox=[0,0,1774,887];
const wrap = (body,scale=3) => '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="'+viewBox.join(' ')+'" width="'+(viewBox[2]*scale)+'" height="'+(viewBox[3]*scale)+'" stroke-linejoin="round" stroke-linecap="round">'+body+'</svg>';
function worldSvg(doc){
  const svg=doc.querySelector('svg[viewBox="'+viewBox.join(' ')+'"]');
  assert(svg && !svg.querySelector('script,foreignObject,image,style'));
  assert(all(svg,'*').every(el=>[...el.attributes].every(a=>!/^on/i.test(a.name) && (!a.name.endsWith('href') || a.value.startsWith('#')))));
  return svg;
}

// Contours, lakes, mountain passes and rivers keep their original geometry. Flat ocean and two shelf bands.
const colors = new Map();
function ramp(from, to) {
  const values=to.split(' ');
  from.split(' ').forEach((c,i)=>colors.set('#'+c,'#'+values[i]));
}
ramp('92a375 99aa68 abb873 bbc47f c9cb89 d8d097','93a574 9bae70 abbc7a b9c781 caca8d d8d29a');
ramp('839967 748e64 63855f 51765b 426558','819f70 71966a 638c64 518060 3e6c59');
ramp('767f6b 8e9279 a3a087 b2b19b cfcbb1','737f70 8a927d a3a48c b5b29c d2c9b3');
ramp('798fa5 95aec1 adc5d4 c8dce6 ecf3f3','7c96a5 93afc1 accad8 cce0e7 eff5f2');
ramp('af9562 bea56c ceb274 ddc180','b08e5c bea067 d1b16c e1c481');
ramp('5b99a7 5295ac 4287a0 233e43 484733','56a1b7 499ab0 3c90a9 193e49 ffe6a4');
const sea='#20576b';
function relief(terrain) {
  const art=terrain.cloneNode(true);
  art.querySelector('[fill="url(#water-field)"]').setAttribute('fill',sea);
  art.querySelector('#water-field').remove();
  const bands=all(art,'use').filter(e=>e.getAttribute('xlink:href')==='#shores' && !e.closest('[clip-path]'));
  assert.equal(bands.length,6);
  for(const [i,band] of bands.slice(0,5).entries()){
    if(i>1){band.remove();continue;}
    band.setAttribute('stroke',i?'#4f8c91':'#2c6a79');
    band.setAttribute('stroke-width',i?'3.7':'9.4');
    band.removeAttribute('opacity');
  }
  const rim=art.querySelector('[stroke="#484733"]');
  rim.setAttribute('stroke-width','1.7');
  rim.setAttribute('opacity','.88');
  for(const g of all(art,'[fill],[stroke]'))for(const key of ['fill','stroke']){
    const c=colors.get(g.getAttribute(key));
    if(c)g.setAttribute(key,c);
  }
  // The offline terrain is already projected into the shared atlas frame.
  return wrap(art.innerHTML);
}

// Compare the uncompressed drawings. Separate WebP encodes would introduce
// differences on every coastline, not just the island lost at the end of II.
async function islandPatch(earlier,later){
  const {data,info}=await sharp(earlier).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const base=await sharp(later).ensureAlpha().raw().toBuffer();
  assert.equal(base.length,data.length);
  const {width,height}=info;
  let left=width,top=height,right=0,bottom=0;
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    // Allow one level of rounding on antialiased edges. Transparent pixels
    // keep neighbouring islands and the sea on the same continuous surface.
    if(Math.abs(data[i]-base[i])<=1&&Math.abs(data[i+1]-base[i+1])<=1&&Math.abs(data[i+2]-base[i+2])<=1){
      data[i+3]=0;
      continue;
    }
    left=Math.min(left,x);top=Math.min(top,y);
    right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
  }
  assert(right>left&&bottom>top&&(right-left)*(bottom-top)<width*height/10,
    '第二纪末地形差异已超出初始岛局部范围，请复核底图');
  const scale=width/viewBox[2];
  const rect={left,top,width:right-left,height:bottom-top};
  const box=[left,top,rect.width,rect.height].map(n=>n/scale);
  const image=await sharp(data,{raw:info}).extract(rect).webp({quality:91,effort:5,smartSubsample:true}).toBuffer();
  return {image,box};
}

// Each source polygon, shared edge, symbol and label is stored once.
// Periods reference those records, including when an island changes owner.
const fills = {
  '#82c692':'north-west','#ffd584':'north-east','#aaa4d3':'north-north','#ee9173':'north-south',
  '#ffe16d':'north-lenburg','#52bcbf':'north-masik','#dd91ce':'north-segar',
  '#edce83':'south-balam','#85bfa3':'south-balam','#e6b578':'south-balam',
  '#dd956f':'south-highland','#6ad4cd':'south-paz','#edc464':'south-hagati'
};
function pool(){
  const data=[],ids=new Map();
  return {data,add(item){
    const key=JSON.stringify(item);
    if(!ids.has(key)){ids.set(key,data.length);data.push(item);}
    return ids.get(key);
  }};
}
const lines=pool(),labels=pool(),scenes=pool();
const northLabels=new Map();
const previous=JSON.parse(fs.readFileSync(output,'utf8'));
const master=previous.periods.find(p=>p.key==='1349年');
const north=previous.scenes[master.scene].labels.map(i=>previous.labels[i]);
for(const l of north.filter(l=>l.north))northLabels.set(l.name,l);

function geometry(svg,era,key){
  const terrain=svg.querySelector('[data-terrain]');
  const political=svg.querySelector('[data-view="countries"]');
  const areas=[],borders=[],contacts=[],marks=[];
  if(era===0)return {areas,borders,contacts,marks,routes:[]};
  if(era<4){
    if(era===3&&key==='大灾变'){
      areas.push({shape:'eastern-open',d:lines.add(paths(terrain.querySelector('#region-east')))});
    }
    if(!(era===1&&key==='564年')){
      areas.push({shape:'western-seal',d:lines.add(paths(terrain.querySelector('#region-west')))});
    }
    return {areas,borders,contacts,marks,routes:[]};
  }
  // The same pigments denote different polygons before and after the civil war.
  const shapes={...fills};
  if(era===4){
    if(key==='396年')shapes['#aaa4d3']='north';
    if(key==='510年')shapes['#6bb8cb']='north';
    if(key==='1047年')Object.assign(shapes,{'#aaa4d3':'imperial-solomon','#82c692':'imperial-tudor','#ffd584':'imperial-trunsoest'});
    const domain=political.querySelector('[clip-path="url(#shore-loe)"] > path[fill]:not([fill="none"])');
    if(domain)areas.push({shape:'solomon-domain',fill:domain.getAttribute('fill'),
      opacity:Number(domain.getAttribute('fill-opacity')),d:lines.add(line(domain))});
    for(const el of all(political,'[data-sanctuary]'))marks.push(at(el));
  }
  for(const el of all(political,':scope > path')){
    const color=el.getAttribute('fill');
    const fill=color==='url(#core-balam)'?'#e6b578':color;
    const shape=fill==='#46d6d4'?'elf-settlement':shapes[fill];
    assert(shape && line(el).endsWith('Z'),'Unexpected area '+fill);
    // A graded core already has its own contact layer. Keep only its
    // hit-tested coastline here instead of tinting the whole continent twice.
    const opacity=color===fill?Number(el.getAttribute('fill-opacity')):0;
    assert(opacity>=0&&opacity<=1&&el.hasAttribute('fill-opacity'),'Unexpected opacity '+key);
    areas.push({shape,fill,opacity,d:lines.add(line(el))});
  }
  for(const [shape,region] of [['eastern-open','region-east'],['western-seal','region-west']]){
    areas.push({shape,d:lines.add(paths(terrain.querySelector('#'+region)))});
  }
  for(const el of all(political,':scope > g[stroke]')){
    const color=el.getAttribute('stroke');
    // The light casing of a river uses the same path as the water stroke.
    if(!['#fff4d9','#f9efd2','#508a9d'].includes(color))continue;
    for(const part of all(el,'path')){
      const d=lines.add(line(part));
      if(color==='#508a9d')borders.push({d,river:true});
      else if(!borders.some(b=>b.d===d))borders.push({d});
    }
  }
  const rivers=new Set(borders.filter(b=>b.river).map(b=>b.d));
  for(const el of all(political,'radialGradient')){
    if(!/^(core-|contact-)/.test(el.id))continue;
    const transform=el.getAttribute('gradientTransform');
    const fill=el.querySelector('stop').getAttribute('stop-color');
    assert(/^[0-9.() ,a-z-]+$/.test(transform) && /^#[a-f0-9]{6}$/i.test(fill));
    const stop=el.querySelector('stop');
    const strength=Number(stop.getAttribute('stop-opacity')??el.closest('g[opacity]')?.getAttribute('opacity')??
      el.parentElement.nextElementSibling.getAttribute('fill-opacity'));
    assert(strength>0&&strength<=1,'Invalid influence for '+el.id);
    const contact={transform,fill,strength};
    if(era===4){
      const mask=el.id.startsWith('core-')?line(el.parentElement.nextElementSibling):paths(terrain.querySelector('#region-north'));
      assert(mask&&mask.endsWith('Z'));
      contact.clip=lines.add(mask);
      if(el.id.startsWith('core-'))contact.shape=el.id.split('-')[1]==='loe'?'solomon-domain':'south-core';
    }
    contacts.push(contact);
  }
  const routes=all(political,'[data-passage]').map(el=>{
    const group=el.parentElement;
    const caption=group.querySelector(':scope > text');
    const d=line(el.querySelector('path'));
    const points=all(group,':scope > g[transform]').map(at);
    assert.equal(d,'M'+points.map(p=>p.join(' ')).join('L'),'Route and stops disagree');
    return {d:lines.add(d),points,name:caption.textContent,at:['x','y'].map(k=>Number(caption.getAttribute(k)))};
  });
  return {areas,borders:borders.filter(b=>b.river||!rivers.has(b.d)),contacts,marks,routes};
}

function layout(svg,era){
  if(era===0)return [];
  const rows=new Map(),sites=new Map();
  for(const el of all(svg,'[data-view="cities"] > :is([data-city],[data-place],[data-site])')){
    const name=el.dataset.city||el.dataset.place||el.dataset.site+'旧址';
    sites.set(name,at(el));
  }
  const seats=new Map(all(svg,'[data-view=countries] > g[data-region][transform]:not([data-sanctuary])')
    .map(node=>[node.querySelector('title').textContent.split(' · ')[0],at(node)]));
  for(const layer of ['physical','city','country']){
    for(const el of all(svg,'#'+layer+'-text text'+(layer==='country'?', #journey-text text':''))){
      const name=el.textContent.trim();
      if(layer==='country'){
        // A seat and its city share a point. Keep the political caption and
        // its own offset, including a colonial qualifier or a pre-move name.
        const site=name.split('（')[0];
        const shared=rows.get(site)||(el.closest('#journey-text')&&rows.get(name+'旧址'));
        if(shared){
          if(shared.layer==='cities'){
            shared.political={at:at(el),size:Math.round(+el.getAttribute('font-size')*8.8)/10};
            if(shared.name!==name)shared.political.name=name;
            if(seats.has(site)){
              assert.deepEqual(seats.get(site),shared.point,site+' seat and city differ');
              shared.seat=true;
              seats.delete(site);
            }
          }else shared.political=true;
          continue;
        }
      }
      const physical=!el.dataset.local&&/海$|岛$|群岛$|大陆$|地$|洲$|洋$|湾$|巴纳摩|屏障|遗迹|入口/.test(name)?'regions':'terrain';
      const type=layer==='physical'?physical:layer==='city'?'cities':/省$|州$|群岛$|岛$/.test(name)?'regions':'countries';
      // Reuse the reviewed northern anchors only when the name exists in this period.
      const share=era>=4&&(era===5||layer==='city'||name==='北大陆'||layer==='country');
      const anchor=share&&(northLabels.get(name)||
        (/^因蒂斯(帝国|王国)$/.test(name)&&northLabels.get('因蒂斯共和国'))||
        (name==='鲁恩属地'&&northLabels.get('弗萨克属地'))||
        (name==='图铎帝国'&&northLabels.get('因蒂斯共和国'))||
        (name==='所罗门第二帝国'&&northLabels.get('弗萨克帝国')));
      const row={name,layer:anchor?.layer||type,at:anchor?.at||at(el),
        size:anchor?.size||Math.round(+el.getAttribute('font-size')*8.8)/10};
      // Keep the imperial name north of the inland sea when cities are on.
      if(era===4&&name==='所罗门第一帝国')row.at=[321,124];
      if(el.dataset.region==='north'||anchor)row.north=true;
      if(el.dataset.local&&layer!=='city'&&(!anchor||anchor.detail))row.detail=true;
      if(layer==='country'&&row.layer!=='countries')row.political=true;
      if(layer==='city'){
        row.point=sites.get(name);
        assert(row.point,'Missing settlement: '+name);
        if(el.classList.contains('capital'))row.capital=true;
      }
      rows.set(name,row);
    }
  }
  assert.equal(seats.size,0,'Unmatched seats: '+[...seats.keys()]);
  for(const pin of all(svg,'[data-view=terrain] > g[data-islet]')){
    const row=rows.get(pin.dataset.islet);
    assert(row,'Missing island label '+pin.dataset.islet);
    row.islet=at(pin);
  }
  return [...rows.values()].map(labels.add);
}

// One external SVG, using references to shared streets and building groups.
function towns(svg,{symbols,groups,defs}){
  const city=svg.querySelector('[data-view="cities"]');
  if(!city)return null;
  const parts=[];
  for(const def of all(city,':scope > defs > *')){
    if(def.id==='city-text')continue;
    assert(def.id&&(!defs.has(def.id)||defs.get(def.id)===def.outerHTML),'Conflicting town symbol '+def.id);
    defs.set(def.id,def.outerHTML);
  }
  for(const node of [...city.children]){
    if(node.tagName==='defs'||node.getAttribute('xlink:href')==='#city-text'||node.dataset.travel)continue;
    node.removeAttribute('display');
    for(const title of all(node,'title'))title.remove();
    parts.push(symbols.add(node.outerHTML));
  }
  return groups.add(parts);
}
function politics(svg,{symbols,groups,defs,defPool,pathPool}){
  const pol=svg.querySelector('[data-view="countries"]');
  if(!pol)return null;
  const clone=pol.cloneNode(true);
  for(const el of all(clone,'#country-text, #journey-text, text, :scope > g[data-region][transform]:not([data-sanctuary]), title'))el.remove();
  for(const el of all(clone,'use'))if(['#country-text','#journey-text'].includes(el.getAttribute('xlink:href')))el.remove();
  for(const el of all(clone,'[display="none"]'))el.remove();
  const idMap=new Map();
  for(const def of all(clone,'defs > *')){
    const origId=def.id;
    assert(origId,'Political def missing id');
    const copy=def.cloneNode(true);
    copy.removeAttribute('id');
    const canonical='pdef-'+defPool.add(copy.outerHTML);
    idMap.set(origId,canonical);
    if(!defs.has(canonical)){
      copy.setAttribute('id',canonical);
      defs.set(canonical,copy.outerHTML);
    }
  }
  for(const el of all(clone,'defs'))el.remove();
  for(const p of all(clone,'path')){
    const d=p.getAttribute('d');
    if(!d||d.length<=120||p.closest('clipPath'))continue;
    const pid='ppath-'+pathPool.add(d);
    if(!defs.has(pid))defs.set(pid,'<path id="'+pid+'" d="'+d+'"/>');
    const u=svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg','use');
    u.setAttribute('xlink:href','#'+pid);
    for(const attr of [...p.attributes]){
      if(attr.name!=='d'&&attr.name!=='id')u.setAttribute(attr.name,attr.value);
    }
    p.replaceWith(u);
  }
  const rewrite=html=>html.replace(/(href="#|url\(#)([^")]+)/g,(m,prefix,id)=>prefix+(idMap.get(id)||id));
  const parts=[];
  const pushItem=(el,cls)=>{
    el.setAttribute('class',cls);
    parts.push(symbols.add(rewrite(el.outerHTML)));
  };
  for(const node of [...clone.children]){
    if(node.tagName==='defs')continue;
    if(node.dataset.travel){
      for(const route of [...node.children])pushItem(route,'pol-route');
      continue;
    }
    if(node.tagName==='g'&&node.getAttribute('fill')==='none'&&node.hasAttribute('stroke')){
      const inherited=['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','stroke-dasharray','opacity']
        .filter(k=>node.hasAttribute(k)).map(k=>[k,node.getAttribute(k)]);
      for(const seg of [...node.children]){
        for(const [k,v] of inherited)if(!seg.hasAttribute(k))seg.setAttribute(k,v);
        pushItem(seg,'pol-border');
      }
      continue;
    }
    if(node.tagName==='g'&&!node.hasAttribute('clip-path')&&!node.hasAttribute('filter')&&!node.hasAttribute('transform')&&
       [...node.children].length&&[...node.children].every(c=>['path','use'].includes(c.tagName))){
      const inherited=['fill-opacity','opacity'].filter(k=>node.hasAttribute(k)).map(k=>[k,node.getAttribute(k)]);
      for(const child of [...node.children]){
        for(const [k,v] of inherited)if(!child.hasAttribute(k))child.setAttribute(k,v);
        pushItem(child,'pol-area');
      }
      continue;
    }
    pushItem(node,'pol-area');
  }
  return groups.add(parts);
}
function referencedDefs(parts,defs){
  const used=new Set();
  function collect(fragment){
    for(const [,id] of fragment.matchAll(/(?:href="#|url\(#)([^")]+)/g)){
      if(used.has(id))continue;
      assert(defs.has(id),'Missing atlas symbol '+id);
      used.add(id);
      collect(defs.get(id));
    }
  }
  parts.forEach(collect);
  return [...used].map(id=>defs.get(id)).join('');
}

// Render only static Gaussian washes. Their parent coast clips, group opacity
// and all paths that take part in a change of territory stay in the SVG.
async function bakeWashes({symbols,defs}){
  const dom=new JSDOM('<svg></svg>');
  const svg=dom.window.document.querySelector('svg'),baked=new Map();
  for(const [i,part] of symbols.data.entries()){
    if(!part.includes(' filter='))continue;
    svg.innerHTML=part;
    for(const node of all(svg,'[filter]')){
      const filter=defs.get(node.getAttribute('filter').slice(5,-1));
      const sigma=Number(filter?.match(/<feGaussianBlur stdDeviation="([\d.]+)"/)?.[1]);
      if(!sigma)continue;
      // Images cannot inherit fill-opacity. Capture it before replacing the
      // filtered node, without multiplying the enclosing group's opacity.
      const opacity=node.parentElement.closest('[fill-opacity]')?.getAttribute('fill-opacity')??1;
      const layer='<g fill-opacity="'+opacity+'">'+node.outerHTML+'</g>';
      if(!baked.has(layer)){
        const id='blur-'+baked.size;
        const art=wrap('<defs>'+referencedDefs([layer],defs)+'</defs>'+layer,1);
        const {data,info}=await sharp(Buffer.from(art)).trim({background:'#00000000',threshold:1})
          .raw().toBuffer({resolveWithObject:true});
        const {width,height,trimOffsetLeft,trimOffsetTop}=info;
        assert(width>1&&height>1&&info.channels===4,'Empty or opaque atlas wash');
        // Sample the smooth wash at least three times across two standard
        // deviations. The sharp coastline is still clipped at display scale.
        const step=Math.max(1,Math.min(8,Math.floor(sigma/1.5)));
        const webp=await sharp(data,{raw:info}).resize(Math.ceil(width/step),Math.ceil(height/step),{fit:'fill'})
          .webp({quality:85,alphaQuality:95,effort:5}).toBuffer();
        defs.set(id,'<image id="'+id+'" x="'+(-trimOffsetLeft)+'" y="'+(-trimOffsetTop)+'" width="'+width+'" height="'+height+
          '" preserveAspectRatio="none" href="data:image/webp;base64,'+webp.toString('base64')+'"/>');
        baked.set(layer,id);
      }
      node.outerHTML='<use xlink:href="#'+baked.get(layer)+'"></use>';
    }
    symbols.data[i]=svg.innerHTML;
  }
  dom.window.close();
}
function sprite(terrain,{symbols,groups,defs},edition,kind='towns'){
  const block=(id,body)=>'<g id="'+id+'">'+body+'</g>';
  const use=id=>'<use xlink:href="#'+id+'"/>';
  // Each epoch loads only the symbols it actually references.
  for(const el of all(terrain,'[id]'))if(!defs.has(el.id))defs.set(el.id,el.outerHTML);
  const prefix='atlas-'+edition+(kind==='towns'?'-':'-'+kind+'-');
  const art=wrap('<defs>'+referencedDefs(symbols.data,defs)+
    symbols.data.map((s,i)=>block('piece-'+i,s)).join('')+'</defs>'+
    groups.data.map((group,i)=>block(kind+'-'+i,group.map(n=>use('piece-'+n)).join(''))).join(''))
    .replace(/ data-[\w-]+="[^"]*"/g,'')
    .replace(/( id="|href="#|url\(#)/g,'$1'+prefix);
  assert(!art.includes('<text'),'Unexpected <text> in '+edition+' '+kind);
  return art;
}

async function main(){
  const source=path.join(root,'地图推演');
  const config=JSON.parse(fs.readFileSync(path.join(source,'制图资料/分期政区.json'),'utf8'));
  const periods=[],editions={},art=new Map();
  const year=k=>Number(k.match(/\d+/)?.[0]||0);
  const eraFolder=(era,key)=>era===0?'史前':'第'+'一二三四五'[era-1]+'纪·'+key;
  const orderOf=prefix=>Object.keys(config.years)
    .filter(k=>k.startsWith(prefix))
    .map(k=>{const s=k.slice(prefix.length);return /\d$/.test(s)?s+'年':s;});
  const fifthKeys=fs.readdirSync(source).filter(n=>n.startsWith('第五纪·')).map(n=>n.slice(4))
    .sort((a,b)=>year(a)-year(b)||b.length-a.length);
  const fourthKeys=fs.readdirSync(source).filter(n=>n.startsWith('第四纪·')).map(n=>n.slice(4))
    .sort((a,b)=>year(a)-year(b)||b.length-a.length);
  // Process Fifth Epoch first so its contours sit at the front of the shared
  // line pool (initial homepage payload), followed by Fourth, then early eras.
  const batches=[
    {id:'5',stem:'fifth',items:fifthKeys.map(key=>({era:5,key}))},
    {id:'4',stem:'fourth',items:[
      ...fourthKeys.map(key=>({era:4,key})),
      {era:3,key:'大灾变'}
    ]},
    {id:'3',stem:'third',items:[
      {era:2,key:'2561年'},
      ...orderOf('第三纪·').filter(k=>k!=='大灾变').map(key=>({era:3,key}))
    ]},
    {id:'2',stem:'second',items:[
      {era:1,key:'566年'},
      ...orderOf('第二纪·').filter(k=>k!=='2561年').map(key=>({era:2,key}))
    ]},
    {id:'1',stem:'first',items:[{era:1,key:'564年'}]},
    {id:'0',stem:'prehistory',items:[{era:0,key:'史前'}]}
  ];
  const terrainByEdition=new Map();
  let thirdBase;
  for(const {id,stem,items} of batches){
    const townSprites={symbols:pool(),groups:pool(),defs:new Map()};
    const polSprites={symbols:pool(),groups:pool(),defs:new Map(),defPool:pool(),pathPool:pool()};
    let terrain;
    for(const {era,key} of items){
      const dir=eraFolder(era,key);
      const page=read(path.join(source,dir,'世界地图.html'));
      const frame=worldSvg(page);
      const base=frame.querySelector('[data-terrain]');
      if(!terrain)terrain=base.cloneNode(true);
      else assert.equal(base.outerHTML===terrain.outerHTML,true,'Incompatible terrain: '+dir);
      const townIndex=towns(frame,townSprites);
      const polIndex=era>0&&era<4?politics(frame,polSprites):null;
      const entry={era,edition:id,...geometry(frame,era,key),labels:layout(frame,era)};
      if(townIndex!=null)entry.towns=townIndex;
      if(polIndex!=null)entry.politics=polIndex;
      const scene=scenes.add(entry);
      const period={era,key,scene};
      if(era>0&&era<5){
        const stage=page.title.split(' · ').slice(1).join(' · ').replace(/世界地图$/,'').trim();
        if(stage)period.stage=stage;
      }
      periods.push(period);
      page.defaultView.close();
    }
    assert(terrain,'Missing atlas '+stem);
    terrainByEdition.set(id,terrain);
    const file='images/maps/'+stem;
    const revision='?v='+createHash('sha256').update(terrain.outerHTML).digest('hex').slice(0,12);
    const base=await sharp(Buffer.from(relief(terrain)),{limitInputPixels:35000000}).png().toBuffer();
    const edition=editions[id]={};
    if(id==='2'){
      const {surface,detail}=editions[3];
      const {image,box}=await islandPatch(base,thirdBase);
      const patch=file+'-island.webp';
      art.set(patch,image);
      Object.assign(edition,{surface,detail,patch:patch+revision,patchBox:box});
      thirdBase=null;
    }else{
      if(id==='3')thirdBase=base;
      const surface=file+'-overview.webp',detail=file+'.webp';
      art.set(surface,await sharp(base).resize(Math.round(viewBox[2]*1.5)).webp({quality:85,effort:5,smartSubsample:true}).toBuffer());
      art.set(detail,await sharp(base).webp({quality:91,effort:5,smartSubsample:true}).toBuffer());
      Object.assign(edition,{surface:surface+revision,detail:detail+revision});
    }
    for(const [kind,sprites] of [['towns',townSprites],['politics',polSprites]]){
      if(!sprites.groups.data.length)continue;
      if(id==='2'&&kind==='politics')await bakeWashes(sprites);
      const filename=file+'-'+kind+'.svg',svg=sprite(terrain,sprites,id,kind);
      art.set(filename,svg);
      edition[kind]=filename+'?v='+createHash('sha256').update(svg).digest('hex').slice(0,12);
    }
    console.log(stem,items.map(i=>i.era+':'+i.key),townSprites.groups.data.length+' towns,',polSprites.groups.data.length+' politics');
  }
  const distanceFile='images/maps/migration.png';
  const distances=await distanceAtlas(terrainByEdition.get('0'),terrainByEdition.get('1'),viewBox);
  art.set(distanceFile,distances);
  editions[0].distances=distanceFile+'?v='+createHash('sha256').update(distances).digest('hex').slice(0,12);
  const periodOrder=new Map([
    ...[
      '0:史前',
      ...orderOf('第一纪·').map(k=>'1:'+k),
      ...orderOf('第二纪·').map(k=>'2:'+k),
      ...orderOf('第三纪·').map(k=>'3:'+k),
      ...fourthKeys.map(k=>'4:'+k),
      ...fifthKeys.map(k=>'5:'+k)
    ].map((id,i)=>[id,i])
  ]);
  periods.sort((a,b)=>(periodOrder.get(a.era+':'+a.key)??999)-(periodOrder.get(b.era+':'+b.key)??999));
  const atlas={viewBox,sea,editions,periods,scenes:scenes.data,lines:lines.data,labels:labels.data};
  fs.mkdirSync(folder,{recursive:true});
  for(const [file,data] of art)fs.writeFileSync(path.join(folder,path.basename(file)),data);
  fs.writeFileSync(output,JSON.stringify(atlas,null,2)+'\n');
  console.log(lines.data.length+' contours, '+labels.data.length+' labels');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
