// INTPROTO-TV for Windows & Mac. Loads the live app (so it always updates by itself)
// and lets it talk to the IPTV server directly from this computer.
const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('path');
const APP_URL = process.env.INTPROTO_URL || 'https://intproto-tv.store';
const APP_HOST = new URL(APP_URL).host;
let ua = 'IPTVSmartersPro';

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 380, minHeight: 600, backgroundColor: '#060a12', title: 'INTPROTO-TV',
    icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false },
  });
  // Streams from the IPTV server: send the player identity the server expects.
  session.defaultSession.webRequest.onBeforeSendHeaders((details, cb) => {
    try { if (new URL(details.url).host !== APP_HOST && !/googleapis|gstatic|jsdelivr/.test(details.url)) details.requestHeaders['User-Agent'] = ua; } catch {}
    cb({ requestHeaders: details.requestHeaders });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).host !== APP_HOST) { e.preventDefault(); shell.openExternal(url); } });
  let retryTimer;
  const load = () => { if (!win.isDestroyed()) win.loadURL(APP_URL).catch(() => {}); };
  win.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3 || win.isDestroyed()) return;
    clearTimeout(retryTimer);
    win.setTitle('INTPROTO-TV — Connection interrupted, retrying…');
    retryTimer = setTimeout(load, 5000);
  });
  win.webContents.on('did-finish-load', () => { clearTimeout(retryTimer); win.setTitle('INTPROTO-TV'); });
  win.on('closed', () => clearTimeout(retryTimer));
  load();
}

ipcMain.handle('iptv-fetch', async (_e, url, agent) => {
  if (agent) ua = agent;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': ua }, redirect: 'follow' });
    return { status: r.status, body: await r.text() };
  } catch (e) { return { status: -1, body: String(e.message) }; }
});
ipcMain.on('iptv-ua', (_e, agent) => { if (agent) ua = agent; });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
