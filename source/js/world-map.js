(() => {
  'use strict';
  const root=document.querySelector('[data-world-map]');
  if(!root) return;
  const {geometry:baseGeometry,variants={},basemaps,checkpoints:allCheckpoints,labels:L,archive,restore}=window.LotmMapData.decode(JSON.parse(root.querySelector('[data-map-data]').textContent));
  const motion=window.LotmMapTransition;
  const checkpoints=motion.compactCheckpoints(allCheckpoints);
  let {positions,bands}=motion.timelineLayout(checkpoints);
  const migration=checkpoints.find(c=>c.transition?.kind==='migration')?.transition;
  let geometry=baseGeometry;
  const $=q=>root.querySelector(q), svg=$('.map-svg'), viewport=$('[data-map-viewport]');
  const slider=$('[data-time]'),ticks=$('.map-ticks'),eraBand=$('.map-era-band');
  const previousStep=$('[data-step="-1"]'),nextStep=$('[data-step="1"]');
  const layerInputs=Array.from(root.querySelectorAll('[data-map-layer]'));
  const visibility=$('[data-map-visibility]');
  const activeLayers=()=>layerInputs.filter(input=>input.checked).map(input=>input.value);
  let savedLayers=activeLayers(),scrubbing=false;
  let current=-1,requested=Math.max(0,checkpoints.findIndex(c=>c.defaultView));
  let goal=requested,following=false,driveFrame=0;
  let displayedPosition=positions[requested],finishTransition=null,center;
  let zoom=1,pan={x:0,y:0},drag=null,screenScale=1,initialView=true;
  let selection=null,pinned=false,cityPointer=null;
  const markers=new Map(),items=new Map();
  const {cityHit,cityDistance,cityRadius,selectLabels,visibleAnnotations,interactionLevel,interactionZoom,zoomPercent}=window.LotmMapData;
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
      const year=motion.yearRange(c)?.[0];
      const raw=c.atlas||year==null?c.label:L.map_year_format.replace('{year}',year);
      const date=isConcreteYear(raw)?raw:'';
      const tick=element('span',date);
      tick.dataset.date=date;
      if(!date)tick.dataset.unnamed='';
      tick.title=[...new Set([L['map_era_'+c.era],isConcreteYear(raw)?raw:'',c.title].filter(Boolean))].join(' · ');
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
    const widths=labels.map(t=>t.dataset.date?Math.ceil(t.getBoundingClientRect().width)+1:0);
    const gaps=widths.slice(1).map((w,i)=>{
      const prev=widths[i];
      const px=(w&&prev)?(w+prev)/2+gap:(w||prev)?Math.max(10,(w||prev)/2+4):8;
      return px*1000/width;
    });
    ({positions,bands}=motion.timelineLayout(checkpoints,gaps));
    $('.map-slider').style.setProperty('--map-bands',bands.map(b=>b.width+'fr').join(' '));
    labels.forEach((tick,i)=>tick.style.left=(positions[i]/slider.max*100)+'%');
    if(!scrubbing&&!finishTransition&&current>=0){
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
    previousStep.disabled=index===0;
    nextStep.disabled=index===checkpoints.length-1;
    layoutDateLabels();
  }

  function choose(item,{pin=false,touch=false}={}){
    cancelHover();
    pinned=Boolean(item&&pin);
    if(!item||(pinned&&(!touch||markers.has(item))))cityPointer=null;
    const changed=selection!==item;
    if(changed){
      selection=item;
      renderSelection(touch);
      paintSelection();
    }
    updateCityLabels(changed);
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
    const country=checkpoints[current].regions.includes(selection)?selection:null;
    for(const [node,item] of items){
      const active=item===selection;
      node.classList.toggle('is-selected',active);
      node.setAttribute('aria-pressed',String(active));
    }
    viewport.querySelectorAll('[data-boundary]').forEach(el=>{
      const active=Boolean(country&&JSON.parse(el.dataset.owners).includes(country.title));
      el.classList.toggle('is-selected',active);
      if(active)el.style.setProperty('--boundary-accent',country.colors.accent);
    });
  }

  // Keep coast paths outside the animated scene and reuse each visited base.
  const definitions=$('[data-map-static]'),surfaces=new WeakMap(),relief=new Map();
  let surfaceCount=0;
  function surfaceFor(g){
    if(surfaces.has(g))return surfaces.get(g);
    const prefix='map-base-'+surfaceCount++;
    const land=vector('g',{id:prefix}),clip=vector('clipPath',{id:prefix+'-clip'});
    const shore=[];
    for(const id of g.coasts){
      const shape=g.shapes[id],name=prefix+'-'+id;
      land.append(vector('path',{id:name,d:shape.path}));
      clip.append(vector('use',{href:'#'+name}));
      const part=vector('clipPath',{id:name+'-clip'});
      part.append(vector('use',{href:'#'+name}));
      definitions.append(part);
      for(const arc of shape.arcIds)shore.push(g.arcs[arc].strokePath);
    }
    definitions.append(land,clip,vector('path',{id:prefix+'-shore',d:shore.join(' ')}));
    surfaces.set(g,prefix);
    return prefix;
  }
  function reliefFor(feature){
    const key=JSON.stringify([feature.type,feature.points]);
    if(!relief.has(key)){
      const id='map-relief-'+relief.size,group=vector('g',{id});
      for(const path of window.LotmTerrain.terrainPaths(feature)){
        group.append(vector('path',{d:path.d,'class':'map-terrain-'+path.kind}));
      }
      definitions.append(group);
      relief.set(key,id);
    }
    return relief.get(key);
  }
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
    if(!cityPicking)cityPointer=null;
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
  const bitmaps=new Map(),townBooks=new Map();
  let nextBitmap=0;
  function bitmap(url,detail=false,box=baseGeometry.viewBox){
    if(!bitmaps.has(url)){
      const [x,y,width,height]=box;
      const id='map-surface-'+nextBitmap++;
      const image=vector('image',{id,x,y,width,height,preserveAspectRatio:'none'});
      let localURL;
      const loaded=new Promise((resolve,reject)=>{
        image.onload=()=>resolve('#'+id);
        image.onerror=()=>reject(new Error('Map image '+url));
        definitions.append(image);
        // Retain the compressed detail image while browsing. A new SVG use
        // instance can otherwise trigger a full second download on iOS/Chrome.
        if(detail){
          fetch(url).then(response=>{
            if(!response.ok)throw Error('Map image '+response.status);
            return response.blob();
          }).then(blob=>{
            localURL=URL.createObjectURL(blob);
            image.setAttribute('href',localURL);
          }).catch(reject);
        }else image.setAttribute('href',url);
      }).catch(error=>{
        if(localURL)URL.revokeObjectURL(localURL);
        if(bitmaps.get(url)?.image===image)bitmaps.delete(url);
        image.remove();
        throw error;
      });
      bitmaps.set(url,{href:'#'+id,loaded,image,detail,dispose(){
        image.remove();
        if(localURL)URL.revokeObjectURL(localURL);
      }});
    }
    return bitmaps.get(url);
  }
  // External <use> fragments can be downloaded again on every frame change.
  // Mount the imported, namespaced symbols in this document exactly once.
  function townSymbols(url){
    if(!townBooks.has(url)){
      const loading=fetch(url).then(response=>{
        if(!response.ok)throw Error('Town symbols '+response.status);
        return response.text();
      }).then(text=>{
        const doc=new DOMParser().parseFromString(text,'image/svg+xml');
        if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror,script,foreignObject,image,style'))
          throw Error('Invalid town symbols');
        const symbols=vector('g',{'stroke-linejoin':'round','stroke-linecap':'round'});
        symbols.append(...Array.from(doc.documentElement.children));
        definitions.append(symbols);
      }).catch(error=>{townBooks.delete(url);throw error;});
      townBooks.set(url,loading);
    }
    return townBooks.get(url);
  }
  function showSprite(node,kind){
    const [url,id]=node.dataset[kind].split('#');
    if(document.getElementById(id)){node.setAttribute('href','#'+id);return;}
    townSymbols(url).then(()=>{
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
        container.append(copy);
      }
    };
    if(document.getElementById(id)){mount();return;}
    townSymbols(url).then(mount).catch(()=>{if(container.isConnected)retry.hidden=false;});
  }
  // One detail surface is about 54 MiB decoded. Keep the displayed pair
  // during a transition and release the others, including their blob URLs.
  function trimDetails(){
    const active=new Set(Array.from(viewport.querySelectorAll('[data-surface] use'),n=>n.getAttribute('href')));
    for(const [url,item] of bitmaps){
      if(!item.detail||active.has(item.href)||url===checkpoints[current]?.atlas?.detail)continue;
      bitmaps.delete(url);
      item.loaded.then(item.dispose,()=>{});
    }
  }
  function detailWhenZoomed(defer){
    const atlas=checkpoints[current].atlas;
    if(!atlas||zoomPercent(zoom)<interactionZoom.region||finishTransition)return;
    const image=viewport.querySelector('[data-atlas] > [data-surface]');
    if(!image||image.dataset.detail)return;
    const cached=bitmaps.get(atlas.detail);
    if(cached?.decoded){
      image.append(vector('use',{href:cached.href}));
      image.dataset.detail='ready';
      return;
    }
    if(defer||scrubbing||requested!==current)return;
    image.dataset.detail='loading';
    const entry=bitmap(atlas.detail,true,atlas.viewBox);
    entry.loaded.then(href=>{
      entry.decoded=true;
      if(!image.isConnected||checkpoints[current]?.atlas!==atlas||finishTransition){
        delete image.dataset.detail;
        return;
      }
      image.append(vector('use',{href}));
      image.dataset.detail='ready';
    }).catch(()=>{delete image.dataset.detail;});
  }
  function drawAtlas(c){
    const {surface,towns,politics,areas,borders,labels,contacts,marks,routes,viewBox:sceneBox}=c.atlas;
    const enabled=new Set(activeLayers());
    const [x,y,width,height]=sceneBox||geometry.viewBox;
    const layer=vector('g',{'data-atlas':c.id});
    const base=bitmap(surface,false,[x,y,width,height]);
    // A newly mounted detail <use> can take one paint to resolve, even if
    // its image has loaded. Never replace the overview with that instance.
    const art=vector('g',{'data-surface':surface,'pointer-events':'none'});
    art.append(vector('use',{href:base.href}));
    base.loaded.catch(()=>{if(art.isConnected)retry.hidden=false;});
    layer.append(vector('rect',{x,y,width,height,fill:c.atlas.sea,'data-sea':''}),art);
    if(politics){
      const overlay=vector('g',{class:'atlas-politics','data-politics':politics,'pointer-events':'none','data-layer':'countries'});
      if(enabled.has('countries'))populatePolitics(overlay);
      layer.append(overlay);
    }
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
    if(towns)layer.append(vector('use',{'data-towns':towns,'pointer-events':'none','data-layer':'cities'}));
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
      layer.append(labelNode({...route,route:true,layer:'countries',size:12}));
    }
    for(let label of labels){
      if(label.islet)pin(label.islet,'islet',label.layer);
      if(label.political&&enabled.has('countries')){
        if(label.layer==='cities'){
          const point=points.get(label.city)||label.point;
          if(label.seat)pin(point,'seat');
          // Use one caption per location. In the combined view the city
          // keeps its hit target and the political qualifier stays visible.
          if(!enabled.has('cities')||label.seat){
            label={...label,...label.political,point};
            if(!enabled.has('cities'))label={...label,city:null,layer:'countries'};
          }
        }else if(!enabled.has(label.layer))label={...label,layer:'countries'};
      }else if(label.seat)label={...label,seat:false};
      if(label.layer==='cities'&&!enabled.has('cities'))continue;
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
    if(checkpoints[current]?.atlas)return draw();
    updateLayers();
    layoutMapLabels();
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
    if(c.atlas)drawAtlas(c);
    else drawHistorical(c);
    updateLayers();
    transform(deferDetail);
  }
  function drawHistorical(c){
    const base=surfaceFor(geometry);
    viewport.append(vector('use',{href:'#'+base,'class':'map-coasts'}));
    const landClip='url(#'+base+'-clip)';
    const sealed=c.barriers||[];
    let outsideSeal='';
    if(sealed.length&&c.regions.some(r=>r.certainty==='inferred')){
      const id=base+'-seal-'+sealed.map(b=>b.geometry).join('-');
      if(!document.getElementById(id)){
        const [x,y,w,h]=geometry.viewBox,clip=vector('clipPath',{id});
        const holes=sealed.map(b=>'M'+b.polygon.map(p=>p.join(' ')).join('L')+'Z').join('');
        clip.append(vector('path',{'clip-rule':'evenodd',d:'M'+x+' '+y+'h'+w+'v'+h+'h-'+w+'Z'+holes}));
        definitions.append(clip);
      }
      outsideSeal='url(#'+id+')';
    }
    const inferred=new Set(c.regions.filter(r=>r.certainty==='inferred').map(r=>r.title));
    const borders=new Map();
    const coastArcs=new Set(geometry.coasts.flatMap(id=>geometry.shapes[id].arcIds));
    for(const region of c.regions){
      const shape=geometry.shapes[region.shape];
      for(const arc of shape.arcIds){
        if(coastArcs.has(arc))continue;
        if(!borders.has(arc))borders.set(arc,[]);
        borders.get(arc).push(region.title);
      }
      const g=mapButton('g',region,{class:'map-region','data-country':region.title,'data-region':region.shape});
      g.style.setProperty('--region-color',region.colors.primary);
      const path=vector('path',{d:shape.path});
      if(shape.clip)path.setAttribute('clip-path','url(#'+base+'-'+shape.clip+'-clip)');
      const label=vector('text',{x:0,y:0,transform:`translate(${shape.label[0]} ${shape.label[1]}) scale(${shape.labelScale||1})`,'text-anchor':'middle'});label.textContent=region.title;
      if(region.certainty==='inferred'){
        g.dataset.inferred='true';
        const fill=vector('g',{'clip-path':landClip});
        if(outsideSeal)path.setAttribute('clip-path',outsideSeal);
        fill.append(path);g.append(fill,label);
      }else g.append(path,label);
      viewport.append(g);
    }
    const geographic=vector('g',{'class':'map-geographic-labels','aria-hidden':'true'});
    for(const label of [...geometry.labels,...(c.geography||[])]){
      const group=vector('g',{'data-geography':label.id||label.key,'class':'map-geographic-label'});
      const text=vector('text',{x:label.at[0],y:label.at[1],'text-anchor':'middle'});text.textContent=label.name||L[label.key];group.append(text);
      if(label.source){const title=vector('title');title.textContent=label.source;group.append(title);}
      geographic.append(group);
    }
    const boundaryLayer=vector('g',{'class':'map-boundaries','aria-hidden':'true'});
    boundaryLayer.append(vector('use',{href:'#'+base+'-shore','data-coast-border':''}));
    for(const [id,owners] of borders){
      const path=vector('path',{d:geometry.arcs[id].path,'data-boundary':id,'data-owners':JSON.stringify(owners)});
      if(owners.every(name=>inferred.has(name)))path.dataset.inferredBoundary='';
      boundaryLayer.append(path);
    }
    const terrainLayer=vector('g',{'class':'map-terrain','clip-path':landClip});
    for(const feature of c.landforms||[]){
      const group=vector('use',{href:'#'+reliefFor(feature),'data-landform':feature.geometry});
      const title=vector('title');title.textContent=feature.name;group.append(title);
      terrainLayer.append(group);
    }
    const formerBorders=vector('g',{'class':'map-former-boundaries','aria-hidden':'true'});
    const formerPaths=new Set(c.annotations.filter(a=>!c.regions.some(r=>r.shape===a.outline?.shape)).flatMap(a=>a.outlinePaths||[]));
    for(const d of formerPaths)formerBorders.append(vector('path',{d}));
    viewport.append(terrainLayer,formerBorders,boundaryLayer,geographic);
    for(const barrier of sealed){
      const group=mapButton('g',barrier,{class:'map-barrier','data-barrier':barrier.geometry});
      const area=vector('polygon',{points:barrier.polygon.map(p=>p.join(',')).join(' '),'class':'map-barrier-area','clip-path':`url(#${base}-${barrier.clip}-clip)`});
      const path='M'+barrier.frontier.map(p=>p.join(' ')).join('L');
      group.append(area,vector('path',{d:path,'class':'map-barrier-haze'}),vector('path',{d:path,'class':'map-barrier-edge'}));
      const label=vector('text',{x:barrier.label[0],y:barrier.label[1],'text-anchor':'middle'});label.textContent=barrier.name;group.append(label);
      viewport.append(group);
    }
    const cityLayer=vector('g',{'class':'map-cities'});
    for(const [cityIndex,city] of c.cities.entries()) {
      const marker=mapButton('g',city,{class:'map-city','data-city':city.id});
      const ring=vector('circle',{r:5.5,'class':'map-city-ring'});
      const dot=vector('circle',{r:2.8,'class':'map-city-dot'});
      const offset=geometry.pointLabels?.[city.point] || [cityIndex%2?6:-6,-5];
      const label=vector('text',{x:offset[0],y:offset[1],'text-anchor':offset[0]<0?'end':'start'});label.textContent=city.name;
      marker.append(ring,dot,label);
      markers.set(city,marker);
      cityLayer.append(marker);
    }
    viewport.append(cityLayer);
    for(const annotation of visibleAnnotations(c)){
      const marker=mapButton('text',annotation,{x:annotation.at[0],y:annotation.at[1],'text-anchor':'middle',class:'map-area-label','data-annotation':annotation.point});
      marker.textContent=annotation.name;
      viewport.append(marker);
    }
    const groups={countries:'.map-region,[data-boundary]',regions:'.map-former-boundaries,.map-geographic-labels,.map-barrier,.map-area-label',
      terrain:'.map-terrain',cities:'.map-cities'};
    for(const [key,selector] of Object.entries(groups)){
      for(const node of viewport.querySelectorAll(selector))node.dataset.layer=key;
    }
  }
  function visibleViewBox(){
    const {x,y,width,height}=svg.viewBox.baseVal;
    const matrix=viewport.transform.baseVal.consolidate().matrix;
    return [(x-matrix.e)/matrix.a,(y-matrix.f)/matrix.d,width/matrix.a,height/matrix.d];
  }
  const retry=$('[data-map-retry]');
  let requestNumber=0;
  // The goal is a fractional checkpoint index, independent of responsive
  // tick spacing. Only the active interval owns the map and the thumb.
  function drive(){
    driveFrame=0;
    if(finishTransition){finishTransition.wake();return;}
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next=reduced?Math.round(goal):current+Math.sign(goal-current);
    if(next===current){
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
    if(!driveFrame)driveFrame=requestAnimationFrame(drive);
  }
  function requestSeek(index,manual=false){
    goal=Math.max(0,Math.min(checkpoints.length-1,index));
    following=manual||!!finishTransition||Math.abs(goal-current)>1;
    retry.hidden=true;
    if(finishTransition)finishTransition.wake();
    else scheduleDrive();
  }
  function followSlider(value){
    const right=positions.findIndex(p=>p>=value);
    let index=right<=0?(right===0?0:positions.length-1):
      right-1+(value-positions[right-1])/(positions[right]-positions[right-1]);
    // A pointer may only report integer CSS pixels on desktop.
    const tick=Math.round(index);
    if(Math.abs(value-positions[tick])*ticks.clientWidth/1000<.55)index=tick;
    requestSeek(index,true);
    slider.value=String(displayedPosition);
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
    const change=motion.between(checkpoints[current],target,migration)||
      (following&&current>=0?{transition:{kind:'atlas'},reverse:false}:null);
    const migrating=change?.transition.kind==='atlas-migration';
    const coasts=migrating?(target.atlas.distances||checkpoints[current].atlas.distances):null;
    if(coasts&&!ready.has(coasts)&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
      pending.push(window.LotmMigration.load(coasts).then(()=>ready.add(coasts)));
    const history=target.era<5&&archive?.[target.atlas?'fourth':'early'];
    if(history&&!ready.has(history))pending.push(loadHistory(history));
    const surface=target.atlas?.surface;
    if(surface&&!ready.has(surface)){
      if(current===-1)ready.add(surface);
      else pending.push(bitmap(surface,false,target.atlas.viewBox).loaded.then(()=>ready.add(surface)));
    }
    const pol=target.atlas?.politics;
    if(pol&&activeLayers().includes('countries')){
      const url=pol.split('#')[0];
      if(!ready.has(url))pending.push(townSymbols(url).then(()=>ready.add(url)));
    }
    if(pending.length){
      svg.setAttribute('aria-busy','true');
      slider.value=String(displayedPosition);
      Promise.all(pending).then(()=>{
        if(serial===requestNumber){svg.removeAttribute('aria-busy');scheduleDrive();}
      },()=>{
        if(serial!==requestNumber)return;
        slider.value=String(positions[current]);
        svg.removeAttribute('aria-busy');
        retry.hidden=false;
      });
      return;
    }
    const origin=current;
    resetPointer();
    selection=null;pinned=false;
    const previousCheckpoint=checkpoints[current],previousGeometry=geometry;
    current=requested;
    const c=checkpoints[current];
    const previousViewBox=change?.transition.kind==='migration'?visibleViewBox():null;
    const previous=Array.from(viewport.children);
    const nextGeometry=c.atlas?{...baseGeometry,viewBox:c.atlas.viewBox||baseGeometry.viewBox}:
      c.basemap?basemaps[c.basemap]:(variants[c.geometryVariant]||baseGeometry);
    if(geometry!==nextGeometry){
      // Preserve the viewed position and zoom even when a basemap uses
      // different drawing units. Only the reset control recentres the map.
      const rx=nextGeometry.viewBox[2]/geometry.viewBox[2],ry=nextGeometry.viewBox[3]/geometry.viewBox[3];
      pan={x:pan.x*rx,y:pan.y*ry};
      geometry=nextGeometry;
    }
    center={x:geometry.viewBox[0]+geometry.viewBox[2]/2,y:geometry.viewBox[1]+geometry.viewBox[3]/2};
    updateTimeline(following&&origin>=0?origin:current);
    const animating=change&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    draw(Boolean(animating));
    renderSelection();
    const from=displayedPosition,to=positions[current];
    if(!change){trimDetails();displayedPosition=to;slider.value=String(to);return;}
    finishTransition=motion.animate({
      viewport,previous,previousViewBox,previousGeometry,geometry,previousCheckpoint,checkpoint:c,...change,
      targetProgress:()=>following?(goal-origin)/step:null,
      step,showCountries:activeLayers().includes('countries'),
      terrain:bitmaps.get((step>0?previousCheckpoint:c).atlas?.surface)?.image,
      surfaces:migrating?[previousCheckpoint,c].map(frame=>bitmaps.get(frame.atlas.surface).image):null,
      duration:motion.travelDuration(from,to,change.transition.kind),
      onProgress(progress){
        if(following)updateTimeline(Math.round(origin+step*progress));
        displayedPosition=positions[origin]+(positions[origin+step]-positions[origin])*progress;
        slider.value=String(displayedPosition);
        if(!c.atlas)layoutMapLabels();
      },
      onFinish(back){
        finishTransition=null;
        if(back){
          current=requested=origin;
          geometry=previousGeometry;
          updateTimeline();
          draw(goal!==current);
          renderSelection();
        }
        trimDetails();
        if(goal!==current)scheduleDrive();
        else{
          if(!scrubbing)following=false;
          transform();
        }
      }
    });
    if(!finishTransition){following=false;updateTimeline();trimDetails();}
  }

  function updateCityLabels(force=false){
    if(checkpoints[current].atlas){
      if(force)layoutMapLabels();
      return;
    }
    const width=geometry.viewBox[2],nearby=[];
    let changed=force;
    for(const [city,node] of markers){
      const shown=node.classList.contains('is-nearby');
      const reveal=city===selection||Boolean(cityPointer&&cityDistance(city.at,cityPointer,width,screenScale)<=(shown?74:65));
      if(reveal)nearby.push(city);
      if(shown!==reveal){
        node.classList.toggle('is-nearby',reveal);
        changed=true;
      }
    }
    if(!changed)return;
    // Prefer the selected dot when several screen positions overlap. Keep all
    // underlying points available to the picker and the nearby-place buttons.
    const placed=markers.has(selection)?[selection]:[];
    for(const city of nearby){
      const covered=placed.some(other=>other!==city&&cityDistance(other.at,city.at,width,screenScale)<(other===selection?10:7));
      markers.get(city).classList.toggle('is-covered',covered);
      if(!covered&&city!==selection)placed.push(city);
    }
    layoutMapLabels();
  }
  function layoutMapLabels(){
    const labels=Array.from(viewport.querySelectorAll('text'));
    labels.forEach(n=>{
      n.removeAttribute('data-label-hidden');
      if(n.hasAttribute('data-atlas-size')){n.removeAttribute('dx');n.removeAttribute('dy');}
    });
    const opacityCache=new Map();
    const opacityOf=n=>{
      if(!n||n===viewport)return 1;
      if(!opacityCache.has(n))opacityCache.set(n,Number(getComputedStyle(n).opacity)*opacityOf(n.parentElement));
      return opacityCache.get(n);
    };
    const candidates=labels.flatMap((node,index)=>{
      if(getComputedStyle(node).visibility==='hidden'||opacityOf(node)<=.03)return [];
      const city=node.closest('[data-city]');
      const chosen=selection&&items.get(node.closest('[role=button]'))===selection;
      const layer=node.dataset.layer;
      let priority=3;
      if(chosen&&!node.hasAttribute('data-capital'))priority=0;
      else if(node.closest('.map-region')||layer==='countries'&&Number(node.dataset.atlasSize)>=11.25)priority=1;
      else if(node.matches('[data-seat],[data-route]'))priority=1.5;
      else if(node.matches('.map-area-label,[data-capital]')||Number(node.dataset.atlasSize)>=13||city)priority=2;
      else if(layer==='regions')priority=4;
      else if(layer==='terrain')priority=5;
      const box=node.getBoundingClientRect();
      if(!box.width||!box.height)return [];
      const anchor=node.dataset.capital||node.dataset.seat;
      const point=anchor&&new DOMPoint(...anchor.split(' ').map(Number)).matrixTransform(node.getScreenCTM());
      return [{index,priority,box,point,seat:!!node.dataset.seat,
        area:layer==='countries'&&priority===1&&node.hasAttribute('data-atlas-size')}];
    });
    const offsets=new Map(),visible=new Set(selectLabels(candidates,checkpoints[current].atlas?6:3,offsets));
    for(const [i,[dx,dy]] of offsets){
      labels[i].setAttribute('dx',dx/screenScale);
      labels[i].setAttribute('dy',dy/screenScale);
    }
    for(const {index} of candidates)if(!visible.has(index))labels[index].setAttribute('data-label-hidden','true');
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
    viewport.setAttribute('transform',`translate(${pan.x} ${pan.y}) translate(${center.x} ${center.y}) scale(${zoom}) translate(${-center.x} ${-center.y})`);
  }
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
    updateInteraction();
    const atlas=checkpoints[current].atlas;
    detailWhenZoomed(deferDetail);
    for(const [city,marker] of markers){
      marker.setAttribute('transform','translate('+city.at.join(' ')+')'+(atlas?'':' scale('+(1/screenScale)+')'));
      if(atlas)marker.querySelector('circle').setAttribute('r',2.6/screenScale);
    }
    for(const pin of viewport.querySelectorAll('[data-pin]'))pin.setAttribute('r',3/screenScale);
    for(const node of viewport.querySelectorAll('[data-atlas-size]')){
      if(node.hasAttribute('data-detail'))node.style.visibility=level<1?'hidden':'';
      // Keep above/below labels clear of the middle row in dense port groups.
      // City coordinates and tap targets remain fixed.
      const offset=Number(node.dataset.offsetY);
      if(Math.abs(offset)>=15)node.setAttribute('y',offset*Math.max(1,1.1/screenScale));
      const size=Number(node.dataset.atlasSize);
      const pixels=Math.min(size*1.8,Math.max(size>=15?15:11,size*screenScale));
      node.style.fontSize=pixels/screenScale+'px';
    }
    updateCityLabels(true);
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
  $('[data-zoom="in"]').onclick=()=>setZoom(zoom*1.25);
  $('[data-zoom="out"]').onclick=()=>setZoom(zoom/1.25);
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
      clearProximity();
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
    // A tap on a country also reveals its surrounding dots for a second tap.
    if(cityPicking&&(!tap||e.pointerType==='touch'))cityPointer=at;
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
  function clearProximity(){
    cancelHover();
    if(cityPointer){cityPointer=null;updateCityLabels();}
  }
  function resetPointer(){
    cancelHover();
    cityPointer=null;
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
    updateCityLabels();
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
    clearProximity();
  });
  svg.addEventListener('pointerdown',e=>{
    if(finishTransition||e.button!==0)return;
    trackpad=null;
    if(e.pointerType==='touch'){
      touches.set(e.pointerId,e);
      if(touches.size>=2){
        drag=null;
        clearProximity();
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
      clearProximity();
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
  slider.addEventListener('pointermove',e=>{
    if(scrubbing||e.pointerType==='touch')return;
    const bounds=ticks.getBoundingClientRect();
    const index=nearestTick((e.clientX-bounds.left)*slider.max/bounds.width);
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
  let pointer=null;
  function moveSlider(e){
    if(e.pointerId!==pointer)return;
    const bounds=ticks.getBoundingClientRect();
    followSlider(Math.max(0,Math.min(1000,(e.clientX-bounds.left)*1000/bounds.width)));
  }
  slider.addEventListener('pointerdown',e=>{
    if(pointer!==null||e.button!==0)return;
    e.preventDefault();
    slider.focus({preventScroll:true});
    pointer=e.pointerId;
    slider.setPointerCapture(pointer);
    scrubbing=true;clearTickPreview();
    moveSlider(e);
  });
  slider.addEventListener('pointermove',moveSlider);
  function releaseSlider(e){
    if(!scrubbing||(e.pointerId!=null&&e.pointerId!==pointer))return;
    scrubbing=false;pointer=null;
    requestSeek(Math.round(goal),true);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])slider.addEventListener(type,releaseSlider);
  slider.oninput=()=>{
    if(!scrubbing)followSlider(Number(slider.value));
    else slider.value=String(displayedPosition);
  };
  slider.onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageDown:-1,PageUp:1}[e.key];
    if(delta===undefined&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();
    requestSeek(e.key==='Home'?0:e.key==='End'?checkpoints.length-1:Math.round(goal)+delta);
  };
  previousStep.onclick=()=>requestSeek(Math.round(goal)-1);
  nextStep.onclick=()=>requestSeek(Math.round(goal)+1);
  window.addEventListener('pagehide',()=>{
    resetPointer();
    cancelAnimationFrame(driveFrame);driveFrame=0;
    goal=current;following=scrubbing=false;pointer=null;
    requested=current;
    requestNumber++;
    finishTransition?.();
  });
  initTimeline();
  seek(requested);
  // Load the shared vector libraries once after the opening frame. Keep
  // overview images, detail textures and the migration mesh on demand.
  function warmSymbols(){
    const urls=new Set();
    for(const {atlas} of checkpoints){
      for(const link of [atlas?.politics,atlas?.towns])if(link)urls.add(link.split('#')[0]);
    }
    for(const url of urls)townSymbols(url).then(()=>ready.add(url),()=>{});
  }
  if(!navigator.connection?.saveData)requestAnimationFrame(()=>requestAnimationFrame(warmSymbols));
  const resize=new ResizeObserver(()=>{if(!finishTransition)transform();layoutDateLabels();});
  resize.observe(svg);
  resize.observe(ticks);
})();
