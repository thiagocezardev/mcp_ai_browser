'use strict';
/**
 * Contrato do MAPA_PROJETO (formato da skill "mapa-projeto-funcionalidades-apis")
 * e da entrega em arquivos, mais a verificação automática do mapa.
 */
const fs = require('fs');
const path = require('path');
const { assertAllowed } = require('./config');

const MAP_DIR = 'MAPA_PROJETO';
const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|dart|vue|svelte|go|rs|java|kt|swift|php|rb|cs|sql)$/i;
const IGNORE_CHANGED = /(^|\/)(MAPA_PROJETO|node_modules|dist|build|\.git)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb)$|\.d\.ts$|(^|\/)(vite|tailwind|postcss|eslint|tsconfig|next|jest|vitest)\.config\.|(^|\/)components\/ui\//i;
const SECRET = /(api[_-]?key|secret|token|password|senha|service[_-]?role)["'`]?\s*[:=]\s*["'`][^"'`<\s]{12,}["'`]/i;

function mapContract({ code = 'referencia' } = {}) {
  return [
    '## Mapa do projeto (obrigatório)',
    `Mantenha na raiz do projeto a pasta ${MAP_DIR}/, que outro agente vai ler em vez do código. Crie se não existir; nas alterações seguintes, atualize só os itens afetados.`,
    'Estrutura (raiz sempre "1 - Projetos", numeração contínua sem pular números, nomes sem / \\ : * ? " < > |):',
    `${MAP_DIR}/`,
    '  _INDICE.md         árvore numerada completa com links relativos para cada .md; depois: stack, como rodar, pastas principais',
    '  _ALTERACOES.md     registro por pedido, o mais recente no topo: data, pedido, arquivos de código alterados, itens do mapa criados/alterados',
    '  1 - Projetos/',
    '    1.1 - <Nome da aplicação>/',
    '      1.1.1 - Funcionalidades/',
    '        1.1.1.1 - <Verbo + objeto>.md',
    '    1.2 - APIs/',
    '      1.2.1 - <Nome da API externa>/',
    '        1.2.1.1 - <Funcionalidade usada da API>/',
    '          _EXPLICACAO.md',
    '          1.2.1.1.1 - <Nome da função>.md',
    'Cada .md de funcionalidade:',
    '  # <número> - <Nome rápido>',
    '  ## Explicação',
    '  <3 a 6 frases: o que faz e que problema resolve; como funciona (entradas, saídas, o que lê ou grava, o que aciona); quando é usada (gatilho, validações, erros tratados)>',
    '  **Arquivo:** `caminho/relativo.ext` (L<início>-L<fim>)',
    'Cada .md de função de API:',
    '  # <número> - <Nome da função>',
    '  **Descrição:** <1 frase>',
    '  **Arquivo:** `caminho/relativo.ext` (L<início>-L<fim>)',
    'Regras:',
    '- Caminhos relativos à raiz do repositório; as linhas cobrem o bloco inteiro (função, componente ou classe principal) e batem com o código desta versão.',
    code === 'local'
      ? '- Depois da linha **Arquivo:**, copie literalmente o trecho dessas linhas num bloco de código com a linguagem (até 80 linhas).'
      : '- Não copie o código no mapa: a linha **Arquivo:** basta.',
    '- APIs são serviços externos (Supabase, Stripe, Google...), não o próprio código. Componentes de UI genéricos não são funcionalidades.',
    '- Nunca escreva chaves, tokens ou senhas. Não invente: se não souber o bloco, escreva "(bloco não identificado)".',
    '- No RELATORIO, liste em "pendencias" o que não conseguiu mapear.'
  ].join('\n');
}

const FILES_CONTRACT = [
  '## Entrega em arquivos (obrigatório)',
  'Entregue cada arquivo assim: uma linha "ARQUIVO: caminho/relativo.ext" e, logo abaixo, o conteúdo COMPLETO do arquivo num bloco de código com a linguagem.',
  'Para arquivos .md que contenham ``` por dentro, use quatro crases (````markdown) na cerca externa.',
  'Caminhos relativos à raiz do projeto, sem "..". Inclua os arquivos do MAPA_PROJETO do mesmo jeito.',
  'Em correções, reenvie só os arquivos que mudaram, sempre inteiros.'
].join('\n');

const FOLLOWUP_MAP = `Atualize também o ${MAP_DIR} (itens afetados e uma entrada nova no topo de _ALTERACOES.md).`;
const FOLLOWUP_FILES = 'Entregue os arquivos alterados no mesmo formato "ARQUIVO: caminho" + bloco de código completo.';

/** Extrai arquivos no formato "ARQUIVO: caminho" + cerca de código. */
function parseFiles(text) {
  const lines = String(text || '').split('\n');
  const files = [];
  const header = /^\s*(?:[-*]\s*)?\**\s*ARQUIVO\s*:?\s*\**\s*:?\s*`?([^`*\n]+?)`?\s*\**\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(header);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim() && j - i <= 3) j++;
    const open = (lines[j] || '').match(/^\s*(`{3,})/);
    if (!open) continue;
    const fence = open[1];
    const body = [];
    let k = j + 1;
    for (; k < lines.length; k++) {
      if (lines[k].trim() === fence) break;
      body.push(lines[k]);
    }
    if (k >= lines.length) continue; // cerca sem fechamento: arquivo truncado, ignora
    files.push({ path: m[1].trim(), content: `${body.join('\n')}\n` });
    i = k;
  }
  return files;
}

function safeJoin(root, rel) {
  const clean = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || path.isAbsolute(clean) || /^[a-z]:/i.test(clean) || clean.split('/').some(p => p === '..' || p === '.git')) {
    throw new Error(`caminho inválido: ${rel}`);
  }
  return path.join(root, ...clean.split('/'));
}

function writeFiles(outDir, files, cfg) {
  assertAllowed(outDir, cfg);
  const written = [];
  const rejected = [];
  for (const f of files) {
    try {
      const target = safeJoin(outDir, f.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const existed = fs.existsSync(target);
      fs.writeFileSync(target, f.content, 'utf8');
      written.push({ path: f.path.replace(/\\/g, '/'), status: existed ? 'M' : 'A', bytes: Buffer.byteLength(f.content) });
    } catch (err) { rejected.push({ path: f.path, reason: err.message }); }
  }
  return { written, rejected };
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out); else if (e.isFile()) out.push(full);
  }
  return out;
}

/** Confere o MAPA_PROJETO contra o código. changedPaths: arquivos alterados na rodada (relativos à raiz). */
function analyzeMap(rootDir, changedPaths = []) {
  const mapRoot = path.join(rootDir, MAP_DIR);
  if (!fs.existsSync(mapRoot)) return { exists: false, issues: [`${MAP_DIR}/ não existe`] };
  const rel = p => path.relative(rootDir, p).split(path.sep).join('/');
  const mdFiles = walk(mapRoot).filter(f => f.endsWith('.md'));
  const issues = [];
  const refs = new Set();
  let features = 0;
  let apiFunctions = 0;
  const top = fs.readdirSync(mapRoot);
  if (!top.some(n => /^1 - Projetos$/.test(n))) issues.push('Raiz "1 - Projetos" ausente');
  if (top.some(n => /^2 - Projetos/.test(n))) issues.push('Existe raiz "2 - Projetos" (deve ser 1)');
  if (!top.includes('_INDICE.md')) issues.push('_INDICE.md ausente');
  if (!top.includes('_ALTERACOES.md')) issues.push('_ALTERACOES.md ausente');

  for (const f of mdFiles) {
    const r = rel(f);
    const base = path.basename(f);
    const text = fs.readFileSync(f, 'utf8');
    if (SECRET.test(text)) issues.push(`${r}: parece conter um segredo`);
    if (base.startsWith('_')) continue;
    const isApiFn = /\/1\.\d+ - APIs\//.test(r) || /APIs\//.test(r);
    if (isApiFn) apiFunctions++; else if (/Funcionalidades\//.test(r)) features++;
    if (!isApiFn && /Funcionalidades\//.test(r)) {
      const m = text.match(/##\s*Explica[cç][aã]o\s*\n+([\s\S]*?)(\n\*\*|\n#|$)/i);
      if (!m || m[1].trim().split(/[.!?](\s|$)/).filter(s => s.trim()).length < 2) issues.push(`${r}: explicação ausente ou curta`);
    }
    const re = /\*\*Arquivo:\*\*\s*`([^`]+)`\s*\(L(\d+)\s*-\s*L?(\d+)\)/g;
    let m;
    let found = 0;
    while ((m = re.exec(text))) {
      found++;
      const file = m[1].replace(/\\/g, '/').replace(/^\.\//, '');
      refs.add(file);
      const abs = path.join(rootDir, ...file.split('/'));
      if (!fs.existsSync(abs)) { issues.push(`${r}: arquivo citado não existe (${file})`); continue; }
      const src = fs.readFileSync(abs, 'utf8');
      const total = src.split('\n').length - (src.endsWith('\n') ? 1 : 0);
      const a = Number(m[2]);
      const b = Number(m[3]);
      if (a < 1 || b < a || b > total) issues.push(`${r}: linhas L${a}-L${b} fora do arquivo ${file} (${total} linhas)`);
    }
    if (!found && !/bloco não identificado/i.test(text)) issues.push(`${r}: sem linha **Arquivo:**`);
  }

  const unmapped = changedPaths
    .map(p => p.replace(/\\/g, '/'))
    .filter(p => CODE_EXT.test(p) && !IGNORE_CHANGED.test(p) && fs.existsSync(path.join(rootDir, ...p.split('/'))))
    .filter(p => !refs.has(p));

  return {
    exists: true,
    md_files: mdFiles.length,
    features,
    api_functions: apiFunctions,
    referenced_files: refs.size,
    issues,
    unmapped_changed: unmapped
  };
}

function readMap({ dir, file, max_chars = 12000 }, cfg) {
  assertAllowed(dir, cfg);
  const mapRoot = path.join(dir, MAP_DIR);
  if (!fs.existsSync(mapRoot)) throw new Error(`${MAP_DIR}/ não existe em ${dir}`);
  const target = file ? safeJoin(mapRoot, file) : path.join(mapRoot, '_INDICE.md');
  if (!fs.existsSync(target)) throw new Error(`Não existe: ${path.relative(dir, target)}`);
  const text = fs.readFileSync(target, 'utf8');
  const cap = Math.min(Number(max_chars) || 12000, 40000);
  return { file: path.relative(mapRoot, target).split(path.sep).join('/'), total_chars: text.length, truncated: text.length > cap, text: text.slice(0, cap) };
}

module.exports = { MAP_DIR, mapContract, FILES_CONTRACT, FOLLOWUP_MAP, FOLLOWUP_FILES, parseFiles, writeFiles, analyzeMap, readMap };
