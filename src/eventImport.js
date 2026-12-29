import { SITES } from './parsers.js'
import { isProduction } from './exclusions.js'

const fields = ['site','date','type','shift','agency','person','severity','status','details','hoursLost']
const signature = row => JSON.stringify(fields.map(field => row[field] ?? ''))

export function exportEventsJSON({ incidents }) {
  return JSON.stringify({ incidents }, null, 2)
}

// Build a preview without applying any other section of an LMS backup.
export function mergeEvents(current, data) {
  const rows = Array.isArray(data) ? data : data?.incidents ?? data?.events
  if (!Array.isArray(rows) || !rows.length) throw Error('Choose an LMS backup or JSON file containing operational events.')
  const incidents = [...current]
  const positions = new Map(current.map((row, i) => [String(row.id), i]))
  const seen = new Set()
  const counts = new Map()
  const anonymous = []
  function count(site, action) {
    if (!counts.has(site)) counts.set(site, { added: 0, updated: 0 })
    counts.get(site)[action]++
  }
  rows.forEach((raw, i) => {
    const invalid = reason => { throw Error('Event ' + (i+1) + ' — ' + reason) }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid('expected an event object.')
    if (raw.id != null && !['string','number'].includes(typeof raw.id)) invalid('invalid ID.')
    const id = String(raw.id ?? '').trim()
    if (id && (seen.has(id) || id === 'new')) invalid('duplicate or reserved ID.')
    if (id) seen.add(id)
    const index = id ? positions.get(id) : undefined
    const old = incidents[index]
    const row = old ? {...old} : {severity:'Moderate',status:'Open',hoursLost:0}
    for (const field of fields) {
      if (!Object.hasOwn(raw,field)) continue
      const value = raw[field]
      if (field === 'hoursLost') {
        if (!['string','number'].includes(typeof value) || !Number.isFinite(Number(value)) || Number(value)<0) invalid('invalid hours lost.')
        row.hoursLost = Number(value)
      } else {
        if (typeof value !== 'string') invalid('invalid ' + field + '.')
        row[field] = value
      }
    }
    if (!SITES.includes(row.site) || (old && row.site !== old.site)) invalid('missing, unknown or conflicting site.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(Date.parse(row.date)) ||
        new Date(row.date).toISOString().slice(0,10) !== row.date) invalid('use a valid YYYY-MM-DD date.')
    if (!row.type?.trim() || !row.details?.trim()) invalid('category and details are required.')
    if (!isProduction(row)) invalid('reserved test name.')
    if (old) {
      if (signature(old) === signature(row)) return
      incidents[index] = row
      count(row.site,'updated')
    } else if (id) {
      incidents.push({...row,id,createdAt:typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()})
      count(row.site,'added')
    } else anonymous.push(row)
  })
  // Without IDs only exact matches are safe to deduplicate.
  if (anonymous.length) {
    const known = new Set(incidents.map(signature))
    for (const row of anonymous) {
      if (known.has(signature(row))) continue
      known.add(signature(row))
      incidents.push({...row,id:crypto.randomUUID(),createdAt:new Date().toISOString()})
      count(row.site,'added')
    }
  }
  return { incidents, counts }
}
