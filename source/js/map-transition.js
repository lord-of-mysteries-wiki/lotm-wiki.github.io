/* Shared territorial reveal, border drawing and coastline migration. */
(() => {
  'use strict';
  const ns='http://www.w3.org/2000/svg';
  const el=(tag,attrs={})=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
  // Measure displayed frame time rather than jumping to wall-clock progress.
  // A suspended tab or a long frame slows the animation instead of skipping it.
  function advanceFrame(clock,time,duration){
    if(clock.last!==null)clock.elapsed+=Math.min(50,Math.max(0,time-clock.last));
    clock.last=time;
    return Math.min(1,clock.elapsed/duration);
  }
  // Compact only adjacent, visually identical snapshots in the same epoch.
  // Original event records remain untouched; redirects preserve sourced transitions.
  function compactCheckpoints(input){
    const signature=c=>JSON.stringify({era:c.era,geometry:c.geometryVariant,basemap:c.basemap,art:c.atlas?.surface,
      regions:c.regions.map(r=>[r.shape,r.title,r.certainty,r.colors]),
      cities:c.cities.map(r=>[r.id,r.name,r.at]),annotations:c.annotations.map(r=>[r.name,r.at,r.outline]),
      geography:(c.geography||[]).map(r=>[r.id,r.name,r.at]),barriers:(c.barriers||[]).map(r=>[r.geometry,r.name]),landforms:c.landforms.map(r=>[r.geometry,r.name,r.type])});
    const output=[],aliases=new Map();
    for(const item of input){
      const previous=output.at(-1);
      if(previous&&!item.atlas&&signature(previous)===signature(item)){
        previous.mergedThrough=item;aliases.set(item.id,previous.id);continue;
      }
      const next={...item};
      if(item.transition&&aliases.has(item.transition.from))next.transition={...item.transition,from:aliases.get(item.transition.from)};
      output.push(next);
    }
    return output;
  }
  function yearRange(c){
    if(c.era===0)return null;
    const m=c.era===5?c.date?.match(/^(\d+)/):c.label?.match(/(\d+)(?:\s*[-–—至]\s*(\d+))?年/);
    if(!m)return null;
    const end=c.mergedThrough?yearRange(c.mergedThrough)?.[1]:null;
    return [Number(m[1]),end??Number(m[2]||m[1])];
  }
  // The axis uses full spans even though each tick shows only its first year.
  function timelineLayout(checkpoints,minimumGaps=[]){
    const epochs=[...new Set(checkpoints.map(c=>c.era))];
    const groups=epochs.map(era=>{
      const indices=checkpoints.flatMap((c,i)=>c.era===era?[i]:[]);
      const ranges=indices.map(i=>yearRange(checkpoints[i]));
      const known=ranges.filter(Boolean),span=known.length?Math.max(...known.map(r=>r[1]))-Math.min(...known.map(r=>r[0])):0;
      return {era,indices,ranges,weight:era===0?16:24+Math.sqrt(span)};
    });
    const total=groups.reduce((sum,g)=>sum+g.weight,0),positions=[];let offset=0;
    const bands=groups.map((g,groupIndex)=>{
      const width=g.weight/total*1000,start=offset;offset+=width;
      const gaps=g.indices.slice(1).map((_,i)=>18+Math.sqrt(Math.max(0,(g.ranges[i+1]?.[0]??0)-(g.ranges[i]?.[0]??0))));
      const sum=gaps.reduce((a,b)=>a+b,0);let distance=0;
      const lo=groupIndex===0?0:.12,hi=groupIndex===groups.length-1?1:.88;
      g.indices.forEach((index,i)=>{if(i)distance+=gaps[i-1];positions[index]=start+width*(sum ? lo+(hi-lo)*distance/sum : .5);});
      return {era:g.era,start,width};
    });
    if(positions.length){positions[0]=0;if(positions.length>1)positions[positions.length-1]=1000;}
    // Reserve space for a year under every stop before distributing extra
    // space by historical duration. Keep each era boundary between its ticks.
    if(positions.length>1){
      const step=1000/(positions.length-1);
      const required=minimumGaps.reduce((a,b)=>a+b,0);
      const fit=minimumGaps.length===positions.length-1&&required>0;
      const weight=fit?Math.max(.01,1-required/1000):.25;
      let used=0;
      for(let i=1;i<positions.length;i++){
        used+=fit?minimumGaps[i-1]*1000/required:step;
        positions[i]=weight*positions[i]+(1-weight)*used;
      }
      positions[positions.length-1]=1000;
      let start=0;
      for(const [i,band] of bands.entries()){
        const last=groups[i].indices.at(-1);
        const end=last===positions.length-1?1000:(positions[last]+positions[last+1])/2;
        band.start=start;
        band.width=end-start;
        start=end;
      }
    }
    return {positions,bands};
  }
  function travelDuration(from,to,kind){
    if(kind==='atlas')return Math.round(640+220*Math.sqrt(Math.min(1,Math.abs(to-from)/1000)));
    if(kind==='atlas-migration')return 4200;
    return kind==='migration'?2800:Math.round(460+1400*Math.sqrt(Math.min(1,Math.abs(to-from)/1000)));
  }
  // Derived from existing snapshots; never serialize intermediate territories.
  function territorialChanges(previous,next,oldGeometry,newGeometry){
    const unchanged=(region,others,a,b)=>others.some(other=>other.shape===region.shape
      &&a.shapes[region.shape]?.path===b.shapes[other.shape]?.path);
    return {
      entering:next.regions.filter(r=>!unchanged(r,previous.regions,newGeometry,oldGeometry)).map(r=>r.shape),
      leaving:previous.regions.filter(r=>!unchanged(r,next.regions,oldGeometry,newGeometry)).map(r=>r.shape)
    };
  }
  function between(previous,next,migration){
    if(!previous||!next)return null;
    if(previous.atlas&&previous.atlas===next.atlas)return null;
    if(previous.atlas&&next.atlas){
      const reverse=next.era===0;
      const {transition}=reverse?previous:next;
      if(transition?.kind==='atlas-migration'&&transition.from===(reverse?next:previous).id)
        return {transition,reverse};
    }
    if(previous.atlas||next.atlas)return {transition:{kind:'atlas'},reverse:false};
    if(next.transition?.from===previous.id)return {transition:next.transition,reverse:false};
    if(previous.transition?.from===next.id)return {transition:previous.transition,reverse:true};
    if(migration&&(previous.basemap==='earth')!==(next.basemap==='earth')){
      return {transition:migration,reverse:next.basemap==='earth'};
    }
    // Presentation continuity is independent of sourced territorial changes.
    if(previous.id!==next.id&&previous.era>0&&next.era>0)return {transition:{kind:'presentation'},reverse:false};
    return null;
  }

  const clamp01=x=>Math.max(0,Math.min(1,x));
  const smoothStep=x=>{x=clamp01(x);return x*x*(3-2*x);};

  function labelCoords(node){
    if(node.dataset.city){
      const m=(node.getAttribute('transform')||'').match(/translate\(([^)]+)\)/);
      if(m){const [x,y]=m[1].trim().split(/\s+/).map(Number);return [x,y];}
    }
    return [Number(node.getAttribute('x')||0)+Number(node.getAttribute('dx')||0),
            Number(node.getAttribute('y')||0)+Number(node.getAttribute('dy')||0)];
  }
  function labelText(node){
    return (node.dataset.city?node.querySelector('text')?.textContent:node.textContent)||'';
  }
  // Only competing names need to take turns. Dimming every old caption
  // before showing any new ones makes a whole continent blink at mid-drag.
  const intersects=(a,b)=>a.left<b.right+1&&b.left<a.right+1&&a.top<b.bottom+1&&b.top<a.bottom+1;
  function along(p,bend){
    if(!bend)return p;
    // A tighter passage may only fit the shallower, quadratic path.
    const power=Math.abs(bend)===1?3:2;
    if(power===2)p=smoothStep(p);
    return bend>0?1-(1-p)**power:p**power;
  }
  function planCaptions(before,after,pairs){
    const span=new Map();
    for(const a of before)for(const b of after)if(intersects(a,b)){
      span.set(a,.5);span.set(b,.5);
    }
    const fixed=[],moving=[];
    for(const pair of pairs){
      const {from,to}=pair;
      const distance=Math.hypot(from.left-to.left,from.top-to.top);
      if(distance<.5)fixed.push(to);
      else moving.push({...pair,distance});
    }
    // Compute each path once, including the space it needs during the
    // move. A diagonal can run through a stationary mountain name even
    // when both endpoint layouts are clear.
    const steps=20,bends=new Map(),paths=[];
    // Let small displacements keep their path. A travelling title can go
    // around them, just as it would around a stationary label.
    moving.sort((a,b)=>Number(a.canBend)-Number(b.canBend)||a.distance-b.distance);
    for(const {from,to,canBend} of moving){
      let best=Infinity,chosen;
      for(const bend of canBend?[0,1,-1,.5,-.5]:[0]){
        const path=[];
        for(let i=1;i<steps;i++){
          const x=along(i/steps,bend),y=along(i/steps,-bend);
          path.push({
            left:from.left+(to.left-from.left)*x,right:from.right+(to.right-from.right)*x,
            top:from.top+(to.top-from.top)*y,bottom:from.bottom+(to.bottom-from.bottom)*y
          });
        }
        const hits=path.filter((a,i)=>fixed.some(b=>intersects(a,b))||paths.some(other=>intersects(a,other[i]))).length;
        if(hits<best){best=hits;chosen=path;bends.set(to,bend);}
        if(!hits)break;
      }
      paths.push(chosen);
      chosen.forEach((box,i)=>{
        // End the fade on the last clear sample, before the first overlap.
        for(const a of before)if(intersects(a,box))span.set(a,Math.min(span.get(a)??1,Math.max(1,i)/steps));
        for(const b of after)if(intersects(b,box))span.set(b,Math.min(span.get(b)??1,Math.max(1,steps-i-2)/steps));
      });
    }
    return {span,bends};
  }

  // Solve once per adjacent pair, in chronological order. Each connected
  // transfer has its own front; water gaps and retained land cannot relay it.
  function arrivalTimes(width,before,after,cost,origins=[]){
    const size=before.length,seen=new Uint8Array(size),queue=new Int32Array(size);
    const time=new Float32Array(size).fill(Infinity);
    const steps=[-1,1,-width,width,-width-1,-width+1,width-1,width+1];
    const starts=[];
    for(let first=width;first<size-width;first++){
      const from=before[first],to=after[first];
      if(seen[first]||from===to)continue;
      let tail=1,priority=0;
      queue[0]=first;seen[first]=1;starts.length=0;
      for(let k=0;k<tail;k++){
        const i=queue[k];
        let rank=0;
        for(let d=0;d<4;d++){
          const j=i+steps[d],a=before[j],b=after[j];
          if(a===from&&b===to){
            if(!seen[j]){seen[j]=1;queue[tail++]=j;}
            continue;
          }
          // Prefer the documented attacking side, then land already held
          // by the annexing power. A split can start at an old outer edge.
          const r=a!==from&&origins.includes(a)?5:
            to&&a===to?4:a&&a!==from?3:a!==from||(!from&&!b)?2:1;
          rank=Math.max(rank,r);
        }
        if(rank>priority){priority=rank;starts.length=0;}
        if(rank&&rank===priority)starts.push(i);
      }
      // Integer distance buckets: ridges and river crossings delay a wave
      // locally, while low terrain and gaps in a ridge remain passable.
      const buckets=[];
      for(const i of starts){time[i]=0;(buckets[0]??=[]).push(i);}
      let end=0;
      for(let t=0;t<buckets.length;t++){
        if(!buckets[t])continue;
        for(const i of buckets[t]){
          if(time[i]!==t)continue;
          end=t;
          for(let d=0;d<8;d++){
            const j=i+steps[d];
            if(before[j]!==from||after[j]!==to)continue;
            if(d>=4){
              const x=i+steps[d%2],y=i+steps[d<6?2:3];
              if((before[x]!==from||after[x]!==to)&&(before[y]!==from||after[y]!==to))continue;
            }
            const next=t+(d<4?5:7)+cost[j];
            if(next>=time[j])continue;
            time[j]=next;(buckets[next]??=[]).push(j);
          }
        }
      }
      for(let k=0;k<tail;k++){
        const i=queue[k];
        time[i]=(time[i]+2)/(end+4);
      }
    }
    return time;
  }

  const ref=value=>value?.startsWith('url(#')?document.getElementById(value.slice(5,-1)):null;
  function ellipse(node){
    const gradient=ref(node.getAttribute('fill'));
    const transform=(gradient||node).getAttribute(gradient?'gradientTransform':'transform');
    const v=transform.match(/-?[\d.]+/g).map(Number);
    if(v.length===4)v.splice(2,0,0);
    const r=Number((gradient||node).getAttribute('r')||1);
    return [v[0],v[1],r*v[3],r*v[4],v[2]*Math.PI/180];
  }
  function ellipseBounds([cx,cy,rx,ry,a]){
    const c=Math.cos(a),s=Math.sin(a);
    const w=Math.hypot(rx*c,ry*s),h=Math.hypot(rx*s,ry*c);
    return {x:cx-w,y:cy-h,width:2*w,height:2*h};
  }
  // A faith may have several small centres on different continents. The
  // offline SVG paints each gradient on a world-sized rectangle. Restrict
  // the live copy to its actual footprint, keeping the original coast clip.
  const influences=new WeakMap();
  function prepareInfluences(piece){
    for(const rect of piece.matches('rect')?[piece]:piece.querySelectorAll('rect')){
      const gradient=ref(rect.getAttribute('fill'));
      if(gradient?.localName!=='radialGradient'||gradient.getAttribute('gradientUnits')!=='userSpaceOnUse'||
          gradient.lastElementChild.getAttribute('stop-opacity')!=='0')continue;
      const shape=ellipse(rect),[x,y]=shape,stop=gradient.firstElementChild;
      const key=[rect.getAttribute('clip-path'),x,y,stop.getAttribute('stop-color'),stop.getAttribute('offset')].join('|');
      const bounds=ellipseBounds(shape);
      for(const [attr,value] of Object.entries(bounds))rect.setAttribute(attr,value);
      influences.set(rect,{key,shape,gradient,opacity:Number(stop.getAttribute('stop-opacity')??1)});
    }
  }
  // Keep a common centre present throughout expansion or contraction. The
  // shared definitions are immutable, even when dragging backwards.
  function morphInfluence(node,from,to,cleanups){
    const [x,y,rx,ry,a]=from.shape,[,,sx,sy,b]=to.shape;
    const gradient=to.gradient.cloneNode(true),fill=node.getAttribute('fill');
    gradient.id='map-influence-'+cleanups.length;
    node.before(gradient);
    node.setAttribute('fill','url(#'+gradient.id+')');
    const radius=Math.max(rx,ry,sx,sy);
    const bounds=ellipseBounds(to.shape);
    for(const [attr,value] of Object.entries({x:x-radius,y:y-radius,width:2*radius,height:2*radius}))node.setAttribute(attr,value);
    cleanups.push(()=>{
      node.setAttribute('fill',fill);
      gradient.remove();
      for(const [attr,value] of Object.entries(bounds))node.setAttribute(attr,value);
    });
    return p=>{
      const mix=(u,v)=>u+(v-u)*p;
      gradient.setAttribute('gradientTransform',`translate(${x} ${y}) rotate(${mix(a,b)*180/Math.PI}) scale(${mix(rx,sx)} ${mix(ry,sy)})`);
      if(from.opacity!==to.opacity)gradient.firstElementChild.setAttribute('stop-opacity',mix(from.opacity,to.opacity));
    };
  }

  const fields=new Map(),encodedFields=new Map(),outlines=new WeakMap();
  function outline(node){
    const source=node.matches('use')?document.getElementById(node.href.baseVal.slice(1)):node;
    if(!outlines.has(source)){
      const path=new Path2D(source.getAttribute('d')||'');
      if(source.localName==='clipPath')for(const child of source.children)path.addPath(outline(child));
      outlines.set(source,path);
    }
    return outlines.get(source);
  }
  // An interval can have several disjoint fronts. Share the chronology but
  // only paint each group's own intersection with the camera, including ink.
  function maskBounds(boxes,view){
    const x=Math.max(view.x,Math.floor(Math.min(...boxes.map(b=>b.x)))-5);
    const y=Math.max(view.y,Math.floor(Math.min(...boxes.map(b=>b.y)))-5);
    const right=Math.min(view.x+view.width,Math.ceil(Math.max(...boxes.map(b=>b.x+b.width)))+5);
    const bottom=Math.min(view.y+view.height,Math.ceil(Math.max(...boxes.map(b=>b.y+b.height)))+5);
    return right>x&&bottom>y?{x,y,width:right-x,height:bottom-y}:null;
  }
  let nextField=0;
  function arrivalTexture(before,after,boxes,atlas,terrain,origins,retained){
    // Compute only the affected window. Extra margin includes old neighbours.
    const x=Math.floor(Math.min(...boxes.map(b=>b.x)))-5;
    const y=Math.floor(Math.min(...boxes.map(b=>b.y)))-5;
    const width=Math.ceil(Math.max(...boxes.map(b=>b.x+b.width)))-x+5;
    const height=Math.ceil(Math.max(...boxes.map(b=>b.y+b.height)))-y+5;
    if(!Number.isFinite(width+height)||!width||!height)return;
    const scale=Math.min(1.5,Math.sqrt(280000/(width*height)));
    const w=Math.ceil(width*scale)+2,h=Math.ceil(height*scale)+2;
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.setTransform(scale,0,0,scale,1-x*scale,1-y*scale);
    const cost=new Uint8Array(w*h);
    if(terrain?.surface){
      ctx.drawImage(terrain.surface,...atlas.viewBox);
      if(terrain.patch)ctx.drawImage(terrain.patch,...atlas.patchBox);
      const data=ctx.getImageData(0,0,w,h).data;
      // Colour classes from the unlabelled relief, before political washes.
      for(let i=0;i<cost.length;i++){
        const r=data[i*4],g=data[i*4+1],b=data[i*4+2];
        if(b>g+3&&g>r+20)cost[i]=13; // water
        else if(r>100&&Math.abs(g-r)<10&&g-b<36)cost[i]=10; // stone/snow
        else if(g>r+23)cost[i]=2; // forest
      }
    }
    const colors=new Map(),id=color=>{
      if(!colors.has(color))colors.set(color,colors.size+1);
      return colors.get(color);
    };
    function draw(n){
      const fill=n.getAttribute('fill'),gradient=ref(fill);
      const value=id(gradient?.querySelector('stop')?.getAttribute('stop-color')||fill);
      ctx.save();
      ctx.fillStyle='rgb('+value+',0,0)';
      const clip=ref(n.closest('[clip-path]')?.getAttribute('clip-path'));
      if(clip)ctx.clip(outline(clip));
      if(n.matches('path,use'))ctx.clip(outline(n));
      if(gradient||n.matches('circle')){
        ctx.beginPath();ctx.ellipse(...ellipse(n),0,2*Math.PI);
        ctx.fill();
      }else ctx.fillRect(x,y,width,height);
      ctx.restore();
    }
    function raster(nodes){
      ctx.clearRect(x-5,y-5,width+10,height+10);
      for(const n of nodes){
        if(n.matches('g'))n.querySelectorAll('circle').forEach(draw);
        else draw(n);
      }
      const data=ctx.getImageData(0,0,w,h).data,result=new Uint8Array(w*h);
      for(let j=1;j<h-1;j++)for(let i=j*w+1;i<(j+1)*w-1;i++){
        if(data[i*4+3]>=128)result[i]=data[i*4];
      }
      return result;
    }
    // Unchanged centres belong to both snapshots. They seed expansion
    // from the old frontier but never participate in the moving mask.
    const a=raster([...retained,...before]),b=raster([...retained,...after]);
    // Stationary neighbours supply the old border but never get animated.
    const neighbours=atlas.areas.filter(area=>area.fill&&!before.some(n=>n.getAttribute('d')===area.d));
    const sources=neighbours.filter(area=>origins.includes(area.shape)).map(area=>id(area.fill));
    if(neighbours.length){
      const adjacent=raster(neighbours.map(({d,fill})=>el('path',{d,fill})));
      for(let i=0;i<a.length;i++)if(!a[i]&&!b[i])a[i]=b[i]=adjacent[i];
    }
    const times=arrivalTimes(w,a,b,cost,sources);
    // One thresholded arrival texture drives complementary luminance masks.
    // Grey pixels mark unchanged support, which needs no moving edge.
    const image=ctx.createImageData(w,h);
    let changed=false;
    for(let i=0;i<times.length;i++){
      let t=times[i];
      // Carry timing across the width of the ink along the final boundary.
      if(!Number.isFinite(t)&&i>w&&i<times.length-w){
        t=Math.min(times[i-1],times[i+1],times[i-w],times[i+w]);
      }
      const active=Number.isFinite(t);
      if(active)changed=true;
      image.data[i*4]=active?Math.round(255*t):0;
      image.data[i*4+1]=active?255:0;
      image.data[i*4+3]=255;
    }
    if(!changed)return;
    ctx.putImageData(image,0,0);
    const bounds={x:x-1/scale,y:y-1/scale,width:w/scale,height:h/scale};
    const href=canvas.toDataURL();
    canvas.width=canvas.height=0;
    return {bounds,href};
  }

  // Reuse the map's land polygons, gradient footprints and coastal clips.
  // The grid controls timing only. The actual coloured SVGs stay full resolution.
  function frontiers(earlier,later,stationary,target,atlas,terrain,origins,cleanups,nextIndex){
    const isArea=n=>n.matches('.pol-area:is(use,rect),.pol-area > use,.atlas-area > path,path[data-layer="countries"]:not([transform]),.atlas-area > circle')?
      !/^(transparent|none)/.test(n.getAttribute('fill')||'none')&&n.getAttribute('fill-opacity')!=='0':
      n.matches('g[clip-path][data-layer="countries"]')&&n.querySelector('circle');
    const sameShape=(n,list)=>n.matches('path')&&list.some(m=>m.getAttribute('d')===n.getAttribute('d'));
    const before=earlier.filter(n=>!influences.has(n)&&isArea(n)&&!sameShape(n,later));
    const after=later.filter(n=>!influences.has(n)&&isArea(n)&&!sameShape(n,earlier));
    if(!before.length&&!after.length)return;
    const isBorder=n=>n.matches('.pol-border,.atlas-borders > path');
    const retiring=[...before,...earlier.filter(isBorder)],advancing=[...after,...later.filter(isBorder)];
    const pieces=[...retiring,...advancing];
    const boxes=new Map(pieces.map(n=>[n,(n.matches('circle')?n.parentNode:n).getBBox()]));
    // Keep a small LRU of decoded images outside the repeated world group.
    // Never retain the animated scenes, their masks or the cost grids.
    const key=atlas.index+'|'+nextIndex+'|'+pieces.length;
    let field=fields.get(key);
    if(!field){
      // Reuse the compressed field on return trips without keeping every
      // decoded image or a reference to any previous scene.
      const retained=stationary.filter(n=>!influences.has(n)&&isArea(n)&&!n.matches('.atlas-area > path'));
      const encoded=encodedFields.get(key)??arrivalTexture(before,after,[...boxes.values()],atlas,terrain,origins,retained);
      if(!encoded)return;
      encodedFields.delete(key);
      if(encodedFields.size>=12)encodedFields.delete(encodedFields.keys().next().value);
      encodedFields.set(key,encoded);
      field={...encoded};
      if(fields.size>=3){
        const oldest=fields.keys().next().value;
        fields.get(oldest).texture.remove();
        fields.delete(oldest);
      }
      const texture=el('image',{id:'map-field-'+nextField++,...field.bounds,preserveAspectRatio:'none'});
      field.texture=texture;
      texture.onload=texture.onerror=event=>{
        field.ready=event.type==='load';
        texture.onload=texture.onerror=null;
      };
      target.ownerSVGElement.querySelector('[data-map-static]').append(texture);
      texture.setAttribute('href',field.href);
    }
    fields.delete(key);
    fields.set(key,field);
    const defs=el('defs'),{texture}=field;
    // Keep the global timing field, but allocate filter buffers only for
    // the visible portion. Repeated worlds may expose both ends at once.
    const svg=target.ownerSVGElement,view=svg.getBoundingClientRect();
    const matrix=target.getScreenCTM(),bounds={...field.bounds};
    const crop=(axis,length,min,max)=>{
      const end=Math.min(bounds[axis]+bounds[length],max+3);
      bounds[axis]=Math.max(bounds[axis],min-3);
      bounds[length]=end-bounds[axis];
    };
    if(!svg.querySelector('[data-world-copy]'))
      crop('x','width',(view.left-matrix.e)/matrix.a,(view.right-matrix.e)/matrix.a);
    crop('y','height',(view.top-matrix.f)/matrix.d,(view.bottom-matrix.f)/matrix.d);
    if(bounds.width<=0||bounds.height<=0)return;

    const paints=[],pendingMasks=[],visible=[];
    function addMask(sign,area){
      const key='atlas-front-'+paints.length;
      const filter=el('filter',{id:key+'-level',filterUnits:'userSpaceOnUse',...area,'color-interpolation-filters':'sRGB'});
      const matrix=el('feColorMatrix',{type:'matrix'});
      filter.append(matrix);
      const mask=el('mask',{id:key,maskUnits:'userSpaceOnUse',...area});
      mask.append(el('use',{href:'#'+texture.id,filter:'url(#'+key+'-level)'}));
      defs.append(filter,mask);
      paints.push(p=>{
        const base=sign>0?p:1-p;
        const row=[-sign*20,sign*(20*p+.5)-base+(sign<0?1:0),0,0,base].join(' ');
        matrix.setAttribute('values',row+' '+row+' '+row+' 0 0 0 1 0');
        // WebKit caches the first mask frame when only the referenced
        // filter changes. Invalidate the mask without shifting its bounds.
        mask.setAttribute('width',area.width);
      });
      return 'url(#'+key+')';
    }
    for(const [nodes,sign] of [[retiring,-1],[advancing,1]]){
      // One composite per consecutive run, retaining the original stacking order.
      const members=new Set(nodes);
      for(const n of nodes){
        if(members.has(n.previousElementSibling))continue;
        const run=[];
        for(let next=n;members.has(next);next=next.nextElementSibling)run.push(next);
        const area=maskBounds(run.map(node=>boxes.get(node)),bounds);
        if(!area)continue;
        visible.push(...run);
        const wrap=el('g');
        pendingMasks.push({wrap,sign,mask:addMask(sign,area)});
        n.before(wrap);
        wrap.append(...run);
        cleanups.push(()=>wrap.replaceWith(...wrap.childNodes));
      }
    }
    if(!visible.length)return;
    target.prepend(defs);
    cleanups.push(()=>defs.remove());
    function paintField(p){
      // While loading, the clock stays on the original endpoint. A failed
      // mask uses the same fallback for the entire interval.
      for(const {wrap,sign,mask} of pendingMasks){
        if(!field.ready)wrap.style.opacity=sign>0?p:1-p;
        else{
          wrap.style.removeProperty('opacity');
          wrap.setAttribute('mask',mask);
        }
      }
      if(!field.ready)return;
      pendingMasks.length=0;
      for(const paint of paints)paint(p);
    }
    return {nodes:visible,paint:paintField,get pending(){return field.ready===undefined;}};
  }

  function atlasScene({viewport,backdrop,previous,previousCheckpoint,checkpoint,step,terrain,showCountries},nodes){
    const old=previous[0],target=nodes[0];
    old.setAttribute('aria-hidden','true');
    old.setAttribute('pointer-events','none');
    old.querySelectorAll('[tabindex]').forEach(n=>n.removeAttribute('tabindex'));
    old.querySelectorAll('.is-selected').forEach(n=>n.classList.remove('is-selected'));
    const cleanups=[];
    const oldSurface=backdrop.childElementCount>1?backdrop.lastElementChild:null;
    if(oldSurface)cleanups.push(()=>oldSurface.style.removeProperty('opacity'));

    // Keep shared streets, buildings and old sites opaque. Only expand the
    // two sprite references for the duration of an actual change of towns.
    const townKeys=new Map();
    const splitTowns=previousCheckpoint.atlas?.towns!==checkpoint.atlas?.towns;
    function partsOfTownLayer(layer){
      const id=layer.getAttribute('href')?.slice(1);
      const sheet=id&&document.getElementById(id);
      if(!sheet||layer.style.display==='none')return [layer];
      const group=el('g',{'pointer-events':'none','data-layer':'cities'});
      for(const use of sheet.children){
        const href=use.href.baseVal;
        const symbol=document.getElementById(href.slice(1));
        const part=el('use',{href});
        // Equivalent symbols in different editions use different SVG prefixes.
        townKeys.set(part,'town|'+symbol.innerHTML.replace(/#atlas-\d+-/g,'#'));
        group.append(part);
      }
      layer.replaceWith(group);
      cleanups.push(()=>group.replaceWith(layer));
      return [...group.children];
    }
    // Compare individual domains inside a grouped political piece. Keep
    // nested filter/clip stacks intact, in their original coordinate space.
    const parts=group=>Array.from(group.children).flatMap(n=>
      splitTowns&&n.dataset.towns?partsOfTownLayer(n):
      n.matches('.atlas-area,.atlas-borders,.atlas-politics')?[...n.children]:
      n.matches('defs,clipPath,[data-surface],[data-sea],rect')?[]:[n])
      .flatMap(n=>n.matches('g.pol-area[fill-opacity]')||
        (n.matches('g.pol-area:not([opacity],[clip-path],[filter],[transform])')&&
          [...n.children].every(child=>influences.has(child)))?[...n.children]:[n]);
    const washKey=n=>'wash|'+Array.from(n.querySelectorAll('circle'))
      .map(c=>[c.getAttribute('transform'),c.getAttribute('fill'),c.getAttribute('opacity')].join(',')).join(';');
    // A change of sprite sheet can leave coasts, roads and settlements
    // untouched. Match by named coast and actual route geometry in that case.
    const sharedCoast=previousCheckpoint.atlas.surface===checkpoint.atlas.surface&&
      previousCheckpoint.atlas.edition!==checkpoint.atlas.edition;
    const influenceKey=value=>sharedCoast?value.replace(/^url\(#atlas-\d+-politics-region-/,'url(#region-'):value;
    const routeKey=node=>document.getElementById(node.dataset.piece).innerHTML
      .replace(/#(atlas-\d+-politics-ppath-\d+)/g,(_,id)=>document.getElementById(id).getAttribute('d'));
    const key=n=>influences.has(n)?'influence|'+influenceKey(influences.get(n).key):
      sharedCoast&&n.matches('.pol-route')?'route|'+routeKey(n):
      townKeys.has(n)?townKeys.get(n):n.dataset.piece?'piece|'+n.dataset.piece:
      n.matches('path')?'path|'+[n.getAttribute('d'),n.getAttribute('fill'),n.getAttribute('fill-opacity'),n.getAttribute('stroke'),n.getAttribute('transform')].join('|'):
      n.matches('circle')?'pin|'+[n.dataset.pin,n.getAttribute('cx'),n.getAttribute('cy'),n.getAttribute('transform')].join('|'):
      n.dataset.route?'route|'+n.dataset.route:
      n.matches('g[clip-path]')&&n.querySelector('circle')?washKey(n):
      n.dataset.towns?'towns|'+n.dataset.towns:n.outerHTML;

    const oldParts=parts(old),newParts=parts(target);
    const isLabel=n=>n.matches('text,[data-city]');


    const before=new Map();
    for(const n of oldParts)if(!isLabel(n)){
      const k=key(n);
      if(!before.has(k))before.set(k,[]);
      before.get(k).push(n);
    }
    const entering=[],outgoing=[],stationary=[],centres=[];
    for(const node of newParts){
      if(isLabel(node))continue;
      const list=before.get(key(node));
      if(list?.length){
        const previous=list.shift();
        previous.style.display='none';
        const from=influences.get(previous),to=influences.get(node);
        if(showCountries&&from&&to&&from.gradient!==to.gradient&&
           (from.opacity!==to.opacity||from.shape.some((v,i)=>v!==to.shape[i])))
          centres.push(morphInfluence(node,from,to,cleanups));
        stationary.push(node);
      }else entering.push(node);
    }
    for(const list of before.values())for(const n of list)outgoing.push(n);

    target.insertBefore(old,target.querySelector('.atlas-politics,.atlas-area,.atlas-borders'));
    const effects=[];
    if(showCountries&&Math.abs(step)===1){
      const [a,b]=step>0?[outgoing,entering]:[entering,outgoing];
      const [from,to]=step>0?[previousCheckpoint,checkpoint]:[checkpoint,previousCheckpoint];
      const front=frontiers(a,b,stationary,target,from.atlas,terrain,to.frontOrigins||[],cleanups,to.atlas.index);
      if(front)effects.push(front);
    }
    const moving=new Set(effects.flatMap(e=>e.nodes));
    const shown=n=>!n.hasAttribute('data-label-hidden')&&getComputedStyle(n).visibility!=='hidden';
    const oldLabels=oldParts.filter(n=>isLabel(n)&&shown(n));
    const newLabels=newParts.filter(n=>isLabel(n)&&shown(n));
    // Read computed visibility in one batch before changing any display styles.
    const captions=new Set([...oldLabels,...newLabels].filter(n=>n.dataset.city)
      .map(n=>n.querySelector('text')).filter(shown));
    const boxes=new Map([...oldLabels,...newLabels,...captions].map(n=>[n,n.getBoundingClientRect()]));
    const pairs=[],unusedOld=new Set(oldLabels);
    for(const n of oldParts)if(isLabel(n)&&!unusedOld.has(n))n.style.display='none';
    const gliding=[],fadingOut=[],fadingIn=[];
    function appear(node){
      fadingIn.push(node);
      cleanups.push(()=>node.style.removeProperty('opacity'));
    }
    function glide(node,from){
      const oldPos=labelCoords(from),nextPos=labelCoords(node);
      const dx=oldPos[0]-nextPos[0],dy=oldPos[1]-nextPos[1];
      if(Math.hypot(dx,dy)<.6)return;
      const baseTransform=node.getAttribute('transform')||'';
      gliding.push({nextNode:node,dx,dy,oldPos,nextPos,baseTransform,isCity:Boolean(node.dataset.city)});
      cleanups.push(()=>{
        if(baseTransform)node.setAttribute('transform',baseTransform);
        else node.removeAttribute('transform');
      });
    }
    for(const nextNode of newLabels){
      const name=labelText(nextNode),nextPos=labelCoords(nextNode);
      let match=null,bestDist=Infinity;
      for(const cand of unusedOld){
        if((cand.dataset.city!==undefined)!==(nextNode.dataset.city!==undefined))continue;
        if(labelText(cand)!==name)continue;
        const [cx,cy]=labelCoords(cand);
        const d=Math.hypot(cx-nextPos[0],cy-nextPos[1]);
        if(d<bestDist){bestDist=d;match=cand;}
      }
      if(match&&bestDist<240){
        unusedOld.delete(match);
        glide(nextNode,match);
        // Collision selection hides the caption, never its city. Keep the
        // marker steady when the space for its name changes between dates.
        if(nextNode.dataset.city){
          const a=match.querySelector('text'),b=nextNode.querySelector('text');
          const was=captions.has(a),now=captions.has(b);
          if(was&&!now){
            match.querySelector('circle').style.display='none';
            fadingOut.push(a);
            continue;
          }
          if(!was&&now)appear(b);
          if(was&&now){
            pairs.push({from:boxes.get(a),to:boxes.get(b),canBend:false});
            glide(b,a);
          }
        }else pairs.push({from:boxes.get(match),to:boxes.get(nextNode),canBend:true});
        match.style.display='none';
      }else appear(nextNode);
    }
    for(const rem of unusedOld)fadingOut.push(rem);

    const {span,bends}=planCaptions(fadingOut.map(n=>boxes.get(n)),fadingIn.map(n=>boxes.get(n)),pairs);
    for(const item of gliding)item.bend=bends.get(boxes.get(item.nextNode))??0;
    const textFades=[...fadingOut,...fadingIn].map(n=>({n,enter:fadingIn.includes(n),length:span.get(boxes.get(n))??1}));
    const fadeInArt=entering.filter(n=>!moving.has(n));
    for(const node of fadeInArt)cleanups.push(()=>{
      node.style.removeProperty(influences.has(node)?'fill-opacity':'opacity');
      // The nested political paths are matched by their original markup.
      if(node.getAttribute('style')==='')node.removeAttribute('style');
    });
    const fades=[...outgoing.filter(n=>!moving.has(n)),...fadeInArt].map(n=>({
      n,enter:fadeInArt.includes(n),local:influences.has(n),alpha:Number(n.getAttribute(influences.has(n)?'fill-opacity':'opacity')??1)
    }));
    return {
      duration:effects.length||centres.length?1750:undefined,
      get pending(){return effects.some(effect=>effect.pending);},
      paint(p){
        if(oldSurface)oldSurface.style.opacity=(1-p).toFixed(3);
        for(const effect of effects)effect.paint(step<0?1-p:p);
        for(const paint of centres)paint(p);
        for(const {n,enter,local,alpha} of fades)n.style[local?'fillOpacity':'opacity']=(alpha*(enter?p:1-p)).toFixed(3);
        for(const {nextNode,dx,dy,oldPos,nextPos,baseTransform,isCity,bend} of gliding){
          if(isCity){
            const cx=oldPos[0]+(nextPos[0]-oldPos[0])*p,cy=oldPos[1]+(nextPos[1]-oldPos[1])*p;
            nextNode.setAttribute('transform',`translate(${cx.toFixed(2)} ${cy.toFixed(2)})`);
          }else{
            const x=dx*(1-along(p,bend)),y=dy*(1-along(p,-bend));
            nextNode.setAttribute('transform',`translate(${x.toFixed(2)} ${y.toFixed(2)})`+(baseTransform?' '+baseTransform:''));
          }
        }
        for(const {n,enter,length} of textFades)n.style.opacity=1-smoothStep((enter?1-p:p)/length);
      },
      restore(){
        for(let i=cleanups.length-1;i>=0;i--)cleanups[i]();
        old.remove();
      }
    };
  }

  // One touch sample can cross a full tick on a phone. Never drop an
  // adjacent move because of its speed. Bound the work left behind the finger.
  function canScrub(delta,lag,pixels){
    const distance=Math.abs(lag);
    return distance<=1||distance<2&&(Math.abs(delta)<=1||Math.abs(pixels)<=8);
  }

  // Follow a fractional position without crossing a checkpoint in one frame.
  function followFrame(value,target,elapsed,migration=false,duration=0){
    // A long upload frame must not consume most of the drift phase at once.
    const dt=Math.max(0,elapsed);
    const limit=duration?Math.min(dt,50)/duration:Math.min(migration ? .04 : .2,dt/(migration?450:105));
    // Land exactly on the endpoint. A rounding remainder on reversal
    // would otherwise pause the clock before the scene can be released.
    if(Math.abs(target-value)<=limit+1e-8)return target;
    return value+Math.max(-limit,Math.min(limit,target-value));
  }

  // All scene types use one clock, one reduced-motion listener and one
  // completion path, including interruption by pagehide.
  function animate(options){
    const {viewport,transition,onProgress,onFinish}=options;
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    if(motion.matches){onProgress(1);return null;}
    const nodes=Array.from(viewport.children),migration=transition.kind==='atlas-migration';
    const scene=transition.kind==='rail'?{paint(){},restore(){}}:
      migration?window.LotmMigration.scene(options,nodes):atlasScene(options,nodes);
    const duration=scene.duration||options.duration;
    const start=options.startProgress||0;
    viewport.dataset.transitionFrom=options.previousCheckpoint.id;
    const clock={elapsed:start*duration,last:null};
    const resetClock=()=>{clock.last=null;};
    let frame=0,done=false,progress=start;
    function finish(back=false){
      back=back===true;
      if(done)return;
      done=true;
      cancelAnimationFrame(frame);
      motion.removeEventListener('change',finish);
      document.removeEventListener('visibilitychange',resetClock);
      scene.restore();
      if(viewport.children.length!==nodes.length||nodes.some((n,i)=>viewport.children[i]!==n))
        viewport.replaceChildren(...nodes);
      delete viewport.dataset.transitionFrom;
      delete viewport.dataset.transitionTime;
      delete viewport.dataset.transitionKind;
      delete viewport.dataset.transitionProgress;
      onProgress(back?0:1);
      onFinish(back);
    }
    function paint(time,manual=false){
      const p=manual||migration?time:smoothStep(time);
      progress=p;
      viewport.dataset.transitionTime=String(time);
      scene.paint(p);
      viewport.dataset.transitionProgress=p.toFixed(3);
      onProgress(p);
    }
    function tick(time){
      frame=0;
      const target=options.targetProgress?.();
      if(scene.pending){
        if(target!==null&&target<=0){finish(true);return;}
        frame=requestAnimationFrame(tick);
        return;
      }
      if(target!=null){
        const elapsed=clock.last===null?16:time-clock.last;
        clock.last=time;
        // A deliberate step and a finger use the same rendered position.
        // Grabbing or reversing a step must not restart the animation clock.
        const timed=options.stepping?.()&&target>=0&&target<=1;
        const candidate=clamp01(followFrame(progress,target,elapsed,migration,timed?duration:0));
        const next=scene.limit?scene.limit(progress,candidate):candidate;
        if(next<=0||next>=1){finish(next<=0);return;}
        paint(next,true);
        if(Math.abs(next-target)<1e-8){clock.last=null;return;}
      }else{
        const p=advanceFrame(clock,time,duration);
        if(p>=1){finish();return;}
        paint(p);
      }
      frame=requestAnimationFrame(tick);
    }
    viewport.dataset.transitionKind=transition.kind;
    motion.addEventListener('change',finish);
    document.addEventListener('visibilitychange',resetClock);
    paint(start);
    frame=requestAnimationFrame(tick);
    finish.pause=()=>{cancelAnimationFrame(frame);frame=0;resetClock();};
    finish.wake=()=>{if(!frame&&!done)frame=requestAnimationFrame(tick);};
    return finish;
  }
  const api={canScrub,followFrame,arrivalTimes,advanceFrame,ellipseBounds,maskBounds,prepareInfluences,planCaptions,
    compactCheckpoints,yearRange,timelineLayout,travelDuration,territorialChanges,between,animate};
  if(typeof module==='object'&&module.exports)module.exports=api;else window.LotmMapTransition=api;
})();
