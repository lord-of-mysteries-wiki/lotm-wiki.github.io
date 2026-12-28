/* Shared terrain symbols for the interactive map and exported geographic studies. */
(function(scope){
  'use strict';
  function terrainPaths(feature){
    const points=feature.points, line='M'+points.map(p=>p.join(' ')).join('L');
    if(feature.type==='plateau')return [{d:line+'Z',kind:'plateau'}];
    if(feature.type==='river')return [{d:line,kind:'river'}];
    const peaks=[],shadows=[];
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const count=Math.max(1,Math.floor(length/9));
      for(let j=0;j<count;j++){
        const t=(j+.5)/count,x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t;
        const h=6+(i+j)%3,tip='M'+x+' '+(y+3-h);
        peaks.push(tip+'l-4.5 '+h+'h9Z');
        shadows.push(tip+'l4.5 '+h+'h-5l1.5 -2Z');
      }
    }
    return [{d:peaks.join(''),kind:'mountain'},{d:shadows.join(''),kind:'shade'}];
  }
  if(typeof module==='object'&&module.exports)module.exports={terrainPaths};
  else scope.LotmTerrain={terrainPaths};
})(typeof window==='object'?window:globalThis);
