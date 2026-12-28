import {expect,test} from 'vitest'
import {prepare,stats} from '../src/attendance.js'
import {siteMatches,assignmentKey} from '../src/planMatch.js'
import {workforce} from '../src/agencies.js'
import {shift} from '../src/clock.js'
import {planExcel} from '../src/planExcel.js'
import {read} from 'xlsx/xlsx.mjs'

const date='2026-12-07',site='CAL01'
function fixture(){
 const person={id:'11',name:'Test  Person',include:true,dept:'Speedy',edits:{},approvals:{},days:{[date]:[541,720,750,1037]}}
 const db={index:0,agencies:['Speedy'],reports:{0:{people:[person],weeks:[date],week:date}}}
 const a={name:' test person ',sos:'08:30'}
 const plan={site,date,shift:'Day',startTime:'08:00',planVersion:1,tasks:[{group:'IB',process:'Packing',unit:'Box',uph:2,assignments:[a]}]}
 const state={planningDays:[plan],clocks:{CAL01:db}}
 const evaluate=()=>prepare(db,'Speedy',siteMatches(state,site))
 const end=()=>workforce(state).ends.get(assignmentKey(plan,a))
 return {person,plan,db,state,a,evaluate,end}
}
test('uses assigned time instead of nearest estimate and keeps paid time and locked plan intact',()=>{
 const {state,plan,person,evaluate,end}=fixture()
 const before=structuredClone(plan)
 const {index}=evaluate()
 expect(shift(person,date)).toMatchObject({scheduled:510,base:'C',source:'Shift Plan',start:541,end:1037})
 expect(stats(index,date,date)[0].hours).toBe('7.77')
 expect(end()).toEqual({end:1037,review:false,minutes:466})
 expect(plan).toEqual(before)
 const sheet=read(planExcel(plan,workforce(state).ends),{type:'array'}).Sheets['Shift Plan']
 expect(sheet.M4.w).toBe('17:17')
 person.edits[date]=[541,720,750,1080]
 person.schedule={[date]:{start:541}}
 evaluate()
 expect(shift(person,date)).toMatchObject({source:'Confirmed',base:''})
 expect(end().end).toBe(1080)
 person.edits[date]=[]
 expect(end()).toBeUndefined()
})
test('matches overnight by start date and exports a numeric next-day EoS',()=>{
 const {state,plan,person,evaluate,end,a}=fixture()
 plan.shift='Night'
 a.sos='19:00'
 person.days={[date]:[1165],'2026-12-08':[30,60,360]}
 evaluate()
 expect(shift(person,date)).toMatchObject({type:'Night',base:'B',scheduled:1140})
 expect(end().end).toBe(1800)
 const sheet=read(planExcel(plan,workforce(state).ends),{type:'array'}).Sheets['Shift Plan']
 expect(sheet.M4.v).toBe(1.25)
 expect(sheet.M4.w).toContain('+1')
})
test('flags conflicting SoS, duplicate IDs and unmatched punches',()=>{
 const {db,plan,person,evaluate,end,a}=fixture()
 plan.tasks[0].assignments.push({...a})
 evaluate()
 expect(shift(person,date).base).toBe('C')
 plan.tasks[0].assignments[1].sos='09:00'
 evaluate()
 expect(shift(person,date)).toMatchObject({invalid:true,code:''})
 expect(end()).toEqual({review:true})
 plan.tasks[0].assignments.pop()
 db.reports[0].people.push({...person,id:'12'})
 evaluate()
 expect(shift(person,date).conflict).toMatch(/Duplicate/)
 expect(end()).toEqual({review:true})
 db.reports[0].people.pop()
 person.edits[date]=[541]
 expect(end()).toEqual({review:true,end:null})
})
test('isolates dates and sites, handles historical imports, preserves exceptions',()=>{
 const {plan,person,evaluate,end,db}=fixture()
 plan.site='VAN02'
 evaluate()
 expect(shift(person,date).source).toBe('Estimated')
 plan.site=site
 plan.date='2026-12-08'
 evaluate()
 expect(shift(person,date).source).toBe('Estimated')
 plan.date=date
 db.history={0:[person]}
 db.reports[0].people=[]
 person.approvals[date]={name:'Reviewer'}
 evaluate()
 expect(shift(person,date)).toMatchObject({source:'Shift Plan',code:''})
 expect(end().end).toBe(1037)
})

import {processActuals} from '../src/planMatch.js'
test('shares clock minutes among distinct sub-processes and counts duplicate assignments once',()=>{
 const {state,plan,person,a}=fixture()
 person.schedule={[date]:{paidStart:555}}
 plan.tasks[0].actual=99
 plan.tasks[0].sub='One'
 plan.tasks[0].assignments.push({...a})
 plan.tasks.push({...plan.tasks[0],sub:'Two',assignments:[{...a}]})
 plan.tasks.push({...plan.tasks[0],sub:' two ',assignments:[{...a}]})
 const ends=workforce(state).ends
 const lines=processActuals(plan,ends)
 expect(lines.map(t=>t.actual)).toEqual([233/60,233/60,0])
 expect(plan.tasks[0].actual).toBe(99)
 const sheet=read(planExcel(plan,ends),{type:'array'}).Sheets['Shift Plan']
 expect(sheet.I4.v).toBeCloseTo(233/60)
 expect(sheet.I6.v).toBeCloseTo(233/60)
 expect(sheet.J10.v).toBeCloseTo(466/60)
 expect(sheet.J10.f).toBe('SUM(I4:I7)')
})
test('adds multiple associates, subtracts multiple breaks and refreshes after review',()=>{
 const {state,plan,person,db}=fixture()
 plan.tasks[0].assignments.push({name:'More',sos:'08:30'})
 db.reports[0].people.push({...person,name:'More',id:'12',days:{[date]:[510,600,615,720,750,990]},edits:{}})
 const actual=()=>processActuals(plan,workforce(state).ends)[0]
 expect(actual().actual).toBeCloseTo((435+466)/60)
 person.edits[date]=[510]
 expect(actual().actual).toBeCloseTo(435/60)
 expect(actual().clockInfo.pending).toBe(1)
 person.edits[date]=[510,570]
 expect(actual().actual).toBeCloseTo(495/60)
})
test('handles overnight clock actuals and retains manual values when no report matches',()=>{
 const {state,plan,person,a}=fixture()
 plan.tasks[0].actual='7'
 plan.shift='Night'
 a.sos='19:00'
 expect(processActuals(plan,new Map())[0].actual).toBe('7')
 person.days={[date]:[1165],'2026-12-08':[30,60,360]}
 expect(processActuals(plan,workforce(state).ends)[0].actual).toBeCloseTo((1800-1165-30)/60)
})
