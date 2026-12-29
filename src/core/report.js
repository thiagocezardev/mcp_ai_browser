'use strict';

const START = '<<<RELATORIO';
const END = 'RELATORIO>>>';

const CONTRACT = [
  '## Ao terminar',
  'Depois da resposta completa, termine com exatamente este bloco, com JSON válido e sem cerca de código em volta:',
  START,
  '{"resumo": "o que foi entregue, em até 80 palavras", "criterios": [{"criterio": "texto do critério", "ok": true, "nota": "curta"}], "pendencias": ["o que ficou faltando ou incerto"]}',
  END
].join('\n');

const SHORT_CONTRACT = `Ao final, termine de novo com o bloco ${START} ... ${END} (mesmo formato JSON de antes), refletindo esta nova versão.`;

function fence(text) {
  const longest = (String(text).match(/`+/g) || []).reduce((m, s) => Math.max(m, s.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

function buildPrompt({ task, criteria = [], outputFormat, contextBlocks = [], extraSections = [] }) {
  const parts = ['## Tarefa', String(task).trim()];
  if (outputFormat) parts.push('', '## Formato da saída', String(outputFormat).trim());
  if (criteria.length) parts.push('', '## Critérios de aceite', ...criteria.map(c => `- ${c}`));
  if (contextBlocks.length) {
    parts.push('', '## Contexto');
    for (const b of contextBlocks) {
      const f = fence(b.content);
      parts.push('', `### Arquivo: ${b.name}`, f, b.content, f);
    }
  }
  for (const s of extraSections) parts.push('', s);
  parts.push('', CONTRACT);
  return parts.join('\n');
}

function buildFollowup(message, reminders = []) {
  return [String(message).trim(), ...reminders, SHORT_CONTRACT].join('\n\n');
}

function buildReviewPrompt({ task, criteria = [], output, focus }) {
  const f = fence(output);
  const parts = [
    '## Tarefa',
    'Revise criticamente a resposta abaixo, produzida por outro assistente para a tarefa descrita. Aponte erros concretos, omissões e riscos. Não reescreva a resposta inteira.',
    '', '## Tarefa original', String(task || '(não informada)').trim()
  ];
  if (criteria.length) parts.push('', '## Critérios de aceite', ...criteria.map(c => `- ${c}`));
  if (focus) parts.push('', '## Foco da revisão', focus);
  parts.push('', '## Resposta a revisar', f, output, f, '',
    '## Ao terminar',
    'Termine com exatamente este bloco, com JSON válido e sem cerca de código em volta:',
    START,
    '{"resumo": "veredito em até 60 palavras", "aprovado": true, "problemas": [{"gravidade": "alta|media|baixa", "descricao": "curta", "onde": "trecho ou seção"}], "criterios": [{"criterio": "texto", "ok": true, "nota": "curta"}]}',
    END);
  return parts.join('\n');
}

/** Separa o corpo da resposta e o bloco RELATORIO. */
function parseReport(text) {
  const raw = String(text || '');
  const s = raw.lastIndexOf(START);
  if (s === -1) return { body: raw.trim(), report: null, reportError: 'Bloco RELATORIO ausente' };
  const e = raw.indexOf(END, s + START.length);
  const inner = raw.slice(s + START.length, e === -1 ? undefined : e);
  let body = raw.slice(0, s);
  // Se o modelo embrulhou o relatório numa cerca de código, sobra uma cerca aberta no fim: remove só nesse caso
  const fences = (body.match(/^[ \t]*`{3,}/gm) || []).length;
  if (fences % 2 === 1) body = body.replace(/\n?[ \t]*`{3,}[a-z]*\s*$/i, '');
  body = body.trim();
  const jsonText = inner.replace(/^\s*`{3,}[a-z]*\s*$/gim, '').trim();
  const a = jsonText.indexOf('{');
  const b = jsonText.lastIndexOf('}');
  if (a === -1 || b <= a) return { body, report: null, reportError: 'Bloco RELATORIO sem JSON', reportRaw: jsonText.slice(0, 500) };
  try {
    return { body, report: JSON.parse(jsonText.slice(a, b + 1)) };
  } catch (err) {
    return { body, report: null, reportError: `JSON inválido no RELATORIO: ${err.message}`, reportRaw: jsonText.slice(0, 500) };
  }
}

function extractCodeBlocks(md) {
  const blocks = [];
  const re = /^(`{3,})([^\n`]*)\n([\s\S]*?)\n\1[ \t]*$/gm;
  let m;
  while ((m = re.exec(String(md || '')))) {
    blocks.push({ index: blocks.length, lang: m[2].trim(), code: m[3], lines: m[3].split('\n').length, chars: m[3].length });
  }
  return blocks;
}

module.exports = { START, END, buildPrompt, buildFollowup, buildReviewPrompt, parseReport, extractCodeBlocks };
