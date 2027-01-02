import {stageClockReports} from './clockImport.js'
import {siteMatches} from './planMatch.js'
import {readClock,shift,plus,time,weekLabel,corrected,markReviewed} from './clock.js'
import {exportWeek} from './timesheet.js'
import {warningLetter} from "./warning.js"
import {download,prepare,summary,exportStats,mondayOf,today} from './attendance.js'
import {calculate} from './policy.js'
import {SITES} from './parsers.js'
import {siteClock,activeAgencies,changeAgency,retiredAgency} from './agencies.js'
import {isProduction,isTestName} from './exclusions.js'

function current(state){
  const site=state.settings.selectedSite
  const db=siteClock(state,site)
  const agency=db.agencies[db.index]
  if(!agency) return {site,db,dates:[],people:[]}
  const {report,current:roster,index}=prepare(db,agency,siteMatches(state,site))
  if(report && isTestName(report.dept)) report.dept=''
  const dates=report?Array.from({length:7},(_,i)=>plus(report.week,i)):[]
  const people=roster.filter(p=>p.manual || (p.dept===report.dept && dates.some(d=>p.days[d]||p.edits[d]||p.schedule?.[d])))
  // Older versions archived whole reports. Use the same latest ID/date
  // records as statistics, without copying archived punches into a new import.
  const history=(db.history?.[db.index]||[]).filter(isProduction)
  const archived=new Set(history)
  const weeks=new Set(report?.weeks)
  const seen=new Set(people.map(p=>String(p.id)))
  for(const [id,byDay] of index){
    for(const [date,p] of byDay){
      if(!archived.has(p) || !report || p.dept!==report.dept) continue
      weeks.add(mondayOf(date))
      if(dates.includes(date) && !seen.has(id)){
        people.push(p)
        seen.add(id)
      }
    }
  }
  const recordFor=(p,d)=>{
    const owner=index.get(String(p.id))?.get(d)
    return owner && owner.dept===p.dept ? owner : p
  }
  return {site,db,agency,report,dates,people,index,recordFor,history,weeks:[...weeks].sort()}
}
const punches=a=>a.map(n=>time(n%1440)).join(' ')
const button=(id,label)=>'<button class="secondary" id="'+id+'">'+label+'</button>'

export function clockView(state,h){
  const {site,db,agency,report:r,dates,people,index,recordFor,history,weeks}=current(state)
  const select=(id,label,list,value)=>`<label>${label}<select id="${id}">${list.map(v=>`<option value="${h(v)}" ${value===v?'selected':''}>${h(v)}</option>`).join('')}</select></label>`
  const picked=people.filter(p=>p.include)
  const choices=activeAgencies(state,site)
  let issues=0,late=0,total=0,planned=0,estimated=0,overrides=0,conflicts=0
  const rows=people.map((person,i)=>{
    const lines=dates.map(d=>{
      const p=recordFor(person,d)
      const s=shift(p,d)
      const policy=calculate(p,d,s?.a||[])
      if(person.include && s){
        if(policy.conflict) conflicts++
        else if(policy.source==='Shift Plan') planned++
        else if(policy.source==='Confirmed') overrides++
        else estimated++
      }
      if(person.include && s?.invalid) issues++
      if(person.include && s?.pendingLate) late++
      if(person.include && s) total+=s.hours
      if(r.reviewOnly && (!s?.needsReview || (picked.length && !person.include))) return ''
      return `<tr data-person="${i}" data-date="${d}"><td>${d.slice(5)}</td>
      <td>${punches(p.days[d]||[])||'—'}${p.edits[d]?'<small>Edited · '+(punches(p.edits[d])||'Excluded')+'</small>':''}
      <small>${s||p.schedule?.[d]?.status?policy.conflict || policy.type+' · '+time(policy.scheduled)+' · '+policy.source:''} ${policy.code?' · '+policy.code:''} ${h(p.schedule?.[d]?.status||'')}</small>
      ${s?.lateMinutes && !s.invalid?'<small><b>'+s.lateMinutes+' min late</b> · '+(s.approval?'Approved':s.pendingLate?'Needs review':'Reviewed')+'</small>':''}</td>
      <td>${s?time(s.start%1440)+(s.start>=1440?' +1':''):'—'}${s?.manual?'<small>Adjusted</small>':''}</td><td>${s&&!s.invalid?s.rest:'—'}</td><td>${s&&!s.invalid?time(s.end%1440)+(s.end>=1440?' +1':''):'—'}</td>
      <td>${s?.invalid?'<b>Review</b>':s?s.hours.toFixed(2):'—'}</td>
      <td><button data-action="edit">Review</button>
      ${(policy.code||policy.approval)?`<button data-action="approve">${policy.approval?'Revoke':'Approve exception'}</button>`:''}
      ${policy.approval?'<small>'+h(policy.approval.name)+' · '+h(policy.approval.at)+'</small>':''}</td></tr>`
    }).join('')
    if(!lines) return ''
    const p=person
    return `<tr class="person"><td colspan="7"><label><input type="checkbox" data-include="${i}" ${p.include?'checked':''}> ${h(p.name)} · ID ${h(p.id)}</label> ${p.night?' · Check overnight dates':''} <button data-person-edit="${i}">Edit name / position</button></td></tr>${lines}`
  }).join('')
  return `<div class="clock"><div class="page-title"><div><p>ATTENDANCE</p><h1>Clock reports</h1><span>Prepare a Monday–Sunday timesheet from a local clock file.</span></div>
  ${pinRequired?(!db.pin?button('pin','Set supervisor PIN'):'<span>Supervisor PIN enabled</span>'):''}</div>
  <section class="panel"><div class="controls">${select('warehouse','Site',SITES,site)}
  <label>Agency<select id="agency">
    ${agency?'':'<option disabled selected>No active agencies</option>'}
    ${choices.map(a=>`<option value="${h(a)}" ${a===agency?'selected':''}>${h(a)}</option>`).join('')}
    <option data-action="add">+ New agency</option>
    <option data-action="remove" ${agency?'':'disabled'}>Delete agency</option>
  </select></label>
  ${agency?button('newHire','+ Associate'):''}
  <label class="clock-option" title="Local rules add named clock departments to this site. Generic departments stay manual."><input type="checkbox" id="autoAgencies" ${db.autoAgencies!==false?'checked':''}> Auto-detect agencies</label>
  <label class="primary file-button">Upload Standard Report<input id="clockFile" type="file" multiple accept=".xls,.xlsx" ${agency?'':'disabled'}></label></div>
  <small>Add daily, multi-day or weekly reports in any order. Blank cells keep earlier punches.</small>
  ${r?`<div class="controls">${select('dept','Clock department',['',...new Set([...[...r.people,...history].filter(isProduction).map(p=>p.dept),...(db.roster.some(p=>p.agency===agency&&isProduction(p))?[agency]:[])])],r.dept)}
  ${select('week','Week starting Monday',weeks,r.week)} <span>${r.manual?"":"Latest file · "}${h(r.file)}<small>Selected week · ${weekLabel(r.week)}</small></span></div>`:''}</section>
  ${r?.dept?`<section class="panel"><div class="controls"><div><strong>${picked.length} of ${people.length} selected · ${total.toFixed(2)} h</strong><small>${issues?issues+" with punch or schedule issues excluded from draft totals. ":""}${late?late+(late===1?" late arrival":" late arrivals")+" to review. Valid hours included.":""}${!issues&&!late?"No unresolved shifts in selection.":""}</small></div>
  ${button('toggle',picked.length===people.length?'Clear selection':'Select all')}
  <label class="clock-option"><input type="checkbox" id="reviewOnly" ${r.reviewOnly?'checked':''}> Needs review only</label>
  <button id="download" class="primary" ${!picked.length?"disabled":""}>${issues?"Export Draft Timesheet":"Export Final Timesheet"}</button></div>
  <p>Scheduled starts · ${planned} from Shift Plan · ${overrides} confirmed manually · ${estimated} estimated · ${conflicts} conflicting. ${conflicts?'Check names and scheduled starts in Review.':''}</p>
  <p>${r.reviewOnly?(rows?'Showing unresolved shifts '+(picked.length?'for selected associates':'for all associates')+'. Exports keep the full selection.':'No shifts need review in this selection. Clear the filter to see all shifts.'):'Confirm that selected associates belong to '+h(agency)+'. Review late arrivals, missing or repeated punches and two-punch days. +1 means next day.'}</p>
  <div class="scroll"><table><thead><tr><th>Date</th><th>Clock punches</th><th>Paid SoS</th><th>Break min</th><th>EoS</th><th>Paid h</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div></section>`:
  !agency?'<section class="panel empty">Choose + New agency to add or restore an agency.</section>':
  `<section class="panel empty"><h3>${r?'Choose the clock department for '+h(agency):'No clock report for '+h(agency)+' at '+site}</h3><p>${r?'If the clock uses Company for everyone, select the associates for this agency individually.':'Upload an .xls or .xlsx containing the Attendance Record Report sheet.'}</p></section>`}
  ${r?summary(db,index,r,h).html:''}
  <dialog><form><h2></h2><div></div><b></b><div class="controls"><button type="button" class="secondary">Cancel</button><button class="primary">Save</button></div></form></dialog></div>`
}

import {digest,pinRequired} from './supervisor.js'

export function bindClock(state,persist,render,toast){
  const {site,db,agency,report:r,people,index,recordFor,dates}=current(state)
  const root=document.querySelector('.clock')
  const dialog=root.querySelector('dialog')
  const form=dialog.querySelector('form')
  const save=async()=>{
    const top=root.querySelector('.scroll')?.scrollTop||0
    try{await persist();render();const scroll=document.querySelector('.clock .scroll');if(scroll) scroll.scrollTop=top;return true}catch(e){toast('Could not save. '+e.message,'error')}
  }
  function ask(title,fields,submit,action='Save',notice=''){
    form.querySelector('.primary').textContent=action
    form.querySelector('h2').textContent=title
    form.querySelector('b').textContent=''
    const body=form.querySelector('div')
    body.replaceChildren()
    if(notice){
      const p=document.createElement('p')
      p.textContent=notice
      body.append(p)
    }
    for(const [text,value='',type='text'] of fields){
      if(type==='password'&&!pinRequired) continue
      const label=document.createElement('label'),input=document.createElement(Array.isArray(type)?'select':'input')
      label.textContent=text
      if(Array.isArray(type)) type.forEach(v=>input.add(new Option(v||'Automatic',v)))
      else if(type==='time'){
        input.placeholder='HH:MM'
        input.pattern='([01][0-9]|2[0-3]):[0-5][0-9]'
        input.title='24-hour time, e.g. 14:30'
      }else input.type=type
      input.value=value
      input.maxLength=120
      label.append(input)
      body.append(label)
    }
    form.querySelector('button').onclick=()=>dialog.close()
    form.onsubmit=async event=>{
      event.preventDefault()
      try{
        await submit(...Array.from(body.querySelectorAll('input,select'),el=>el.value.trim()))
        dialog.close()
        await save()
      }catch(e){form.querySelector('b').textContent=e.message}
    }
    dialog.showModal()
  }
  const password=['Supervisor PIN','','password']
  async function supervisor(pin){
    if(!pinRequired) return
    if(!db.pin) throw Error('Set the site supervisor PIN first.')
    if(await digest(pin,db.pin.salt)!==db.pin.hash) throw Error('Check the supervisor PIN.')
  }
  function minute(v){
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw Error('Choose a valid shift start.')
    return Number(v.slice(0,2))*60+Number(v.slice(3))
  }
  function resetVerification(){
    if(db.confirmed) delete db.confirmed[db.index]
  }
  root.onchange=async e=>{
    const el=e.target
    try{
      switch(el.id){
        case 'reviewOnly':
          r.reviewOnly=el.checked
          root.querySelector('.scroll').scrollTop=0
          break
        case 'autoAgencies':db.autoAgencies=el.checked;break
        case 'periodMode':db.period.mode=el.value;break
        case 'periodStart':if(!el.value)return;db.period.start=el.value;break
        case 'warehouse': state.settings.selectedSite=el.value;break
        case 'agency': {
          const action=el.selectedOptions[0]?.dataset.action
          if(!action){db.index=db.agencies.indexOf(el.value);break}
          el.selectedIndex=agency?activeAgencies(state,site).indexOf(agency):0
          if(action==='add') ask('New agency · '+site,[['Agency name']],name=>changeAgency(state,site,name),
            'Save','Enter a previously deleted name to restore its reports.')
          else ask('Delete agency from '+site,[['Agency',agency,activeAgencies(state,site)]],
            name=>changeAgency(state,site,name,true),'Delete agency',
            'Remove this agency from future choices at this site. Previous records and hours will be kept.')
          return
        }
        case 'week': r.week=el.value;db.period.start=r.week;break
        case 'dept':
          r.dept=el.value
          break
        case 'clockFile': {
          const files=[...el.files]
          el.value=''
          if(!files.length) return
          const reports=[]
          for(const file of files){
            const code=file.name.toUpperCase().match(/(?:CAL|VAN)\d{2}/)?.[0]
            if(code && code!==site) throw Error('This file is for '+code+'. Switch sites before uploading.')
            const report=readClock(await file.arrayBuffer())
            if(!root.isConnected) return
            report.file=file.name
            if(db.autoAgencies!==false){
              const removed=report.people.filter(p=>retiredAgency(state,site,p.dept))
              if(removed.length){
                if(removed.length===report.people.length) throw Error('All agencies in this report are deleted. Restore them using + New agency before importing.')
                if(!confirm('Skip '+removed.length+' records for deleted agencies and import the rest? '+[...new Set(removed.map(p=>p.dept))].join(', '))) return
                report.people=report.people.filter(p=>!retiredAgency(state,site,p.dept))
              }
            }
            reports.push(report)
          }
          const {staged,conflicts,added}=stageClockReports(db,reports)
          if(conflicts.length && !confirm('Replace differing punches for '+conflicts.length+' clock ID/date entries? The last selected file with punches wins. Manual edits stay in place. Cancel to skip the entire upload.\n'+conflicts.slice(0,10).join('\n'))) return
          const previous={...db}
          Object.assign(db,staged)
          if(!await save()){Object.assign(db,previous);return}
          toast('Imported '+reports.length+' report(s) at '+site+(added.length?' · Added '+added.join(', '):''),'success')
          return
        }
        default:
          if(el.dataset.include==null) return
          people[el.dataset.include].include=el.checked
      }
      await save()
    }catch(err){el.value='';toast(err.message,'error')}
  }
  root.onclick=e=>{
    const el=e.target
    if(el.dataset.letter){
      const [i,j]=el.dataset.letter.split(',')
      const record=summary(db,index,r,String).rows[i].codes[j]
      download([warningLetter(record,site,agency)],'text/html;charset=utf-8','Attendance warning '+record.d+' '+String(record.p.id).replace(/[^a-z0-9_-]/gi,'_')+'.html')
      return
    }
    if(el.id==='attendanceCsv'||el.id==='detailCsv') exportStats(summary(db,index,r,String),site,agency,el.id==='detailCsv')
    if(el.id==='confirmPeriod'){
      const {from,to,rows}=summary(db,index,r,String)
      ask('Confirm all scheduled shifts and absences were checked · '+from+' – '+to,[password],async pin=>{
        await supervisor(pin)
        if(to>today()) throw Error('This period is still open.')
        const ids=rows.filter(row=>!row.review&&!row.events.length).map(row=>row.id)
        db.confirmed??={}
        const verified=db.confirmed[db.index]??={}
        verified[from+'_'+to]=ids
        if(db.period.mode==='Monthly') verified[from.slice(0,7)]=ids

      })
    }
    if(el.id==='newHire'){
      ask('Add associate · '+site+' · '+agency,[['Full name'],['Position','Trainee'],['First shift date',today(),'date'],['Punches (optional)'],password],async(name,position,date,value,pin)=>{
        await supervisor(pin)
        if(!name||!position||!date) throw Error('Enter a name, position and date.')
        if(isTestName(name)) throw Error('Flow-X is reserved for testing.')
        const edits={[date]:corrected(value)}
        const id='LMS-'+crypto.randomUUID().slice(0,8)
        db.roster.push({id,name,position,agency,dept:agency,manual:true,include:true,days:{},edits,approvals:{}})
        const {report}=prepare(db,agency)
        report.week=mondayOf(date)
        report.dept||=agency
        db.period={mode:'Weekly',start:report.week}
        resetVerification()
      })
    }
    if(pinRequired&&el.id==='pin') ask('Supervisor setup · '+site,[password,['Repeat PIN','','password']],async(pin,repeat)=>{
      if(!/^\d{6,12}$/.test(pin)||pin!==repeat) throw Error('Enter matching PINs of 6–12 digits.')
      const salt=crypto.randomUUID()
      db.pin={salt,hash:await digest(pin,salt)}
    })
    if(el.id==='toggle'){
      const all=people.every(p=>p.include)
      people.forEach(p=>p.include=!all)
      save()
    }
    if(el.id==='download'){
      try{
        const selected=people.filter(p=>p.include)
        const draft=selected.some(p=>dates.some(date=>shift(recordFor(p,date),date)?.invalid))
        const bytes=exportWeek(site,agency,r.week,selected,{draft,recordFor})
        const link=document.createElement('a')
        link.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
        link.download='('+agency+') '+site+(draft?' DRAFT Timesheet ':' Final Timesheet ')+weekLabel(r.week)+'.xlsx'
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      }catch(err){toast(err.message,'error')}
    }
    if(el.dataset.personEdit!=null){
      const p=people[el.dataset.personEdit]
      ask('Associate · '+p.id,[['First & last name',p.name],['Position',p.position||'GL']],(name,pos)=>{
        if(!name||!pos) throw Error('Complete both fields.')
        if(isTestName(name)) throw Error('Flow-X is reserved for testing.')
        p.name=name;p.position=pos
      })
    }
    if(!el.dataset.action) return
    const {person,date}=el.closest('tr').dataset
    const p=recordFor(people[person],date),s=shift(p,date)
    const title=p.name+' · '+date
    if(el.dataset.action==='edit'){
      const rule=p.schedule?.[date]||{}
      ask(title,[['Paired HH:MM punches · two means no break · clear to exclude',punches(s?.a||[])],
        ['Shift',rule.type||'',['','Day','Swing','Night']],
        ['Scheduled start override · blank uses '+(s?.source==='Shift Plan'?'Shift Plan '+time(s.scheduled):'plan or estimate'),rule.start==null?'':time(rule.start),'time'],
        ['Paid SoS override (blank = automatic)'+(s?' · current '+time(s.start%1440):''),rule.paidStart==null?'':time(rule.paidStart%1440),'time'],
        ['Attendance status',rule.status||'',['','Missing punch','No call / no show']],
        ['Reason (optional)',p.reasons?.[date]||''],password],async(value,type,start,paid,status,reason,pin)=>{
        await supervisor(pin)
        const a=corrected(value)
        if(a.length && status==='No call / no show') throw Error('Clear punches to confirm a no-show.')
        if(status==='Missing punch'&&!a.length) throw Error('Supply the corrected punches to calculate pay.')
        const scheduled=start?minute(start):undefined
        let paidStart
        if(paid && a.length){
          paidStart=minute(paid)
          if(a.at(-1)>=1440 && paidStart<a[0] && paidStart<720) paidStart+=1440
          if(paidStart>=a[1] || a.at(-1)-paidStart>960) throw Error('Paid SoS must be before the first break or clock-out and within 16 hours of clock-out.')
        }
        // A review alone must not create a payroll override or clear period confirmations.
        if(s?.pendingLate && a.join()===s.a.join() && type===(rule.type||'') &&
           scheduled===rule.start && paidStart===rule.paidStart && status===(rule.status||'')){
          if(reason || p.reasons?.[date]) (p.reasons??={})[date]=reason
          markReviewed(p,date)
          return
        }
        p.schedule??={}
        p.schedule[date]={type,start:scheduled,paidStart,status}
        resetVerification()
        // Acknowledging valid punches alone must not freeze them against a later report.
        if(!s || s.invalid || p.edits[date] || a.join()!==s.a.join()) p.edits[date]=a
        p.reasons??={}
        p.reasons[date]=reason
        delete p.approvals[date]
        markReviewed(p,date)
      },'Save',s?.pendingLate?'Save to mark this arrival reviewed. The attendance code remains unless you approve an exception.':'')
    } else {
      if(pinRequired&&!db.pin) return toast('A supervisor must set the site PIN first.')
      ask((p.approvals[date]?'Revoke exception · ':'Approve exception · ')+title,[['Manager or supervisor name'],password],async(name,pin)=>{
        if(!name) throw Error('Enter the approver name.')
        await supervisor(pin)
        resetVerification()
        if(p.approvals[date]){
          delete p.approvals[date]
          if(p.reviewed) delete p.reviewed[date]
        }
        else p.approvals[date]={name,at:new Date().toLocaleString('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'})}
      })
    }
  }
}



