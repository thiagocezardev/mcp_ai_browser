'use strict';
// Builder (Lovable/Bolt) com sync Git real + provedor da API do AI Studio com fetch simulado.
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert'),{execSync}=require('child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bia-b-'));
const {loadConfig}=require('../src/core/config');const {JobStore}=require('../src/core/jobs');
const {Orchestrator}=require('../src/core/orchestrator');const {buildServer}=require('../src/core/mcp-server');
const {GeminiApiProvider}=require('../src/providers/gemini-api-provider');
const sh=(c,cwd)=>execSync(c,{cwd,stdio:'pipe'}).toString().trim();
const G='-c user.name=t -c user.email=t@t';
const work=path.join(tmp,'work');fs.mkdirSync(work);
sh(`git init -q --bare -b main remote.git`,tmp);
sh(`git clone -q ${path.join(tmp,'remote.git')} site`,work); const repo=path.join(work,'site');
fs.writeFileSync(path.join(repo,'README.md'),'v1\n'); sh(`git add -A && git ${G} commit -qm init && git push -q origin HEAD:main`,repo);
sh(`git clone -q ${path.join(tmp,'remote.git')} builder-side`,tmp); const bside=path.join(tmp,'builder-side');
const cfg=loadConfig(path.join(tmp,'data')); cfg.allowedDirs=[work];
// Construtor falso: "gera" arquivos e o sync do GitHub chega uns segundos depois
const lovable={label:'Lovable',kind:'builder',calls:[],async run(a){this.calls.push(a);
  setTimeout(()=>{fs.mkdirSync(path.join(bside,'src'),{recursive:true});fs.writeFileSync(path.join(bside,'src','App.tsx'),'export default function App(){return <h1>Oi</h1>}\n');fs.writeFileSync(path.join(bside,'README.md'),'v2\n');sh(`git add -A && git ${G} commit -qm "Lovable: cria App" && git push -q origin HEAD:main`,bside);},1500);
  return {text:'Criei a página.\n\n<<<RELATORIO\n{"resumo":"App com título","criterios":[],"pendencias":[]}\nRELATORIO>>>',conversationUrl:'https://lovable.dev/projects/abc'};},async status(){return {logged_in:true}}};
let sentBodies=[];
const api=new GeminiApiProvider({getConfig:()=>({apiKeys:{aistudio:'KEY'},aistudioModel:'gemini-3.8-flash'}),fetchImpl:async(url,opt)=>{sentBodies.push({url,opt,body:JSON.parse(opt.body)});
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'pensando',thought:true},{text:'Resposta API\n\n<<<RELATORIO\n{"resumo":"api ok"}\nRELATORIO>>>'}]}}]})};}});
const store=new JobStore(cfg.jobsDir);
const orch=new Orchestrator({store,providers:{lovable,aistudio:api},config:cfg});
(async()=>{
 const {Client}=require('@modelcontextprotocol/sdk/client/index.js');const {InMemoryTransport}=require('@modelcontextprotocol/sdk/inMemory.js');
 const server=buildServer({orch,store,admin:{inspect:async()=>({ok:1}),update:async(id,p)=>({id,p}),open:async()=>({})}});
 const [ct,st]=InMemoryTransport.createLinkedPair(); await server.connect(st); const client=new Client({name:'t',version:'1'}); await client.connect(ct);
 const call=async(name,args)=>{const r=await client.callTool({name,arguments:args}); if(r.isError) return {error:r.content[0].text}; return JSON.parse(r.content[0].text);};
 console.log('tools:',(await client.listTools()).tools.map(t=>t.name).join(','));
 let r=await call('delegate_task',{provider:'lovable',task:'Crie uma landing',target_url:'https://lovable.dev/projects/abc',repo_dir:repo,sync_wait_sec:30,wait_seconds:45});
 console.log('build:',JSON.stringify(r));
 assert.equal(r.kind,'build'); assert.equal(r.changes.files,2); assert.equal(lovable.calls[0].targetUrl,'https://lovable.dev/projects/abc');
 const ch=await call('get_job',{job_id:r.job_id,view:'changes'}); console.log('changes:',JSON.stringify(ch.commits),ch.shortstat);
 const lf=await call('list_files',{path:repo}); console.log('files:',lf.files.map(f=>f.path).join(','));
 const rf=await call('read_file',{path:path.join(repo,'src','App.tsx')}); assert.ok(rf.text.includes('<h1>Oi</h1>'));
 assert.ok((await call('read_file',{path:path.join(tmp,'data','config.json')})).error.includes('fora das pastas'));
 // dirty repo bloqueia
 fs.writeFileSync(path.join(repo,'local.txt'),'x'); r=await call('followup',{job_id:r.job_id,message:'ajuste',wait_seconds:10});
 console.log('dirty:',r.status,'|',r.error.slice(0,80)); assert.equal(r.status,'failed'); fs.unlinkSync(path.join(repo,'local.txt'));
 // API: followup leva histórico, filtra "thought"
 r=await call('delegate_task',{provider:'aistudio',task:'Explique X',wait_seconds:5}); assert.equal(r.report.resumo,'api ok');
 r=await call('followup',{job_id:r.job_id,message:'mais curto',wait_seconds:5});
 const b=sentBodies[1].body.contents; console.log('api turns sent:',b.map(c=>c.role).join(','),'| model url ok:',sentBodies[1].url.includes('gemini-3.8-flash:generateContent'),'| key header:',sentBodies[1].opt.headers['x-goog-api-key']);
 assert.equal(b.length,3); assert.ok(!b[1].parts[0].text.includes('pensando'));
 const noKey=new GeminiApiProvider({getConfig:()=>({apiKeys:{}})}); await noKey.run({prompt:'x'}).catch(e=>console.log('sem chave:',e.code));
 console.log('status:',JSON.stringify(await call('providers_status',{})));
 console.log('OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
