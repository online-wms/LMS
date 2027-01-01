import {siteMatches,recordEnd} from './planMatch.js'
import {AGENCIES,SITES,normalizeAgency} from './parsers.js'
import {prepare} from './attendance.js'
import {shift} from './clock.js'
import {isTestName,isProduction} from './exclusions.js'

const key=s=>s.trim().replace(/\s+/g,' ').toLowerCase()
export function agencyName(value){
  const name=normalizeAgency(value)
  if(isTestName(name)) return ''
  if(/^(all|company|none|null|unspecified|unknown|unassigned|default|department|dept\.?|n\/?a|\(blank\)|other)$/i.test(name) ||
    !/[\p{L}\p{N}]/u.test(name) || /^[=+@-]/.test(name) || name.length>120) return ''
  return name
}

const agencyKey=name=>key(normalizeAgency(name))
export function retiredAgency(state,site,name){
  return state.retiredAgencies?.[site]?.some(a=>agencyKey(a)===agencyKey(name))||false
}
export function activeAgencies(state,site){
  return state.clocks[site].agencies.filter(a=>!isTestName(a)&&!retiredAgency(state,site,a))
}
export function changeAgency(state,site,value,remove=false){
  const db=siteClock(state,site)
  const name=remove?value:agencyName(value)
  if(!name) throw Error('Enter a valid agency name.')
  const i=db.agencies.findIndex(a=>agencyKey(a)===agencyKey(name))
  const retired=retiredAgency(state,site,name)
  if(remove){
    if(i<0||retired) throw Error('Choose an active agency.')
    state.retiredAgencies??={}
    state.retiredAgencies[site]??=[]
    state.retiredAgencies[site].push(db.agencies[i])
    siteClock(state,site)
  }else{
    if(i>=0&&!retired) throw Error('This agency already exists.')
    if(retired) state.retiredAgencies[site]=state.retiredAgencies[site].filter(a=>agencyKey(a)!==agencyKey(name))
    db.index=i<0?db.agencies.push(name)-1:i
  }
}

export function siteClock(state,site){
  state.clocks??={}
  const db=state.clocks[site]??={agencies:[],index:0,reports:{}}
  // Existing report keys are numeric positions, so only append new names.
  for(const name of agencyList(state,site)) if(!db.agencies.some(a=>key(a)===key(name))) db.agencies.push(name)
  const active=activeAgencies(state,site)
  if(!active.includes(db.agencies[db.index])) db.index=db.agencies.indexOf(active[0])
  return db
}

export function agencyList(state,site){
  const names=new Map()
  const add=(v,source)=>{
    const name=agencyName(v)
    if(!name||names.has(key(name))) return
    const sites=site?[site]:SITES.filter(s=>!source||String(source).includes(s))
    if(sites.length && sites.every(s=>retiredAgency(state,s,name))) return
    names.set(key(name),name)
  }
  AGENCIES.forEach(a=>add(a))
  for(const s of site?[site]:SITES) {
    state.learnedAgencies?.[s]?.forEach(a=>add(a,s))
    state.clocks?.[s]?.agencies?.forEach(a=>add(a,s))
  }
  for(const rows of [state.employees,state.incidents,state.weeklyStaff,state.attendance]){
    for(const row of rows||[]) if(!site||String(row.site||'').includes(site)) add(row.agency,row.site)
  }
  return [...names.values()]
}

export function detectAgencies(db,report,merge){
  const added=[],groups=new Map()
  if(db.autoAgencies===false) return added
  for(const p of report.people){
    if(!isProduction(p)) continue
    const name=agencyName(p.dept)
    if(!name) continue
    let i=db.agencies.findIndex(a=>key(a)===key(name))
    if(i<0){
      i=db.agencies.push(name)-1
      added.push(name)
    }
    p.dept=db.agencies[i]
    if(!groups.has(i)) groups.set(i,[])
    groups.get(i).push(p)
  }
  // Never overwrite another agency's reviewed file while importing this one.
  for(const [i,people] of groups){
    if(i===db.index || (!merge && db.reports[i] && !db.reports[i].manual)) continue
    const copy=structuredClone({...report,people,dept:db.agencies[i]})
    copy.people.forEach(p=>p.include=true)
    if(merge) merge(i,copy)
    else db.reports[i]=copy
  }
  return added
}

export function workforce(state){
  const rows=[], roster=[], ends=new Map()
  for(const site of SITES){
    const db=state.clocks?.[site]
    if(!db) continue
    const lookup=siteMatches(state,site)
    db.agencies.forEach((agency,i)=>{
      if(isTestName(agency)) return
      // Recalculate policy on a copy so browsing never edits saved punches.
      const data=structuredClone({index:i,starts:db.starts,reports:{[i]:db.reports[i]},
        history:{[i]:db.history?.[i]||[]},roster:db.roster?.filter(p=>p.agency===agency)||[]})
      const {index,current}=prepare(data,agency,lookup)
      for(const p of current) if(p.include) roster.push({site,agency,name:p.name,position:p.position||'GL'})
      for(const [id,dates] of index){
        for(const [date,p] of dates){
          const day=shift(p,date)
          recordEnd(ends,p,date,day)
          if(!p.include) continue
          if(!day||day.invalid||day.hours<=0) continue
          rows.push({site,agency,date,id,name:p.name,position:p.position||'GL',shift:day.type,hours:day.hours})
        }
      }
    })
  }
  const legacy=(state.attendance||[]).filter(isProduction)
  const excluded=(state.attendance||[]).filter(r=>!isProduction(r))
  if(!rows.length&&!excluded.length) return {attendance:legacy,actualDays:state.actualDays||[],roster,ends}
  // Prefer the clock source for matching site, date and agency. Keep historical
  // records outside that coverage without writing derived rows into backups.
  const group=r=>JSON.stringify([r.site,r.date,key(normalizeAgency(r.agency))])
  const covered=new Set(rows.map(group))
  const attendance=[...legacy.filter(r=>!covered.has(group(r))),...rows]
  const touched=new Set([...rows,...excluded].map(r=>r.site+'|'+r.date))
  const actualDays=(state.actualDays||[]).filter(r=>!touched.has(r.site+'|'+r.date))
  const sums=new Map()
  for(const r of attendance){
    if(!touched.has(r.site+'|'+r.date)) continue
    const k=r.site+'|'+r.date+'|'+r.shift
    if(!sums.has(k)) sums.set(k,{site:r.site,date:r.date,shift:r.shift,actualHours:0,actualNames:[],agencies:Object.create(null)})
    const day=sums.get(k)
    day.actualHours+=r.hours
    day.actualNames.push(r.name)
    day.agencies[r.agency]=(day.agencies[r.agency]||0)+r.hours
  }
  for(const day of sums.values()) actualDays.push({...day,actualHours:+day.actualHours.toFixed(2),actualStaff:day.actualNames.length})
  return {attendance,actualDays,roster,ends}
}
