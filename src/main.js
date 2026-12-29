'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, clipboard, shell } = require('electron');
const path = require('path');
const { loadConfig, saveConfig } = require('./core/config');
const { JobStore } = require('./core/jobs');
const { Orchestrator } = require('./core/orchestrator');
const { startHttpServer, buildServer } = require('./core/mcp-server');
const { startFileBridge } = require('./core/file-bridge');
const { WebProvider } = require('./providers/web-provider');
const { GeminiApiProvider } = require('./providers/gemini-api-provider');
const { OpenAICompatProvider } = require('./providers/openai-compat-provider');
const baseProfiles = require('./providers/profiles');

const HEADER = 96;

// Sem "Electron/x.y" no user agent: alguns sites recusam login em navegadores embutidos.
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|browser-ia-mcp)\/\S+/g, '');

if (!app.requestSingleInstanceLock()) app.quit();

let win;
let config;
let store;
let orch;
let active = 'gemini';
const views = {};
const providers = {};

function profilesFromConfig() {
  const out = {};
  const overrides = config.profiles || {};
  // Perfis base + perfis novos definidos só no config (precisam de "home")
  for (const id of new Set([...Object.keys(baseProfiles), ...Object.keys(overrides)])) {
    if ((config.disabledProviders || []).includes(id)) continue;
    const p = { ...(baseProfiles[id] || { kind: 'chat', calibrated: false, input: [], send: [], stop: [], responseContainer: [], responseContent: [] }), ...(overrides[id] || {}) };
    if (!p.home) continue;
    p.label = p.label || id;
    p.newChatUrl = p.newChatUrl || p.home;
    out[id] = p;
  }
  return out;
}

const admin = {
  web(id) {
    const p = providers[id];
    if (!p || !views[id]) throw new Error(`${id} não é um provedor web`);
    return p;
  },
  async inspect(id) { return this.web(id).inspect(); },
  async update(id, patch) {
    const p = this.web(id);
    saveConfig(config, raw => { raw.profiles = raw.profiles || {}; raw.profiles[id] = { ...(raw.profiles[id] || {}), ...patch }; });
    const merged = { ...p.profile, ...patch };
    p.setProfile(merged);
    sendState();
    return { provider: id, saved_to: config.file, profile: merged };
  },
  async open(id, url) {
    if (!/^https:\/\//i.test(String(url))) throw new Error('Use uma URL https://');
    const p = this.web(id);
    showTab(id);
    await p.navigate(url);
    return { provider: id, url: views[id].webContents.getURL() };
  }
};

function sendState() {
  if (!win || win.isDestroyed()) return;
  const wc = views[active] && views[active].webContents;
  win.webContents.send('browser:state', {
    active,
    tabs: Object.keys(views).map(id => ({ id, label: providers[id].label, busy: providers[id].busy, calibrated: providers[id].profile.calibrated !== false })),
    url: wc ? wc.getURL() : '',
    title: wc ? wc.getTitle() : '',
    loading: wc ? wc.isLoading() : false
  });
}

function sendJobs() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('jobs:update', store.list(8).map(j => ({ id: j.id, provider: j.provider, status: j.status, turn: j.turn, task: String(j.task || '').slice(0, 60) })));
}

function layout() {
  const [width, height] = win.getContentSize();
  for (const v of Object.values(views)) v.setBounds({ x: 0, y: HEADER, width, height: Math.max(0, height - HEADER) });
}

function showTab(id) {
  if (!views[id]) return;
  active = id;
  for (const [k, v] of Object.entries(views)) v.setVisible(k === id);
  sendState();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, title: 'Browser IA',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  for (const [id, profile] of Object.entries(profilesFromConfig())) {
    const ses = session.fromPartition(`persist:${id}`);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'));
    const view = new WebContentsView({ webPreferences: { session: ses, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    win.contentView.addChildView(view);
    views[id] = view;
    providers[id] = new WebProvider({ id, profile, webContents: view.webContents });
    view.webContents.loadURL(profile.home);
    ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']
      .forEach(ev => view.webContents.on(ev, () => { if (id === active) sendState(); }));
  }
  // Provedores pagos/por API só entram se houver chave: o padrão é usar as abas web gratuitas
  const hasKey = id => !!(((config.apiKeys || {})[id]) || '').trim() && !(config.disabledProviders || []).includes(id);
  if (hasKey('aistudio')) {
    providers.aistudio = new GeminiApiProvider({ id: 'aistudio', getConfig: () => config });
  }
  if (hasKey('deepseek_api')) {
    providers.deepseek_api = new OpenAICompatProvider({
      id: 'deepseek_api', label: 'DeepSeek (API)', baseUrl: 'https://api.deepseek.com',
      modelKey: 'deepseekModel', defaultModel: 'deepseek-flash', envKey: 'DEEPSEEK_API_KEY', getConfig: () => config
    });
  }
  if (!views[active]) active = Object.keys(views)[0];
  layout();
  showTab(active);
  win.on('resize', layout);
  win.webContents.on('did-finish-load', () => { sendState(); sendJobs(); });
}

function start() {
  config = loadConfig(app.getPath('userData'));
  store = new JobStore(config.jobsDir);
  createWindow();
  orch = new Orchestrator({
    store, providers, config,
    hooks: {
      onRunStart: job => { if (config.showTabOnRun && views[job.provider]) showTab(job.provider); sendState(); },
      onRunEnd: () => sendState(),
      onNeedsAttention: job => { if (views[job.provider]) showTab(job.provider); win.show(); win.focus(); }
    }
  });
  store.on('update', sendJobs);
  const server = startHttpServer({ config, orch, store, admin });
  if (config.workspaceDir && config.fileBridge !== false) {
    startFileBridge({ dir: path.join(config.workspaceDir, 'fila'), buildServer: () => buildServer({ orch, store, admin }) })
      .catch(err => win.webContents.send('app:error', `Fila de arquivos não iniciou: ${err.message}`));
  }
  server.on('error', err => {
    win.webContents.send('app:error', `Servidor MCP não subiu na porta ${config.port}: ${err.message}`);
  });
}

app.whenReady().then(start);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

const activeWc = () => views[active] && views[active].webContents;
const normalizeUrl = v => { const s = String(v || '').trim(); return /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`; };

ipcMain.handle('tab:select', (_e, id) => showTab(id));
ipcMain.handle('browser:navigate', (_e, url) => activeWc() && activeWc().loadURL(normalizeUrl(url)).catch(() => {}));
ipcMain.handle('browser:back', () => { const wc = activeWc(); if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); });
ipcMain.handle('browser:forward', () => { const wc = activeWc(); if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); });
ipcMain.handle('browser:reload', () => activeWc() && activeWc().reload());
ipcMain.handle('app:info', () => ({ port: config.port, configFile: config.file, allowedDirs: config.allowedDirs }));
ipcMain.handle('app:copy-claude-code', () => {
  clipboard.writeText(`claude mcp add --transport http browser-ia http://127.0.0.1:${config.port}/mcp --header "Authorization: Bearer ${config.token}"`);
  return true;
});
ipcMain.handle('app:open-config', () => shell.openPath(config.file));
ipcMain.handle('app:open-jobs', () => shell.openPath(config.jobsDir));
