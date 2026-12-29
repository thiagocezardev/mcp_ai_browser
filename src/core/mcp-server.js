'use strict';
const http = require('http');
const crypto = require('crypto');
const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');

const MAX_WAIT = 50;
const { listFiles, readFile } = require('./files');
const pm = require('./project-map');

const CheckSchema = z.object({
  type: z.enum(['contains', 'not_contains', 'regex', 'min_chars', 'max_chars', 'json', 'code_blocks_min', 'command']),
  value: z.union([z.string(), z.number()]).optional().describe('Texto ou número, conforme o tipo'),
  pattern: z.string().optional(),
  flags: z.string().optional(),
  expect: z.boolean().optional().describe('regex: true = deve casar (padrão), false = não deve'),
  required_keys: z.array(z.string()).optional().describe('json: chaves obrigatórias no objeto raiz'),
  block_index: z.number().int().optional().describe('json: bloco de código a validar quando a resposta não é JSON puro'),
  command: z.string().optional().describe('command: comando de shell; passa se sair com código 0'),
  cwd: z.string().optional().describe('command: pasta de execução, dentro de allowedDirs'),
  timeout_sec: z.number().optional()
});

function ok(data) { return { content: [{ type: 'text', text: JSON.stringify(data) }] }; }
function fail(err) { return { isError: true, content: [{ type: 'text', text: `Erro: ${err.message || err}` }] }; }
function wrap(fn) { return async args => { try { return ok(await fn(args)); } catch (e) { return fail(e); } }; }
function clampWait(s) { return Math.max(0, Math.min(Number(s) || 0, MAX_WAIT)); }

function buildServer({ orch, store, admin, version = '0.5.0' }) {
  const providerIds = Object.keys(orch.providers);
  const ProviderEnum = z.enum(providerIds).describe(providerIds.map(id => `${id} (${orch.providers[id].kind || 'chat'})`).join(', '));
  const server = new McpServer({ name: 'browser-ia', version });

  server.registerTool('delegate_task', {
    description: 'Delega uma tarefa a outra IA (chat: Gemini, ChatGPT, Kimi, AI Studio; builder: Lovable, Bolt). A resposta fica em disco; você recebe só o RELATORIO e os checks. Para builders, passe target_url (URL do projeto) e repo_dir (clone local do repositório sincronizado): ao terminar, o app faz git pull e devolve os arquivos alterados, que você lê com read_file. Use wait_seconds para esperar o término.',
    inputSchema: {
      provider: ProviderEnum,
      task: z.string().describe('Spec curta: objetivo, restrições e o que entregar'),
      criteria: z.array(z.string()).optional().describe('Critérios de aceite verificáveis'),
      output_format: z.string().optional().describe('Ex.: "um único bloco de código TypeScript"'),
      context_files: z.array(z.string()).optional().describe('Caminhos absolutos (dentro de allowedDirs) anexados ao prompt sem passar pelo seu contexto'),
      checks: z.array(CheckSchema).optional().describe('Validações automáticas rodadas quando a resposta chegar'),
      new_chat: z.boolean().optional().describe('Padrão true. Em builder sem target_url, cria um projeto novo'),
      target_url: z.string().optional().describe('URL exata a abrir antes de enviar (ex.: projeto da Lovable/Bolt ou conversa existente)'),
      repo_dir: z.string().optional().describe('Clone local (dentro de allowedDirs) do repositório GitHub sincronizado com o builder'),
      sync_wait_sec: z.number().optional().describe('Quanto esperar o commit chegar no GitHub (padrão 90)'),
      out_dir: z.string().optional().describe('Entrega em arquivos (chats e AI Studio API): a IA devolve "ARQUIVO: caminho" + bloco de código e o app grava nesta pasta. Nome relativo (ex.: "loja") = <workspace>/projetos/loja'),
      map: z.boolean().optional().describe('Exige que a IA mantenha MAPA_PROJETO/ (padrão: true com repo_dir ou out_dir). O app confere o mapa e devolve só o diagnóstico'),
      map_code: z.enum(['referencia', 'local']).optional().describe('referencia (padrão): mapa só com arquivo + linhas; local: copia o trecho no mapa'),
      timeout_sec: z.number().optional(),
      wait_seconds: z.number().optional().describe(`0 a ${MAX_WAIT}`)
    }
  }, wrap(async a => {
    const id = orch.delegate(a);
    await store.waitFor(id, clampWait(a.wait_seconds));
    return orch.summary(id);
  }));

  server.registerTool('get_job', {
    description: 'Consulta um job. Prefira view "report" (padrão). Use "excerpt" ou "code_blocks" para olhar partes; "full" só se for indispensável.',
    inputSchema: {
      job_id: z.string(),
      view: z.enum(['status', 'report', 'excerpt', 'code_blocks', 'changes', 'full']).optional().describe('changes = arquivos alterados no repositório (builders)'),
      start: z.number().int().optional(),
      length: z.number().int().optional().describe('excerpt: até 8000 caracteres'),
      turn: z.number().int().optional(),
      wait_seconds: z.number().optional().describe(`Espera até terminar (0 a ${MAX_WAIT})`)
    }
  }, wrap(async a => {
    await store.waitFor(a.job_id, clampWait(a.wait_seconds));
    return orch.view(a);
  }));

  server.registerTool('followup', {
    description: 'Envia uma correção na mesma conversa do job (ex.: o erro exato de um check). Gera uma nova rodada e um novo RELATORIO.',
    inputSchema: {
      job_id: z.string(),
      message: z.string(),
      checks: z.array(CheckSchema).optional().describe('Substitui os checks do job'),
      wait_seconds: z.number().optional()
    }
  }, wrap(async a => {
    orch.followup(a);
    await store.waitFor(a.job_id, clampWait(a.wait_seconds));
    return orch.summary(a.job_id);
  }));

  server.registerTool('run_checks', {
    description: 'Roda validações sobre a saída de um job (ex.: depois de save_output, rodar os testes com type "command").',
    inputSchema: { job_id: z.string(), checks: z.array(CheckSchema), turn: z.number().int().optional() }
  }, wrap(a => orch.rerunChecks(a)));

  server.registerTool('save_output', {
    description: 'Grava a saída de um job em arquivo (dentro de allowedDirs) sem que ela passe pelo seu contexto.',
    inputSchema: {
      job_id: z.string(),
      path: z.string().describe('Caminho absoluto do arquivo de destino'),
      extract: z.enum(['body', 'code_block', 'full']).optional().describe('body (padrão, sem o RELATORIO), code_block ou full'),
      block_index: z.number().int().optional(),
      overwrite: z.boolean().optional(),
      turn: z.number().int().optional()
    }
  }, wrap(a => orch.saveOutput(a)));

  server.registerTool('cross_review', {
    description: 'Pede a outro provedor que revise a saída de um job. Você recebe só o veredito.',
    inputSchema: {
      job_id: z.string(),
      reviewer: ProviderEnum,
      focus: z.string().optional(),
      wait_seconds: z.number().optional()
    }
  }, wrap(async a => {
    const id = orch.crossReview(a);
    await store.waitFor(id, clampWait(a.wait_seconds));
    return orch.summary(id);
  }));

  server.registerTool('get_project_map', {
    description: 'Lê o MAPA_PROJETO de um projeto (sem file: devolve _INDICE.md). Use file para um item, ex.: "_ALTERACOES.md" ou "1 - Projetos/1.1 - App/1.1.1 - Funcionalidades/1.1.1.2 - Criar pedido.md". Com check: true, devolve o diagnóstico do mapa contra o código.',
    inputSchema: { dir: z.string().describe('Raiz do projeto'), file: z.string().optional(), max_chars: z.number().int().optional(), check: z.boolean().optional() }
  }, wrap(a => {
    if (a.check) { require('./config').assertAllowed(a.dir, orch.config); return pm.analyzeMap(a.dir); }
    return pm.readMap(a, orch.config);
  }));

  server.registerTool('list_files', {
    description: 'Lista arquivos de uma pasta dentro de allowedDirs (ignora node_modules, .git, dist). Use para navegar no projeto gerado por um builder.',
    inputSchema: { path: z.string(), pattern: z.string().optional().describe('Regex sobre o caminho relativo'), max: z.number().int().optional() }
  }, wrap(a => listFiles(a, orch.config)));

  server.registerTool('read_file', {
    description: 'Lê um arquivo (dentro de allowedDirs) por faixa de linhas, até 800 por chamada.',
    inputSchema: { path: z.string(), start_line: z.number().int().optional(), max_lines: z.number().int().optional() }
  }, wrap(a => readFile(a, orch.config)));

  if (admin) {
    server.registerTool('inspect_provider', {
      description: 'Calibração: resume o DOM da aba de um provedor web (campos de texto, botões perto do input, candidatos a container de mensagem) e quais seletores atuais casam. Use quando um provedor falhar ou estiver com calibrated=false.',
      inputSchema: { provider: ProviderEnum }
    }, wrap(a => admin.inspect(a.provider)));

    server.registerTool('update_profile', {
      description: 'Calibração: grava seletores de um provedor web no config.json e aplica na hora. Campos: input, send, stop, responseContainer, responseContent, busy (listas de seletores CSS em ordem de preferência), stableSeconds, home, newChatUrl, calibrated.',
      inputSchema: {
        provider: ProviderEnum,
        patch: z.object({
          input: z.array(z.string()).optional(), send: z.array(z.string()).optional(), stop: z.array(z.string()).optional(),
          responseContainer: z.array(z.string()).optional(), responseContent: z.array(z.string()).optional(), busy: z.array(z.string()).optional(),
          stableSeconds: z.number().optional(), home: z.string().optional(), newChatUrl: z.string().optional(), calibrated: z.boolean().optional()
        })
      }
    }, wrap(a => admin.update(a.provider, a.patch)));

    server.registerTool('open_url', {
      description: 'Abre uma URL na aba de um provedor web (ex.: o projeto da Lovable) e mostra a aba.',
      inputSchema: { provider: ProviderEnum, url: z.string() }
    }, wrap(a => admin.open(a.provider, a.url)));
  }

  server.registerTool('list_jobs', {
    description: 'Lista os jobs recentes (resumo de uma linha cada).',
    inputSchema: { limit: z.number().int().optional() }
  }, wrap(a => store.list(a.limit || 15).map(j => ({ job_id: j.id, provider: j.provider, kind: j.kind, status: j.status, turn: j.turn, task: String(j.task || '').slice(0, 80) }))));

  server.registerTool('providers_status', {
    description: 'Mostra se cada provedor está logado e pronto, quantos jobs aguardam e onde ficam a pasta de trabalho, os jobs e os projetos.',
    inputSchema: {}
  }, wrap(async () => ({
    workspace: { dir: orch.config.workspaceDir || null, jobs: orch.config.jobsDir, projetos: orch.config.projectsDir },
    providers: await orch.providersStatus()
  })));

  return server;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Corpo grande demais'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Servidor HTTP local: só 127.0.0.1, exige token, recusa navegadores (Origin) e Host estranho (DNS rebinding). */
function startHttpServer({ config, orch, store, admin, log = console }) {
  const port = config.port;
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const send = (res, status, obj, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(obj));
  };

  const httpServer = http.createServer(async (req, res) => {
    try {
      if (!allowedHosts.has(String(req.headers.host || '').toLowerCase())) return send(res, 403, { error: 'Host não permitido' });
      if (req.headers.origin) return send(res, 403, { error: 'Requisições de navegador não são aceitas' });
      const { pathname } = new URL(req.url, 'http://127.0.0.1');
      if (pathname !== '/mcp') return send(res, 404, { error: 'Use POST /mcp' });
      if (!safeEqual(req.headers.authorization || '', `Bearer ${config.token}`)) return send(res, 401, { error: 'Token inválido' });
      if (req.method !== 'POST') return send(res, 405, { error: 'Método não permitido' }, { allow: 'POST' });
      if (!/application\/json/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Use content-type application/json' });

      const body = JSON.parse(await readBody(req));
      const server = buildServer({ orch, store, admin });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) send(res, err.status || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } });
      log.error && log.error('[mcp]', err);
    }
  });
  httpServer.listen(port, '127.0.0.1');
  return httpServer;
}

module.exports = { buildServer, startHttpServer };
