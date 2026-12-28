// Older Electron releases may not recognize a new Windows time zone ID.
// In that case the desktop process supplies Windows' active UTC offset.
export function deviceMinute(now=new Date()){
  const offset=globalThis.staffingDesktop?.deviceOffset ?? globalThis.lmsDeviceOffset ?? now.getTimezoneOffset()
  return new Date(now.getTime()-offset*60000).toISOString().slice(0,16)
}

export function validTime(value){
  return typeof value==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}
export function siteMinute(site, now = new Date()) {
  const timeZone = site === 'CAL01' ? 'America/Edmonton' : 'America/Vancouver';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function started(plan,now=new Date(),online=false){
  return !!plan?.planVersion && (!validTime(plan.startTime) || plan.date+'T'+plan.startTime<=(online ? siteMinute(plan.site, now) : deviceMinute(now)))
}
export function checkLocked(previous,next,now=new Date(),online=false){
  const key=p=>[p.site,p.date,p.shift].join('|')
  const byKey=new Map(next.map(p=>[key(p),p]))
  for(const p of previous){
    if(started(p,now,online) && JSON.stringify(byKey.get(key(p)))!==JSON.stringify(p))
      throw Error('Started shift plans cannot be changed or removed.')
  }
}

