'use strict';
const scripts = require('./page-scripts');

const sleep = ms => new Promise(r => setTimeout(r, ms));

class NeedsLogin extends Error {
  constructor(msg) { super(msg); this.code = 'NEEDS_LOGIN'; }
}

/**
 * Dirige a interface web de um provedor dentro de um WebContents do Electron.
 * Não usa debugger/CDP: cola o texto via evento de paste (com fallback para
 * webContents.insertText), clica em enviar e acompanha a resposta por polling.
 */
class WebProvider {
  constructor({ id, profile, webContents, log = console }) {
    this.id = id;
    this.label = profile.label;
    this.kind = profile.kind || 'chat';
    this.profile = profile;
    this.wc = webContents;
    this.log = log;
    this.busy = false;
  }

  async eval(code) {
    return this.wc.executeJavaScript(code, true);
  }

  async navigate(url) {
    try { await this.wc.loadURL(url); } catch (err) {
      // ERR_ABORTED acontece quando o próprio site redireciona; não é falha real
      if (!/ERR_ABORTED|-3/.test(String(err.message))) throw err;
    }
  }

  async probe() {
    try { return await this.eval(scripts.probe(this.profile)); } catch (err) { return { error: err.message, inputFound: false }; }
  }

  async waitUntil(fn, timeoutMs, stepMs = 500) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const st = await this.probe();
      if (fn(st)) return st;
      await sleep(stepMs);
    }
    return null;
  }

  setProfile(profile) {
    this.profile = profile;
    this.label = profile.label;
    this.kind = profile.kind || 'chat';
  }

  async inspect() {
    return this.eval(scripts.inspect(this.profile));
  }

  async status() {
    const st = await this.probe();
    return { kind: this.kind, calibrated: this.profile.calibrated !== false, logged_in: !!st.inputFound, busy: this.busy, url: st.url || this.wc.getURL() };
  }

  async run({ prompt, newChat, conversationUrl, targetUrl, timeoutSec = 600 }) {
    this.busy = true;
    try {
      if (targetUrl) { if (this.wc.getURL() !== targetUrl) await this.navigate(targetUrl); }
      else if (newChat) await this.navigate(this.profile.newChatUrl);
      else if (conversationUrl && this.wc.getURL() !== conversationUrl) await this.navigate(conversationUrl);

      const ready = await this.waitUntil(s => s.inputFound, 30000);
      if (!ready) throw new NeedsLogin(`Campo de mensagem do ${this.label} não apareceu. Faça login na aba "${this.label}" do Browser IA e tente de novo.`);
      const before = ready.responseCount;

      await this.typePrompt(prompt);
      await this.submit();

      const started = await this.waitUntil(s => s.responseCount > before || s.generating, 90000, 700);
      if (!started) throw new Error(`O ${this.label} não começou a responder em 90 s (limite de uso, captcha ou seletor desatualizado). Veja a aba do provedor ou rode inspect_provider.`);

      const text = await this.waitForCompletion(timeoutSec * 1000);
      return { text, conversationUrl: this.wc.getURL() };
    } finally {
      this.busy = false;
    }
  }

  async typePrompt(prompt) {
    const res = await this.eval(scripts.fillInput(this.profile, prompt));
    if (!res || !res.ok) throw new Error(`Não consegui preencher o campo: ${res && res.reason}`);
    await sleep(600);
    let st = await this.probe();
    // Textos longos podem virar anexo ("texto colado"): aí o campo fica vazio, mas enviar fica habilitado
    if (st.inputLen === 0 && !st.sendEnabled) {
      await this.eval(scripts.focusInput(this.profile));
      await this.wc.insertText(prompt);
      await sleep(600);
      st = await this.probe();
      if (st.inputLen === 0 && !st.sendEnabled) throw new Error('O texto não entrou no campo de mensagem (seletor de input desatualizado?)');
    }
  }

  async submit() {
    const enabled = await this.waitUntil(s => s.sendEnabled, 20000, 400);
    if (enabled && await this.eval(scripts.clickSend(this.profile))) return;
    // Fallback: Enter no campo
    await this.eval(scripts.focusInput(this.profile));
    this.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    this.wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    this.wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  }

  async waitForCompletion(timeoutMs) {
    const end = Date.now() + timeoutMs;
    let lastLen = -1;
    let stable = 0;
    while (Date.now() < end) {
      await sleep(1000);
      const st = await this.probe();
      if (st.error) continue;
      if (!st.generating && st.lastLen > 0 && st.lastLen === lastLen) stable += 1;
      else stable = 0;
      lastLen = st.lastLen;
      if (stable >= (this.profile.stableSeconds || 3)) {
        const text = await this.eval(scripts.extractLast(this.profile));
        if (text && text.trim()) return text;
      }
    }
    // Devolve o que houver, marcando que foi cortado
    const partial = await this.eval(scripts.extractLast(this.profile)).catch(() => '');
    if (partial && partial.trim()) return `${partial}\n\n[Browser IA: resposta possivelmente incompleta — tempo limite atingido]`;
    throw new Error(`Tempo limite de ${Math.round(timeoutMs / 1000)} s sem resposta completa do ${this.label}`);
  }
}

module.exports = { WebProvider, NeedsLogin };
