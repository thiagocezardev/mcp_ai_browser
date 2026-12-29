'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert'),{execSync}=require('child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bia-m-'));
const {loadConfig}=require('../src/core/config');const {JobStore}=require('../src/core/jobs');
const {Orchestrator}=require('../src/core/orchestrator');const pm=require('../src/core/project-map');
const work=path.join(tmp,'work');fs.mkdirSync(work);
const cfg=loadConfig(path.join(tmp,'data'));cfg.allowedDirs=[work];
const F='````';
const fileBlock=(p,lang,c,f='```')=>`ARQUIVO: ${p}\n${f}${lang}\n${c}\n${f}\n`;
const app='import { criar } from "./api";\n\nexport function CriarPedido() {\n  const salvar = () => criar({ item: 1 });\n  return salvar;\n}\n';
const api='export async function criar(p) {\n  return fetch("https://api.exemplo.com/pedidos", { method: "POST", body: JSON.stringify(p) });\n}\n';
const feat='# 1.1.1.1 - Criar pedido\n\n## Explicação\nPermite ao usuário registrar um pedido novo. Monta o objeto do pedido e chama a API de pedidos. É usada pelo botão Salvar da tela de pedidos.\n\n**Arquivo:** `src/CriarPedido.tsx` (L3-L6)\n';
const apifn='# 1.2.1.1.1 - criar\n\n**Descrição:** Envia o pedido para a API externa.\n\n**Arquivo:** `src/api.ts` (L1-L3)\n';
const indice='# Índice\n\n- [1.1.1.1 - Criar pedido](1%20-%20Projetos/...)\n\n```\nnpm run dev\n```\n';
let reply=[
 'Projeto criado.',
 fileBlock('src/CriarPedido.tsx','tsx',app.trimEnd()),
 fileBlock('src/api.ts','ts',api.trimEnd()),
 '**ARQUIVO:** `src/extra.ts`\n```ts\nexport const x = 1;\n```\n',
 fileBlock('MAPA_PROJETO/_INDICE.md','markdown',indice.trimEnd(),F),
 fileBlock('MAPA_PROJETO/_ALTERACOES.md','markdown','# Alterações\n\n## 2026-12-16 - criação'),
 fileBlock('MAPA_PROJETO/1 - Projetos/1.1 - Loja/1.1.1 - Funcionalidades/1.1.1.1 - Criar pedido.md','markdown',feat.trimEnd()),
 fileBlock('MAPA_PROJETO/1 - Projetos/1.2 - APIs/1.2.1 - API Pedidos/1.2.1.1 - Criar/_EXPLICACAO.md','markdown','Cria pedidos. Recebe o item e devolve o pedido salvo.'),
 fileBlock('MAPA_PROJETO/1 - Projetos/1.2 - APIs/1.2.1 - API Pedidos/1.2.1.1 - Criar/1.2.1.1.1 - criar.md','markdown',apifn.trimEnd()),
 fileBlock('../fora.txt','txt','não pode'),
 '<<<RELATORIO\n{"resumo":"loja","criterios":[],"pendencias":[]}\nRELATORIO>>>'
].join('\n');
const prompts=[];
const aistudio={label:'AI Studio (API)',kind:'api',async run(a){prompts.push(a.prompt);return {text:reply}},async status(){return {}}};
const store=new JobStore(cfg.jobsDir);const orch=new Orchestrator({store,providers:{aistudio},config:cfg});
(async()=>{
 const out=path.join(work,'loja');
 let id=orch.delegate({provider:'aistudio',task:'Crie uma loja',out_dir:out}); await store.waitFor(id,10);
 let s=orch.summary(id); console.log('files mode:',JSON.stringify(s.changes),'\nmap:',JSON.stringify(s.map));
 assert.ok(prompts[0].includes('ARQUIVO: caminho/relativo.ext')&&prompts[0].includes('MAPA_PROJETO/'));
 assert.equal(s.changes.files,8); assert.equal(s.changes.rejected[0].path,'../fora.txt'); assert.ok(!fs.existsSync(path.join(work,'fora.txt')));
 assert.equal(fs.readFileSync(path.join(out,'MAPA_PROJETO/_INDICE.md'),'utf8'),indice,'md com ``` interno preservado');
 assert.equal(s.map.features,1); assert.equal(s.map.api_functions,1); assert.deepEqual(s.map.unmapped_changed,['src/extra.ts']); assert.equal(s.map.issues_total,0);
 // rodada 2: mapa quebrado (linhas erradas, explicação curta, segredo, arquivo inexistente)
 reply=[fileBlock('src/api.ts','ts','export const criar = () => 1;'),
  fileBlock('MAPA_PROJETO/1 - Projetos/1.1 - Loja/1.1.1 - Funcionalidades/1.1.1.2 - Excluir pedido.md','markdown','# 1.1.1.2 - Excluir pedido\n\n## Explicação\nExclui.\n\n**Arquivo:** `src/Excluir.tsx` (L1-L9)\n\napi_key = "FAKE_API_KEY_FOR_TESTS"'),
  '<<<RELATORIO\n{"resumo":"v2"}\nRELATORIO>>>'].join('\n');
 orch.followup({job_id:id,message:'Adicione excluir'}); await store.waitFor(id,10);
 s=orch.summary(id); console.log('\nrodada 2 issues:',JSON.stringify(s.map.issues,null,1));
 assert.ok(prompts[1].includes('Atualize também o MAPA_PROJETO')&&prompts[1].includes('ARQUIVO: caminho'));
 assert.ok(s.map.issues.some(i=>i.includes('L1-L3 fora'))); assert.ok(s.map.issues.some(i=>i.includes('segredo'))); assert.ok(s.map.issues.some(i=>i.includes('não existe')));
 // leitura do mapa
 const idx=pm.readMap({dir:out},cfg); assert.equal(idx.file,'_INDICE.md');
 const item=pm.readMap({dir:out,file:'1 - Projetos/1.1 - Loja/1.1.1 - Funcionalidades/1.1.1.1 - Criar pedido.md'},cfg); assert.ok(item.text.includes('L3-L6'));
 assert.throws(()=>pm.readMap({dir:out,file:'../../x'},cfg));
 // mapa ausente
 console.log('\nsem mapa:',JSON.stringify(pm.analyzeMap(work)));
 // builder: prompt pede o mapa e a análise usa os arquivos do commit
 const sh=(c,cwd)=>execSync(c,{cwd,stdio:'pipe'}).toString().trim(),G='-c user.name=t -c user.email=t@t';
 sh('git init -q --bare -b main r.git',tmp); sh(`git clone -q ${path.join(tmp,'r.git')} site`,work); const repo=path.join(work,'site');
 fs.writeFileSync(path.join(repo,'x.md'),'1'); sh(`git add -A && git ${G} commit -qm i && git push -q origin HEAD:main`,repo);
 sh(`git clone -q ${path.join(tmp,'r.git')} b`,tmp); const b=path.join(tmp,'b');
 const lov={label:'Lovable',kind:'builder',p:null,async run(a){this.p=a.prompt; setTimeout(()=>{for(const [f,c] of [['src/CriarPedido.tsx',app],['src/api.ts',api],['MAPA_PROJETO/_INDICE.md',indice],['MAPA_PROJETO/_ALTERACOES.md','# A\n'],['MAPA_PROJETO/1 - Projetos/1.1 - Loja/1.1.1 - Funcionalidades/1.1.1.1 - Criar pedido.md',feat]]){fs.mkdirSync(path.dirname(path.join(b,f)),{recursive:true});fs.writeFileSync(path.join(b,f),c);} sh(`git add -A && git ${G} commit -qm build && git push -q origin HEAD:main`,b);},800); return {text:'feito\n<<<RELATORIO\n{"resumo":"ok"}\nRELATORIO>>>'}},async status(){return {}}};
 const orch2=new Orchestrator({store,providers:{lovable:lov},config:cfg});
 id=orch2.delegate({provider:'lovable',task:'Loja',repo_dir:repo,target_url:'https://lovable.dev/projects/x',sync_wait_sec:30}); await store.waitFor(id,45);
 s=orch2.summary(id); console.log('\nbuilder map:',JSON.stringify(s.map)); assert.ok(lov.p.includes('Mapa do projeto')&&!lov.p.includes('ARQUIVO: caminho'));
 assert.deepEqual(s.map.unmapped_changed,['src/api.ts']);
 console.log('OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
