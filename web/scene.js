import * as T from 'three'
import {createLens,detailShader,detailUniforms} from './lens'
import landUrl from 'world-atlas/land-50m.json?url'
import {feature} from 'topojson-client'
import {ImprovedNoise} from 'three/examples/jsm/math/ImprovedNoise.js'
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'

const V=T.Vector3, TAU=Math.PI*2, rad=Math.PI/180
const noise=new ImprovedNoise(), n=(x,y,z)=>noise.noise(x,y,z)
let seed=41
const rand=()=>((seed=seed*16807%2147483647)/2147483647)
function rockShape(detail){
  const base=new T.IcosahedronGeometry(1,detail)
  base.deleteAttribute('normal')
  base.deleteAttribute('uv')
  const geo=mergeVertices(base),p=geo.attributes.position
  base.dispose()
  const pits=Array.from({length:36},()=>[new V(rand()-.5,rand()-.5,rand()-.5).normalize(),.035+rand()**3*.24])
  for(let i=0;i<p.count;i++){
    const v=new V().fromBufferAttribute(p,i),{x,y,z}=v
    let r=1
    for(let f=1.35;f<95;f*=2.08) r+=.46*n(f*x+7,f*y,f*z)/f**1.18
    for(const [c,w] of pits){
      const a=v.distanceTo(c)/w
      if(a<1.3) r+=w*(.12*Math.exp(-((a-1)**2)*38)-.47*Math.max(0,1-a*a))
    }
    p.setXYZ(i,r*x*1.13,r*y*.91,r*z)
  }
  geo.computeVertexNormals()
  return geo
}
const common=`
varying vec3 P,N;
uniform float t;
float hash(vec3 p){
 p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
}
float noise3(vec3 p){
 vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 vec2 b=vec2(0.,1.);
 return mix(mix(mix(hash(i),hash(i+b.yxx),f.x),mix(hash(i+b.xyx),hash(i+b.yyx),f.x),f.y),
 mix(mix(hash(i+b.xxy),hash(i+b.yxy),f.x),mix(hash(i+b.xyy),hash(i+1.),f.x),f.y),f.z);
}
float fb(vec3 p){
 float a=.5,v=0.;
 for(int i=0;i<5;i++){v+=a*noise3(p);p=p*2.13+7.;a*=.52;}
 return v;
}`
function shader(fragment,uniforms={}){
 return new T.ShaderMaterial({uniforms:{t:{value:0},...uniforms},vertexShader:`
 varying vec3 P,N;
 void main(){P=position;N=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:(uniforms.map?'uniform sampler2D map;'+detailShader:'')+common+'\nvoid main(){'+fragment+'\n}'})
}
const plasma=shader(`
 vec3 q=normalize(P);
 float a=fb(q*6.+t*.09);
 float b=fb(q*30.+a*4.-t*.16);
 float c=noise3(q*140.+b+t*.2);
 float v=a*.55+b*.65+c*.24;
 vec3 col=mix(vec3(1.,.19,.015),vec3(1.,1.,.82),smoothstep(.38,.95,v));
 gl_FragColor=vec4(col+vec3(.3,.22,.18)*pow(1.-abs(normalize(N).z),3.),1.);`)
// Generate both the shader mask and the picking mask from the same geographic coordinates.
async function landMap(){
 const data=await (await fetch(landUrl)).json()
 const canvas=document.createElement('canvas')
 canvas.width=4096;canvas.height=2048
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.fillStyle='white'
 for(const {geometry} of feature(data,data.objects.land).features){
   const polygons=geometry.type==='MultiPolygon'?geometry.coordinates:[geometry.coordinates]
   for(const polygon of polygons){
     ctx.beginPath()
     for(const ring of polygon){
       // Follow the short arc across the date line and wrap the clipped
       // pieces back onto opposite edges of the texture.
       let shift=0,left=180,right=-180
       const path=ring.map(([lon,lat],i)=>{
         const delta=i?lon-ring[i-1][0]:0
         if(Math.abs(delta)>180)shift-=360*Math.sign(delta)
         left=Math.min(left,lon+shift)
         right=Math.max(right,lon+shift)
         return [lon+shift,lat]
       })
       if(shift){
         const pole=90*Math.sign(path[0][1])
         path.push([path.at(-1)[0],pole],[path[0][0],pole])
       }
       for(let copy=Math.ceil((-180-right)/360);copy<=Math.floor((180-left)/360);copy++){
         path.forEach(([lon,lat],i)=>{
           const x=((lon+180)/360+copy)*canvas.width,y=(90-lat)*canvas.height/180
           if(i)ctx.lineTo(x,y)
           else ctx.moveTo(x,y)
         })
         ctx.closePath()
       }
     }
     ctx.fill('evenodd')
   }
 }
 const texture=new T.CanvasTexture(canvas)
 texture.wrapS=T.RepeatWrapping
 return texture
}
const map=await landMap()
const world=shader(`
 vec3 q=normalize(mix(axis,normalize(P),1./zoom)),m=normalize(N);
 float latitude=atan(q.y,length(q.xz));
 vec2 uv=vec2(atan(q.x,q.z)/6.283185+.5,latitude/3.14159+.5);
 float h=fb(q*19.);
 float land=texture2D(map,uv).a;
 float clouds=smoothstep(.48,.72,fb(q*7.+vec3(t*.008,h*.95,h*.75))+.15*(h-.5));
 vec3 color=mix(vec3(.025,.16,.32)+h*vec3(.05,.16,.29),mix(vec3(.12,.25,.2),vec3(.73,.62,.38),h),land);
 float ice=smoothstep(.921,.993,abs(q.y)+.105*(h-.5));
 color=mix(color,vec3(.82,.91,.98),ice);
 color=mix(color,vec3(.94,.98,1.),clouds*(1.-smoothstep(1.,4.,zoom))*(1.-lab*.48));
 color=surfaceColor(color,uv.x,latitude);
 float light=smoothstep(-.32,.78,dot(m,normalize(vec3(-.9,.56,.27))));
 float rim=pow(1.-max(0.,m.z),3.);
 float closeUp=smoothstep(1.,5.,zoom);
 color=color*mix(.09+light,1.,closeUp)+vec3(.25,.65,1.)*rim*(.55+light)*(1.-closeUp*.83);
 gl_FragColor=vec4(impactColor(color,q),1.);`,{map:{value:map},...detailUniforms})

function halo(color){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=512
 const c=canvas.getContext('2d'),g=c.createRadialGradient(256,256,0,256,256,256)
 for(const [k,a] of [[0,1],[.09,.94],[.14,.44],[.23,.18],[.5,.05],[1,0]])g.addColorStop(k,'rgba('+color+','+a+')')
 c.fillStyle=g;c.fillRect(0,0,512,512)
 return new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(canvas),blending:T.AdditiveBlending,depthWrite:false}))
}
function stars(){
 const pos=[],col=[]
 for(let i=0;i<23000;i++){
   const x=(rand()-.5)*100,y=i<11000?(rand()-.5)*60:x*.34+(rand()+rand()+rand()-1.5)*11-4,z=-15-rand()*26
   const s=.04+rand()**6*.93
   pos.push(x,y,z);col.push(.78*s,.9*s,s)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(col,3))
 return new T.Points(geo,new T.PointsMaterial({vertexColors:true,size:.123,transparent:true,opacity:.66}))
}
function orbit(el){
 const [a,e,i,o,w,ma,epoch]=el
 const origin=new V(),z=new V(0,0,1),x=new V(1,0,0)
 function point(E){
   return new V(a*(Math.cos(E)-e),a*Math.sqrt(1-e*e)*Math.sin(E),0)
   .applyAxisAngle(z,w*rad).applyAxisAngle(x,i*rad).applyAxisAngle(z,o*rad)
 }
 const path=Array.from({length:321},(_,k)=>point(k*TAU/320))
 return {path,at(jd){
   const M=ma*rad+(jd-epoch)*.01720209895/a**1.5
   let E=M
   for(let j=0;j<9;j++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E))
   return origin.copy(point(E))
 }}
}
function release(group){
 group.traverse(x=>{if(x.isInstancedMesh)x.dispose();x.geometry?.dispose();x.material?.map?.dispose();x.material?.dispose()})
 group.clear()
}
export function createScene(canvas){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(39.3,1,.05,350)
 camera.position.z=14
 const controls=new OrbitControls(camera,canvas)
 controls.enabled=false;controls.enablePan=false;controls.minDistance=4;controls.maxDistance=35
 const system=new T.Group(),paths=new T.Group(),sky=stars()
 scene.add(sky,system)
 const sphere=new T.SphereGeometry(1,72,48)
 const sun=new T.Mesh(sphere,plasma),earth=new T.Mesh(sphere,world)
 const glow=halo('255,125,46'),air=halo('49,143,255')
 glow.scale.setScalar(11);sun.add(glow);air.scale.setScalar(9);earth.add(air)
 system.add(paths,sun,earth)
 const rock=new T.Mesh(rockShape(innerWidth<760?52:72),new T.MeshStandardMaterial({roughness:.96,color:0x938f8b}))
 rock.material.onBeforeCompile=s=>{
   s.fragmentShader=common.replace('varying vec3 P,N;','varying vec3 localP,radial;')+'\n'+s.fragmentShader
   s.vertexShader='varying vec3 localP,radial;'+'\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlocalP=position;radial=normalMatrix*position;')
   s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`
   float grain=fb(localP*55.);
   float veins=fb(localP*7.);
   vec3 dx=dFdx(vViewPosition),dy=dFdy(vViewPosition);
   vec3 r1=cross(dy,normal),r2=cross(normal,dx);
   float det=dot(dx,r1);
   normal=normalize(normal+sign(det)*.017*(dFdx(grain)*r1+dFdy(grain)*r2)/max(.0000001,abs(det)));
   diffuseColor.rgb*=pow(.18+grain*.7+veins*.92,3.4);
   diffuseColor.rgb*=.16+.84*smoothstep(-.35,.58,dot(normalize(radial),normalize(vec3(-.8,.7,.1))));`)
 }
 scene.add(rock)
 for(const [color,intensity,x,y,z] of [[0xffdbbc,4,-5,5,1],[0x627dff,3.4,4,1,-3],[0xff3216,2.8,-4,-1,-3],[0xadb2e2,.24,1,0,4]]){
  const l=new T.DirectionalLight(color,intensity);l.position.set(x,y,z);scene.add(l)
 }
 scene.add(new T.AmbientLight(0xacc2dd,.085))
 const wave=new T.Group(),traffic=new T.Group()
 scene.add(wave);earth.add(traffic)
 const flare=new T.Group()
 sun.add(flare)
 for(let j=0;j<24;j++){
   const arc=[]
   for(let i=0;i<=80;i++){
     const u=i/80
     arc.push(new V(.77+.43*Math.sin(Math.PI*u)+rand()*.013,.56-.51*u+rand()*.017,.26+.09*Math.sin(u*TAU+j)))
   }
   const line=new T.Line(new T.BufferGeometry().setFromPoints(arc),new T.LineBasicMaterial({color:0xff7b2c,opacity:.45,transparent:true,blending:T.AdditiveBlending}))
   line.rotation.z=j*.004
   flare.add(line)
 }
 const dust=[]
 for(let i=0;i<6500;i++){
   const a=rand()*TAU,r=.88+rand()*.24
   dust.push(Math.cos(a)*r,Math.sin(a)*r,rand()*.25-r*r*.45)
 }
 wave.add(new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(dust,3)),new T.PointsMaterial({size:.026,color:0xffac61,transparent:true,blending:T.AdditiveBlending})))
 let W,small,objects=[],jd,selected,t=0,last=performance.now()
 const earthOrbit=orbit([1,.01671,0,0,102.937,357.53,2451545])
 const weights=[1,0,0,0,0,0]
 const state={weights,speed:1,free:false,px:0,py:0}
 const mix=values=>values.reduce((value,x,i)=>value+x*weights[i],0)
 const point=new V(),aim=new V()
 let px=0,py=0
 function resize(){
   W=10*innerWidth/innerHeight;small=innerWidth<760
   camera.aspect=W/10;camera.updateProjectionMatrix()
   const pixelBudget=small?1050000:2200000
   renderer.setPixelRatio(Math.min(devicePixelRatio,1.6,Math.sqrt(pixelBudget/(innerWidth*innerHeight))))
   renderer.setSize(innerWidth,innerHeight,false)
 }
 resize();window.addEventListener('resize',resize)
 function load(items,start){
   release(paths)
   const first=Date.parse(start)/86400000+2440587.5
   const today=Date.now()/86400000+2440587.5
   jd=today>=first&&today<first+7?today:first+3
   objects=[{id:'earth'},...items.filter(o=>o.el)].map((o,i)=>{
     const curve=i?orbit(o.el):earthOrbit
     const line=new T.Line(new T.BufferGeometry().setFromPoints(curve.path),new T.LineBasicMaterial({color:i?0x96c3d2:0x70d9ff,opacity:i?.24:.46,transparent:true}))
     paths.add(line)
     const body=i?new T.Mesh(rockShape(5),new T.MeshStandardMaterial({color:0xb7b4b0,flatShading:true})):null
     if(body)paths.add(body)
     return {curve,line,body,id:o.id}
   })
 }
 function setTraffic(points){
   release(traffic)
   if(!points.length)return
   const batch=new T.InstancedMesh(new T.SphereGeometry(1,6,5),new T.MeshBasicMaterial(),points.length)
   const dot=new T.Object3D()
   points.forEach((p,i)=>{
     dot.scale.setScalar(p.name.startsWith('ISS ' )?.024:.006)
     dot.position.setFromSphericalCoords(1+p.h/6371,(90-p.lat)*rad,p.lon*rad)
     dot.updateMatrix()
     batch.setMatrixAt(i,dot.matrix)
     batch.setColorAt(i,new T.Color(p.group==='stations'?0xffdd66:p.group==='starlink'?0x809dff:0xff634c))
   })
   traffic.add(batch)
 }
 const tag=document.querySelector('#target'),globe=document.querySelector('#globe')
 const ray=new T.Raycaster(),pointer=new T.Vector2()
 const view=[44,35],normal=new V(0,0,1),alignment=new T.Quaternion(),identity=new T.Quaternion()
 const mask=world.uniforms.map.value.image.getContext('2d')
 const lens=createLens(globe,view,hit,state)
 function waterAt([lat,lon]){
   const x=Math.min(mask.canvas.width-1,Math.floor((lon+180)*mask.canvas.width/360))
   const y=Math.min(mask.canvas.height-1,Math.floor((90-lat)*mask.canvas.height/180))
   return mask.getImageData(x,y,1,1).data[3]<128
 }
 function hit(event){
   const r=canvas.getBoundingClientRect()
   pointer.set((event.clientX-r.left)*2/r.width-1,1-(event.clientY-r.top)*2/r.height)
   ray.setFromCamera(pointer,camera)
   const cross=ray.intersectObject(earth,false)[0]
   if(!cross)return
   const local=earth.worldToLocal(cross.point).normalize()
   lens.project(local)
   return [Math.asin(local.y)/rad,Math.atan2(local.x,local.z)/rad]
 }
 canvas.addEventListener('click',e=>{
   if(state.free||!earth.visible||weights[3]>.01)return
   const loc=hit(e)
   if(loc)state.onPick?.(loc,true)
 })
 function frame(now){
   const dt=Math.min(.08,(now-last)/1000);last=now;t+=dt*state.speed
   const p=mix([0,1,2,3,4,5])
   const travel=1-weights.reduce((sum,w)=>sum+w*w,0)
   px=T.MathUtils.damp(px,state.px,9,dt)
   py=T.MathUtils.damp(py,state.py,9,dt)
   controls.enabled=state.free
   if(!state.free){
     camera.position.set(px*.18+travel*.85,py*.12,14-travel*2.4)
     camera.lookAt(0,0,0)
   }else controls.update()
   sky.rotation.z=t*.0008+px*.008+p*.045
   const center=small?0:W*.185,cy=small?2.05:.12
   const portrait=!small&&W<13
   const sunX=small?[-.37*W,-.5*W,-.19*W,-W,0,0]:[-.018*W,-.1*W,(portrait?.15:.09)*W,-W,.19*W,0]
   sun.position.set(mix(sunX),mix(small?[1.45,2,2,2,2,2]:[-.91,-1.4,0,0,0,0]),0)
   sun.scale.setScalar(mix([.265,.19,small?.84:Math.min(1.92,W*.145),.1,.69,.36]))
   plasma.uniforms.t.value=t;world.uniforms.t.value=t
   const day=jd+t*.035
   flare.scale.x=.99+.11*Math.sin(t*1.19)
   flare.rotation.z=.06*Math.cos(t*.82)
   paths.position.copy(sun.position)
   const ep=earthOrbit.at(day)
   paths.rotation.set(1.21,0,0)
   paths.rotation.order='ZXY'
   paths.rotation.z=portrait?.86:.44
   paths.rotateZ(-Math.atan2(ep.y,ep.x))
   paths.scale.setScalar(mix([W*(small?.86:.43),W*.51,W*(small?.6:.29),0,W*.235,W*.34]))
   paths.updateMatrixWorld(true)
   if(!state.free&&weights[0]&&weights[1]){
     const active=objects.find(o=>o.id===selected?.id)
     if(active){
       const along=point.copy(active.curve.at(day+(p-1)*25)).applyMatrix4(paths.matrixWorld)
       camera.position.addScaledVector(along.clampLength(0,5),weights[0]*weights[1]*.8)
       camera.lookAt(0,0,0)
     }
   }
   earth.position.copy(ep).applyMatrix4(paths.matrixWorld)
   const focus=weights[3]
   // The Sun exits left in Impact Lab. Remove its exit offset before
   // blending Earth toward the inspection position.
   earth.position.x+=focus*(W+center)
   earth.position.y+=focus*(cy-(small?2:0))
   earth.scale.setScalar(mix([small?.25:Math.min(.46,W*.04),.3,small?.29:Math.min(.43,W*.038),small?1.38:Math.min(3.14,W*.19),.22,.25]))
   earth.rotation.set(view[0]*rad*focus,-view[1]*rad*focus+(1-focus)*(.64+t*.04),0)
   if(focus&&!state.free){
     alignment.setFromUnitVectors(normal,point.copy(camera.position).sub(earth.position).normalize())
     earth.quaternion.premultiply(alignment.slerp(identity,1-focus))
   }
   if(!state.free)earth.scale.multiplyScalar(1-weights[5])
   earth.visible=earth.scale.x>.001
   for(const o of objects){
     o.line.material.opacity=(o.id===selected?.id||o.id==='earth'? .48:.2)*(1-focus)
     o.line.material.color.setHex(o.id===selected?.id?0xff674b:0x9eaee6)
     if(o.body){
       o.body.position.copy(o.curve.at(day))
       o.body.scale.setScalar(.014*(1-focus))
       o.body.rotation.y=t*.15
     }
   }
   paths.visible=focus<.999
   rock.position.set(center+mix([0,small?0:.2,4,6,4,0]),cy+mix([.12,0,2,1,2,0]),1)
   rock.scale.setScalar(Math.max(.0001,mix(small?[1.09,1.29,0,0,0,0]:[Math.min(1.67,W*.115),Math.min(2.4,W*.16),0,0,0,0])))
   rock.visible=rock.scale.x>.002
   const spin=weights[1]+.4*(1-weights[0]-weights[1])
   rock.rotation.set(.23+t*.023+spin*.8,.8+t*.046+spin*1.4,.45+px*.045+(Number(selected?.id||0)%7)*spin*.21)
   tag.hidden=!rock.visible||state.free
   if(!tag.hidden){
     camera.updateMatrixWorld()
     const v=aim.copy(rock.position).project(camera)
     tag.style.transform='translate3d('+((v.x+1)*innerWidth/2)+'px,'+((1-v.y)*innerHeight/2)+'px,0) translate(-50%,-50%)'
     tag.style.opacity=Math.max(0,(weights[0]+weights[1]-.65)/.35)
   }
   wave.visible=weights[2]>.01
   if(wave.visible){
     const f=t*.19%1
     wave.position.copy(sun.position).lerp(earth.position,.25+.75*f)
     wave.lookAt(earth.position);wave.scale.setScalar((.35+f*1.25)*Math.min(1,W*.08))
     wave.children[0].material.opacity=Math.sin(f*Math.PI)*weights[2]
   }
   traffic.visible=state.traffic&&focus>.01
   lens.update(dt,focus,t)
   globe.hidden=focus<.94||state.traffic||state.free
   if(!globe.hidden){
     const centerScreen=point.copy(earth.position).project(camera)
     const size=earth.scale.x*innerHeight*.215
     globe.style.width=size+'px'
     globe.style.transform='translate3d('+((centerScreen.x+1)*innerWidth/2-size/2)+'px,'+((1-centerScreen.y)*innerHeight/2-size/2)+'px,0)'
   }
   renderer.render(scene,camera)
 }
 renderer.setAnimationLoop(frame)
 return Object.assign(state,{load,setTraffic,waterAt,select(o){selected=o},
 center:lens.center,strike:lens.strike,
 dispose(){renderer.setAnimationLoop(null);lens.dispose();controls.dispose();release(scene);world.uniforms.map.value.dispose();renderer.dispose();removeEventListener('resize',resize)}})
}
