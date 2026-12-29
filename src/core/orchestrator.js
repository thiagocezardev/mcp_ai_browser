'use strict';
const fs = require('fs');
const path = require('path');
const { buildPrompt, buildFollowup, buildReviewPrompt, parseReport, extractCodeBlocks } = require('./report');
const { runChecks } = require('./checks');
const { assertAllowed } = require('./config');
const pm = require('./project-map');

/**
 * Coordena jobs: monta prompts, enfileira por provedor, guarda saídas,
 * roda checks e devolve só resumos compactos.
 * providers: { [id]: { label, run({ prompt, newChat, conversationUrl, timeoutSec }) => { text, conversationUrl }, status() } }
 */
class Orchestrator {
  constructor({ store, providers, config, hooks = {}, gitSync }) {
    this.store = store;
    this.git = gitSync || require('./git-sync');
    this.providers = providers;
    this.config = config;
    this.hooks = hooks;
    this.chains = {};
    this.pending = {};
  }

  provider(id) {
    const p = this.providers[id];
    if (!p) throw new Error(`Provedor desconhecido: ${id}. Disponíveis: ${Object.keys(this.providers).join(', ')}`);
    return p;
  }

  readContext(files = []) {
    let total = 0;
    return files.map(f => {
      assertAllowed(f, this.config);
      const content = fs.readFileSync(f, 'utf8');
      total += content.length;
      if (total > this.config.maxContextChars) throw new Error(`Contexto passa de ${this.config.maxContextChars} caracteres (maxContextChars). Envie menos arquivos.`);
      return { name: path.basename(f), content };
    });
  }

  delegate({ provider, task, criteria = [], output_format, context_files = [], new_chat = true, timeout_sec, checks = [], target_url, repo_dir, sync_wait_sec, out_dir, map, map_code }) {
    const p = this.provider(provider);
    // out_dir relativo = subpasta de <workspaceDir>/projetos
    if (out_dir && !path.isAbsolute(out_dir)) {
      if (!this.config.projectsDir) throw new Error('out_dir relativo exige "workspaceDir" no config (rode npm run setup)');
      if (out_dir.replace(/\\/g, '/').split('/').includes('..')) throw new Error('out_dir não pode conter ".."');
      out_dir = path.join(this.config.projectsDir, out_dir);
    }
    if (repo_dir) assertAllowed(repo_dir, this.config);
    if (out_dir) assertAllowed(out_dir, this.config);
    if (repo_dir && out_dir) throw new Error('Use repo_dir (builders) ou out_dir (entrega em arquivos), não os dois');
    const wantMap = map !== undefined ? !!map : !!(repo_dir || out_dir);
    const extraSections = [];
    if (out_dir) extraSections.push(pm.FILES_CONTRACT);
    if (wantMap) extraSections.push(pm.mapContract({ code: map_code }));
    if (target_url && !/^https:\/\//i.test(target_url)) throw new Error('target_url precisa começar com https://');
    const contextBlocks = this.readContext(context_files);
    const prompt = buildPrompt({ task, criteria, outputFormat: output_format, contextBlocks, extraSections });
    const job = this.store.create({
      provider, kind: p.kind === 'builder' ? 'build' : 'task', task, criteria, checks, timeoutSec: timeout_sec,
      contextFiles: context_files, targetUrl: target_url || null, repoDir: repo_dir || null, syncWaitSec: sync_wait_sec || 90,
      outDir: out_dir || null, map: wantMap
    });
    this.store.addTurn(job.id, prompt);
    this.enqueue(job.id, { newChat: new_chat !== false });
    return job.id;
  }

  followup({ job_id, message, checks }) {
    const job = this.store.get(job_id);
    if (job.status === 'queued' || job.status === 'running') throw new Error(`Job ${job_id} ainda está em ${job.status}`);
    if (checks) this.store.update(job_id, { checks });
    const reminders = [];
    if (job.outDir) reminders.push(pm.FOLLOWUP_FILES);
    if (job.map) reminders.push(pm.FOLLOWUP_MAP);
    this.store.addTurn(job_id, buildFollowup(message, reminders));
    this.enqueue(job_id, { newChat: false });
    return job_id;
  }

  crossReview({ job_id, reviewer, focus, checks = [] }) {
    const src = this.store.get(job_id);
    this.provider(reviewer);
    const { body } = parseReport(this.store.readOutput(job_id));
    const prompt = buildReviewPrompt({ task: src.task, criteria: src.criteria, output: body, focus });
    const job = this.store.create({ provider: reviewer, kind: 'review', reviewOf: job_id, task: `Revisão de ${job_id}`, criteria: [], checks });
    this.store.addTurn(job.id, prompt);
    this.enqueue(job.id, { newChat: true });
    return job.id;
  }

  enqueue(id, opts) {
    const p = this.store.get(id).provider;
    this.pending[p] = (this.pending[p] || 0) + 1;
    this.chains[p] = (this.chains[p] || Promise.resolve())
      .then(() => this.execute(id, opts))
      .catch(() => {})
      .finally(() => { this.pending[p] -= 1; });
  }

  async execute(id, { newChat }) {
    const job = this.store.get(id);
    const n = job.turn;
    const provider = this.provider(job.provider);
    this.store.updateTurn(id, n, { status: 'running', startedAt: new Date().toISOString() });
    this.store.update(id, { status: 'running' });
    if (this.hooks.onRunStart) this.hooks.onRunStart(job);
    try {
      const before = job.repoDir ? await this.git.prepare(job.repoDir) : null;
      const history = [];
      for (let i = 1; i < n; i++) {
        try { history.push({ prompt: this.store.readPrompt(id, i), output: this.store.readOutput(id, i) }); } catch { /* rodada sem saída */ }
      }
      const { text, conversationUrl } = await provider.run({
        prompt: this.store.readPrompt(id, n),
        newChat,
        conversationUrl: job.conversationUrl,
        targetUrl: n === 1 ? job.targetUrl : null,
        history,
        timeoutSec: job.timeoutSec || this.config.generationTimeoutSec
      });
      this.store.writeOutput(id, n, text);
      const parsed = parseReport(text);
      const checks = job.checks && job.checks.length ? await runChecks(parsed.body, job.checks, this.config) : null;
      const turnInfo = {
        status: 'done', finishedAt: new Date().toISOString(), outputChars: parsed.body.length,
        codeBlocks: extractCodeBlocks(parsed.body).length, report: parsed.report,
        reportError: parsed.reportError || null, checks
      };
      if (job.repoDir) {
        try { turnInfo.changes = await this.git.collectChanges(job.repoDir, before, job.syncWaitSec || 90); }
        catch (err) { turnInfo.changes = { changed: [], note: `Falha ao ler o repositório: ${err.message}` }; }
      }
      if (job.outDir) {
        const files = pm.parseFiles(parsed.body);
        const res = pm.writeFiles(job.outDir, files, this.config);
        turnInfo.changes = { changed: res.written.map(w => ({ status: w.status, path: w.path })), rejected: res.rejected, note: files.length ? undefined : 'Nenhum arquivo no formato ARQUIVO: encontrado na resposta' };
      }
      const root = job.repoDir || job.outDir;
      if (root && job.map) {
        try { turnInfo.map = pm.analyzeMap(root, (turnInfo.changes && turnInfo.changes.changed || []).map(c => c.path.split(' -> ').pop())); }
        catch (err) { turnInfo.map = { exists: false, issues: [`Falha ao analisar o mapa: ${err.message}`] }; }
      }
      this.store.updateTurn(id, n, turnInfo);
      this.store.update(id, { status: 'done', conversationUrl: conversationUrl || job.conversationUrl });
    } catch (err) {
      const status = err.code === 'NEEDS_LOGIN' ? 'needs_login' : 'failed';
      this.store.updateTurn(id, n, { status, error: err.message, finishedAt: new Date().toISOString() });
      this.store.update(id, { status, error: err.message });
      if (status === 'needs_login' && this.hooks.onNeedsAttention) this.hooks.onNeedsAttention(job);
    } finally {
      if (this.hooks.onRunEnd) this.hooks.onRunEnd(this.store.get(id));
    }
  }

  async rerunChecks({ job_id, checks, turn }) {
    const { body } = parseReport(this.store.readOutput(job_id, turn));
    return runChecks(body, checks, this.config);
  }

  /** Visão compacta para o modelo orquestrador. */
  summary(id) {
    const job = this.store.get(id);
    const t = job.turns[job.turn - 1] || {};
    const out = { job_id: job.id, kind: job.kind, provider: job.provider, status: job.status, turn: job.turn };
    if (job.reviewOf) out.review_of = job.reviewOf;
    if (job.status === 'queued') out.queue_position = this.pending[job.provider] || 0;
    if (t.error || job.error) out.error = t.error || job.error;
    if (t.status === 'done') {
      out.report = t.report;
      if (t.reportError) {
        out.report_error = t.reportError;
        try { out.preview = parseReport(this.store.readOutput(id)).body.slice(0, 400); } catch { /* sem saída */ }
      }
      if (t.checks) {
        out.checks = { all_ok: t.checks.all_ok, failed: t.checks.results.filter(r => !r.ok) };
      }
      if (t.changes) {
        out.changes = {
          files: t.changes.changed.length, shortstat: t.changes.shortstat, note: t.changes.note,
          dir: job.repoDir || job.outDir, list: t.changes.changed.slice(0, 30).map(c => `${c.status} ${c.path}`)
        };
        if (t.changes.rejected && t.changes.rejected.length) out.changes.rejected = t.changes.rejected;
      }
      if (t.map) {
        out.map = t.map.exists === false ? { exists: false, issues: t.map.issues } : {
          md_files: t.map.md_files, features: t.map.features, api_functions: t.map.api_functions,
          ok: !t.map.issues.length && !t.map.unmapped_changed.length,
          issues: t.map.issues.slice(0, 10), issues_total: t.map.issues.length,
          unmapped_changed: t.map.unmapped_changed.slice(0, 15)
        };
      }
      out.output_chars = t.outputChars;
      out.code_blocks = t.codeBlocks;
    }
    return out;
  }

  view({ job_id, view = 'report', start = 0, length = 2000, turn }) {
    if (view === 'status' || view === 'report') {
      const s = this.summary(job_id);
      if (view === 'status') { delete s.report; delete s.checks; delete s.preview; }
      return s;
    }
    if (view === 'changes') {
      const job = this.store.get(job_id);
      const t = job.turns[(turn || job.turn) - 1] || {};
      return { job_id, dir: job.repoDir || job.outDir, map: t.map, ...(t.changes || { changed: [], note: 'Sem informações de repositório nesta rodada' }) };
    }
    const { body } = parseReport(this.store.readOutput(job_id, turn));
    if (view === 'excerpt') {
      const len = Math.min(Number(length) || 2000, 8000);
      return { job_id, start, length: len, total_chars: body.length, text: body.slice(start, start + len) };
    }
    if (view === 'code_blocks') {
      return { job_id, blocks: extractCodeBlocks(body).map(({ code, ...b }) => ({ ...b, first_line: code.split('\n')[0].slice(0, 120) })) };
    }
    if (view === 'full') {
      const cap = 40000;
      return { job_id, total_chars: body.length, truncated: body.length > cap, text: body.slice(0, cap) };
    }
    throw new Error(`view inválida: ${view}`);
  }

  saveOutput({ job_id, path: target, extract = 'body', block_index = 0, overwrite = false, turn }) {
    assertAllowed(target, this.config);
    if (fs.existsSync(target) && !overwrite) throw new Error(`Arquivo já existe: ${target}. Use overwrite: true.`);
    const raw = this.store.readOutput(job_id, turn);
    let content;
    if (extract === 'full') content = raw;
    else if (extract === 'code_block') {
      const blocks = extractCodeBlocks(parseReport(raw).body);
      const b = blocks[block_index];
      if (!b) throw new Error(`Bloco de código ${block_index} não existe (há ${blocks.length})`);
      content = b.code.endsWith('\n') ? b.code : `${b.code}\n`;
    } else content = `${parseReport(raw).body}\n`;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    return { saved: target, chars: content.length };
  }

  async providersStatus() {
    const out = {};
    for (const [id, p] of Object.entries(this.providers)) {
      let st = {};
      try { st = p.status ? await p.status() : {}; } catch (err) { st = { error: err.message }; }
      out[id] = { label: p.label || id, pending_jobs: this.pending[id] || 0, ...st };
    }
    return out;
  }
}

module.exports = { Orchestrator };
