'use strict';
const { exec } = require('child_process');
const { extractCodeBlocks } = require('./report');
const { assertAllowed } = require('./config');

function tail(text, n = 1500) {
  const t = String(text || '');
  return t.length > n ? `…${t.slice(-n)}` : t;
}

function runCommand(command, cwd, timeoutSec) {
  return new Promise(resolve => {
    exec(command, { cwd, timeout: timeoutSec * 1000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, killed: !!(err && err.killed), out: `${stdout}${stderr ? `\n${stderr}` : ''}` });
    });
  });
}

/**
 * Roda validações sobre o corpo da resposta (sem o RELATORIO).
 * Tipos: contains, not_contains, regex, min_chars, max_chars, json, code_blocks_min, command.
 */
async function runChecks(body, checks = [], cfg = {}) {
  const results = [];
  for (const c of checks) {
    const r = { type: c.type, ok: false };
    try {
      switch (c.type) {
        case 'contains': r.ok = body.includes(String(c.value)); r.detail = `contém "${c.value}"`; break;
        case 'not_contains': r.ok = !body.includes(String(c.value)); r.detail = `não contém "${c.value}"`; break;
        case 'regex': {
          const hit = new RegExp(c.pattern, c.flags || '').test(body);
          const expect = c.expect !== false;
          r.ok = hit === expect; r.detail = `/${c.pattern}/ ${expect ? 'deve' : 'não deve'} casar`; break;
        }
        case 'min_chars': r.ok = body.length >= Number(c.value); r.detail = `${body.length} ≥ ${c.value}`; break;
        case 'max_chars': r.ok = body.length <= Number(c.value); r.detail = `${body.length} ≤ ${c.value}`; break;
        case 'code_blocks_min': {
          const n = extractCodeBlocks(body).length;
          r.ok = n >= Number(c.value); r.detail = `${n} blocos de código ≥ ${c.value}`; break;
        }
        case 'json': {
          let src = body.trim();
          const blocks = extractCodeBlocks(body);
          if (!/^[[{]/.test(src) && blocks.length) src = blocks[Number(c.block_index || 0)]?.code || src;
          const data = JSON.parse(src);
          const missing = (c.required_keys || []).filter(k => !(data && Object.prototype.hasOwnProperty.call(data, k)));
          r.ok = missing.length === 0;
          r.detail = missing.length ? `chaves ausentes: ${missing.join(', ')}` : 'JSON válido';
          break;
        }
        case 'command': {
          if (!c.command) throw new Error('command é obrigatório');
          if (!c.cwd) throw new Error('cwd é obrigatório para command');
          assertAllowed(c.cwd, cfg);
          const t = Math.min(Number(c.timeout_sec || cfg.commandTimeoutSec || 180), 900);
          const out = await runCommand(c.command, c.cwd, t);
          r.ok = out.code === 0 && !out.killed;
          r.detail = `exit ${out.code}${out.killed ? ' (tempo esgotado)' : ''}`;
          if (!r.ok) r.output_tail = tail(out.out);
          break;
        }
        default: throw new Error(`tipo de check desconhecido: ${c.type}`);
      }
    } catch (err) {
      r.ok = false; r.detail = `erro: ${err.message}`;
    }
    results.push(r);
  }
  return { all_ok: results.every(r => r.ok), results };
}

module.exports = { runChecks };
