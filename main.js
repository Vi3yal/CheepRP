const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'src', 'data');
const CONFIG_PATH = path.join(__dirname, 'config.json');

let mainWindow;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1140,
    height: 700,
    minWidth: 960,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0d0f14',
    icon: path.join(__dirname, 'src', 'assets', 'logo.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// --- Window controls (frameless UI) ---
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-close', () => mainWindow?.close());

// --- Mock data endpoints ---
ipcMain.handle('get-config', () => readJson(CONFIG_PATH));

ipcMain.handle('get-news', () => readJson(path.join(DATA_DIR, 'news.json')));

ipcMain.handle('get-status', () => {
  const status = readJson(path.join(DATA_DIR, 'status.json'));
  // Небольшая мок-флуктуация онлайна, чтобы экран выглядел "живым"
  const jitter = Math.floor(Math.random() * 7) - 3;
  status.players = Math.max(0, Math.min(status.maxPlayers, status.players + jitter));
  return status;
});

// --- Mock auth ---
ipcMain.handle('auth-login', async (_event, { username }) => {
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (!username || username.trim().length < 3) {
    return { ok: false, error: 'Имя пользователя должно быть не короче 3 символов' };
  }
  return { ok: true, user: { username: username.trim(), avatarSeed: username.trim().toLowerCase() } };
});

// --- Launch game ---
ipcMain.handle('launch-game', async (_event, { connectAddress }) => {
  const url = `fivem://connect/${connectAddress}`;
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('open-external', async (_event, url) => {
  await shell.openExternal(url);
});
