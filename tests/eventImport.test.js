import {it,expect} from 'vitest'
import {mergeEvents,exportEventsJSON} from '../src/eventImport.js'

const row={id:'1',site:'VAN01',date:'2026-12-28',type:'Carrier Issues',details:'Late trailer',hoursLost:1}
it('backs up all sites without other workspace data and restores event IDs and timestamps',()=>{
  const incidents=['CAL01','VAN01','VAN02'].map((site,i)=>({
    ...row,site,id:String(i+1),createdAt:'2026-12-28T01:02:03Z',severity:'High',
    status:'Closed',details:'Line one\n备注',agency:'Example',person:'Example',shift:'Day'
  }))
  const file=JSON.parse(exportEventsJSON({incidents,settings:{selectedSite:'VAN01'},planningDays:[{}],clocks:{CAL01:{}}}))
  expect(file).toEqual({incidents})
  const restored=mergeEvents([],file)
  expect(restored.incidents).toEqual(incidents)
  expect(mergeEvents(restored.incidents,file).counts.size).toBe(0)
})
it('merges backup events across sites, preserves absent entries and does not change the original',()=>{
  const existing=[row,{...row,id:'2'}]
  const data={planningDays:[],incidents:[{id:'1',hoursLost:2},{...row,id:'3',site:'CAL01'}]}
  const {incidents,counts}=mergeEvents(existing,data)
  expect(counts.get('VAN01')).toEqual({added:0,updated:1})
  expect(counts.get('CAL01')).toEqual({added:1,updated:0})
  expect(incidents[0].hoursLost).toBe(2)
  expect(incidents[1]).toEqual(existing[1])
  expect(existing[0].hoursLost).toBe(1)
  expect(mergeEvents(incidents,data).counts.size).toBe(0)
})
it('deduplicates exact matches without IDs across both event formats',()=>{
  const anonymous={...row,id:undefined}
  const result=mergeEvents([], [anonymous,anonymous])
  expect(result.incidents).toHaveLength(1)
  expect(mergeEvents(result.incidents,{events:[anonymous]}).counts.size).toBe(0)
})
it('rejects invalid batches before writing anything',()=>{
  for(const invalid of [{hoursLost:-1},{date:'2026-02-30'},{site:'OTHER'},{details:{}}]){
    expect(()=>mergeEvents([], [row,{...row,id:'2',...invalid}])).toThrow(/Event 2/)
  }
  expect(()=>mergeEvents([row],[{...row,site:'CAL01'}])).toThrow(/site/)
  expect(()=>mergeEvents([], [row,row])).toThrow(/duplicate/)
})
