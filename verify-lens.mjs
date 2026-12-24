import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
mkdirSync('checks',{recursive:true})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
try{
for(const width of [1280,390]){
 const p=await browser.newPage({viewport:{width,height:width===390?844:720},hasTouch:width===390})
 p.setDefaultTimeout(10000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error'&&errors.length<3){console.log(m.text().slice(0,750));errors.push(m.text())}})
 await p.goto('http://127.0.0.1:5187')
 if(width===390)await p.locator('#menu').click()
 await p.locator('nav [data-go="3"]').click()
 await p.locator('#globe').waitFor()
 const snap=async label=>{await p.waitForTimeout(950);await p.screenshot({path:'checks/'+label+width+'.jpg',quality:90})}
 if(width===1280){
   await p.locator('#lat').fill('90')
   await p.locator('#locate').click()
   await snap('pole')
   await p.locator('#lat').fill('68')
   await p.locator('#lon').fill('110')
   await p.locator('#locate').click()
   assert.equal(await p.locator('#surface').inputValue(),'Land')
 }
 const q=p.locator('#placeQuery')
 await q.fill('Chicago')
 await q.press('Enter')
 await p.waitForFunction(()=>document.getElementById('lat').value==='41.85003')
 await snap('wide')
 await p.locator('#fitImpact').click()
 await p.waitForFunction(()=>document.querySelector('#layer').textContent.includes('Sentinel'),null,{timeout:20000})
 await snap('detail')
 const g=await p.locator('#globe').boundingBox()
 const x=g.x+g.width*.5,y=g.y+g.height*.5
 console.log(width,await p.locator('#magnification').innerText())
 await p.mouse.click(x,y)
 await p.waitForTimeout(550)
 console.log('center',await p.locator('#lat').inputValue(),await p.locator('#lon').inputValue())
 assert(Math.abs(Number(await p.locator('#lat').inputValue())-41.85)<.04)
 const before=parseFloat(await p.locator('#magnification').textContent())
 if(width===1280){
   await p.mouse.move(x,y)
   await p.mouse.wheel(0,-135)
 }else{
   const cdp=await p.context().newCDPSession(p)
   const touch=(type,d)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:d?[{x:x-d,y,id:1},{x:x+d,y,id:2}]:[]})
   await touch('touchStart',24)
   await touch('touchMove',46)
   await touch('touchEnd',0)
 }
 await p.waitForTimeout(850)
 assert(parseFloat(await p.locator('#magnification').textContent())>before)
 await p.locator('#resetZoom').click()
 await p.waitForTimeout(950)
 assert.equal(await p.locator('#magnification').innerText(),'1×')
 assert.deepEqual(errors,[])
 await p.close()
}
}finally{await browser.close()}
