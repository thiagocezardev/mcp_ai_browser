const api = window.browserAPI;
const $ = id => document.getElementById(id);
const address = $('address');
const STATUS = { queued: 'na fila', running: 'rodando', done: 'ok', failed: 'falhou', needs_login: 'precisa login' };

$('addressForm').addEventListener('submit', e => { e.preventDefault(); api.navigate(address.value); });
$('back').addEventListener('click', () => api.back());
$('forward').addEventListener('click', () => api.forward());
$('reload').addEventListener('click', () => api.reload());
$('openConfig').addEventListener('click', () => api.openConfig());
$('openJobs').addEventListener('click', () => api.openJobs());
$('copyCmd').addEventListener('click', async () => {
  await api.copyClaudeCode();
  const b = $('copyCmd'); const old = b.textContent; b.textContent = 'Copiado (contém o token)';
  setTimeout(() => { b.textContent = old; }, 2500);
});

api.info().then(i => {
  $('mcp').textContent = `MCP: 127.0.0.1:${i.port}/mcp`;
  if (!i.allowedDirs.length) $('mcp').title = 'Nenhuma pasta liberada em allowedDirs: context_files, save_output e checks de comando ficam bloqueados.';
});

api.onState(s => {
  const tabs = $('tabs');
  tabs.replaceChildren(...s.tabs.map(t => {
    const b = document.createElement('button');
    b.className = `tab${t.id === s.active ? ' active' : ''}${t.busy ? ' busy' : ''}`;
    b.textContent = t.label + (t.calibrated ? '' : ' ·');
    if (!t.calibrated) b.title = 'Seletores ainda não calibrados neste site';
    const dot = document.createElement('span'); dot.className = 'dot'; b.appendChild(dot);
    b.addEventListener('click', () => api.selectTab(t.id));
    return b;
  }));
  if (document.activeElement !== address) address.value = s.url || '';
  $('pageState').textContent = s.loading ? 'Carregando…' : `${s.title || 'Sem título'}`;
});

api.onJobs(list => {
  const j = list[0];
  $('jobs').textContent = j ? `Último job ${j.id} · ${j.provider} · ${STATUS[j.status] || j.status}${j.turn > 1 ? ` · rodada ${j.turn}` : ''}` : 'Nenhum job ainda';
});

api.onError(msg => { const el = $('pageState'); el.textContent = msg; el.classList.add('err'); });
