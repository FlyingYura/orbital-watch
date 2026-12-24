import '@fontsource/space-grotesk/latin-400.css'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-600.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './style.css'
import './controls.css'
import {gsap} from 'gsap'
import {ScrollTrigger} from 'gsap/ScrollTrigger'
import {setupMenus,closeMenu,syncMenus} from './menus'
import {placeSearch} from './search'
import {createScene} from './scene'
import snapshot from './snapshot.json'

const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s))
const put=(s,t)=>$(s).textContent=t
const scene=createScene($('canvas')),sections=all('section')
const fmt=(n,d=1)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d})
const grid=(id,data)=>$(id).innerHTML=Object.entries(data).map(([k,v])=>'<div><small>'+k+'</small>'+v+'</div>').join('')
const service=async(url,opts)=>{
 const r=await fetch('/api/'+url,opts)
 if(!r.ok)throw Error('API unavailable')
 return r.json()
}
let mission,object,live=false,sandbox=false,tab=-1,request=0,sim=0
const city={Kyiv:[50.45,30.52],'New York':[40.71,-74],London:[51.5,-.12],Tokyo:[35.67,139.69],'Black Sea':[43.5,35],Pacific:[0,-150]}
$('aside').innerHTML=sections.map((_,i)=>'<button data-go="'+i+'">0'+(i+1)+'</button>').join('')
const weights=scene.weights
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
function render(){
 const active=weights.indexOf(Math.max(...weights))
 sections.forEach((s,i)=>{
   const weight=weights[i]
   if(!weight && s.style.visibility==='hidden')return
   const alpha=gsap.utils.clamp(0,1,(weight-.49)*2.4)
   s.style.opacity=alpha
   s.style.visibility=alpha?'visible':'hidden'
   s.style.translate='0 '+((1-alpha)*18)+'px'
 })
 if(active!==tab){
   closeMenu()
   search.close()
   tab=active
   if(tab===4)report()
   else chatId++
   sections.forEach((s,i)=>s.inert=i!==active)
   all('[data-go]').forEach(el=>el.classList.toggle('active',+el.dataset.go===tab&&!el.closest('section,footer,header .brand,#target')))
   $('#scroll').dataset.go=(tab+1)%6
   $('#scroll').innerHTML=(tab===5?'Back to top':'Scroll to explore')+' <span>'+(tab===5?'↑':'↓')+'</span>'
   if(tab===3&&scene.traffic)traffic()
 }
}
gsap.registerPlugin(ScrollTrigger)
// Scroll and navigation share a single pose. A click blends just the current
// pose and destination, even when another transition is still in flight.
let flight,target=0,dirty=false,settled=0,settleTimer
const trigger=ScrollTrigger.create({start:0,end:'max',onUpdate(self){
 if(sandbox)return
 const next=self.progress*5
 if(Math.abs(next-target)<.002)return
 clearTimeout(settleTimer)
 flight?.kill()
 target=next
 dirty=true
 settleTimer=setTimeout(()=>{
   const delta=target-settled
   const threshold=Math.min(.12,300/Math.max(1,self.end))
   const dest=Math.abs(delta)>threshold&&Math.abs(delta)<.5
     ?settled+Math.sign(delta):Math.round(target)
   if(!sandbox)go(dest)
 },210)
}})
function followScroll(_,ms){
 if(!dirty||sandbox)return
 const amount=reduced.matches?1:1-Math.exp(-Math.min(ms,70)/82)
 dirty=false
 for(let i=0;i<6;i++){
   const dest=Math.max(0,1-Math.abs(i-target))
   const delta=dest-weights[i]
   if(Math.abs(delta)<.00035)weights[i]=dest
   else {weights[i]+=amount*delta;dirty=true}
 }
 render()
}
gsap.ticker.add(followScroll)
function fly(i){
 dirty=false
 flight?.kill()
 const start=weights.slice()
 const phase={v:0}
 flight=gsap.to(phase,{v:1,duration:reduced.matches?0:.78,ease:'sine.inOut',onUpdate(){
   for(let k=0;k<6;k++)weights[k]=start[k]*(1-phase.v)+(k===i?phase.v:0)
   render()
 }})
}
function free(flag){
 scene.free=flag;$('#free').classList.toggle('active',flag)
 $('canvas').style.touchAction=flag?'none':'pan-y'
}
function go(i){
 free(false);$('nav').classList.remove('open')
 if(sandbox&&i===0){exit(0);return}
 clearTimeout(settleTimer)
 closeMenu()
 i=gsap.utils.clamp(0,5,i)
 if(!sandbox){
   settled=target=i
   window.scrollTo({top:Math.round(ScrollTrigger.maxScroll(window)*i/5),behavior:"instant"})
   trigger.update()
 }
 fly(i)
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-go]')
 if(b){if(+b.dataset.go===3)setLab(false);go(+b.dataset.go)}
})
$('#menu').onclick=()=>$('nav').classList.toggle('open')
all('.launch').forEach(b=>b.onclick=()=>{
 clearTimeout(settleTimer);sandbox=true;document.body.classList.add('console');document.body.style.overflow='hidden'
 $('#sandbox').hidden=false;go(1)
})
function exit(destination=Math.round(target)){
 if(!sandbox)return
 sandbox=false;document.body.classList.remove('console');document.body.style.overflow=''
 $('#sandbox').hidden=true;go(destination)
}
$('#exit').onclick=()=>exit()
addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented)exit()})
addEventListener('pointermove',e=>{scene.px=e.clientX/innerWidth-.5;scene.py=e.clientY/innerHeight-.5})
$('#free').onclick=()=>free(!scene.free)
let speed=1
$('#speed').onclick=()=>{
 speed=speed===1?3:speed===3?10:1;put('#speed',speed+'×')
 if(scene.speed)scene.speed=speed
}
$('#pause').onclick=()=>{scene.speed=scene.speed?0:speed;put('#pause',scene.speed?'Ⅱ':'▶')}
function tick(){
 const time=new Date().toISOString()
 put('#clock',time.slice(11,19)+' UTC');put('#utc',time.slice(0,10)+' / '+time.slice(11,19)+' UTC')
}
tick();setInterval(tick,1000)
let coords=city['Black Sea'],result=null,chatId=0
function select(id,update=true){
 object=mission.orbital.items.find(o=>o.id===id)||mission.orbital.items[0]
 if(!object)return
 const {name,km,d,v,pha,day,el}=object
 $('#objects').value=object.id
 scene.select(object)
 put('#labObject',name+' · '+day+' flyby · hypothetical impact')
 syncMenus()
 put('#tagName',name);put('#tagDist',fmt(km/384400,2)+' LD')
 grid('#radar',{'Miss distance':fmt(km/384400,2)+' LD','Distance':fmt(km,0)+' km','Speed':fmt(v,2)+' km/s','Mean diameter':fmt(d)+' m','Approach':day,'NASA class':pha?'PHA':'Non-PHA'})
 put('#classification',(pha?'Potentially hazardous classification does not predict an impact. ':'')+(el?'JPL orbit · a '+fmt(el[0],3)+' AU / e '+fmt(el[1],3)+' / i '+fmt(el[2],2)+'°':'JPL orbit unavailable')+' · sizes exaggerated')
 if(update){
   $('#diam').value=d;$('#vel').value=v
   simulate()
 }
}
$('#objects').onchange=e=>select(e.target.value)
function show(data,online){
 live=online
 mission=data
 const o=data.orbital,w=data.weather
 $('#date').value=data.start
 $('#objects').replaceChildren(...o.items.map(x=>{
   const option=new Option(x.name,x.id)
   option.dataset.detail=fmt(x.d,0)+' m · '+fmt(x.km/384400,2)+' LD'+(x.pha?' · PHA':'')
   return option
 }))
 scene.load(o.items,data.start)
 const kept=o.items.some(x=>x.id===object?.id)
 select(kept?object.id:o.priority,!kept)
 put('#status',online?'NASA · '+data.start.slice(5):'SNAPSHOT '+data.start.slice(5))
 gsap.to({n:0},{n:o.count,duration:.85,onUpdate(){put('#count',Math.round(this.targets()[0].n))}})
 put('#closest',fmt(o.items[0].km/384400,2))
 put('#flr',w.status.FLR?w.flares:'N/A')
 put('#kp',w.kp??'—')
 $('#bars').innerHTML=Array.from({length:9},(_,i)=>'<i class="'+(i<Math.round(w.kp)?'on':'')+'"></i>').join('')
 $('#spark').innerHTML='<polyline fill="none" stroke="#ff6045" points="'+o.items.map((x,i)=>i*75/Math.max(1,o.items.length-1)+','+(22-x.v*.4)).join(' ')+'"/>'
 $('#spark').ariaLabel='Selected object velocities'
 grid('#solar',{'Solar flares':w.status.FLR?w.flares:'Unavailable','Peak class':w.peak,'CME reports':w.status.CME?w.cme:'Unavailable','Peak storm Kp':w.kp??'—'})
 put('#solarNote',data.briefing.split('Peak flare ').at(-1).replace(/^\S+\. /,''))
 if(!$('#question').value&&$('#resetReport').hidden)report()
 $('#sources').innerHTML=Object.entries({NeoWs:o.ok,'JPL SBDB':o.items.every(x=>x.el),...w.status}).map(([k,v])=>'<div>'+k+'<b>'+(!v?'Unavailable':online?'Connected':'Archive')+'</b></div>').join('')
}
async function load(date=''){
 const id=++request
 put('#status','SYNCING')
 try{
  const data=await service('mission'+(date?'?start='+date:''))
  if(id!==request)return
  if(!data.orbital.items.length)throw Error()
  show(data,true)
 }catch{
  if(id===request){$('#date').value=mission.start;put('#status','CACHED '+mission.start.slice(5));put('#classification','Week unavailable. Showing saved data from '+mission.start);live=false}
 }
}
$('#date').onchange=e=>load(e.target.value)
function setLab(flag){
 search.close()
 free(false)
 scene.traffic=flag
 $('#physics').hidden=flag;$('#traffic').hidden=!flag
 $('#sat').classList.toggle('active',flag);$('#lab').classList.toggle('active',!flag)
 if(flag)traffic()
 else {scene.center(coords);simulate()}
}
$('#trafficBtn').onclick=()=>{setLab(true);go(3)}
$('#sat').onclick=()=>setLab(true)
$('#lab').onclick=()=>setLab(false)
async function traffic(){
 const [lat,lon]=city[$('#city').value]
 scene.center([lat,lon])
 put('#passes','Propagating satellite tracks…')
 try{
  const {points,closest,passes}=await service('traffic?lat='+lat+'&lon='+lon)
  if(!points.length)throw Error()
  scene.setTraffic(points)
  const iss=points.find(x=>x.name.startsWith('ISS '))
  put('#passes',points.length+' objects · '+(iss?'ISS '+fmt(iss.lat)+'°, '+fmt(iss.lon)+'° at '+fmt(iss.h)+' km':'ISS unavailable')+
   (closest?'\nNearest sampled ISS separation in 90 min · '+closest.name+' / '+fmt(closest.km)+' km at +'+closest.minutes+' min.':'')+
   '\nPass peaks (UTC) · ★ potentially visible\n'+passes.map(x=>(x.visible?'★ ':'')+x.utc.slice(5,16).replace('T',' ')+' / '+x.alt+'°').join('\n'))
 }catch{scene.setTraffic([]);put('#passes','CelesTrak unavailable. Retry later.')}
}
$('#city').onchange=$('#refresh').onclick=traffic
const search=placeSearch(service,place=>{
 free(false)
 placePoint([place.lat,place.lon],true,'Custom point',place.label)
})
let siteLabel=''
function placePoint(loc,center=true,preset='Custom point',label=''){
 siteLabel=label
 search.reset(label)
 coords=loc.map(n=>Number(n.toFixed(5)))
 $('#lat').value=coords[0]
 $('#lon').value=coords[1]
 $('#place').value=preset
 $('#surface').value=(preset==='Custom point'?scene.waterAt(coords):['Black Sea','Pacific'].includes(preset))?'Water':'Land'
 syncMenus()
 if(center)scene.center(coords)
 simulate()
}
scene.onPick=(loc,open)=>{
 if(open){setLab(false);go(3)}
 placePoint(loc,open)
}
$('#place').onchange=e=>placePoint(city[e.target.value]||coords,true,e.target.value)
$('#surface').onchange=simulate
function readCoords(){
 for(const field of [$('#lat'),$('#lon')])if(!field.reportValidity())return false
 const loc=[$('#lat').valueAsNumber,$('#lon').valueAsNumber]
 if(loc.some((v,i)=>v!==coords[i]))placePoint(loc)
 else scene.center(coords)
 return true
}
$('#locate').onclick=readCoords
for(const input of [$('#lat'),$('#lon')]){
 input.onchange=readCoords
 input.onkeydown=e=>{if(e.key==='Enter')readCoords()}
}
async function simulate(){
 const id=++sim
 const [d,v,angle]=['#diam','#vel','#ang'].map(s=>$(s).value)
 all('output').forEach((el,i)=>el.value=[fmt(d,2)+' m',fmt(v,2)+' km/s',angle+'°'][i])
 const water=$('#surface').value==='Water'
 result=null
 scene.strike(coords,null)
 try{
 const r=await service('impact?'+new URLSearchParams({d,v,angle,water}))
 if(id!==sim)return
 result=r
 scene.strike(coords,r)
 if(tab===4&&$('#resetReport').hidden)report()
 grid('#results',{'Energy · TNT':fmt(r.mt,3)+' Mt',[water?'Wave at 100 km':'Crater width']:fmt(water?r.wave:r.crater,2)+(water?' m':' km'),'Shock radius':fmt(r.shock,2)+' km','Seismic proxy':'M '+fmt(r.magnitude)})
 put('#notes','≈ '+fmt(r.tunguska,3)+' × Tunguska. Amber ring = estimated shock radius.'+(water?'':' Red = crater.')+' Animation time is illustrative. No atmospheric breakup or terrain model.')
 }catch{if(id!==sim)return;put('#notes','Physics server unavailable.');put('#results','')}
}
$('#simulate').onclick=()=>{select(object.id);setLab(false);go(3)}
all('input[type=range]').forEach(s=>s.oninput=simulate)
$('#run').onclick=()=>{if(readCoords())simulate()}
function report(){
 if(!mission||!object)return
 const o=mission.orbital,w=mission.weather,near=o.items[0]
 const end=new Date(Date.parse(mission.start)+6*86400000).toISOString().slice(0,10)
 const rows=[
 [(live?'NASA':'Archive')+' · '+mission.start+' — '+end,
 o.count+' flybys, '+o.pha+' classified as potentially hazardous. The closest, '+near.name+', passes at '+fmt(near.km/384400,2)+' times the Earth–Moon distance.'],
 [object.name+' · '+object.day,
 'Estimated diameter '+fmt(object.d)+' m. Its flyby at '+fmt(object.v,2)+' km/s misses Earth by '+fmt(object.km,0)+' km. '+(object.pha?'The PHA label describes size and orbital proximity. ':'')+'This passage is not a predicted impact.'],
 ['Impact exercise · '+(siteLabel?siteLabel+' · ':'')+coords.join('°, ')+'°',
 fmt($('#diam').value,2)+' m at '+fmt($('#vel').value,2)+' km/s, '+$('#ang').value+'° over '+$('#surface').value.toLowerCase()+'. '+
 (result?'Energy ≈ '+fmt(result.mt,3)+' Mt TNT, about '+fmt(result.tunguska,2)+' Tunguska events. '+(result.wave!=null?'Wave estimate at 100 km ≈ '+fmt(result.wave,2)+' m.':'Crater width ≈ '+fmt(result.crater,2)+' km.')+' Simplified model. Terrain and atmospheric breakup are excluded.':'Waiting for the physics service.')],
 ['Space weather',
 (w.status.FLR?w.flares+' flares'+(w.flares?' (peak '+w.peak+')':''):'Flare data unavailable')+' · '+(w.status.CME?w.cme+' coronal mass ejections. ':'CME data unavailable. ')+
 (w.kp?'Peak storm Kp '+w.kp+'. '+(w.kp>=5?'GPS accuracy can drop during storm intervals. Aurora may extend farther from the poles.':'No strong storm indicated at that peak.'):'No storm peak reported. ')+
 ' Weekly data cannot confirm a current GPS outage.']
 ]
 const brief=$('#brief')
 brief.replaceChildren(...rows.map(([title,body])=>{
   const block=document.createElement('div'),label=document.createElement('strong')
   label.textContent=title
   block.append(label,document.createTextNode(body))
   return block
 }))
 brief.scrollTop=0
 $('#resetReport').hidden=$('#command').hidden=true
 put('#expand','Full report ↗')
}
$('#expand').onclick=()=>{
 const reader=$('#reader')
 put('#reportTitle',$('#resetReport').hidden?'Mission report':'AI Commander')
 $('article').replaceChildren(...Array.from($('#brief').childNodes,n=>n.cloneNode(true)))
 reader.showModal()
 reader.scrollTop=0
}
$('#dismiss').onclick=()=>$('#reader').close()
$('#resetReport').onclick=()=>{chatId++;report()}
$('#question').onkeydown=e=>{
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit()}
}
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
if(!Speech)$('#mic').hidden=true
else $('#mic').onclick=()=>{
 const input=new Speech()
 input.lang=navigator.language
 input.onresult=e=>$('#question').value=e.results[0][0].transcript
 input.onend=()=>put('#mic','◉')
 input.onerror=()=>$('#question').placeholder='Voice unavailable · type instead'
 put('#mic','…');input.start()
}
$('form').onsubmit=async e=>{
 e.preventDefault()
 const text=$('#question').value.trim()
 if(!text)return
 const id=++chatId
 $('#question').value=''
 put('#brief','Analyzing reports…')
 put('#expand','Expand answer ↗')
 $('#command').hidden=true
 $('#resetReport').hidden=false
 try{
 const scenario={lat:coords[0],lon:coords[1],water:$('#surface').value==='Water',d:+$('#diam').value,v:+$('#vel').value,angle:+$('#ang').value}
 const c=await service('chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,start:mission.start,target:object.id,scenario})})
 if(id!==chatId)return
 const page={weather:2,impact:3,traffic:3,radar:1}[c.action]
 if(c.target!==object.id)select(c.target)
 if(c.action==='impact'){
   if(c.angle)$('#ang').value=c.angle
   if(c.location&&city[c.location])placePoint(city[c.location],true,c.location)
   else simulate()
 }
 put('#brief',c.reply)
 $('#brief').scrollTop=0
 put('#command','Open '+c.action+' ↗');$('#command').hidden=false
 $('#command').onclick=()=>{if(page===3)setLab(c.action==='traffic');go(page)}
 }catch{if(id!==chatId)return;put('#brief','Commander unavailable. '+mission.briefing)}
}
setupMenus()
free(false);placePoint(coords,true,'Black Sea');show(snapshot,false);setLab(false);render();load()
setInterval(()=>load(mission.start),1800000)
gsap.from('header,footer,section:first-of-type > *',{opacity:0,duration:.65,stagger:.055})
if(import.meta.hot)import.meta.hot.dispose(()=>{scene.dispose();flight?.kill();gsap.ticker.remove(followScroll);trigger.kill()})
