'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULTS = {
  port: 8765,
  allowedDirs: [],
  generationTimeoutSec: 600,
  maxContextChars: 200000,
  commandTimeoutSec: 180,
  showTabOnRun: true,
  workspaceDir: '',
  fileBridge: true,
  disabledProviders: [],
  apiKeys: { aistudio: '', deepseek_api: '' },
  aistudioModel: 'gemini-3.8-flash',
  deepseekModel: 'deepseek-flash',
  profiles: {}
};

/** Pasta de dados padrão (igual à userData do Electron para o app "browser-ia-mcp"). */
function defaultDataDir() {
  if (process.env.BROWSER_IA_DATA_DIR) return process.env.BROWSER_IA_DATA_DIR;
  const home = require('os').homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'browser-ia-mcp');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'browser-ia-mcp');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'browser-ia-mcp');
}

function loadConfig(dataDir = defaultDataDir()) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'config.json');
  let cfg = {};
  if (fs.existsSync(file)) cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  let changed = !fs.existsSync(file);
  for (const [k, v] of Object.entries(DEFAULTS)) if (cfg[k] === undefined) { cfg[k] = v; changed = true; }
  if (!cfg.token) { cfg.token = crypto.randomBytes(24).toString('hex'); changed = true; }
  if (changed) fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  if (process.env.BROWSER_IA_MCP_PORT) cfg.port = Number(process.env.BROWSER_IA_MCP_PORT);
  return applyDerived({ ...cfg, file, dataDir });
}

/**
 * Com workspaceDir definido, jobs e projetos ficam lá (visíveis para o usuário e
 * para o agente) e a pasta entra automaticamente em allowedDirs.
 */
function applyDerived(cfg) {
  const ws = cfg.workspaceDir ? path.resolve(cfg.workspaceDir) : '';
  cfg.jobsDir = ws ? path.join(ws, 'jobs') : path.join(cfg.dataDir, 'jobs');
  cfg.projectsDir = ws ? path.join(ws, 'projetos') : null;
  const dirs = Array.isArray(cfg.allowedDirs) ? cfg.allowedDirs.slice() : [];
  if (ws && !dirs.some(d => norm(d) === norm(ws))) dirs.push(ws);
  cfg.allowedDirs = dirs;
  return cfg;
}

function norm(p) {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/** Resolve o caminho real (seguindo links) do arquivo ou, se não existir, da pasta mais próxima que exista. */
function realish(p) {
  let cur = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  try { cur = fs.realpathSync(cur); } catch { /* mantém */ }
  return path.join(cur, ...tail);
}

function isAllowedPath(p, allowedDirs) {
  if (!p || !Array.isArray(allowedDirs) || !allowedDirs.length) return false;
  const target = norm(realish(p));
  return allowedDirs.some(d => {
    const base = norm(realish(d));
    const rel = path.relative(base, target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

function assertAllowed(p, cfg) {
  if (!isAllowedPath(p, cfg.allowedDirs)) {
    const hint = cfg.allowedDirs && cfg.allowedDirs.length
      ? `Pastas liberadas: ${cfg.allowedDirs.join(' | ')}`
      : 'Nenhuma pasta liberada ainda';
    throw new Error(`Caminho fora das pastas liberadas: ${p}. ${hint}. Edite "allowedDirs" em ${cfg.file}.`);
  }
}

/** Altera config.json no disco (preservando o resto) e o objeto em memória. */
function saveConfig(cfg, mutate) {
  const raw = fs.existsSync(cfg.file) ? JSON.parse(fs.readFileSync(cfg.file, 'utf8')) : {};
  mutate(raw);
  fs.writeFileSync(cfg.file, JSON.stringify(raw, null, 2));
  for (const [k, v] of Object.entries(raw)) if (k !== 'port' || !process.env.BROWSER_IA_MCP_PORT) cfg[k] = v;
  return applyDerived(cfg);
}

module.exports = { loadConfig, saveConfig, applyDerived, defaultDataDir, isAllowedPath, assertAllowed };
