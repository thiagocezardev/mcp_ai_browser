'use strict';
const { execFile } = require('child_process');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function git(cwd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`git ${args.join(' ')}: ${(stderr || err.message).trim().slice(0, 400)}`));
      else resolve(stdout.trim());
    });
  });
}

/** Atualiza o clone local e devolve o commit atual (antes de enviar o pedido ao construtor). */
async function prepare(repoDir) {
  await git(repoDir, ['rev-parse', '--is-inside-work-tree']);
  const dirty = await git(repoDir, ['status', '--porcelain']);
  if (dirty) throw new Error(`O clone em ${repoDir} tem alterações locais não commitadas; o pull automático ficaria bloqueado. Faça commit ou descarte antes.`);
  await git(repoDir, ['pull', '--ff-only'], 120000);
  return git(repoDir, ['rev-parse', 'HEAD']);
}

/**
 * Depois que o construtor termina, puxa o repositório até aparecer commit novo
 * (o sync com o GitHub leva alguns segundos) e resume o que mudou.
 */
async function collectChanges(repoDir, before, waitSec = 90) {
  const end = Date.now() + waitSec * 1000;
  let after = before;
  let pullError = null;
  do {
    try {
      await git(repoDir, ['pull', '--ff-only'], 120000);
      after = await git(repoDir, ['rev-parse', 'HEAD']);
      pullError = null;
    } catch (err) { pullError = err.message; }
    if (after !== before) {
      // Dá mais um tempo para commits que chegam em sequência
      await sleep(8000);
      try { await git(repoDir, ['pull', '--ff-only'], 120000); after = await git(repoDir, ['rev-parse', 'HEAD']); } catch { /* mantém */ }
      break;
    }
    await sleep(10000);
  } while (Date.now() < end);

  if (after === before) {
    return { before, after, changed: [], note: pullError ? `Falha no pull: ${pullError}` : `Nenhum commit novo em ${waitSec} s. O sync com o GitHub está ligado no projeto?` };
  }
  const nameStatus = await git(repoDir, ['diff', '--name-status', `${before}..${after}`]);
  const changed = nameStatus.split('\n').filter(Boolean).map(l => { const [status, ...rest] = l.split('\t'); return { status, path: rest.join(' -> ') }; });
  const shortstat = await git(repoDir, ['diff', '--shortstat', `${before}..${after}`]);
  const commits = (await git(repoDir, ['log', '--format=%h %s', `${before}..${after}`])).split('\n').filter(Boolean).slice(0, 20);
  return { before, after, changed, shortstat, commits };
}

module.exports = { prepare, collectChanges, git };
