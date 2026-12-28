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
  function migrationScene({viewport,previous,previousViewBox,previousGeometry,geometry,transition,reverse},nodes){
    const svg=viewport.ownerSVGElement,finalView=svg.getAttribute('viewBox');
    const earth=reverse?geometry:previousGeometry,history=reverse?previousGeometry:geometry;
    const land=el('g',{'class':'map-migration-land','aria-hidden':'true','pointer-events':'none'});
    const destinationHeight=geometry.viewBox[3];
    const earthWidth=earth.viewBox[2]*destinationHeight/earth.viewBox[3],historyWidth=history.viewBox[2]*destinationHeight/history.viewBox[3];
    const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
    const sample=(path,count)=>{
      const points=(path.match(/[MC][^MCZ]*/g)||[]).map(command=>{const values=command.slice(1).trim().split(/[ ,]+/).map(Number);return values.slice(-2);});
      return resample(points,count);
    };
    const area=p=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0)/2;
    const center=p=>p.reduce((c,a)=>[c[0]+a[0]/p.length,c[1]+a[1]/p.length],[0,0]);
    const resample=(points,count)=>{
      const lengths=[0];for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];lengths.push(lengths[i]+Math.hypot(b[0]-a[0],b[1]-a[1]));}
      let edge=0;return Array.from({length:count},(_,i)=>{const distance=lengths.at(-1)*i/count;while(edge<points.length-1&&lengths[edge+1]<distance)edge++;const a=points[edge],b=points[(edge+1)%points.length],t=(distance-lengths[edge])/(lengths[edge+1]-lengths[edge]||1);return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];});
    };
    const rings=g=>g.coasts.flatMap(id=>g.shapes[id].path.split(/(?=M)/).filter(Boolean).map((d,index)=>{
      const points=sample(d,Math.max(32,Math.min(1536,(d.match(/C/g)||[]).length))).map(p=>[(p[0]-g.viewBox[0])/g.viewBox[2],(p[1]-g.viewBox[1])/g.viewBox[3]]);
      return {id,index,points,area:Math.abs(area(points)),center:center(points)};
    }));
    let from=rings(earth),to=rings(history);
    // The modern Americas share one coastline. Split at the data-defined isthmus
    // so their two destination continents can separate without a crossfade.
    for(const split of transition.splits||[]){
      const original=from.find(r=>r.id===split.shape&&r.index===split.ring);
      if(!original)continue;
      from=from.filter(r=>r!==original);
      const p=original.points,n=p.length,distance=q=>Math.hypot(q[0]-split.at[0],q[1]-split.at[1]);
      const indices=p.map((_,i)=>i).sort((a,b)=>distance(p[a])-distance(p[b]));
      const first=indices[0],second=indices.find(i=>Math.min(Math.abs(i-first),n-Math.abs(i-first))>n*.06);
      const lo=Math.min(first,second),hi=Math.max(first,second);
      for(const points of [p.slice(lo,hi+1),p.slice(hi).concat(p.slice(0,lo+1))])from.push({...original,points,area:Math.abs(area(points)),center:center(points)});
    }
    const pairs=[],unused=new Set(to);
    // Largest landmasses claim their nearest comparable destination first.
    for(const a of from.slice().sort((a,b)=>b.area-a.area)){
      let best=null,cost=Infinity;
      for(const b of unused){const distance=Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1]);const score=distance+.06*Math.abs(Math.log((a.area+1e-7)/(b.area+1e-7)));if(score<cost){best=b;cost=score;}}
      if(best&&cost<.42){unused.delete(best);pairs.push([a,best]);}else pairs.push([a,null]);
    }
    for(const b of unused)pairs.push([null,b]);
    const morphs=pairs.map(([a,b])=>{
      const count=Math.max(a?.points.length||0,b?.points.length||0,32);
      const nearest=(p,collection)=>collection.flatMap(r=>r.points).reduce((best,q)=>Math.hypot(q[0]-p[0],q[1]-p[1])<Math.hypot(best[0]-p[0],best[1]-p[1])?q:best,collection[0].points[0]);
      let ap=a?resample(a.points,count):Array(count).fill(nearest(b.center,from));
      let bp=b?resample(b.points,count):Array(count).fill(nearest(a.center,to));
      if(area(ap)*area(bp)<0)bp.reverse();
      // Align the closed rings' starting vertex to prevent twisting coastlines.
      if(a&&b){let offset=0,best=Infinity;for(let j=0;j<count;j++){let cost=0;for(let i=0;i<count;i+=Math.max(1,Math.floor(count/64))){const q=bp[(i+j)%count];cost+=(ap[i][0]-q[0])**2+(ap[i][1]-q[1])**2;}if(cost<best){best=cost;offset=j;}}bp=bp.map((_,i)=>bp[(i+offset)%count]);}
      const path=el('path');land.append(path);return {path,ap,bp};
    });
    // Labels and relief arrive after the coasts have nearly reached their destination.
    const details=el('g',{'pointer-events':'none'});
    details.append(...(reverse?previous:nodes).filter(n=>!n.matches('.map-coasts,.map-boundaries')));
    const ratio=destinationHeight/previousGeometry.viewBox[3];
    if(reverse)details.setAttribute('transform',`scale(${ratio})`);
    viewport.replaceChildren(land,details);
    const startView=previousViewBox.map(v=>v*ratio),endView=finalView.split(/\s+/).map(Number);
    const copies=Array.from(svg.querySelectorAll('[data-world-copy]'));
    const zoom=viewport.getCTM().a/svg.getCTM().a;
    const paint=p=>{
      const deformation=smooth(p/.7),camera=smooth((p-.7)/.3);
      const t=reverse?1-deformation:deformation;
      for(const {path,ap,bp} of morphs)path.setAttribute('d',ap.map((a,i)=>{const b=bp[i];return (i?'L':'M')+(a[0]*earthWidth*(1-t)+b[0]*historyWidth*t).toFixed(2)+' '+((a[1]*(1-t)+b[1]*t)*destinationHeight).toFixed(2);}).join('')+'Z');
      const period=(earthWidth*(1-t)+historyWidth*t)*zoom;
      copies.forEach(n=>n.setAttribute('transform',`translate(${Number(n.dataset.worldCopy)*period} 0)`));
      details.setAttribute('opacity',reverse?1-smooth(deformation/.2):smooth((deformation-.8)/.2));
      svg.setAttribute('viewBox',startView.map((v,i)=>v+(endView[i]-v)*camera).join(' '));
    };
    return {paint,restore:()=>svg.setAttribute('viewBox',finalView)};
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

  function politicalScene({viewport,previous,previousGeometry,geometry,previousCheckpoint,checkpoint,transition,reverse},nodes){
    // Stable coasts remain separate from territory fills and changing borders.
    const target=el('g'),old=el('g',{'aria-hidden':'true','pointer-events':'none'});
    // Moving shared nodes between layers must not permanently change the
    // drawing order or detach markers from their original interactive group.
    const groups=nodes.filter(n=>n.matches('.map-cities,.map-geographic-labels,.map-boundaries'))
      .map(group=>[group,Array.from(group.children)]);
    target.append(...nodes);old.append(...previous);
    old.querySelectorAll('[tabindex]').forEach(n=>n.removeAttribute('tabindex'));
    old.querySelectorAll('.is-selected').forEach(n=>n.classList.remove('is-selected'));
    // Coast, relief and geographic labels stay fixed across political scenes.
    const stable=el('g',{'aria-hidden':'true','pointer-events':'none'});
    for(const selector of ['.map-coasts','.map-terrain']){
      const node=target.querySelector(selector);if(node)stable.append(node);
      old.querySelectorAll(selector).forEach(n=>n.remove());
    }
    // Identical territories and the persistent seal do not blink at every date.
    for(const selector of ['[data-country]','[data-barrier]','[data-city]','[data-annotation]','[data-geography]']){
      for(const node of Array.from(target.querySelectorAll(selector))){
        const attr=selector.slice(1,-1),key=node.getAttribute(attr);
        const prior=Array.from(old.querySelectorAll(selector)).find(n=>n.getAttribute(attr)===key&&(attr!=='data-country'||n.dataset.region===node.dataset.region));
        if(prior&&prior.innerHTML===node.innerHTML&&prior.getAttribute('style')===node.getAttribute('style')){prior.remove();stable.append(node);}
      }
    }
    // Text survives a boundary change independently of its country's fill.
    // Keep its original parent for the final interactive scene.
    const textMoves=[];
    const numbers=value=>(value||'').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number)||[];
    for(const node of Array.from(target.querySelectorAll('[data-country] > text'))){
      const parent=node.parentNode;
      const prior=Array.from(old.querySelectorAll('[data-country] > text')).find(n=>n.textContent===node.textContent&&n.parentNode.dataset.region===parent.dataset.region)
        ||Array.from(old.querySelectorAll('[data-country] > text')).find(n=>n.textContent===node.textContent);
      if(!prior)continue;
      const holder=el('g',{'class':parent.getAttribute('class'),style:parent.getAttribute('style')||''});
      const attributes=['x','y','transform'].map(name=>({name,from:prior.getAttribute(name),to:node.getAttribute(name)}));
      prior.remove();holder.append(node);stable.append(holder);textMoves.push({node,parent,holder,attributes});
    }
    const changingOldText=Array.from(old.querySelectorAll('text'));
    const changingNewText=Array.from(target.querySelectorAll('text'));
    const shore=el('g',{'class':'map-boundaries'});
    target.querySelectorAll('[data-coast-border]').forEach(n=>shore.append(n));
    old.querySelectorAll('[data-coast-border]').forEach(n=>n.remove());
    // Reuse unchanged shared borders as well as unchanged country fills.
    for(const path of Array.from(target.querySelectorAll('[data-boundary]'))){
      const prior=Array.from(old.querySelectorAll('[data-boundary]')).find(n=>n.getAttribute('d')===path.getAttribute('d')&&n.dataset.owners===path.dataset.owners);
      if(prior){prior.remove();shore.append(path);}
    }
    stable.append(shore);
    target.style.pointerEvents='none';viewport.replaceChildren(stable,old,target);
    const changes=territorialChanges(previousCheckpoint,checkpoint,previousGeometry,geometry);
    const revealLayer=reverse?old:target;
    // Transfers blend ownership without inventing a direction of conquest.
    const allowed=new Set(transition.kind==='split' ? transition.after||[] : []);
    const changed=new Set((reverse?changes.leaving:changes.entering).filter(id=>allowed.has(id)));
    const revealDefs=el('defs'),reveals=[];
    viewport.prepend(revealDefs);
    for(const region of revealLayer.querySelectorAll('[data-region]')){
      if(!changed.has(region.dataset.region))continue;
      const path=region.querySelector('path');if(!path)continue;
      // Clip an existing fill, including the land clip; never scale the
      // coastline itself or store a second set of intermediate polygons.
      const fill=path.parentNode===region?path:path.parentNode;
      const box=path.getBBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
      const radius=Math.hypot(box.width,box.height)/2+16;
      const id='map-territory-reveal-'+reveals.length;
      const clip=el('clipPath',{id,clipPathUnits:'userSpaceOnUse'}),circle=el('circle',{cx,cy,r:0});
      clip.append(circle);revealDefs.append(clip);
      const wrapper=el('g',{'clip-path':`url(#${id})`,'data-territory-reveal':region.dataset.region});
      fill.replaceWith(wrapper);wrapper.append(fill);reveals.push({wrapper,fill,circle,radius});
    }
    const details=Array.from(target.children).filter(n=>!n.hasAttribute('data-country'));
    const drawingLayer=reverse?old:target;
    const affected=new Set([...(transition.before||[]),...(transition.after||[])]);
    const affectedNames=new Set([...(previousCheckpoint?.regions||[]),...(checkpoint?.regions||[])].filter(r=>affected.has(r.shape)).map(r=>r.title));
    const strokes=Array.from(drawingLayer.querySelectorAll('[data-boundary]')).filter(path=>JSON.parse(path.dataset.owners||'[]').some(name=>affectedNames.has(name))).map(path=>({path,length:path.getTotalLength()}));
    viewport.dataset.territoryChanges=String(reveals.length);
    const restore=()=>{
      for(const {wrapper,fill} of reveals)wrapper.replaceWith(fill);
      revealDefs.remove();
      for(const {path} of strokes){path.removeAttribute('stroke-dasharray');path.removeAttribute('stroke-dashoffset');}
      delete viewport.dataset.territoryChanges;
      for(const {node,parent,holder,attributes} of textMoves){
        for(const {name,to} of attributes)if(to===null)node.removeAttribute(name);else node.setAttribute(name,to);
        parent.append(node);holder.remove();
      }
      changingNewText.forEach(n=>n.removeAttribute('opacity'));
      details.forEach(n=>n.removeAttribute('opacity'));
      for(const [group,children] of groups)group.replaceChildren(...children);
    };
    const paint=p=>{
      old.setAttribute('opacity',reverse&&reveals.length?1:1-p);target.setAttribute('opacity',reverse||!reveals.length?p:1);
      for(const {circle,radius} of reveals)circle.setAttribute('r',radius*(reverse?1-p:p));
      details.forEach(n=>n.setAttribute('opacity',p));
      const ink=Math.max(0,Math.min(1,(p-.15)/.75));
      for(const {path,length} of strokes){path.setAttribute('stroke-dasharray',String(length));path.setAttribute('stroke-dashoffset',String(length*(reverse?ink:1-ink)));}
      for(const {node,attributes} of textMoves)for(const {name,from,to} of attributes){
        const a=numbers(from),b=numbers(to);
        if(from!==null&&to!==null&&a.length===b.length){let i=0;node.setAttribute(name,to.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi,()=>String(a[i]+(b[i]-a[i++])*p)));}
      }
      changingOldText.forEach(n=>n.setAttribute('opacity',Math.max(0,1-p*2)));
      changingNewText.forEach(n=>n.setAttribute('opacity',Math.max(0,p*2-1)));
    };
    return {paint,restore};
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

  const fields=new Map(),encodedFields=new Map();
  let nextField=0;
  function arrivalTexture(before,after,pieces,atlas,terrain,origins){
    // Compute only the affected window. Extra margin includes old neighbours.
    const boxes=pieces.map(n=>n.matches('circle')?n.parentNode.getBBox():n.getBBox());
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
    if(terrain){
      ctx.drawImage(terrain,...atlas.viewBox);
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
    const ref=value=>value?.startsWith('url(#')?document.getElementById(value.slice(5,-1)):null;
    const outline=n=>{
      if(n.matches('use'))n=document.getElementById(n.href.baseVal.slice(1));
      return new Path2D(n.getAttribute('d')||'');
    };
    function draw(n){
      const fill=n.getAttribute('fill'),gradient=ref(fill);
      const value=id(gradient?.querySelector('stop')?.getAttribute('stop-color')||fill);
      ctx.save();
      ctx.fillStyle='rgb('+value+',0,0)';
      const clip=ref(n.closest('[clip-path]')?.getAttribute('clip-path'));
      if(clip){
        const land=new Path2D();
        for(const part of clip.children)land.addPath(outline(part));
        ctx.clip(land);
      }
      if(n.matches('path,use'))ctx.clip(outline(n));
      if(gradient||n.matches('circle')){
        const transform=(gradient||n).getAttribute(gradient?'gradientTransform':'transform');
        const v=transform.match(/-?[\d.]+/g).map(Number);
        if(v.length===4)v.splice(2,0,0);
        const radius=Number(n.getAttribute('r')||1);
        ctx.beginPath();ctx.ellipse(v[0],v[1],radius*v[3],radius*v[4],v[2]*Math.PI/180,0,2*Math.PI);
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
    const a=raster(before),b=raster(after);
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
  function frontiers(earlier,later,target,atlas,terrain,origins,cleanups,nextIndex){
    const isArea=n=>n.matches('.pol-area:is(use,rect),.pol-area > use,.atlas-area > path,path[data-layer="countries"]:not([transform]),.atlas-area > circle')?
      !/^(transparent|none)/.test(n.getAttribute('fill')||'none')&&n.getAttribute('fill-opacity')!=='0':
      n.matches('g[clip-path][data-layer="countries"]')&&n.querySelector('circle');
    const sameShape=(n,list)=>n.matches('path')&&list.some(m=>m.getAttribute('d')===n.getAttribute('d'));
    const before=earlier.filter(n=>isArea(n)&&!sameShape(n,later));
    const after=later.filter(n=>isArea(n)&&!sameShape(n,earlier));
    if(!before.length&&!after.length)return;
    const isBorder=n=>n.matches('.pol-border,.atlas-borders > path');
    const retiring=[...before,...earlier.filter(isBorder)],advancing=[...after,...later.filter(isBorder)];
    const pieces=[...retiring,...advancing];
    // Keep a small LRU of decoded images outside the repeated world group.
    // Never retain the animated scenes, their masks or the cost grids.
    const key=atlas.index+'|'+nextIndex+'|'+pieces.length;
    let field=fields.get(key);
    if(!field){
      // Reuse the compressed field on return trips without keeping every
      // decoded image or a reference to any previous scene.
      const encoded=encodedFields.get(key)??arrivalTexture(before,after,pieces,atlas,terrain,origins);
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
      texture.onload=()=>{field.ready=true;texture.onload=null;};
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

    const paints=[],pendingMasks=[];
    for(const [nodes,sign,name] of [[retiring,-1,'retreat'],[advancing,1,'advance']]){
      if(!nodes.length)continue;
      const key='atlas-'+name;
      const filter=el('filter',{id:key+'-level',filterUnits:'userSpaceOnUse',...bounds,'color-interpolation-filters':'sRGB'});
      const matrix=el('feColorMatrix',{type:'matrix'});
      filter.append(matrix);
      const mask=el('mask',{id:key,maskUnits:'userSpaceOnUse',...bounds});
      mask.append(el('use',{href:'#'+texture.id,filter:'url(#'+key+'-level)'}));
      defs.append(filter,mask);
      paints.push(p=>{
        const base=sign>0?p:1-p;
        const row=[-sign*20,sign*(20*p+.5)-base+(sign<0?1:0),0,0,base].join(' ');
        matrix.setAttribute('values',row+' '+row+' '+row+' 0 0 0 1 0');
      });
      // One composite per consecutive run, retaining the original stacking order.
      const members=new Set(nodes);
      for(const n of nodes){
        if(members.has(n.previousElementSibling))continue;
        const wrap=el('g');
        pendingMasks.push({wrap,sign,mask:'url(#'+key+')'});
        n.before(wrap);
        while(members.has(wrap.nextElementSibling))wrap.append(wrap.nextElementSibling);
        cleanups.push(()=>wrap.replaceWith(...wrap.childNodes));
      }
    }
    target.prepend(defs);
    cleanups.push(()=>defs.remove());
    let lastProgress=0;
    const loaded=()=>paintField(lastProgress);
    if(!field.ready){
      texture.addEventListener('load',loaded,{once:true});
      cleanups.push(()=>texture.removeEventListener('load',loaded));
    }
    function paintField(p){
      lastProgress=p;
      // An SVG mask with an undecoded image is fully transparent. Keep
      // the previous composite visible until both masks can paint together.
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
    return {nodes:pieces,paint:paintField};
  }

  function atlasScene({viewport,previous,previousCheckpoint,checkpoint,step,terrain,showCountries},nodes){
    const old=previous[0],target=nodes[0];
    if(!old||!target||!old.hasAttribute('data-atlas')||!target.hasAttribute('data-atlas')){
      const oldWrap=el('g',{'aria-hidden':'true','pointer-events':'none'}),newWrap=el('g');
      oldWrap.append(...previous);newWrap.append(...nodes);
      viewport.replaceChildren(oldWrap,newWrap);
      return {
        paint(p){oldWrap.setAttribute('opacity',1-p);newWrap.setAttribute('opacity',p);},
        restore(){}
      };
    }
    old.setAttribute('aria-hidden','true');
    old.setAttribute('pointer-events','none');
    old.querySelectorAll('[tabindex]').forEach(n=>n.removeAttribute('tabindex'));
    old.querySelectorAll('.is-selected').forEach(n=>n.classList.remove('is-selected'));
    old.querySelectorAll(':scope > [data-sea],:scope > rect').forEach(n=>n.remove());

    const cleanups=[];
    const sameSurface=previousCheckpoint.atlas?.surface===checkpoint.atlas?.surface;
    const oldSurface=old.querySelector(':scope > [data-surface]');
    const newSurface=target.querySelector(':scope > [data-surface]');
    const surfacePaints=[];
    if(sameSurface){
      oldSurface?.remove();
    }else if(oldSurface&&newSurface){
      const oldWidth=previousCheckpoint.atlas?.viewBox?.[2]||1774;
      const newWidth=checkpoint.atlas?.viewBox?.[2]||1774;
      if(oldWidth!==newWidth)oldSurface.setAttribute('transform',`scale(${(newWidth/oldWidth).toFixed(4)} 1)`);
      target.insertBefore(oldSurface,newSurface.nextSibling);
      cleanups.push(()=>oldSurface.remove());
      surfacePaints.push(p=>{oldSurface.style.opacity=(1-p).toFixed(3);});
    }

    // Compare individual domains inside a grouped political piece. Keep
    // nested filter/clip stacks intact, in their original coordinate space.
    const parts=group=>Array.from(group.children).flatMap(n=>
      n.matches('.atlas-area,.atlas-borders,.atlas-politics')?[...n.children]:
      n.matches('defs,clipPath,[data-surface],[data-sea],rect')?[]:[n])
      .flatMap(n=>n.matches('g.pol-area[fill-opacity]')?[...n.children]:[n]);
    const washKey=n=>'wash|'+Array.from(n.querySelectorAll('circle'))
      .map(c=>[c.getAttribute('transform'),c.getAttribute('fill'),c.getAttribute('opacity')].join(',')).join(';');
    const key=n=>n.dataset.piece?'piece|'+n.dataset.piece:
      n.matches('path')?'path|'+[n.getAttribute('d'),n.getAttribute('fill'),n.getAttribute('fill-opacity'),n.getAttribute('stroke'),n.getAttribute('transform')].join('|'):
      n.matches('circle')?'pin|'+[n.dataset.pin,n.getAttribute('cx'),n.getAttribute('cy'),n.getAttribute('transform')].join('|'):
      n.dataset.route?'route|'+n.dataset.route:
      n.matches('g[clip-path]')&&n.querySelector('circle')?washKey(n):
      n.dataset.towns?'towns|'+n.dataset.towns:
      n.dataset.city?'city|'+n.dataset.city+'|'+n.getAttribute('transform')+'|'+labelText(n):
      n.matches('text')?'text|'+n.textContent+'|'+n.getAttribute('x')+'|'+n.getAttribute('y')+'|'+n.dataset.layer:
      n.outerHTML;

    const oldParts=parts(old),newParts=parts(target);
    const isLabel=n=>n.matches('text,[data-city]');


    const before=new Map();
    for(const n of oldParts)if(!isLabel(n)){
      const k=key(n);
      if(!before.has(k))before.set(k,[]);
      before.get(k).push(n);
    }
    const entering=[],outgoing=[];
    for(const node of newParts){
      if(isLabel(node))continue;
      const list=before.get(key(node));
      if(list?.length){
        list.shift().style.display='none';
      }else entering.push(node);
    }
    for(const list of before.values())for(const n of list)outgoing.push(n);

    target.insertBefore(old,target.querySelector('.atlas-politics,.atlas-area,.atlas-borders'));
    const effects=[];
    if(showCountries&&Math.abs(step)===1){
      const [a,b]=step>0?[outgoing,entering]:[entering,outgoing];
      const [from,to]=step>0?[previousCheckpoint,checkpoint]:[checkpoint,previousCheckpoint];
      const front=frontiers(a,b,target,from.atlas,terrain,to.frontOrigins||[],cleanups,to.atlas.index);
      if(front)effects.push(front);
    }
    const moving=new Set(effects.flatMap(e=>e.nodes));
    const oldLabels=oldParts.filter(n=>isLabel(n)&&!n.hasAttribute('data-label-hidden')&&getComputedStyle(n).visibility!=='hidden');
    const newLabels=newParts.filter(n=>isLabel(n)&&!n.hasAttribute('data-label-hidden')&&getComputedStyle(n).visibility!=='hidden');
    for(const n of oldParts)if(isLabel(n)&&!oldLabels.includes(n))n.style.display='none';
    const unusedOld=new Set(oldLabels);
    const gliding=[],fadingOut=[],fadingIn=[];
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
        match.style.display='none';
        const oldPos=labelCoords(match);
        const dx=oldPos[0]-nextPos[0],dy=oldPos[1]-nextPos[1];
        if(Math.hypot(dx,dy)>=0.6){
          const baseTransform=nextNode.getAttribute('transform')||'';
          gliding.push({nextNode,dx,dy,oldPos,nextPos,baseTransform,isCity:Boolean(nextNode.dataset.city)});
          cleanups.push(()=>{
            if(baseTransform)nextNode.setAttribute('transform',baseTransform);
            else nextNode.removeAttribute('transform');
          });
        }
      }else{
        fadingIn.push(nextNode);
        cleanups.push(()=>nextNode.style.removeProperty('opacity'));
      }
    }
    for(const rem of unusedOld)fadingOut.push(rem);

    const fadeInArt=entering.filter(n=>!moving.has(n));
    for(const node of fadeInArt)cleanups.push(()=>node.style.removeProperty('opacity'));
    const fades=[...outgoing.filter(n=>!moving.has(n)),...fadeInArt].map(n=>({
      n,enter:fadeInArt.includes(n),alpha:Number(n.getAttribute('opacity')??1)
    }));
    return {
      duration:effects.length?1750:undefined,
      paint(p){
        for(const fn of surfacePaints)fn(p);
        for(const effect of effects)effect.paint(step<0?1-p:p);
        for(const {n,enter,alpha} of fades)n.style.opacity=(alpha*(enter?p:1-p)).toFixed(3);
        for(const {nextNode,dx,dy,oldPos,nextPos,baseTransform,isCity} of gliding){
          if(isCity){
            const cx=oldPos[0]+(nextPos[0]-oldPos[0])*p,cy=oldPos[1]+(nextPos[1]-oldPos[1])*p;
            nextNode.setAttribute('transform',`translate(${cx.toFixed(2)} ${cy.toFixed(2)})`);
          }else{
            nextNode.setAttribute('transform',`translate(${(dx*(1-p)).toFixed(2)} ${(dy*(1-p)).toFixed(2)})`+(baseTransform?' '+baseTransform:''));
          }
        }
        const labelOut=(1-smoothStep(p/0.5)).toFixed(3);
        const labelIn=smoothStep((p-0.5)/0.5).toFixed(3);
        for(const n of fadingOut)n.style.opacity=labelOut;
        for(const n of fadingIn)n.style.opacity=labelIn;
      },
      restore(){
        for(let i=cleanups.length-1;i>=0;i--)cleanups[i]();
        old.remove();
      }
    };
  }

  // Follow a fractional position without crossing a checkpoint in one frame.
  function followFrame(value,target,elapsed,migration=false){
    // A long upload frame must not consume most of the drift phase at once.
    const limit=Math.min(migration ? .04 : .2,Math.max(0,elapsed)/(migration?450:105));
    return value+Math.max(-limit,Math.min(limit,target-value));
  }

  // All scene types use one clock, one reduced-motion listener and one
  // completion path, including interruption by pagehide.
  function animate(options){
    const {viewport,transition,onProgress,onFinish}=options;
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    if(motion.matches){onProgress(1);return null;}
    const nodes=Array.from(viewport.children),migration=transition.kind==='migration'||transition.kind==='atlas-migration';
    const scene=transition.kind==='atlas-migration'?window.LotmMigration.scene(options,nodes):
      transition.kind==='atlas'?atlasScene(options,nodes):
      migration?migrationScene(options,nodes):politicalScene(options,nodes);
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
      if(target!=null){
        const elapsed=clock.last===null?16:time-clock.last;
        clock.last=time;
        const next=followFrame(progress,target,elapsed,migration);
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
    finish.wake=()=>{if(!frame&&!done)frame=requestAnimationFrame(tick);};
    return finish;
  }
  const api={followFrame,arrivalTimes,advanceFrame,compactCheckpoints,yearRange,timelineLayout,travelDuration,territorialChanges,between,animate};
  if(typeof module==='object'&&module.exports)module.exports=api;else window.LotmMapTransition=api;
})();
