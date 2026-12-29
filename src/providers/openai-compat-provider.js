'use strict';
/**
 * Provedor para APIs no formato OpenAI Chat Completions (DeepSeek e afins).
 * config.json: "apiKeys": { "<id>": "..." } e o modelo em "<modelKey>".
 */
class OpenAICompatProvider {
  constructor({ id, label, baseUrl, modelKey, defaultModel, envKey, getConfig, fetchImpl, extraBody = {} }) {
    Object.assign(this, { id, label, baseUrl: baseUrl.replace(/\/$/, ''), modelKey, defaultModel, envKey, getConfig, extraBody });
    this.kind = 'api';
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.busy = false;
  }

  key() { return ((this.getConfig().apiKeys || {})[this.id] || (this.envKey && process.env[this.envKey]) || '').trim(); }
  model() { return this.getConfig()[this.modelKey] || this.defaultModel; }

  async status() { return { kind: 'api', logged_in: !!this.key(), model: this.model(), busy: this.busy }; }

  async run({ prompt, history = [], timeoutSec = 600 }) {
    const key = this.key();
    if (!key) {
      const err = new Error(`Sem chave da API ${this.label}. Coloque em "apiKeys": { "${this.id}": "..." } no config.json.`);
      err.code = 'NEEDS_LOGIN';
      throw err;
    }
    const messages = [];
    for (const h of history) messages.push({ role: 'user', content: h.prompt }, { role: 'assistant', content: h.output });
    messages.push({ role: 'user', content: prompt });
    this.busy = true;
    try {
      const res = await this.fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: this.model(), messages, stream: false, ...this.extraBody }),
        signal: AbortSignal.timeout(timeoutSec * 1000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${this.label} ${res.status}: ${(data.error && (data.error.message || data.error)) || 'erro desconhecido'}`);
      const choice = (data.choices || [])[0];
      const text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
      if (!text.trim()) throw new Error(`${this.label} sem texto na resposta (finish_reason: ${choice ? choice.finish_reason : 'nenhuma escolha'})`);
      return { text, conversationUrl: null, usage: data.usage || null };
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { OpenAICompatProvider };
