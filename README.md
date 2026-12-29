# Browser IA

App Electron que deixa um agente (Claude) **orquestrar outras IAs** (ChatGPT, Gemini, Kimi, AI Studio, Lovable e Bolt) via MCP e avaliar o resultado **sem ler a resposta inteira**: a saída fica em disco e o agente recebe só um relatório curto + o resultado de verificações automáticas.

```
Claude ──MCP (HTTP local + token)──► Browser IA ──► aba Gemini / aba ChatGPT (sessões logadas)
   ▲                                     │
   └──── RELATORIO + checks ◄────────────┘   saída completa: %APPDATA%\browser-ia-mcp\jobs\<id>\
```

## Documentação

- **[Manual de uso](docs/MANUAL.md):** instalação, configuração, conexão com o Claude, fluxo de trabalho, qual IA usar para cada tarefa, segurança e solução de problemas.
- **[Skill de orquestração](skills/lcm-ai-browser-orquestracao/SKILL.md):** instruções para o Claude usar o app no protocolo certo (orquestrador, executor e avaliador separados, contexto por projeto, escolha de IA gratuita por tarefa). O manual explica como instalar.

## Instalar e abrir

```bash
npm install
npm start
```

Na primeira abertura, entre na sua conta em cada aba. As sessões ficam salvas (uma partição `persist:<provedor>` por aba). Abas com `·` no nome ainda não tiveram os seletores conferidos no site real (veja **Calibração**).

## Provedores

| Id | Tipo | Como funciona |
|---|---|---|
| `gemini`, `chatgpt` | chat | Aba logada; resposta em texto |
| `kimi` | chat | Aba logada; precisa calibrar no primeiro uso |
| `aistudio_web` | chat | Interface web do AI Studio (gratuita); precisa calibrar |
| `deepseek` | chat | Aba logada em chat.deepseek.com; precisa calibrar |
| `aistudio`, `deepseek_api` | api | **Opcionais**: só aparecem se houver chave em `apiKeys`. O padrão do projeto é usar apenas as abas web gratuitas |
| `lovable`, `bolt` | builder | Aba logada no projeto; o código chega pelo repositório GitHub sincronizado |

Para desligar um provedor: `"disabledProviders": ["bolt"]`. Para criar um novo (qualquer chat web), adicione em `"profiles"` um id com `"home"` e calibre pelo MCP.

### AI Studio (API)

Crie uma chave em aistudio.google.com e coloque em `config.json`:

```json
"apiKeys": { "aistudio": "SUA_CHAVE" },
"aistudioModel": "gemini-3.8-flash"
```

### Lovable e Bolt (builders)

O conteúdo gerado é um projeto inteiro, então ele chega pelo Git, não pelo texto do chat:

1. No projeto da Lovable ou da Bolt, ligue a sincronização com o GitHub (ambos sincronizam nos dois sentidos).
2. Clone o repositório numa pasta dentro de `allowedDirs`, por exemplo `<pasta de trabalho>\projetos\meu-site`. O `git` precisa estar instalado e com acesso ao repositório.
3. Delegue com `target_url` (URL do projeto) e `repo_dir` (o clone). O app faz `git pull` antes, envia o pedido, espera o commit chegar e devolve a lista de arquivos alterados.
4. O agente lê o que precisar com `read_file` / `list_files`, ou direto da pasta.

Não deixe alterações não commitadas no clone: o app recusa o job para não travar o `pull`.

## Configuração rápida (pasta de trabalho)

Com o app fechado:

```powershell
node scripts/setup.js                       # pergunta a pasta de trabalho e se deve registrar no Claude Desktop
node scripts/setup.js "<pasta de trabalho>" --claude-desktop   # ou responde direto
npm start
node scripts/verificar.js                    # checa pasta, MCP, logins e os arquivos de cada job
node scripts/verificar.js --teste aistudio   # job real minúsculo: confirma que a IA consegue criar um arquivo
```

No PowerShell, `npm run setup -- ... --claude-desktop` falha porque o PowerShell remove o `--`. Use `node scripts/...` como acima, ou passe as opções sem traços: `npm run setup "<pasta>" claude-desktop` e `npm run verificar teste aistudio`.

O `setup` cria `jobs/`, `projetos/` e `contexto/` na pasta de trabalho e grava `workspaceDir` no config. A partir daí, jobs e projetos ficam visíveis ali, e a pasta é liberada automaticamente. Jobs antigos são copiados, sem apagar a origem. A flag `--claude-desktop` registra a ponte MCP no Claude Desktop, com backup do arquivo anterior. Nenhum dos scripts mostra o token. Com a pasta de trabalho definida, `out_dir` pode ser só um nome (`"loja"` → `projetos/loja`).

## Configuração

O arquivo fica em `%APPDATA%\browser-ia-mcp\config.json` (botão **Config** no app). Ele é criado na primeira execução com:

| Chave | Para quê |
|---|---|
| `port` | Porta do MCP (padrão 8765) |
| `token` | Gerado automaticamente; exigido em toda chamada |
| `allowedDirs` | **Pastas que o app pode ler/gravar** (`context_files`, `save_output`, `read_file`, `repo_dir`, checks `command`). Vazio = tudo isso bloqueado |
| `generationTimeoutSec` | Tempo máximo de uma resposta (600) |
| `maxContextChars` | Limite de texto anexado por tarefa (200000) |
| `showTabOnRun` | Mostra a aba do provedor enquanto um job roda |
| `profiles` | Sobrescreve seletores de um site, ex.: `{"gemini": {"input": ["..."]}}` (o `update_profile` grava aqui) |
| `disabledProviders` | Provedores que não devem abrir aba |
| `apiKeys`, `aistudioModel` | Chave e modelo do AI Studio (API) |

Exemplo:

```json
"allowedDirs": ["C:\\Projetos"]
```

Reinicie o app depois de editar.

## Conectar ao Claude

**Claude Code:** clique em **Copiar comando Claude Code** no app e cole no terminal. O comando é:

```bash
claude mcp add --transport http browser-ia http://127.0.0.1:8765/mcp --header "Authorization: Bearer <token>"
```

**Claude Desktop** (só fala stdio): use a ponte `bin/stdio-bridge.js`, que lê porta e token do `config.json`. Em `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "browser-ia": {
      "command": "node",
      "args": ["<pasta do app>\\bin\\stdio-bridge.js"]
    }
  }
}
```

Sem Node instalado, dá para usar o próprio Electron do projeto:

```json
"command": "<pasta do app>\\node_modules\\electron\\dist\\electron.exe",
"args": ["<pasta do app>\\bin\\stdio-bridge.js"],
"env": { "ELECTRON_RUN_AS_NODE": "1" }
```

O app Browser IA precisa estar aberto para as ferramentas responderem.

## Mapa do projeto (MAPA_PROJETO)

A ideia central: as outras IAs **criam os arquivos** e, junto, um **mapa em .md** do que fizeram. O agente orquestrador lê o mapa, não o código, e só abre trechos específicos quando precisa.

- **Formato:** o mesmo da skill *mapa-projeto-funcionalidades-apis*. Pasta `MAPA_PROJETO/` com raiz `1 - Projetos`, um `.md` por funcionalidade (com explicação) e por função de API externa, mais `_INDICE.md`.
- **Duas adaptações para economizar contexto:**
  - Por padrão o mapa traz só `**Arquivo:** caminho (Lx-Ly)`, sem copiar o código (`map_code: "local"` copia).
  - `_ALTERACOES.md` registra cada rodada, com a mais recente no topo.
- **Quando é exigido:** automaticamente em jobs com `repo_dir` (Lovable/Bolt) ou `out_dir` (entrega em arquivos). Pode ser forçado com `map: true` ou desligado com `map: false`.
- **Conferência automática:** ao fim de cada rodada, o app confere o mapa contra o código e devolve no resumo do job:
  - arquivos citados que não existem;
  - faixas de linha fora do arquivo;
  - explicações ausentes ou curtas;
  - itens que parecem conter segredos;
  - raiz errada;
  - arquivos de código alterados que o mapa não cita (`unmapped_changed`).

  Se algo falhar, um `followup` pedindo a correção do mapa resolve.
- **Leitura:** `get_project_map` lê o `_INDICE.md`, um item específico ou o `_ALTERACOES.md`. Com `check: true`, devolve o diagnóstico.

### Entrega em arquivos (AI Studio API e chats)

Com `out_dir`, a IA devolve cada arquivo como `ARQUIVO: caminho` + bloco de código completo, e o app grava tudo na pasta (dentro de `allowedDirs`; caminhos com `..` são recusados). Funciona melhor com o `aistudio` (API), que devolve texto cru. Nos chats web, os blocos de código preservam o conteúdo.

## Fila de arquivos (canal alternativo ao MCP)

Com `workspaceDir` definido, o app também atende pedidos por arquivo. É útil quando o cliente MCP não carrega o servidor, mas consegue ler e gravar na pasta de trabalho.

- **Pedido:** grave `fila/entrada/<id>.json` com `{"tool": "delegate_task", "arguments": {...}}`. Use `{"tool": "tools/list"}` para listar as ferramentas.
- **Resposta:** aparece em `fila/saida/<id>.json` como `{"ok": true, "result": ...}` ou `{"ok": false, "error": "..."}`.
- **Depois de atendido:** o pedido vai para `fila/processados/`.
- **Mesmas ferramentas e regras do MCP:** `allowedDirs`, validação de argumentos.
- **Para desligar:** `"fileBridge": false` no config.

## Ferramentas MCP

| Ferramenta | O que faz |
|---|---|
| `delegate_task` | Envia uma spec (tarefa, critérios, formato, arquivos de contexto, checks). Builders: `target_url` + `repo_dir`. Arquivos: `out_dir`. Mapa: `map`, `map_code`. Com `wait_seconds` (até 50) já devolve o resultado |
| `get_job` | `view`: `status`, `report` (padrão), `excerpt` (trecho), `code_blocks` (índice dos blocos), `changes` (arquivos alterados no repositório), `full` |
| `followup` | Correção na mesma conversa (ex.: o erro exato de um teste) |
| `run_checks` | `contains`, `not_contains`, `regex`, `min_chars`, `max_chars`, `json`, `code_blocks_min`, `command` |
| `save_output` | Grava a resposta (ou um bloco de código) num arquivo, sem passar pelo contexto do agente |
| `cross_review` | Outro provedor revisa a saída; volta só o veredito |
| `get_project_map` | Lê o MAPA_PROJETO (índice, item ou alterações) ou devolve o diagnóstico |
| `list_files`, `read_file` | Navega e lê o projeto gerado (dentro de `allowedDirs`) |
| `inspect_provider`, `update_profile` | Calibração de seletores de um site (veja abaixo) |
| `open_url` | Abre uma URL na aba de um provedor (ex.: o projeto da Lovable) |
| `list_jobs`, `providers_status` | Estado geral e login |

### Fluxo típico (economia de tokens)

1. `delegate_task` com spec curta + `context_files` + `checks` + `wait_seconds: 50`
2. Lê só o `report` e os checks que falharam
3. `save_output` (bloco de código → arquivo) → `run_checks` com `command: "npm test"`
4. Se falhar: `followup` com o erro → repete
5. Só em último caso: `get_job` com `excerpt`

Cada resposta termina com um bloco que o app pede automaticamente:

```
<<<RELATORIO
{"resumo": "...", "criterios": [{"criterio": "...", "ok": true, "nota": "..."}], "pendencias": []}
RELATORIO>>>
```

## Calibração (sites novos ou que mudaram)

Os sites mudam o HTML com frequência. O agente pode recalibrar sozinho, com você logado na aba:

1. `inspect_provider` devolve os campos de texto, os botões perto do campo, os candidatos a container de mensagem e quais seletores atuais casam.
2. `update_profile` grava os seletores certos em `config.json` e aplica na hora, sem reiniciar.
3. Um `delegate_task` curto confirma.

Os seletores padrão estão em `src/providers/profiles.js`. Sintomas comuns:

- `needs_login`: campo de mensagem não encontrado → faça login ou ajuste `input`
- "não começou a responder": ajuste `send` ou veja se há captcha ou limite de uso na aba
- resposta cortada ou vazia: ajuste `responseContainer` ou `responseContent`

## Segurança

- Escuta só em `127.0.0.1`, exige `Authorization: Bearer <token>`, recusa requisições com `Origin` (vindas de navegador) e `Host` diferente (DNS rebinding)
- Arquivos e comandos só dentro de `allowedDirs`
- O token dá controle sobre suas contas logadas e sobre comandos nas pastas liberadas: não compartilhe

## Aviso

Automatizar a interface web do ChatGPT e do Gemini provavelmente contraria os termos de uso dos dois e pode levar a bloqueio da conta. Use por sua conta e risco. A arquitetura permite trocar o `WebProvider` por um provedor de API oficial com o mesmo contrato (`run()` / `status()`), sem mudar o resto.

## Testes

```bash
npm test
```

Roda o fluxo MCP completo com um provedor falso e os drivers contra páginas simuladas do Gemini e do ChatGPT.
