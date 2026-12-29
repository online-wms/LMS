import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { mergeEvents } from '../src/eventImport.js';
import { commitPlan } from '../src/planMerge.js';

test('online accounts share three sites and saved changes have a durable audit log', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lms-online-'));
  let server;
  let origin;
  const temporaryAdmin = 'Test bootstrap password';
  const adminPassword = 'Replacement admin password';
  async function stop() {
    if (server?.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
  }
  async function start(initialPassword) {
    server = spawn(process.execPath, ['server/index.mjs'], {
      env: { ...process.env, PORT: '0', LMS_DATA_DIR: directory, LMS_INSECURE_LOCAL_ONLY: '1', LMS_ADMIN_PASSWORD: initialPassword },
      stdio: ['ignore', 'pipe', 'inherit']
    });
    const lines = createInterface({ input: server.stdout });
    const port = await Promise.race([
      once(lines, 'line').then(([line]) => /port (\d+)$/.exec(line)?.[1]),
      once(server, 'exit').then(([status]) => { throw new Error(`Server exited with ${status}`); })
    ]);
    assert.ok(port);
    origin = `http://127.0.0.1:${port}`;
  }
  function client() {
    let cookie, binding;
    return async (path, status, method = 'GET', body) => {
      const response = await fetch(`${origin}/api/${path}`, {
        method,
        headers: {
          'X-LMS-Request': '1',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(binding ? { 'X-LMS-Session': binding } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      });
      const value = response.headers.get('content-type').startsWith('application/x-ndjson') ? await response.text() : await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      if (value.binding) binding = value.binding;
      return value;
    };
  }

  try {
    await start(temporaryAdmin);
    const admin = client(), user = client();
    await user('state', 401);
    await admin('login', 200, 'POST', { username: 'Admin', password: temporaryAdmin });
    await admin('state', 403);
    await admin('password', 200, 'POST', { current: temporaryAdmin, password: adminPassword });
    await admin('login', 401, 'POST', { username: 'Admin', password: temporaryAdmin });
    const temporaryUser = 'Test temporary account password';
    await admin('accounts', 201, 'POST', { username: 'Planner', password: temporaryUser });
    const userAccount = await user('login', 200, 'POST', { username: 'planner', password: temporaryUser });
    assert.deepEqual(userAccount.sites, ['CAL01', 'VAN01', 'VAN02']);
    await user('password', 200, 'POST', { current: temporaryUser, password: 'Replacement user password' });
    await user('accounts', 403, 'POST', { username: 'Other', password: temporaryUser });
    await user('audit', 403);

    const { revision, state } = await user('state', 200);
    const date = '2099-01-01';
    state.planningDays = userAccount.sites.map(site => ({ site, date, shift: 'Day', startTime: '09:00', planVersion: 1 }));
    const key = `VAN02|${date}|Day`;
    state.overrides[key] = { actualHours: 12 };
    const saved = await user('state', 200, 'PUT', { revision, state });
    await admin('state', 409, 'PUT', { revision, state: {} });
    const changed = await admin('state', 200);
    assert.deepEqual(changed.state, state);
    changed.state.overrides[key].actualHours = 14;
    await admin('state', 200, 'PUT', changed);
    await user('state', 409, 'PUT', { revision: saved.revision, state });
    const refreshed = await user('state', 200);
    assert.equal(refreshed.state.overrides[key].actualHours, 14);
    refreshed.state.learnedCustomers = { VAN02: [['FX999', 'Example']] };
    const added = await user('state', 200, 'PUT', refreshed);
    refreshed.revision = added.revision;
    delete refreshed.state.learnedCustomers;
    const deleted = refreshed.state.planningDays.pop();
    await user('state', 200, 'PUT', refreshed);
    const remaining = await admin('state', 200);
    assert.deepEqual(remaining.state.learnedCustomers, { VAN02: [['FX999', 'Example']] });
    assert.deepEqual(remaining.state.planningDays.map(plan => plan.site), ['CAL01', 'VAN01']);
    assert.equal(remaining.state.overrides[key].actualHours, 14);
    const dayKey = `CAL01|${date}|Day`;
    const notes = { siteNotes: 'Trailer delayed\nTwo hours', adminNotes: 'Reviewed' };
    remaining.state.overrides[dayKey] = notes;
    remaining.state.retiredCustomers = { VAN02: ['FX999'], CAL01: ['FX105'] };
    remaining.state.clocks.CAL01 = { agencies: ['Example Agency'], reports: {}, index: 0 };
    remaining.state.retiredAgencies = { CAL01: ['Example Agency'] };
    await user('state', 200, 'PUT', remaining);
    const nextWeek = await admin('state', 200);
    nextWeek.state.clocks = {};
    delete nextWeek.state.retiredCustomers;
    delete nextWeek.state.retiredAgencies;
    await admin('state', 200, 'PUT', nextWeek);

    await stop();
    await start('');
    const restarted = client();
    await restarted('login', 200, 'POST', { username: 'Admin', password: adminPassword });
    const { state: restored } = await restarted('state', 200);
    assert.deepEqual(restored.overrides[dayKey], notes);
    assert.deepEqual(restored.retiredCustomers, remaining.state.retiredCustomers);
    assert.deepEqual(restored.retiredAgencies, remaining.state.retiredAgencies);
    assert.deepEqual(restored.learnedAgencies.CAL01, ['Example Agency']);
    assert.deepEqual(restored.planningDays, remaining.state.planningDays);
    const log = (await restarted('audit', 200)).trim().split('\n').map(JSON.parse);
    assert.ok(log.some(row => row.event === 'login' && row.username === 'Planner'));
    const saves = log.filter(row => row.event === 'workspace_saved');
    assert.equal(saves.length, 6);
    assert.equal(saves[4].details.customerChanges.length, 2);
    assert.deepEqual(saves[4].details.agencyChanges, [{site:'CAL01',name:'Example Agency',action:'removed'}]);
    assert.deepEqual(saves[4].details.adjustments[0].after, notes);
    assert.deepEqual(saves[4].details.agencyAdditions, [{site:'CAL01',name:'Example Agency'}]);
    assert.deepEqual(saves[2].details.additions, [{ site: 'VAN02', code: 'FX999', name: 'Example' }]);
    assert.equal(saves[3].username, 'Planner');
    assert.deepEqual(saves[3].details.plans, [{ site: 'VAN02', date, shift: 'Day', before: deleted, after: null }]);
    assert.equal(saves[0].username, 'Planner');
    assert.ok(Number.isFinite(Date.parse(saves[0].timestamp)));
    assert.deepEqual(saves[0].details.plans.map(plan => plan.site), userAccount.sites);
    assert.equal(saves[1].details.adjustments[0].before.actualHours, 12);
    assert.equal(saves[1].details.adjustments[0].after.actualHours, 14);
    const locked = await restarted('state', 200);
    locked.state.planningDays.push({site:'CAL01',date:'2020-01-01',shift:'Day',planVersion:1,startTime:'08:00'});
    await restarted('state', 200, 'PUT', locked);
    const live = await restarted('state', 200);
    const backup = {planningDays:[], incidents:[{id:'1',site:'CAL01',date:'2020-01-01',type:'Carrier Issues',details:'Late arrival'}]};
    await restarted('state', 409, 'PUT', {revision:live.revision,state:{...live.state,...backup}});
    const { incidents } = mergeEvents(live.state.incidents, backup);
    await restarted('state', 200, 'PUT', {revision:live.revision,state:{...live.state,incidents}});
    const imported = await restarted('state', 200);
    assert.deepEqual(imported.state, {...live.state,incidents});
    assert.equal(imported.state.incidents[0].details, 'Late arrival');
    const startedPlan=imported.state.planningDays.at(-1);
    await restarted('plan',409,'PUT',{expected:startedPlan,plan:null});
    const planners=await Promise.all(Array.from({length:6},async (_,i)=>{
      const username='Planner'+i;
      const session=client();
      await restarted('accounts',201,'POST',{username,password:temporaryUser});
      await session('login',200,'POST',{username,password:temporaryUser});
      await session('password',200,'POST',{current:temporaryUser,password:'Changed test password '+i});
      return session;
    }));
    const template={tasks:planners.map((_,i)=>({group:'IB',process:'Unload '+i,unit:'Pallet',uph:1})),startTime:''};
    const build=(site,day,inputs)=>({
      site,date:day,shift:'Day',planVersion:2,...inputs,
      plannedHours:inputs.tasks.reduce((n,r)=>n+Number(r.volume||0),0)
    });
    for(const shared of [false,true]){
      const day=shared?'2099-02-02':'2099-02-01';
      await Promise.all(planners.map((session,i)=>{
        const site=shared?'VAN02':userAccount.sites[i%3];
        const inputs=structuredClone(template);
        inputs.startTime='08:00';
        inputs.tasks[i].volume=String(i+1);
        const make=data=>build(site,day,data);
        return commitPlan(body=>session('plan',200,'PUT',body),null,make(inputs),template,make,
          ()=>assert.fail('Independent edits should not need a choice'));
      }));
      const after=await restarted('state',200);
      const plans=after.state.planningDays.filter(plan=>plan.date===day);
      assert.equal(plans.length,shared?1:3);
      assert.equal(plans.reduce((n,p)=>n+p.plannedHours,0),21);
      for(let i=0;i<6;i++) assert.equal(plans.find(p=>p.site===(shared?'VAN02':userAccount.sites[i%3])).tasks[i].volume,String(i+1));
      assert.deepEqual(after.state.incidents,incidents);
      assert.deepEqual(after.state.planningDays.find(p=>p.date===startedPlan.date),startedPlan);
    }
    const audit=(await restarted('audit',200)).trim().split('\n').map(JSON.parse);
    const edits=audit.filter(r=>r.event==='workspace_saved' && /^Planner\d$/.test(r.username));
    assert.equal(edits.length,12);
    assert.ok(edits.every(e=>e.details.plans.length===1));
    await restarted('logout', 200, 'POST');
    await restarted('state', 401);
  } finally {
    await stop();
    await rm(directory, { recursive: true, force: true });
  }
});
