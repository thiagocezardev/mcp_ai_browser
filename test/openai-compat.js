'use strict';
const assert=require('assert');const {OpenAICompatProvider}=require('../src/providers/openai-compat-provider');
(async()=>{
 const sent=[];
 const p=new OpenAICompatProvider({id:'deepseek_api',label:'DeepSeek (API)',baseUrl:'https://api.deepseek.com/',modelKey:'deepseekModel',defaultModel:'deepseek-flash',
  getConfig:()=>({apiKeys:{deepseek_api:'K'}}),fetchImpl:async(url,opt)=>{sent.push({url,opt,body:JSON.parse(opt.body)});return {ok:true,json:async()=>({choices:[{message:{content:'Resp\n<<<RELATORIO\n{"resumo":"x"}\nRELATORIO>>>',reasoning_content:'pensamento'}}]})}}});
 const r=await p.run({prompt:'p2',history:[{prompt:'p1',output:'o1'}]});
 assert.equal(sent[0].url,'https://api.deepseek.com/chat/completions'); assert.equal(sent[0].opt.headers.authorization,'Bearer K');
 assert.equal(sent[0].body.model,'deepseek-flash'); assert.deepEqual(sent[0].body.messages.map(m=>m.role),['user','assistant','user']); assert.ok(!r.text.includes('pensamento'));
 const bad=new OpenAICompatProvider({id:'d',label:'D',baseUrl:'x',modelKey:'m',defaultModel:'z',getConfig:()=>({}),fetchImpl:async()=>({ok:false,status:401,json:async()=>({error:{message:'Authentication Fails'}})})});
 await assert.rejects(bad.run({prompt:'x'}),e=>e.code==='NEEDS_LOGIN');
 const bad2=new OpenAICompatProvider({id:'d',label:'D',baseUrl:'x',modelKey:'m',defaultModel:'z',getConfig:()=>({apiKeys:{d:'k'}}),fetchImpl:async()=>({ok:false,status:401,json:async()=>({error:{message:'Authentication Fails'}})})});
 await assert.rejects(bad2.run({prompt:'x'}),/401: Authentication Fails/);
 console.log('OK');
})().catch(e=>{console.error(e);process.exit(1)});
