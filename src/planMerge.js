// Only input fields participate in a merge. savePlan recalculates the totals.
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const custom = row => ['Customer','Training','Special Tasks'].includes(row.group)

export function keyedRows(tasks) {
  const counts = new Map()
  return tasks.map(row => {
    const n = counts.get(row.group) || 0
    counts.set(row.group,n+1)
    return custom(row) && !row.rowId ? {...row,rowId:row.group+'-'+n} : row
  })
}

function rowMap(tasks) {
  let standard = 0
  return new Map(keyedRows(tasks).map(row => [row.rowId || 'standard-'+row.group+'-'+standard++,row]))
}

function combinePeople(base, mine, saved) {
  // Only combine independent additions. A renamed or removed person needs review.
  if (![mine,saved].every(list => equal(list.slice(0,base.length),base))) return
  const result = [...saved]
  for (const entry of mine.slice(base.length)) {
    const match = result.find(p => p.name.trim().toLowerCase() === entry.name.trim().toLowerCase())
    if (match && !equal(match,entry)) return
    if (!match) result.push(entry)
  }
  return result
}

export async function mergePlanInputs(base,mine,saved,choose) {
  async function field(label,old,local,remote,people=false) {
    if (equal(local,old)) return remote
    if (equal(remote,old) || equal(local,remote)) return local
    if (people) {
      const combined = combinePeople(old || [],local || [],remote || [])
      if (combined) return combined
    }
    return await choose(label,local,remote) ? local : remote
  }
  const startTime = await field('Shift start',base.startTime,mine.startTime,saved.startTime)
  const before = rowMap(base.tasks), local = rowMap(mine.tasks), remote = rowMap(saved.tasks)
  const keys = [...remote.keys()]
  for (const [key,row] of local) {
    if (remote.has(key)) continue
    const last = keys.findLastIndex(k => (remote.get(k) || local.get(k)).group === row.group)
    keys.splice(last < 0 ? keys.length : last+1,0,key)
  }
  const tasks = []
  for (const key of keys) {
    const old = before.get(key), a = local.get(key), b = remote.get(key)
    const row = b || a
    const title = 'Row '+(tasks.length+1)+' · '+(row.process || row.group)
    // Never attach one customer's values to a different customer's process.
    if (!old || !a || !b || a.group !== b.group || a.process !== b.process) {
      const selected = await field(title,old,a,b)
      if (selected) tasks.push(selected)
      continue
    }
    const merged = {}
    for (const name of new Set([...Object.keys(b),...Object.keys(a)])) {
      const value = await field(title+' · '+name,old[name],a[name],b[name],name==='assignments')
      if (value !== undefined) merged[name] = value
    }
    tasks.push(merged)
  }
  return {tasks,startTime}
}

// A second planner may save while the review dialog is open. Always recheck
// the exact plan reviewed, and reuse decisions only for unchanged conflicts.
export async function commitPlan(send,base,mine,blank,build,choose) {
  let expected = base, plan = mine
  const answers = new Map()
  async function review(label,local,remote) {
    const key = JSON.stringify([label,local,remote])
    if (!answers.has(key)) answers.set(key,await choose(label,local,remote))
    return answers.get(key)
  }
  for (let attempt=0; attempt<15; attempt++) {
    const result = await send({expected,plan})
    if (!result.conflict) return result
    expected = result.current
    if (!mine) throw Error('This plan changed. Refresh and review it before deleting.')
    if (!expected) {
      if (!await review('This plan was deleted. Recreate it?', 'Restore my plan','Keep deleted')) {
        throw Error('Plan remains deleted. Your draft is still open.')
      }
      plan = mine
      continue
    }
    if (expected.planVersion !== mine.planVersion || (base && !base.planVersion)) {
      throw Error('Plan format changed. Your draft is still open.')
    }
    const inputs = await mergePlanInputs(base || blank,mine,expected,review)
    plan = build(inputs)
  }
  throw Error('The plan is changing quickly. Your draft is safe. Try Save plan again.')
}
