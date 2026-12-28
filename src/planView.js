import {bindNamePicker} from './namePicker.js'
import {assignmentKey,processActuals} from './planMatch.js'
import {time} from './clock.js'
import {started,deviceMinute,siteMinute} from '../electron/shiftTime.mjs'
import {planExcel} from './planExcel.js'
import {decimalText,validDecimal,calculate,newPlan,savePlan,training,verifyPlanPin} from './plan.js'
import {workforce} from './agencies.js'
import {isProduction} from './exclusions.js'
import customers from './customers.json'
import {online} from './online.js'

let date, shift, escape
const drafts=new WeakMap()
const labels={process:'Process',sub:'Sub-Process',unit:'Unit',uph:'UPH',volume:'Volume',hours:'Hours',actual:'Actual',gap:'Gap',associates:'Associates',sos:'SoS',eos:'EoS',notes:'Notes',siteNotes:'Notes (By Site)',admin:'Admin Notes'}
export function planShifts(state) {
  return [...new Set(['Day','Swing','Night',...state.planningDays.filter(p=>p.planVersion).map(p=>p.shift)])]
}

export function planView(state,html) {
  escape=html
  const site=state.settings.selectedSite
  date ||= (online ? siteMinute(site) : deviceMinute()).slice(0,10)
  shift=state.settings.selectedShift==='All' ? shift || 'Day' : state.settings.selectedShift
  const shifts=planShifts(state)
  if(!shifts.includes(shift)) shifts.push(shift)
  const history=state.planningDays.filter(p=>p.site===site && p.planVersion).sort((a,b)=>b.date.localeCompare(a.date))
  return `<div id="planner">
    <div class="page-title"><div><p>${escape(site)} · OPERATIONS</p><h1>Shift Plan</h1>
    <span>Save before the start time ${online ? 'at this site' : 'on this device'}. The entire plan locks when the shift starts. Grey standards require a supervisor PIN. EoS comes from clock reports. +1 means next day.</span></div>
    </div>
    <article class="panel">
      <div class="plan-bar">
        <label>Date <input type="date" id="planDate" value="${escape(date)}" required></label>
        <label>Shift <select id="planShift">${shifts.map(v=>`<option ${v===shift?'selected':''}>${escape(v)}</option>`).join('')}<option value="+">Other shift…</option></select></label>
        <label>Start (device time) <input type="time" id="planStart" required></label>
        <select id="planHistory" aria-label="Saved plans"><option value="">Saved plans (${history.length})</option>${history.map(p=>`<option>${escape(p.date+' '+p.shift)}</option>`).join('')}</select>
        <button class="secondary" id="openEntry">Enter values</button>
        <button class="secondary" id="unlock">Unlock standards</button>
        <button class="primary" id="savePlan">Save plan</button>
        <button class="secondary" id="exportPlan">Export Excel</button>
        <small id="planStatus" role="status"></small>
      </div>
      <div class="plan-summary" aria-live="polite"></div>
      <div id="planNames" role="listbox" aria-label="Associates" popover="manual"></div>
      <div class="table-scroll"><table><thead><tr><th>Function</th>${Object.values(labels).map(v=>'<th>'+v+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
      <div class="plan-bar"><button class="secondary" data-add="Customer">+ Customer</button><button class="secondary" data-add="Special Tasks">+ Special task</button>
      <small>Hours = volume ÷ UPH · Gap = hours − actual · Total H/C = round(hours ÷ 8 × 1.2)</small></div>
    </article>
    <dialog><form><h2>Unlock standards</h2><p>Changes apply to this plan only.</p>
    <label>Supervisor PIN <input type="password" required autocomplete="off"></label><p role="alert"></p>
    <button type="button" class="secondary">Cancel</button> <button class="primary">Unlock</button></form></dialog>
    <dialog id="customShift"><form><h2>Other shift</h2>
      <label>Shift name <input required maxlength="30" placeholder="Weekend"></label>
      <p role="alert"></p><button type="button" class="secondary">Cancel</button> <button class="primary">Use shift</button>
    </form></dialog>
    <dialog id="planEntry"><form>
      <h2>Enter volume and actual hours</h2>
      <label>Process <select></select></label>
      <label>Volume <input type="text" inputmode="decimal" autocomplete="off" name="volume"></label>
      <label>Actual hours <input type="text" inputmode="decimal" autocomplete="off" name="actual"></label>
      <p role="alert"></p>
      <p>Apply changes to the draft, then choose Save plan.</p>
      <button type="button" class="secondary">Cancel</button>
      <button class="secondary" value="next">Apply &amp; next</button>
      <button class="primary" value="done">Apply</button>
    </form></dialog>

  </div>`
}

export function bindPlan(state,persist,render,toast) {
  const root=document.querySelector('#planner')
  const find=s=>root.querySelector(s)
  const site=state.settings.selectedSite
  const key=[site,date,shift].join('|')
  if(!drafts.has(state)) drafts.set(state,new Map())
  const cache=drafts.get(state)
  const existing=state.planningDays.find(p=>[p.site,p.date,p.shift].join('|')===key)
  if(started(existing,new Date(),online)) cache.delete(key)
  const rows=cache.get(key)?.rows || (existing?.planVersion ? structuredClone(existing.tasks) : newPlan())
  // Empty editors are temporary. Keep partially entered names and start times.
  for(const row of rows){
    if(row.assignments) row.assignments=row.assignments.filter(a=>a.name?.trim() || a.sos)
  }
  let unlocked=false
  const status=find('#planStatus')
  status.textContent=cache.has(key)?'Unsaved changes':existing?.planVersion?'Saved':existing?'Historical plan on file':'New plan'
  const start=find('#planStart')
  const saved=existing?.planVersion ? existing : null
  start.value=cache.get(key)?.startTime || saved?.startTime || ''
  const startedAlready=()=>started(saved,new Date(),online)
  function freeze(){
    cache.delete(key)
    root.querySelectorAll('tbody input, tbody select, tbody button, [data-add], #openEntry, #unlock, #savePlan, #planStart').forEach(el=>el.disabled=true)
    status.textContent='Locked · shift started'
    find('#exportPlan').disabled=false
    find('dialog[open]')?.close()
  }
  start.oninput=()=>dirty()
  function updateExport(){
    find('#exportPlan').disabled=!saved || cache.has(key)
    find('#exportPlan').title=find('#exportPlan').disabled?'Save changes before exporting':'Download saved plan'
  }
  find('#exportPlan').onclick=()=>{
    if(!saved || cache.has(key)) return
    try{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([planExcel(saved,work.ends)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
      link.download=[site,date,shift,'Shift Plan'].join(' ')+'.xlsx'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    }catch(err){toast(err.message,'error')}
  }
  updateExport()
  if(saved && !startedAlready()){
    const timer=setInterval(()=>{
      if(!root.isConnected){clearInterval(timer);return}
      if(startedAlready()){
        clearInterval(timer)
        cache.delete(key)
        render()
      }
    },1000)
  }


  const dirty=()=>{cache.set(key,{rows,startTime:start.value});updateExport();status.textContent='Unsaved changes'}
  const tbody=find('tbody')
  const work=workforce(state)
  const names=[...(state.employees||[]),...work.roster,...work.attendance]
    .filter(p=>p.name && isProduction(p) && (!p.site || String(p.site).includes(site))).map(p=>p.name.trim())
  bindNamePicker(root,names)
  const actualRows=()=>processActuals({site,date,shift,tasks:rows},work.ends)
  function assignmentCells(r,i,k){
    const people=r.assignments||[]
    const isName=k==='associates'
    const items=people.map((person,j)=>{
      if(k==='eos'){
        const result=work.ends.get(assignmentKey({site,date,shift},person))
        const end=result?.end
        const text=end==null?'':time(end%1440)+(end>=1440?' +1':'')
        return '<div class="slot">'+(text||(!result?'—':''))+(result?.review?' Review':'')+'</div>'
      }
      const label=' row '+(i+1)+' associate '+(j+1)
      const attr='data-slot="'+j+'" aria-label="'+(isName?'Name':'SoS')+label+'"'
      return '<div class="slot">'+(isName?
        '<input '+attr+' data-field="name" role="combobox" aria-autocomplete="list" aria-controls="planNames" aria-expanded="false" autocomplete="off" required maxlength="100" placeholder="Name" value="'+escape(person.name)+'">':
        '<input '+attr+' data-field="sos" type="time" required value="'+escape(person.sos)+'"><button type="button" data-drop="'+j+'" aria-label="Remove'+label+'">×</button>')+'</div>'
    }).join('')
    const empty=people.some(a=>!a.name && !a.sos)
    return '<td class="assign">'+items+(isName?'<button type="button" data-assign="'+i+'" '+(empty?'hidden':'')+'>+ Associate</button>':'')+'</td>'
  }
  function draw(){
    tbody.innerHTML=rows.map((r,i)=>{
      const custom=['Customer','Special Tasks'].includes(r.group)
      const remove=custom && rows.filter(x=>x.group===r.group).length>1
      const fields=Object.keys(labels).map(k=>{
        if(k==='associates'||k==='sos'||k==='eos') return assignmentCells(r,i,k)
        const value=escape(r[k])
        if(k==='hours'||k==='gap') return `<td class="standard num" data-result="${k}"></td>`
        const attr=`data-key="${k}" aria-label="${labels[k]} row ${i+1}"`
        if(k==='process' && ['Customer','Training'].includes(r.group)){
          const options=r.group==='Training'?training:customers[site].map(c=>c.join(' · '))
          return `<td><select ${attr}><option value="">Choose ${r.group.toLowerCase()}…</option>${options.map(v=>`<option ${v===r.process?'selected':''}>${escape(v)}</option>`).join('')}</select></td>`
        }
        const standard=!custom && ['process','sub','unit','uph'].includes(k)
        const numeric=['volume','actual','uph'].includes(k)
        return `<td class="${standard?'standard':''}"><input ${attr} ${standard&&!unlocked?'readonly tabindex="-1"':''} ${numeric?'type="text" inputmode="decimal" autocomplete="off" spellcheck="false"':''} value="${value}"></td>`
      }).join('')
      return `<tr><td class="standard">${escape(r.group)} ${remove?'<button type="button" aria-label="Remove row" data-remove="'+i+'">×</button>':''}</td>${fields}</tr>`
    }).join('')
    find('#unlock').textContent=unlocked?'Lock standards':'Unlock standards'
    update()
  }
  function update(){
    const derived=actualRows()
    const result=calculate(derived)
    const notes=new Set()
    derived.forEach((task,i)=>{
      const cell=tbody.rows[i].querySelector('[data-key=actual]')
      const info=task.clockInfo
      if(info){
        cell.readOnly=true
        cell.value=info.minutes?task.actual.toFixed(2):info.pending?'Review':'—'
        cell.className='clock-actual'+(info.pending?' pending':'')
        cell.title='Clock hours after breaks'+(info.split?' · Shared equally':'')+(info.pending?' · Missing or unverified punches':'')+(info.duplicate?' · Duplicate ignored':'')
        notes.add('Clock hours after breaks')
        if(info.pending) notes.add('Amber rows exclude missing or unverified punches')
        if(info.split) notes.add('Shared time split equally')
        if(info.duplicate) notes.add('Duplicate assignments ignored')
      }else if(cell.readOnly){
        cell.value=task.actual??''
        cell.readOnly=false
        cell.className=''
        cell.title=''
      }
    })
    const fmt=n=>n==null || !Number.isFinite(n)?'—':n.toFixed(notes.size?2:1)
    result.lines.forEach((line,i)=>{
      for(const k of ['hours','gap']) tbody.rows[i].querySelector('[data-result="'+k+'"]').textContent=fmt(line?.[k])
    })
    find('.plan-summary').innerHTML=`<span>Total Hours <b>${fmt(result.hours)}</b></span><span>Actual <b>${fmt(result.actual)}</b></span><span>Total Gap <b>${fmt(result.gap)}</b></span><span>Total H/C <b>${result.staff}</b></span><small>${escape(result.error||[...notes].join(" · "))}</small>`
  }
  function commitInput(el){
    if(el.dataset.field && !el.disabled && !startedAlready()){
      const person=rows[el.closest('tr').sectionRowIndex].assignments[el.dataset.slot]
      person[el.dataset.field]=el.value.trim()
      const row=el.closest('tr')
      row.querySelector('[data-assign]').hidden=rows[row.sectionRowIndex].assignments.some(a=>!a.name && !a.sos)
      const eos=row.querySelectorAll('.assign')[2]
      eos.outerHTML=assignmentCells(rows[row.sectionRowIndex],row.sectionRowIndex,'eos')
      dirty()
      update()
      return
    }
    const key=el.dataset.key
    if(!key || el.readOnly || el.disabled || startedAlready() || (!unlocked && el.closest('td.standard'))) return
    const number=el.inputMode==='decimal'
    const value=number ? decimalText(el.value) : el.value
    if(number) el.setAttribute('aria-invalid',String(value!=='' && !validDecimal(value)))
    rows[el.closest('tr').sectionRowIndex][key]=value
    dirty()
    update()
  }
  tbody.oninput=e=>{ if(!e.isComposing) commitInput(e.target) }
  tbody.oncompositionend=e=>commitInput(e.target)
  tbody.onfocusout=e=>{
    if(e.target.inputMode==='decimal' && !e.target.readOnly) e.target.value=decimalText(e.target.value)
  }
  tbody.onkeydown=e=>{
    if(e.key!=='Enter' || e.isComposing || e.target.inputMode!=='decimal') return
    e.preventDefault()
    const index=e.target.closest('tr').sectionRowIndex+(e.shiftKey?-1:1)
    const next=tbody.rows[index]?.querySelector('[data-key="'+e.target.dataset.key+'"]')
    if(next && !next.readOnly && !next.disabled){next.focus();next.select()}
  }
  const entry=find('#planEntry')
  const picker=entry.querySelector('select')
  const inputs=[...entry.querySelectorAll('input')]
  function readEntry(){
    const row=actualRows()[Number(picker.value)]
    for(const input of inputs){
      input.readOnly=input.name==='actual' && !!row.clockInfo
      input.value=input.readOnly?row.actual.toFixed(2):row[input.name]??''
    }
    entry.querySelector('[role=alert]').textContent=''
    inputs[0].focus()
    inputs[0].select()
  }
  find('#openEntry').onclick=()=>{
    if(startedAlready()) return
    picker.replaceChildren(...rows.map((r,i)=>new Option((i+1)+' · '+(r.process||r.group),i)))
    entry.showModal()
    readEntry()
  }
  picker.onchange=readEntry
  entry.querySelector('[type=button]').onclick=()=>entry.close()
  entry.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    if(startedAlready()){entry.close();render();return}
    const values=inputs.map(input=>decimalText(input.value))
    const invalid=values.findIndex(v=>v!=='' && !validDecimal(v))
    if(invalid!==-1){
      entry.querySelector('[role=alert]').textContent='Enter zero or a positive number, or leave the field blank.'
      inputs[invalid].focus()
      return
    }
    const i=Number(picker.value)
    inputs.forEach((input,j)=>{
      if(input.readOnly) return
      rows[i][input.name]=values[j]
      tbody.rows[i].querySelector('[data-key="'+input.name+'"]').value=values[j]
    })
    dirty()
    draw()
    if(e.submitter?.value==='next' && i<rows.length-1){picker.value=String(i+1);readEntry()}
    else entry.close()
  }


  tbody.onclick=e=>{
    if(e.target.tagName==='TD') e.target.querySelector('input:not([readonly]):not(:disabled)')?.focus()
    const {assign,drop}=e.target.dataset
    if(assign!=null || drop!=null){
      if(startedAlready()) return
      const index=e.target.closest('tr').sectionRowIndex
      const people=rows[index].assignments??=[]
      if(assign!=null && people.some(a=>!a.name && !a.sos)) return
      if(assign!=null) people.push({name:'',sos:''})
      else people.splice(Number(drop),1)
      dirty()
      draw()
      if(assign!=null) tbody.rows[index].querySelectorAll('[data-field=name]')[people.length-1].focus()
      return
    }
    const i=e.target.dataset.remove
    if(i!=null && confirm('Remove this row?')) {rows.splice(+i,1);dirty();draw()}
  }
  root.querySelectorAll('[data-add]').forEach(button=>button.onclick=()=>{
    const group=button.dataset.add
    const i=rows.findLastIndex(r=>r.group===group)+1
    rows.splice(i,0,{group})
    dirty()
    draw()
    tbody.rows[i].querySelector('[data-key]').focus()
  })
  find('#planDate').onchange=e=>{if(e.target.value){date=e.target.value;render()}else e.target.value=date}
  function switchShift(value){
    shift=value
    if(state.settings.selectedShift!=='All') state.settings.selectedShift=shift
    render()
  }
  const custom=find('#customShift')
  find('#planShift').onchange=e=>{
    if(e.target.value!=='+') return switchShift(e.target.value)
    e.target.value=shift
    custom.querySelector('form').reset()
    custom.querySelector('p').textContent=''
    custom.showModal()
  }
  custom.querySelector('button').onclick=()=>custom.close()
  custom.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    const name=custom.querySelector('input').value.trim().replace(/\s+/g,' ')
    if(!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(name) || /^all$/i.test(name)){
      custom.querySelector('p').textContent='Use a distinct shift name starting with a letter or number.'
      return
    }
    custom.close()
    switchShift(planShifts(state).find(s=>s.toLowerCase()===name.toLowerCase()) || name)
  }
  find('#planHistory').onchange=e=>{
    if(!e.target.value) return
    const [day,...parts]=e.target.value.split(' ')
    date=day
    switchShift(parts.join(" "))
  }
  const dialog=find('dialog')
  find('#unlock').onclick=()=>{
    if(unlocked){unlocked=false;draw();return}
    find('dialog form').reset()
    find('[role=alert]').textContent=''
    dialog.showModal()
  }
  find('dialog button').onclick=()=>dialog.close()
  find('form').onsubmit=async e=>{
    e.preventDefault()
    const pin=find('dialog input')
    const ok=await verifyPlanPin(pin.value)
    pin.value=''
    if(!dialog.open || startedAlready()) return
    if(!ok){find('[role=alert]').textContent='Incorrect PIN';pin.focus();return}
    dialog.close()
    unlocked=true
    draw()
  }
  find('#savePlan').onclick=async e=>{
    if(!root.querySelector('table input:invalid') && !calculate(rows).error){
      if(existing && !existing.planVersion && !confirm('Replace the historical plan for this date and shift?')) return
      e.target.disabled=true
      const before=state.planningDays.slice()
      try{
        savePlan(state,site,date,shift,rows,start.value)
        await persist()
        cache.delete(key)
        if(root.isConnected){render();toast('Shift plan saved.','success')}
      }catch(err){
        state.planningDays=before
        e.target.disabled=false
        toast(err.message,'error')
      }
    }else toast(calculate(rows).error || 'Check numeric entries.','error')
  }
  draw()
  if(startedAlready()) freeze()
}


