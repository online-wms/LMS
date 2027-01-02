import {bindNamePicker} from './namePicker.js'
import {assignmentKey,processActuals} from './planMatch.js'
import {plus,time} from './clock.js'
import {started,deviceMinute,siteMinute} from '../electron/shiftTime.mjs'
import {planExcel} from './planExcel.js'
import {decimalText,validDecimal,calculate,newPlan,trainingRow,isSecurityRow,withSecurity,savePlan,training,legacyTraining,verifyPlanPin} from './plan.js'
import {workforce} from './agencies.js'
import {isProduction} from './exclusions.js'
import customers from './customers.json'
import {online,account,saveSharedPlan} from './online.js'
import {commitPlan,keyedRows} from './planMerge.js'

const timeAttributes='type="text" inputmode="numeric" placeholder="HH:MM" maxlength="5" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" title="24-hour time, e.g. 14:30" autocomplete="off" required'

function formatTimeInput(input){
  if(/^\d{4}$/.test(input.value)) input.value=input.value.slice(0,2)+':'+input.value.slice(2)
}

let date, shift, escape
const drafts=new WeakMap()
const storageKey=()=> 'lms:plan-drafts:'+account.username
function getDrafts(state){
  if(!drafts.has(state)){
    let cache=new Map()
    if(online) try {
      cache=new Map(JSON.parse(sessionStorage.getItem(storageKey()) || '[]'))
    } catch {}
    drafts.set(state,cache)
  }
  return drafts.get(state)
}
function storeDrafts(cache){
  if(!online) return true
  try {
    if(cache.size) sessionStorage.setItem(storageKey(),JSON.stringify([...cache]))
    else sessionStorage.removeItem(storageKey())
    return true
  } catch {return false}
}
export function keepDrafts(state,latest){drafts.set(latest,getDrafts(state))}
export function clearDrafts(state){
  getDrafts(state).clear()
  storeDrafts(getDrafts(state))
}
export function hasPlanDrafts(state) {
  return Boolean(getDrafts(state).size)
}

function reviewConflict(label,mine,saved){
  const dialog=document.createElement('dialog')
  dialog.className='updates-dialog'
  dialog.innerHTML='<h2>Another planner saved changes</h2><p></p><strong>Your entry</strong><pre></pre><strong>Saved entry</strong><pre></pre><div class="page-actions"><button class="secondary" autofocus>Keep editing</button><button class="secondary">Use saved</button><button class="primary">Use mine</button></div>'
  dialog.querySelector('p').textContent=label
  dialog.querySelectorAll('pre').forEach((el,i)=>{
    const value=i?saved:mine
    el.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;max-height:24vh;overflow:auto'
    el.textContent=value==null || value===''?'(empty)':typeof value==='object'?JSON.stringify(value,null,2):String(value)
  })
  return new Promise((resolve,reject)=>{
    dialog.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>dialog.close(['cancel','saved','mine'][i]))
    dialog.onclose=()=>{
      dialog.remove()
      if(!['mine','saved'].includes(dialog.returnValue)) reject(Error('Save cancelled. Your draft is still open.'))
      else resolve(dialog.returnValue==='mine')
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}
const legacyLabels={process:'Process',sub:'Sub-Process',unit:'Unit',uph:'UPH',volume:'Volume',hours:'Hours',actual:'Actual',gap:'Gap',associates:'Associates',sos:'SoS',eos:'EoS',notes:'Notes',siteNotes:'Notes (By Site)',admin:'Admin Notes'}
const currentLabels=Object.fromEntries(Object.entries(legacyLabels).filter(([key])=>!['eos','notes'].includes(key)))
const noteFields=['notes','siteNotes','admin']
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
  const unsaved=[...getDrafts(state).keys()].filter(k=>k.startsWith(site+'|')).map(k=>k.split('|').slice(1).join(' '))
  const legacy=history.some(p=>p.date===date && p.shift===shift && p.planVersion===1)
  const labels=legacy ? legacyLabels : currentLabels
  return `<div id="planner">
    <div class="page-title"><div><p>${escape(site)} · OPERATIONS</p><h1>Shift Plan</h1>
    <span>Save before the start time ${online ? 'at this site' : 'on this device'}. The entire plan locks when the shift starts. Locked standards require a supervisor PIN.${legacy ? ' EoS comes from clock reports. +1 means next day.' : ''}</span></div>
    </div>
    <article class="panel">
      <div class="plan-bar">
        <label>Date <input type="date" id="planDate" value="${escape(date)}" required></label>
        <label>Shift <select id="planShift">${shifts.map(v=>`<option ${v===shift?'selected':''}>${escape(v)}</option>`).join('')}<option value="+">Other shift…</option></select></label>
        <label>Start (${online ? 'site' : 'device'} time) <input ${timeAttributes} id="planStart"></label>
        <select id="planHistory" aria-label="Saved plans"><option value="">Saved plans (${history.length})${unsaved.length?' · Drafts ('+unsaved.length+')':''}</option>${unsaved.map(key=>`<option value="${escape(key)}">Draft · ${escape(key)}</option>`).join('')}${history.map(p=>`<option>${escape(p.date+' '+p.shift)}</option>`).join('')}</select>
        <button class="secondary" id="openEntry">Enter values</button>
        <button class="secondary" id="unlock">Unlock standards</button>
        <button class="primary" id="savePlan">Save plan</button>
        ${online?'<button class="secondary" id="discardPlan" hidden>Discard draft</button>':''}
        <button class="secondary" id="exportPlan">Export Excel</button>
        ${online ? '<button class="danger-button" id="deletePlan" disabled>Delete</button>' : ''}
        <small id="planStatus" role="status"></small>
      </div>
      <div id="lockNotice" hidden><span></span> <button class="secondary" id="nextPlan">Open next available date</button></div>
      <div class="plan-summary" aria-live="polite"></div>
      <div id="planNames" role="listbox" aria-label="Associates" popover="manual"></div>
      <div class="table-scroll"><table><thead><tr><th>Function</th>${Object.entries(labels).map(([key,title])=>`<th ${noteFields.includes(key)?'data-note="'+key+'"':''}>${title}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
      <div class="plan-bar"><button class="secondary" data-add="Customer">+ Customer</button>${legacy?'':'<button class="secondary" data-add="Training">+ Training</button>'}<button class="secondary" data-add="Special Tasks">+ Special task</button>
      <small>Hours = volume ÷ UPH · Gap = hours − actual · Assigned H/C counts each name once per shift · Required H/C = round(hours ÷ 8 × 1.2) · Enter times as 14:30 or 1430</small></div>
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

    <dialog id="retireCustomer"><form>
      <h2>Delete customer from ${escape(site)}</h2>
      <label>Customer <select required></select></label>
      <p>Remove this customer from future choices at this site. Saved plans keep their customer details.</p>
      <p role="alert"></p>
      <button type="button" class="secondary">Cancel</button>
      <button type="submit" class="danger-button">Delete customer</button>
    </form></dialog>
    <dialog id="newCustomer"><form>
      <h2>Add customer to ${escape(site)}</h2>
      <label>Customer code <input name="code" required maxlength="40" autocomplete="off"></label>
      <label>Customer name <input name="name" required maxlength="120" autocomplete="off"></label>
      <p role="alert"></p>
      <button type="button" class="secondary">Cancel</button>
      <button type="submit" class="primary">Add customer</button>
    </form></dialog>
  </div>`
}

export function bindPlan(state,persist,render,toast,applyShared) {
  const root=document.querySelector('#planner')
  const find=s=>root.querySelector(s)
  const site=state.settings.selectedSite
  const key=[site,date,shift].join('|')
  const cache=getDrafts(state)
  const forget=()=>{cache.delete(key);storeDrafts(cache)}
  const existing=state.planningDays.find(p=>[p.site,p.date,p.shift].join('|')===key)
  const legacy=existing?.planVersion===1
  const labels=legacy ? legacyLabels : currentLabels
  const allCustomers=()=>[...customers[site],...(state.learnedCustomers?.[site] || [])]
  const retired=()=>state.retiredCustomers?.[site] || []
  const directory=()=>allCustomers().filter(([code])=>!retired().includes(code))
  const base=cache.has(key)?cache.get(key).base:existing || null
  const initial=existing?.planVersion ? structuredClone(existing.tasks) : newPlan()
  const draft=cache.get(key)?.rows || initial
  const editable=!legacy && !started(existing,new Date(),online)
  const tasks=editable ? withSecurity(draft) : draft
  const rows=online ? keyedRows(tasks) : tasks
  const discard=find('#discardPlan')
  if(discard){
    discard.hidden=!cache.has(key)
    discard.onclick=()=>{if(confirm('Discard only your unsaved changes to this shift?')){forget();render()}}
  }
  // Empty editors are temporary. Keep partially entered names and start times.
  for(const row of rows){
    if(row.assignments) row.assignments=row.assignments.filter(a=>a.name?.trim() || a.sos)
  }
  let unlocked=false
  const status=find('#planStatus')
  status.textContent=cache.has(key)?'Unsaved changes':existing?.planVersion?'Saved':existing?'Historical plan on file':'New plan'
  const start=find('#planStart')
  const saved=existing?.planVersion ? existing : null
  start.value=cache.get(key)?.startTime ?? saved?.startTime ?? ''
  const startedAlready=()=>started(saved,new Date(),online)
  function freeze(){
    root.querySelectorAll('tbody input, tbody textarea, tbody select, tbody button, [data-add], #openEntry, #unlock, #savePlan, #deletePlan, #planStart').forEach(el=>el.disabled=true)
    status.textContent=cache.has(key)?'Locked · unsaved draft shown':'Locked · shift started'
    const notice=find('#lockNotice')
    notice.hidden=false
    notice.querySelector('span').textContent=shift+' on '+date+' is read-only because it started at '+saved.startTime+'. Choose another date or shift to plan work.'
    find('#nextPlan').onclick=()=>{
      const today=(online ? siteMinute(site) : deviceMinute()).slice(0,10)
      let next=plus(today,1)
      const taken=new Set(state.planningDays.filter(p=>p.site===site && p.shift===shift).map(p=>p.date))
      while(taken.has(next) || cache.has([site,next,shift].join('|'))) next=plus(next,1)
      date=next
      render()
    }
    find('#exportPlan').disabled=cache.has(key)
    find('dialog[open]')?.close()
  }
  start.oninput=()=>{formatTimeInput(start);dirty()}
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
        render()
      }
    },1000)
  }


  const dirty=()=>{
    cache.set(key,{rows,startTime:start.value,base})
    if(discard) discard.hidden=false
    updateExport()
    status.textContent=storeDrafts(cache)?'Unsaved changes':'Draft in memory only · do not reload'
  }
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
        '<input '+attr+' data-field="sos" '+timeAttributes+' value="'+escape(person.sos)+'"><button type="button" data-drop="'+j+'" aria-label="Remove'+label+'">×</button>')+'</div>'
    }).join('')
    const empty=people.some(a=>!a.name && !a.sos)
    return '<td class="assign">'+items+(isName?'<button type="button" data-assign="'+i+'" '+(empty?'hidden':'')+'>+ '+(r.group==='Security'?'Guard':'Associate')+'</button>':'')+'</td>'
  }
  function sizeNotes(){
    const inputs=[...tbody.querySelectorAll('textarea')]
    let width=legacy ? 1413 : 1295
    for(const header of root.querySelectorAll('th[data-note]')){
      const longest=Math.max(0,...rows.map(row=>String(row[header.dataset.note] || '').length))
      const columnWidth=Math.min(440,Math.max(210,longest*7+24))
      header.style.width=columnWidth+'px'
      width+=columnWidth
    }
    tbody.closest('table').style.width=width+'px'
    for(const input of inputs) input.style.height='auto'
    const heights=inputs.map(input=>input.scrollHeight)
    inputs.forEach((input,i)=>input.style.height=heights[i]+'px')
  }
  function draw(){
    tbody.innerHTML=rows.map((r,i)=>{
      const custom=['Customer','Special Tasks'].includes(r.group)
      const remove=(custom || r.group==='Training') && rows.filter(x=>x.group===r.group).length>1
      const fields=Object.keys(labels).map(k=>{
        if(k==='associates'||k==='sos'||k==='eos') return assignmentCells(r,i,k)
        const value=escape(r[k])
        if(k==='hours'||k==='gap') return `<td class="standard num" data-result="${k}"></td>`
        const attr=`data-key="${k}" aria-label="${labels[k]} row ${i+1}"`
        if(noteFields.includes(k)) return `<td class="plan-note"><textarea rows="1" ${attr}>${value}</textarea></td>`
        if(k==='process' && ['Customer','Training'].includes(r.group)){
          const options=r.group==='Training' ? [...(legacy ? legacyTraining : training)] : directory().map(c=>c.join(' · '))
          const historical=r.process && !options.includes(r.process)
          const actions=r.group==='Customer' ? `<option data-action="add">Add customer</option>
            <option data-action="delete" ${options.length?'':'disabled'}>Delete customer</option>` : ''
          return `<td><select ${attr}><option value="">Choose ${r.group.toLowerCase()}…</option>
            ${historical?`<option selected hidden>${escape(r.process)}</option>`:''}
            ${options.map(v=>`<option ${v===r.process?'selected':''}>${escape(v)}</option>`).join('')}
            ${actions}</select></td>`
        }
        const detail=['process','sub','unit','uph'].includes(k)
        const standard=!custom && detail
        const numeric=['volume','actual','uph'].includes(k)
        return `<td class="${standard?'standard':detail?'task-detail':''}"><input ${attr} ${standard&&!unlocked?'readonly tabindex="-1"':''} ${numeric?'type="text" inputmode="decimal" autocomplete="off" spellcheck="false"':''} value="${value}"></td>`
      }).join('')
      const grouped=!legacy && ['IB','IC','OB'].includes(r.group)
      if(grouped && rows[i-1]?.group===r.group) return `<tr>${fields}</tr>`
      let span=1
      while(grouped && rows[i+span]?.group===r.group) span++
      return `<tr class="${isSecurityRow(r)?'security-row':''}"><td class="standard function" rowspan="${span}">${escape(r.group)} ${remove?'<button type="button" aria-label="Remove row" data-remove="'+i+'">×</button>':''}</td>${fields}</tr>`
    }).join('')
    sizeNotes()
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
    find('.plan-summary').innerHTML=`<span>Total Hours <b>${fmt(result.hours)}</b></span><span>Actual <b>${fmt(result.actual)}</b></span><span>Total Gap <b>${fmt(result.gap)}</b></span><span>Assigned H/C <b>${result.names.length}</b></span><span>Required H/C <b>${result.required}</b></span><small>${escape(result.error||[...notes].join(" · "))}</small>`
  }
  function commitInput(el){
    const action=el.selectedOptions?.[0]?.dataset.action
    if(action){
      const index=el.closest('tr').sectionRowIndex
      el.value=rows[index].process || ''
      if(!startedAlready()) openCustomerDialog(action,index)
      return
    }
    if(el.dataset.field && !el.disabled && !startedAlready()){
      const person=rows[el.closest('tr').sectionRowIndex].assignments[el.dataset.slot]
      if(el.dataset.field==='sos') formatTimeInput(el)
      person[el.dataset.field]=el.value.trim()
      const row=el.closest('tr')
      row.querySelector('[data-assign]').hidden=rows[row.sectionRowIndex].assignments.some(a=>!a.name && !a.sos)
      const eos=row.querySelectorAll('.assign')[2]
      if(eos) eos.outerHTML=assignmentCells(rows[row.sectionRowIndex],row.sectionRowIndex,'eos')
      dirty()
      update()
      return
    }
    const key=el.dataset.key
    if(!key || el.readOnly || el.disabled || startedAlready() || (!unlocked && el.closest('td.standard'))) return
    const number=el.inputMode==='decimal'
    const value=number ? decimalText(el.value) : el.value
    if(number) el.setAttribute('aria-invalid',String(value!=='' && !validDecimal(value)))
    const tr=el.closest('tr')
    const task=rows[tr.sectionRowIndex]
    task[key]=value
    if(key==='process') tr.classList.toggle('security-row',isSecurityRow(task))
    if(noteFields.includes(key)) sizeNotes()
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


  const customerDialog=find('#newCustomer')
  const customerForm=customerDialog.querySelector('form')
  const customerError=customerForm.querySelector('[role=alert]')
  let customerRow
  const retireDialog=find('#retireCustomer')
  const retireForm=retireDialog.querySelector('form')
  const retirePicker=retireForm.querySelector('select')
  const retireError=retireForm.querySelector('[role=alert]')
  function openCustomerDialog(action,index){
    customerRow=index
    if(action==='add'){
      customerForm.reset()
      customerError.textContent=''
      customerDialog.showModal()
      return
    }
    retireError.textContent=''
    retirePicker.replaceChildren(new Option('Choose customer…',''),...directory().map(entry=>new Option(entry.join(' · '),entry[0])))
    const selected=directory().find(entry=>entry.join(' · ')===rows[index].process)
    retirePicker.value=selected?.[0] || ''
    retireDialog.showModal()
  }
  async function saveDirectory(dialog,learnedCustomers,retiredCustomers){
    const previous={learnedCustomers:state.learnedCustomers,retiredCustomers:state.retiredCustomers}
    Object.assign(state,{learnedCustomers,retiredCustomers})
    dialog.inert=true
    dialog.oncancel=e=>e.preventDefault()
    try {
      await persist()
      return true
    } catch(error){
      Object.assign(state,previous)
      dialog.querySelector('[role=alert]').textContent=error.message
      return false
    } finally {
      dialog.inert=false
      dialog.oncancel=null
    }
  }
  retireForm.querySelector('[type=button]').onclick=()=>retireDialog.close()
  retireForm.onsubmit=async event=>{
    event.preventDefault()
    if(startedAlready()) return freeze()
    const code=retirePicker.value
    if(!code || retired().includes(code)) return
    const next={...state.retiredCustomers,[site]:[...retired(),code]}
    if(!await saveDirectory(retireDialog,state.learnedCustomers,next)) return
    retireDialog.close()
    if(!root.isConnected || startedAlready()) return
    draw()
    toast(`${code} removed from the ${site} list.`,'success')
  }
  customerForm.querySelector('[type=button]').onclick=()=>customerDialog.close()
  customerForm.onsubmit=async event=>{
    event.preventDefault()
    if(startedAlready()) return freeze()
    const fields=new FormData(customerForm)
    const code=fields.get('code').normalize('NFKC').trim().toUpperCase()
    const name=fields.get('name').trim().replace(/\s+/g,' ')
    if(!/^[\p{L}\p{N}][\p{L}\p{N}._/-]{0,39}$/u.test(code) || !name){
      customerError.textContent='Enter a customer name and a code using letters, numbers, dots, hyphens, underscores or slashes.'
      return
    }
    const match=allCustomers().find(([id])=>id.toUpperCase()===code)
    if(match && match[1].toLowerCase()!==name.toLowerCase()){
      customerError.textContent=`${code} already belongs to ${match[1]} at ${site}.`
      return
    }
    const customer=match || [code,name]
    const restoring=retired().includes(code)
    if(!match || restoring){
      const learned=match ? state.learnedCustomers : {...state.learnedCustomers,[site]:[...(state.learnedCustomers?.[site] || []),customer]}
      const hidden=restoring ? {...state.retiredCustomers,[site]:retired().filter(id=>id!==code)} : state.retiredCustomers
      if(!await saveDirectory(customerDialog,learned,hidden)) return
    }
    customerDialog.close()
    if(!root.isConnected || startedAlready()) return
    rows[customerRow].process=customer.join(' · ')
    dirty()
    draw()
    toast(restoring ? 'Customer restored.' : match ? 'Existing customer selected.' : 'Customer added to the site list.', 'success')
  }
  tbody.onclick=e=>{
    if(e.target.tagName==='TD') e.target.querySelector('input:not([readonly]):not(:disabled),textarea:not(:disabled)')?.focus()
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
    const row=group==='Training'?trainingRow():{group}
    if(online) row.rowId=crypto.randomUUID()
    rows.splice(i,0,row)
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
  const deleteButton = find('#deletePlan')
  const shell = document.querySelector('#app')
  function build({tasks,startTime}){
    const target = {planningDays:base?[base]:[]}
    savePlan(target,site,date,shift,tasks,startTime)
    return target.planningDays[0]
  }
  async function publish(expected,plan){
    shell.inert=true
    try {
      await saveSharedPlan(send=>commitPlan(send,expected,plan,
        {tasks:newPlan(),startTime:''},build,reviewConflict),applyShared)
    } finally {
      shell.inert=false
    }
  }
  if (deleteButton && saved) {
    deleteButton.disabled = startedAlready()
    deleteButton.onclick = async () => {
      if (startedAlready()) return freeze()
      const warning = cache.has(key) ? ' Unsaved edits to this plan will also be lost.' : ''
      if (!confirm(`Delete the saved plan for ${site}, ${date}, ${shift} shift?${warning} This cannot be undone.`)) return
      if (startedAlready()) return freeze()
      try {
        await publish(saved,null)
      } catch (error) {
        toast(error.message, 'error')
        return
      }
      forget()
      if (root.isConnected) {
        render()
        toast('Shift plan deleted.', 'success')
      }
    }
  }
  find('#savePlan').onclick=async e=>{
    if(!root.querySelector('table input:invalid') && !calculate(rows).error){
      if(base && !base.planVersion && !confirm('Replace the historical plan for this date and shift?')) return
      e.target.disabled=true
      if (deleteButton) deleteButton.disabled = true
      const before=state.planningDays.slice()
      try{
        if(online){
          const mine=build({tasks:rows,startTime:start.value})
          await publish(base,mine)
        }else{
          savePlan(state,site,date,shift,rows,start.value)
          await persist()
        }
        forget()
        render()
        toast('Shift plan saved.','success')
      }catch(err){
        if(!online) state.planningDays=before
        e.target.disabled=false
        if (deleteButton) deleteButton.disabled = !saved || startedAlready()
        toast(err.message,'error')
      }
    }else toast(calculate(rows).error || 'Check numeric entries.','error')
  }
  draw()
  if(startedAlready()) freeze()
}


