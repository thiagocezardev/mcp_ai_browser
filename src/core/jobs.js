'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const FINAL = new Set(['done', 'failed', 'needs_login']);

/** Guarda cada job em <jobsDir>/<id>/: meta.json, prompt_N.md, output_N.md. */
class JobStore extends EventEmitter {
  constructor(dir) {
    super();
    this.setMaxListeners(100);
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.jobs = new Map();
    for (const id of fs.readdirSync(dir)) {
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, id, 'meta.json'), 'utf8'));
        // Jobs interrompidos por fechamento do app não voltam sozinhos
        if (meta.status === 'queued' || meta.status === 'running') {
          meta.status = 'failed';
          meta.error = 'Interrompido: o app foi fechado durante a execução';
          fs.writeFileSync(path.join(dir, id, 'meta.json'), JSON.stringify(meta, null, 2));
        }
        this.jobs.set(id, meta);
      } catch { /* ignora pastas inválidas */ }
    }
  }

  jobDir(id) { return path.join(this.dir, id); }

  create(fields) {
    const id = `j_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
    fs.mkdirSync(this.jobDir(id), { recursive: true });
    const meta = { id, status: 'queued', createdAt: new Date().toISOString(), turns: [], conversationUrl: null, ...fields };
    this.jobs.set(id, meta);
    this._save(meta);
    return meta;
  }

  get(id) {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`Job não encontrado: ${id}`);
    return job;
  }

  list(limit = 20) {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  update(id, patch) {
    const job = Object.assign(this.get(id), patch, { updatedAt: new Date().toISOString() });
    this._save(job);
    this.emit('update', job);
    return job;
  }

  addTurn(id, prompt) {
    const job = this.get(id);
    const n = job.turns.length + 1;
    fs.writeFileSync(path.join(this.jobDir(id), `prompt_${n}.md`), prompt, 'utf8');
    job.turns.push({ n, status: 'queued', promptChars: prompt.length });
    this.update(id, { status: 'queued', turn: n, error: null });
    return n;
  }

  updateTurn(id, n, patch) {
    const job = this.get(id);
    Object.assign(job.turns[n - 1], patch);
    return this.update(id, {});
  }

  readPrompt(id, n) { return fs.readFileSync(path.join(this.jobDir(id), `prompt_${n}.md`), 'utf8'); }
  writeOutput(id, n, text) { fs.writeFileSync(path.join(this.jobDir(id), `output_${n}.md`), text, 'utf8'); }
  readOutput(id, n) {
    const job = this.get(id);
    const turn = n || job.turn;
    const file = path.join(this.jobDir(id), `output_${turn}.md`);
    if (!fs.existsSync(file)) throw new Error(`Job ${id} ainda não tem saída na rodada ${turn} (status: ${job.status})`);
    return fs.readFileSync(file, 'utf8');
  }

  /** Espera o job chegar a um estado final, até `seconds`. */
  waitFor(id, seconds) {
    const job = this.get(id);
    if (!seconds || FINAL.has(job.status)) return Promise.resolve(job);
    return new Promise(resolve => {
      const onUpdate = j => { if (j.id === id && FINAL.has(j.status)) finish(); };
      const timer = setTimeout(finish, seconds * 1000);
      const self = this;
      function finish() { clearTimeout(timer); self.off('update', onUpdate); resolve(self.get(id)); }
      this.on('update', onUpdate);
    });
  }

  _save(meta) {
    fs.writeFileSync(path.join(this.jobDir(meta.id), 'meta.json'), JSON.stringify(meta, null, 2));
  }
}

module.exports = { JobStore, FINAL };
