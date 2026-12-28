/* Shared transport format: geometry arcs and recurring records are sent once. */
(() => {
  'use strict';
  const geometryCompiler=typeof module==='object'&&module.exports?require('./map-geometry'):window.LotmMapGeometry;
  const collections=['regions','cities','annotations','landforms','barriers','geography'];
  function encode(model){
    const arcs=[],arcIndex=new Map(),records=[],recordIndex=new Map();
    function intern(value,table,index){
      const key=JSON.stringify(value);
      if(!index.has(key)){index.set(key,table.length);table.push(value);}
      return index.get(key);
    }
    function geometry(value){
      const {viewBox,coasts,curveTension,smoothing,labels,pointLabels}=value;
      const shapes=Object.fromEntries(Object.entries(value.shapes).map(([id,shape])=>{
        const {path,arcIds,...source}=shape;return [id,source];
      }));
      return {version:2,viewBox,coasts,curveTension,smoothing,labels,pointLabels,shapes,
        arcs:value.arcs.map(({path,strokePath,...arc})=>intern(arc,arcs,arcIndex))};
    }
    const base=geometry(model.geometry);
    const variants=Object.fromEntries(Object.entries(model.variants).map(([id,value])=>{
      const packed=geometry(value);
      for(const key of ['viewBox','coasts','curveTension','smoothing','labels','pointLabels'])if(JSON.stringify(packed[key])===JSON.stringify(base[key]))delete packed[key];
      return [id,packed];
    }));
    const basemaps=Object.fromEntries(Object.entries(model.basemaps).map(([id,value])=>[id,geometry(value)]));
    const checkpoints=model.checkpoints.map(c=>{
      const packed={...c};
      // Former territories already identify their shape and historical geometry.
      for(const key of collections)packed[key]=(c[key]||[]).map(({outlinePaths,...value})=>intern(value,records,recordIndex));
      return packed;
    });
    return {format:'lotm-map-shared-v1',arcs,records,geometry:base,variants,basemaps,checkpoints,labels:model.labels,atlas:model.atlas};
  }
  // Fifth Epoch contours are interned first. Common coastlines stay in the
  // opening payload and later requests only transfer the remaining contours.
  function splitArchive(packed){
    const {arcs,geometry,basemaps,variants,atlas,...rest}=packed;
    const used=atlas.scenes.filter(s=>s.era===5).flatMap(s=>
      [...s.areas,...s.borders,...s.routes].map(p=>p.d));
    const count=Math.max(...used)+1;
    return {
      initial:{...rest,geometry:{viewBox:geometry.viewBox},atlas:{...atlas,lines:atlas.lines.slice(0,count)}},
      archive:{early:{arcs,geometry,basemaps,variants},fourth:{lines:atlas.lines.slice(count)}}
    };
  }
  function decode(data){
    if(data.format!=='lotm-map-shared-v1')throw Error('Unsupported map data format');
    function geometry(value){
      // Transport references must be resolved before the shared compiler validates rings.
      const arcs=value.arcs.map(id=>{
        if(!Number.isInteger(id)||!data.arcs[id])throw Error('Invalid map arc reference');
        return data.arcs[id];
      });
      // City offsets are already validated against points during model construction.
      const {pointLabels,...source}=value;
      return {...geometryCompiler.compileGeometry({...source,arcs}),pointLabels};
    }
    const base={viewBox:data.geometry.viewBox},variants={},basemaps={};
    function lazyGeometries(result,values,defaults){
      for(const [id,value] of Object.entries(values)){
        let compiled;
        Object.defineProperty(result,id,{enumerable:true,get:()=>compiled??=geometry({...defaults,...value})});
      }
    }
    const book=data.atlas;
    const initialLines=book?.lines.length;
    function restore(archive){
      if(archive.lines){
        if(book.lines.length===initialLines)book.lines.push(...archive.lines);
        return;
      }
      if(base.shapes)return;
      data.arcs=archive.arcs;
      Object.assign(base,geometry(archive.geometry));
      lazyGeometries(variants,archive.variants,archive.geometry);
      lazyGeometries(basemaps,archive.basemaps);
    }
    if(data.arcs)restore(data);
    const records=data.records.map(record=>{
      if(!record.outline)return record;
      const {variant,shape}=record.outline;
      let paths;
      return {...record,get outlinePaths(){
        const g=variant?variants[variant]:base;
        return paths??=g.shapes[shape].arcIds.map(id=>g.arcs[id].path);
      }};
    });
    const scenes=book?.scenes.map((scene,index)=>{
      const ed=scene.edition??scene.era;
      const assets=book.editions[ed];
      return {index,edition:String(ed),era:scene.era,sea:book.sea,viewBox:assets.viewBox||data.geometry.viewBox,...assets,
        towns:scene.towns!=null&&assets.towns?assets.towns+'#atlas-'+ed+'-towns-'+scene.towns:null,
        politics:scene.politics!=null&&assets.politics?assets.politics+'#atlas-'+ed+'-politics-politics-'+scene.politics:null,
        contacts:scene.contacts.map(c=>({...c,get mask(){return book.lines[c.clip];}})),
        routes:scene.routes.map(r=>({...r,get d(){return book.lines[r.d];}})),
        marks:scene.marks,labels:scene.labels.map(i=>book.labels[i]),
        areas:scene.areas.map(a=>({...a,get d(){return book.lines[a.d];}})),
        borders:scene.borders.map(b=>({...b,get d(){return book.lines[b.d];}}))};
    });
    const checkpoints=data.checkpoints.map(c=>{
      const restored={...c};
      if(c.atlas!=null){
        if(!scenes?.[c.atlas])throw Error('Invalid atlas scene reference');
        restored.atlas=scenes[c.atlas];
      }
      for(const key of collections)restored[key]=c[key].map(id=>{
        if(!Number.isInteger(id)||!records[id])throw Error('Invalid map record reference');
        return records[id];
      });
      return restored;
    });
    return {geometry:base,variants,basemaps,checkpoints,labels:data.labels,archive:data.archive,restore};
  }
  // A filled region already labels its own former territory. Keep the source
  // annotation for checkpoints without that fill, but render the name once.
  function visibleAnnotations(checkpoint){
    return checkpoint.annotations.filter(a=>!checkpoint.regions.some(r=>
      a.outline?.shape===r.shape&&a.name===r.title&&a.sourcePath===r.sourcePath));
  }
  // Screen-space label selection is shared by settled and animated scenes.
  // Prefer authored positions. Only text can move around a fixed marker.
  function selectLabels(candidates,gap=3,offsets){
    const accepted=[];
    for(const item of candidates.slice().sort((a,b)=>a.priority-b.priority||a.index-b.index)){
      const {box,point,index}=item;
      const space=item.seat?Math.min(gap,3):gap;
      const fits=a=>!accepted.some(b=>a.left<b.right+space&&a.right+space>b.left&&a.top<b.bottom+space&&a.bottom+space>b.top);
      if(fits(box)){accepted.push({index,left:box.left,right:box.right,top:box.top,bottom:box.bottom});continue;}
      if(!offsets||(!point&&!item.area))continue;
      const w=box.width/2,h=box.height/2;
      // A short nudge is enough for adjacent regions on compact screens.
      // A named seat can instead move around its fixed point, never the reverse.
      const origin=point||{x:box.left+w,y:box.top+h};
      const options=[];
      if(item.seat){
        const side=box.left+w<point.x?-1:1;
        for(const sign of [side,-side]){
          for(const pad of [8,15,22,29]){
            for(const y of [0,5,-5,10,-10,h+8,-h-8,22,-22])options.push([sign*(w+pad),y]);
          }
        }
        for(const pad of [8,14,21])options.push([0,h+pad],[0,-h-pad]);
      }else if(point){
        options.push([0,h+8],[-w-8,0],[w+8,0],[0,-h-8]);
      }else{
        const limit=Math.min(22,w*.7);
        options.push([6,0],[-6,0],[0,6],[0,-6],[12,0],[-12,0],[limit,0],[-limit,0]);
      }
      for(const [x,y] of options){
        const left=origin.x+x-w,top=origin.y+y-h;
        const alt={index,left,top,right:left+box.width,bottom:top+box.height};
        if(!fits(alt))continue;
        accepted.push(alt);
        offsets.set(index,[left-box.left,top-box.top]);
        break;
      }
    }
    return accepted.map(item=>item.index);
  }
  // Measure in CSS pixels, including across the seam of a repeated world.
  function cityDistance(a,b,width,scale){
    const dx=Math.abs(a[0]-b[0])%width;
    return Math.hypot(Math.min(dx,width-dx),a[1]-b[1])*scale;
  }
  const cityRadius=touch=>touch?22:12;
  // The readout and hit testing share the same percentage of the fitted view.
  const interactionZoom={region:150,city:190};
  const zoomPercent=zoom=>Math.floor(zoom*100+1e-9);
  function interactionLevel(zoom){
    const percent=zoomPercent(zoom);
    if(percent>=interactionZoom.city)return 2;
    if(percent>=interactionZoom.region)return 1;
    return 0;
  }
  function cityHit(cities,point,width,scale,active=null,touch=false){
    let nearest=null,best=Infinity;
    for(const city of cities){
      const d=cityDistance(city.at,point,width,scale);
      if(d<best){nearest=city;best=d;}
    }
    // A deliberate tap always chooses the closest point. Hover has a larger
    // exit radius and a small dead band between neighbouring targets.
    const radius=cityRadius(touch);
    if(active&&!touch){
      const distance=cityDistance(active.at,point,width,scale);
      if(distance<=20&&(best>radius||distance<=best+3))return active;
    }
    return best<=radius?nearest:null;
  }
  const api={encode,decode,splitArchive,visibleAnnotations,selectLabels,cityDistance,cityRadius,cityHit,interactionLevel,interactionZoom,zoomPercent};
  if(typeof module==='object'&&module.exports)module.exports=api;else window.LotmMapData=api;
})();
