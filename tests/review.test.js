import {it,expect} from 'vitest'
import * as X from 'xlsx'
import {plus,time,shift,markReviewed} from '../src/clock.js'
import {clockView} from '../src/clockView.js'
import {prepare,stats} from '../src/attendance.js'
import {exportWeek} from '../src/timesheet.js'
import {siteMatches} from '../src/planMatch.js'
import {stageClockReports} from '../src/clockImport.js'

const week='2026-12-21',date='2026-12-27',site='CAL01'
const worker=()=>({id:'12',dept:'Speedy',name:'Demo',include:true,days:{[date]:[517,860,893,1245]},edits:{},approvals:{}})
function fixture(){
  const p=worker()
  const report={people:[p],dept:p.dept,week,weeks:[week],from:week,to:date,reviewOnly:true}
  const db={agencies:[p.dept],index:0,reports:{0:report}}
  const state={settings:{selectedSite:site},clocks:{[site]:db},planningDays:[]}
  const view=()=>clockView(state,String)
  return {p,db,state,report,view}
}
it.each([false,true])('late punches stay payable and reviewable, with plan %s',planned=>{
  const {p,db,state,view}=fixture()
  if(planned) state.planningDays.push({site,date,planVersion:2,shift:'Day',tasks:[{assignments:[{name:p.name,sos:'08:30'}]}]})
  const html=view()
  expect(html).toContain('7 min late')
  expect(html).toContain('Export Final Timesheet')
  expect(html).toContain('11.58 h')
  expect(shift(p,date)).toMatchObject({invalid:false,needsReview:true,source:planned?'Shift Plan':'Estimated'})
  const summary=()=>stats(prepare(db,p.dept,siteMatches(state,site)).index,week,date)[0]
  expect(summary().review).toBe(1)
  markReviewed(p,date)
  expect(view()).toContain('No shifts need review')
  expect(summary()).toMatchObject({hours:'11.58',review:0,status:'Policy violations'})
  expect(shift(p,date).code).toBe('A')
  p.schedule={[date]:{start:500}}
  expect(view()).toContain('17 min late')
  p.approvals[date]={name:'Test'}
  expect(view()).toContain('No shifts need review')
  expect(shift(p,date).code).toBe('')
  delete p.approvals[date]
  expect(view()).toContain('17 min late')
})
it('retains acknowledgments on repeat imports but reopens changed punches',()=>{
  const {p,db,report,view}=fixture()
  view()
  markReviewed(p,date)
  const incoming={...report,people:[worker()]}
  const merged=()=>stageClockReports(db,[structuredClone(incoming)]).staged.reports[0].people[0]
  expect(shift(merged(),date).needsReview).toBe(false)
  incoming.people[0].days[date][0]++
  expect(shift(merged(),date).needsReview).toBe(true)
})
it('shows the authoritative archived day once and respects newer corrections',()=>{
  const {p,db,report,view}=fixture()
  db.history={0:[worker(),p]}
  report.people=[]
  report.weeks=['2026-12-28']
  expect(view()).toContain('value="2026-12-21"')
  expect(view().match(/7 min late/g)).toHaveLength(1)
  markReviewed(p,date)
  expect(view()).toContain('No shifts need review')
  report.people=[worker()]
  expect(view().match(/7 min late/g)).toHaveLength(1)
  report.people[0].edits[date]=[]
  expect(view()).toContain('No shifts need review')
})
it('does not remove unresolved invalid punches on approval or acknowledgment',()=>{
  const {p,view}=fixture()
  p.days[date]=[517]
  p.approvals[date]={name:'Test'}
  markReviewed(p,date)
  expect(view()).toContain('Export Draft Timesheet')
  expect(shift(p,date)).toMatchObject({invalid:true,needsReview:true,hours:0})
})
it('flags late overnight starts using the scheduled day, not the paid override',()=>{
  const p=worker()
  p.days[date]=[5,60,90,420]
  p.schedule={[date]:{start:1410,paidStart:10}}
  expect(shift(p,date)).toMatchObject({lateMinutes:35,needsReview:true,start:10})
  p.days[date][0]=1410
  p.days[date]=[1410,1500,1530,1800]
  delete p.schedule[date].paidStart
  expect(shift(p,date).needsReview).toBe(false)
})
it.each([false,true])('formats every employee time including expanded rows, draft %s',draft=>{
  const people=Array.from({length:36},(_,i)=>{
    const p=worker()
    const a=[[510,720,750,958],[570,720,742,989],[1380,1470,1500,1810],[0,120,150,480]][i%4]
    p.edits=Object.fromEntries(Array.from({length:7},(_,j)=>[plus(week,j),a]))
    return p
  })
  const book=X.read(exportWeek(site,'Speedy',week,people,{draft}),{type:'array',cellNF:true})
  const s=book.Sheets[book.SheetNames[0]]
  people.forEach((p,i)=>{
    for(let j=0;j<7;j++){
      const cell=c=>s[X.utils.encode_col(6+4*j+c)+(i+2)]
      const a=p.edits[plus(week,j)]
      for(const [c,m] of [[0,a[0]],[2,a[3]]]){
        expect(cell(c).t).toBe('n')
        expect(cell(c).w).toBe(time(m%1440))
        expect(cell(c).v).toBeCloseTo((m%1440)/1440)
      }
      expect(cell(1).w).toBe(String(a[2]-a[1]))
      expect(cell(3).w).toBe(((a[3]-a[0]-a[2]+a[1])/60).toFixed(2))
      expect(cell(3).f).toContain('ISBLANK')
    }
  })
})
