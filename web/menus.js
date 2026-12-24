const triggers=new Map()
let open,box
export function syncMenus(){
 for(const [select,button] of triggers){
   button.textContent=select.selectedOptions[0]?.textContent||'Choose…'
 }
}
export function closeMenu(){
 if(!open)return
 open.setAttribute('aria-expanded','false')
 box.remove()
 open=null
}
function show(select,button){
 const toggle=open===button
 closeMenu()
 if(toggle)return
 open=button
 button.setAttribute('aria-expanded','true')
 box=document.createElement('div')
 box.className='choices'
 box.setAttribute('role','listbox')
 box.setAttribute('aria-label',select.getAttribute('aria-label'))
 for(const option of select.options){
   const item=document.createElement('button')
   item.type='button'
   item.setAttribute('role','option')
   item.setAttribute('aria-selected',option.selected)
   item.textContent=option.text
   item.tabIndex=-1
   if(option.dataset.detail){
     const info=document.createElement('small')
     info.textContent=option.dataset.detail
     item.append(info)
   }
   item.onclick=()=>{
     select.value=option.value
     closeMenu()
     syncMenus()
     select.dispatchEvent(new Event('change',{bubbles:true}))
     button.focus({preventScroll:true})
   }
   box.append(item)
 }
 const r=button.getBoundingClientRect()
 const width=Math.min(innerWidth-28,Math.max(r.width,select.id==='objects'?315:176))
 const above=innerHeight-r.bottom<235&&r.top>innerHeight-r.bottom
 Object.assign(box.style,{width:width+'px',left:Math.min(r.left,innerWidth-width-14)+'px',
   maxHeight:Math.min(320,(above?r.top:innerHeight-r.bottom)-18)+'px',
   [above?'bottom':'top']:(above?innerHeight-r.top:r.bottom)+6+'px'})
 document.body.append(box)
 const items=[...box.children]
 function focus(i){
   items[i]?.focus({preventScroll:true})
   const item=items[i]
   if(item)box.scrollTop=item.offsetTop-box.clientHeight/2+item.clientHeight/2
 }
 focus(select.selectedIndex)
 box.onkeydown=e=>{
   const index=items.indexOf(document.activeElement)
   const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[e.key]
   if(next!==undefined){e.preventDefault();focus(next)}
   if(e.key==='Escape'||e.key==='Tab'){
     if(e.key==='Escape')e.preventDefault()
     closeMenu()
     button.focus({preventScroll:true})
   }
 }
}
export function setupMenus(){
 for(const select of document.querySelectorAll('select')){
   const button=document.createElement('button')
   button.type='button'
   button.className='picker'
   button.setAttribute('aria-label',select.getAttribute('aria-label'))
   button.setAttribute('aria-haspopup','listbox')
   button.setAttribute('aria-expanded','false')
   button.onclick=()=>show(select,button)
   button.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();show(select,button)}}
   select.hidden=true
   select.after(button)
   triggers.set(select,button)
 }
 syncMenus()
 document.addEventListener('pointerdown',e=>{
   if(open&&!box.contains(e.target)&&!open.contains(e.target))closeMenu()
 })
 addEventListener('resize',closeMenu)
 document.addEventListener('scroll',e=>{if(open&&e.target!==box)closeMenu()},true)
}
