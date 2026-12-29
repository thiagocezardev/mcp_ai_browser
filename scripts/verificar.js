#!/usr/bin/env node
'use strict';
/**
 * Verifica se o LCM AI Browser está no ar e se os arquivos estão sendo salvos.
 * Nunca imprime o token.
 *
 *   npm run verificar
 *   node scripts/verificar.js --teste aistudio   (job real e minúsculo: a IA cria verificacao/ok.txt)
 *   npm run verificar teste aistudio             (mesma coisa, forma que funciona no PowerShell)
 */
const fs = require('fs');
const path = require('path');
const { loadConfig, defaultDataDir } = require('../src/core/config');

const args = process.argv.slice(2);
const ti = args.findIndex(a => a === '--teste' || a === 'teste');
const testProvider = ti >= 0 ? args[ti + 1] : null;
let problems = 0;
const ok = m => console.log(`  ok    ${m}`);
const bad = m => { problems++; console.log(`  FALHA ${m}`); };
const info = m => console.log(`        ${m}`);

async function rpc(cfg, method, params) {
  const res = await fetch(`http://127.0.0.1:${cfg.port}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params })
  });
  if (res.status === 401) throw new Error('token recusado (config.json diferente do app em execução?)');
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.result;
}
async function tool(cfg, name, a = {}) {
  const r = await rpc(cfg, 'tools/call', { name, arguments: a });
  if (r.isError) throw new Error(r.content[0].text);
  return JSON.parse(r.content[0].text);
}

(async () => {
  console.log('\nLCM AI Browser: verificação\n');
  const cfg = loadConfig(defaultDataDir());
  info(`config: ${cfg.file}`);

  // 1. Pasta de trabalho
  console.log('\n[pasta de trabalho]');
  if (!cfg.workspaceDir) bad('workspaceDir não definido: rode npm run setup -- "<pasta>"');
  else {
    const ws = cfg.workspaceDir;
    if (!fs.existsSync(ws)) bad(`não existe: ${ws}`);
    else {
      ok(ws);
      const probe = path.join(ws, `.teste-escrita-${process.pid}.tmp`);
      try { fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); ok('escrita permitida'); } catch (e) { bad(`sem permissão de escrita: ${e.message}`); }
      if (fs.existsSync(path.join(ws, '.lcm-ai-browser.json'))) ok('marcador .lcm-ai-browser.json presente (o Claude descobre a pasta sozinho)');
      else bad('marcador .lcm-ai-browser.json ausente: rode node scripts/setup.js de novo');
    }
  }
  info(`allowedDirs: ${cfg.allowedDirs.join(' | ') || '(nenhuma)'}`);

  // 2. App e MCP
  console.log('\n[app e MCP]');
  let online = false;
  try {
    const init = await rpc(cfg, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verificar', version: '1' } });
    const tools = (await rpc(cfg, 'tools/list', {})).tools.map(t => t.name);
    ok(`MCP respondendo em 127.0.0.1:${cfg.port} (${init.serverInfo.name} ${init.serverInfo.version}, ${tools.length} ferramentas)`);
    online = true;
    const st = await tool(cfg, 'providers_status');
    const providers = st.providers || st;
    if (st.workspace) {
      if (cfg.workspaceDir && st.workspace.dir !== cfg.workspaceDir) bad(`o app em execução usa outra pasta (${st.workspace.dir || 'padrão do AppData'}): feche e abra o app`);
      else ok(`app gravando jobs em ${st.workspace.jobs}`);
    } else bad('o app em execução é de uma versão anterior: feche e abra o app');
    for (const [id, p] of Object.entries(providers)) {
      const flags = [p.logged_in ? 'logado' : 'NÃO logado', p.calibrated === false ? 'não calibrado' : null, p.model ? `modelo ${p.model}` : null].filter(Boolean).join(', ');
      console.log(`  ${p.logged_in ? 'ok   ' : 'aviso'} ${id.padEnd(13)} ${flags}`);
    }
  } catch (e) {
    bad(`MCP indisponível: ${e.cause ? e.cause.code || e.cause.message : e.message}. O app está aberto?`);
  }

  // 3. Arquivos dos jobs
  console.log('\n[arquivos dos jobs]');
  const jobsDir = cfg.jobsDir;
  const ids = fs.existsSync(jobsDir) ? fs.readdirSync(jobsDir).filter(d => fs.existsSync(path.join(jobsDir, d, 'meta.json'))) : [];
  if (!ids.length) info(`nenhum job ainda em ${jobsDir}`);
  const metas = ids.map(id => JSON.parse(fs.readFileSync(path.join(jobsDir, id, 'meta.json'), 'utf8'))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
  for (const m of metas) {
    const miss = [];
    for (const t of m.turns || []) {
      if (!fs.existsSync(path.join(jobsDir, m.id, `prompt_${t.n}.md`))) miss.push(`prompt_${t.n}.md`);
      if (t.status === 'done' && !fs.existsSync(path.join(jobsDir, m.id, `output_${t.n}.md`))) miss.push(`output_${t.n}.md`);
      const root = m.repoDir || m.outDir;
      if (t.status === 'done' && root && t.changes) {
        for (const c of t.changes.changed || []) {
          if (c.status === 'D') continue;
          const p = c.path.split(' -> ').pop();
          if (!fs.existsSync(path.join(root, ...p.split('/')))) miss.push(p);
        }
      }
    }
    const last = (m.turns || [])[m.turns.length - 1] || {};
    const extra = [last.changes ? `${(last.changes.changed || []).length} arquivo(s) no projeto` : null, last.map ? `mapa: ${last.map.exists === false ? 'ausente' : `${(last.map.issues || []).length} problema(s)`}` : null].filter(Boolean).join(', ');
    if (miss.length) bad(`${m.id} ${m.provider} ${m.status}: faltando ${miss.slice(0, 5).join(', ')}${miss.length > 5 ? '…' : ''}`);
    else console.log(`  ok    ${m.id} ${String(m.provider).padEnd(10)} ${m.status.padEnd(11)} ${extra}`);
  }

  // 4. Teste real (opcional)
  if (testProvider) {
    console.log(`\n[teste real com ${testProvider}]`);
    if (!online) bad('pulado: MCP indisponível');
    else if (!cfg.projectsDir) bad('pulado: workspaceDir não definido');
    else {
      try {
        const r = await tool(cfg, 'delegate_task', {
          provider: testProvider, map: false, out_dir: 'verificacao', wait_seconds: 50,
          task: 'Teste de integração. Crie um único arquivo chamado ok.txt cujo conteúdo seja apenas a palavra OK.',
          checks: [{ type: 'contains', value: 'ok.txt' }]
        });
        let s = r;
        for (let i = 0; i < 6 && (s.status === 'queued' || s.status === 'running'); i++) s = await tool(cfg, 'get_job', { job_id: r.job_id, wait_seconds: 50 });
        const file = path.join(cfg.projectsDir, 'verificacao', 'ok.txt');
        if (s.status !== 'done') bad(`job ${r.job_id}: ${s.status}${s.error ? ` (${s.error})` : ''}`);
        else if (fs.existsSync(file) && /OK/i.test(fs.readFileSync(file, 'utf8'))) ok(`job ${r.job_id}: arquivo salvo em ${file}`);
        else bad(`job ${r.job_id} terminou, mas ${file} não foi criado (a IA não usou o formato ARQUIVO:)`);
      } catch (e) { bad(e.message); }
    }
  }

  console.log(problems ? `\n${problems} problema(s) encontrado(s).\n` : '\nTudo certo.\n');
  process.exit(problems ? 1 : 0);
})();
