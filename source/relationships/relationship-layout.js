'use strict';
(function (root, factory) {
 if (typeof module === 'object' && module.exports) module.exports = factory();
 else root.WikiRelationshipLayout = factory();
})(globalThis, function () {
 function createRelationshipLayout(characters,relations){
  const byId=new Map(characters.map(p=>[p.id,p])), adjacency=new Map(characters.map(p=>[p.id,[]]));
  relations.forEach(r=>{adjacency.get(r.a)?.push(r);adjacency.get(r.b)?.push(r)});
  const edgesOf=id=>adjacency.get(id)||[],other=(r,id)=>r.a===id?r.b:r.a;
  const nodes=characters.map((p,i)=>{
   const angle=i*2.399963,rad=26*Math.sqrt(i);
   const contacts=new Set(edgesOf(p.id).map(edge=>other(edge,p.id)).filter(id=>id!==p.id&&byId.has(id)));
   // The Hill weight reaches its midpoint at four contacts.
   const weight=(contacts.size/4)**1.5;
   const fraction=weight/(1+weight);
   const displayRadius=2.2+4.8*fraction+1.5*fraction**3;
   const r=Math.min(22,8+14*Math.log1p(edgesOf(p.id).length)/Math.log1p(80));
   return {p,x:Math.cos(angle)*rad,y:Math.sin(angle)*rad,vx:0,vy:0,phase:angle,r,displayRadius};
  });
  const nodeMap=new Map(nodes.map(n=>[n.p.id,n]));
  const contactIds=new Map(characters.map(p=>[p.id,new Set(edgesOf(p.id).map(e=>other(e,p.id)))]));
  const layoutEdges=relations.filter(r=>nodeMap.has(r.a)&&nodeMap.has(r.b)).map(r=>{
   const left=contactIds.get(r.a);
   const shared=edgesOf(r.b).reduce((n,e)=>n+(left.has(other(e,r.b))?1:0),0);
   return {network:personSpring(r.categories||[],shared),relation:r,source:nodeMap.get(r.a),target:nodeMap.get(r.b),length:Math.max(125,180-Math.min(shared,4)*11),strength:.014*(1+Math.min(shared,4)*.2)};
  });
  for(const n of nodes){
   n.known=new Set(edgesOf(n.p.id).map(e=>nodeMap.get(other(e,n.p.id))));
   n.closeContacts=[];
  }
  for(const {source,target,network} of layoutEdges){
   if(!network.priority)continue;
   source.closeContacts.push(target);target.closeContacts.push(source);
  }
  assignSocialCircles(nodes,layoutEdges);
  // Lay out each connected component separately; disconnected people do not
  // inherit an artificial distance from any protagonist.
  const components=[];
  const remaining=new Set(nodes);
  while(remaining.size){
   const first=remaining.values().next().value,queue=[first],members=[];
   remaining.delete(first);
   for(let i=0;i<queue.length;i++){
    const n=queue[i];members.push(n);
    for(const other of n.known)if(other&&remaining.delete(other))queue.push(other);
   }
   components.push(members);
  }
  components.sort((a,b)=>Number(b.some(n=>n.p.id==='klein'))-Number(a.some(n=>n.p.id==='klein'))||b.length-a.length||a[0].p.id.localeCompare(b[0].p.id));
  for(const members of components){
   const slot={x:0,y:0};
   members.sort((a,b)=>a.p.id.localeCompare(b.p.id,'zh-CN'));
   members.forEach((n,i)=>{n.component=slot;n.componentIndex=i;n.storyRadius=n.p.id==='klein'?0:1});
  }
  return {byId,edgesOf,other,nodes,nodeMap,layoutEdges,components};
 }
 // Shared neighbours add evidence of a tightly connected local group; tags are
 // descriptions of one relationship and are not counted as extra links.
 function personSpring(categories,shared){
  const has=(...tags)=>tags.some(tag=>categories.includes(tag));
  const close=has('爱情','亲情','友谊'), cooperative=has('盟友','同事','友善');
  const antagonistic=has('仇恨','敌对');
  const support=Math.min(shared,4);
  if(antagonistic){
   // Keep mixed relationships between their positive and hostile targets.
   const mixed=close||cooperative;
   return {distance:mixed?200:has('仇恨')?300:270,stiffness:.055,repulsive:false,community:mixed};
  }
  if(has('同事')&&has('上下级','盟友'))return {distance:90-support*4,stiffness:.28,priority:true};
  const distance=close?96:cooperative?158:has('上下级','信仰')?193:243;
  return {distance:distance-support*3,priority:close,stiffness:(close?.22:cooperative?.11:.05)*(1+support*.08)};
 }
 // Identify local circles from positive edges. Degree-adjusted affinity keeps
 // a popular contact from merging everyone who happens to know that person.
 function assignSocialCircles(nodes,layoutEdges){
  const links=new Map(nodes.map(n=>[n,new Map()]));
  for(const {source,target,network} of layoutEdges){
   if(network.repulsive||network.community===false)continue;
   const weight=network.stiffness*100/network.distance;
   links.get(source).set(target,(links.get(source).get(target)||0)+weight);
   links.get(target).set(source,(links.get(target).get(source)||0)+weight);
  }
  const totals=new Map();
  let volume=0;
  for(const n of nodes){
   n.circle=n;n.contacts=links.get(n);
   n.linkWeight=[...n.contacts.values()].reduce((sum,w)=>sum+w,0);
   totals.set(n,n.linkWeight);volume+=n.linkWeight;
  }
  for(let pass=0;pass<20&&volume;pass++){
   let changed=false;
   for(const n of nodes){
    const votes=new Map();
    for(const [m,w] of n.contacts)votes.set(m.circle,(votes.get(m.circle)||0)+w);
    let best=n.circle;
    totals.set(best,totals.get(best)-n.linkWeight);
    const score=c=>(votes.get(c)||0)-n.linkWeight*totals.get(c)/volume;
    let highest=score(best);
    for(const c of votes.keys()){
     const value=score(c);
     if(value>highest+1e-9){highest=value;best=c}
    }
    changed ||= best!==n.circle;
    n.circle=best;totals.set(best,totals.get(best)+n.linkWeight);
   }
   if(!changed)break;
  }
 }
 // Pack actual settled bounds, rather than reserving a guessed circle based on
 // population. Disconnected components have no relationship-distance constraint.
 function packNetworkComponents(components,list){
  const visible=new Set(list),placed=[];
  for(const members of components){
   const group=members.filter(n=>visible.has(n));
   if(!group.length)continue;
   const left=Math.min(...group.map(n=>n.x-n.r)),right=Math.max(...group.map(n=>n.x+n.r));
   const top=Math.min(...group.map(n=>n.y-n.r)),bottom=Math.max(...group.map(n=>n.y+n.r));
   const halfW=(right-left)/2,halfH=(bottom-top)/2,cx=(left+right)/2,cy=(top+bottom)/2;
   let x=0,y=0;
   if(placed.length){
    const candidates=placed.flatMap(b=>[
     {x:b.x-b.halfW-halfW-64,y:b.y},{x:b.x+b.halfW+halfW+64,y:b.y},
     {x:b.x,y:b.y-b.halfH-halfH-64},{x:b.x,y:b.y+b.halfH+halfH+64}
    ]).sort((a,b)=>a.x*a.x+a.y*a.y-b.x*b.x-b.y*b.y);
    const fit=candidates.find(c=>placed.every(b=>Math.abs(c.x-b.x)+1e-6>=halfW+b.halfW+64||Math.abs(c.y-b.y)+1e-6>=halfH+b.halfH+64));
    x=fit.x;y=fit.y;
   }
   const dx=x-cx,dy=y-cy;
   group.forEach(n=>{n.x+=dx;n.y+=dy});
   group[0].component.x+=dx;group[0].component.y+=dy;
   placed.push({x,y,halfW,halfH});
  }
 }
 function stepRelationshipLayout(list,layoutEdges,alpha,network,dragged){
  // Re-evaluate local crowding as the graph settles. Leave space around each
  // person's actual close contacts instead of enforcing one gap for all pairs.
  if(network){
   for(const n of list){
    let reach=0;
    for(const m of n.closeContacts)reach=Math.max(reach,Math.hypot(n.x-m.x,n.y-m.y));
    n.neighborhoodReach=Math.min(230,reach+20);
    n.nearestUnknown=Infinity;
   }
  }
  for(let i=0;i<list.length;i++){
   const n=list[i];
   for(let j=i+1;j<list.length;j++){
    const m=list[j];
    if(network&&n.component!==m.component)continue;
    const dx=n.x-m.x,dy=n.y-m.y,d2=dx*dx+dy*dy+.1;
    if(d2>160000)continue;
    const d=Math.sqrt(d2);
    const unrelated=network&&!n.contacts.has(m);
    const clearance=unrelated?(n.circle===m.circle?104:148):36;
    let separation=n.r+m.r+clearance;
    if(unrelated&&!n.known.has(m)){
     n.nearestUnknown=Math.min(n.nearestUnknown,d);
     m.nearestUnknown=Math.min(m.nearestUnknown,d);
     separation=Math.max(separation,n.neighborhoodReach,m.neighborhoodReach);
    }
    const overlap=Math.max(0,separation-d);
    const force=(Math.min(3,3200/d2)+overlap*(unrelated?.22:.08))*alpha/d;
    n.vx+=dx*force;n.vy+=dy*force;m.vx-=dx*force;m.vy-=dy*force;
   }
  }
  for(const e of layoutEdges){
   const n=e.source,m=e.target,dx=m.x-n.x,dy=m.y-n.y,d=Math.hypot(dx,dy)||1;
   let force;
   if(network){
    const {distance,stiffness,repulsive}=e.network;
    const gap=d-distance;
    force=(repulsive?Math.min(0,gap):gap)*stiffness;
    if(e.network.priority){
     const neighborLimit=Math.min(n.nearestUnknown,m.nearestUnknown)-18;
     force+=Math.max(0,d-Math.max(distance*.65,neighborLimit))*.65;
    }
   }else force=(d-e.length)*e.strength*.12;
   const impulse=force*alpha/d;
   n.vx+=dx*impulse;n.vy+=dy*impulse;m.vx-=dx*impulse;m.vy-=dy*impulse;
  }
  for(const n of list){if(dragged===n)continue;const grouped=!network;
  const tether=n.peripheral?(n.contactWeight>0 ? .09 : 0):.22;
  let fx=grouped?(n.slotX-n.x)*tether:(n.component.x-n.x)*.002;
  let fy=grouped?(n.slotY-n.y)*tether:(n.component.y-n.y)*.002;
  const damping=grouped?.84:.72;
  n.vx=(n.vx+fx*alpha)*damping;n.vy=(n.vy+fy*alpha)*damping;
  if(!grouped){const cap=Math.min(1,18/(Math.hypot(n.vx,n.vy)||1));n.vx*=cap;n.vy*=cap}n.x+=n.vx;n.y+=n.vy}
 }
 // Refine local rankings after the global forces settle. Move a close contact
 // inward and the nearest unlinked person outward, with a soft tether to the
 // settled layout so competing neighborhoods share the correction.
 function refineNeighborhoods(list){
  const centered=list.find(n=>n.p.id==='klein');
  const anchors=list.filter(n=>n.closeContacts.length);
  const original=list.map(n=>({x:n.x,y:n.y}));
  for(let step=0;step<36;step++){
   for(const n of list)n.vx=n.vy=0;
   for(const n of anchors){
    let stranger,minimum=Infinity;
    for(const m of list){
     if(n===m||n.component!==m.component||n.known.has(m))continue;
     const d2=(m.x-n.x)**2+(m.y-n.y)**2;
     if(d2<minimum){stranger=m;minimum=d2}
    }
    if(!stranger)continue;
    const outside=Math.sqrt(minimum)||1;
    for(const m of n.closeContacts){
     const dx=m.x-n.x,dy=m.y-n.y,d=Math.hypot(dx,dy)||1;
     const error=d+14-outside;
     if(error<=0)continue;
     const push=Math.min(9,error*.2);
     const pull=d>42?push:0;
     const sx=(stranger.x-n.x)*push/outside,sy=(stranger.y-n.y)*push/outside;
     const fx=dx*pull/d,fy=dy*pull/d;
     m.vx-=fx;m.vy-=fy;stranger.vx+=sx;stranger.vy+=sy;
     n.vx+=fx-sx;n.vy+=fy-sy;
    }
   }
   list.forEach((n,i)=>{
    if(n!==centered){
     const scale=Math.min(1,7/(Math.hypot(n.vx,n.vy)||1));
     n.x+=n.vx*scale+(original[i].x-n.x)*.025;
     n.y+=n.vy*scale+(original[i].y-n.y)*.025;
    }
    n.vx=n.vy=0;
   });
  }
 }

 // Solve the aspect-independent network once during generation. Isolates do
 // not interact with other components, so both views share the settled geometry.
 function buildNetworkPositions(characters,relations){
  const {nodes,layoutEdges,components,edgesOf}=createRelationshipLayout(characters,relations);
  const connected=nodes.filter(n=>edgesOf(n.p.id).length);
  for(const n of nodes){
   const radius=32*Math.sqrt(n.componentIndex),angle=n.componentIndex*2.399963;
   n.x=Math.cos(angle)*radius;n.y=Math.sin(angle)*radius;
  }
  let temperature=1;
  for(let i=0;i<300;i++){
   stepRelationshipLayout(connected,layoutEdges,temperature,true);
   temperature*=.986;
  }
  refineNeighborhoods(connected);
  const original=nodes.map(n=>({x:n.x,y:n.y}));
  const positions=[connected,nodes].map(list=>{
   components.forEach(members=>{members[0].component.x=members[0].component.y=0});
   nodes.forEach((n,i)=>Object.assign(n,original[i]));
   packNetworkComponents(components,list);
   return nodes.map(n=>[n.x,n.y,n.component.x,n.component.y]);
  });
  return positions;
 }
 return {createRelationshipLayout,stepRelationshipLayout,buildNetworkPositions,packNetworkComponents};
});
