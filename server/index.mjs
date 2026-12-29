import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { started, validTime } from '../electron/shiftTime.mjs';
import { openDatabase, passwordHash, passwordMatches, RequestError, sites } from './database.mjs';

const root = fileURLToPath(new URL('../dist-online/', import.meta.url));
const secure = process.env.LMS_INSECURE_LOCAL_ONLY !== '1';
const host = secure ? process.env.LMS_HOST || '127.0.0.1' : '127.0.0.1';
const publicPort = Number(process.env.LMS_PUBLIC_PORT || 0);
const cookieName = secure ? '__Host-lms_session' : 'lms_session';
const sessionSeconds = 8 * 60 * 60;
const { db, transaction, audit, readState, saveState } = openDatabase(
  resolve(process.env.LMS_DATA_DIR || 'lms-data'), process.env.LMS_ADMIN_PASSWORD
);
const dummyHash = passwordHash(randomBytes(32).toString('hex'));
const attempts = new Map();

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function sessionKey(req) {
  const value = req.headers.cookie?.split(/;\s*/).find(pair => pair.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? digest(value) : '';
}

function setCookie(res, token = '') {
  res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionSeconds : 0}${secure ? '; Secure' : ''}`);
}

function createSession(account, previous) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE token = ? OR expires <= ?').run(previous, Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), account.id, Date.now() + sessionSeconds * 1000);
  return token;
}

function publicAccount(account, binding) {
  return { username: account.username, role: account.role, mustChange: Boolean(account.must_change), sites, binding };
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function readJson(req, limit = 8192) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new RequestError(415, 'Expected JSON.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      throw new RequestError(413, 'This request exceeds the LMS size limit.');
    }
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks).toString());
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new RequestError(400, 'Invalid JSON.');
  }
}

const validUsername = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{1,47}$/i.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 256;

function throttle(req, username) {
  const now = Date.now();
  const period = Math.floor(now / (5 * 60 * 1000));
  const keys = ['client:' + req.socket.remoteAddress, 'account:' + username.toLowerCase()];
  for (const [key, value] of attempts) if (value.period !== period) attempts.delete(key);
  if (attempts.size > 10_000 || keys.some((key, i) => (attempts.get(key)?.count || 0) >= (i ? 10 : 100))) {
    throw new RequestError(429, 'Too many sign-in attempts. Try again in a few minutes.');
  }
  for (const key of keys) attempts.set(key, { period, count: (attempts.get(key)?.count || 0) + 1 });
}

async function api(req, res, route) {
  if (req.method !== 'GET' && (req.headers['x-lms-request'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site')) {
    throw new RequestError(403, 'Open LMS directly to submit this request.');
  }
  const binding = sessionKey(req);
  if (route === 'POST /api/login') {
    const { username, password } = await readJson(req);
    if (!validUsername(username) || typeof password !== 'string' || password.length > 256) throw new RequestError(401, 'Invalid username or password.');
    throttle(req, username);
    const account = db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
    if (req.socket.localPort === publicPort && account?.role === 'admin' && account.must_change) {
      throw new RequestError(403, 'Finish initial Admin setup on the server before signing in here.');
    }
    if (!passwordMatches(password, account?.password || dummyHash) || !account) throw new RequestError(401, 'Invalid username or password.');
    attempts.delete('account:' + username.toLowerCase());
    const token = transaction(() => {
      const token = createSession(account, binding);
      audit(account.username, 'login');
      return token;
    });
    setCookie(res, token);
    return json(res, 200, publicAccount(account, digest(token)));
  }

  const account = db.prepare(`SELECT accounts.* FROM sessions JOIN accounts ON sessions.account_id = accounts.id
    WHERE sessions.token = ? AND sessions.expires > ?`).get(binding, Date.now());
  if (!account) throw new RequestError(401, 'Sign in to LMS to continue.');
  if (route === 'GET /api/session') return json(res, 200, publicAccount(account, binding));
  if (route !== 'GET /api/audit' && req.headers['x-lms-session'] !== binding) {
    throw new RequestError(409, 'Your session changed. Reload LMS before continuing.');
  }
  if (route === 'POST /api/logout') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(binding);
    setCookie(res);
    return json(res, 200, {});
  }
  if (route === 'POST /api/password') {
    const { current, password } = await readJson(req);
    confirmSession(binding);
    if (!validPassword(password) || current === password) throw new RequestError(400, 'Choose a different password with at least 12 characters.');
    if (typeof current !== 'string' || current.length > 256) throw new RequestError(400, 'Current password is incorrect.');
    throttle(req, account.username);
    if (!passwordMatches(current, account.password)) throw new RequestError(400, 'Current password is incorrect.');
    attempts.delete('account:' + account.username.toLowerCase());
    const token = transaction(() => {
      db.prepare('UPDATE accounts SET password = ?, must_change = 0 WHERE id = ?').run(passwordHash(password), account.id);
      db.prepare('DELETE FROM sessions WHERE account_id = ?').run(account.id);
      audit(account.username, 'password_changed');
      return createSession(account, binding);
    });
    setCookie(res, token);
    return json(res, 200, publicAccount({ ...account, must_change: 0 }, digest(token)));
  }

  if (account.must_change) throw new RequestError(403, 'Change your temporary password to continue.');
  if (route === 'GET /api/state') return json(res, 200, readState());
  if (route === 'PUT /api/plan') {
    const { expected, plan } = await readJson(req, 40 * 1024 * 1024);
    confirmSession(binding);
    const target = plan ?? expected;
    if (!target || expected === undefined || plan === undefined ||
        (plan !== null && (!plan.planVersion || !Array.isArray(plan.tasks) || !validTime(plan.startTime)))) {
      throw new RequestError(400, 'Invalid shift plan.');
    }
    // Read and commit synchronously. saveState also checks the workspace revision
    // inside the SQLite transaction and enforces the original plan locks and audit.
    const {state, revision} = readState();
    const index = state.planningDays.findIndex(p => p.site === target.site && p.date === target.date && p.shift === target.shift);
    const current = state.planningDays[index] ?? null;
    if (!isDeepStrictEqual(current, expected)) return json(res, 200, { conflict: true, current });
    if (started(current, new Date(), true) || started(plan, new Date(), true)) {
      throw new RequestError(409, 'This shift has already started.');
    }
    if (plan === null) state.planningDays.splice(index, 1);
    else if (index < 0) state.planningDays.push(plan);
    else state.planningDays[index] = plan;
    saveState(account, revision, state);
    return json(res, 200, readState());
  }
  if (route === 'PUT /api/state') {
    const { revision, state } = await readJson(req, 40 * 1024 * 1024);
    confirmSession(binding);
    return json(res, 200, saveState(account, revision, state));
  }
  if (route === 'POST /api/accounts' || route === 'GET /api/audit') {
    if (account.role !== 'admin') throw new RequestError(403, 'Admin access is required.');
    if (route === 'GET /api/audit') {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Content-Disposition': 'attachment; filename="lms-audit.jsonl"' });
      const last = db.prepare('SELECT max(id) AS id FROM audit').get().id;
      const batch = db.prepare('SELECT * FROM audit WHERE id > ? AND id <= ? ORDER BY id LIMIT 100');
      async function* log() {
        let cursor = 0;
        while (cursor < last) {
          for (const row of batch.all(cursor, last)) {
            cursor = row.id;
            yield JSON.stringify({ ...row, details: JSON.parse(row.details) }) + '\n';
          }
        }
      }
      await pipeline(log(), res);
      return;
    }
    const { username, password } = await readJson(req);
    confirmSession(binding);
    if (!validUsername(username)) throw new RequestError(400, 'Use 2–48 letters, digits, dots, hyphens or underscores for the username.');
    if (!validPassword(password)) throw new RequestError(400, 'Use a temporary password of at least 12 characters.');
    transaction(() => {
      if (db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) throw new RequestError(409, 'That username already exists.');
      db.prepare('INSERT INTO accounts(username, password, role) VALUES (?, ?, ?)').run(username, passwordHash(password), 'user');
      audit(account.username, 'account_created', { username, sites });
    });
    return json(res, 201, { username, sites });
  }
  throw new RequestError(404, 'Page not found.');
}

function confirmSession(binding) {
  if (!db.prepare('SELECT 1 FROM sessions WHERE token = ? AND expires > ?').get(binding, Date.now())) {
    throw new RequestError(401, 'Sign in to LMS to continue.');
  }
}

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
async function handleRequest(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) return await api(req, res, `${req.method} ${pathname}`);
    if (pathname === '/healthz' && req.method === 'GET') return json(res, 200, { ok: true });
    const file = pathname === '/' ? '/index.html' : pathname;
    if (!['GET', 'HEAD'].includes(req.method) || !(/^\/assets\/[\w.-]+$/.test(file) || ['/index.html', '/icon.svg', '/manifest.webmanifest'].includes(file))) {
      throw new RequestError(404, 'Page not found.');
    }
    const target = join(root, file);
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) throw new RequestError(404, 'Page not found.');
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Content-Length': info.size });
    if (req.method === 'HEAD') return res.end();
    await pipeline(createReadStream(target), res);
  } catch (error) {
    if (!(error instanceof RequestError)) console.error(error);
    if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : 'LMS could not complete the request.' });
  }
}

const server = createServer(handleRequest);
server.listen(Number(process.env.PORT || 3000), host, () => {
  console.log(`LMS listening on port ${server.address().port}`);
});

// The public tunnel has a dedicated loopback listener. Client headers cannot select the private route.
if (publicPort) {
  if (!secure) throw new Error('The public listener requires secure session cookies.');
  createServer(handleRequest).listen(publicPort, '127.0.0.1');
}
