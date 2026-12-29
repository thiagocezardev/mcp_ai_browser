#!/usr/bin/env node
'use strict';
/**
 * Configura a pasta de trabalho do LCM AI Browser e, opcionalmente, registra a
 * ponte MCP no Claude Desktop. Nunca imprime o token.
 *
 *   node scripts/setup.js                                   (pergunta tudo no terminal)
 *   node scripts/setup.js "<pasta de trabalho>" --claude-desktop
 *   npm run setup "<pasta de trabalho>" claude-desktop      (forma que funciona no PowerShell)
 *
 * Feche o app antes e abra de novo depois.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { loadConfig, saveConfig, defaultDataDir } = require('../src/core/config');

// Aceita "--claude-desktop" ou "claude-desktop" (o PowerShell engole o "--" do npm run)
const args = process.argv.slice(2);
const FLAGS = ['claude-desktop'];
const flags = new Set(args.filter(a => FLAGS.includes(a.replace(/^--/, ''))).map(a => `--${a.replace(/^--/, '')}`));
const workspaceArg = args.find(a => !a.startsWith('--') && !FLAGS.includes(a));

function fail(msg) { console.error(`\n[erro] ${msg}\n`); process.exit(1); }
function ok(msg) { console.log(`  ok  ${msg}`); }

function perguntar(rl, texto) { return new Promise(resolve => rl.question(texto, r => resolve(r.trim()))); }

async function coletarRespostas() {
  const cfgAtual = loadConfig(defaultDataDir());
  const sugestao = cfgAtual.workspaceDir || path.join(os.homedir(), 'Documents', 'LCM AI Browser');
  if (workspaceArg) return { workspace: workspaceArg, claudeDesktop: flags.has('--claude-desktop') };
  if (!process.stdin.isTTY) fail('Informe a pasta de trabalho. Ex.: node scripts/setup.js "C:\\caminho\\LCM AI Browser" --claude-desktop');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\nA pasta de trabalho guarda o contexto dos projetos, os resultados das IAs e a fila de pedidos.');
  const resp = await perguntar(rl, `Pasta de trabalho [${sugestao}]: `);
  let claudeDesktop = flags.has('--claude-desktop');
  if (!claudeDesktop) claudeDesktop = /^s/i.test(await perguntar(rl, 'Registrar a ponte MCP no Claude Desktop? (s/N): '));
  rl.close();
  return { workspace: resp.replace(/^"|"$/g, '') || sugestao, claudeDesktop };
}

async function main() {
const { workspace, claudeDesktop } = await coletarRespostas();
const ws = path.resolve(workspace);
const projectRoot = path.resolve(__dirname, '..');
if (ws === projectRoot || ws.startsWith(projectRoot + path.sep)) fail('A pasta de trabalho não pode ficar dentro do código do app.');

console.log('\nLCM AI Browser: configuração\n');

// 1. Estrutura da pasta de trabalho
for (const sub of ['', 'jobs', 'projetos', 'contexto', 'fila']) fs.mkdirSync(path.join(ws, sub), { recursive: true });
ok(`pasta de trabalho: ${ws}`);

const readme = path.join(ws, 'LEIA-ME.md');
if (!fs.existsSync(readme)) {
  fs.writeFileSync(readme, [
    '# LCM AI Browser: pasta de trabalho',
    '',
    '| Pasta | Conteúdo |',
    '|---|---|',
    '| `jobs/` | Um diretório por tarefa delegada: `meta.json` (status, relatório, checks, diagnóstico do mapa), `prompt_N.md` e `output_N.md` |',
    '| `projetos/` | Arquivos gerados com entrega em arquivos (`out_dir` relativo, ex.: `projetos/loja`) |',
    '| `contexto/` | Arquivos de contexto **sanitizados** para anexar às tarefas (sem senhas, tokens ou dados reais de clientes) |',
    '',
    'Tudo o que entra em `jobs/` foi enviado a serviços externos ou veio deles. Não coloque credenciais aqui.',
    ''
  ].join('\n'));
  ok('LEIA-ME.md criado');
}
const gi = path.join(ws, '.gitignore');
if (!fs.existsSync(gi)) { fs.writeFileSync(gi, '# Prompts e respostas das IAs externas\njobs/\nfila/\n.env*\n*.pem\n*.key\n'); ok('.gitignore criado (ignora jobs/ e arquivos de credenciais)'); }

// 2. Config do app
const cfg = loadConfig(defaultDataDir());
const oldJobs = cfg.jobsDir;
saveConfig(cfg, raw => { raw.workspaceDir = ws; });
ok(`config atualizado: ${cfg.file} (workspaceDir)`);

// Marcador: permite que o Claude (skill) e outros clientes descubram as pastas sem perguntar de novo.
// Não contém o token.
const marcador = path.join(ws, '.lcm-ai-browser.json');
fs.writeFileSync(marcador, JSON.stringify({
  produto: 'LCM AI Browser',
  versao: require('../package.json').version,
  workspace: ws,
  app_dir: projectRoot,
  config: cfg.file,
  atualizado_em: new Date().toISOString()
}, null, 2));
ok(`marcador: ${marcador}`);

// 3. Copia jobs antigos (não apaga a origem)
const newJobs = path.join(ws, 'jobs');
if (path.resolve(oldJobs) !== path.resolve(newJobs) && fs.existsSync(oldJobs)) {
  let n = 0;
  for (const id of fs.readdirSync(oldJobs)) {
    const dst = path.join(newJobs, id);
    if (!fs.existsSync(dst)) { fs.cpSync(path.join(oldJobs, id), dst, { recursive: true }); n++; }
  }
  if (n) ok(`${n} job(s) anteriores copiados de ${oldJobs}`);
}

// 4. Claude Desktop (opcional)
if (claudeDesktop) {
  const appdata = process.env.APPDATA || '';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [];
  try {
    const pk = path.join(local, 'Packages');
    for (const d of fs.readdirSync(pk)) if (/^Claude/i.test(d)) candidates.push(path.join(pk, d, 'LocalCache', 'Roaming', 'Claude'));
  } catch { /* sem instalação da Store */ }
  candidates.push(path.join(appdata, 'Claude'));
  const dir = candidates.find(d => fs.existsSync(d)) || candidates[candidates.length - 1];
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'claude_desktop_config.json');
  let data = {};
  if (fs.existsSync(file)) {
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { fail(`${file} não é JSON válido; corrija antes.`); }
    const bak = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.copyFileSync(file, bak);
    ok(`backup: ${bak}`);
  }
  data.mcpServers = data.mcpServers || {};
  data.mcpServers['browser-ia'] = { command: process.execPath, args: [path.join(projectRoot, 'bin', 'stdio-bridge.js')] };
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  ok(`Claude Desktop: servidor "browser-ia" registrado em ${file}`);
  console.log('      Reinicie o Claude Desktop para carregar as ferramentas.');
}

console.log(`\nPronto. Feche e abra o app (npm start) e depois rode: npm run verificar\n`);
}

main().catch(err => fail(err.message));
