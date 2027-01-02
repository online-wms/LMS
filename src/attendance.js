import {attachMatches} from './planMatch.js'
import {plus,shift,time} from './clock.js'
import {isProduction} from './exclusions.js'
import {defaults,regroup,indexPolicy,actions,calculate,punchesOn} from './policy.js'

export const mondayOf=d=>plus(d,-((new Date(d).getUTCDay()+6)%7))
export const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Vancouver'})
export function prepare(db,agency,lookup){
  const r=db.reports[db.index]
  const starts=db.starts??={...defaults}
  const manual=(db.roster??=[]).filter(p=>p.agency===agency && isProduction(p))
  if(!r && manual.length){
    const week=mondayOf(today())
    db.reports[db.index]={file:'Manual attendance',manual:true,dept:agency,people:[],week,weeks:[week],from:week,to:plus(week,6)}
  }
  const report=db.reports[db.index]
  const history=(db.history?.[db.index]||[]).filter(isProduction)
  const current=[...(report?.people||[]).filter(isProduction),...manual]
  const all=[...history,...current]
  for(const p of current) if(!p.manual) regroup(p,starts)
  for(const p of all) attachMatches(p,lookup)
  const index=indexPolicy(all,starts)
  if(report){
    const weeks=new Set(report.weeks)
    for(const p of manual) for(const d of Object.keys(p.edits)) weeks.add(mondayOf(d))
    report.weeks=[...weeks].sort()
  }
  return {report,current,index}
}

export function period(start,mode){
  const from=mode==='Monthly'?start.slice(0,7)+'-01':mondayOf(start)
  const to=mode==='Monthly'?new Date(Date.UTC(+from.slice(0,4),+from.slice(5,7),0)).toISOString().slice(0,10):plus(from,mode==='Weekly'?6:13)
  return {from,to}
}
export function stats(index,from,to,confirmed={}){
  const rows=[]
  for(const [id,dates] of index){
    const records=[]
    const months=new Map()
    for(const d of [...dates.keys()].sort()){
      const p=dates.get(d)
      if(!p.include || d>to) continue
      const a=punchesOn(p,d)
      const policy=calculate(p,d,a)
      const s=shift(p,d)
      const missed=p.schedule?.[d]?.status==='No call / no show'
      if(!s && !missed && !policy.code) continue
      const review=!missed && (!s || s.invalid)
      const month=d.slice(0,7)
      months.set(month,(months.get(month)??true) && !policy.code && !review)
      if(d>=from) records.push({d,p,policy,s,review})
    }
    if(!records.length) continue
    const codes=records.filter(x=>x.policy.code&&!x.review)
    const review=records.filter(x=>x.review || x.s?.pendingLate).length
    const hours=records.reduce((n,x)=>n+(x.s?.hours||0),0)
    let streak=0
    let month=to.slice(0,7)
    if(plus(to,1).slice(0,7)!==month){
      while(streak<3 && months.get(month) && confirmed[month]?.includes(id)){
        streak++
        month=plus(month+'-01',-1).slice(0,7)
      }
    }
    const full=confirmed[from+'_'+to]?.includes(id) && !codes.length && !review
    rows.push({id,name:records.at(-1).p.name,days:records.length,hours:hours.toFixed(2),review,
      status:codes.length?'Policy violations':review?'Needs review':full?'Full attendance':'No violations recorded',
      bonus:streak*2,records,codes,events:codes.map(({d,policy:q})=>d+' · '+q.type+' '+time(q.scheduled)+' · '+(q.code===q.base?q.code:q.base+' → '+q.code)+' · '+actions[q.code])})
  }
  return rows
}

export function summary(db,index,report,h){
  const slot=db.index
  const filter=db.period??={mode:'Weekly',start:report.week}
  const {from,to}=period(filter.start,filter.mode)
  const rows=stats(index,from,to,db.confirmed?.[slot])
  const html=`<section class="panel"><div class="controls"><strong>Attendance statistics</strong>
    <label>Period<select id="periodMode">${['Weekly','Biweekly','Monthly'].map(m=>'<option '+(filter.mode===m?'selected':'')+'>'+m+'</option>').join('')}</select></label>
    <label>Starting in<input type="date" id="periodStart" value="${h(filter.start)}"></label>
    <button class="secondary" id="confirmPeriod">Verify schedules</button>
    <button class="secondary" id="detailCsv" ${rows.length?'':'disabled'}>Export attendance</button>
    <button class="primary" id="attendanceCsv" ${rows.length?'':'disabled'}>Export statistics</button></div>
    <p>${from} – ${to} · ${rows.length} associates · ${rows.filter(r=>r.status==='Full attendance').length} full attendance · ${rows.filter(r=>r.events.length).length} with violations. Includes selected associates across saved imports. Verify schedules and absences before confirming full attendance. Violations reset on the first day of each calendar month. No automatic pay deductions. Verify schedules and exceptions before serving letters. Bonus suggestions require verified, violation-free calendar months.</p>
    <div class="scroll"><table><thead><tr><th>Associate</th><th>Days</th><th>Paid h</th><th>Review</th><th>Attendance</th><th>Bonus h</th><th>Policy and suggested action</th></tr></thead><tbody>
    ${rows.map((r,i)=>`<tr><td>${h(r.name)} · ${h(r.id)}</td><td>${r.days}</td><td>${r.hours}</td><td>${r.review}</td><td>${r.status}</td><td>${r.bonus}</td><td>${r.events.map((event,j)=>h(event)+(r.codes[j].policy.code==='F'?'':' <button class="secondary" data-letter="'+i+','+j+'">Download letter</button>')).join('<br>')||'—'}</td></tr>`).join('')}
    </tbody></table></div></section>`
  return {html,rows,from,to}
}
export function exportStats(info,site,agency,detail=false){
  const {from,to,rows}=info
  const lines=[['Site','Agency','From','To','ID','Associate','Recorded days','Paid hours','Review','Attendance','Suggested bonus hours','Policy and suggested actions']]
  for(const r of rows) lines.push([site,agency,from,to,r.id,r.name,r.days,r.hours,r.review,r.status,r.bonus,r.events.join(' | ')])
  if(detail){
    lines.length=0
    lines.push(['Site','Agency','ID','Associate','Date','Shift','Schedule','Source','Punches','Paid start','Break min','End','Paid h','Category','Suggested action','Exception by','Review reason'])
    for(const row of rows) for(const {p,d,s,policy:q,review} of row.records){
      const punches=punchesOn(p,d).map(n=>time(n%1440)+(n>=1440?' +1':'')).join(' ')
      const ready=s&&!review
      lines.push([site,agency,p.id,p.name,d,q.type,time(q.scheduled),q.source,punches,
        ready?time(s.start%1440)+(s.start>=1440?' +1':''):'',ready?s.rest:'',ready?time(s.end%1440)+(s.end>=1440?' +1':''):'',
        review?'Review':s?.hours.toFixed(2)??'0',review?'Pending':q.code,review?(q.conflict||'Verify punches'):actions[q.code]||'',q.approval?.name||'',p.reasons?.[d]||''])
    }
  }
  const csv=lines.map(line=>line.map(v=>'"'+String(v).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(',')).join('\r\n')
  download(['\uFEFF',csv],'text/csv;charset=utf-8',[site,agency,from,to,detail?'attendance.csv':'statistics.csv'].join(' '))
}
export function download(parts,type,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(parts,{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
