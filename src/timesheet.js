import {CFB,utils} from 'xlsx/xlsx.mjs'
import {isProduction,isTestName} from './exclusions.js'
import template from './template.json' with {type:'json'}
import {shift,plus,weekLabel,time} from './clock.js'

const xml = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const col=utils.encode_col
const paid=Array.from({length:7},(_,i)=>col(9+i*4))
const formula=(f,v)=>'<f>'+xml(f)+'</f><v>'+v+'</v>'

export function exportWeek(site,agency,week,people,{draft=false}={}){
  if(isTestName(agency)) throw Error('Select a staffing agency to export.')
  people=people.filter(isProduction)
  const offset=Math.max(0,people.length-26)
  const totals={}
  const sheetPath='xl/worksheets/sheet1.xml'
  const source=template[sheetPath]
  const rows=source.match(/<row .*?<\/row>/gs)
  const output=[draft ? rows[0].replace('Week Hours','DRAFT hours').replace('Other Information','DRAFT • Pending review') : rows[0]]
  for(let r=2;r<=31+offset;r++){
    const index=r<=27+offset ? Math.min(r,27) : r-offset
    const person=people[r-2]
    const fields={}, formulas={}
    if(person || index===29){
      Object.assign(fields,{A:site,B:agency,C:person?.name??'Waiting Hours',D:person?.position|| (person?'GL':'Offloading')})
      let sum=0
      paid.forEach((key,i)=>{
        const day=person && shift(person,plus(week,i))
        const [a,b,c]=[6,7,8].map(j=>col(j+4*i))
        if(day){
          if(day.invalid){
            if(!draft) throw Error('Review incomplete punches before exporting.')
            fields[key]='Review'
            fields.AJ=(fields.AJ||'')+plus(week,i)+' · '+day.a.map(t=>time(t%1440)).join(' ')+'  '
            totals[key]??=0
            return
          }
          fields[a]=(day.start%1440)/1440
          fields[b]=day.rest
          fields[c]=(day.end%1440)/1440
          sum+=day.hours
        }
        const start=a+r,end=c+r
        const hours='(('+end+'-'+start+')+('+end+'<'+start+'))*24-('+b+r+'/60)'
        formulas[key]=formula('IF(OR(ISBLANK('+start+'),ISBLANK('+end+')),0,'+hours+')',day?.hours||0)
        totals[key]=(totals[key]||0)+(day?.hours||0)
      })
      formulas.AI=formula('SUM('+paid.map(k=>k+r).join(',')+')',sum)
      totals.AI=(totals.AI||0)+sum
    }
    if(draft && index===30) fields.AJ="DRAFT • Totals exclude shifts marked Review"
    if(index===30) for(const [k,v] of Object.entries(totals)) formulas[k]=formula('SUM('+k+'2:'+k+(r-1)+')',v)
    const line=rows[index-1].replace(/<row r="\d+"/,'<row r="'+r+'"').replace(/<c r="([A-Z]+)\d+" s="(\d+)"(?:\/>| t="inlineStr">.*?<\/c>)/g,(original,k,s)=>{
      const tag='<c r="'+k+r+'" s="'+s+'"'
      const v=fields[k]
      if(formulas[k]) return tag+'>'+formulas[k]+'</c>'
      if(typeof v==='number') return tag+'><v>'+v+'</v></c>'
      if(v!=null) return tag+' t="inlineStr"><is><t>'+xml(v)+'</t></is></c>'
      return original.replace(/r="[A-Z]+\d+"/,'r="'+k+r+'"')
    })
    output.push(line)
  }
  const worksheet=source.replace(/<sheetData>.*?<\/sheetData>/s,()=>'<sheetData>'+output.join('')+'</sheetData>')
    .replace('A28:B28','A'+(28+offset)+':B'+(28+offset)).replace('E2:F29','E2:F'+(29+offset)).replace('A1:AJ31','A1:AJ'+(31+offset))
  const zip=CFB.utils.cfb_new()
  for(let [path,val] of Object.entries(template)){
    if(path===sheetPath) val=worksheet
    if(path==='xl/workbook.xml') val=val.replace('"WEEK"','"'+weekLabel(week)+'"')
    if(path.startsWith('docProps/')) val=val.replace(/<([:\w]+)[^>]*><\/\1>/g,'')
    const bytes=path.endsWith('.png')?Uint8Array.from(atob(val),c=>c.charCodeAt(0)):new TextEncoder().encode(val)
    CFB.utils.cfb_add(zip,path,bytes)
  }
  return CFB.write(zip,{fileType:'zip',type:'array'})
}


