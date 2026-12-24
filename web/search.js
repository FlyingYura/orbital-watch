export function placeSearch(service, onChoose){
 const input=document.querySelector('#placeQuery')
 const panel=document.querySelector('#placeMatches')
 const list=document.querySelector('#cityList')
 const status=document.querySelector('#lookupStatus')
 const online=document.querySelector('#onlineSearch')
 const find=document.querySelector('#findCity')
 let timer, generation=0, matches=[], current=-1, selected=''

 function close(){
   clearTimeout(timer)
   generation++
   matches=[]
   current=-1
   input.setAttribute('aria-expanded','false')
   input.removeAttribute('aria-activedescendant')
   if(panel.matches(':popover-open'))panel.hidePopover()
 }
 function reset(label){
   close()
   selected=label
   input.value=label
   input.title=label
 }
 function position(){
   if(!panel.matches(':popover-open'))return
   const r=input.parentElement.getBoundingClientRect()
   const viewport=window.visualViewport
   const top=viewport?.offsetTop||0
   const bottom=top+(viewport?.height||innerHeight)
   const above=bottom-r.bottom<245&&r.top-top>bottom-r.bottom
   const height=Math.max(100,Math.min(345,(above?r.top-top:bottom-r.bottom)-14))
   Object.assign(panel.style,{width:r.width+'px',left:r.left+'px',maxHeight:height+'px'})
   panel.style.top=(above?r.top-panel.offsetHeight-5:r.bottom+5)+'px'
 }
 function show(message){
   status.textContent=message
   status.hidden=!message
   if(!panel.matches(':popover-open'))panel.showPopover()
   input.setAttribute('aria-expanded','true')
   position()
 }
 function choose(index){
   const place=matches[index]
   if(!place)return
   onChoose(place)
   input.blur()
 }
 function highlight(index){
   current=index
   for(const [i,button] of [...list.children].entries())button.setAttribute('aria-selected',i===index)
   const item=list.children[index]
   if(item){
     input.setAttribute('aria-activedescendant',item.id)
     item.scrollIntoView({block:'nearest'})
   }
 }
 async function lookup(submit=false,remote=false){
   const q=input.value.trim()
   close()
   if(!q){input.focus();return}
   const request=generation
   list.replaceChildren()
   online.hidden=remote||q.length<2
   show(remote?'Searching OpenStreetMap…':'Searching cities…')
   try{
     const data=remote?await service('places/online',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q})})
                      :await service('places?'+new URLSearchParams({q}))
     if(request!==generation)return
     matches=data
     if((submit||remote&&matches.length===1)&&matches.length){choose(0);return}
     if(!matches.length){
       show(remote?'No matches. Try another name or coordinates.':'No matching city. Try a different spelling or search online.')
       return
     }
     matches.forEach(({label,lat,lon},i)=>{
       const button=document.createElement('button')
       button.type='button'
       button.id='match-'+i
       button.setAttribute('role','option')
       button.setAttribute('aria-selected','false')
       button.textContent=label
       const detail=document.createElement('small')
       detail.textContent=lat.toFixed(2)+'°, '+lon.toFixed(2)+'°'
       button.append(detail)
       button.onclick=()=>choose(i)
       list.append(button)
     })
     show('')
   }catch{
     if(request===generation)show(remote?'Online search unavailable. Try a city or coordinates.':'City search unavailable. Try coordinates or search online.')
   }
 }
 function submit(){
   if(matches.length)choose(Math.max(current,0))
   else lookup(true)
 }
 input.onfocus=()=>{if(input.value===selected)input.select()}
 input.oninput=()=>{
   close()
   if(input.value.trim().length>=2)timer=setTimeout(()=>lookup(),170)
 }
 input.onkeydown=e=>{
   if(e.isComposing)return
   if(e.key==='Escape'){
     e.preventDefault()
     reset(selected)
     input.blur()
   }else if(e.key==='Enter'){
     e.preventDefault()
     submit()
   }else if(matches.length&&['ArrowUp','ArrowDown'].includes(e.key)){
     e.preventDefault()
     highlight(e.key==='ArrowDown'?(current+1)%matches.length:current<=0?matches.length-1:current-1)
   }
 }
 find.onclick=submit
 online.onclick=()=>lookup(false,true)
 function outside(e){
   if(!panel.contains(e.target)&&!input.parentElement.contains(e.target)){
     if(input.value!==selected)input.value=selected
     close()
   }
 }
 document.addEventListener('pointerdown',outside)
 document.addEventListener('focusin',outside)
 window.addEventListener('resize',position)
 window.visualViewport?.addEventListener('resize',position)
 input.closest('section').addEventListener('scroll',position)
 return {close,reset}
}
