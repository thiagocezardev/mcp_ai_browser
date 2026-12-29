'use strict';
/**
 * Perfis dos provedores web. Os sites mudam o HTML com frequência: cada lista
 * de seletores é tentada em ordem. Ajuste aqui ou, melhor, pelo MCP com
 * inspect_provider + update_profile (salva em config.json -> "profiles").
 *
 * kind: "chat" (resposta em texto) ou "builder" (gera um projeto; o conteúdo
 * real chega pelo repositório Git sincronizado).
 * stableSeconds: quantos segundos sem mudança contam como "terminou".
 * calibrated: false = seletores ainda não conferidos no site real.
 */
const GENERIC_INPUT = ['textarea:not([readonly])', 'div[contenteditable="true"]'];

module.exports = {
  gemini: {
    label: 'Gemini', kind: 'chat', calibrated: true, stableSeconds: 3,
    home: 'https://gemini.google.com/app',
    newChatUrl: 'https://gemini.google.com/app',
    input: ['rich-textarea .ql-editor[contenteditable="true"]', 'div.ql-editor[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]'],
    send: ['button.send-button:not(.stop)', 'button[aria-label="Send message"]', 'button[aria-label="Enviar mensagem"]', 'button[aria-label*="Send"]', 'button[aria-label*="Enviar"]'],
    stop: ['button.send-button.stop', 'button[aria-label="Stop response"]', 'button[aria-label*="Interromper"]', 'button[aria-label*="Parar"]', 'button[aria-label*="Stop"]'],
    responseContainer: ['model-response'],
    responseContent: ['message-content .markdown', '.markdown', 'message-content'],
    busy: ['.loading-content-spinner-container', 'bard-avatar .thinking']
  },
  chatgpt: {
    label: 'ChatGPT', kind: 'chat', calibrated: true, stableSeconds: 3,
    home: 'https://chatgpt.com/',
    newChatUrl: 'https://chatgpt.com/',
    input: ['#prompt-textarea[contenteditable="true"]', 'div#prompt-textarea', 'textarea#prompt-textarea'],
    send: ['button[data-testid="send-button"]', '#composer-submit-button'],
    stop: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop"]', 'button[aria-label*="Parar"]'],
    responseContainer: ['[data-message-author-role="assistant"]'],
    responseContent: ['.markdown'],
    busy: ['.result-streaming']
  },
  kimi: {
    label: 'Kimi', kind: 'chat', calibrated: false, stableSeconds: 4,
    home: 'https://www.kimi.com/',
    newChatUrl: 'https://www.kimi.com/',
    input: ['.chat-input-editor[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]', ...GENERIC_INPUT],
    send: ['.send-button-container:not(.disabled)', '.send-button', 'button[aria-label*="Send"]', 'button[aria-label*="发送"]', 'button[type="submit"]'],
    stop: ['.send-button-container.stop', '.stop-button', 'button[aria-label*="Stop"]', 'button[aria-label*="停止"]'],
    responseContainer: ['.chat-content-item-assistant', '.segment-assistant', '[data-role="assistant"]'],
    responseContent: ['.markdown-container', '.markdown', '.segment-content'],
    busy: []
  },
  deepseek: {
    label: 'DeepSeek', kind: 'chat', calibrated: false, stableSeconds: 4,
    home: 'https://chat.deepseek.com/',
    newChatUrl: 'https://chat.deepseek.com/',
    input: ['textarea#chat-input', 'textarea[placeholder*="DeepSeek"]', 'textarea[placeholder*="Message"]', ...GENERIC_INPUT],
    send: ['div[role="button"][aria-disabled="false"]:has(svg)', 'button[aria-label*="Send"]', 'button[type="submit"]'],
    stop: ['div[role="button"]:has(rect)', 'button[aria-label*="Stop"]'],
    responseContainer: ['div:has(> .ds-markdown)', '.ds-message', '[class*="assistant"]'],
    responseContent: ['.ds-markdown:not(.ds-think-content .ds-markdown)', '.ds-markdown', '.markdown'],
    busy: []
  },
  lovable: {
    label: 'Lovable', kind: 'builder', calibrated: false, stableSeconds: 12,
    home: 'https://lovable.dev/',
    newChatUrl: 'https://lovable.dev/',
    input: ['textarea#chatinput', 'form#chat-input textarea', 'textarea[placeholder*="Lovable"]', ...GENERIC_INPUT],
    send: ['#chatinput-send-message-button', 'form#chat-input button[type="submit"]', 'button[aria-label*="Send"]', 'button[type="submit"]'],
    stop: ['button[aria-label*="Stop"]', 'button[aria-label*="Parar"]', '#chatinput-stop-button'],
    responseContainer: ['[data-message-role="assistant"]', '[data-role="assistant"]', '.ChatMessageContainer[data-message-id]'],
    responseContent: ['.prose', '.markdown'],
    busy: ['[class*="animate-spin"]', '[class*="thinking"]']
  },
  bolt: {
    label: 'Bolt', kind: 'builder', calibrated: false, stableSeconds: 12,
    home: 'https://bolt.new/',
    newChatUrl: 'https://bolt.new/',
    input: ['textarea[placeholder*="Bolt"]', 'textarea[placeholder*="help"]', ...GENERIC_INPUT],
    send: ['button[aria-label*="Send"]', 'button[title*="Send"]', 'button[type="submit"]'],
    stop: ['button[aria-label*="Stop"]', 'button[title*="Stop"]'],
    responseContainer: ['[data-message-role="assistant"]', '[data-role="assistant"]', '[class*="AssistantMessage"]'],
    responseContent: ['.prose', '.markdown', '[class*="Markdown"]'],
    busy: ['[class*="animate-spin"]']
  },
  aistudio_web: {
    label: 'AI Studio (web)', kind: 'chat', calibrated: false, stableSeconds: 4,
    home: 'https://aistudio.google.com/prompts/new_chat',
    newChatUrl: 'https://aistudio.google.com/prompts/new_chat',
    input: ['ms-prompt-input-wrapper textarea', 'ms-autosize-textarea textarea', 'textarea[aria-label*="prompt"]', ...GENERIC_INPUT],
    send: ['ms-run-button button', 'button[aria-label="Run"]', 'button[aria-label*="Run"]', 'button[aria-label*="Executar"]'],
    stop: ['ms-run-button button.stoppable', 'button[aria-label*="Stop"]'],
    responseContainer: ['ms-chat-turn:has([data-turn-role="Model"])', 'ms-chat-turn .model-prompt-container', 'ms-chat-turn'],
    responseContent: ['ms-cmark-node', '.turn-content'],
    busy: []
  }
};
