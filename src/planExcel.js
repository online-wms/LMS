import {assignmentKey,processActuals} from './planMatch.js'
import {started} from '../electron/shiftTime.mjs'
import {CFB,utils,write} from 'xlsx/xlsx.mjs'
import {shiftNameKey} from './shiftNames.js'
import {calculate,isSecurityRow} from './plan.js'

const titles=['Function','Process','Sub-Process','Unit','UPH','Volume','Hours','Actual','Gap','Associates','SoS','EoS','Notes (By Site)','Admin Notes','Notes']
const numeric=v=>v==='' || v==null?'':Number(v)
const formula=(f,v)=>({t:'n',f,v})
const colors=['123D45','D7DDE0','FFFFFF','CDEDE5','FFFF00']
const fills=colors.map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')
const formats=[[0,1,0],[1,0,0],[2,0,0],[1,0,164],[3,2,0],[3,2,164],[4,2,0],[4,0,0],[4,0,169],[3,0,169],[3,0,165],[3,0,166],[3,0,167],[3,2,168],[4,2,168],[1,0,0,true],[1,0,169,true]]
const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="6"><numFmt numFmtId="169" formatCode="hh:mm"/><numFmt numFmtId="164" formatCode="0.0;[Red](0.0);0.0"/><numFmt numFmtId="165" formatCode='hh:mm" +1"'/><numFmt numFmtId="166" formatCode='hh:mm" Review"'/><numFmt numFmtId="167" formatCode='hh:mm" +1 Review"'/><numFmt numFmtId="168" formatCode="0.00"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF123D45"/><name val="Calibri"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills}</fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFB5CACC"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${formats.length+1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${formats.map(([color,font,num,editable])=>`<xf numFmtId="${num}" fontId="${font}" fillId="${color+2}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyNumberFormat="1" applyProtection="1"><alignment vertical="center" wrapText="1"/><protection locked="${editable || color===2 || (color===4 && !font)?0:1}"/></xf>`).join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

export function planExcel({site,date,shift,startTime,tasks,planVersion},ends=new Map()) {
  const current=planVersion===2
  const locked=started({planVersion:1,site,date,startTime},new Date(),import.meta.env?.MODE==='online')
  tasks=processActuals({site,date,shift,tasks},ends)
  const clocked=tasks.some(r=>r.clockInfo)
  const totals=calculate(tasks)
  if(totals.error) throw Error(totals.error)
  const lines=[],groups=[],security=[],computed=[],endStyles=[],merges=current?['B1:N1','B2:N2']:['B1:P1','B2:P2']
  const seen=new Set()
  tasks.forEach((r,i)=>{
    const n=lines.length+4
    const result=totals.lines[i]
    const people=r.assignments?.length?r.assignments:[null]
    const common=[null,r.group,r.process||'',r.sub||'',r.unit||'',numeric(r.uph),numeric(r.volume),
      formula(`IF(AND(ISNUMBER(F${n}),F${n}>0),N(G${n})/F${n},0)`,result?.hours??0),numeric(r.actual),
      formula(`H${n}-N(I${n})`,result?.gap??0)]
    people.forEach((person,j)=>{
      const [h,m]=person?person.sos.split(':').map(Number):[]
      const row=j?Array(10).fill(null):common
      row.push(person?.name||'',person?(h*60+m)/1440:'')
      const result=person && ends.get(assignmentKey({site,date,shift},person))
      const end=result?.end
      endStyles.push(10+(end>=1440?1:0)+(result?.review?2:0))
      if(!current) row.push(end==null?(result?.review?'Review':''):end/1440)
      if(!j) {
        row.push(r.siteNotes||'',r.admin||'')
        if(!current) row.push(r.notes||'')
      }
      // Hidden columns keep the assigned total live when names are edited in Excel.
      const line=lines.length+4
      const key=shiftNameKey(person?.name)
      row[16]={t:'s',f:`LOWER(TRIM(SUBSTITUTE(K${line},CHAR(160)," ")))`,v:key}
      row[17]=formula(`IF(Q${line}="",0,--(SUMPRODUCT(--(Q$4:Q${line}=Q${line}))=1))`,key && !seen.has(key)?1:0)
      seen.add(key)
      lines.push(row)
      groups.push(r.group)
      security.push(isSecurityRow(r))
      computed.push(r.clockInfo)
    })
    if(people.length>1) for(const c of (current?'CDEFGHIJMN':'BCDEFGHIJNOP')) merges.push(c+n+':'+c+(n+people.length-1))
  })
  if(current) {
    for(let i=0;i<lines.length;){
      let next=i+1
      while(next<lines.length && groups[next]===groups[i] &&
        (['IB','IC','OB'].includes(groups[i]) || lines[next][1]==null)){
        lines[next][1]=null
        next++
      }
      if(next>i+1) merges.push('B'+(i+4)+':B'+(next+3))
      i=next
    }
  }
  const end=lines.length+3
  const sheet=utils.aoa_to_sheet([
    [null,'Shift Plan · '+site+' · '+date+' · '+shift+' · '+startTime+(current && import.meta.env?.MODE==='online'?' (site time)':' (device time)')],
    [null,clocked?'Actual = worked time less breaks. Shared shifts split equally. Amber cells exclude unverified hours.':'Hours = Volume ÷ UPH     |     Gap = Hours − Actual     |     Required H/C = ROUND(Hours ÷ 8 × 1.2, 0)'],
    [null,...(current ? titles.filter(title=>title!=='EoS' && title!=='Notes') : titles)],...lines,[],
    [,,,,,,'Total Hours',formula('SUM(H4:H'+end+')',totals.hours),'Total Gap',formula('SUM(J4:J'+end+')',totals.gap)],
    [,,,,,,'Required H/C',formula('ROUND(H'+(end+2)+'/8*1.2,0)',totals.required),'Total Actual',formula('SUM(I4:I'+end+')',totals.actual)],
    [,,,,,,'Assigned H/C',formula('SUM(R4:R'+end+')',totals.names.length)]
  ])
  sheet['!merges']=merges.map(v=>utils.decode_range(v))
  const noteKeys=current?['siteNotes','admin']:['siteNotes','admin','notes']
  const noteWidths=noteKeys.map(key=>Math.min(60,Math.max(30,...tasks.map(task=>String(task[key]||'').length+2))))
  sheet['!cols']=[2,18,46,25,22,11,19,14,14,14,28,14,...(current?[]:[20]),...noteWidths].map(wch=>({wch}))
  sheet['!cols'][16]={hidden:true}
  sheet['!cols'][17]={hidden:true}
  sheet['!rows']=Array.from({length:end+4},(_,i)=>({hpt:i===0?32:i>=3&&i<end?34:24}))
  let firstRow=3
  for(const task of tasks){
    const count=Math.max(1,task.assignments?.length || 0)
    const wrapped=noteKeys.map((key,index)=>String(task[key]||'').split('\n').reduce((lines,line)=>{
      const length=line.replace(/[^\x00-\x7f]/g,'xx').length
      return lines+Math.max(1,Math.ceil(length/(noteWidths[index]-5)))
    },0))
    const height=Math.min(409,Math.max(34,Math.ceil((Math.max(...wrapped)*17+6)/count)))
    for(let i=0;i<count;i++) sheet['!rows'][firstRow+i].hpt=height
    firstRow+=count
  }
  const book=utils.book_new()
  utils.book_append_sheet(book,sheet,'Shift Plan')
  const archive=CFB.read(new Uint8Array(write(book,{type:'array',bookType:'xlsx'})),{type:'array'})
  const zip=CFB.utils.cfb_new()
  const encode=s=>new TextEncoder().encode(s)
  for(const [i,file] of archive.FileIndex.entries()){
    if(file.type!==2 || file.name==='\x01Sh33tJ5') continue
    let content=file.content
    if(file.name==='styles.xml') content=encode(locked?styles.replaceAll('locked="0"','locked="1"'):styles)
    if(file.name==='sheet1.xml'){
      // Keep editable entries white and protect the same standards as the app.
      const xml=new TextDecoder().decode(content).replace(/<c r="([A-P])(\d+)"/g,(tag,col,num)=>{
        const n=Number(num)
        let style=1
        if(security[n-4] && 'KL'.includes(col)) style=col==='K'?16:17
        else if(security[n-4] && groups[n-4]==='Special Tasks' && 'CDEF'.includes(col)) style=16
        else if(n>=3 && n<=end && 'KL'.includes(col)) style=n===3?7:col==='K'?8:9
        else if(!current && n>=4 && n<=end && col==='M') style=endStyles[n-4]
        else if(n>=4 && n<=end && col==='I' && computed[n-4]) style=computed[n-4].pending?15:14
        else if(n===2) style=5
        else if(n===end+3 && col==='J') style=14
        else if(n>end) style=n===end+2 && 'HJ'.includes(col)?6:5
        else if(n>=4){
          const group=groups[n-4]
          const fixed=!['Customer','Special Tasks'].includes(group)
          style='HJ'.includes(col)?4:col==='B'||(fixed && 'CDEF'.includes(col) && !(group==='Training' && col==='C'))?2:3
        }
        return tag+' s="'+style+'"'
      }).replace('</sheetData>','</sheetData><sheetProtection sheet="1" password="DDD7"/>')
      content=encode(xml)
    }
    CFB.utils.cfb_add(zip,archive.FullPaths[i].replace(/^[^/]+\//,''),content)
  }
  return CFB.write(zip,{fileType:'zip',type:'array'})
}



