import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { createStateStore } = require('../electron/state-store.cjs');
const folders = [];

function validState(marker = 'first') {
  return {
    version: 4, planningDays: [], actualDays: [], attendance: [], employees: [], weeklyStaff: [], incidents: [],
    overrides: { marker }, imports: { planning: null, weeklyStaff: null, timesheets: {} }, settings: { selectedSite: 'CAL01' }
  };
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map(folder => fs.rm(folder, { recursive: true, force: true })));
});

describe('installed Windows state store', () => {
  it('survives a new store instance and keeps the previous good state', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'staffing-state-'));
    folders.push(folder);
    const first = JSON.stringify(validState('first'));
    const second = JSON.stringify(validState('second'));
    await createStateStore(folder).save(first);
    await createStateStore(folder).save(second);
    expect(await createStateStore(folder).load()).toBe(second);
    expect(await fs.readFile(path.join(folder, 'staffing-evaluation-state.json.previous'), 'utf8')).toBe(first);
  });

  it('rejects incomplete data without replacing the saved state', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'staffing-state-'));
    folders.push(folder);
    const store = createStateStore(folder);
    const saved = JSON.stringify(validState());
    await store.save(saved);
    await expect(store.save('{"version":4}')).rejects.toThrow('planningDays');
    expect(await store.load()).toBe(saved);
  });

  it('clears installed state and recovery files', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'staffing-state-'));
    folders.push(folder);
    const store = createStateStore(folder);
    await store.save(JSON.stringify(validState()));
    await store.save(JSON.stringify(validState('new')));
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});

it('indexes saved plans in SQLite, recovers a missing database and protects started shifts',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'shift-state-'))
  folders.push(folder)
  const store=createStateStore(folder)
  const state=validState()
  state.planningDays.push({site:'CAL01',date:'2020-01-01',shift:'Night',planVersion:1,startTime:'21:00',plannedHours:8,plannedStaff:1,tasks:[]})
  await store.save(JSON.stringify(state))
  const file=path.join(folder,'shift-plans.sqlite')
  const db=new (require('node:sqlite').DatabaseSync)(file)
  expect(db.prepare('SELECT site,plan_date,shift,planned_hours FROM shift_plans').get()).toMatchObject({site:'CAL01',plan_date:'2020-01-01',shift:'Night',planned_hours:8})
  db.close()
  await fs.unlink(file)
  expect(await store.load()).toBe(JSON.stringify(state))
  expect((await fs.stat(file)).size).toBeGreaterThan(0)
  state.planningDays[0].plannedHours=12
  await expect(store.save(JSON.stringify(state))).rejects.toThrow(/Started shift/)
  expect(JSON.parse(await store.load()).planningDays[0].plannedHours).toBe(8)
})
