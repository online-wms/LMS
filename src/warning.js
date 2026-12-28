import {period} from './attendance.js'
import {time} from './clock.js'

const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function warningLetter({p,d,s,policy:q,review},site,agency){
  if(review || !['A','B','C','D','E'].includes(q.code)) throw Error('This record is not eligible for a warning letter.')
  const {from,to}=period(d,'Monthly')
  const title=({D:'First written warning',E:'Final written warning'})[q.code]||'Attendance warning'
  const incident=p.schedule?.[d]?.status ||
    'Clock-in at '+time(s.a[0])+' for the '+time(q.scheduled)+' scheduled start'
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>${title}</title>
  <style>body{font:16px/1.55 Georgia,serif;color:#152b31;max-width:680px;margin:5% auto;padding:1em}
  header{border-bottom:2px solid #176459;font:bold 14px Arial;padding-bottom:1em}
  small{font:14px Arial}footer{margin-top:3em;line-height:3}</style>
  <header>LMS &nbsp; / &nbsp; ${escape(site)} &nbsp; / &nbsp; ${escape(agency)}</header>
  <h1>${title}</h1>
  <p>To ${escape(p.name)} (ID ${escape(p.id)})<br>Issued on ____________________</p>
  <p>This letter records an attendance violation on ${escape(d)} during the ${escape(q.type.toLowerCase())} shift.</p>
  <p><strong>${escape(incident)}</strong>${q.source==='Estimated'&&!p.schedule?.[d]?.status?' (estimated schedule, confirm before issue)':''}</p>
  <p>Policy category ${q.base===q.code?q.base:q.base+' escalated to '+q.code}<br>
  Evaluation month from ${escape(from)} through ${escape(to)}</p>
  <p>Please arrive by your assigned start time, record all punches and notify your supervisor promptly if you cannot attend. If the record is incorrect or an exception applies, please contact your supervisor for review.</p>
  <p>This warning does not reduce your hours worked.</p>
  <footer>Supervisor ____________________________ Date ______________<br>
  Receipt acknowledged __________________ Date ______________</footer></html>`
}
