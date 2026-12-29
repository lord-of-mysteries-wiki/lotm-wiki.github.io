/* The two maps share a moving triangulation. Coast distance, not opacity,
   determines whether a point in the changing terrain is water or land. */
(() => {
  'use strict';
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
  function phases(time,reverse){
    const p=reverse?1-time:time;
    return {shape:smooth(p/.5),shift:smooth((p-.5)/.31),labels:smooth((p-.81)/.19)};
  }
  // Limit motion in screen pixels, including the last step onto a tick.
  // Barycentric interpolation never moves faster than the fastest vertex.
  function migrationLimiter(mesh,scale,reverse){
    let stretch=0,drift=0;
    for(const [x,y,u,v,dx,dy] of mesh.vertices){
      stretch=Math.max(stretch,Math.hypot(u-dx-x,v-dy-y)*scale);
      drift=Math.max(drift,Math.hypot(dx,dy)*scale);
    }
    return (from,to)=>{
      const a=phases(from,reverse);
      const fits=t=>{
        const b=phases(t,reverse);
        return Math.abs(b.labels-a.labels)<=.14 &&
          stretch*Math.abs(b.shape-a.shape)+drift*Math.abs(b.shift-a.shift)<=12;
      };
      if(fits(to))return to;
      let low=from,high=to;
      for(let i=0;i<8;i++){
        const mid=(low+high)/2;
        if(fits(mid))low=mid;
        else high=mid;
      }
      return low;
    };
  }

  const vertexShader=`
    attribute vec2 startPoint,endPoint,drift;
    uniform vec2 size;
    uniform vec4 frame;
    uniform float shape,shift;
    varying vec2 fromUV,toUV;
    void main(){
      fromUV=startPoint/size;
      toUV=endPoint/size;
      vec2 world=mix(startPoint,endPoint-drift,shape)+drift*shift;
      vec2 clip=(world-frame.xy)/frame.zw;
      gl_Position=vec4(clip.x*2.-1.,1.-clip.y*2.,0.,1.);
    }`;
  const fragmentShader=`
    precision highp float;
    varying vec2 fromUV,toUV;
    uniform sampler2D startArt,endArt,distances;
    uniform float shape;
    uniform vec2 size;
    float coast(vec2 uv,float row){
      float y=clamp(uv.y,.5/size.y,1.-.5/size.y);
      return (texture2D(distances,vec2(uv.x,(row+y)*.5)).r*255.-128.)*.5;
    }
    void main(){
      if(shape>=1.){gl_FragColor=texture2D(endArt,toUV);return;}
      if(shape<=0.){gl_FragColor=texture2D(startArt,fromUV);return;}
      float a=coast(fromUV,0.),b=coast(toUV,1.);
      // Shallow land bridges break before broad shelves flood. Newly exposed
      // shelves emerge later. Leave the mesh and its plate drift in sync.
      float local=shape+.48*shape*(1.-shape)*(smoothstep(0.,12.,-b)-smoothstep(0.,12.,-a));
      float d=mix(a,b,local);
      vec3 old=texture2D(startArt,fromUV).rgb, fresh=texture2D(endArt,toUV).rgb;
      // Only change the relief where both terrains are dry. New coast
      // grows from the exposed side, with one moving shelf and ink line.
      float wa=max(a,0.)*(1.-local),wb=max(b,0.)*local;
      float k=smoothstep(.3333,.6667,wb/max(.001,wa+wb));
      vec3 land=mix(old,fresh,k);
      vec3 ocean=vec3(32.,87.,107.)/255.;
      ocean=mix(ocean,vec3(44.,106.,121.)/255.,smoothstep(-5.3,-4.,d));
      ocean=mix(ocean,vec3(79.,140.,145.)/255.,smoothstep(-2.4,-1.3,d));
      // The stationary atlas has a narrow sand rim inside its ink stroke.
      vec3 sand=vec3(255.,230.,164.)/255.;
      land=mix(sand,land,smoothstep(.25,1.25,d));
      vec3 color=mix(ocean,land,smoothstep(-.5,.5,d));
      color=mix(vec3(25.,62.,73.)/255.,color,smoothstep(.04,.84,abs(d)));
      color=mix(old,color,smoothstep(0.,.055,shape));
      color=mix(fresh,color,smoothstep(0.,.055,1.-shape));
      gl_FragColor=vec4(color,1.);
    }`;

  function hardware(gl,surfaces,mesh,width,height,upload){
    const program=gl.createProgram();
    for(const [type,text] of [[gl.VERTEX_SHADER,vertexShader],[gl.FRAGMENT_SHADER,fragmentShader]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,text);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniform=name=>gl.getUniformLocation(program,name);
    gl.uniform2f(uniform('size'),width,height);
    const frame=uniform('frame'),shape=uniform('shape'),shift=uniform('shift');
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh.vertices.flat()),gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(mesh.indices),gl.STATIC_DRAW);
    const target=gl.TEXTURE_2D;
    const ratio=Math.min(matchMedia('(pointer: coarse)').matches?1:1.5,gl.getParameter(gl.MAX_TEXTURE_SIZE)/width);
    upload.width=Math.round(width*ratio);
    upload.height=Math.round(height*ratio);
    const ctx=upload.getContext('2d');
    for(const [i,name] of ['startPoint','endPoint','drift'].entries()){
      const id=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id,2,gl.FLOAT,false,24,i*8);
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(target,gl.createTexture());
      gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      // Reuse one staging buffer for both opaque SVG images.
      if(i<2)ctx.drawImage(surfaces[i],0,0,upload.width,upload.height);
      gl.texImage2D(target,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,i<2?upload:coastImage);
      gl.uniform1i(uniform(['startArt','endArt','distances'][i]),i);
    }
    return ([x,y,w,h],deformation,translation)=>{
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
      gl.uniform1f(shape,deformation);
      gl.uniform1f(shift,translation);
      for(let i=Math.floor(x/width);i<Math.ceil((x+w)/width);i++){
        gl.uniform4f(frame,x-i*width,y,w,h);
        gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_SHORT,0);
      }
    };
  }

  // The same moving triangles and coastline on devices without WebGL.
  function software(canvas,surfaces,mesh,width,height){
    const scratch=document.createElement('canvas');
    scratch.width=width;scratch.height=height;
    const read=scratch.getContext('2d',{willReadFrequently:true});
    const [past,future]=surfaces.map(texture=>{
      read.drawImage(texture,0,0,width,height);
      return new Uint32Array(read.getImageData(0,0,width,height).data.buffer);
    });
    const src=new Uint8Array(past.buffer),dst=new Uint8Array(future.buffer);
    const n=width*height,dist=new Int8Array(2*n);
    scratch.height=2*height;
    read.drawImage(coastImage,0,0);
    const raw=read.getImageData(0,0,width,2*height).data;
    for(let i=0;i<dist.length;i++)dist[i]=raw[4*i]-128;
    scratch.width=scratch.height=0;
    const ctx=canvas.getContext('2d');
    let image,pixels;
    const rgba=(r,g,b)=>new Uint32Array(Uint8Array.of(r,g,b,255).buffer)[0];
    const sea=rgba(32,87,107),shelf=rgba(44,106,121),shoal=rgba(79,140,145),rim=rgba(25,62,73),sand=rgba(230,213,153);
    const {vertices,indices}=mesh;
    const index=(x,y)=>Math.max(0,Math.min(height-1,y|0))*width+((x+width)|0)%width;
    return ([left,top,vw,vh],shape,shift)=>{
      const w=canvas.width,h=canvas.height;
      if(image?.width!==w||image.height!==h){
        image=ctx.createImageData(w,h);
        pixels=new Uint32Array(image.data.buffer);
      }
      const sx=w/vw,sy=h/vh,period=width*sx;
      const points=vertices.map(([ax,ay,bx,by,dx,dy])=>[
        (ax-left+(bx-dx-ax)*shape+dx*shift)*sx-.5,
        (ay-top+(by-dy-ay)*shape+dy*shift)*sy-.5,ax,ay,bx,by
      ]);
      pixels.fill(sea);
      for(let i=0;i<indices.length;i+=3){
        let a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]];
        if(a[1]>b[1])[a,b]=[b,a];
        if(b[1]>c[1])[b,c]=[c,b];
        if(a[1]>b[1])[a,b]=[b,a];
        const [ax,ay]=a,[bx,by]=b,[cx,cy]=c;
        const area=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
        if(!area||cy<=0||ay>=h)continue;
        // Affine texture coordinates at the long edge, then one increment per pixel.
        const step=k=>((b[k]-a[k])*(cy-ay)-(c[k]-a[k])*(by-ay))/area;
        const du=step(2),dv=step(3),ds=step(4),dt=step(5);
        for(let y=Math.max(0,Math.ceil(ay));y<Math.min(cy,h);y++){
          const f=(y-ay)/(cy-ay),long=ax+(cx-ax)*f;
          const short=y<by?ax+(bx-ax)*(y-ay)/(by-ay):bx+(cx-bx)*(y-by)/(cy-by);
          const x0=Math.min(long,short),x1=Math.max(long,short);
          for(let wrap=-Math.floor(x1/period)*period;x0+wrap<w;wrap+=period){
            const start=Math.max(0,Math.ceil(x0+wrap)),end=Math.min(w,Math.ceil(x1+wrap));
            const offset=start-long-wrap;
            let u=a[2]+(c[2]-a[2])*f+offset*du,v=a[3]+(c[3]-a[3])*f+offset*dv;
            let s=a[4]+(c[4]-a[4])*f+offset*ds,t=a[5]+(c[5]-a[5])*f+offset*dt;
            for(let j=y*w+start,limit=y*w+end;j<limit;j++,u+=du,v+=dv,s+=ds,t+=dt){
              const ia=index(u,v),ib=index(s,t),da=dist[ia],db=dist[n+ib];
              if(shape===1){pixels[j]=future[ib];continue;}
              if(shape===0){pixels[j]=past[ia];continue;}
              const local=shape+.48*shape*(1-shape)*(smooth(-db/24)-smooth(-da/24));
              const wa=da*(1-local),wb=db*local,d=(wa+wb)*.5;
              if(d< -4.7)continue;
              if(d<.9){pixels[j]=d< -1.85?shelf:d< -.45?shoal:d<.42?rim:sand;continue;}
              // Never mix a sea sample into the moving land.
              if(db<2||wa>=2*wb){pixels[j]=past[ia];continue;}
              if(da<2||wb>=2*wa){pixels[j]=future[ib];continue;}
              const k=smooth(3*wb/(wa+wb)-1);
              for(let ch=0;ch<3;ch++)image.data[4*j+ch]=src[4*ia+ch]*(1-k)+dst[4*ib+ch]*k;
            }
          }
        }
      }
      ctx.putImageData(image,0,0);
    };
  }

  let coastImage,loading,renderer,expire;
  function load(url){
    if(!loading){
      coastImage=new Image();
      coastImage.src=url;
      loading=coastImage.decode().catch(error=>{loading=null;throw error;});
    }
    return loading;
  }
  function create(surfaces,mesh,width,height,cpu=false){
    let canvas=document.createElement('canvas');
    const gl=!cpu&&canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'});
    if(gl){
      const upload=document.createElement('canvas');
      try{
        const draw=hardware(gl,surfaces,mesh,width,height,upload);
        if(gl.getError()!==gl.NO_ERROR)throw Error('Migration texture upload failed');
        return {canvas,gl,draw};
      }catch(error){
        console.warn('Atlas WebGL',error);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas=document.createElement('canvas');
      }finally{
        upload.width=upload.height=0;
      }
    }
    return {canvas,draw:software(canvas,surfaces,mesh,width,height)};
  }
  function dispose(){
    if(!renderer)return;
    const {canvas,gl}=renderer;
    renderer=null;
    canvas.remove();
    canvas.width=canvas.height=0;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  function scene({viewport,backdrop,previous,geometry,transition,reverse,surfaces},nodes){
    clearTimeout(expire);
    const svg=viewport.ownerSVGElement;
    const [,,width,height]=geometry.viewBox;
    if(reverse)surfaces.reverse();
    if(renderer?.gl?.isContextLost())dispose();
    if(!renderer)renderer=create(surfaces,transition.mesh,width,height);
    const bounds=svg.getBoundingClientRect(),matrix=viewport.getScreenCTM();
    const frame=[(bounds.left-matrix.e)/matrix.a,(bounds.top-matrix.f)/matrix.d,
      bounds.width/matrix.a,bounds.height/matrix.d];
    function mount({canvas,gl}){
      const scale=Math.min(devicePixelRatio||1,Math.sqrt((gl?2400000:490000)/(bounds.width*bounds.height)));
      const w=Math.max(1,Math.round(bounds.width*scale)),h=Math.max(1,Math.round(bounds.height*scale));
      // Even assigning the same dimensions clears the drawing buffer.
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      if(!canvas.isConnected){
        canvas.className='map-migration';
        canvas.setAttribute('aria-hidden','true');
        svg.after(canvas);
      }
      if(gl)canvas.addEventListener('webglcontextlost',recover,{once:true});
    }
    // Keep an opaque SVG underneath the moving coast, including when WebKit
    // promotes the canvas to its own layer or discards the drawing buffer.
    const oldSurface=backdrop.lastElementChild;
    const first=reverse?previous[0]:nodes[0];
    if(viewport.firstElementChild!==first)viewport.replaceChildren(first);
    let progress=0;
    function recover(){
      // Redraw the same frame even when the thumb is held still.
      renderer.canvas.removeEventListener('webglcontextlost',recover);
      dispose();
      renderer=create(surfaces,transition.mesh,width,height,true);
      mount(renderer);
      paint(progress);
    }
    function paint(time){
      progress=time;
      const {canvas,gl,draw}=renderer;
      if(gl?.isContextLost())return recover();
      const {shape,shift,labels}=phases(time,reverse);
      const p=reverse?1-time:time;
      // Switch the underlying raster only while fully covered. At both
      // endpoints match the still image before exposing the SVG captions.
      oldSurface.style.opacity=time<.5?'1':'0';
      const opacity=smooth(p/.04)*(1-smooth((p-.81)/.05));
      if(!opacity)canvas.style.visibility='hidden';
      else{
        draw(frame,shape,shift);
        canvas.style.opacity=opacity;
        canvas.style.visibility='visible';
      }
      first.style.opacity=labels;
    }
    mount(renderer);
    return {
      limit:migrationLimiter(transition.mesh,matrix.a,reverse),
      paint,
      restore(){
        renderer.canvas.removeEventListener('webglcontextlost',recover);
        renderer.canvas.style.visibility='hidden';
        oldSurface.style.removeProperty('opacity');
        first.style.removeProperty('opacity');
        expire=setTimeout(dispose,12000);
      }
    };
  }
  if(typeof module==='object'&&module.exports)module.exports={phases,migrationLimiter};
  else window.LotmMigration={load,scene};
})();
