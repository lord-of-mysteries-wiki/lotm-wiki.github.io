(() => {
  'use strict';
  const root=document.querySelector('[data-world-map]');
  if(!root) return;
  const {geometry,checkpoints,labels:L,archive,restore}=window.LotmMapData.decode(JSON.parse(root.querySelector('[data-map-data]').textContent));
  const motion=window.LotmMapTransition;
  let {positions,bands}=motion.timelineLayout(checkpoints);
  const $=q=>root.querySelector(q), svg=$('.map-svg'), viewport=$('[data-map-viewport]');
  const world=$('#map-world-scene'),backdrop=$('[data-map-base]');
  const slider=$('[data-time]'),ticks=$('.map-ticks'),eraBand=$('.map-era-band');
  const previousStep=$('[data-step="-1"]'),nextStep=$('[data-step="1"]');
  const layerInputs=Array.from(root.querySelectorAll('[data-map-layer]'));
  const visibility=$('[data-map-visibility]');
  const activeLayers=()=>layerInputs.filter(input=>input.checked).map(input=>input.value);
  let savedLayers=activeLayers(),scrubbing=false;
  let current=-1,requested=Math.max(0,checkpoints.findIndex(c=>c.defaultView));
  let goal=requested,following=false,stepping=false,driveFrame=0,jumpTimer=0;
  const [left,top,width,height]=geometry.viewBox;
  const center={x:left+width/2,y:top+height/2};
  let displayedPosition=positions[requested],finishTransition=null;
  let zoom=1,pan={x:0,y:0},drag=null,screenScale=1,initialView=true;
  let selection=null,pinned=false;
  const markers=new Map(),items=new Map();
  const {cityHit,cityDistance,cityRadius,selectLabels,overviewPositions,atlasCaptions,captionLayout,captionOverlap,cityCaptionOffset,labelPixels,interactionLevel,interactionZoom,zoomPercent}=window.LotmMapData;
  const scaleLabel=$('[data-map-scale]');
  const hoverHint=L.map_hover_hint.replace('{region}',interactionZoom.region).replace('{city}',interactionZoom.city);
  const interactive=new Set();
  let level=-1,cityPicking=false;
  const closeButton=$('.map-close');
  const element=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
  const vector=(tag,attrs={})=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs).forEach(([k,v])=>el.setAttribute(k,v));return el;};
  const wrapPan=x=>{const period=geometry.viewBox[2]*zoom;return ((x+period/2)%period+period)%period-period/2;};
  // Each SVG <use> clones the entire live scene, including animated filters.
  // Only mount copies that actually intersect the camera, even while panning.
  const copies=new Map();
  function syncWorldCopies(){
    const width=svg.viewBox.baseVal.width,period=geometry.viewBox[2]*zoom;
    const first=Math.ceil((-width/2-pan.x)/period-.5);
    const last=Math.floor((width/2-pan.x)/period+.5);
    for(const [i,node] of copies)if(i<first||i>last){
      node.remove();copies.delete(i);
    }
    for(let i=first;i<=last;i++)if(i){
      if(!copies.has(i)){
        const copy=vector('use',{href:'#map-world-scene','data-world-copy':i,'aria-hidden':'true'});
        copies.set(i,copy);svg.append(copy);
      }
      const node=copies.get(i),offset='translate('+i*period+' 0)';
      if(node.getAttribute('transform')!==offset)node.setAttribute('transform',offset);
    }
  }
  // Tick marks stay present even when adjacent dates would overlap.
  const isConcreteYear=s=>/^约?\d+年(\d+月|初)?$/.test(s||'');
  function initTimeline(){
    slider.disabled=checkpoints.length<2;
    $('.map-slider').style.setProperty('--map-bands',bands.map(b=>b.width+'fr').join(' '));
    const segments=$('.map-track-segments');
    for(const {era} of bands){
      const label=element('span');
      label.title=L['map_era_'+era];
      label.append(element('span',label.title));
      eraBand.append(label);
      segments.append(element('span'));
    }
    checkpoints.forEach((c,i)=>{
      const date=isConcreteYear(c.label)?c.label:'';
      const tick=element('span',date);
      tick.dataset.date=date;
      if(!date)tick.dataset.unnamed='';
      tick.title=[...new Set([L['map_era_'+c.era],date,c.title].filter(Boolean))].join(' · ');
      tick.style.left=(positions[i]/slider.max*100)+'%';
      ticks.append(tick);
    });
  }
  let previewTick=-1,axisWidth=0,shownTick=-1;
  function spaceTicks(labels,width,compact){
    const gap=compact?5:9;
    for(const label of labels){
      const date=label.dataset.date;
      if(!date){label.textContent='';continue;}
      label.textContent=compact?date.replace(/^(约?\d+)年$/,'$1').replace(/^(\d+)年初$/,'$1初').replace(/^(\d+)年(\d+)月$/,'$1.$2'):date.replace(/^(\d+)年$/,'$1');
    }
    // Leave room for dated stops while keeping unnamed nodes compact.
    const widths=width<520?[]:labels.map(t=>t.dataset.date?Math.ceil(t.getBoundingClientRect().width)+1:0);
    const gaps=widths.slice(1).map((w,i)=>{
      const prev=widths[i];
      const px=(w&&prev)?(w+prev)/2+gap:(w||prev)?Math.max(10,(w||prev)/2+4):8;
      return px*1000/width;
    });
    // A phone cannot show every year at once. Reserving width for hidden
    // dates leaves only ~2px between unnamed stages. Give each stop the
    // normal minimum share and let elapsed time distribute the remainder.
    ({positions,bands}=motion.timelineLayout(checkpoints,gaps));
    $('.map-slider').style.setProperty('--map-bands',bands.map(b=>b.width+'fr').join(' '));
    labels.forEach((tick,i)=>tick.style.left=(positions[i]/slider.max*100)+'%');
    if(!scrubbing&&!jumpTimer&&!finishTransition&&current>=0){
      displayedPosition=positions[current];
      slider.value=String(displayedPosition);
    }
    axisWidth=width;
  }
  function layoutDateLabels(){
    const width=ticks.clientWidth;
    if(!width)return;
    const labels=Array.from(ticks.children);
    const compact=width<980;
    if(width!==axisWidth)spaceTicks(labels,width,compact);
    const cells=Array.from(eraBand.children);
    for(const cell of cells)cell.firstChild.textContent=width<520?cell.title.replace(/^第/,''):cell.title;
    const eraLabels=cells.map((cell,index)=>({index,priority:cell.classList.contains('is-current')?0:1,
      box:cell.firstChild.getBoundingClientRect()}));
    const active=new Set(selectLabels(eraLabels,4));
    cells.forEach((cell,i)=>cell.style.visibility=active.has(i)?'':'hidden');
    const boxes=labels.flatMap((label,i)=>{
      if(!label.dataset.date)return [];
      const {left,right}=label.getBoundingClientRect();
      const firstInEra=checkpoints[i-1]?.era!==checkpoints[i].era;
      const priority=i===shownTick?0:i===previewTick?1:firstInEra?2:3;
      return [{label,left,right,priority}];
    });
    const visible=[];
    for(const box of boxes.sort((a,b)=>a.priority-b.priority)){
      const gap=compact?4:8;
      const overlaps=visible.some(other=>box.left<other.right+gap&&box.right+gap>other.left);
      box.label.toggleAttribute('data-collapsed',overlaps);
      if(!overlaps)visible.push(box);
    }
  }
  function updateTimeline(index=current){
    if(index===shownTick)return;
    shownTick=index;
    const segments=$('.map-track-segments');
    for(const [i,band] of bands.entries()){
      const active=band.era===checkpoints[index].era;
      eraBand.children[i].classList.toggle('is-current',active);
      segments.children[i]?.classList.toggle('is-current',active);
    }
    for(const [i,tick] of Array.from(ticks.children).entries())tick.classList.toggle('is-current',i===index);
    slider.setAttribute('aria-valuetext',ticks.children[index].title);
    updateStepButtons();
    layoutDateLabels();
  }
  function updateStepButtons(){
    // A second press is relative to the requested year, even before the
    // moving thumb has crossed the midpoint of the current interval.
    previousStep.disabled=Math.round(goal)===0;
    nextStep.disabled=Math.round(goal)===checkpoints.length-1;
  }

  function choose(item,{pin=false,touch=false}={}){
    cancelHover();
    pinned=Boolean(item&&pin);
    const changed=selection!==item;
    if(changed){
      selection=item;
      renderSelection(touch);
      paintSelection();
      layoutAtlasLabels();
    }
  }
  function renderSelection(touch=false){
    const target=$('[data-selection]'),c=checkpoints[current];
    target.replaceChildren();
    root.classList.toggle('has-selection',Boolean(selection));
    closeButton.hidden=!selection;
    $('.map-panel').scrollTop=0;
    if(c.basemap==='earth'){target.append(element('h2',c.title),element('p',L.map_earth_info));return;}
    if(!selection){target.append(element('h2',L.map_select),element('p',hoverHint,'map-muted'));return;}
    const entry=selection,city=markers.has(entry)?entry:null;
    target.append(element('h2',entry.name||entry.title));
    if(city){
      if(city.country)target.append(element('p',city.country,'map-muted'));
      // Keep coincident places separately accessible without displacing the dots.
      const nearby=c.cities.filter(other=>cityDistance(city.at,other.at,geometry.viewBox[2],screenScale)<=2*cityRadius(touch));
      if(nearby.length>1){
        const list=element('div','','map-nearby');
        list.setAttribute('role','group');list.setAttribute('aria-label',L.map_nearby);
        for(const other of nearby){
          const button=element('button',other.name);
          button.type='button';
          button.setAttribute('aria-pressed',String(other===city));
          button.onclick=()=>{
            choose(other,{pin:true,touch});
            target.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
          };
          list.append(button);
        }
        target.append(list);
      }
    }
    if(entry.related)target.append(element('p',L.map_related_site.replace('{place}',entry.related),'map-muted'));
    else if(entry.certainty==='inferred')target.append(element('p',city?L.map_city_schematic:L.map_boundary_inferred,'map-muted'));
    if(entry.excerpt)target.append(element('p',entry.excerpt,'map-entry-excerpt'));
    const link=element('a',L.map_preview_entry,'button');link.insertAdjacentHTML('beforeend',' <svg class="wiki-icon" aria-hidden="true" focusable="false"><use href="#wiki-icon-forward"></use></svg>');link.href=entry.url;target.append(link);
    if(entry.excerptSources?.length){const details=element('details'),list=element('ul');details.append(element('summary',L.map_source),list);entry.excerptSources.forEach(source=>list.append(element('li',source)));target.append(details);}
  }
  function paintSelection(){
    for(const [node,item] of items){
      const active=item===selection;
      node.classList.toggle('is-selected',active);
      node.setAttribute('aria-pressed',String(active));
    }
  }

  const definitions=$('[data-map-static]');
  function mapButton(tag,item,attrs){
    const node=vector(tag,{role:'button',tabindex:'0','aria-label':item.name||item.title,'aria-pressed':'false',...attrs});
    const local=item.scope==='region'||/(旧境|地区)$/.test(item.name||item.title);
    node.dataset.minLevel=attrs['data-city']?2:local?1:0;
    items.set(node,item);
    return node;
  }
  function updateInteraction(force=false){
    const next=interactionLevel(zoom);
    if(!force&&level===next)return;
    level=next;
    const enabled=new Set(activeLayers());
    cityPicking=level===2&&enabled.has('cities');
    interactive.clear();
    let keepSelection=false;
    for(const [node,item] of items){
      const layer=node.closest('[data-layer]')?.dataset.layer;
      const allow=level>=Number(node.dataset.minLevel)&&(!layer||enabled.has(layer));
      if(allow){
        interactive.add(node);
        if(selection===item)keepSelection=true;
        node.removeAttribute('aria-disabled');
        node.setAttribute('tabindex','0');
      }else{
        node.setAttribute('aria-disabled','true');
        node.removeAttribute('tabindex');
        if(document.activeElement===node)node.blur();
      }
    }
    if(selection&&!keepSelection)choose(null);
  }
  // Keep the current map on screen until the requested coastline can be drawn.
  const bitmaps=new Map(),spriteBooks=new Map(),detailFiles=new Map();
  // Hold only two compressed files for a round trip across a change of
  // terrain. Their decoded textures and object URLs still expire on exit.
  async function detailFile(url,signal){
    let blob=detailFiles.get(url);
    if(!blob){
      const response=await fetch(url,{signal});
      if(!response.ok)throw Error('Map image '+response.status);
      blob=await response.blob();
      if(signal.aborted)return;
    }
    detailFiles.delete(url);
    if(detailFiles.size>=2)detailFiles.delete(detailFiles.keys().next().value);
    detailFiles.set(url,blob);
    return blob;
  }
  let nextBitmap=0;
  function bitmap(url,detail=false,box=geometry.viewBox){
    if(!bitmaps.has(url)){
      const [x,y,width,height]=box;
      const id='map-surface-'+nextBitmap++;
      const image=vector('image',{id,x,y,width,height,preserveAspectRatio:'none'});
      const controller=detail?new AbortController():null;
      let localURL;
      function releaseImage(){
        image.onload=image.onerror=null;
        image.removeAttribute('href');
        image.remove();
        if(localURL)URL.revokeObjectURL(localURL);
        localURL=null;
      }
      const loaded=new Promise((resolve,reject)=>{
        image.onload=async()=>{
          // load can precede the first paint of a decoded SVG image.
          try{await image.decode?.();}catch{/* Loaded images can still be painted. */}
          resolve('#'+id);
        };
        image.onerror=()=>{
          if(detail)detailFiles.delete(url);
          reject(new Error('Map image '+url));
        };
        definitions.append(image);
        // Retain the compressed detail image while browsing. A new SVG use
        // instance can otherwise trigger a full second download on iOS/Chrome.
        if(detail){
          const {signal}=controller;
          signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
          detailFile(url,signal).then(blob=>{
            if(signal.aborted)return;
            localURL=URL.createObjectURL(blob);
            image.setAttribute('href',localURL);
          }).catch(reject);
        }else image.setAttribute('href',url);
      }).catch(error=>{
        if(bitmaps.get(url)?.image===image)bitmaps.delete(url);
        releaseImage();
        throw error;
      });
      bitmaps.set(url,{href:'#'+id,loaded,image,detail,partial:width<geometry.viewBox[2],dispose(){
        controller?.abort();
        releaseImage();
      }});
    }
    return bitmaps.get(url);
  }
  // External <use> fragments can be downloaded again on every frame change.
  // Mount the imported, namespaced symbols in this document exactly once.
  function loadSymbols(url){
    if(!spriteBooks.has(url)){
      const loading=fetch(url).then(response=>{
        if(!response.ok)throw Error('Map symbols '+response.status);
        return response.text();
      }).then(text=>{
        const doc=new DOMParser().parseFromString(text,'image/svg+xml');
        if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror,script,foreignObject,style'))
          throw Error('Invalid map symbols');
        // Only the imported, embedded WebP washes may appear in a sprite.
        const washes=Array.from(doc.querySelectorAll('image'));
        for(const image of washes){
          if(image.parentElement.localName!=='defs'||image.parentElement.parentElement!==doc.documentElement||
              !/^atlas-2-politics-blur-\d+$/.test(image.id)||
              image.hasAttributeNS('http://www.w3.org/1999/xlink','href')||
              !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(image.getAttribute('href')))
            throw Error('Invalid map wash');
        }
        const symbols=vector('g',{'stroke-linejoin':'round','stroke-linecap':'round'});
        symbols.append(...Array.from(doc.documentElement.children));
        definitions.append(symbols);
        // Keep the previous date visible until the small shared washes are
        // decoded. Some engines only support decode() for HTML images.
        return Promise.allSettled(washes.map(image=>image.decode?.()));
      }).catch(error=>{spriteBooks.delete(url);throw error;});
      spriteBooks.set(url,loading);
    }
    return spriteBooks.get(url);
  }
  function showSprite(node,kind){
    const [url,id]=node.dataset[kind].split('#');
    if(document.getElementById(id)){node.setAttribute('href','#'+id);return;}
    loadSymbols(url).then(()=>{
      if(node.isConnected)node.setAttribute('href','#'+id);
    }).catch(()=>{if(node.isConnected)retry.hidden=false;});
  }
  function populatePolitics(container){
    if(container.dataset.loaded)return;
    const [url,id]=container.dataset.politics.split('#');
    const mount=()=>{
      if(!container.isConnected||container.dataset.loaded)return;
      const group=document.getElementById(id);
      if(!group)return;
      container.dataset.loaded='1';
      for(const ref of group.children){
        const pieceId=(ref.getAttribute('href')||ref.getAttribute('xlink:href')||'').slice(1);
        const node=pieceId&&document.getElementById(pieceId)?.firstElementChild;
        if(!node)continue;
        const copy=node.cloneNode(true);
        copy.dataset.piece=pieceId;
        if(copy.classList.contains('pol-area'))motion.prepareInfluences(copy);
        container.append(copy);
      }
    };
    if(document.getElementById(id)){mount();return;}
    loadSymbols(url).then(mount).catch(()=>{if(container.isConnected)retry.hidden=false;});
  }
  // Keep enough overviews to scrub the three early surfaces in both
  // directions. One overview costs ~14 MiB decoded, one detail ~54 MiB.
  function trimBitmaps(){
    const active=new Set(Array.from(backdrop.querySelectorAll('[data-surface] use'),n=>n.getAttribute('href')));
    // The small island is used on both sides of a return trip. Keep it
    // decoded independently of the three full-world overview slots.
    let overviews=Array.from(bitmaps.values()).filter(item=>!item.detail&&!item.partial).length;
    for(const [url,item] of bitmaps){
      if(item.partial||active.has(item.href))continue;
      if(!item.detail){
        if(overviews<=3||!ready.has(url))continue;
        ready.delete(url);
        overviews--;
      }else if(url===checkpoints[current]?.atlas?.detail)continue;
      bitmaps.delete(url);
      item.dispose();
    }
  }
  let detailTimer;
  function revealDetail(image,href){
    // The overview stays opaque. Only sharpen it after the slider settles.
    const detail=vector('use',{href});
    image.append(detail);
    image.dataset.detail='ready';
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      detail.animate?.([{opacity:0},{opacity:1}],{duration:240,easing:'ease-out'});
  }
  function detailWhenZoomed(defer,settled=false){
    clearTimeout(detailTimer);
    const atlas=checkpoints[current].atlas;
    if(!atlas||zoomPercent(zoom)<interactionZoom.region||finishTransition)return;
    const image=backdrop.firstElementChild;
    if(!image||image.dataset.detail||defer||scrubbing||requested!==current)return;
    const cached=bitmaps.get(atlas.detail);
    if(cached?.decoded){
      revealDetail(image,cached.href);
      return;
    }
    // Do not start a full-resolution download at every brief slider stop.
    if(!settled){
      detailTimer=setTimeout(()=>detailWhenZoomed(false,true),180);
      return;
    }
    image.dataset.detail='loading';
    const entry=bitmap(atlas.detail,true,atlas.viewBox);
    entry.loaded.then(href=>{
      entry.decoded=true;
      if(image!==backdrop.firstElementChild||checkpoints[current]?.atlas?.detail!==atlas.detail||
          finishTransition||scrubbing||requested!==current){
        delete image.dataset.detail;
        return;
      }
      revealDetail(image,href);
    }).catch(()=>{delete image.dataset.detail;});
  }
  // The raster survives overlay rebuilds. During a crossing the previous
  // surface stays mounted above the destination until the final paint.
  function settleSurface(){
    while(backdrop.childElementCount>1)backdrop.lastElementChild.remove();
  }
  let captionsByDate,captionPlan;
  function drawAtlas(c,transitioning){
    const {surface,patch,towns,politics,areas,borders,labels,contacts,marks,routes,viewBox:sceneBox}=c.atlas;
    const enabled=new Set(activeLayers());
    captionsByDate??=checkpoints.map(frame=>atlasCaptions(frame,enabled));
    const [x,y,width,height]=sceneBox||geometry.viewBox;
    const layer=vector('g',{'data-atlas':c.id});
    const base=bitmap(surface,false,[x,y,width,height]);
    bitmaps.delete(surface);
    bitmaps.set(surface,base);
    if(backdrop.firstElementChild?.dataset.surface!==surface||
       backdrop.firstElementChild.querySelector('use')?.getAttribute('href')!==base.href){
      const art=vector('g',{'data-surface':surface});
      art.append(vector('rect',{x,y,width,height,fill:c.atlas.sea,'data-sea':''}),vector('use',{href:base.href}));
      base.loaded.then(()=>ready.add(surface),()=>{if(art.isConnected)retry.hidden=false;});
      backdrop.prepend(art);
    }
    if(!transitioning)settleSurface();
    if(patch)layer.append(vector('use',{href:bitmaps.get(patch).href,'data-terrain-patch':'','pointer-events':'none'}));
    if(politics&&enabled.has('countries'))
      layer.append(vector('g',{class:'atlas-politics','data-politics':politics,'pointer-events':'none','data-layer':'countries'}));
    for(const item of [...c.regions,...c.barriers]){
      const shape=item.shape||item.geometry;
      const parts=areas.filter(a=>a.shape===shape);
      if(!parts.length)continue;
      const area=mapButton('g',item,{class:'atlas-area','data-region':shape,
        'data-layer':parts[0].fill?'countries':'regions'});
      for(const {d,fill,opacity} of parts)area.append(vector('path',{d,fill:fill||'transparent','fill-opacity':opacity??1}));
      layer.append(area);
    }
    // Overlapping spheres of influence are clipped to the contemporary coast.
    // Only a domain with its own article gets a pickable area.
    for(const {fill,d,opacity} of areas.filter(a=>a.shape==='elf-settlement')){
      layer.append(vector('path',{fill,d,opacity,'data-layer':'countries','pointer-events':'none'}));
    }
    const washes=new Map();
    for(const {transform,fill,shape,mask,clip:clipIndex,strength} of contacts){
      const key=clipIndex??'south';
      if(!washes.has(key)){
        const id='coast-'+c.atlas.index+'-'+key;
        const clip=vector('clipPath',{id});
        if(mask)clip.append(vector('path',{d:mask}));
        else layer.querySelectorAll('[data-region^="south-"] path').forEach((path,i)=>{
          path.id=id+'-'+i;
          clip.append(vector('use',{href:'#'+path.id}));
        });
        const attrs={'data-layer':'countries','clip-path':'url(#'+id+')'};
        const item=shape&&c.regions.find(r=>r.shape===shape);
        const reach=item?mapButton('g',item,{...attrs,'data-region':shape,class:'atlas-area'}):
          vector('g',{...attrs,'pointer-events':'none'});
        layer.append(clip,reach);
        washes.set(key,reach);
      }
      // Two flat tones retain the relative strength of a local influence.
      for(const [r,weight] of [[.91,.43],[.57,.57]]){
        washes.get(key).append(vector('circle',{transform,fill,r,opacity:strength*weight}));
      }
    }
    for(const [cx,cy] of marks){
      layer.append(vector('path',{transform:'translate('+cx+' '+cy+')',d:'M0 -5L1.5 -1.5 5 0 1.5 1.5 0 5 -1.5 1.5 -5 0 -1.5 -1.5Z',
        fill:'#ffdf8e',stroke:'#203c3f','data-layer':'countries','pointer-events':'none'}));
    }
    const lines=vector('g',{class:'atlas-borders','data-layer':'countries'});
    for(const {d,river} of borders){
      lines.append(vector('path',{d,stroke:'#243e3a','stroke-width':2.25,opacity:.68}),
        vector('path',{d,stroke:river?'#a0d8da':'#fff3cf','stroke-width':1.05}));
    }
    layer.append(lines);
    if(towns&&enabled.has('cities'))layer.append(vector('use',{'data-towns':towns,'pointer-events':'none','data-layer':'cities'}));
    const cityLabels=new Map(),topics=new Map(c.annotations.map(item=>[item.name,item]));
    const points=new Map(c.cities.map(city=>[city.id,city.at]));
    function pin([cx,cy],type,group='countries'){
      const island=type==='islet';
      layer.append(vector('circle',{cx,cy,'data-pin':type,'data-layer':group,'pointer-events':'none',
        fill:island?'#204b5d':'#fff1be',stroke:island?'#c9eeeb':'#172d35','stroke-width':1.4,
        'vector-effect':'non-scaling-stroke'}));
    }
    function labelNode(label,origin=[0,0]){
      const attrs={class:'atlas-label',x:label.at[0]-origin[0],y:label.at[1]-origin[1],
        'data-layer':label.layer,'data-atlas-size':label.size};
      const topic=topics.get(label.name);
      const node=topic?mapButton('text',topic,{...attrs,'data-annotation':topic.name}):vector('text',attrs);
      if(label.city)node.dataset.offsetY=label.at[1]-origin[1];
      if(label.capital)node.dataset.capital=(label.city?[0,0]:label.point).join(' ');
      if(label.seat)node.dataset.seat=(label.city?[0,0]:label.point).join(' ');
      if(label.route)node.dataset.route='';
      if(label.detail)node.dataset.detail='';
      node.textContent=label.name;
      return node;
    }
    for(const route of routes){
      const trail=vector('g',{'data-layer':'countries','data-route':route.name,'pointer-events':'none',
        fill:'none','stroke-linecap':'round','stroke-dasharray':'7 5'});
      for(const [stroke,width] of [['#163644',3.6],['#ffe6a3',1.85]]){
        trail.append(vector('path',{d:route.d,stroke,'stroke-width':width,'vector-effect':'non-scaling-stroke'}));
      }
      layer.append(trail);
      for(const point of route.points)pin(point,'stop');
    }
    for(const label of labels){
      if(label.islet)pin(label.islet,'islet',label.layer);
      if(label.seat&&enabled.has('countries'))pin(points.get(label.city)||label.point,'seat');
    }
    for(const label of captionsByDate[current]){
      if(label.city)cityLabels.set(label.city,label);
      else layer.append(labelNode(label));
    }
    const places=new Set();
    if(enabled.has('cities'))for(const city of c.cities){
      const marker=mapButton('g',city,{class:'atlas-city','data-layer':'cities','data-city':city.id});
      const key=city.at.join(',');
      if(places.has(key))marker.dataset.coincident='';
      places.add(key);
      const label=cityLabels.get(city.id)||{name:city.name,layer:'cities',at:[city.at[0],city.at[1]+12],size:10};
      if(label.seat)marker.dataset.seat='';
      marker.append(vector('circle'),labelNode(label,city.at));
      markers.set(city,marker);
      layer.append(marker);
    }
    viewport.append(layer);
  }
  function updateLayers(){
    const enabled=new Set(activeLayers());
    const title=enabled.size?L.map_hide_layers:L.map_restore_layers;
    visibility.title=title;
    visibility.setAttribute('aria-label',title);
    visibility.classList.toggle('is-off',!enabled.size);
    for(const el of viewport.querySelectorAll('[data-layer]')){
      const visible=enabled.has(el.dataset.layer);
      if(visible&&el.dataset.towns&&!el.hasAttribute('href'))showSprite(el,'towns');
      if(visible&&el.dataset.politics)populatePolitics(el);
      el.style.display=visible?'':'none';
    }
    updateInteraction(true);
  }
  function changeLayers(){
    finishTransition?.();
    resetPointer();
    choose(null);
    captionsByDate=captionPlan=null;
    draw();
  }
  for(const input of layerInputs)input.onchange=changeLayers;
  visibility.onclick=()=>{
    const enabled=activeLayers();
    if(enabled.length)savedLayers=enabled;
    for(const input of layerInputs)input.checked=!enabled.length&&savedLayers.includes(input.value);
    changeLayers();
  };
  function draw(deferDetail=false){
    const c=checkpoints[current];
    viewport.replaceChildren();
    items.clear();markers.clear();
    drawAtlas(c,deferDetail);
    updateLayers();
    transform(deferDetail);
  }
  const retry=$('[data-map-retry]');
  let requestNumber=0;
  // The goal is a fractional checkpoint index, independent of responsive
  // tick spacing. Only the active interval owns the map and the thumb.
  function drive(){
    driveFrame=0;
    if(finishTransition&&following){finishTransition.wake();return;}
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next=reduced||!following?Math.round(goal):current+Math.sign(goal-current);
    if(next===current){
      finishTransition?.();
      if(!following)updateTimeline(current);
      if(requested!==current){
        requestNumber++;
        requested=current;
        svg.removeAttribute('aria-busy');
      }
      if(!scrubbing){
        following=false;
        detailWhenZoomed(false);
      }
      return;
    }
    if(requested!==next||!svg.hasAttribute('aria-busy'))seek(next);
  }
  function scheduleDrive(){
    if(!driveFrame&&!jumpTimer)driveFrame=requestAnimationFrame(drive);
  }
  // Keep the rendered frame until the next scene is ready. One timer
  // coalesces successive presses, without stacking intermediate animations.
  function requestSeek(index,mode,delay=0){
    clearTimeout(jumpTimer);jumpTimer=0;
    index=Math.max(0,Math.min(checkpoints.length-1,index));
    following=mode!=='jump'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    stepping=mode==='step';
    goal=following?index:Math.round(index);
    updateStepButtons();
    retry.hidden=true;
    slider.value=String(following?displayedPosition:positions[goal]);
    if(following&&!delay){
      if(finishTransition)finishTransition.wake();
      else scheduleDrive();
      return;
    }
    finishTransition?.pause();
    cancelAnimationFrame(driveFrame);driveFrame=0;
    requestNumber++;
    requested=current;
    svg.removeAttribute('aria-busy');
    if(delay)jumpTimer=setTimeout(()=>{jumpTimer=0;scheduleDrive();},delay);
    else scheduleDrive();
  }
  function sliderIndex(value){
    const right=positions.findIndex(p=>p>=value);
    let index=right<=0?(right===0?0:positions.length-1):
      right-1+(value-positions[right-1])/(positions[right]-positions[right-1]);
    // Allow rounded mouse coordinates. On narrow rails half a CSS pixel
    // can swallow the whole tail of an interval; snap on release instead.
    const tick=Math.round(index);
    const tolerance=ticks.clientWidth<520 ? .05 : .55;
    if(Math.abs(value-positions[tick])*ticks.clientWidth/1000<tolerance)index=tick;
    return index;
  }
  const ready=new Set(),archives=new Map();
  function loadHistory(url){
    if(!archives.has(url))archives.set(url,fetch(url).then(response=>{
      if(!response.ok)throw Error('Map '+response.status);
      return response.json();
    }).then(restore).then(()=>ready.add(url)).catch(error=>{archives.delete(url);throw error;}));
    return archives.get(url);
  }
  retry.onclick=()=>{
    retry.hidden=true;
    if(current!==requested)seek(requested);
    else {finishTransition?.();choose(null);draw();}
  };
  function seek(index){
    requested=Math.min(checkpoints.length-1,Math.max(0,index));
    const serial=++requestNumber;
    retry.hidden=true;
    svg.removeAttribute('aria-busy');
    if(requested===current)return;
    const target=checkpoints[requested],pending=[];
    const step=requested-current;
    // Two dates can share one drawing. The thumb still follows a drag
    // through that interval without animating identical layers.
    const change=following&&current>=0&&Math.abs(step)===1
      ? motion.between(checkpoints[current],target)??{transition:{kind:'rail'}}
      : null;
    const migrating=change?.transition.kind==='atlas-migration';
    const coasts=migrating?(target.atlas.distances||checkpoints[current].atlas.distances):null;
    if(coasts&&!ready.has(coasts)&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
      pending.push(window.LotmMigration.load(coasts).then(()=>ready.add(coasts)));
    const history=target.atlas.needsLines&&archive.fourth;
    if(history&&!ready.has(history))pending.push(loadHistory(history));
    const {surface,patch,patchBox}=target.atlas;
    if(current!==-1&&surface&&!ready.has(surface)){
      pending.push(bitmap(surface,false,target.atlas.viewBox).loaded.then(()=>ready.add(surface)));
    }
    if(patch&&!ready.has(patch)){
      pending.push(bitmap(patch,false,patchBox).loaded.then(()=>ready.add(patch)));
    }
    for(const [name,link] of [['countries',target.atlas?.politics],['cities',target.atlas?.towns]]){
      if(!link||!activeLayers().includes(name))continue;
      const url=link.split('#')[0];
      if(!ready.has(url))pending.push(loadSymbols(url).then(()=>ready.add(url)));
    }
    if(pending.length){
      svg.setAttribute('aria-busy','true');
      if(following)slider.value=String(displayedPosition);
      Promise.all(pending).then(()=>{
        if(serial===requestNumber){svg.removeAttribute('aria-busy');scheduleDrive();}
      },()=>{
        if(serial!==requestNumber)return;
        finishTransition?.();
        updateTimeline(current);
        slider.value=String(positions[current]);
        svg.removeAttribute('aria-busy');
        retry.hidden=false;
      });
      return;
    }
    finishTransition?.();
    const origin=current;
    resetPointer();
    selection=null;pinned=false;
    const previousCheckpoint=checkpoints[current];
    current=requested;
    const c=checkpoints[current];
    const previous=Array.from(viewport.children);
    updateTimeline(following&&origin>=0?origin:current);
    const animating=change&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    draw(Boolean(animating));
    renderSelection();
    const from=displayedPosition,to=positions[current];
    if(!change){trimBitmaps();displayedPosition=to;slider.value=String(to);return;}
    const earlier=(step>0?previousCheckpoint:c).atlas;
    finishTransition=motion.animate({
      viewport,backdrop,previous,geometry,previousCheckpoint,checkpoint:c,...change,
      targetProgress:()=>following?(goal-origin)/step:null,
      stepping:()=>stepping,
      step,showCountries:activeLayers().includes('countries'),
      terrain:{surface:bitmaps.get(earlier.surface)?.image,patch:bitmaps.get(earlier.patch)?.image},
      surfaces:migrating?[previousCheckpoint,c].map(frame=>bitmaps.get(frame.atlas.surface).image):null,
      duration:motion.travelDuration(from,to,change.transition.kind),
      onProgress(progress){
        if(following)updateTimeline(Math.round(origin+step*progress));
        displayedPosition=positions[origin]+(positions[origin+step]-positions[origin])*progress;
        slider.value=String(displayedPosition);
      },
      onFinish(back){
        finishTransition=null;
        if(back&&backdrop.childElementCount>1)backdrop.firstElementChild.remove();
        settleSurface();
        if(!following&&goal!==current)return;
        if(back){
          current=requested=origin;
          updateTimeline();
          draw();
          renderSelection();
        }
        trimBitmaps();
        if(goal!==current)scheduleDrive();
        else{
          if(!scrubbing)following=false;
          transform();
        }
      }
    });
    if(!finishTransition){following=false;updateTimeline();trimBitmaps();}
  }

  // Measure each name at a common em size once. Projection to screen
  // pixels then needs no new SVG measurements during a scrub or zoom.
  const metrics=new Map();
  const zoomStep=1.25;
  function layoutScale(){
    // A pinch can fire every frame. Between zoom stops the type only
    // shrinks relative to the map, so the previous spacing remains safe.
    const stop=Math.floor(Math.log(zoom)/Math.log(zoomStep)+1e-8);
    return overviewHeight/geometry.viewBox[3]*Math.pow(zoomStep,stop);
  }
  function measureCaptions(){
    const group=vector('g',{visibility:'hidden','aria-hidden':'true'});
    const probes=new Map();
    for(const rows of captionsByDate)for(const {name,layer} of rows){
      if(metrics.has(name)||probes.has(name))continue;
      const text=vector('text',{class:'atlas-label','data-layer':layer});
      text.textContent=name;
      text.style.fontSize='32px';
      group.append(text);
      probes.set(name,text);
    }
    if(!probes.size)return;
    svg.append(group);
    for(const [name,text] of probes){
      const box=text.getBBox();
      metrics.set(name,[box.width/32,box.height/32]);
    }
    group.remove();
  }
  function layoutAtlasLabels(){
    const scale=layoutScale();
    if(!captionPlan||captionPlan.scale!==scale||captionPlan.level!==level){
      measureCaptions();
      const [x,,width]=geometry.viewBox;
      const bounds={left:x*scale,right:(x+width)*scale};
      const measure=(name,em)=>{
        const [w,h]=metrics.get(name);
        return [em*w,em*h];
      };
      const scenes=captionLayout(captionsByDate,overviewAnchors,scale,level>=1,bounds,measure);
      captionPlan={scale,level,scenes};
    }
    const scene=captionPlan.scenes[current];
    const nodes=viewport.querySelectorAll('text.atlas-label');
    const chosen=selection&&Array.from(nodes).find(t=>items.get(t.closest('[role=button]'))===selection);
    const focus=chosen&&scene.get(chosen.textContent);
    for(const node of nodes){
      const item=scene.get(node.textContent);
      if(!item)continue;
      const {dx,dy}=item;
      const covered=focus&&focus!==item&&captionOverlap(item,focus);
      node.toggleAttribute('data-label-hidden',item!==focus&&(!item.visible||!!covered));
      if(dx)node.setAttribute('dx',dx/scale);else node.removeAttribute('dx');
      if(dy)node.setAttribute('dy',dy/scale);else node.removeAttribute('dy');
    }
  }
  let panFrame=0;
  function schedulePan(){
    if(!panFrame)panFrame=requestAnimationFrame(applyPan);
  }
  function applyPan(){
    panFrame=0;
    const verticalLimit=geometry.viewBox[3]*(zoom-1)/2;
    pan.x=wrapPan(pan.x);
    syncWorldCopies();
    pan.y=Math.max(-verticalLimit,Math.min(verticalLimit,pan.y));
    world.setAttribute('transform',`translate(${pan.x} ${pan.y}) translate(${center.x} ${center.y}) scale(${zoom}) translate(${-center.x} ${-center.y})`);
  }
  let overviewHeight=0,overviewAnchors=new Map();
  function transform(deferDetail=false){
    // Minimum zoom fits all latitudes; longitude repeats seamlessly.
    const percent=zoomPercent(zoom)+'%';
    if(scaleLabel.textContent!==percent)scaleLabel.textContent=percent;
    const aspect=Math.max(1,svg.clientWidth)/Math.max(1,svg.clientHeight);
    const height=geometry.viewBox[3],width=height*aspect;
    if(initialView){
      initialView=false;
      const major=checkpoints[current].atlas?.labels.filter(l=>l.north&&l.layer==='countries'&&l.size>=13);
      if(major?.length&&width<geometry.viewBox[2]*.75){
        pan.x=center.x-major.reduce((x,l)=>x+l.at[0],0)/major.length;
      }
    }
    svg.setAttribute('viewBox',[center.x-width/2,center.y-height/2,width,height].join(' '));
    applyPan();

    screenScale=viewport.getScreenCTM().a;
    if(overviewHeight!==svg.clientHeight){
      overviewHeight=svg.clientHeight;
      captionPlan=null;
      overviewAnchors=overviewPositions(checkpoints,overviewHeight/height);
    }
    updateInteraction();
    detailWhenZoomed(deferDetail);
    for(const [city,marker] of markers){
      marker.setAttribute('transform','translate('+city.at.join(' ')+')');
      marker.querySelector('circle').setAttribute('r',2.6/screenScale);
    }
    for(const pin of viewport.querySelectorAll('[data-pin]'))pin.setAttribute('r',3/screenScale);
    const spacing=layoutScale();
    for(const node of viewport.querySelectorAll('[data-atlas-size]')){
      if(node.hasAttribute('data-detail'))node.style.visibility=level<1?'hidden':'';
      // Keep above/below labels clear of the middle row in dense port groups.
      // City coordinates and tap targets remain fixed.
      const offset=Number(node.dataset.offsetY);
      if(Math.abs(offset)>=15)node.setAttribute('y',cityCaptionOffset(offset,spacing));
      const size=Number(node.dataset.atlasSize);
      const at=node.dataset.layer!=='cities'&&overviewAnchors.get(node.textContent);
      if(at){node.setAttribute('x',at[0]);node.setAttribute('y',at[1]);}
      const pixels=labelPixels(size,screenScale);
      node.style.fontSize=pixels/screenScale+'px';
    }
    layoutAtlasLabels();
  }
  function localPoint(e,layer){
    return new DOMPoint(e.clientX,e.clientY).matrixTransform(layer.getScreenCTM().inverse());
  }
  function zoomAt(value,anchor,destination=anchor){
    const next=Math.max(1,Math.min(5,value)),ratio=next/zoom;
    pan={x:destination.x-center.x+(pan.x+center.x-anchor.x)*ratio,
         y:destination.y-center.y+(pan.y+center.y-anchor.y)*ratio};
    zoom=next;
    transform();
  }
  function setZoom(value,anchor=center){
    if(finishTransition)return;
    resetPointer();
    zoomAt(value,anchor);
  }
  $('[data-zoom="in"]').onclick=()=>setZoom(zoom*zoomStep);
  $('[data-zoom="out"]').onclick=()=>setZoom(zoom/zoomStep);
  $('[data-zoom="reset"]').onclick=()=>{
    if(finishTransition)return;
    initialView=true;
    pan={x:0,y:0};
    setZoom(1);
  };
  svg.addEventListener('wheel',e=>{
    e.preventDefault();
    if(finishTransition||drag||touches.size||trackpad)return;
    const unit=e.deltaMode===1?16:e.deltaMode===2?svg.clientHeight:1;
    if(!e.ctrlKey&&Math.abs(e.deltaX)>Math.abs(e.deltaY)){
      cancelHover();
      pan.x-=e.deltaX*unit*zoom/screenScale;
      schedulePan();
    }else if(e.deltaY){
      // Chromium and Firefox report trackpad pinch as small Ctrl+wheel deltas.
      const delta=Math.max(-240,Math.min(240,e.deltaY*unit));
      const next=zoom*Math.exp(-delta*(e.ctrlKey?0.01:0.0025));
      if((next<zoom&&zoom===1)||(next>zoom&&zoom===5))return;
      setZoom(next,localPoint(e,svg));
    }
  },{passive:false});

  // Safari trackpads can emit gesture events instead of Ctrl+wheel. Touch
  // pointers already provide the two finger positions on the touchscreen.
  let trackpad=null;
  svg.addEventListener('gesturestart',e=>{
    e.preventDefault();
    if(finishTransition||drag||touches.size)return;
    resetPointer();
    trackpad={zoom,anchor:Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)?localPoint(e,svg):center};
  },{passive:false});
  svg.addEventListener('gesturechange',e=>{
    e.preventDefault();
    if(trackpad&&!touches.size&&e.scale>0)zoomAt(trackpad.zoom*e.scale,trackpad.anchor);
  },{passive:false});
  svg.addEventListener('gestureend',()=>{trackpad=null;});

  // Coalesce both fingers' moves before measuring the new span and midpoint.
  const touches=new Map();
  let pinch=null,pinchFrame=0;
  function measurePinch(){
    const [a,b]=touches.values();
    const distance=Math.max(1,Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY));
    const midpoint=localPoint({clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2},svg);
    return {distance,midpoint};
  }
  function updatePinch(){
    pinchFrame=0;
    const next=measurePinch();
    zoomAt(zoom*next.distance/pinch.distance,pinch.midpoint,next.midpoint);
    pinch=next;
  }
  function endPinch(flush){
    if(pinchFrame){
      cancelAnimationFrame(pinchFrame);
      if(flush)updatePinch();
      pinchFrame=0;
    }
    pinch=null;
  }

  function locate(e,tap){
    const point=localPoint(e,viewport);
    const [left,,width]=geometry.viewBox;
    point.x=((point.x-left)%width+width)%width+left;
    const at=[point.x,point.y];
    const active=cityPicking&&markers.has(selection)?selection:null;
    const node=e.target.closest('[role=button]');
    if(interactive.has(node)&&node.matches('[data-city],[data-annotation]'))return items.get(node);
    const city=cityPicking&&cityHit(checkpoints[current].cities,at,width,screenScale,tap?null:active,e.pointerType==='touch');
    if(city)return city;
    if(active){
      // Moving from a dot onto its name must not hand the preview back to
      // the country underneath. The name itself never steals pointer events.
      const label=markers.get(active).querySelector('text');
      const rect=label.getBoundingClientRect(),period=width*screenScale;
      const x=e.clientX+Math.round((rect.left-e.clientX)/period)*period;
      if(x>=rect.left-4&&x<=rect.right+4&&e.clientY>=rect.top-4&&e.clientY<=rect.bottom+4)return active;
    }
    if(interactive.has(node))return items.get(node);
    // Browsers retarget events in an SVG <use> to its host. Resolve the
    // corresponding shape in the original world with the same coordinates.
    if(e.target.hasAttribute('data-world-copy')){
      for(const [el,item] of Array.from(items).reverse()){
        if(!interactive.has(el))continue;
        if(el.hasAttribute('data-annotation')){
          const b=el.getBBox();
          if(!el.hasAttribute('data-label-hidden')&&point.x>=b.x&&point.x<=b.x+b.width&&point.y>=b.y&&point.y<=b.y+b.height)return item;
        }else if(Array.from(el.querySelectorAll('polygon,path')).some(path=>path.isPointInFill(point)))return item;
      }
    }
    return null;
  }

  let hoverFrame=0,hoverTimer=0,candidate=null,lastMove=null;
  function cancelHover(){
    cancelAnimationFrame(hoverFrame);clearTimeout(hoverTimer);
    hoverFrame=hoverTimer=0;candidate=lastMove=null;
  }
  function resetPointer(){
    cancelHover();
    trackpad=null;
    endPinch(false);
    for(const id of touches.keys())if(svg.hasPointerCapture(id))svg.releasePointerCapture(id);
    touches.clear();
    if(drag&&svg.hasPointerCapture(drag.id))svg.releasePointerCapture(drag.id);
    drag=null;
    if(panFrame){cancelAnimationFrame(panFrame);applyPan();}
  }
  function hover(){
    hoverFrame=0;
    const next=locate(lastMove,false);
    if(candidate===next)return;
    clearTimeout(hoverTimer);
    candidate=next;
    // Keep the last entry readable while the pointer travels to the panel.
    if(!next||next===selection)return;
    const delay=markers.has(next)?150:markers.has(selection)?260:100;
    hoverTimer=setTimeout(()=>choose(next),delay);
  }
  function activate(item,touch=false){
    choose(pinned&&item===selection?null:item,{pin:true,touch});
  }
  closeButton.onclick=()=>choose(null);
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape'){choose(null);return;}
    if(!finishTransition&&interactive.has(e.target)&&(e.key==='Enter'||e.key===' ')){
      e.preventDefault();activate(items.get(e.target));
    }
  });
  svg.addEventListener('focusin',e=>{
    if(!drag&&!finishTransition&&interactive.has(e.target)&&e.target.matches(':focus-visible'))choose(items.get(e.target));
  });
  // Pointer gestures finish on pointerup. Only synthetic accessibility clicks remain here.
  svg.addEventListener('click',e=>{
    if(!finishTransition&&e.detail===0&&interactive.has(e.target))activate(items.get(e.target));
  });
  svg.addEventListener('pointerleave',e=>{
    if(e.pointerType==='touch')return;
    if(drag&&!drag.moved)drag=null;
    cancelHover();
  });
  svg.addEventListener('pointerdown',e=>{
    if(finishTransition||e.button!==0)return;
    trackpad=null;
    if(e.pointerType==='touch'){
      touches.set(e.pointerId,e);
      if(touches.size>=2){
        drag=null;
        cancelHover();
        for(const id of touches.keys())svg.setPointerCapture(id);
        if(touches.size===2)pinch=measurePinch();
        return;
      }
    }
    if(!e.isPrimary){if(drag)drag.cancelled=true;return;}
    if(drag||pinch)return;
    cancelHover();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,scale:screenScale/zoom,pan:{...pan},threshold:e.pointerType==='touch'?8:5};
  });
  svg.addEventListener('pointermove',e=>{
    if(touches.has(e.pointerId)){
      touches.set(e.pointerId,e);
      if(pinch){
        if(!pinchFrame)pinchFrame=requestAnimationFrame(updatePinch);
        return;
      }
    }
    if(!drag){
      if(!pinned&&!finishTransition&&e.pointerType!=='touch'&&!e.buttons){
        lastMove=e;
        if(!hoverFrame)hoverFrame=requestAnimationFrame(hover);
      }
      return;
    }
    if(drag.id!==e.pointerId||drag.cancelled)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved){
      if(Math.hypot(dx,dy)<=drag.threshold)return;
      drag.moved=true;
      svg.setPointerCapture(e.pointerId);
      cancelHover();
    }
    pan={x:drag.pan.x+dx/drag.scale,y:drag.pan.y+dy/drag.scale};
    schedulePan();
  });
  function endDrag(e){
    if(touches.has(e.pointerId)){
      if(pinch)endPinch(e.type==='pointerup');
      touches.delete(e.pointerId);
      if(touches.size>=2)pinch=measurePinch();
    }
    if(drag?.id!==e.pointerId)return;
    const start=drag;drag=null;
    if(e.type==='pointerup'&&!start.cancelled&&!start.moved&&!finishTransition&&
       Math.hypot(e.clientX-start.x,e.clientY-start.y)<=start.threshold){
      activate(locate(e,true),e.pointerType==='touch');
    }
  }
  svg.addEventListener('pointerup',endDrag);
  svg.addEventListener('pointercancel',endDrag);
  svg.addEventListener('lostpointercapture',e=>{
    // Touch capture moves from the original SVG shape to the map on drag.
    if(e.target===svg)endDrag(e);
  });
  function nearestTick(value){
    return positions.reduce((best,p,i)=>Math.abs(p-value)<Math.abs(positions[best]-value)?i:best,0);
  }
  function tickAtPointer(e){
    const bounds=ticks.getBoundingClientRect();
    // A visible year can span several fine tick marks on a phone.
    if(e.clientY>=bounds.top){
      for(const [i,tick] of Array.from(ticks.children).entries()){
        if(!tick.dataset.date||tick.hasAttribute('data-collapsed'))continue;
        const box=tick.getBoundingClientRect();
        if(e.clientX>=box.left&&e.clientX<=box.right)return i;
      }
    }
    return nearestTick((e.clientX-bounds.left)*slider.max/bounds.width);
  }
  slider.addEventListener('pointermove',e=>{
    if(scrubbing||e.pointerType==='touch')return;
    const index=tickAtPointer(e);
    if(index===previewTick)return;
    if(previewTick>=0)ticks.children[previewTick]?.classList.remove('is-preview');
    previewTick=index;
    ticks.children[index]?.classList.add('is-preview');
    slider.title=ticks.children[index].title;
    layoutDateLabels();
  });
  function clearTickPreview(){
    if(previewTick>=0)ticks.children[previewTick]?.classList.remove('is-preview');
    previewTick=-1;
    slider.removeAttribute('title');
    layoutDateLabels();
  }
  slider.addEventListener('pointerleave',clearTickPreview);
  slider.step='any';
  slider.style.touchAction='none';
  const railDelay=85,pressDelay=150,burstWindow=240;
  let pointer=null,lastPress=-Infinity;
  function pressTick(index){
    index=Math.max(0,Math.min(checkpoints.length-1,Math.round(index)));
    const now=performance.now(),rapid=now-lastPress<burstWindow;
    lastPress=now;
    const adjacent=Math.abs(index-current)<=1&&Math.abs(index-Math.round(goal))<=1;
    requestSeek(index,adjacent&&!rapid?'step':'jump',rapid?burstWindow:pressDelay);
  }
  function pointerIndex(e){
    const bounds=ticks.getBoundingClientRect();
    return sliderIndex(Math.max(0,Math.min(1000,(e.clientX-bounds.left)*1000/bounds.width)));
  }
  slider.addEventListener('pointerdown',e=>{
    if(pointer||e.button!==0)return;
    e.preventDefault();
    slider.focus({preventScroll:true});
    slider.setPointerCapture(e.pointerId);
    const index=pointerIndex(e),tap=tickAtPointer(e);
    scrubbing=true;clearTickPreview();
    // Count a tap once, on release. Do not jump on pointerdown and then
    // mistake the matching pointerup for a rapid second tap.
    const onThumb=Math.abs(index-sliderIndex(displayedPosition))<.5;
    pointer={id:e.pointerId,index,tap,x:e.clientX,moved:false,onThumb};
    if(onThumb)finishTransition?.pause();
  });
  slider.addEventListener('pointermove',e=>{
    if(e.pointerId!==pointer?.id)return;
    const index=pointerIndex(e);
    if(index===pointer.index)return;
    const pixels=e.clientX-pointer.x;
    if(!pointer.moved&&!pointer.onThumb&&Math.abs(pixels)<3)return;
    const lag=index-sliderIndex(displayedPosition);
    const continuous=motion.canScrub(index-pointer.index,lag,pixels);
    pointer.index=index;pointer.x=e.clientX;pointer.moved=true;
    lastPress=-Infinity;
    if(continuous)requestSeek(index,'drag');
    else requestSeek(index,'jump',railDelay);
  });
  function releaseSlider(e){
    if(!pointer||(e.pointerId!=null&&e.pointerId!==pointer.id))return;
    const {index,moved,tap}=pointer;
    scrubbing=false;pointer=null;
    if(!moved){
      if(e.type==='pointerup')pressTick(tap);
      else finishTransition?.wake();
      return;
    }
    const end=Math.round(index);
    if(following&&Math.abs(end-sliderIndex(displayedPosition))<2)requestSeek(end,'drag');
    else requestSeek(end,'jump',railDelay);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])slider.addEventListener(type,releaseSlider);
  slider.oninput=()=>{
    if(!scrubbing)pressTick(sliderIndex(Number(slider.value)));
    else slider.value=String(following?displayedPosition:positions[goal]);
  };
  slider.onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageDown:-1,PageUp:1}[e.key];
    if(delta===undefined&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();
    pressTick(e.key==='Home'?0:e.key==='End'?checkpoints.length-1:Math.round(goal)+delta);
  };
  previousStep.onclick=()=>pressTick(Math.round(goal)-1);
  nextStep.onclick=()=>pressTick(Math.round(goal)+1);
  window.addEventListener('pagehide',()=>{
    resetPointer();
    cancelAnimationFrame(driveFrame);driveFrame=0;
    clearTimeout(detailTimer);clearTimeout(jumpTimer);jumpTimer=0;
    goal=current;following=stepping=scrubbing=false;pointer=null;
    requested=current;
    requestNumber++;
    finishTransition?.();
  });
  initTimeline();
  seek(requested);
  const resize=new ResizeObserver(()=>{if(!finishTransition)transform();layoutDateLabels();});
  resize.observe(svg);
  resize.observe(ticks);
})();
