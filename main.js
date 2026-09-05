const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');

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

// --- Steam login (OpenID 2.0) ---
// Пользователь логинится на настоящей странице steamcommunity.com в отдельном
// окне; лаунчер никогда не видит пароль или Steam Guard, а получает только
// подтверждённый Steam-ответ с SteamID64.
ipcMain.handle('auth-steam-login', async () => {
  try {
    const user = await steamOpenIdLogin();
    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

function steamOpenIdLogin() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    let authWindow;
    let settled = false;

    const finish = (fn) => {
      if (settled) return;
      settled = true;
      server.close();
      if (authWindow && !authWindow.isDestroyed()) authWindow.close();
      fn();
    };

    server.on('request', (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body style="font-family:sans-serif">Вход выполнен, это окно можно закрыть.</body></html>');

      verifySteamOpenId(url.searchParams)
        .then(fetchSteamProfile)
        .then((user) => finish(() => resolve(user)))
        .catch((err) => finish(() => reject(err)));
    });

    server.on('error', (err) => finish(() => reject(err)));

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const returnTo = `http://127.0.0.1:${port}/callback`;
      const params = new URLSearchParams({
        'openid.ns': 'http://specs.openid.net/auth/2.0',
        'openid.mode': 'checkid_setup',
        'openid.return_to': returnTo,
        'openid.realm': returnTo,
        'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
        'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
      });

      authWindow = new BrowserWindow({
        width: 480,
        height: 680,
        parent: mainWindow,
        modal: true,
        autoHideMenuBar: true,
        title: 'Вход через Steam',
        webPreferences: { contextIsolation: true, nodeIntegration: false },
      });
      authWindow.loadURL(`https://steamcommunity.com/openid/login?${params.toString()}`);
      authWindow.on('closed', () => {
        authWindow = undefined;
        finish(() => reject(new Error('Окно входа через Steam закрыто')));
      });
    });
  });
}

// Проверяем ответ Steam на его же сервере (openid.mode=check_authentication),
// чтобы исключить подделку redirect-параметров, и достаём SteamID64 из claimed_id.
function verifySteamOpenId(searchParams) {
  return new Promise((resolve, reject) => {
    const verifyParams = new URLSearchParams();
    for (const [key, value] of searchParams.entries()) {
      if (key.startsWith('openid.')) verifyParams.append(key, value);
    }
    verifyParams.set('openid.mode', 'check_authentication');

    const body = verifyParams.toString();
    const req = https.request(
      {
        hostname: 'steamcommunity.com',
        path: '/openid/login',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (!/is_valid\s*:\s*true/.test(data)) {
            reject(new Error('Steam не подтвердил вход'));
            return;
          }
          const claimedId = searchParams.get('openid.claimed_id') || '';
          const match = claimedId.match(/\/id\/(\d{17})$/);
          if (!match) {
            reject(new Error('Не удалось определить SteamID'));
            return;
          }
          resolve(match[1]);
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// Публичная XML-страница профиля не требует Steam Web API ключа и отдаёт
// только открытые данные (никнейм, аватар) для уже подтверждённого SteamID.
function fetchSteamProfile(steamId) {
  return new Promise((resolve) => {
    https
      .get(`https://steamcommunity.com/profiles/${steamId}/?xml=1`, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          const nameMatch = data.match(/<steamID><!\[CDATA\[(.*?)\]\]><\/steamID>/);
          const avatarMatch = data.match(/<avatarFull><!\[CDATA\[(.*?)\]\]><\/avatarFull>/);
          resolve({
            username: nameMatch ? nameMatch[1] : `Steam ${steamId}`,
            steamId,
            avatarUrl: avatarMatch ? avatarMatch[1] : null,
            provider: 'steam',
          });
        });
      })
      .on('error', () => resolve({ username: `Steam ${steamId}`, steamId, provider: 'steam' }));
  });
}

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
