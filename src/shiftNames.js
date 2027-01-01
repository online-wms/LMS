import {isTestName} from './exclusions.js'

export const shiftNameKey = name => String(name ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()

export function uniqueNames(names) {
  const people=new Map()
  for(const name of names){
    const key=shiftNameKey(name)
    if(key && !isTestName(key) && !people.has(key)) people.set(key,name.trim())
  }
  return [...people.values()]
}

export const assignedNames = tasks => uniqueNames(tasks.flatMap(task=>(task.assignments || []).map(a=>a.name)))
