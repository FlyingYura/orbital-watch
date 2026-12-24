import * as T from 'three'

const rad=Math.PI/180, radius=6371, maxZoom=4096
const clamp=T.MathUtils.clamp
const u={
 axis:{value:new T.Vector3(0,0,1)}, site:{value:new T.Vector3(0,0,1)},
 lab:{value:0}, zoom:{value:1}, shock:{value:0}, crater:{value:0}, phase:{value:0},
 mosaic:{value:null}, tileGrid:{value:new T.Vector3(0,0,1)}, blend:{value:0}
}
export const detailUniforms=u
export const detailShader=`
uniform vec3 axis,site,tileGrid;
uniform float zoom,lab,shock,crater,phase,blend;
uniform sampler2D mosaic;

vec3 surfaceColor(vec3 base,float x,float lat){
 if(blend<=0. || abs(lat)>1.484)return base;
 // Match the Web Mercator tile grid and wrap the date line.
 float n=tileGrid.z;
 float dx=mod(x*n-tileGrid.x+n*.5,n)-n*.5;
 float y=(.5-log(tan(.7853981634+.5*lat))/6.283185307)*n;
 vec2 st=vec2(dx,y-tileGrid.y)/3.+.5;
 vec2 edge=min(st,1.-st);
 float mask=smoothstep(0.,.05,min(edge.x,edge.y));
 vec4 texel=texture2D(mosaic,vec2(st.x,1.-st.y));
 return mix(base,texel.rgb,mask*blend*texel.a);
}

vec3 impactColor(vec3 base,vec3 q){
 if(lab<=0.)return base;
 // Chord distance avoids precision loss for sub-kilometre features.
 float d=12742.*asin(min(1.,length(q-site)*.5));
 float pixel=max(.00005,3185.5*(length(dFdx(q))+length(dFdy(q))));
 float outer=1.-smoothstep(pixel*.6,pixel*2.,abs(d-shock));
 float inner=1.-smoothstep(pixel*.5,pixel*2.,abs(d-crater));
 float moving=shock*(1.-pow(1.-phase,2.));
 float front=1.-smoothstep(pixel,3.*pixel,abs(d-moving));
 vec3 c=mix(base,vec3(1.,.25,.06),.18*(1.-smoothstep(0.,shock+pixel,d)));
 c=mix(c,vec3(1.,.60,.29),outer*.95*step(4.*pixel,shock));
 if(crater>pixel){
   c=mix(c,vec3(.27,.075,.03),.7*(1.-smoothstep(0.,crater,d)));
   c=mix(c,vec3(1.,.26,.12),inner);
 }
 c+=vec3(1.,.68,.34)*front*(1.-phase)*step(pixel,shock);
 float dotSize=mix(5.,2.5,smoothstep(1.,10.,zoom))*pixel;
 c=mix(c,vec3(1.,.22,.075),1.-smoothstep(dotSize,dotSize+pixel,d));
 c=mix(c,vec3(1.,.95,.77),1.-smoothstep(.6*pixel,1.8*pixel,d));
 return mix(base,c,lab);
}`

function tileLayer(status,credit){
 let key='',timer,request,ready=false
 function clear(){
   clearTimeout(timer)
   request?.abort()
   ready=false
   key=''
   u.blend.value=0
   credit.hidden=true
 }
 async function fetchGrid(x,y,z){
   const n=2**z
   const job=new AbortController()
   request=job
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=768
   const ctx=canvas.getContext('2d')
   const jobs=Array.from({length:9},async(_,i)=>{
     const col=i%3,row=Math.floor(i/3)
     const tx=(x+col-1+n)%n,ty=y+row-1
     if(ty<0||ty>=n)return false
     const url='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/'+z+'/'+ty+'/'+tx+'.jpg'
     try{
       const response=await fetch(url,{signal:job.signal})
       if(!response.ok)return false
       const tile=await createImageBitmap(await response.blob())
       ctx.drawImage(tile,col*256,row*256,256,256)
       tile.close()
       return true
     }catch{return false}
   })
   const loaded=await Promise.all(jobs)
   if(job.signal.aborted)return
   if(!loaded[4]){
     status.textContent='Terrain · offline'
     ready=false
     return
   }
   u.mosaic.value?.dispose()
   u.mosaic.value=new T.CanvasTexture(canvas)
   u.tileGrid.value.set(x+.5,y+.5,n)
   u.blend.value=0
   ready=true
   status.textContent='Sentinel-2 · 2024'
 }
 function update(view,zoom,dt){
   const [lat,lon]=view
   if(zoom<3||lat>82||lat< -56){
     if(key)clear()
   const label=zoom<3?'Globe':'Polar · terrain'
   if(status.textContent!==label)status.textContent=label
     return
   }
   const z=clamp(Math.floor(Math.log2(6*zoom*Math.cos(lat*rad))),2,14)
   const n=2**z,x=Math.floor((lon+180)/360*n),y=Math.floor((1-Math.asinh(Math.tan(lat*rad))/Math.PI)/2*n)
   const next=[x,y,z].join('/')
   if(key!==next){
     key=next
     clearTimeout(timer)
     request?.abort()
     status.textContent='Loading imagery…'
     timer=setTimeout(()=>fetchGrid(x,y,z),240)
   }
   u.blend.value=T.MathUtils.damp(u.blend.value,ready?1:0,7,dt)
   credit.hidden=u.blend.value<.01
 }
 return {update,dispose(){clear();u.mosaic.value?.dispose()}}
}

export function createLens(globe,view,hit,state){
 const hud=document.querySelector('#lens')
 const readout=document.querySelector('#magnification')
 const layer=tileLayer(document.querySelector('#layer'),document.querySelector('#credits'))
 const touches=new Map()
 const instant=matchMedia('(prefers-reduced-motion: reduce)')
 let target=1,zoom=1,drag=null,pinch,location=[44,35],start=0,time=0
 function center(loc){
   view[0]=loc[0]
   view[1]=loc[1]
 }
 function setZoom(value){
   target=clamp(value,1,maxZoom)
 }
 function focusImpact(){
   center(location)
   setZoom(.61*radius/Math.max(.01,u.shock.value))
   start=time
 }
 document.querySelector('#fitImpact').onclick=focusImpact
 document.querySelector('#zoomIn').onclick=()=>setZoom(target*2)
 document.querySelector('#zoomOut').onclick=()=>setZoom(target/2)
 document.querySelector('#resetZoom').onclick=()=>{center(location);setZoom(1)}
 globe.addEventListener('wheel',e=>{
   if(e.deltaY>0&&target===1&&zoom<1.02)return
   e.preventDefault()
   const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1)
   setZoom(target*Math.exp(-clamp(dy,-160,160)*.005))
 },{passive:false})
 function distance(){
   const [a,b]=touches.values()
   return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
 }
 globe.onpointerdown=e=>{
   if(e.button!==0||touches.size>=2)return
   globe.setPointerCapture(e.pointerId)
   touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(touches.size===2){pinch=target/distance();drag=null;return}
   drag={x:e.clientX,y:e.clientY,lat:view[0],lon:view[1],moved:false}
 }
 globe.onpointermove=e=>{
   if(!touches.has(e.pointerId))return
   touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
   if(touches.size===2){setZoom(pinch*distance());return}
   if(!drag)return
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y
   if(Math.hypot(dx,dy)<5&&!drag.moved)return
   drag.moved=true
   const factor=118/globe.clientWidth/zoom
   view[0]=clamp(drag.lat+dy*factor,-90,90)
   view[1]=((drag.lon-dx*factor/Math.max(.04,Math.cos(drag.lat*rad))+540)%360+360)%360-180
 }
 globe.onpointerup=e=>{
   if(drag&&!drag.moved){
     const coord=hit(e)
     if(coord)state.onPick?.(coord,false)
   }
   touches.delete(e.pointerId)
   drag=null
 }
 globe.onlostpointercapture=e=>{if(touches.delete(e.pointerId))drag=null}
 function update(dt,focus,t){
   time=t
   const active=focus>.94&&!state.free&&!state.traffic
   hud.hidden=!active
   if(!active)target=1
   zoom=instant.matches?target:Math.exp(T.MathUtils.damp(Math.log(zoom),Math.log(target),9,dt))
   if(Math.abs(zoom-target)<target*.001)zoom=target
   u.zoom.value=state.free||state.traffic?1:1+(zoom-1)*focus**6
   u.lab.value=state.traffic?0:focus
   u.axis.value.setFromSphericalCoords(1,(90-view[0])*rad,view[1]*rad)
   u.phase.value=((t-start)*.34)%1
   const value=(zoom<10?+zoom.toFixed(1):Math.round(zoom))+'×'
   if(readout.textContent!==value)readout.textContent=value
   layer.update(view,active?zoom:1,dt)
 }
 return {
   center,update,dispose:layer.dispose,
   project(local){local.lerp(u.axis.value,1-1/u.zoom.value).normalize()},
   strike(loc,result){
     location=loc
     u.site.value.setFromSphericalCoords(1,(90-loc[0])*rad,loc[1]*rad)
     u.shock.value=result?.shock||0
     u.crater.value=(result?.crater||0)/2
     document.querySelector('#zoneSize').textContent=result?'Shock radius '+Number(result.shock.toPrecision(3))+' km':''
     document.querySelector('#fitImpact').disabled=!result
     start=time
   }
 }
}
