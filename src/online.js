export const online = import.meta.env.MODE === 'online';
export let account;
let revision;
let pending = Promise.resolve();
let workspaceGeneration = 0;
let saveBlocked = false;

export async function request(path, method = 'GET', body) {
  const response = await fetch(`/api/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      'X-LMS-Request': '1',
      ...(account ? { 'X-LMS-Session': account.binding } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

export async function loadSharedState(prepare = state => state) {
  await pending;
  const previousQueue = pending;
  const data = await request('state');
  if (pending !== previousQueue) throw new Error('A save started during refresh. Please refresh again.');
  const state = prepare(data.state);
  revision = data.revision;
  saveBlocked = false;
  return state;
}

export function saveSharedState(state) {
  const snapshot = structuredClone(state);
  const generation = workspaceGeneration;
  const save = pending.then(async () => {
    if (generation !== workspaceGeneration) throw new Error('The workspace changed. Please retry this edit.');
    if (saveBlocked) throw new Error('Use Refresh to sync the workspace. Your shift plan drafts will be kept.');
    try {
      const result = await request('state', 'PUT', { revision, state: snapshot });
      revision = result.revision;
    } catch (error) {
      saveBlocked = error.status === 409;
      if (saveBlocked && error.message.startsWith('Someone else saved changes')) {
        throw new Error('Use Refresh and retry this edit. Your shift plan drafts will be kept.');
      }
      throw error;
    }
  });
  pending = save.catch(() => {});
  return save;
}

export function saveSharedPlan(commit, apply) {
  const save = pending.then(async () => {
    const result = await commit(body => request('plan', 'PUT', body));
    apply(result.state);
    revision = result.revision;
    workspaceGeneration++;
    saveBlocked = false;
  });
  pending = save.catch(() => {});
  return save;
}

export async function signOut(onSuccess) {
  await pending;
  await request('logout', 'POST');
  onSuccess?.();
  location.reload();
}

export function bindAccountForm(form, submit) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const status = form.querySelector('[role="status"]');
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    status.textContent = '';
    try {
      await submit(Object.fromEntries(new FormData(form)), status);
      form.reset();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

export function passwordForm(title, button) {
  return `<form class="account-form"><h2>${title}</h2>
    <label>Current password<input type="password" name="current" autocomplete="current-password" required maxlength="256"></label>
    <label>New password<input type="password" name="password" autocomplete="new-password" required minlength="12" maxlength="256"></label>
    <p role="status" aria-live="polite"></p><button class="primary" type="submit">${button}</button></form>`;
}

export async function changePassword(data) {
  account = await request('password', 'POST', data);
}

export async function requireAccount(app) {
  try {
    account = await request('session');
  } catch (error) {
    if (error.status !== 401) throw error;
    app.innerHTML = `<main class="account-gate"><form class="panel account-form"><h1>Sign in to LMS</h1>
      <label>Username<input name="username" autocomplete="username" required autofocus maxlength="48"></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label>
      <p role="status" aria-live="polite"></p><button class="primary" type="submit">Sign in</button></form></main>`;
    await new Promise(resolve => bindAccountForm(app.querySelector('form'), async data => {
      account = await request('login', 'POST', data);
      resolve();
    }));
  }
  if (!account.mustChange) return;
  app.innerHTML = `<main class="account-gate"><section class="panel">${passwordForm('Replace your temporary password', 'Set password')}<button class="text-button" id="cancelSignIn">Sign out</button></section></main>`;
  const form = app.querySelector('form');
  app.querySelector('#cancelSignIn').onclick = () => signOut().catch(error => {
    form.querySelector('[role="status"]').textContent = error.message;
  });
  await new Promise(resolve => bindAccountForm(form, async data => {
    await changePassword(data);
    resolve();
  }));
}
