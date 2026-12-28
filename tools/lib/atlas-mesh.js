'use strict';
const assert=require('node:assert/strict');

// Triangulate once at build time, using the mean location of each landmark.
// Reuse the topology throughout both phases, including in reverse.
function triangulate(points){
  const n=points.length;
  const triangle=(i,j,k)=>{
    const [x,y]=points[i], [u,v]=points[j], [s,t]=points[k];
    const a=u-x,b=v-y,c=s-x,d=t-y,z=2*(a*d-b*c);
    if(!z)return null;
    const h=(d*(a*a+b*b)-b*(c*c+d*d))/z,l=(a*(c*c+d*d)-c*(a*a+b*b))/z;
    return {ids:z>0?[i,j,k]:[i,k,j],cx:x+h,cy:y+l,r2:h*h+l*l};
  };
  const extent=Math.max(...points.flat())*128;
  points.push([-extent,-extent],[extent*2,-extent],[-extent,extent*2]);
  let faces=[triangle(n,n+1,n+2)];
  for(let i=0;i<n;i++){
    const [x,y]=points[i],edges=new Map();
    faces=faces.filter(({cx,cy,r2,ids})=>{
      if((x-cx)**2+(y-cy)**2>r2+1e-6)return true;
      ids.forEach((a,index)=>{
        const b=ids[(index+1)%3];
        if(!edges.delete(b+':'+a))edges.set(a+':'+b,[a,b]);
      });
      return false;
    });
    for(const [a,b] of edges.values()){
      const face=triangle(a,b,i);
      if(face)faces.push(face);
    }
  }
  return faces.map(f=>f.ids).filter(ids=>ids.every(i=>i<n));
}

module.exports=function atlasMesh(plates,[,,width,height]){
  const vertices=[];
  for(const {drift,pins} of Object.values(plates)){
    assert.equal(drift.length,2);
    for(const pin of pins){
      assert(pin.length===4 && [...pin,...drift].every(Number.isFinite),'迁移控制点无效');
      vertices.push([...pin,...drift]);
    }
  }
  // Fixed frame edges meet their adjacent world copies at every instant.
  for(const x of [0,width])for(let y=0;y<height;y+=100)vertices.push([x,y,x,y,0,0]);
  for(const y of [0,height])for(let x=120;x<width;x+=120)vertices.push([x,y,x,y,0,0]);
  vertices.push([0,height,0,height,0,0],[width,height,width,height,0,0]);
  const triangles=triangulate(vertices.map(([x,y,u,v,dx,dy])=>[(x+2*u-dx)/3,(y+2*v-dy)/3]));
  const used=new Set(triangles.flat());
  assert.equal(used.size,vertices.length,'迁移网格有重合或缺失控制点');
  // Signed area is quadratic along each linear trajectory. Check the endpoints
  // and any interior minimum so a triangle can never fold between keyframes.
  const invalid=[];
  let coverage=0;
  for(const ids of triangles){
    const area=(shape,shift)=>{
      const [[a,b],[c,d],[e,f]]=ids.map(i=>{
        const [x,y,u,v,dx,dy]=vertices[i];
        return [x+shape*(u-dx-x)+shift*dx,y+shape*(v-dy-y)+shift*dy];
      });
      return (c-a)*(f-b)-(e-a)*(d-b);
    };
    coverage+=area(0,0)/2;
    for(const f of [t=>area(t,0),t=>area(1,t)]){
      const c=f(0),a=2*(f(1)+c-2*f(.5)),b=f(1)-c-a;
      if(Math.min(c,f(1))<=0||(a>0&&b<0&&-b<2*a&&f(-b/(2*a))<=0)){
        invalid.push(ids.map(i=>vertices[i].slice(0,2).join(',')).join(' / '));
        break;
      }
    }
  }
  assert.equal(invalid.length,0,'迁移网格翻折 '+invalid.join(' | '));
  assert.equal(coverage,width*height,'迁移网格未覆盖完整画幅');
  return {vertices,indices:triangles.flat()};
};
