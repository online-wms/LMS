const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const { createStateStore } = require('./state-store.cjs');

function windowsOffset(){
  if(process.platform!=='win32' || Intl.DateTimeFormat().resolvedOptions().timeZone) return
  try{
    const reg=path.join(process.env.SystemRoot,'System32','reg.exe')
    const key='HKLM\\SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation'
    const value=require('node:child_process').execFileSync(reg,['query',key,'/v','ActiveTimeBias'],{encoding:'utf8',windowsHide:true})
    const match=value.match(/REG_DWORD\s+(0x[\da-f]+)/i)
    if(match) return Number(match[1])|0
  }catch(error){console.warn('Using local JavaScript clock',error.message)}
}
globalThis.lmsDeviceOffset=windowsOffset()


// Keep the installed data path across the product rename.
app.setPath('userData', path.join(app.getPath('appData'), 'Staffing Agency Evaluation'));
app.setName('LMS');
const stateStore = createStateStore(app.getPath('userData'));

const startupLog = path.join(app.getPath('userData'), 'startup.log');
function log(message) {
  try { fs.appendFileSync(startupLog, `${new Date().toISOString()} ${message}\n`); } catch (_) {}
}
log(`start version=${app.getVersion()} exe=${process.execPath} dirname=${__dirname}`);
process.on('uncaughtException', error => log(`uncaughtException ${error.stack || error}`));
process.on('unhandledRejection', error => log(`unhandledRejection ${error?.stack || error}`));

let mainWindow = null;

function trusted(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Untrusted local-data request.');
}

ipcMain.handle('staffing:load', async event => { trusted(event); return stateStore.load(); });
ipcMain.handle('staffing:save', async (event, raw) => { trusted(event); return stateStore.save(raw); });
ipcMain.handle('staffing:clear', async event => { trusted(event); return stateStore.clear(); });
ipcMain.handle('lms:check', async event => {
  trusted(event)
  const release = await require('./updates.cjs').available()
  return release?.version ?? null
})
ipcMain.handle('lms:update', async event => {
  trusted(event)
  return require('./updates.cjs').update(mainWindow)
})

function handleSquirrelEvent() {
  const event = process.argv[1];
  if (!event || !event.startsWith('--squirrel-')) return false;
  if (event === '--squirrel-obsolete') { app.quit(); return true; }
  const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  const exeName = path.basename(process.execPath);
  const action = event === '--squirrel-uninstall' ? '--removeShortcut' : '--createShortcut';
  try { spawn(updateExe, [action, exeName], { detached: true }); } catch (_) {}
  setTimeout(() => app.quit(), 1000);
  return true;
}

if (handleSquirrelEvent()) return;

function createWindow() {
  const pagePath = path.join(__dirname, '..', 'dist', 'index.html');
  log(`createWindow page=${pagePath} exists=${fs.existsSync(pagePath)}`);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#07171b',
    autoHideMenuBar: true,
    webPreferences: {
      additionalArguments: globalThis.lmsDeviceOffset==null ? [] : ['--lms-offset='+globalThis.lmsDeviceOffset],
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true
    }
  });
  require('./zoom.cjs')(mainWindow.webContents)
  mainWindow.webContents.on('did-finish-load', () => log(`did-finish-load url=${mainWindow.webContents.getURL()}`));
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => log(`did-fail-load code=${code} description=${description} url=${url}`));
  mainWindow.webContents.on('console-message', (_event, level, message) => log(`renderer-console level=${level} ${message}`));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadFile(pagePath).catch(error => log(`loadFile error=${error.stack || error}`));
  log(`window-created id=${mainWindow.id}`);
}

app.whenReady().then(() => {
  log('app-ready');
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

