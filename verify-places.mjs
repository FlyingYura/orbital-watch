import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
mkdirSync('checks',{recursive:true})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
try{
for(const width of [1280,390]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:720},hasTouch:width===390})
 page.setDefaultTimeout(6500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:5187')
 if(width===390)await page.locator('#menu').click()
 await page.locator('nav [data-go="3"]').click()
 await page.locator('#globe').waitFor()
 await page.waitForTimeout(600)
 const input=page.locator('#placeQuery')
 await input.fill('chicago')
 await page.getByRole('option',{name:/Chicago, Illinois/}).waitFor()
 await page.waitForTimeout(300)
 await page.screenshot({path:'checks/search-'+width+'.jpg'})
 if(width===390)await page.getByRole('option',{name:/Chicago, Illinois/}).tap()
 else await input.press('Enter')
 await page.waitForFunction(()=>document.querySelector('#lat').value==='41.85003')
 assert.equal(await page.locator('#lon').inputValue(),'-87.65005')
 await page.getByText('Crater width').waitFor()
 await page.waitForTimeout(800)
 await page.screenshot({path:'checks/chicago-'+width+'.jpg'})
 await input.fill('Київ')
 await input.press('Enter')
 await page.waitForFunction(()=>document.querySelector('#lat').value==='50.45466')
 await input.fill('no-such-place-qxxcczz')
 await page.getByText(/No matching city/).waitFor()
 await input.press('Escape')
 assert.equal(await page.locator('#lat').inputValue(),'50.45466')
 await page.locator('#physics .reportLink').click()
 await page.locator('#expand').click()
 assert.match(await page.locator('#reader article').innerText(),/Kyiv/)
 assert.deepEqual(errors,[])
 console.log('OK',width)
 await page.close()
}
}finally{await browser.close()}
