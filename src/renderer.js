(() => {
  const SESSION_KEY = 'cheeprp.session';

  const screenLogin = document.getElementById('screen-login');
  const screenMain = document.getElementById('screen-main');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const loginSubmit = document.getElementById('login-submit');
  const loginGuest = document.getElementById('login-guest');
  const loginSteam = document.getElementById('login-steam');

  const userAvatar = document.getElementById('user-avatar');
  const userName = document.getElementById('user-name');

  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');

  const btnPlay = document.getElementById('btn-play');
  const playLabel = document.getElementById('play-label');
  const playProgress = document.getElementById('play-progress');
  const playProgressFill = document.getElementById('play-progress-fill');
  const playProgressLabel = document.getElementById('play-progress-label');

  document.getElementById('btn-min').addEventListener('click', () => window.cheeprp.minimizeWindow());
  document.getElementById('btn-close').addEventListener('click', () => window.cheeprp.closeWindow());
  document.getElementById('btn-discord').addEventListener('click', async () => {
    const cfg = await window.cheeprp.getConfig();
    window.cheeprp.openExternal(cfg.discordUrl);
  });

  // ---------- Auth ----------
  function saveSession(user) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  }

  function loadSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  }

  function enterApp(user) {
    userName.textContent = user.username;
    userAvatar.innerHTML = user.avatarUrl
      ? `<img src="${escapeHtml(user.avatarUrl)}" alt="">`
      : `<span>${user.username.slice(0, 1).toUpperCase()}</span>`;
    screenLogin.hidden = true;
    screenMain.hidden = false;
    initMain();
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    loginSubmit.disabled = true;
    loginSubmit.textContent = 'Входим…';

    const username = document.getElementById('username').value;
    const result = await window.cheeprp.login(username);

    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Войти';

    if (!result.ok) {
      loginError.textContent = result.error;
      loginError.hidden = false;
      return;
    }

    saveSession(result.user);
    enterApp(result.user);
  });

  loginGuest.addEventListener('click', () => {
    const guest = { username: `Гость${Math.floor(1000 + Math.random() * 9000)}` };
    saveSession(guest);
    enterApp(guest);
  });

  loginSteam.addEventListener('click', async () => {
    loginError.hidden = true;
    loginSteam.disabled = true;
    loginGuest.disabled = true;
    loginSubmit.disabled = true;
    loginSteam.textContent = 'Ожидаем вход в Steam…';

    const result = await window.cheeprp.loginSteam();

    loginSteam.disabled = false;
    loginGuest.disabled = false;
    loginSubmit.disabled = false;
    loginSteam.textContent = 'Войти через Steam';

    if (!result.ok) {
      loginError.textContent = result.error;
      loginError.hidden = false;
      return;
    }

    saveSession(result.user);
    enterApp(result.user);
  });

  // ---------- Main screen ----------
  let mainInitialized = false;
  let cachedConfig = null;

  async function initMain() {
    if (mainInitialized) return;
    mainInitialized = true;

    setupTabs();
    cachedConfig = await window.cheeprp.getConfig();
    document.getElementById('connect-address').value = cachedConfig.connectAddress;

    await refreshStatus();
    setInterval(refreshStatus, 15000);

    await loadNews();

    btnPlay.addEventListener('click', handlePlay);
  }

  function setupTabs() {
    const items = document.querySelectorAll('.sidebar-item[data-tab]');
    items.forEach((item) => {
      item.addEventListener('click', () => {
        items.forEach((i) => i.classList.remove('is-active'));
        item.classList.add('is-active');
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('is-active'));
        document.getElementById(`tab-${item.dataset.tab}`).classList.add('is-active');
      });
    });
  }

  async function refreshStatus() {
    const status = await window.cheeprp.getStatus();

    statusDot.classList.toggle('is-online', status.online);
    statusDot.classList.toggle('is-offline', !status.online);
    statusText.textContent = status.online
      ? `Онлайн: ${status.players}/${status.maxPlayers}`
      : 'Сервер недоступен';

    document.getElementById('stat-status').textContent = status.online ? 'Онлайн' : 'Оффлайн';
    document.getElementById('stat-players').textContent = `${status.players} / ${status.maxPlayers}`;
    document.getElementById('stat-queue').textContent = status.queue > 0 ? status.queue : 'Нет очереди';
    document.getElementById('stat-ping').textContent = `${status.pingMs} мс`;
  }

  async function loadNews() {
    const news = await window.cheeprp.getNews();
    const list = document.getElementById('news-list');

    if (!news.length) {
      list.innerHTML = '<p class="news-empty">Новостей пока нет.</p>';
      return;
    }

    list.innerHTML = news
      .map(
        (item) => `
        <article class="news-card">
          <div class="news-card-head">
            <span class="news-tag">${escapeHtml(item.tag)}</span>
            <span class="news-date">${formatDate(item.date)}</span>
          </div>
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.body)}</p>
        </article>`
      )
      .join('');
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ---------- Play flow ----------
  const CHECK_STEPS = [
    { pct: 20, label: 'Проверка файлов игры…' },
    { pct: 45, label: 'Проверка ресурсов CheepRP…' },
    { pct: 75, label: 'Загрузка недостающих ассетов…' },
    { pct: 100, label: 'Готово! Запускаем FiveM…' },
  ];

  async function handlePlay() {
    btnPlay.disabled = true;
    playLabel.textContent = 'Подготовка…';
    playProgress.hidden = false;

    for (const step of CHECK_STEPS) {
      playProgressFill.style.width = `${step.pct}%`;
      playProgressLabel.textContent = step.label;
      await sleep(500);
    }

    const result = await window.cheeprp.launchGame(cachedConfig.connectAddress);

    await sleep(400);
    playProgress.hidden = true;
    playProgressFill.style.width = '0%';
    btnPlay.disabled = false;
    playLabel.textContent = 'Играть';

    if (!result.ok) {
      playLabel.textContent = 'Ошибка запуска';
      setTimeout(() => (playLabel.textContent = 'Играть'), 2500);
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------- Restore session, if any ----------
  const existingSession = loadSession();
  if (existingSession) enterApp(existingSession);
})();
