export function bindNamePicker(root,names){
  const list=root.querySelector('#planNames')
  const all=[...new Set(names.filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
  const table=root.querySelector('tbody')
  let field,active=-1
  function close(){
    if(list.matches(':popover-open')) list.hidePopover()
    field?.setAttribute('aria-expanded','false')
    field?.removeAttribute('aria-activedescendant')
    active=-1
    field=null
  }
  function place(){
    if(!field?.isConnected) return close()
    const rect=field.getBoundingClientRect()
    const bounds=table.parentElement.parentElement.getBoundingClientRect()
    if(rect.bottom<Math.max(0,bounds.top)||rect.top>Math.min(innerHeight,bounds.bottom)) return close()
    const above=rect.top-10,below=innerHeight-rect.bottom-10
    const up=below<240 && above>below
    list.style.maxHeight=Math.min(300,Math.max(0,up?above:below))+'px'
    list.style.left=Math.max(6,Math.min(rect.left,innerWidth-list.offsetWidth-6))+'px'
    list.style.top=(up?rect.top-list.offsetHeight-4:rect.bottom+4)+'px'
  }
  function show(input,filter=''){
    if(input.disabled || input.readOnly) return
    field=input
    active=-1
    field.removeAttribute('aria-activedescendant')
    const needle=filter.trim().toLowerCase()
    const options=all.filter(name=>name.toLowerCase().includes(needle))
    if(!options.length) return close()
    list.replaceChildren(...options.map((name,i)=>{
      const option=document.createElement('div')
      option.id='planName-'+i
      option.setAttribute('role','option')
      option.textContent=name
      return option
    }))
    if(!list.matches(':popover-open')) list.showPopover()
    field.setAttribute('aria-expanded','true')
    list.scrollTop=0
    place()
  }
  function choose(option){
    if(!field||!option) return
    const input=field
    close()
    input.value=option.textContent
    input.dispatchEvent(new Event('input',{bubbles:true}))
    close()
    input.closest('.assign').nextElementSibling.querySelectorAll('input')[input.dataset.slot]?.focus()
  }
  table.addEventListener('focusin',e=>{if(e.target.dataset.field==='name') show(e.target)})
  table.addEventListener('click',e=>{if(e.target.dataset.field==='name'&&!field) show(e.target)})
  table.addEventListener('input',e=>{
    if(e.target.dataset.field==='name' && document.activeElement===e.target) show(e.target,e.target.value)
  })
  table.addEventListener('focusout',e=>{if(e.target===field) close()})
  list.addEventListener('mousedown',e=>e.preventDefault())
  list.addEventListener('click',e=>choose(e.target.closest('[role=option]')))
  table.addEventListener('keydown',e=>{
    if(e.target.dataset.field!=='name'||e.isComposing) return
    if(!field && ['ArrowDown','ArrowUp'].includes(e.key)) show(e.target)
    if(!field) return
    const last=list.children.length-1
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='Enter' && active>=0){e.preventDefault();choose(list.children[active]);return}
    const next={ArrowDown:active+1,ArrowUp:active<0?last:active-1,PageDown:active+7,PageUp:active-7,Home:0,End:last}[e.key]
    if(typeof next!=='number') return
    e.preventDefault()
    list.children[active]?.removeAttribute('aria-selected')
    active=Math.max(0,Math.min(last,next))
    const option=list.children[active]
    option.setAttribute('aria-selected','true')
    field.setAttribute('aria-activedescendant',option.id)
    option.scrollIntoView({block:'nearest'})
  })
  root.querySelector('.table-scroll').addEventListener('scroll',()=>{if(field) place()})
  const resize=new ResizeObserver(()=>{if(field) place()})
  resize.observe(root)
  list.addEventListener('toggle',()=>{
    if(list.matches(':popover-open')){
      const controller=new AbortController()
      window.addEventListener('scroll',place,{signal:controller.signal})
      window.addEventListener('resize',close,{signal:controller.signal})
      list.addEventListener('beforetoggle',()=>controller.abort(),{once:true})
    }
  })
}
