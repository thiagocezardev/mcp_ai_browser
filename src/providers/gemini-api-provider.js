'use strict';
/**
 * AI Studio via API oficial do Gemini (chave criada em aistudio.google.com).
 * config.json: "apiKeys": { "aistudio": "..." }, "aistudioModel": "gemini-3.8-flash"
 */
class GeminiApiProvider {
  constructor({ id = 'aistudio', getConfig, fetchImpl }) {
    this.id = id;
    this.label = 'AI Studio (API)';
    this.kind = 'api';
    this.getConfig = getConfig;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.busy = false;
  }

  key() { return ((this.getConfig().apiKeys || {})[this.id] || process.env.GEMINI_API_KEY || '').trim(); }
  model() { return this.getConfig().aistudioModel || 'gemini-3.8-flash'; }

  async status() {
    return { kind: 'api', logged_in: !!this.key(), model: this.model(), busy: this.busy };
  }

  async run({ prompt, history = [], timeoutSec = 600 }) {
    const key = this.key();
    if (!key) {
      const err = new Error(`Sem chave da API. Crie uma em aistudio.google.com e coloque em "apiKeys": { "${this.id}": "..." } no config.json.`);
      err.code = 'NEEDS_LOGIN';
      throw err;
    }
    const contents = [];
    for (const h of history) {
      contents.push({ role: 'user', parts: [{ text: h.prompt }] });
      contents.push({ role: 'model', parts: [{ text: h.output }] });
    }
    contents.push({ role: 'user', parts: [{ text: prompt }] });
    this.busy = true;
    try {
      const res = await this.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model())}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents }),
        signal: AbortSignal.timeout(timeoutSec * 1000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Gemini API ${res.status}: ${(data.error && data.error.message) || 'erro desconhecido'}`);
      const cand = (data.candidates || [])[0];
      const text = ((cand && cand.content && cand.content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
      if (!text) throw new Error(`Gemini API sem texto na resposta (finishReason: ${cand ? cand.finishReason : 'nenhum candidato'})`);
      return { text, conversationUrl: null, usage: data.usageMetadata || null };
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { GeminiApiProvider };
