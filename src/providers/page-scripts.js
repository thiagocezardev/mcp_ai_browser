'use strict';
/* Scripts executados dentro da página do provedor (via executeJavaScript). */

const HELPERS = `
  const q = sels => { for (const s of sels || []) { const el = document.querySelector(s); if (el) return el; } return null; };
  const qa = sels => { for (const s of sels || []) { const els = document.querySelectorAll(s); if (els.length) return Array.from(els); } return []; };
  const visible = el => !!el && (el.offsetParent !== null || el.getClientRects().length > 0);
  const lastResponse = P => { const all = qa(P.responseContainer); return all[all.length - 1] || null; };
  const isOff = el => !el || el.disabled || el.getAttribute('aria-disabled') === 'true' || /(^|\\s)(disabled|is-disabled)(\\s|$)/.test(el.getAttribute('class') || '');
  const contentOf = (P, box) => { if (!box) return null; for (const s of P.responseContent || []) { const el = box.querySelector(s); if (el) return el; } return box; };
`;

function probe(P) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const input = q(P.input);
    const send = q(P.send);
    const stop = q(P.stop);
    const last = lastResponse(P);
    const content = contentOf(P, last);
    const busy = (P.busy || []).some(s => { const el = last && last.querySelector(s); return el && visible(el); });
    return {
      url: location.href,
      inputFound: !!input,
      inputLen: input ? (input.value !== undefined && input.tagName === 'TEXTAREA' ? input.value : input.innerText || '').trim().length : 0,
      sendEnabled: !isOff(send),
      generating: (!!stop && visible(stop)) || busy,
      responseCount: qa(P.responseContainer).length,
      lastLen: content ? (content.innerText || content.textContent || '').length : 0
    };
  })()`;
}

function fillInput(P, text) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const text = ${JSON.stringify(text)};
    const el = q(P.input);
    if (!el) return { ok: false, reason: 'input não encontrado' };
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true, method: 'textarea' };
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges(); sel.addRange(range);
    try { document.execCommand('delete'); } catch (e) {}
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return { ok: true, method: 'paste' };
  })()`;
}

function focusInput(P) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const el = q(P.input); if (!el) return false; el.focus();
    if (el.tagName !== 'TEXTAREA') { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    return true; })()`;
}

function clickSend(P) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const b = q(P.send);
    if (isOff(b)) return false;
    b.click(); return true; })()`;
}

/** Converte a última resposta em markdown, preservando blocos de código. */
function extractLast(P) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const root = contentOf(P, lastResponse(P));
    if (!root) return '';
    const SKIP = new Set(['button', 'svg', 'style', 'script', 'mat-icon', 'noscript', 'textarea', 'input', 'sources-list', 'source-footnote']);
    const INLINE = new Set(['span', 'sup', 'sub', 'mark', 'u', 's', 'del', 'small', 'kbd', 'abbr', 'label', 'font']);
    const langOf = el => {
      const m = el && (el.className || '').toString().match(/language-([\\w#+.-]+)/);
      if (m) return m[1];
      const box = el && el.closest && el.closest('code-block, .code-block, [class*="code-block"]');
      const head = box && box.querySelector('.code-block-decoration, [class*="header"]');
      if (!head) return '';
      const parts = Array.from(head.childNodes).filter(n => !(n.nodeType === 1 && n.tagName === 'BUTTON')).map(n => n.textContent.trim()).filter(Boolean);
      const t = (parts[0] || '').split(/\\s+/)[0];
      return /^[\\w#+.-]{1,20}$/.test(t) ? t.toLowerCase() : '';
    };
    const fenceFor = code => { const m = code.match(/\`+/g) || []; const n = m.reduce((a, s) => Math.max(a, s.length), 0); return '\`'.repeat(Math.max(3, n + 1)); };
    const codeBlock = pre => {
      const code = pre.querySelector('code') || pre;
      const txt = (code.innerText || code.textContent || '').replace(/\\n$/, '');
      const f = fenceFor(txt);
      return '\\n\\n' + f + langOf(code) + '\\n' + txt + '\\n' + f + '\\n\\n';
    };
    const kids = (el, ctx) => Array.from(el.childNodes).map(n => md(n, ctx)).join('');
    const list = (el, ctx, ordered) => {
      let i = Number(el.getAttribute('start') || 1);
      const items = Array.from(el.children).filter(c => c.tagName === 'LI').map(li => {
        const mark = ordered ? (i++) + '. ' : '- ';
        const body = kids(li, { depth: ctx.depth + 1 }).replace(/\\n{3,}/g, '\\n\\n').trim().replace(/\\n/g, '\\n   ');
        return mark + body;
      });
      return '\\n\\n' + items.join('\\n') + '\\n\\n';
    };
    const md = (n, ctx) => {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return '';
      const tag = n.tagName.toLowerCase();
      if (SKIP.has(tag)) return '';
      if (tag === 'pre') return codeBlock(n);
      if (tag === 'code-block' || (n.classList && n.classList.contains('code-block'))) { const pre = n.querySelector('pre'); return pre ? codeBlock(pre) : ''; }
      if (/^h[1-6]$/.test(tag)) return '\\n\\n' + '#'.repeat(Number(tag[1])) + ' ' + kids(n, ctx).trim() + '\\n\\n';
      switch (tag) {
        case 'p': return '\\n\\n' + kids(n, ctx) + '\\n\\n';
        case 'br': return '\\n';
        case 'hr': return '\\n\\n---\\n\\n';
        case 'strong': case 'b': { const t = kids(n, ctx); return t.trim() ? '**' + t + '**' : t; }
        case 'em': case 'i': { const t = kids(n, ctx); return t.trim() ? '*' + t + '*' : t; }
        case 'code': return '\`' + n.textContent + '\`';
        case 'a': { const t = kids(n, ctx); return n.href && t.trim() && t.trim() !== n.href ? '[' + t + '](' + n.href + ')' : t; }
        case 'ul': return list(n, ctx, false);
        case 'ol': return list(n, ctx, true);
        case 'li': return '- ' + kids(n, ctx).trim() + '\\n';
        case 'blockquote': return '\\n\\n' + kids(n, ctx).trim().split('\\n').map(l => '> ' + l).join('\\n') + '\\n\\n';
        case 'img': return n.alt ? '[imagem: ' + n.alt + ']' : '';
        case 'table': {
          const rows = Array.from(n.querySelectorAll('tr')).map(tr => '| ' + Array.from(tr.children).map(td => kids(td, ctx).replace(/\\n+/g, ' ').replace(/\\|/g, '\\\\|').trim()).join(' | ') + ' |');
          if (!rows.length) return '';
          const cols = n.querySelector('tr').children.length;
          rows.splice(1, 0, '|' + ' --- |'.repeat(cols));
          return '\\n\\n' + rows.join('\\n') + '\\n\\n';
        }
        default: return INLINE.has(tag) ? kids(n, ctx) : '\\n' + kids(n, ctx) + '\\n';
      }
    };
    const out = md(root, { depth: 0 });
    // Normaliza linhas vazias fora dos blocos de código
    const parts = out.split(/(^\`{3,}[^\\n]*\\n[\\s\\S]*?\\n\`{3,}$)/m);
    return parts.map((p, i) => i % 2 ? p : p.replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n')).join('').trim();
  })()`;
}

/** Resumo do DOM para calibrar seletores de um site novo. */
function inspect(P) {
  return `(() => { const P = ${JSON.stringify(P)}; ${HELPERS}
    const esc = v => (window.CSS && CSS.escape) ? CSS.escape(v) : v;
    const sel = el => {
      if (el.id && !/\\d{4,}/.test(el.id)) return '#' + esc(el.id);
      for (const a of ['data-testid', 'data-test-id', 'aria-label', 'data-role', 'data-message-role', 'data-message-author-role', 'name', 'placeholder']) {
        const v = el.getAttribute(a); if (v && v.length < 60) return el.tagName.toLowerCase() + '[' + a + '="' + v.replace(/"/g, '\\\\"') + '"]';
      }
      const cls = (el.getAttribute('class') || '').split(/\\s+/).filter(c => c && /^[a-zA-Z_-][\\w-]*$/.test(c) && c.length < 40).slice(0, 2);
      return el.tagName.toLowerCase() + cls.map(c => '.' + c).join('');
    };
    const txt = el => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    const inputs = Array.from(document.querySelectorAll('textarea, [contenteditable="true"], input[type="text"]')).filter(visible).slice(0, 6)
      .map(el => ({ selector: sel(el), placeholder: el.getAttribute('placeholder') || el.getAttribute('aria-label') || el.getAttribute('data-placeholder') || '', w: Math.round(el.getBoundingClientRect().width) }));
    const main = q(P.input) || document.querySelector('textarea, [contenteditable="true"]');
    let scope = main; for (let i = 0; i < 6 && scope && scope.parentElement; i++) { scope = scope.parentElement; if (scope.querySelectorAll('button, [role="button"]').length >= 2) break; }
    const buttons = scope ? Array.from(scope.querySelectorAll('button, [role="button"], [class*="send"]')).filter(visible).slice(0, 14)
      .map(b => ({ selector: sel(b), label: (b.getAttribute('aria-label') || b.getAttribute('title') || txt(b)).slice(0, 40), disabled: isOff(b) })) : [];
    const counts = {};
    for (const el of document.querySelectorAll('body *')) {
      const cls = (el.getAttribute('class') || '') + ' ' + Array.from(el.attributes).filter(a => a.name.startsWith('data-')).map(a => a.name + '=' + a.value).join(' ');
      if (!/message|assistant|response|answer|markdown|prose|bubble|chat-content|turn|segment/i.test(cls + ' ' + el.tagName)) continue;
      if (!txt(el)) continue;
      const s = sel(el); const c = counts[s] || (counts[s] = { selector: s, count: 0, sample: '' });
      c.count += 1; c.sample = txt(el).slice(0, 70);
    }
    const messages = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 15);
    const current = {};
    for (const k of ['input', 'send', 'stop', 'responseContainer']) {
      const hit = (P[k] || []).find(s => { try { return document.querySelector(s); } catch (e) { return false; } });
      current[k] = hit ? { matched: hit, count: document.querySelectorAll(hit).length } : null;
    }
    const last = lastResponse(P); const content = contentOf(P, last);
    current.lastResponseSample = content ? txt(content).slice(0, 120) : null;
    return { url: location.href, title: document.title, current, inputs, buttons, messages };
  })()`;
}

module.exports = { probe, fillInput, focusInput, clickSend, extractLast, inspect };
