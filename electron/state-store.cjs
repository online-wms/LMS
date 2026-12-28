const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_STATE_BYTES = 50 * 1024 * 1024;

function validate(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_STATE_BYTES) throw new Error('Saved local data is too large.');
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Saved local data has an invalid format.');
  for (const field of ['planningDays', 'actualDays', 'attendance', 'employees', 'weeklyStaff', 'incidents']) {
    if (!Array.isArray(value[field])) throw new Error(`Saved local data is missing ${field}.`);
  }
  if (!value.imports || typeof value.imports !== 'object' || !value.settings || typeof value.settings !== 'object') throw new Error('Saved local data is incomplete.');
  return value;
}

// Keep the existing JSON snapshot for recovery and older installations.
// The shared revision detects an interrupted save between SQLite and the file rename.
const {checkLocked}=require('./shiftTime.mjs')
const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
function syncPlans(database,raw,read=false){
  const state=validate(raw)
  const plans=state.planningDays.filter(p=>p.planVersion)
  const revision=createHash('sha256').update(JSON.stringify(plans)).digest('hex')
  const db=new DatabaseSync(database)
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS shift_plans (
      site TEXT NOT NULL, plan_date TEXT NOT NULL, shift TEXT NOT NULL,
      planned_hours REAL NOT NULL, headcount INTEGER NOT NULL, details TEXT NOT NULL,
      PRIMARY KEY(site,plan_date,shift));
      CREATE TABLE IF NOT EXISTS snapshot(id INTEGER PRIMARY KEY, revision TEXT NOT NULL);`)
    if(db.prepare('SELECT revision FROM snapshot WHERE id=1').get()?.revision===revision){
      if(!read) return
      const records=db.prepare('SELECT details FROM shift_plans ORDER BY rowid').all().map(row=>JSON.parse(row.details))
      if(createHash('sha256').update(JSON.stringify(records)).digest('hex')===revision){
        let i=0
        state.planningDays=state.planningDays.map(p=>p.planVersion?records[i++]:p)
        return JSON.stringify(state)
      }
    }
    if(!read) checkLocked(db.prepare('SELECT details FROM shift_plans').all().map(r=>JSON.parse(r.details)),plans)
    db.exec('BEGIN IMMEDIATE; DELETE FROM shift_plans;')
    const insert=db.prepare('INSERT INTO shift_plans VALUES (?,?,?,?,?,?)')
    for(const p of plans) insert.run(p.site,p.date,p.shift,p.plannedHours,p.plannedStaff,JSON.stringify(p))
    db.prepare('INSERT OR REPLACE INTO snapshot VALUES (1,?)').run(revision)
    db.exec('COMMIT')
    return raw
  } finally { db.close() }
}


function createStateStore(userDataPath) {
  const target = path.join(userDataPath, 'staffing-evaluation-state.json');
  const database = path.join(userDataPath, 'shift-plans.sqlite');
  const previous = `${target}.previous`;
  const temporary = `${target}.tmp`;
  return {
    target,
    async load() {
      try { return syncPlans(database, await fs.readFile(target, 'utf8'), true); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async save(raw) {
      validate(raw);
      await fs.mkdir(userDataPath, { recursive: true });
      await fs.writeFile(temporary, raw, 'utf8');
      const handle = await fs.open(temporary, 'r+');
      await handle.sync();
      await handle.close();
      await fs.copyFile(target, previous).catch(error => { if (error.code !== 'ENOENT') throw error; });
      syncPlans(database, raw);
      await fs.rename(temporary, target);
      return { saved: true };
    },
    async clear() {
      await Promise.all([target, previous, temporary, database, database+'-journal'].map(file => fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; })));
      return { cleared: true };
    }
  };
}

module.exports = { createStateStore, validate };
