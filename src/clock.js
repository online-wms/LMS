import * as X from 'xlsx'
import {isTestName} from './exclusions.js'
import {validPunches,calculate,regroup,indexPolicy,defaults} from './policy.js'

export const time = n => [Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':')
const minutes = t => Number(t.slice(0,2))*60+Number(t.slice(3))

// Calendar dates are machine-local labels. UTC arithmetic avoids DST shifts.
export const plus = (date,n) => new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
const monday = date => plus(date,-((new Date(date).getUTCDay()+6)%7))
export const weekLabel = date => [date,plus(date,6)].map(d=>new Date(d).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'long'})).join(' - ')

export function readClock(data) {
  const book=X.read(data,{type:'array'})
  const sheet=book.Sheets[book.SheetNames.find(n=>n.trim()==='Attendance Record Report')]
  if(!sheet) throw Error('Choose a Standard Report with an Attendance Record Report sheet.')
  const rows=X.utils.sheet_to_json(sheet,{header:1,defval:'',blankrows:true,raw:false})
  const range=rows.findIndex(row=>row.join(' ').includes('Att. Time'))
  const [from,to=from]=rows[range]?.join(' ').match(/\d{4}-\d\d-\d\d/g)||[]
  if(!to || from>to || plus(from,30)<to) throw Error('Expected a clock range of 1–31 days.')
  const dates=[], people=[], weeks=new Set()
  for(let d=from;d<=to;d=plus(d,1)){
    if(Number(rows[range+1][dates.length])!==Number(d.slice(-2))) throw Error('Day headings do not match the clock range.')
    dates.push(d)
    weeks.add(monday(d))
  }
  for(let i=range+2;i<rows.length;i++){
    const row=rows[i]
    if(!/^ID\s*:/i.test(row[0])) continue
    const [id,name,dept]=[2,10,20].map(j=>String(row[j]??'').trim())
    if(!id || !name || isTestName(name) || isTestName(dept)) continue
    const raw=dates.map((date,j)=>{
      const value=String(rows[i+1]?.[j]||'').replace(/\s/g,'')
      const times=value.match(/(?:[01]\d|2[0-3]):[0-5]\d/g)||[]
      if(times.join('')!==value) throw Error('Invalid punch for ID '+id+' on '+date)
      return times.map(minutes)
    })
    const days=Object.fromEntries(dates.flatMap((d,j)=>raw[j].length?[[d,raw[j]]]:[]))
    const p={id,name,dept:dept||'(blank)',days,edits:{},approvals:{}}
    regroup(p)
    people.push(p)
  }
  if(!people.length) throw Error('No clock IDs or associates found.')
  indexPolicy(people,defaults)
  return {from,to,people,weeks:[...weeks],week:[...weeks].find(w=>w>=from && plus(w,6)<=to)||monday(from)}
}

// Acknowledging lateness must not waive a policy event or change payable hours.
function reviewKey(person,date,a,policy){
  return JSON.stringify([a,person.days[date]||[],policy.scheduled,policy.source,policy.type])
}

export function markReviewed(person,date){
  const a=person.edits[date]??person.days[date]
  person.reviewed??={}
  if(a?.length) person.reviewed[date]=reviewKey(person,date,a,calculate(person,date,a))
  else delete person.reviewed[date]
}

export function shift(person,date) {
  const a=person.edits[date]??person.days[date]
  if(!a?.length) return null
  const policy=calculate(person,date,a)
  const {start}=policy
  const end=a.at(-1)
  let rest=0
  for(let i=1;i<a.length-1;i+=2) rest+=a[i+1]-a[i]
  const invalid=!validPunches(person,date,a,start)
  const review=Boolean(invalid || policy.conflict || person.schedule?.[date]?.status==='No call / no show')
  const pendingLate=!!(!review && policy.lateMinutes && !policy.approval &&
    person.reviewed?.[date]!==reviewKey(person,date,a,policy))
  return {a,...policy,end,rest,invalid:review,pendingLate,needsReview:review||pendingLate,hours:review?0:Math.max(0,end-start-rest)/60}
}

export function corrected(value) {
  if(!value.trim()) return []
  const parts=value.trim().split(/\s+/)
  if(parts.length%2 || parts.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw Error('Enter paired HH:MM punches separated by spaces.')
  const a=parts.map(minutes)
  for(let i=1;i<a.length;i++) if(a[i]<a[i-1]) a[i]+=1440
  if(a.some((t,i)=>i && t<=a[i-1]) || a.at(-1)-a[0]>960) throw Error('Check punch order and duration (maximum 16 hours).')
  return a
}

