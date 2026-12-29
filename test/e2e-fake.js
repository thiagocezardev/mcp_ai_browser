'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert'),{spawn}=require('child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bia-'));
process.env.BROWSER_IA_DATA_DIR=tmp;
const {loadConfig}=require('../src/core/config');
const {JobStore}=require('../src/core/jobs');
const {Orchestrator}=require('../src/core/orchestrator');
const {startHttpServer}=require('../src/core/mcp-server');
const work=path.join(tmp,'work'); fs.mkdirSync(work);
let cfg=loadConfig(tmp); cfg.port=18765; cfg.allowedDirs=[work];
fs.writeFileSync(path.join(work,'ctx.txt'),'CONTEXTO-SECRETO');
const calls=[];
const fake={label:'Fake',async run({prompt,newChat}){calls.push({prompt,newChat}); await new Promise(r=>setTimeout(r,200));
 const n=calls.length;
 if(prompt.includes('Revise criticamente')) return {text:'Ok.\n\n<<<RELATORIO\n{"resumo":"bom","aprovado":true,"problemas":[]}\nRELATORIO>>>',conversationUrl:'u'};
 const code = n===1 ? 'module.exports = (a,b) => a - b;' : 'module.exports = (a,b) => a + b;';
 return {text:`Aqui está:\n\n\`\`\`js\n${code}\n\`\`\`\n\n\`\`\`\n<<<RELATORIO\n{"resumo":"função soma","criterios":[{"criterio":"soma","ok":true}],"pendencias":[]}\nRELATORIO>>>\n\`\`\``,conversationUrl:'https://x/c/1'};},
 async status(){return {logged_in:true}}};
const fake2={...fake,label:'Fake2'};
const store=new JobStore(cfg.jobsDir);
const orch=new Orchestrator({store,providers:{gemini:fake,chatgpt:fake2},config:cfg});
const srv=startHttpServer({config:cfg,orch,store});
const H={'content-type':'application/json',accept:'application/json, text/event-stream',authorization:`Bearer ${cfg.token}`};
let id=1;
async function rpc(method,params,headers=H){const r=await fetch(`http://127.0.0.1:${cfg.port}/mcp`,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:id++,method,params})});const t=await r.text();return {status:r.status,body:t?JSON.parse(t):null};}
async function tool(name,args){const r=await rpc('tools/call',{name,arguments:args});const c=r.body.result; if(c.isError) return {error:c.content[0].text}; return JSON.parse(c.content[0].text);}
(async()=>{
 // segurança
 assert.equal((await rpc('tools/list',{}, {...H,authorization:'Bearer x'})).status,401);
 assert.equal((await rpc('tools/list',{}, {...H,origin:'https://evil.com'})).status,403);
 assert.equal((await fetch(`http://127.0.0.1:${cfg.port}/mcp`,{headers:H})).status,405);
 const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'t',version:'1'}});
 assert.ok(init.body.result.serverInfo);
 const tl=await rpc('tools/list',{}); console.log('tools:',tl.body.result.tools.map(t=>t.name).join(','));
 // delegate com checks via command
 const testFile=path.join(work,'t.js'); fs.writeFileSync(testFile,"const f=require('./soma.js'); if(f(2,3)!==5){console.error('esperava 5, veio',f(2,3));process.exit(1)}");
 let r=await tool('delegate_task',{provider:'gemini',task:'Escreva soma(a,b)',criteria:['retorna a+b'],context_files:[path.join(work,'ctx.txt')],checks:[{type:'code_blocks_min',value:1}],wait_seconds:5});
 console.log('delegate:',JSON.stringify(r));
 assert.equal(r.status,'done'); assert.equal(r.report.resumo,'função soma'); assert.ok(calls[0].prompt.includes('CONTEXTO-SECRETO'));
 const bad=await tool('delegate_task',{provider:'gemini',task:'x',context_files:['/etc/passwd']}); assert.ok(bad.error.includes('fora das pastas'));
 console.log('code_blocks:',JSON.stringify(await tool('get_job',{job_id:r.job_id,view:'code_blocks'})));
 console.log('save:',JSON.stringify(await tool('save_output',{job_id:r.job_id,path:path.join(work,'soma.js'),extract:'code_block'})));
 let c=await tool('run_checks',{job_id:r.job_id,checks:[{type:'command',command:'node t.js',cwd:work}]});
 console.log('checks1:',JSON.stringify(c)); assert.equal(c.all_ok,false);
 r=await tool('followup',{job_id:r.job_id,message:'Teste falhou: esperava 5. Corrija.',wait_seconds:5});
 assert.equal(r.turn,2); assert.equal(calls[1].newChat,false);
 await tool('save_output',{job_id:r.job_id,path:path.join(work,'soma.js'),extract:'code_block',overwrite:true});
 c=await tool('run_checks',{job_id:r.job_id,checks:[{type:'command',command:'node t.js',cwd:work}]}); assert.equal(c.all_ok,true);
 const rv=await tool('cross_review',{job_id:r.job_id,reviewer:'chatgpt',wait_seconds:5}); console.log('review:',JSON.stringify(rv)); assert.equal(rv.report.aprovado,true);
 // fila: dois jobs no mesmo provedor sem esperar
 const a=await tool('delegate_task',{provider:'gemini',task:'a'}); const b=await tool('delegate_task',{provider:'gemini',task:'b'});
 console.log('queued:',a.status,b.status,b.queue_position);
 const bd=await tool('get_job',{job_id:b.job_id,wait_seconds:5}); assert.equal(bd.status,'done');
 console.log('excerpt:',JSON.stringify(await tool('get_job',{job_id:b.job_id,view:'excerpt',length:40})));
 console.log('status:',JSON.stringify(await tool('providers_status',{})));
 console.log('list:',(await tool('list_jobs',{})).length);
 // ponte stdio
 const cfgFile=cfg.file; const raw=JSON.parse(fs.readFileSync(cfgFile)); raw.port=cfg.port; fs.writeFileSync(cfgFile,JSON.stringify(raw));
 const br=spawn(process.execPath,[path.join(__dirname,'../bin/stdio-bridge.js')],{env:{...process.env,BROWSER_IA_CONFIG:cfgFile}});
 let out=''; br.stdout.on('data',d=>out+=d);
 br.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'t',version:'1'}}})+'\n');
 br.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
 br.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})+'\n');
 br.stdin.end(); await new Promise(r=>br.on('exit',r));
 const lines=out.trim().split('\n').map(JSON.parse); console.log('bridge lines:',lines.map(l=>l.id+':'+(l.result?Object.keys(l.result).join('/'):JSON.stringify(l.error))).join(' | '));
 assert.equal(lines.length,2);
 // persistência: novo store marca running como failed
 const s2=new JobStore(cfg.jobsDir); console.log('jobs persistidos:',s2.list(50).length);
 srv.close(); console.log('OK');
})().catch(e=>{console.error(e);process.exit(1)});
