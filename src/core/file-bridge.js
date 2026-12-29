'use strict';
/**
 * Canal alternativo ao HTTP: fila de arquivos na pasta de trabalho.
 *   <workspace>/fila/entrada/<id>.json  ->  { "tool": "delegate_task", "arguments": { ... } }
 *   <workspace>/fila/saida/<id>.json    <-  { "id", "ok", "result" | "error", "finishedAt" }
 * O pedido processado vai para fila/processados/. Usa as mesmas ferramentas do
 * servidor MCP (mesmas validações), via transporte em memória.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');

const MAX_BYTES = 1024 * 1024;

async function startFileBridge({ dir, buildServer, intervalMs = 1000, log = console }) {
  const inDir = path.join(dir, 'entrada');
  const outDir = path.join(dir, 'saida');
  const doneDir = path.join(dir, 'processados');
  for (const d of [inDir, outDir, doneDir]) fs.mkdirSync(d, { recursive: true });

  const server = buildServer();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  const client = new Client({ name: 'fila-de-arquivos', version: '1' });
  await client.connect(ct);

  const busy = new Set();
  const write = (id, data) => {
    const tmp = path.join(outDir, `${id}.json.tmp`);
    fs.writeFileSync(tmp, JSON.stringify({ id, ...data, finishedAt: new Date().toISOString() }, null, 2));
    fs.renameSync(tmp, path.join(outDir, `${id}.json`));
  };

  async function handle(name) {
    const id = name.replace(/\.json$/i, '').replace(/[^\w.-]/g, '_');
    const file = path.join(inDir, name);
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < 300) return; // ainda sendo escrito
      busy.add(name);
      if (st.size > MAX_BYTES) throw new Error('pedido maior que 1 MB');
      const req = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.renameSync(file, path.join(doneDir, `${id}.json`));
      if (req.tool === 'tools/list') {
        const { tools } = await client.listTools();
        write(id, { ok: true, result: tools.map(t => ({ name: t.name, description: t.description })) });
        return;
      }
      if (!req.tool || typeof req.tool !== 'string') throw new Error('campo "tool" ausente');
      const r = await client.callTool({ name: req.tool, arguments: req.arguments || {} });
      const text = (r.content || []).map(c => c.text || '').join('');
      if (r.isError) write(id, { ok: false, error: text });
      else { let result; try { result = JSON.parse(text); } catch { result = text; } write(id, { ok: true, result }); }
    } catch (err) {
      try { if (fs.existsSync(file)) fs.renameSync(file, path.join(doneDir, `${id}.json`)); } catch { /* ignora */ }
      write(id, { ok: false, error: err.message });
    } finally {
      busy.delete(name);
    }
  }

  const timer = setInterval(() => {
    let names = [];
    try { names = fs.readdirSync(inDir).filter(n => n.toLowerCase().endsWith('.json')); } catch { return; }
    for (const n of names) if (!busy.has(n)) handle(n).catch(e => log.error && log.error('[fila]', e));
  }, intervalMs);

  return { stop: () => { clearInterval(timer); client.close(); server.close(); } };
}

module.exports = { startFileBridge };
