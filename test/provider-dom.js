'use strict';
// Simula a página do Gemini/ChatGPT em jsdom e roda o WebProvider de verdade contra ela.
const assert=require('assert');const {JSDOM}=require('jsdom');
const {WebProvider}=require('../src/providers/web-provider');const profiles=require('../src/providers/profiles');
function makeSite(kind){
 const html = kind==='gemini'
  ? `<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea><button class="send-button" aria-label="Send message" disabled>send</button><div id="chat"></div>`
  : `<div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button" disabled>send</button><div id="chat"></div>`;
 const dom=new JSDOM(`<body>${html}</body>`,{runScripts:'outside-only',url:'https://site.test/app'});
 const w=dom.window,d=w.document;
 Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
 w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]};
 w.DataTransfer=class{constructor(){this.d={}}setData(k,v){this.d[k]=v}getData(k){return this.d[k]||''}};
 w.ClipboardEvent=class extends w.Event{constructor(t,o){super(t,o);this.clipboardData=o.clipboardData}};
 const P=profiles[kind]; const input=d.querySelector(P.input.join(',')); const send=d.querySelector(P.send.join(','));
 input.addEventListener('paste',e=>{e.preventDefault();input.textContent=e.clipboardData.getData('text/plain');send.disabled=false;});
 send.addEventListener('click',()=>{
   const sent=input.textContent; input.textContent=''; send.disabled=true;
   const stop=d.createElement('button'); if(kind==='gemini'){stop.className='send-button stop';stop.setAttribute('aria-label','Stop response')} else stop.setAttribute('data-testid','stop-button'); d.body.appendChild(stop);
   const box=d.createElement(kind==='gemini'?'model-response':'div'); if(kind==='chatgpt') box.setAttribute('data-message-author-role','assistant');
   box.innerHTML = kind==='gemini' ? '<message-content><div class="markdown"></div></message-content>' : '<div class="markdown"></div>';
   d.getElementById('chat').appendChild(box); const md=box.querySelector('.markdown');
   const full = kind==='gemini'
    ? `<h2>Solução</h2><p>Use a função <code>soma</code> com <strong>dois</strong> args:</p><code-block><div class="code-block-decoration"><span>Python</span><button>Copiar</button></div><pre><code>def soma(a, b):\n    return a + b\n</code></pre></code-block><ul><li>Item um</li><li>Item dois<ul><li>sub</li></ul></li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><p>&lt;&lt;&lt;RELATORIO</p><p>{"resumo": "ok", "criterios": [], "pendencias": []}</p><p>RELATORIO&gt;&gt;&gt;</p>`
    : `<p>Resposta:</p><pre><div>javascript<button>Copy code</button></div><div><code class="hljs language-javascript">const x = \`a\`;\nconsole.log(x);</code></div></pre><ol><li>um</li><li>dois</li></ol><p>&lt;&lt;&lt;RELATORIO
{"resumo":"feito","criterios":[{"criterio":"c","ok":true}],"pendencias":[]}
RELATORIO&gt;&gt;&gt;</p>`;
   md.dataset.sent=sent;
   let step=0; const iv=w.setInterval(()=>{step++; md.innerHTML=full.slice(0,Math.floor(full.length*step/4)); if(step>=4){w.clearInterval(iv); md.innerHTML=full; stop.remove();}},400);
 });
 const wc={ executeJavaScript:async c=>w.eval(c), loadURL:async()=>{}, getURL:()=>'https://site.test/app/c/123', insertText:async t=>{input.textContent+=t;send.disabled=false}, sendInputEvent(){} , _input:input};
 return {wc,d};
}
(async()=>{
 const {parseReport,extractCodeBlocks}=require('../src/core/report');
 for(const kind of ['gemini','chatgpt']){
  const {wc,d}=makeSite(kind); const p=new WebProvider({id:kind,profile:profiles[kind],webContents:wc});
  const t0=Date.now(); const r=await p.run({prompt:'Faça X\ncom duas linhas',newChat:true,timeoutSec:30});
  console.log(`\n=== ${kind} (${((Date.now()-t0)/1000).toFixed(1)}s) url=${r.conversationUrl}\n${r.text}`);
  assert.equal(d.querySelector('.markdown').dataset.sent,'Faça X\ncom duas linhas');
  const pr=parseReport(r.text); assert.ok(pr.report,'relatório: '+pr.reportError); const cb=extractCodeBlocks(pr.body); assert.equal(cb.length,1);
  console.log('report:',JSON.stringify(pr.report),'| code lang:',cb[0].lang);
 }
 console.log('\nOK');
})().catch(e=>{console.error(e);process.exit(1)});
