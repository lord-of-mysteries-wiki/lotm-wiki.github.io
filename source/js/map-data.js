/* Shared transport format: geometry arcs and recurring records are sent once. */
(() => {
  'use strict';
  const geometryCompiler=typeof module==='object'&&module.exports?require('../../tools/lib/map-geometry'):null;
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
    const checkpoints=model.checkpoints.map(c=>{
      const packed={...c};
      // Former territories already identify their shape and historical geometry.
      for(const key of collections)packed[key]=(c[key]||[]).map(({outlinePaths,...value})=>intern(value,records,recordIndex));
      return packed;
    });
    const shared={format:'lotm-map-shared-v1',records,checkpoints,labels:model.labels};
    // The interactive atlas already owns every outline. Keep the topology
    // round trip for checking source geometry without shipping it to visitors.
    if(model.atlas)return {...shared,geometry:{viewBox:model.geometry.viewBox},atlas:model.atlas};
    const base=geometry(model.geometry);
    const variants=Object.fromEntries(Object.entries(model.variants).map(([id,value])=>{
      const packed=geometry(value);
      for(const key of ['viewBox','coasts','curveTension','smoothing','labels','pointLabels'])if(JSON.stringify(packed[key])===JSON.stringify(base[key]))delete packed[key];
      return [id,packed];
    }));
    const basemaps=Object.fromEntries(Object.entries(model.basemaps).map(([id,value])=>[id,geometry(value)]));
    return {...shared,arcs,geometry:base,variants,basemaps};
  }
  // Atlas polylines use hundredths of a map unit. Encode successive coordinate
  // differences, retaining the original choice of fixed or trimmed decimals.
  // Untagged paths (including pages built before this codec) remain plain SVG.
  function unpackLine(line){
    const fixed=line[0]==='=';
    if(!fixed&&line[0]!=='!')return line;
    let x=0,y=0;
    const format=n=>fixed?(n/100).toFixed(2):n/100;
    return line.slice(1).replace(/([ML])(-?\d+) (-?\d+)/g,(_,op,dx,dy)=>
      op+format(x+=Number(dx))+' '+format(y+=Number(dy)));
  }
  function packLine(line){
    if(!/^(?:[ML]-?\d+(?:\.\d{1,2})? -?\d+(?:\.\d{1,2})?|Z)+$/.test(line))return line;
    let x=0,y=0;
    const deltas=line.replace(/([ML])(-?[\d.]+) (-?[\d.]+)/g,(_,op,a,b)=>{
      const u=Math.round(100*a),v=Math.round(100*b);
      const pair=op+(u-x)+' '+(v-y);
      x=u;y=v;
      return pair;
    });
    if(deltas.length+1>=line.length)return line;
    // Borders are matched by their exact path strings during transitions.
    for(const tag of ['!','='])if(unpackLine(tag+deltas)===line)return tag+deltas;
    return line;
  }
  const lastLine=scene=>Math.max(-1,...[...scene.areas,...scene.borders,...scene.routes].map(p=>p.d),
    ...scene.contacts.map(c=>c.clip??-1));

  // Fifth Epoch contours are interned first. Common coastlines stay in the
  // opening payload and later requests only transfer the remaining contours.
  function splitArchive(packed){
    const {atlas,...rest}=packed;
    const count=Math.max(-1,...atlas.scenes.filter(s=>s.era===5).map(lastLine))+1;
    const lines=atlas.lines.map(packLine);
    return {
      initial:{...rest,atlas:{...atlas,lines:lines.slice(0,count)}},
      archive:{fourth:{lines:lines.slice(count)}}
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
    const lines=book?.lines.slice(),initialLines=lines?.length,decodedLines=[];
    function lineAt(index){
      if(lines[index]==null)return;
      return decodedLines[index]??=unpackLine(lines[index]);
    }
    function restore(archive){
      if(lines.length===initialLines)lines.push(...archive.lines);
    }
    if(data.arcs){
      Object.assign(base,geometry(data.geometry));
      lazyGeometries(variants,data.variants,data.geometry);
      lazyGeometries(basemaps,data.basemaps);
    }
    const records=data.records.map(record=>{
      if(book||!record.outline)return record;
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
      const last=lastLine(scene);
      return {index,edition:String(ed),era:scene.era,sea:book.sea,viewBox:assets.viewBox||data.geometry.viewBox,...assets,
        get needsLines(){return last>=lines.length;},
        towns:scene.towns!=null&&assets.towns?assets.towns+'#atlas-'+ed+'-towns-'+scene.towns:null,
        politics:scene.politics!=null&&assets.politics?assets.politics+'#atlas-'+ed+'-politics-politics-'+scene.politics:null,
        contacts:scene.contacts.map(c=>({...c,get mask(){return lineAt(c.clip);}})),
        routes:scene.routes.map(r=>({...r,get d(){return lineAt(r.d);}})),
        marks:scene.marks,labels:scene.labels.map(i=>book.labels[i]),
        areas:scene.areas.map(a=>({...a,get d(){return lineAt(a.d);}})),
        borders:scene.borders.map(b=>({...b,get d(){return lineAt(b.d);}}))};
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
  function labelPixels(size,scale){
    return Math.min(size*1.8,Math.max(size>=15?15:11,size*scale));
  }
  // Fit brief captions first, then give each recurring physical name a
  // single anchor across all periods. Never move the feature or its pin.
  function overviewPositions(checkpoints,scale){
    const groups=new Map(),result=new Map();
    for(const {atlas} of checkpoints){
      if(!atlas)continue;
      const fixed=atlas.labels.filter(l=>!l.detail&&(l.layer!=='cities'||l.political))
        .map(l=>l.political?.at?{...l,...l.political}:l);
      const routes=(atlas.routes||[]).map(r=>({name:r.name,at:r.at,size:12,route:true}));
      for(const label of [...fixed,...routes]){
        const {name,at,layer}=label;
        if(layer==='cities'||(layer==='countries'&&label.size>=13))continue;
        if(label.islet||label.point||name.endsWith('岛'))continue;
        if(!groups.has(name)){
          const rank=label.route||layer==='countries'?0:name.endsWith('大陆')?1:2;
          groups.set(name,{name,label,rank,scenes:[]});
        }
        const group=groups.get(name);
        // A change of location (e.g. an island sinking) is intentional.
        if(at[0]!==group.label.at[0]||at[1]!==group.label.at[1])group.multiple=true;
        group.scenes.push(fixed);
      }
    }
    const order=[...groups.values()].sort((a,b)=>a.rank-b.rank||(a.name<b.name?-1:1));
    for(const {name,label,rank,scenes,multiple} of order){
      if(multiple||(rank===2&&scenes.length<3)||(label.layer==='countries'&&scenes.length>1))continue;
      const [x,y]=label.at,em=labelPixels(label.size,scale);
      // Continents have more room. Keep other titles near their subject.
      const limit=rank===0?(label.route?36:28):rank===1?4*Math.floor(label.size):14;
      const nearby=[];
      for(const scene of scenes)for(const other of scene){
        if(other.name===name)continue;
        if(rank===1&&other.layer==='terrain')continue;
        const [u,v]=result.get(other.name)||other.at;
        const size=labelPixels(other.size,scale);
        const h=((em+size)*.72+4)/scale;
        if(Math.abs(v-y)>limit+h)continue;
        const w=((em*name.length+size*other.name.length)/2+4)/scale;
        if(Math.abs(u-x)<=limit+w)nearby.push({u,v,w,h});
      }
      function free(a,b){
        return nearby.every(({u,v,w,h})=>Math.abs(a-u)>w||Math.abs(b-v)>h);
      }
      result.set(name,label.at);
      if(free(x,y))continue;
      // If no common slot fits, leave the caption on its feature and
      // let the normal per-view collision check choose what is visible.
      let distance=limit*limit+1;
      for(let dx=-limit;dx<=limit;dx+=2)for(let dy=-limit;dy<=limit;dy+=2){
        const d=dx*dx+dy*dy;
        if(label.layer==='terrain'&&Math.abs(dy)>10)continue;
        if(d>=distance||!free(x+dx,y+dy))continue;
        distance=d;
        result.set(name,[x+dx,y+dy]);
      }
    }
    return result;
  }
  // Resolve a caption only once. The renderer and the comparison between
  // neighbouring dates must see the same political names and city offsets.
  function atlasCaptions(frame,enabled){
    const {labels,routes=[]}=frame.atlas;
    const countries=enabled.has('countries'),cities=enabled.has('cities');
    const points=new Map(frame.cities.map(city=>[city.id,city.at]));
    const rows=countries?routes.map(r=>({name:r.name,at:r.at,layer:'countries',size:12,route:true})):[];
    for(const source of labels){
      let label=source;
      if(label.layer==='cities'){
        const point=points.get(label.city)||label.point;
        if(label.political&&countries&&(!cities||label.seat)){
          label={...label,...label.political,point};
          if(!cities)label={...label,city:null,layer:'countries'};
        }else label={...label,point,seat:false};
      }else if(label.political&&countries){
        if(label.layer==='terrain')label={...label,landName:true};
        if(!enabled.has(label.layer))label={...label,layer:'countries'};
      }
      if(enabled.has(label.layer))rows.push(label);
    }
    return rows;
  }
  function captionPriority(l){
    if(l.seat||l.route)return 1.5;
    if(l.landName)return 1.75;
    if(l.layer==='countries')return l.size>=13?1:1.25;
    if(l.capital||l.size>=13)return 2;
    return l.layer==='regions'?4:l.layer==='terrain'?5:3;
  }
  function cityCaptionOffset(delta,scale){
    return Math.abs(delta)<15?delta:delta*Math.max(1,1.1/scale);
  }
  function captionLayout(frames,anchors,scale,detail,bounds,measure){
    const tracks=new Map();
    const scenes=frames.map((rows,date)=>{
      const scene=new Map();
      for(const label of rows){
        if(label.detail&&!detail)continue;
        const {name,layer}=label;
        const at=layer!=='cities'&&anchors.get(name);
        const [u,v]=at||label.at;
        const y=scale*(label.city?label.point[1]+cityCaptionOffset(v-label.point[1],scale):v);
        const x=u*scale;
        const [width,height]=measure(name,labelPixels(label.size,scale),layer);
        const box={width,height,left:x-width/2,right:x+width/2,top:y-height/2,bottom:y+height/2};
        const point=(label.capital||label.seat)&&{x:label.point[0]*scale,y:label.point[1]*scale};
        const priority=captionPriority(label);
        const item={key:name,index:name,priority,box,point,seat:label.seat,
          geography:layer==='terrain'||layer==='regions',area:layer==='countries'&&priority<=1.25,
          dx:0,dy:0,visible:false};
        scene.set(name,item);
        if(!tracks.has(name))tracks.set(name,[]);
        tracks.get(name)[date]=item;
      }
      return scene;
    });
    for(const track of tracks.values()){
      const frequency=track.filter(Boolean).length;
      for(const item of track)if(item)item.frequency=frequency;
    }
    // The fitted world can be less than 500 CSS pixels wide in landscape.
    // Tighten the overview, but reserve the full gap around city markers.
    const gap=scale<.5&&!frames.some(rows=>rows.some(l=>l.city))?Math.max(4,12*scale):6;
    for(const scene of scenes){
      const offsets=new Map();
      const candidates=Array.from(scene.values());
      for(const key of selectLabels(candidates,gap,offsets,bounds)){
        const item=scene.get(key);
        item.visible=true;
        if(offsets.has(key))[item.dx,item.dy]=offsets.get(key);
      }
    }
    stabilizeCaptions(scenes,tracks,scale,bounds,detail);
    return scenes;
  }
  function captionOverlap(a,b,dx=a.dx,dy=a.dy,pad=3){
    return a.box.left+dx<b.box.right+b.dx+pad&&a.box.right+dx+pad>b.box.left+b.dx&&
      a.box.top+dy<b.box.bottom+b.dy+pad&&a.box.bottom+dy+pad>b.box.top+b.dy;
  }
  // Only compare dates on which the name actually exists. Founding,
  // renaming and abandonment are not gaps in the layout.
  function stabilizeCaptions(scenes,tracks,scale,bounds,detail){
    const unit=Math.max(.88,Math.min(scale,1.8)),offsets=[];
    for(let x=-16;x<=16;x+=2)for(let y=-16;y<=16;y+=2){
      if(x*x+y*y<=256)offsets.push([x*unit,y*unit,x*x+y*y]);
    }
    offsets.sort((a,b)=>a[2]-b[2]);
    const isolated=(track,i)=>track[i-1]&&track[i+1]&&track[i-1].visible===track[i+1].visible&&
      track[i].visible!==track[i-1].visible;
    const inside=(item,dx)=>item.box.left+dx>=bounds.left+3&&item.box.right+dx<=bounds.right-3;
    function fits(item,i,dx,dy){
      if(!inside(item,dx))return false;
      for(const b of scenes[i].values())if(b!==item&&b.visible&&captionOverlap(item,b,dx,dy))return false;
      return true;
    }
    // If one temporary area name covers a permanent feature, move the
    // caption off the feature before considering a new geographic anchor.
    // Allow small movements on both sides of a conflict. Test the whole
    // neighbourhood first so a failed placement cannot disturb other names.
    function makeRoom(item,i,adjust=false){
      const others=Array.from(scenes[i].values()).filter(b=>b.visible&&captionOverlap(item,b,0,0,16*unit+3));
      for(const [dx,dy,d] of offsets){
        if(!adjust&&d)break;
        if(!inside(item,dx))continue;
        const changes=[],target={...item,dx,dy};
        let blocked=false;
        for(const b of others){
          if(!captionOverlap(item,b,dx,dy))continue;
          if(!b.area&&!item.area&&!adjust){blocked=true;break;}
          const limit=Math.max(324*unit*unit,b.dx*b.dx+b.dy*b.dy);
          const found=offsets.find(([x,y])=>{
            const u=b.dx+x,v=b.dy+y;
            return u*u+v*v<=limit&&!captionOverlap(b,target,u,v)&&fits(b,i,u,v);
          });
          if(!found){blocked=true;break;}
          changes.push([b,b.dx,b.dy]);
          b.dx+=found[0];b.dy+=found[1];
        }
        if(!blocked){item.dx=dx;item.dy=dy;item.visible=true;return true;}
        for(const [b,x,y] of changes){b.dx=x;b.dy=y;}
      }
      return false;
    }
    const ordered=Array.from(tracks.values()).filter(track=>track.some((row,i)=>isolated(track,i)))
      .sort((a,b)=>a.find(Boolean).priority-b.find(Boolean).priority);
    // Extending a run can leave one slot on its other side. Revisit once.
    for(let pass=0;pass<2;pass++)for(const track of ordered){
      for(let i=1;i<track.length-1;i++){
        const item=track[i];
        if(!item||!isolated(track,i))continue;
        if(!item.visible&&makeRoom(item,i))continue;
        // Try one displacement for the entire visible run around the gap.
        let start=i-1,end=i+1;
        while(track[start-1]?.visible)start--;
        while(track[end+1]?.visible)end++;
        const shared=offsets.find(([x,y])=>{
          for(let j=start;j<=end;j++){
            const row=track[j];
            if(!fits(row,j,row.dx+x,row.dy+y))return false;
          }
          return true;
        });
        if(shared){
          const [x,y]=shared;
          while(track[start-1]&&fits(track[start-1],start-1,track[start-1].dx+x,track[start-1].dy+y))start--;
          while(track[end+1]&&fits(track[end+1],end+1,track[end+1].dx+x,track[end+1].dy+y))end++;
          for(let j=start;j<=end;j++){
            const row=track[j];
            row.visible=true;row.dx+=x;row.dy+=y;
          }
          continue;
        }
        for(const j of item.visible?[i-1,i+1]:[i]){
          const row=track[j];
          const found=offsets.find(([x,y])=>fits(row,j,x,y));
          if(found){[row.dx,row.dy]=found;row.visible=true;}
          else makeRoom(row,j,true);
        }
        // A single free slot between two crowded maps should not produce
        // a flash of secondary text. Keep its marker and detail view.
        if(item.visible&&isolated(track,i)&&item.priority>=3)item.visible=false;
      }
    }
    // At detail zoom, a longer country name can still obscure a feature
    // for several dates. Only restore a whole run at one nearby position.
    if(!detail)return;
    for(const track of tracks.values()){
      if(track.some(t=>!t.geography)||!track.some(t=>t.visible))continue;
      for(let i=0;i<track.length;i++){
        if(!track[i]||track[i].visible)continue;
        let start=i;
        while(track[i+1]?.visible===false)i++;
        if(!track[start-1]?.visible&&!track[i+1]?.visible)continue;
        const run=track.slice(start,i+1);
        const move=offsets.find(([x,y,d])=>d*unit*unit<=100*scale*scale&&
          run.every((t,j)=>fits(t,start+j,x,y)));
        if(!move)continue;
        const [dx,dy]=move;
        let end=i;
        while(track[start-1]?.visible&&fits(track[start-1],start-1,dx,dy))start--;
        while(track[end+1]?.visible&&fits(track[end+1],end+1,dx,dy))end++;
        for(let j=start;j<=end;j++)Object.assign(track[j],{visible:true,dx,dy});
      }
    }
  }
  // Screen-space label selection is shared by settled and animated scenes.
  // Prefer authored positions. Only text can move around a fixed marker.
  function selectLabels(candidates,gap=3,offsets,bounds){
    const accepted=[];
    // An insertion in one epoch must not decide which of two unchanged
    // names wins a collision. Retain index order for non-atlas callers.
    const compare=(a,b)=>{
      const left=a.key||'',right=b.key||'';
      return a.priority-b.priority||(b.frequency||0)-(a.frequency||0)||
        (left===right?a.index-b.index:left<right?-1:1);
    };
    for(const item of candidates.slice().sort(compare)){
      const {box,point,index}=item;
      const space=item.seat||item.geography?Math.min(gap,3):gap;
      // A caption crossing the world seam would be cut by the next copy's sea.
      const fits=a=>(!bounds||(a.left>=bounds.left+space&&a.right<=bounds.right-space))&&
        !accepted.some(b=>a.left<b.right+space&&a.right+space>b.left&&a.top<b.bottom+space&&a.bottom+space>b.top);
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
        options.push([6,0],[-6,0],[0,6],[0,-6],[12,0],[-12,0],[limit,0],[-limit,0],[0,10],[0,-10],[0,14],[0,-14],[10,10],[-10,10],[10,-10],[-10,-10]);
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
  const api={encode,decode,splitArchive,visibleAnnotations,selectLabels,overviewPositions,atlasCaptions,captionLayout,captionOverlap,cityCaptionOffset,labelPixels,cityDistance,cityRadius,cityHit,interactionLevel,interactionZoom,zoomPercent};
  if(typeof module==='object'&&module.exports)module.exports=api;else window.LotmMapData=api;
})();
