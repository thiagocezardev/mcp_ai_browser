#!/usr/bin/env node
'use strict';
/**
 * Ponte stdio -> HTTP para clientes MCP que só falam stdio (ex.: Claude Desktop).
 * Lê porta e token do config.json do Browser IA. O app precisa estar aberto.
 * Funciona com Node 18+ ou com o próprio Electron (ELECTRON_RUN_AS_NODE=1).
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { defaultDataDir } = require('../src/core/config');

const cfgFile = process.env.BROWSER_IA_CONFIG || path.join(defaultDataDir(), 'config.json');
let cfg;
try {
  cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
} catch (err) {
  process.stderr.write(`[browser-ia-bridge] Não consegui ler ${cfgFile}. Abra o app Browser IA uma vez antes. (${err.message})\n`);
  process.exit(1);
}
const url = `http://127.0.0.1:${process.env.BROWSER_IA_MCP_PORT || cfg.port || 8765}/mcp`;

function write(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

async function forward(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const hasId = msg && msg.id !== undefined && msg.id !== null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify(msg)
    });
    if (res.status === 202 || res.status === 204) return;
    const text = await res.text();
    if (!text.trim()) return;
    if ((res.headers.get('content-type') || '').includes('text/event-stream')) {
      for (const l of text.split('\n')) if (l.startsWith('data:')) write(JSON.parse(l.slice(5)));
      return;
    }
    const data = JSON.parse(text);
    if (Array.isArray(data)) data.forEach(write); else if (data.jsonrpc) write(data);
    else if (hasId) write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: data.error || `HTTP ${res.status}` } });
  } catch (err) {
    if (hasId) write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `Browser IA indisponível em ${url}: ${err.message}. O app está aberto?` } });
  }
}

const rl = readline.createInterface({ input: process.stdin });
const inflight = new Set();
rl.on('line', line => {
  if (!line.trim()) return;
  const p = forward(line).finally(() => inflight.delete(p));
  inflight.add(p);
});
rl.on('close', async () => { await Promise.allSettled([...inflight]); process.exit(0); });
