import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
mkdirSync('checks',{recursive:true})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader','--enable-webgl']})
try{
const page=await browser.newPage()
const errors=[]
page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(m.text());if(m.type()==='error')errors.push(m.text())})
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
for(const [width,height] of [[1440,900],[1280,720],[820,1180],[390,844]]){
 await page.setViewportSize({width,height})
 await page.goto('http://127.0.0.1:5187/')
 await page.waitForTimeout(2500)
 if(width===1440){
  await page.evaluate(()=>{
   window.seen=new Set()
   function record(){
    document.querySelectorAll('section').forEach((s,i)=>{
     if(getComputedStyle(s).visibility==='visible' && Number(getComputedStyle(s).opacity)>.05)window.seen.add(i)
    })
    requestAnimationFrame(record)
   }
   record()
  })
  for(const dest of [4,0]){
   await page.locator('nav [data-go="'+dest+'"]').click()
   await page.waitForTimeout(1400)
   const states=await page.evaluate(()=>[...window.seen])
   console.log('Direct navigation',dest,states)
   if(states.some(i=>i!==0&&i!==4)||!states.includes(dest))throw Error('Unexpected scene')
   await page.locator('nav [data-go="'+dest+'"].active').waitFor({timeout:1500})
  }
  await page.mouse.wheel(0,110)
  await page.waitForTimeout(1800)
  await page.locator('nav [data-go="1"].active').waitFor({timeout:1500})
 }
 for(let i=0;i<6;i++){
  await page.evaluate(k=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*k/5),i)
  await page.waitForTimeout(1550)
  await page.screenshot({path:'checks/'+width+'-'+i+'.jpg',quality:86})
  const check=await page.evaluate(index=>{
   const s=document.querySelectorAll('section')[index],rect=s.getBoundingClientRect()
   return {active:!s.inert&&Number(getComputedStyle(s).opacity)>.9,top:rect.top,bottom:rect.bottom,footer:document.querySelector('footer').getBoundingClientRect().top,overflow:s.scrollWidth-s.clientWidth}
  },i)
  console.log(width,i,check)
  if(!check.active||check.bottom>check.footer+1||check.top<60)errors.push('Layout '+width+' / '+i)
  if(errors.length)throw Error(errors[0])
 }
 if(width===1280){
  // Interrupt an in-progress flight from the final scroll position.
  await page.locator('nav [data-go="1"]').click()
  await page.waitForTimeout(120)
  await page.locator('nav [data-go="3"]').click()
  await page.waitForTimeout(1450)
  await page.locator('#globe').waitFor({timeout:2500})
  const globe=await page.locator('#globe').boundingBox()
  const x=globe.x+globe.width/2,y=globe.y+globe.height/2
  const coords=()=>page.evaluate(()=>['lat','lon'].map(id=>document.getElementById(id).value).join(','))
  const initial=await coords()
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+140,y-80,{steps:7})
  await page.mouse.up()
  await page.waitForTimeout(400)
  if(await coords()!==initial)throw Error('Drag changed impact')
  await page.mouse.click(x,y)
  await page.waitForTimeout(500)
  console.log('Picked',initial,await coords())
  if(await coords()===initial)throw Error('Globe selection failed')
  await page.screenshot({path:'checks/picked.jpg'})
  await page.locator('.reportLink').first().click()
  await page.waitForTimeout(1200)
  const selected=await coords()
  if(!(await page.locator('#brief').innerText()).includes(selected.split(',')[0]))throw Error('Stale impact report')
  await page.locator('#expand').click()
  await page.locator('#reader[open]').waitFor()
  await page.locator('#dismiss').click()
  if(await page.locator('#question').getAttribute('autocomplete')!=='off')throw Error('Autocomplete enabled')
  await page.locator('nav [data-go="1"]').click()
  await page.waitForTimeout(1200)
  await page.locator('#objects + .picker').click()
  await page.waitForTimeout(400)
  await page.screenshot({path:'checks/picker.jpg'})
  await page.getByRole('option').first().click()
 }
 if(width===390){
  await page.locator('#menu').click()
  await page.locator('nav [data-go="3"]').click()
  await page.locator('#globe').waitFor({timeout:4000})
  await page.locator('#lat').fill('-18.55')
  await page.locator('#lon').fill('130.25')
  await page.locator('#locate').click()
  await page.waitForTimeout(500)
  await page.screenshot({path:'checks/coordinates.jpg'})
  if(await page.locator('#surface').inputValue()!=='Land')throw Error('Australia classified as water')
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
  await page.waitForTimeout(1600)
 }
}
await page.locator('section .launch').click()
await page.waitForTimeout(1350)
await page.locator('#simulate').click()
await page.waitForTimeout(1200)
await page.locator('#place + .picker').click()
await page.getByRole('option',{name:'New York'}).click()
await page.locator('#run').click()
await page.getByText('Crater width').waitFor()
await page.locator('#trafficBtn').click()
await page.waitForTimeout(2200)
await page.screenshot({path:'checks/traffic.jpg'})
if(errors.length)throw Error(errors[0])
}finally{await browser.close()}
