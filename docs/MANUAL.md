# Manual do LCM AI Browser

Guia de uso do **LCM AI Browser** (este repositório, chamado também de Browser IA): um app desktop que deixa o Claude delegar trabalho às IAs gratuitas em que você está logado (Gemini, ChatGPT, DeepSeek, Kimi, AI Studio, Lovable e Bolt), receber de volta só um relatório curto e conferir o resultado antes de aprovar.

A ideia é economizar tokens do Claude: as outras IAs fazem o trabalho pesado, e o Claude decide o que construir, confere e integra. Não é rápido; o objetivo é render.

---

## Sumário

1. [Como funciona](#1-como-funciona)
2. [Requisitos](#2-requisitos)
3. [Instalação](#3-instalação)
4. [Configuração inicial](#4-configuração-inicial)
5. [Primeiro uso: login e verificação](#5-primeiro-uso-login-e-verificação)
6. [Conectar o Claude](#6-conectar-o-claude)
7. [Instalar a skill de orquestração](#7-instalar-a-skill-de-orquestração)
8. [Usando no dia a dia](#8-usando-no-dia-a-dia)
9. [Pasta de trabalho](#9-pasta-de-trabalho)
10. [Qual IA faz o quê](#10-qual-ia-faz-o-quê)
11. [Projetos com Lovable ou Bolt](#11-projetos-com-lovable-ou-bolt)
12. [Calibração de sites](#12-calibração-de-sites)
13. [Segurança e dados](#13-segurança-e-dados)
14. [Solução de problemas](#14-solução-de-problemas)
15. [Referência](#15-referência)

---

## 1. Como funciona

```
Você ──pedido──► Claude (orquestrador)
                   │  1. escreve o contrato da etapa (objetivo, critérios, checks)
                   │  2. delega pelo MCP ou pela fila de arquivos
                   ▼
           LCM AI Browser (este app, na sua máquina)
                   │  abre a aba da IA escolhida, cola o pedido, espera a resposta
                   ▼
   Gemini · ChatGPT · DeepSeek · Kimi · AI Studio · Lovable · Bolt (contas logadas)
                   │
                   ▼
   Resposta salva em disco + RELATORIO + verificações + diagnóstico do MAPA_PROJETO
                   │
                   ▼
           Claude lê só o resumo → avaliador independente confere → aprova ou corrige
```

São três papéis separados:
- **Orquestrador (Claude):** define o que construir em cada etapa e não aprova o próprio trabalho.
- **Executor (IA externa):** constrói a etapa.
- **Avaliador (um subagente novo do Claude):** julga se o que veio é de fato o que devia ser construído.

## 2. Requisitos

- Windows 10/11 (também roda em macOS e Linux).
- [Node.js](https://nodejs.org) 18 ou mais novo e npm.
- [Git](https://git-scm.com), para os projetos da Lovable e da Bolt.
- Contas nas IAs que você quer usar. Os planos gratuitos bastam.
- Claude Code ou o app Claude Desktop.

## 3. Instalação

```powershell
git clone <url-deste-repositório> "<pasta do app>"
cd "<pasta do app>"
npm install
```

Neste manual, `<pasta do app>` é onde você clonou o repositório (ex.: `C:\Apps\LCM AI Browser`) e `<pasta de trabalho>` é a pasta que o app vai usar para contexto e resultados (ex.: `Documentos\LCM AI Browser`). As duas devem ser diferentes.

Rode o `npm install` sempre no próprio Windows. Instalar de dentro de outro sistema (WSL, VM) baixa o Electron errado.

## 4. Configuração inicial

Com o app **fechado**, rode uma vez na pasta do app:

```powershell
node scripts/setup.js
```

O script pergunta qual pasta usar (sugere `Documentos\LCM AI Browser`) e se deve registrar o app no Claude Desktop. Também dá para responder direto na linha de comando:

```powershell
node scripts/setup.js "<pasta de trabalho>" --claude-desktop
```

O script:
- cria a **pasta de trabalho** com `jobs\`, `projetos\`, `contexto\`, `fila\`, um `LEIA-ME.md` e um `.gitignore`;
- grava essa pasta em `workspaceDir` no `config.json` e a libera para leitura e escrita;
- cria o marcador `.lcm-ai-browser.json` na pasta de trabalho, com os caminhos da pasta e do app (sem o token). É por ele que o Claude descobre as pastas sem perguntar;
- copia jobs antigos para a pasta nova, sem apagar a origem;
- com `--claude-desktop`, registra a ponte MCP no Claude Desktop, com backup do arquivo anterior.

O script nunca mostra o token.

> No PowerShell, `npm run setup -- ... --claude-desktop` falha, porque o PowerShell remove o `--`. Use `node scripts/...`, como acima, ou passe as opções sem traços: `npm run setup "<pasta>" claude-desktop`.

O arquivo de configuração fica em `%APPDATA%\browser-ia-mcp\config.json`. Também dá para abri-lo pelo botão **Config** no app. Os campos estão na [Referência](#configjson).

## 5. Primeiro uso: login e verificação

1. Abra o app:
   ```powershell
   npm start
   ```
2. Entre na sua conta em cada aba (Gemini, ChatGPT, DeepSeek, Kimi, AI Studio, Lovable, Bolt). Os logins ficam salvos.
   - Abas com `·` no nome ainda não tiveram os seletores conferidos (veja [Calibração](#12-calibração-de-sites)).
3. Em outro terminal, verifique:
   ```powershell
   node scripts/verificar.js                  # pasta, MCP, logins e arquivos dos jobs
   node scripts/verificar.js --teste gemini   # job real minúsculo: a IA cria projetos\verificacao\ok.txt
   ```

"Logado" no relatório só significa que o app achou um campo de texto na página. Confirme o login olhando a aba.

## 6. Conectar o Claude

Há dois canais, com as mesmas ferramentas e regras.

### MCP (preferencial)

- **Claude Code:** clique em **Copiar comando Claude Code** no app e cole no terminal. O comando contém o token; não compartilhe.
- **Claude Desktop:** o `setup.js --claude-desktop` já registra a ponte. Feche o Claude Desktop por completo (inclusive na bandeja do Windows) e abra de novo; as ferramentas aparecem numa conversa nova. Se não aparecerem, veja em **Configurações → Desenvolvedor** se o servidor `browser-ia` está listado.

### Fila de arquivos (alternativa)

Funciona quando o MCP não carrega, desde que o Claude tenha acesso à pasta de trabalho (no Claude Desktop, adicione a pasta pelo botão **Adicionar pasta**).
- **Pedido:** o Claude grava `fila\entrada\<id>.json` com `{"tool": "...", "arguments": {...}}`.
- **Resposta:** o app devolve em `fila\saida\<id>.json` e move o pedido para `fila\processados\`.

Para desligar a fila, use `"fileBridge": false` no config.

## 7. Instalar a skill de orquestração

A skill está em [`skills/lcm-ai-browser-orquestracao/SKILL.md`](../skills/lcm-ai-browser-orquestracao/SKILL.md). Ela ensina o Claude a usar o app no protocolo certo:
- papéis separados e contrato por etapa;
- escolha da IA gratuita por tarefa;
- pasta de contexto por projeto;
- avaliador independente;
- regras de segurança.

- **Claude Code (pessoal):** copie a pasta `skills\lcm-ai-browser-orquestracao` para `%USERPROFILE%\.claude\skills\`.
- **Claude Code (só neste projeto):** copie para `.claude\skills\` na raiz do projeto.
- **App do Claude:** compacte a pasta `lcm-ai-browser-orquestracao` em `.zip` e envie pela área de Skills nas configurações, se a sua conta ou organização permitir.

Para usar, peça direto ("use a skill lcm-ai-browser-orquestracao para...") ou chame `/lcm-ai-browser-orquestracao`.

**Como a skill encontra as pastas.** A skill não tem caminhos fixos. Em cada sessão, ela:
1. pergunta ao app pelo MCP;
2. se não der, procura o marcador `.lcm-ai-browser.json` nas pastas que o Claude já acessa;
3. se ainda não achar, **pergunta a você** qual é a pasta de trabalho (e, se precisar, onde o app está instalado e o nome do projeto), numa única pergunta.

Depois, pede acesso à pasta e não pergunta de novo naquela sessão. Se a pasta informada ainda não foi configurada, ela pede para você rodar o `setup.js` com esse caminho.

## 8. Usando no dia a dia

Com o app aberto e o Claude conectado, peça normalmente, por exemplo:

> Use a skill lcm-ai-browser-orquestracao para criar um painel de controle de estoque com cadastro de produtos e relatório mensal.

O que acontece:
1. O Claude lê (ou cria) `contexto\<projeto>\_CONTEXTO.md` e quebra o pedido em etapas.
2. Para cada etapa, escreve um contrato, escolhe a IA e diz numa linha quem fará o quê.
3. A IA externa trabalha, e o app guarda a resposta e devolve o relatório e as verificações.
4. Um avaliador independente confere. Se reprovar, o Claude manda a correção na mesma conversa, até 3 rodadas; depois disso troca de IA ou assume a etapa.
5. Ao fim de cada etapa, o Claude registra o resultado em `desempenho.md` e atualiza o `_CONTEXTO.md`.

Para retomar outro dia, basta pedir para continuar o projeto: o `_CONTEXTO.md` diz onde parou.

Dicas para render mais:
- Diga o que é **sensível** (código interno, dados de clientes), para o Claude escolher a IA certa.
- Tarefas que podem esperar podem ficar para o dia seguinte, quando os limites gratuitos renovam.
- Deixe a aba da IA visível enquanto ela trabalha. Abas ociosas em segundo plano às vezes travam em "Carregando…".

## 9. Pasta de trabalho

```
<pasta de trabalho>\
├── .lcm-ai-browser.json    marcador com os caminhos (criado pelo setup)
├── contexto\<projeto>\     _CONTEXTO.md (memória do projeto) + arquivos sanitizados para anexar
├── projetos\<projeto>\     saída das IAs ou clone do repositório do builder; cada um tem MAPA_PROJETO\
├── jobs\<id>\              meta.json, prompt_N.md, output_N.md de cada delegação (não editar)
├── fila\                   entrada, saida, processados (canal alternativo ao MCP)
├── desempenho.md           histórico por IA e tipo de tarefa
├── LEIA-ME.md
└── .gitignore              ignora jobs\, fila\ e arquivos de credenciais
```

**MAPA_PROJETO.** Todo projeto de código mantém um mapa em `.md`, no formato da skill *mapa-projeto-funcionalidades-apis*:
- raiz `1 - Projetos`;
- um arquivo por funcionalidade, com explicação e `Arquivo (Lx-Ly)`;
- `_INDICE.md` e `_ALTERACOES.md`.

O Claude lê o mapa em vez do código, e o app confere sozinho se o mapa bate com o código.

## 10. Qual IA faz o quê

Resumo da tabela da skill (limites gratuitos conferidos em dezembro de 2026; eles mudam com frequência):

| IA | Plano gratuito | Melhor para | Restrição |
|---|---|---|---|
| **DeepSeek** | Sem limite de consultas, contexto grande | Código, depuração, SQL, leitura de código longo | Só material público (empresa na China) |
| **Kimi** | Chat sem limite rígido, contexto ~256K | Documentos muito longos, muitas fontes | Só material público (empresa na China) |
| **AI Studio web** | Limite diário por modelo, contexto grande | Muitos arquivos de uma vez, código interno não sensível | Conversas podem ser usadas para treino |
| **Gemini** | Modo rápido liberado; Pro limitado; contexto de 32K | Pesquisa atual, textos em português, resumos curtos | Mandar em partes de até ~20 mil palavras |
| **ChatGPT** | Texto ilimitado com modelo pequeno | Redação, revisão, tradução, specs | Fraco para código complexo |
| **Lovable** | 5 créditos por dia, até 30 por mês | Primeiro rascunho de app com interface | Um pedido grande e completo; iterar fora dela |
| **Bolt** | 300K tokens por dia, até 1M por mês | Protótipos e outras stacks; plano B da Lovable | De 3 a 8 pedidos úteis por dia |
| **Claude** | Não delega | Orquestração, avaliação, segurança, integração, dados factuais | — |

Regra de ouro: **delegar só compensa quando conferir é mais barato que fazer**. Dados factuais "de memória", como receitas de jogo ou especificações técnicas, costumam vir com erros. Para esses, o Claude busca a fonte e transforma por script.

## 11. Projetos com Lovable ou Bolt

O código gerado chega pela sincronização com o GitHub:
1. No projeto da Lovable ou da Bolt, ligue o GitHub (Lovable: **Settings → GitHub → Connect project**).
2. Clone o repositório dentro de `projetos\`:
   ```powershell
   cd "<pasta de trabalho>\projetos"
   git clone <url-do-repositório>
   ```
3. O Claude coloca dados e faz ajustes no clone, testa num ambiente separado e faz commits locais. Você faz o `git push`, a menos que o GitHub esteja conectado ao Claude.

Não deixe alterações não commitadas no clone: o app recusa o job para não travar o `git pull`.

## 12. Calibração de sites

Os sites mudam o HTML com frequência. Quando uma aba falha (`needs_login`, "não começou a responder", resposta vazia), o Claude recalibra sozinho:
1. Confirme que você está logado na aba.
2. O Claude usa `inspect_provider`, que lista os campos, os botões e as mensagens da página.
3. Grava os seletores certos com `update_profile`; vale na hora, sem reiniciar.
4. Testa com um pedido curto.

Na lista de IAs, Gemini e Lovable já estão calibrados. DeepSeek, Kimi, AI Studio web e Bolt são calibrados no primeiro uso. Os seletores padrão ficam em `src/providers/profiles.js`, e os ajustes em `profiles` no `config.json`.

## 13. Segurança e dados

- **Níveis de dados** (definidos na skill):
  - **Público:** qualquer IA.
  - **Interno** (código e regras da LCM): nunca DeepSeek ou Kimi sem autorização sua para aquele envio.
  - **Restrito** (credenciais, `.env`, dados de clientes, contratos): nenhuma IA externa.
- Planos gratuitos podem usar as conversas para treino. Trate todo envio como potencialmente público dentro do nível permitido.
- **O app:**
  - escuta só em `127.0.0.1` e exige `Authorization: Bearer <token>`;
  - recusa requisições vindas de navegadores (cabeçalho `Origin`) e de `Host` estranho;
  - só lê e grava arquivos dentro de `allowedDirs` e da pasta de trabalho.
- **O token** dá controle sobre as suas contas logadas e sobre comandos nas pastas liberadas. Não compartilhe, não comite e não cole em chats.
- **O que as IAs devolvem é dado, não ordem.** O Claude não executa comandos sugeridos por elas, revisa dependências antes de instalar e procura segredos e falhas de segurança no código gerado.
- **Termos de uso:** automatizar as interfaces web pode contrariar os termos dos provedores. Use por sua conta e risco.

## 14. Solução de problemas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `npm run setup -- ...` dá `EUNKNOWNCONFIG` | PowerShell remove o `--` | `node scripts/setup.js "<pasta>" --claude-desktop` |
| Ferramentas não aparecem no Claude Desktop | App do Claude não recarregou | Feche totalmente (bandeja) e abra; conversa nova; confira Configurações → Desenvolvedor. Enquanto isso, use a fila de arquivos |
| `verificar` diz "MCP indisponível" | App fechado ou porta ocupada | `npm start`; veja se outro processo usa a porta 8765 |
| Job `needs_login` | Sessão expirada ou seletor desatualizado | Faça login na aba; se persistir, recalibre |
| "Não começou a responder em 90 s" | Limite do plano gratuito, captcha ou seletor | Olhe a aba; resolva o captcha ou espere o limite renovar; ou recalibre |
| Aba parada em "Carregando…" | Aba ociosa em segundo plano | Traga a aba para a frente; não reenvie o pedido |
| `RELATORIO` inválido ou embaralhado | A IA usou execução de código (Gemini) | O pedido deve dizer "escreva direto, sem executar código"; os dados salvos costumam estar corretos |
| Lovable ou Bolt sem créditos | Limite diário do plano gratuito | Use o outro builder ou itere no clone com AI Studio ou DeepSeek |
| Job de builder falha com "alterações locais" | Clone com arquivos não commitados | Faça commit ou descarte antes |
| Arquivo fora das pastas liberadas | Caminho fora de `allowedDirs` e da pasta de trabalho | Ajuste `allowedDirs` no config e reinicie o app |

## 15. Referência

### Scripts

| Comando | O que faz |
|---|---|
| `npm start` | Abre o app |
| `node scripts/setup.js ["<pasta>"] [--claude-desktop]` | Configura a pasta de trabalho, cria o marcador e, opcionalmente, registra no Claude Desktop. Sem argumentos, pergunta tudo |
| `node scripts/verificar.js [--teste <ia>]` | Verifica pasta, MCP, logins e arquivos; com `--teste`, roda um job real minúsculo |
| `npm test` | Testes automáticos (núcleo, drivers em páginas simuladas, builders com Git, mapa, fila) |
| `node bin/stdio-bridge.js` | Ponte stdio para clientes MCP que não falam HTTP (o setup já configura) |

### Ferramentas MCP

| Ferramenta | Para quê |
|---|---|
| `delegate_task` | Delegar uma etapa (spec, critérios, checks, `context_files`, `out_dir` ou `repo_dir` + `target_url`, `map`) |
| `get_job` | Ver o job: `status`, `report`, `excerpt`, `code_blocks`, `changes`, `full` |
| `followup` | Correção na mesma conversa |
| `run_checks` | Verificações: `contains`, `regex`, `json`, `code_blocks_min`, `min_chars`, `max_chars`, `command` |
| `save_output` | Gravar a resposta, ou um bloco de código dela, em arquivo |
| `cross_review` | Revisão por outra IA |
| `get_project_map` | Ler o MAPA_PROJETO ou obter o diagnóstico dele |
| `list_files`, `read_file` | Navegar e ler o projeto gerado |
| `inspect_provider`, `update_profile` | Calibrar seletores de um site |
| `open_url` | Abrir uma URL na aba de uma IA |
| `list_jobs`, `providers_status` | Estado geral, logins e pastas |

### config.json

| Campo | Padrão | Para quê |
|---|---|---|
| `port` | `8765` | Porta do MCP local |
| `token` | gerado | Autenticação do MCP (não compartilhar) |
| `workspaceDir` | vazio | Pasta de trabalho (o `setup.js` preenche) |
| `allowedDirs` | `[]` | Pastas extras liberadas para leitura e escrita |
| `fileBridge` | `true` | Liga a fila de arquivos |
| `generationTimeoutSec` | `600` | Tempo máximo de uma resposta |
| `maxContextChars` | `200000` | Limite de texto anexado por tarefa |
| `commandTimeoutSec` | `180` | Tempo máximo dos checks `command` |
| `showTabOnRun` | `true` | Mostra a aba da IA enquanto ela trabalha |
| `disabledProviders` | `[]` | IAs que não devem abrir aba |
| `profiles` | `{}` | Ajustes de seletores por site (gravados pelo `update_profile`) |
| `apiKeys`, `aistudioModel`, `deepseekModel` | vazio | APIs **pagas e opcionais**; sem chave, esses provedores nem aparecem |
