/* ══════════════════════════════════════════════════════════════════
   SIGMAN — PLANOS PM (Fase 3a)
   Montar o plano de cada máquina, os itens de cada modelo, copiar e aprovar.
   Quem usa: Administração, ou Manutenção com Cargo PCM (o servidor confere de novo em toda ação).
   Só funciona online: nada daqui entra na fila offline.
   ══════════════════════════════════════════════════════════════════ */

const PM_FREQS = ['Q', 'M', 'T', 'S', 'A'];
const PM_FREQ_NOME = { Q: 'Quinzenal', M: 'Mensal', T: 'Trimestral', S: 'Semestral', A: 'Anual' };
const PM_FREQ_DIAS = { Q: 14, M: 28, T: 84, S: 168, A: 336 };
const PM_STATUS_LBL = { 'Rascunho': 'Rascunho', 'Em revisao': 'Em revisão', 'Aprovado': 'Aprovado' };
const PM_STATUS_CLS = { 'Rascunho': 'b-pen', 'Em revisao': 'b-pre', 'Aprovado': 'b-mel' };

// Estilos inline: dentro de .fg o CSS do sistema transforma checkbox em campo de texto (some o "check"); data/select soltos ficam brancos no tema escuro.
const PM_CHK = 'appearance:auto;-webkit-appearance:checkbox;width:18px;height:18px;padding:0;';
const PM_INP = 'background:var(--inp);color:var(--txt);border:1px solid var(--bord);border-radius:var(--rs);padding:8px;font-size:15px;';
const PM = { dados: null, idx: null, aba: 'maquinas', filtro: { sala: '', busca: '', sit: '' },
             busy: false, copia: null, modelo: null, mostrarInativos: false, filtroStatus: '', selecionar: false };

// ═══ PM-FRONT-PURO:INICIO ═══ (sem DOM: testado em Node)
function pmNorm_(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function pmAtivo_(v) { return ['nao', 'n', 'false', '0', 'inativo', 'desativado', 'off'].indexOf(pmNorm_(v)) < 0; }
function pmStatus_(v) { const s = pmNorm_(v).replace(/\s+/g, ''); return s === 'aprovado' ? 'Aprovado' : s === 'emrevisao' ? 'Em revisao' : 'Rascunho'; }

// dados = resposta de GET pmPlanosTela. Devolve índices para a tela.
function pmIndexar_(dados) {
  const porMaq = {}, mod = {};
  const getMod = (nome) => {
    const k = pmNorm_(nome);
    if (!k) return null;
    if (!mod[k]) mod[k] = { key: k, nome: String(nome).trim(), itens: [], maqs: {}, total: 0, ativos: 0, rasc: 0, rev: 0, aprov: 0, inativos: 0 };
    return mod[k];
  };
  ((dados && dados.planos) || []).forEach(p => {
    const id = String(p.ID_Maquina == null ? '' : p.ID_Maquina).trim(), f = String(p.Freq == null ? '' : p.Freq).trim();
    if (!id || PM_FREQS.indexOf(f) < 0) return;
    const m = getMod(p.Modelo);
    if (!pmAtivo_(p.Ativo)) return;
    if (!porMaq[id]) porMaq[id] = { freqs: {}, modelo: '' };
    if (!porMaq[id].freqs[f]) porMaq[id].freqs[f] = p;
    if (m) { porMaq[id].modelo = porMaq[id].modelo || m.nome; m.maqs[id] = 1; }
  });
  ((dados && dados.itens) || []).forEach(it => {
    const m = getMod(it.Modelo);
    if (!m) return;
    m.itens.push(it); m.total++;
    if (!pmAtivo_(it.Ativo)) { m.inativos++; return; }
    m.ativos++;
    const st = pmStatus_(it.Status);
    if (st === 'Aprovado') m.aprov++; else if (st === 'Em revisao') m.rev++; else m.rasc++;
  });
  const modelos = Object.keys(mod).map(k => mod[k]).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return { porMaq, mod, modelos };
}

// Texto livre (um item por linha, prefixo opcional "M|" ou "T:") → [{Freq, Descricao}]
function pmParseLinhas_(texto, freqPadrao) {
  const out = [];
  String(texto == null ? '' : texto).split(/\r?\n/).forEach(l => {
    let t = l.replace(/\s+/g, ' ').trim().replace(/^[-•*]\s+/, '');
    if (!t) return;
    let f = freqPadrao;
    const m = /^([QMTSAqmtsa])\s*[|:]\s*(.+)$/.exec(t);
    if (m) { f = m[1].toUpperCase(); t = m[2].trim(); }
    out.push({ Freq: f, Descricao: t });
  });
  return out;
}

// Próxima segunda-feira depois de 'hoje' (AAAA-MM-DD).
function pmProxSegunda_(hoje) {
  const p = String(hoje).split('-'), d = Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5;
  const w = new Date(d * 864e5).getUTCDay();
  return new Date((d + ((8 - w) % 7 || 7)) * 864e5).toISOString().slice(0, 10);
}

// Itens da seleção que podem ir para o status 'para' (o servidor recusa tudo se um só não puder).
function pmElegiveis_(itens, ids, para) {
  const de = { 'Em revisao': ['Rascunho'], 'Aprovado': ['Em revisao'], 'Rascunho': ['Em revisao', 'Aprovado'] }[para];
  if (!de) return [];
  const sel = {}; (ids || []).forEach(i => { sel[String(i)] = 1; });
  return (itens || []).filter(it => sel[String(it.ID_Item)] && de.indexOf(pmStatus_(it.Status)) >= 0 && (para === 'Rascunho' || pmAtivo_(it.Ativo)))
                      .map(it => String(it.ID_Item));
}

// Lista da tela de máquinas. maquinas = db.maquinas; filtro = { sala, busca, sit }.
function pmFiltrarMaquinas_(maquinas, idx, filtro, ocultos) {
  const busca = pmNorm_(filtro.busca), oc = ocultos || {};
  return (maquinas || []).filter(m => {
    if (Object.prototype.hasOwnProperty.call(oc, m.id) && !idx.porMaq[m.id]) return false;
    if (filtro.sala && m.sala !== filtro.sala) return false;
    if (busca && pmNorm_(m.nome + ' ' + (m.tag || '') + ' ' + m.sala).indexOf(busca) < 0) return false;
    const pl = idx.porMaq[m.id];
    if (filtro.sit === 'sem') return !pl;
    if (filtro.sit === 'com') return !!pl;
    if (filtro.sit === 'semitens') {
      if (!pl) return false;
      const md = idx.mod[pmNorm_(pl.modelo)];
      return !md || md.aprov === 0;
    }
    return true;
  });
}
// Agrupa por Sistema mantendo a ordem do 1º item de cada grupo. Sistema vazio = grupo "" (a tela mostra "Sem sistema").
// Usa Map: um Sistema chamado "constructor" ou "__proto__" não pode colidir com propriedades de objeto.
function pmAgrupar_(lista) {
  const mapa = new Map();
  (lista || []).forEach(it => {
    const s = String(it.Sistema == null ? '' : it.Sistema).replace(/\s+/g, ' ').trim(), k = pmNorm_(s);
    if (!mapa.has(k)) mapa.set(k, { sistema: s, itens: [] });
    mapa.get(k).itens.push(it);
  });
  return [...mapa.values()];
}

// Sistemas já usados (todas as grafias únicas por texto normalizado), em ordem alfabética: alimenta a lista de sugestões.
function pmSistemas_(itens) {
  const mapa = new Map();
  (itens || []).forEach(it => {
    const s = String(it.Sistema == null ? '' : it.Sistema).replace(/\s+/g, ' ').trim();
    if (s && !mapa.has(pmNorm_(s))) mapa.set(pmNorm_(s), s);
  });
  return [...mapa.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}
// ═══ PM-FRONT-PURO:FIM ═══

// ── Apoio de tela ───────────────────────────────────────────────────────────
function pmHoje_() { return (PM.dados && PM.dados.hoje) || new Date().toISOString().slice(0, 10); }
function pmToast_(msg, tipo, dur) { showToast(_esc(msg), tipo || 'ok', dur || 4500); }

async function pmChamar_(body) {
  if (PM.busy) return null;
  PM.busy = true;
  try {
    const r = await apiPost(body, true); // true = não vai para a fila offline
    if (!r) { pmToast_('Sem conexão com o servidor. Nada foi gravado.', 'er', 7000); return null; }
    if (!r.ok) { pmToast_(r.error || r.code || 'Erro ao gravar.', 'er', 8000); return r; }
    return r;
  } finally { PM.busy = false; }
}

async function pmRecarregar_() {
  const j = await apiGet({ action: 'pmPlanosTela' });
  if (!j || !j.ok) { pmToast_((j && j.error) || 'Não foi possível carregar os planos.', 'er', 7000); return false; }
  PM.dados = j; PM.idx = pmIndexar_(j);
  return true;
}

function pmModal_(id, titulo, html, largura) {
  let el = document.getElementById(id);
  if (!el) { el = document.createElement('div'); el.className = 'mb'; el.id = id; }
  document.body.appendChild(el); // sempre por último no DOM = na frente (todos os .mb têm o mesmo z-index)
  el.innerHTML = `<div class="modal" style="max-width:${largura || 560}px">
    <div class="mhd"><div class="mtit">${titulo}</div><button class="mcl" onclick="pmFechar_('${id}')">×</button></div>${html}</div>`;
  el.classList.add('on');
}
function pmFechar_(id) { const el = document.getElementById(id); if (el) { el.classList.remove('on'); el.innerHTML = ''; } }

function pmMaq_(id) { return (db.maquinas || []).find(m => m.id === id) || null; }
function pmFmtData_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : ''; }

// Versão que o Apps Script PRECISA ter. Se o servidor publicado for mais antigo, as telas novas dão "Ação inválida".
const PM_BUILD_ESPERADO = 'v27.2';

// ── Página ──────────────────────────────────────────────────────────────────
async function pmPlanosAbrir_(forcar) {
  const corpo = document.getElementById('pm-corpo');
  if (!corpo) return;
  if (typeof ehPCM_ === 'function' && !ehPCM_(CU)) { corpo.innerHTML = '<div class="empty"><p>Só a Administração ou o PCM acessa esta página.</p></div>'; return; }
  if (!PM.dados || forcar) {
    corpo.innerHTML = '<div class="empty"><p>Carregando planos…</p></div>';
    if (!(await pmRecarregar_())) { corpo.innerHTML = '<div class="empty"><p>Não foi possível carregar. Use “Atualizar”.</p></div>'; return; }
  }
  pmRender_();
}

function pmRender_() {
  const corpo = document.getElementById('pm-corpo');
  if (!corpo || !PM.idx) return;
  const idx = PM.idx, ocultos = (PM.dados && PM.dados.ocultos) || {}, nOc = Object.keys(ocultos).length;
  const maqs = (db.maquinas || []).filter(m => !Object.prototype.hasOwnProperty.call(ocultos, m.id) || idx.porMaq[m.id]);
  const comPlano = maqs.filter(m => idx.porMaq[m.id]).length;
  const aguardando = idx.modelos.reduce((s, m) => s + m.rev, 0), rascunhos = idx.modelos.reduce((s, m) => s + m.rasc, 0);
  const aba = (id, lbl) => `<button class="btn btn-sm ${PM.aba === id ? 'btn-p' : 'btn-gh'}" onclick="pmAba_('${id}')">${lbl}</button>`;
  const aviso = (PM.dados && PM.dados.build === PM_BUILD_ESPERADO) ? '' : `<div class="card" style="margin-bottom:14px;border:2px solid var(--red)"><b style="color:var(--red)">⚠ Servidor desatualizado</b><div style="font-size:14px;margin-top:4px">O Apps Script publicado é a versão <b>${_esc((PM.dados && PM.dados.build) || 'anterior à v27')}</b> e esta tela espera a <b>${PM_BUILD_ESPERADO}</b>. Cole o Code.gs novo e publique: Implantar → Gerenciar implantações → lápis → Versão: <b>Nova versão</b> → Implantar. Até lá, renomear, vincular e indicadores não funcionam.</div></div>`;
  corpo.innerHTML = aviso + `
    <div class="card" style="margin-bottom:14px">
      <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:15px">
        <div><strong>${comPlano}</strong> de ${maqs.length} ativos com plano${nOc ? ` <span style="color:var(--txt3);font-size:13px">(${nOc} oculto(s))</span>` : ''}</div>
        <div><strong>${rascunhos}</strong> itens em rascunho</div>
        <div><strong style="color:${aguardando ? 'var(--org)' : 'inherit'}">${aguardando}</strong> aguardando aprovação</div>
      </div>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:14px">${aba('maquinas', '🏭 Ativos')}${aba('modelos', '📋 Modelos e itens')}</div>
    <div id="pm-aba"></div>`;
  if (PM.aba === 'modelos') pmRenderModelos_(); else pmRenderMaquinas_();
}

function pmAba_(a) { PM.aba = a; pmRender_(); }

// ── Aba Ativos ────────────────────────────────────────────────────────────
function pmRenderMaquinas_() {
  const el = document.getElementById('pm-aba');
  if (!el) return;
  const f = PM.filtro;
  const salas = [...new Set((db.maquinas || []).map(m => m.sala))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  el.innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="fg-row fg-3">
        <div class="fg"><label>Sala</label><select id="pm-f-sala" onchange="pmFiltrar_()"><option value="">Todas</option>${salas.map(s => `<option value="${_esc(s)}"${f.sala === s ? ' selected' : ''}>${_esc(s)}</option>`).join('')}</select></div>
        <div class="fg"><label>Situação</label><select id="pm-f-sit" onchange="pmFiltrar_()">
          <option value="">Todas</option><option value="sem"${f.sit === 'sem' ? ' selected' : ''}>Sem plano</option>
          <option value="com"${f.sit === 'com' ? ' selected' : ''}>Com plano</option>
          <option value="semitens"${f.sit === 'semitens' ? ' selected' : ''}>Com plano, sem itens aprovados</option></select></div>
        <div class="fg"><label>Buscar</label><input type="text" id="pm-f-busca" placeholder="nome ou tag" value="${_esc(f.busca)}" oninput="pmFiltrar_(true)"></div>
      </div>

    </div>
    <div id="pm-lista-maq"></div>`;
  pmListaMaquinas_();
}

function pmFiltrar_(soBusca) {
  PM.filtro = { sala: document.getElementById('pm-f-sala').value, sit: document.getElementById('pm-f-sit').value, busca: document.getElementById('pm-f-busca').value };
  pmListaMaquinas_();
}

function pmListaMaquinas_() {
  const el = document.getElementById('pm-lista-maq');
  if (!el) return;
  const oc = (PM.dados && PM.dados.ocultos) || {};
  const idx = PM.idx, lista = pmFiltrarMaquinas_(db.maquinas || [], idx, PM.filtro, (PM.dados && PM.dados.ocultos) || {});
  const ocultosHtml = pmOcultosHtml_(oc, idx);
  if (!lista.length) { el.innerHTML = '<div class="empty"><p>Nenhum ativo encontrado.</p></div>' + ocultosHtml; return; }
  const porSala = {};
  lista.forEach(m => { (porSala[m.sala] = porSala[m.sala] || []).push(m); });
  el.innerHTML = Object.keys(porSala).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(sala => `
    <div style="margin-bottom:12px">
      <div style="font-size:13px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:1px;padding:6px 0;border-bottom:1px solid var(--bord);margin-bottom:4px;display:flex;justify-content:space-between">
        <span>${_esc(sala)}</span><span style="font-weight:400">${porSala[sala].length}</span></div>
      ${porSala[sala].map(m => {
        const pl = idx.porMaq[m.id], md = pl ? idx.mod[pmNorm_(pl.modelo)] : null;
        const chips = pl ? PM_FREQS.filter(f => pl.freqs[f]).map(f => `<span class="badge b-pre" title="${PM_FREQ_NOME[f]} — primeira ${_esc(pmFmtData_(pl.freqs[f].Primeira))}">${f}</span>`).join(' ') : '';
        const aviso = pl && (!md || md.aprov === 0) ? `<span class="badge b-pen">sem itens aprovados</span>` : '';
        return `<div class="edit-row" style="align-items:center;gap:10px;flex-wrap:wrap">
          <div style="flex:1;min-width:180px">
            <div style="font-size:15px;font-weight:500">${_esc(m.nome)}${m.tag ? ` <span style="font-size:12px;color:var(--txt3)">${_esc(m.tag)}</span>` : ''}</div>
            <div style="font-size:13px;color:var(--txt3)">${pl ? 'Modelo: <span style="color:var(--txt2)">' + _esc(pl.modelo || '—') + '</span>' + (md ? ' · ' + md.aprov + '/' + md.ativos + ' itens aprovados' : '') : 'Sem plano'}</div>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">${chips} ${aviso}</div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-sm btn-gh" data-mid="${_esc(m.id)}" onclick="pmAbrirPlano_(this.dataset.mid)">${pl ? '✎ Plano' : '＋ Montar'}</button>
            ${!pl ? `<button class="btn btn-sm btn-gh" data-mid="${_esc(m.id)}" onclick="pmaOcultar_(this.dataset.mid)" title="Ocultar desta lista (ex.: manutenção predial)">🚫 Ocultar</button>` : ''}
            ${pl ? `<button class="btn btn-sm btn-gh" data-mid="${_esc(m.id)}" onclick="pmAbrirCopia_(this.dataset.mid)">⧉ Copiar</button>` : ''}
          </div></div>`;
      }).join('')}
    </div>`).join('') + ocultosHtml;
}
// Ativos ocultos: sempre no fim da lista, cada um com “Mostrar”.
function pmOcultosHtml_(oc, idx) {
  const hid = (db.maquinas || []).filter(m => Object.prototype.hasOwnProperty.call(oc, m.id) && !idx.porMaq[m.id])
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  if (!hid.length) return '';
  return `<div style="margin-top:24px;padding-top:8px;border-top:2px solid var(--bord)">
    <div style="font-size:13px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:1px;padding:6px 0;display:flex;justify-content:space-between"><span>🚫 Ativos ocultos</span><span style="font-weight:400">${hid.length}</span></div>
    ${hid.map(m => `<div class="edit-row" style="align-items:center;gap:10px;flex-wrap:wrap;opacity:.8">
      <div style="flex:1;min-width:180px"><div style="font-size:15px">${_esc(m.nome)}${m.tag ? ` <span style="font-size:12px;color:var(--txt3)">${_esc(m.tag)}</span>` : ''}</div>
      <div style="font-size:13px;color:var(--txt3)">${_esc(m.sala || '')}${oc[m.id].motivo ? ' · ' + _esc(oc[m.id].motivo) : ''}</div></div>
      <button class="btn btn-sm btn-gh" data-mid="${_esc(m.id)}" onclick="pmaMostrar_(this.dataset.mid)">👁 Mostrar novamente</button></div>`).join('')}</div>`;
}

// ── Modal: plano da máquina ─────────────────────────────────────────────────
function pmAbrirPlano_(id) {
  const m = pmMaq_(id); if (!m) return;
  const pl = PM.idx.porMaq[id], hoje = pmHoje_();
  const modelo = (pl && pl.modelo) || m.modeloPadrao || '';
  const linhas = PM_FREQS.map(f => {
    const p = pl && pl.freqs[f];
    return `<div style="display:grid;grid-template-columns:28px 1fr 160px;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--bord)">
      <input type="checkbox" id="pm-pf-${f}" ${p ? 'checked' : ''} onchange="pmPlanoMarcou_('${f}')" style="width:20px;height:20px">
      <label for="pm-pf-${f}" style="font-size:15px">${PM_FREQ_NOME[f]} <span style="color:var(--txt3);font-size:13px">(${f} · a cada ${PM_FREQ_DIAS[f]} dias)</span></label>
      <input type="date" id="pm-pd-${f}" value="${p ? _esc(String(p.Primeira).slice(0, 10)) : ''}" ${p ? '' : 'disabled'} onchange="pmPlanoAviso_()" style="${PM_INP}">
    </div>`;
  }).join('');
  const nomes = PM.idx.modelos.map(x => `<option value="${_esc(x.nome)}">`).join('');
  pmModal_('m-pm-plano', 'Plano — ' + _esc(m.nome), `
    <div style="font-size:14px;color:var(--txt3);margin-bottom:12px">${_esc(m.sala)}${m.tag ? ' · ' + _esc(m.tag) : ''}</div>
    <div class="fg"><label>Modelo de itens (ativos iguais usam o mesmo)</label>
      <input type="text" id="pm-p-modelo" list="pm-dl-modelos" maxlength="60" value="${_esc(modelo)}" placeholder="ex.: TFS ULMA">
      <datalist id="pm-dl-modelos">${nomes}</datalist></div>
    <div style="font-size:14px;color:var(--txt3);margin:6px 0">Marque as frequências e a data da primeira. O dia da semana da primeira data vale para todas as O.S. daquela frequência. Na mesma data, a maior frequência cobre as menores.</div>
    ${linhas}
    <div id="pm-p-aviso" style="font-size:14px;color:var(--org);margin-top:8px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button class="btn btn-gh" onclick="pmFechar_('m-pm-plano')">Cancelar</button>
      <button class="btn btn-p" data-mid="${_esc(id)}" onclick="pmSalvarPlano_(this.dataset.mid)">💾 Salvar plano</button>
    </div>`);
  pmPlanoAviso_();
}

function pmPlanoMarcou_(f) {
  const ck = document.getElementById('pm-pf-' + f), dt = document.getElementById('pm-pd-' + f);
  dt.disabled = !ck.checked;
  if (ck.checked && !dt.value) {
    const outra = PM_FREQS.map(x => document.getElementById('pm-pd-' + x)).find(e => e && !e.disabled && e.value);
    dt.value = outra ? outra.value : pmProxSegunda_(pmHoje_());
  }
  pmPlanoAviso_();
}

function pmPlanoAviso_() {
  const av = document.getElementById('pm-p-aviso'); if (!av) return;
  const hoje = pmHoje_(), msgs = [];
  PM_FREQS.forEach(f => {
    const ck = document.getElementById('pm-pf-' + f), dt = document.getElementById('pm-pd-' + f);
    if (!ck || !ck.checked || !dt.value) return;
    const w = new Date(dt.value + 'T00:00:00Z').getUTCDay();
    if (w === 0 || w === 6) msgs.push(`${PM_FREQ_NOME[f]}: a data cai em fim de semana.`);
    if (dt.value < hoje) msgs.push(`${PM_FREQ_NOME[f]}: data no passado — a última ocorrência já vencida aparece como atrasada.`);
  });
  av.innerHTML = msgs.map(_esc).join('<br>');
}

async function pmSalvarPlano_(id) {
  const m = pmMaq_(id); if (!m) return;
  const modelo = document.getElementById('pm-p-modelo').value.replace(/\s+/g, ' ').trim();
  if (!modelo) { pmToast_('Informe o modelo de itens.', 'war'); return; }
  const pl = PM.idx.porMaq[id], planos = [];
  for (const f of PM_FREQS) {
    const ck = document.getElementById('pm-pf-' + f).checked, dt = document.getElementById('pm-pd-' + f).value;
    if (ck) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) { pmToast_('Informe a data da primeira (' + PM_FREQ_NOME[f] + ').', 'war'); return; }
      planos.push({ Freq: f, Primeira: dt });
    } else if (pl && pl.freqs[f]) planos.push({ Freq: f, Ativo: 'Nao' });
  }
  if (!planos.length) { pmToast_('Marque ao menos uma frequência.', 'war'); return; }
  const r = await pmChamar_({ action: 'pmSalvarPlanos', id_maquina: id, modelo, planos });
  if (!r || !r.ok) return;
  pmFechar_('m-pm-plano');
  const s = r.resumo || {};
  pmToast_(`Plano salvo: ${s.criados || 0} novo(s), ${s.atualizados || 0} alterado(s), ${s.desativados || 0} desativado(s).`);
  (r.avisos || []).forEach(a => pmToast_(a, 'war', 7000));
  if (r.itens && r.itens.aprovados === 0) pmToast_('O modelo “' + r.modelo + '” ainda não tem itens aprovados. Monte os itens na aba Modelos e itens.', 'war', 9000);
  if (await pmRecarregar_()) pmRender_();
}

// ── Modal: copiar plano ─────────────────────────────────────────────────────
function pmAbrirCopia_(id) {
  const m = pmMaq_(id), pl = PM.idx.porMaq[id]; if (!m || !pl) return;
  const freqsOrig = PM_FREQS.filter(f => pl.freqs[f]);
  PM.copia = { origem: id, sel: new Set(), sala: m.sala, busca: '', sobrescrever: false };
  pmModal_('m-pm-copia', 'Copiar plano — ' + _esc(m.nome), `
    <div style="font-size:14px;color:var(--txt3);margin-bottom:10px">As datas mantêm a mesma distância entre as frequências do plano de origem. Modelo: ${_esc(pl.modelo || '—')}.</div>
    <div class="fg-row">
      <div class="fg"><label>Primeira data</label><input type="date" id="pm-c-prim" value="${_esc(pmProxSegunda_(pmHoje_()))}"></div>
      <div class="fg"><label>Escalonar (dias úteis entre ativos)</label><select id="pm-c-passo">
        <option value="0">0 — todas na mesma data</option><option value="1" selected>1 — um ativo por dia útil</option>
        <option value="2">2</option><option value="3">3</option><option value="5">5</option></select></div>
    </div>
    <div class="fg"><label>Frequências a copiar</label><div style="display:flex;gap:14px;flex-wrap:wrap">${freqsOrig.map(f => `<label style="display:flex;gap:6px;align-items:center;font-size:15px"><input type="checkbox" class="pm-c-fq" value="${f}" checked style="${PM_CHK}"> ${PM_FREQ_NOME[f]}</label>`).join('')}</div></div>
    <div class="fg"><label>Modelo de itens (deixe como está para usar o mesmo)</label><input type="text" id="pm-c-modelo" maxlength="60" value="${_esc(pl.modelo || '')}"></div>
    <div class="fg-row">
      <div class="fg"><label>Filtrar sala</label><select id="pm-c-sala" onchange="pmCopiaFiltro_()"><option value="">Todas</option>${[...new Set((db.maquinas || []).map(x => x.sala))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(s => `<option value="${_esc(s)}"${s === m.sala ? ' selected' : ''}>${_esc(s)}</option>`).join('')}</select></div>
      <div class="fg"><label>Buscar</label><input type="text" id="pm-c-busca" placeholder="nome ou tag" oninput="pmCopiaFiltro_()"></div>
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-size:15px;margin-bottom:8px"><input type="checkbox" id="pm-c-sobre" onchange="pmCopiaFiltro_()" style="width:18px;height:18px"> Substituir o plano das máquinas que já têm</label>
    <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap">
      <button class="btn btn-sm btn-gh" onclick="pmCopiaMarcar_(true)">Marcar visíveis</button>
      <button class="btn btn-sm btn-gh" onclick="pmCopiaMarcar_(false)">Limpar seleção</button>
      <span id="pm-c-cont" style="font-size:14px;color:var(--txt3);align-self:center"></span>
    </div>
    <div id="pm-c-lista" style="max-height:240px;overflow-y:auto;border:1px solid var(--bord);border-radius:var(--rs);padding:4px 10px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button class="btn btn-gh" onclick="pmFechar_('m-pm-copia')">Cancelar</button>
      <button class="btn btn-p" onclick="pmExecutarCopia_()">⧉ Copiar plano</button>
    </div>`, 640);
  pmCopiaFiltro_();
}

function pmCopiaVisiveis_() {
  const c = PM.copia, sala = document.getElementById('pm-c-sala').value, busca = pmNorm_(document.getElementById('pm-c-busca').value);
  const sobre = document.getElementById('pm-c-sobre').checked;
  return (db.maquinas || []).filter(m => m.id !== c.origem && (!sala || m.sala === sala) &&
    (!busca || pmNorm_(m.nome + ' ' + (m.tag || '')).indexOf(busca) >= 0)).map(m => ({ m, tem: !!PM.idx.porMaq[m.id], bloqueada: !!PM.idx.porMaq[m.id] && !sobre }));
}

function pmCopiaFiltro_() {
  const el = document.getElementById('pm-c-lista'); if (!el) return;
  const c = PM.copia, vis = pmCopiaVisiveis_();
  vis.forEach(v => { if (v.bloqueada) c.sel.delete(v.m.id); });
  el.innerHTML = vis.length ? vis.map(v => `<label style="display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--bord);font-size:15px;${v.bloqueada ? 'opacity:.5' : ''}">
      <input type="checkbox" data-mid="${_esc(v.m.id)}" ${c.sel.has(v.m.id) ? 'checked' : ''} ${v.bloqueada ? 'disabled' : ''} onchange="pmCopiaToggle_(this)" style="width:18px;height:18px">
      <span>${_esc(v.m.nome)}${v.m.tag ? ' <span style="font-size:12px;color:var(--txt3)">' + _esc(v.m.tag) + '</span>' : ''}${v.tem ? ' <span class="badge b-pen">já tem plano</span>' : ''}</span></label>`).join('')
    : '<div style="padding:10px;color:var(--txt3)">Nenhum ativo.</div>';
  pmCopiaCont_();
}
function pmCopiaToggle_(cb) { if (cb.checked) PM.copia.sel.add(cb.dataset.mid); else PM.copia.sel.delete(cb.dataset.mid); pmCopiaCont_(); }
function pmCopiaMarcar_(on) {
  const c = PM.copia;
  if (!on) c.sel.clear(); else pmCopiaVisiveis_().forEach(v => { if (!v.bloqueada) c.sel.add(v.m.id); });
  pmCopiaFiltro_();
}
function pmCopiaCont_() { const e = document.getElementById('pm-c-cont'); if (e) e.textContent = PM.copia.sel.size + ' ativo(s) selecionado(s)'; }

async function pmExecutarCopia_() {
  const c = PM.copia; if (!c) return;
  const prim = document.getElementById('pm-c-prim').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(prim)) { pmToast_('Informe a primeira data.', 'war'); return; }
  if (!c.sel.size) { pmToast_('Marque ao menos um ativo.', 'war'); return; }
  const freqs = [...document.querySelectorAll('.pm-c-fq:checked')].map(e => e.value);
  if (!freqs.length) { pmToast_('Marque ao menos uma frequência.', 'war'); return; }
  const modelo = document.getElementById('pm-c-modelo').value.replace(/\s+/g, ' ').trim();
  const body = { action: 'pmCopiarPlano', de_maquina: c.origem, para_maquinas: [...c.sel], primeira: prim, passo_dias_uteis: Number(document.getElementById('pm-c-passo').value),
                 freqs, sobrescrever: document.getElementById('pm-c-sobre').checked };
  if (modelo) body.modelo = modelo;
  if (!confirm('Copiar o plano para ' + c.sel.size + ' ativo(s)?')) return;
  const r = await pmChamar_(body);
  if (!r || !r.ok) return;
  pmFechar_('m-pm-copia');
  pmToast_(`Plano copiado para ${(r.copiadas || []).length} ativo(s)` + ((r.pulados || []).length ? `; ${r.pulados.length} já tinha(m) plano e foi(ram) pulada(s).` : '.'), 'ok', 7000);
  (r.avisos || []).slice(0, 3).forEach(a => pmToast_(a, 'war', 7000));
  if (r.itens && r.itens.aprovados === 0) pmToast_('O modelo “' + r.modelo + '” ainda não tem itens aprovados.', 'war', 9000);
  if (await pmRecarregar_()) pmRender_();
}

// ── Aba Modelos e itens ─────────────────────────────────────────────────────
function pmRenderModelos_() {
  const el = document.getElementById('pm-aba'); if (!el) return;
  const mods = PM.idx.modelos;
  el.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:10px">${pmaSuper_() ? '<button class="btn btn-sm btn-gh" style="margin-right:8px" onclick="pmaLiberacaoAbrir_()">🔒 Liberação das preventivas</button>' : ''}<button class="btn btn-sm btn-gh" style="margin-right:8px" onclick="pmImportarAbrir_()">📥 Importar do Sheets</button><button class="btn btn-sm btn-p" onclick="pmNovoModelo_()">＋ Novo modelo</button></div>` +
    (mods.length ? mods.map(m => `<div class="edit-row" style="align-items:center;gap:10px;flex-wrap:wrap">
      <div style="flex:1;min-width:180px"><div style="font-size:15px;font-weight:500">${_esc(m.nome)}</div>
        <div style="font-size:13px;color:var(--txt3)">${Object.keys(m.maqs).length} ativo(s) · ${m.ativos} iten(s) ativo(s)</div></div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${m.rasc ? `<span class="badge b-pen">${m.rasc} rascunho</span>` : ''}${m.rev ? `<span class="badge b-pre">${m.rev} em revisão</span>` : ''}${m.aprov ? `<span class="badge b-mel">${m.aprov} aprovado(s)</span>` : ''}
        ${!m.ativos ? '<span class="badge b-pen">sem itens</span>' : ''}</div>
      <button class="btn btn-sm btn-gh" data-k="${_esc(m.key)}" onclick="pmAbrirModelo_(this.dataset.k)">Abrir itens</button></div>`).join('')
      : '<div class="empty"><p>Nenhum modelo ainda. Crie um novo ou monte o plano de um ativo.</p></div>');
}

// ── Importar modelos do Google Sheets (pmImportarApp: prévia → importar) ──
function pmImpKey_(s) { return pmNorm_(s).replace(/[^a-z0-9]+/g, ' ').trim(); }
PM.imp = { planilha: '', aba: 'Itens', prev: null, sel: new Set() };
function pmImpHtml_() {
  const I = PM.imp, r = I.prev;
  let h = `<div style="font-size:13px;color:var(--txt2);margin-bottom:8px">Cole o link da planilha do Google Sheets (compartilhada com a conta do sistema). Itens novos entram como <b>Rascunho</b>; item que mudou volta para Rascunho; "APAGAR" na Obs_PCM desativa o item.</div>
    <input id="pmi-url" style="width:100%;margin-bottom:6px" placeholder="Link ou ID da planilha" value="${_esc(I.planilha)}">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><label style="font-size:13px">Aba <input id="pmi-aba" style="width:120px" value="${_esc(I.aba)}"></label>
    <button class="btn btn-sm btn-gh" onclick="pmImportarPrevia_()">Prévia</button></div>`;
  if (r) {
    const x = r.resumo, err = new Set((x.modelosComErro || []).map(pmImpKey_));
    h += `<div style="font-size:13px;margin-bottom:6px">${r.previa ? 'PRÉVIA (nada gravado)' : '<b>IMPORTADO</b>'}: <b>${x.novos}</b> novo(s) · <b>${x.atualizar}</b> alterado(s) (${x.voltamRascunho} voltam p/ Rascunho) · <b>${x.apagar}</b> a desativar · ${x.iguais} iguais · ${x.ignoradas} duplicado(s) ignorado(s)</div>`;
    (x.avisosGlobais || []).forEach(m => { h += `<div style="color:var(--red);font-size:13px">⚠ ${_esc(m)}</div>`; });
    if (x.erros.length) h += `<div style="color:var(--red);font-size:13px;margin:4px 0">Erros (o modelo inteiro fica de fora):</div><div style="max-height:110px;overflow:auto;font-size:12px">${x.erros.map(e => `linha ${e.linha} ${_esc(e.id)}: ${_esc(e.motivo)}`).join('<br>')}</div>`;
    if (r.previa) {
      h += `<div style="font-weight:700;margin:10px 0 4px">Modelos a importar</div><div style="max-height:180px;overflow:auto">` +
        r.modelos.map((m, i) => { const bad = err.has(pmImpKey_(m.nome));
          return `<label style="display:block;font-size:14px"><input type="checkbox" ${bad ? 'disabled' : ''} ${I.sel.has(m.nome) ? 'checked' : ''} onchange="pmImpSel_(${i},this.checked)"> ${_esc(m.nome)} <span style="color:var(--txt3)">(${m.itens} itens${bad ? ' · com erro' : ''})</span></label>`; }).join('') + `</div>
        <div style="margin-top:12px"><button class="btn btn-p" onclick="pmImportarReal_()">Importar selecionados</button></div>`;
    }
  }
  return h;
}
function pmImpSel_(i, on) { const m = PM.imp.prev.modelos[i]; if (on) PM.imp.sel.add(m.nome); else PM.imp.sel.delete(m.nome); }
function pmImportarAbrir_() { PM.imp.prev = null; PM.imp.sel = new Set(); pmImpRender_(); }
function pmImpRender_() { pmModal_('pmi-modal', 'Importar modelos do Sheets', '<div id="pmi-corpo">' + pmImpHtml_() + '</div>', 640); }
function pmImpLer_() { const u = document.getElementById('pmi-url'), a = document.getElementById('pmi-aba'); if (u) PM.imp.planilha = u.value.trim(); if (a) PM.imp.aba = a.value.trim() || 'Itens'; }
async function pmImportarPrevia_() {
  pmImpLer_();
  const r = await pmChamar_({ action: 'pmImportarApp', planilha: PM.imp.planilha, aba: PM.imp.aba, real: false });
  if (!r || !r.ok) return;
  PM.imp.prev = r; PM.imp.sel = new Set();
  const err = new Set((r.resumo.modelosComErro || []).map(pmImpKey_));
  r.modelos.forEach(m => { if (!err.has(pmImpKey_(m.nome))) PM.imp.sel.add(m.nome); });
  pmImpRender_();
}
async function pmImportarReal_() {
  pmImpLer_();
  const mods = [...PM.imp.sel];
  if (!mods.length) { pmToast_('Marque ao menos um modelo.', 'war'); return; }
  if (!confirm('Importar ' + mods.length + ' modelo(s)? Itens novos entram como Rascunho.')) return;
  const r = await pmChamar_({ action: 'pmImportarApp', planilha: PM.imp.planilha, aba: PM.imp.aba, modelos: mods, real: true });
  if (!r || !r.ok) return;
  PM.imp.prev = r; pmImpRender_();
  pmToast_('Importação concluída.', 'ok');
  if (await pmRecarregar_()) pmRender_();
}

function pmNovoModelo_() {
  const nome = (prompt('Nome do novo modelo (ex.: TFS ULMA):') || '').replace(/\s+/g, ' ').trim();
  if (!nome) return;
  if (nome.length > 60) { pmToast_('Nome acima de 60 caracteres.', 'war'); return; }
  const k = pmNorm_(nome);
  PM.modelo = { key: k, nome: PM.idx.mod[k] ? PM.idx.mod[k].nome : nome, sel: new Set() };
  PM.filtroStatus = ''; PM.mostrarInativos = false; PM.selecionar = false;
  pmModeloModal_();
}

function pmAbrirModelo_(key) {
  const m = PM.idx.mod[key]; if (!m) return;
  PM.modelo = { key, nome: m.nome, sel: new Set() };
  PM.filtroStatus = (m.rasc + m.rev) ? 'pend' : ''; PM.mostrarInativos = false; PM.selecionar = false;
  pmModeloModal_();
}

function pmModeloAtual_() { return PM.idx.mod[PM.modelo.key] || { nome: PM.modelo.nome, itens: [], ativos: 0, aprov: 0, rev: 0, rasc: 0, inativos: 0 }; }

function pmModeloModal_() {
  const md = pmModeloAtual_();
  const outros = PM.idx.modelos.filter(x => x.key !== PM.modelo.key && x.ativos > 0);
  pmModal_('m-pm-modelo', 'Itens — ' + _esc(md.nome), `
    <div id="pm-m-topo" style="margin-bottom:12px"></div>
    <div id="pm-m-itens" style="max-height:380px;overflow-y:auto;border:1px solid var(--bord);border-radius:var(--rs);padding:4px 10px;margin-bottom:14px"></div>
    <details style="margin-bottom:10px"><summary style="cursor:pointer;font-size:15px;font-weight:600">⚙ Mais opções</summary>
      <div style="margin-top:10px">
        <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
          <label style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" id="pm-m-inat" onchange="pmFiltroStatus_()" style="${PM_CHK}"> mostrar itens inativos</label>
          <button class="btn btn-sm btn-gh" onclick="pmSelecionarToggle_()">☑ ${PM.selecionar ? 'Sair da seleção de itens' : 'Selecionar itens (revisão / devolver)'}</button>
        </div>
        <details style="margin-bottom:10px"><summary style="cursor:pointer;font-size:15px;font-weight:600">＋ Adicionar itens</summary>
          <div class="fg-row" style="margin-top:10px">
            <div class="fg"><label>Disciplina</label><select id="pm-a-disc"><option value="Mecanico">Mecânico</option><option value="Eletrico">Elétrico</option></select></div>
            <div class="fg"><label>Frequência padrão</label><select id="pm-a-freq">${PM_FREQS.map(f => `<option value="${f}"${f === 'M' ? ' selected' : ''}>${PM_FREQ_NOME[f]} (${f})</option>`).join('')}</select></div>
          </div>
          <div class="fg"><label>Sistema / conjunto (opcional, vale para todas as linhas)</label>
            <input type="text" id="pm-a-sis" list="pm-dl-sis" maxlength="60" placeholder="ex.: Circuito Pneumático"><datalist id="pm-dl-sis">${pmSistemas_(PM.dados.itens).map(x => `<option value="${_esc(x)}">`).join('')}</datalist></div>
          <div class="fg"><label>Um item por linha (opcional: “T|texto” muda a frequência da linha)</label>
            <textarea id="pm-a-txt" rows="5" placeholder="Verificar correias&#10;T|Lubrificar rolamentos"></textarea></div>
          <button class="btn btn-sm btn-p" onclick="pmAdicionarItens_()">Adicionar como rascunho</button>
        </details>
        <details><summary style="cursor:pointer;font-size:15px;font-weight:600">⧉ Copiar itens de outro modelo</summary>
          <div class="fg" style="margin-top:10px"><label>Modelo de origem</label><select id="pm-k-de"><option value="">Selecione…</option>${outros.map(x => `<option value="${_esc(x.nome)}">${_esc(x.nome)} (${x.ativos})</option>`).join('')}</select></div>
          <div class="fg"><label>Frequências</label><div style="display:flex;gap:14px;flex-wrap:wrap">${PM_FREQS.map(f => `<label style="display:flex;gap:6px;align-items:center;font-size:15px"><input type="checkbox" class="pm-k-fq" value="${f}" checked style="${PM_CHK}"> ${PM_FREQ_NOME[f]}</label>`).join('')}</div></div>
          <button class="btn btn-sm btn-p" onclick="pmCopiarItens_()">Copiar como rascunho</button>
        </details>
      </div>
    </details>
    ${pmaSuper_() ? `<details style="margin-top:6px;padding:8px 10px;border:1px dashed var(--red);border-radius:var(--rs)">
      <summary style="cursor:pointer;font-size:13px;font-weight:700">🔒 Ferramentas do administrador</summary>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="btn btn-sm btn-gh" onclick="pmaPedir_('limpar_testes')">🧹 Limpar testes de execução</button>
        <button class="btn btn-sm btn-gh" onclick="pmaRenomear_()">✏ Renomear modelo</button>
        <button class="btn btn-sm btn-gh" onclick="pmaPedir_('apagar_modelo', PM.modelo.nome)">🗑 Apagar itens deste modelo</button>
        <button class="btn btn-sm btn-gh" onclick="pmaLiberacaoAbrir_()">🚀 Liberação das preventivas</button></div></details>` : ''}`, 820);
  document.getElementById('pm-m-inat').checked = PM.mostrarInativos;
  pmModeloLista_();
}

// Visão simples: o que falta aprovar + botão único "Aprovar todos". O resto fica em "Mais opções".
function pmFiltroStatus_() { const c = document.getElementById('pm-m-inat'); PM.mostrarInativos = !!(c && c.checked); pmModeloLista_(); }
function pmModeloAba_(v) { PM.filtroStatus = v; pmModeloLista_(); }
function pmSelecionarToggle_() {
  PM.selecionar = !PM.selecionar;
  if (!PM.selecionar) PM.modelo.sel.clear();
  pmModeloModal_(); // refaz o texto do botão
  pmToast_(PM.selecionar ? 'Marque os itens e use os botões acima da lista.' : 'Seleção desligada.', 'inf', 3500);
}

function pmModeloVisiveis_() {
  const F = PM.filtroStatus;
  return pmModeloAtual_().itens.filter(it => (PM.mostrarInativos || pmAtivo_(it.Ativo)) &&
    (!F || (F === 'pend' ? pmStatus_(it.Status) !== 'Aprovado' : pmStatus_(it.Status) === F)));
}

function pmModeloTopo_() {
  const el = document.getElementById('pm-m-topo'); if (!el) return;
  const md = pmModeloAtual_(), pend = md.rasc + md.rev, F = PM.filtroStatus;
  const aba = (v, rot) => `<button class="btn btn-sm btn-gh" style="${F === v ? 'border-color:var(--red);font-weight:700' : ''}" onclick="pmModeloAba_('${v}')">${rot}</button>`;
  const estado = !md.ativos
    ? '<div style="padding:12px;border:1px solid var(--bord);border-radius:var(--rs);font-size:15px">Este modelo ainda não tem itens. Abra “⚙ Mais opções” para adicionar ou copiar de outro modelo.</div>'
    : pend
      ? `<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px;border:1px solid var(--org);border-radius:var(--rs)">
           <div style="flex:1;min-width:200px;font-size:16px"><b>${pend}</b> item(ns) aguardando aprovação<div style="font-size:13px;color:var(--txt3)">${md.aprov} já aprovado(s)</div></div>
           <button class="btn btn-p" onclick="pmAprovarTodos_()">✔ Aprovar todos (${pend})</button></div>`
      : `<div style="padding:12px;border:1px solid var(--bord);border-radius:var(--rs);font-size:16px">✅ Todos os <b>${md.aprov}</b> itens estão aprovados e já valem nos checklists.</div>`;
  const sel = PM.selecionar ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;padding:8px;border:1px dashed var(--bord);border-radius:var(--rs)">
      <button class="btn btn-sm btn-gh" onclick="pmModeloSelTodos_(true)">Marcar visíveis</button>
      <button class="btn btn-sm btn-gh" onclick="pmModeloSelTodos_(false)">Limpar</button>
      <button class="btn btn-sm btn-gh" onclick="pmMudarStatus_('Em revisao')">➜ Enviar p/ revisão</button>
      <button class="btn btn-sm btn-gh" onclick="pmMudarStatus_('Aprovado')">✔ Aprovar marcados</button>
      <button class="btn btn-sm btn-gh" onclick="pmMudarStatus_('Rascunho')">↩ Devolver p/ rascunho</button></div>` : '';
  el.innerHTML = estado + `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center">
      ${aba('pend', 'Para aprovar (' + pend + ')')}${aba('Aprovado', 'Aprovados (' + md.aprov + ')')}${aba('', 'Todos')}
      <span style="flex:1"></span><button class="btn btn-sm btn-gh" onclick="pmaImprimirModelo_()">🖨 Imprimir para conferir</button></div>` + sel;
}

function pmModeloLista_() {
  pmModeloTopo_();
  const el = document.getElementById('pm-m-itens'); if (!el) return;
  const vis = pmModeloVisiveis_(), sel = PM.modelo.sel;
  if (!vis.length) { el.innerHTML = `<div style="padding:14px;color:var(--txt3)">${PM.filtroStatus === 'pend' ? 'Nada para aprovar. 🎉' : 'Nenhum item aqui.'}</div>`; return; }
  const ord = (a, b) => (Number(a.Ordem) || 1e9) - (Number(b.Ordem) || 1e9) || String(a.ID_Item).localeCompare(String(b.ID_Item));
  const linhaItem = (it) => {
    const st = pmStatus_(it.Status), ina = !pmAtivo_(it.Ativo);
    return `<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid var(--bord);${ina ? 'opacity:.5' : ''}">
      ${PM.selecionar ? `<input type="checkbox" data-id="${_esc(it.ID_Item)}" ${sel.has(String(it.ID_Item)) ? 'checked' : ''} onchange="pmItemToggle_(this)" style="width:18px;height:18px;margin-top:3px">` : ''}
      <div style="flex:1;font-size:15px">${_esc(it.Descricao)}${ina ? ' <span class="badge b-pen">inativo</span>' : ''}</div>
      <span style="font-size:12px;color:var(--txt3);white-space:nowrap;margin-top:3px" title="origem: ${_esc(it.Freq_Origem || 'Manual')}">${PM_FREQ_NOME[it.Freq] || _esc(it.Freq)}</span>
      ${st === 'Aprovado' ? '<span title="Aprovado" style="color:#2ecc71;margin-top:1px">✓</span>' : `<span class="badge ${PM_STATUS_CLS[st]}" title="${PM_STATUS_LBL[st]}">Aguardando</span>`}
      <button class="btn btn-sm btn-gh" data-id="${_esc(it.ID_Item)}" title="Editar item" onclick="pmEditarItem_(this.dataset.id)">✎</button></div>`;
  };
  const grupo = (disc, rot) => {
    const L = vis.filter(it => String(it.Disciplina).trim() === disc).sort(ord);
    if (!L.length) return '';
    return `<div style="font-size:13px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:1px;padding:8px 0 4px">${rot}</div>` +
      pmAgrupar_(L).map(g => `<div style="font-size:14px;font-weight:600;color:var(--txt2);padding:8px 0 2px">${g.sistema ? _esc(g.sistema) : '<span style="font-weight:400;font-style:italic">Sem sistema</span>'}</div>` + g.itens.map(linhaItem).join('')).join('');
  };
  el.innerHTML = grupo('Mecanico', 'Mecânico') + grupo('Eletrico', 'Elétrico');
}

// Um clique: tudo que está em rascunho/revisão vira Aprovado (passa por "Em revisão", que o servidor exige).
async function pmAprovarTodos_() {
  const md = pmModeloAtual_(), ativos = md.itens.filter(it => pmAtivo_(it.Ativo));
  const rasc = ativos.filter(it => pmStatus_(it.Status) === 'Rascunho'), rev = ativos.filter(it => pmStatus_(it.Status) === 'Em revisao');
  const total = rasc.length + rev.length;
  if (!total) { pmToast_('Nada para aprovar.', 'inf'); return; }
  const semFreq = ativos.filter(it => pmStatus_(it.Status) !== 'Aprovado' && PM_FREQS.indexOf(String(it.Freq).trim()) < 0);
  if (semFreq.length) { pmToast_(semFreq.length + ' item(ns) sem frequência válida, ex.: “' + String(semFreq[0].Descricao).slice(0, 60) + '”. Edite (✎) antes de aprovar.', 'war', 9000); return; }
  if (!confirm('Aprovar ' + total + ' item(ns) de “' + md.nome + '”?\nEles passam a valer nos checklists das O.S. de preventiva.')) return;
  if (rasc.length) {
    const r1 = await pmChamar_({ action: 'pmAprovarItens', ids: rasc.map(it => String(it.ID_Item)), para: 'Em revisao' });
    if (!r1 || !r1.ok) return;
  }
  const r2 = await pmChamar_({ action: 'pmAprovarItens', ids: rasc.concat(rev).map(it => String(it.ID_Item)), para: 'Aprovado' });
  if (await pmRecarregar_()) { pmModeloLista_(); pmRender_(); }
  if (!r2 || !r2.ok) { pmToast_('Não consegui concluir a aprovação. Nada foi perdido: tente de novo.', 'er', 8000); return; }
  pmToast_(r2.alterados + ' item(ns) aprovado(s).', 'ok', 5000);
  PM.filtroStatus = ''; pmModeloLista_(); // nada mais para aprovar: mostra todos
}

function pmItemToggle_(cb) { if (cb.checked) PM.modelo.sel.add(cb.dataset.id); else PM.modelo.sel.delete(cb.dataset.id); }
function pmModeloSelTodos_(on) { const s = PM.modelo.sel; if (!on) s.clear(); else pmModeloVisiveis_().forEach(it => s.add(String(it.ID_Item))); pmModeloLista_(); }

async function pmMudarStatus_(para) {
  const md = pmModeloAtual_(), ids = pmElegiveis_(md.itens, [...PM.modelo.sel], para);
  if (!ids.length) { pmToast_('Marque itens que possam ir para “' + PM_STATUS_LBL[para] + '” (' + ({ 'Em revisao': 'rascunhos', 'Aprovado': 'itens em revisão', 'Rascunho': 'itens em revisão ou aprovados' })[para] + ').', 'war', 6000); return; }
  const ignorados = PM.modelo.sel.size - ids.length;
  if (!confirm((para === 'Aprovado' ? 'Aprovar ' : para === 'Rascunho' ? 'Devolver para rascunho ' : 'Enviar para revisão ') + ids.length + ' item(ns)?' + (ignorados ? '\n(' + ignorados + ' marcado(s) não se aplicam e serão ignorados.)' : ''))) return;
  const r = await pmChamar_({ action: 'pmAprovarItens', ids, para });
  if (!r || !r.ok) return;
  pmToast_(r.alterados + ' item(ns) → ' + PM_STATUS_LBL[para] + '.');
  PM.modelo.sel.clear();
  if (await pmRecarregar_()) { pmModeloLista_(); if (PM.aba) pmRender_(); }
}

async function pmAdicionarItens_() {
  const linhas = pmParseLinhas_(document.getElementById('pm-a-txt').value, document.getElementById('pm-a-freq').value);
  if (!linhas.length) { pmToast_('Digite ao menos um item.', 'war'); return; }
  const disc = document.getElementById('pm-a-disc').value, sis = document.getElementById('pm-a-sis').value.replace(/\s+/g, ' ').trim();
  const r = await pmChamar_({ action: 'pmItensLote', modelo: PM.modelo.nome, itens: linhas.map(l => ({ Disciplina: disc, Freq: l.Freq, Descricao: l.Descricao, Sistema: sis })) });
  if (!r || !r.ok) return;
  pmToast_(`${r.criados} item(ns) criado(s) como rascunho` + (r.pulados ? `; ${r.pulados} já existia(m).` : '.'));
  PM.modelo.nome = r.modelo; PM.modelo.key = pmNorm_(r.modelo);
  document.getElementById('pm-a-txt').value = ''; // mantém o Sistema digitado: o próximo lote costuma ser do mesmo conjunto
  if (await pmRecarregar_()) { pmModeloLista_(); pmRender_(); }
}

async function pmCopiarItens_() {
  const de = document.getElementById('pm-k-de').value;
  if (!de) { pmToast_('Escolha o modelo de origem.', 'war'); return; }
  const freqs = [...document.querySelectorAll('.pm-k-fq:checked')].map(e => e.value);
  if (!freqs.length) { pmToast_('Marque ao menos uma frequência.', 'war'); return; }
  const r = await pmChamar_({ action: 'pmCopiarItens', de, para: PM.modelo.nome, freqs });
  if (!r || !r.ok) return;
  pmToast_(`${r.criados} item(ns) copiado(s) como rascunho` + (r.pulados ? `; ${r.pulados} já existia(m).` : '.') + ' Precisam de nova aprovação.', 'ok', 7000);
  PM.modelo.nome = r.modelo; PM.modelo.key = pmNorm_(r.modelo);
  if (await pmRecarregar_()) { pmModeloModal_(); pmRender_(); }
}

// ── Editar um item ──────────────────────────────────────────────────────────
function pmEditarItem_(id) {
  const it = pmModeloAtual_().itens.find(x => String(x.ID_Item) === String(id)); if (!it) return;
  PM.itemEd = String(id);
  pmModal_('m-pm-item', 'Editar item', `
    ${pmStatus_(it.Status) !== 'Rascunho' ? '<div style="font-size:14px;color:var(--org);margin-bottom:10px">Item já enviado/aprovado: mudar disciplina, frequência ou descrição volta o item para Rascunho. Mudar só o Sistema não.</div>' : ''}
    <div class="fg-row">
      <div class="fg"><label>Disciplina</label><select id="pm-e-disc"><option value="Mecanico"${it.Disciplina === 'Mecanico' ? ' selected' : ''}>Mecânico</option><option value="Eletrico"${it.Disciplina === 'Eletrico' ? ' selected' : ''}>Elétrico</option></select></div>
      <div class="fg"><label>Frequência</label><select id="pm-e-freq">${PM_FREQS.map(f => `<option value="${f}"${it.Freq === f ? ' selected' : ''}>${PM_FREQ_NOME[f]} (${f})</option>`).join('')}</select></div>
    </div>
    <div class="fg"><label>Sistema / conjunto</label><input type="text" id="pm-e-sis" list="pm-dl-sis-e" maxlength="60" value="${_esc(it.Sistema || '')}"><datalist id="pm-dl-sis-e">${pmSistemas_(PM.dados.itens).map(x => `<option value="${_esc(x)}">`).join('')}</datalist></div>
    <div class="fg"><label>Descrição</label><textarea id="pm-e-desc" rows="3" maxlength="500">${_esc(it.Descricao)}</textarea></div>
    <div class="fg-row">
      <div class="fg"><label>Ordem</label><input type="number" id="pm-e-ord" min="1" max="9999" value="${_esc(it.Ordem)}"></div>
      <div class="fg"><label>Ativo</label><select id="pm-e-ativo"><option value="Sim"${pmAtivo_(it.Ativo) ? ' selected' : ''}>Sim</option><option value="Nao"${pmAtivo_(it.Ativo) ? '' : ' selected'}>Não</option></select></div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-gh" onclick="pmFechar_('m-pm-item')">Cancelar</button>
      <button class="btn btn-p" onclick="pmSalvarItem_()">💾 Salvar</button></div>`, 520);
}

async function pmSalvarItem_() {
  const id = PM.itemEd; if (!id) return;
  const row = { Disciplina: document.getElementById('pm-e-disc').value, Freq: document.getElementById('pm-e-freq').value,
                Descricao: document.getElementById('pm-e-desc').value.replace(/\s+/g, ' ').trim(),
                Sistema: document.getElementById('pm-e-sis').value.replace(/\s+/g, ' ').trim(),
                Ordem: parseInt(document.getElementById('pm-e-ord').value, 10), Ativo: document.getElementById('pm-e-ativo').value };
  if (!isFinite(row.Ordem)) { pmToast_('Ordem inválida.', 'war'); return; }
  const r = await pmChamar_({ action: 'update', sheet: 'modelosItens', id, idCol: 'ID_Item', row });
  if (!r || !r.ok) return;
  pmFechar_('m-pm-item');
  pmToast_(r.voltouRascunho ? 'Item salvo e devolvido para Rascunho (precisa de nova aprovação).' : 'Item salvo.', r.voltouRascunho ? 'war' : 'ok', 6000);
  if (await pmRecarregar_()) { pmModeloLista_(); pmRender_(); }
}
