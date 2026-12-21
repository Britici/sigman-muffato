// pm-checklist.js — Ordem de Manutenção Preventiva (página inteira): abre o plano da ocorrência, grava o resultado de cada item,
// imprime o plano completo para preenchimento à mão e volta para a página de origem ao salvar/cancelar.
// Servidor: GET pmChecklistTela (leitura) e POST pmGravarChecklist (grava, só online).
var PMC = { dados: null, sel: {}, fotos: [], busy: false, voltar: 'planejadas', man: '', ini: '', fim: '' };
// Botões da tela -> valor gravado: OK=OK, REPARADO-OK=CORRIGI, NOK=CORRETIVA|PARAR (escolha obrigatória), NÃO SE APLICA=NA (sem observação)
var PMC_BTN = [['OK', 'OK'], ['CORRIGI', 'REPARADO - OK'], ['NOK', 'NOK'], ['NA', 'NÃO SE APLICA']];
var PMC_NOK = [['CORRETIVA', 'Abrir corretiva'], ['PARAR', 'Parar máquina']];
var PMC_NOME = { OK: 'OK', CORRIGI: 'REPARADO - OK', CORRETIVA: 'NOK — corretiva aberta', PARAR: 'NOK — máquina parada', NA: 'NÃO SE APLICA' };
var PMC_FREQ = { Q: 'Quinzenal', M: 'Mensal', T: 'Trimestral', S: 'Semestral', A: 'Anual' };
var PMC_DISC = { Mecanico: 'Mecânico', Eletrico: 'Elétrico' };

function pmcEsc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function pmcAgora_() { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
function pmcBtn_(s) { return !s ? '' : (s.Resultado === 'CORRETIVA' || s.Resultado === 'PARAR' || s.nok) ? 'NOK' : (s.Resultado || ''); }
function pmcFd_(x) { return typeof fd === 'function' ? fd(x) : String(x || ''); }

(function () { // estilos do botão "REPARADO - OK" e "NÃO SE APLICA" (os demais usam as classes do app)
  if (typeof document === 'undefined' || !document.head || !document.createElement) return;
  try {
    if (document.getElementById('pmc-css')) return;
    var st = document.createElement('style'); st.id = 'pmc-css';
    st.textContent = '.pmc-row{padding:10px 0;border-bottom:1px solid var(--bord)}.pmc-row:last-child{border-bottom:none}' +
      '.pmc-b{padding:6px 11px;border-radius:var(--rs);border:1px solid var(--bord);background:var(--inp);color:var(--txt);font-size:13px;font-weight:700;cursor:pointer}' +
      '.pmc-b[disabled]{opacity:.55;cursor:default}.pmc-b.on.ok{background:var(--grn);color:#000;border-color:var(--grn)}' +
      '.pmc-b.on.rep{background:#2f7de1;color:#fff;border-color:#2f7de1}.pmc-b.on.nok{background:var(--red);color:#fff;border-color:var(--red)}' +
      '.pmc-b.on.na{background:#6b7280;color:#fff;border-color:#6b7280}.pmc-sis{font-size:12px;font-weight:700;color:var(--txt3);margin:10px 0 2px;text-transform:uppercase;letter-spacing:.5px}' +
      '.pmc-in{background:var(--inp);border:1px solid var(--bord);border-radius:4px;color:var(--txt);font-size:14px;padding:6px 8px;width:100%;outline:none;margin-top:6px}';
    document.head.appendChild(st);
  } catch (e) {}
})();

// Puro/testável: monta o corpo do POST a partir do estado. Retorna {erro} ou {body}.
// sel: {ID_Item:{Resultado,Observacao}}; itens já gravados ficam travados e não são reenviados. NÃO SE APLICA não exige observação.
function pmcMontarEnvio_(dados, sel, manutentor, finalizar, nFotos) {
  var itens = [], faltam = 0, nokSem = 0;
  (dados.itens || []).forEach(function (it) {
    if (it.Resultado) return;
    var s = sel[it.ID_Item];
    if (!s || !s.Resultado) { faltam++; if (s && s.nok) nokSem++; return; }
    var obs = String(s.Observacao || '').trim();
    if (s.Resultado !== 'OK' && s.Resultado !== 'NA' && obs.length < 3) { itens.push({ _erro: it.ID_Item }); return; }
    itens.push({ ID_Item: it.ID_Item, Resultado: s.Resultado, Observacao: s.Resultado === 'NA' ? '' : obs });
  });
  if (nokSem) return { erro: 'Em NOK escolha: abrir corretiva ou parar a máquina.' };
  if (itens.filter(function (x) { return x._erro; }).length) return { erro: 'Descreva o que foi feito/encontrado (mín. 3 letras) nos itens REPARADO ou NOK.' };
  if (!String(manutentor || '').trim()) return { erro: 'Informe o manutentor.' };
  if (finalizar && faltam) return { erro: 'Faltam ' + faltam + ' item(ns) sem resultado. Para finalizar todos precisam ser preenchidos.' };
  if (!finalizar && !itens.length && !nFotos) return { erro: 'Nenhum item ou foto novos para salvar.' };
  return { body: { action: 'pmGravarChecklist', chave: dados.chave, itens: itens, finalizar: !!finalizar, manutentor: String(manutentor).trim() } };
}

// ── navegação ──
function pmcPagina_() { return document.getElementById('pmc-pagina'); }
function pmcVoltar_() {
  var alvo = PMC.voltar || 'planejadas';
  PMC.dados = null;
  if (typeof showPage === 'function') showPage(alvo);
}
function pmcTemAlteracao_() {
  var k, sel = PMC.sel || {};
  for (k in sel) if (sel[k] && (sel[k].Resultado || sel[k].nok)) return true;
  return (PMC.fotos || []).length > 0;
}
function pmcCancelar_() {
  if (PMC.busy) return;
  if (pmcTemAlteracao_() && !confirm('Cancelar o preenchimento? O que não foi salvo será perdido.')) return;
  pmcVoltar_();
}

function pmcAbrir_(chave) {
  if (PMC.busy) return;
  var atual = (typeof localStorage !== 'undefined' && (function () { try { return localStorage.getItem('sigman_lastpage'); } catch (e) { return ''; } })()) || 'planejadas';
  if (!PMC.dados || atual !== 'pm-checklist') PMC.voltar = (atual && atual !== 'pm-checklist') ? atual : (PMC.voltar || 'planejadas');
  PMC.busy = true; PMC.sel = {}; PMC.fotos = []; PMC.ini = pmcAgora_(); PMC.fim = ''; PMC.dados = null;
  if (typeof showPage === 'function') showPage('pm-checklist');
  var el = pmcPagina_(); if (el) el.innerHTML = '<div class="card" style="padding:16px;text-align:center">Carregando plano…</div>';
  apiGet({ action: 'pmChecklistTela', chave: chave }).then(function (r) {
    PMC.busy = false;
    if (!r || !r.ok) { pmcErro_((r && (r.error || r.code)) || 'Sem resposta do servidor.'); return; }
    PMC.dados = r; pmcRender_();
  }).catch(function () { PMC.busy = false; pmcErro_('Falha ao consultar o servidor.'); });
}
function pmcErro_(msg) {
  var el = pmcPagina_();
  if (el) el.innerHTML = '<div class="ph"><div class="pt"><small>PCM · Manutenção</small>Ordem de Manutenção Preventiva</div><button class="btn btn-sm btn-gh" onclick="pmcVoltar_()">← Voltar</button></div>' +
    '<div class="card" style="color:var(--red-l,#ff4d65)">' + pmcEsc_(msg) + '</div>';
}

// ── ações de preenchimento ──
function pmcSet_(id, btn) {
  var s = PMC.sel[id] || (PMC.sel[id] = {});
  if (btn === 'NOK') { s.nok = true; if (s.Resultado !== 'CORRETIVA' && s.Resultado !== 'PARAR') s.Resultado = ''; }
  else { s.nok = false; s.Resultado = btn; }
  pmcRender_();
}
function pmcNok_(id, res) { var s = PMC.sel[id] || (PMC.sel[id] = {}); s.nok = true; s.Resultado = res; pmcRender_(); }
function pmcObs_(id, v) { var s = PMC.sel[id] || (PMC.sel[id] = {}); s.Observacao = v; }
function pmcCampo_(k, v) { PMC[k] = v; }

// Fotos do plano (várias, no fim do checklist). Opcionais.
function pmcFoto_(input) {
  var arr = Array.prototype.slice.call(input.files || []).filter(function (f) { return /^image\//.test(f.type); }); input.value = '';
  var max = 10 - PMC.fotos.length - (PMC.dados.fotos || []).length;
  arr = arr.slice(0, Math.max(0, max));
  if (!arr.length) { pmToast_('Limite de 10 fotos por plano.', 'war', 4000); return; }
  Promise.all(arr.map(function (f) { return _compressFile(f).then(function (r) { return { file: f, b64: r.b64, dataUrl: r.dataUrl, url: '' }; }); }))
    .then(function (novas) { PMC.fotos = PMC.fotos.concat(novas); pmcRender_(); })
    .catch(function () { pmToast_('Não foi possível ler a foto.', 'er', 5000); });
}
function pmcFotoDel_(i) { PMC.fotos.splice(i, 1); pmcRender_(); }
// Sobe as fotos ainda não enviadas. Devolve false se alguma falhar (nada é gravado).
async function pmcSubirFotos_(dados) {
  var key = 'PM_' + String(dados.chave).replace(/[^A-Za-z0-9_\-]/g, '_');
  for (var i = 0; i < PMC.fotos.length; i++) {
    var f = PMC.fotos[i]; if (f.url) continue;
    var ext = (f.file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
    var r = await apiPost({ action: 'uploadFoto', numero: key, fileName: key + '_' + Date.now() + '_' + (i + 1) + '.' + ext, mimeType: f.file.type || 'image/jpeg', base64: f.b64 }, true);
    if (!r || !r.ok) { pmToast_('Foto ' + (i + 1) + ' não enviada. Nada foi gravado; tente de novo.', 'er', 7000); return false; }
    f.url = r.fileUrl;
  }
  return true;
}

// ── tela ──
function pmcScroller_() {
  var el = pmcPagina_();
  while (el && el.parentElement) {
    el = el.parentElement;
    try { var o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight) return el; } catch (e) { return null; }
  }
  return null;
}
function pmcBtns_(it, res, travado) {
  var bsel = travado ? (it.Resultado === 'CORRETIVA' || it.Resultado === 'PARAR' ? 'NOK' : it.Resultado) : pmcBtn_(PMC.sel[it.ID_Item]);
  var cls = { OK: 'ok', CORRIGI: 'rep', NOK: 'nok', NA: 'na' }, id = pmcEsc_(it.ID_Item), h = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">';
  PMC_BTN.forEach(function (r) {
    h += '<button class="pmc-b ' + cls[r[0]] + (bsel === r[0] ? ' on' : '') + '" ' + (travado ? 'disabled ' : '') + 'onclick="pmcSet_(\'' + id + '\',\'' + r[0] + '\')">' + r[1] + '</button>';
  });
  h += '</div>';
  if (bsel === 'NOK') {
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center"><span style="font-size:12px">Ação:</span>';
    PMC_NOK.forEach(function (r) {
      h += '<button class="pmc-b nok' + (res === r[0] ? ' on' : '') + '" ' + (travado ? 'disabled ' : '') + 'onclick="pmcNok_(\'' + id + '\',\'' + r[0] + '\')">' + r[1] + '</button>';
    });
    h += '</div>';
  }
  return h;
}
function pmcRender_() {
  var d = PMC.dados, el = pmcPagina_(); if (!d || !el) return;
  var sc = pmcScroller_(), top = sc ? sc.scrollTop : (window.scrollY || 0);
  var nome = (typeof CU !== 'undefined' && CU && CU.nome) || '';
  if (!PMC.man) PMC.man = d.manutentor || nome;
  var hoje = (typeof today === 'function') ? today() : '';
  var h = '<div class="ph"><div class="pt"><small>PCM · Manutenção</small>Ordem de Manutenção Preventiva</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gh" onclick="pmcImprimir_()">🖨️ Imprimir Ordem de Manutenção Preventiva</button>' +
    '<button class="btn btn-sm btn-gh" onclick="pmcCancelar_()">✖ Cancelar</button></div></div>';
  var travada = d.finalizada && d.osConcluida;
  h += '<div class="card"><div class="card-t">Dados da Preventiva</div><div class="fg-row">' +
    '<div class="fg"><label>Sala / Local</label><input readonly value="' + pmcEsc_(d.sala) + '"></div>' +
    '<div class="fg"><label>Ativo</label><input readonly value="' + pmcEsc_(d.maquina + (d.tag ? ' (' + d.tag + ')' : '')) + '"></div>' +
    '<div class="fg"><label>Modelo de Manutenção</label><input readonly value="' + pmcEsc_((d.modelos || []).join(', ')) + '"></div>' +
    '<div class="fg"><label>Periodicidade</label><input readonly value="' + pmcEsc_(PMC_FREQ[d.freq] || d.freq) + '"></div>' +
    '<div class="fg"><label>Vencimento / tolerância até</label><input readonly value="' + pmcEsc_(pmcFd_(d.venc) + ' / ' + pmcFd_(d.tolAte)) + '"></div>' +
    '<div class="fg"><label>O.S.</label><input readonly value="' + pmcEsc_(d.os || 'será criada ao salvar') + '"></div>' +
    '<div class="fg"><label>Data Execução</label><input readonly value="' + pmcEsc_(d.feitaEm ? pmcFd_(d.feitaEm) : pmcFd_(hoje)) + '"></div>' +
    '<div class="fg"><label>Manutentor</label><select id="pmc-mn" class="mn-select" ' + (travada ? 'disabled ' : '') + 'onchange="pmcCampo_(\'man\',this.value)"><option value="">Selecione...</option></select></div></div>' +
    '<div class="fg-row fg-3"><div class="fg"><label>Hora Início</label><input id="pmc-ini" type="time" value="' + pmcEsc_(PMC.ini) + '" oninput="pmcCampo_(\'ini\',this.value)"></div>' +
    '<div class="fg"><label>Hora Fim</label><input id="pmc-fim" type="time" value="' + pmcEsc_(PMC.fim) + '" oninput="pmcCampo_(\'fim\',this.value)" title="Em branco = hora de finalizar"></div></div></div>';
  if (d.finalizada && !d.osConcluida) h += '<div class="card" style="color:var(--red-l,#ff4d65)">⚠ Checklist finalizado, mas a O.S. ainda não foi concluída. Confira o manutentor e os horários e clique em Finalizar.</div>';
  else if (d.finalizada) h += '<div class="card">✅ Finalizada em ' + pmcEsc_(pmcFd_(d.feitaEm)) + ' por ' + pmcEsc_(d.manutentor) + '.</div>';
  if (d.aguardandoAprovacao) h += '<div class="card" style="color:var(--red-l,#ff4d65)">⚠ ' + Number(d.aguardandoAprovacao) + ' item(ns) deste plano ainda aguardam aprovação do PCM.</div>';
  var disc = '', sis = '', aberto = false;
  (d.itens || []).forEach(function (it) {
    if (it.Disciplina !== disc) { if (aberto) h += '</div>'; disc = it.Disciplina; sis = ''; aberto = true; h += '<div class="card" style="margin-bottom:10px"><div class="card-t">' + pmcEsc_(PMC_DISC[disc] || disc) + '</div>'; }
    if ((it.Sistema || '') !== sis) { sis = it.Sistema || ''; if (sis) h += '<div class="pmc-sis">' + pmcEsc_(sis) + '</div>'; }
    var travado = !!it.Resultado, s = PMC.sel[it.ID_Item] || {}, res = travado ? it.Resultado : s.Resultado, obs = travado ? it.Observacao : s.Observacao;
    h += '<div class="pmc-row"><div style="font-size:15px">' + pmcEsc_(it.Descricao) + ' <span style="color:var(--txt3);font-size:11px">[' + pmcEsc_(PMC_FREQ[it.Freq] || it.Freq) + ']</span></div>';
    if (it.Seguranca_EPI) h += '<div style="font-size:12px;color:var(--red-l,#ff4d65)">⚠ ' + pmcEsc_(it.Seguranca_EPI) + '</div>';
    if (it.Obs_PCM) h += '<div style="font-size:12px;color:var(--txt3)">ℹ ' + pmcEsc_(it.Obs_PCM) + '</div>';
    h += pmcBtns_(it, res, travado);
    if (travado) h += '<div style="font-size:12px;margin-top:4px">Resultado: <strong>' + pmcEsc_(PMC_NOME[it.Resultado] || it.Resultado) + '</strong>' + (it.OS_Corretiva ? ' · O.S. corretiva: ' + pmcEsc_(it.OS_Corretiva) : '') + '</div>';
    if (res && res !== 'OK' && res !== 'NA') {
      h += '<input class="pmc-in" placeholder="' + (res === 'CORRIGI' ? 'O que foi reparado (obrigatório)' : 'Descreva o problema (obrigatório)') + '" ' + (travado ? 'disabled ' : '') + 'value="' + pmcEsc_(obs) + '" oninput="pmcObs_(\'' + pmcEsc_(it.ID_Item) + '\',this.value)">';
    }
    h += '</div>';
  });
  if (aberto) h += '</div>';
  if (!(d.itens || []).length) h += '<div class="card" style="text-align:center">Nenhum item aprovado para este plano.</div>';
  h += '<div class="card"><div class="card-t">Fotos do plano</div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  (d.fotos || []).forEach(function (u) { h += '<a href="' + pmcEsc_(u) + '" target="_blank" rel="noopener" style="font-size:12px">📷 foto salva</a>'; });
  PMC.fotos.forEach(function (f, i) { h += '<span><img src="' + pmcEsc_(f.dataUrl) + '" style="height:56px;border-radius:4px"><button class="btn btn-sm btn-gh" onclick="pmcFotoDel_(' + i + ')">×</button></span>'; });
  h += '<label class="btn btn-sm btn-gh" style="cursor:pointer">📷 Anexar fotos<input type="file" accept="image/*" multiple style="display:none" onchange="pmcFoto_(this)"></label></div></div>';
  var total = (d.itens || []).length, feitos = (d.itens || []).filter(function (it) { var x = PMC.sel[it.ID_Item]; return it.Resultado || (x && x.Resultado); }).length;
  h += '<div class="fa"><span style="font-size:13px;align-self:center;margin-right:auto">' + feitos + '/' + total + ' itens</span>' +
    '<button class="btn btn-gh" onclick="pmcCancelar_()">Cancelar</button>' +
    (travada ? '' : '<button class="btn btn-gh" onclick="pmcSalvar_(false)">💾 Salvar parcial</button><button class="btn btn-p" ' + (feitos < total ? 'disabled title="Marque todos os itens para finalizar" ' : '') + 'onclick="pmcSalvar_(true)">✔ Finalizar</button>') + '</div>';
  el.innerHTML = h;
  if (typeof populateMnSelects === 'function') populateMnSelects();
  var mn = document.getElementById('pmc-mn'); if (mn) { mn.value = PMC.man; if (mn.value !== PMC.man && PMC.man) { mn.innerHTML += '<option value="' + pmcEsc_(PMC.man) + '">' + pmcEsc_(PMC.man) + '</option>'; mn.value = PMC.man; } }
  if (sc) sc.scrollTop = top; else window.scrollTo(0, top);
}

async function pmcSalvar_(fin) {
  if (PMC.busy || !PMC.dados) return;
  var man = PMC.man;
  var e = pmcMontarEnvio_(PMC.dados, PMC.sel, man, fin, PMC.fotos.length);
  if (e.erro) { pmToast_(e.erro, 'er', 6000); return; }
  PMC.busy = true;
  try {
    if (!(await pmcSubirFotos_(PMC.dados))) return;
    e = pmcMontarEnvio_(PMC.dados, PMC.sel, man, fin, PMC.fotos.length);
    if (e.erro) { pmToast_(e.erro, 'er', 6000); return; }
    if (fin) {
      var ini = PMC.ini || '', fim = PMC.fim || pmcAgora_();
      e.body.ini = ini; e.body.fim = fim;
      if (ini && fim < ini) { if (!confirm('A hora de fim é menor que a de início. O serviço virou a meia-noite?')) return; e.body.viradaMeiaNoite = true; }
    }
    e.body.fotos = PMC.fotos.map(function (f) { return f.url; });
    var r = await apiPost(e.body, true);
    if (!r) { pmToast_('Sem conexão com o servidor. Nada foi gravado.', 'er', 7000); return; }
    if (!r.ok) { pmToast_(r.error || r.code || 'Erro ao gravar.', 'er', 8000); return; }
    var osFalhou = fin && r.os && !r.os.ok;
    if (fin && r.os && r.os.ok) pmToast_('Plano finalizado. O.S. ' + (r.os.os || r.os.numero) + ' registrada.', 'ok', 6000);
    else if (osFalhou) pmToast_('Checklist finalizado, mas a O.S. não foi concluída: ' + (r.os.error || 'erro') + '. Abra o plano e finalize de novo.', 'war', 10000);
    else pmToast_(fin ? 'Plano finalizado.' : 'Itens salvos.', 'ok');
    var chave = PMC.dados.chave;
    if (typeof pmPrev !== 'undefined') { pmPrev = null; pmPrevTs = 0; }
    PMC.busy = false;
    if (osFalhou) { pmcAbrir_(chave); return; }       // fica na página para tentar de novo
    pmcVoltar_();                                       // volta para a página de origem (ela recarrega os dados)
  } finally { PMC.busy = false; }
}

// ── impressão: plano COMPLETO para o manutentor preencher à mão (histórico/auditoria) ──
// Puro/testável: devolve o HTML. Não inclui resultados já gravados (formulário em branco).
function pmcHtmlImpressao_(d, emitidoEm) {
  var freq = PMC_FREQ[d.freq] || d.freq, grupos = {}, ordem = [];
  (d.itens || []).forEach(function (it) {
    var g = PMC_DISC[it.Disciplina] || it.Disciplina;
    if (!grupos[g]) { grupos[g] = []; ordem.push(g); }
    grupos[g].push(it);
  });
  function box() { return '<span class="cb"></span>'; }
  var corpo = ordem.map(function (g) {
    var sis = '', linhas = '';
    grupos[g].forEach(function (it) {
      if ((it.Sistema || '') !== sis) { sis = it.Sistema || ''; if (sis) linhas += '<tr class="sis"><td colspan="6">' + pmcEsc_(sis) + '</td></tr>'; }
      linhas += '<tr class="it"><td><b>' + pmcEsc_(it.Descricao) + '</b> <span class="fq">[' + pmcEsc_(PMC_FREQ[it.Freq] || it.Freq) + ']</span>' +
        (it.Seguranca_EPI ? '<div class="epi">⚠ ' + pmcEsc_(it.Seguranca_EPI) + '</div>' : '') +
        (it.Obs_PCM ? '<div class="op">ℹ ' + pmcEsc_(it.Obs_PCM) + '</div>' : '') + '</td>' +
        '<td class="c">' + box() + '</td><td class="c">' + box() + '</td><td class="c">' + box() + '</td><td class="c">' + box() + '</td><td></td></tr>';
    });
    return '<h2>' + pmcEsc_(g) + '</h2><table><thead><tr><th style="width:38%">Tarefa</th><th class="c">OK</th><th class="c">Reparado<br>OK</th><th class="c">NOK</th><th class="c">N/A</th><th>Materiais / Observações</th></tr></thead><tbody>' + linhas + '</tbody></table>';
  }).join('');
  var infos = [['Ativo', d.maquina], ['Tag', d.tag], ['Sala', d.sala], ['Periodicidade', freq],
    ['Vencimento', pmcFd_(d.venc)], ['O.S.', d.os || ''], ['Modelo', (d.modelos || []).join(', ')], ['Data execução', '___/___/______'],
    ['Manutentor', ''], ['Hora início', '___:___'], ['Hora fim', '___:___']];
  var grid = infos.map(function (p, i) { return '<div class="ib' + (i === 8 || i === 6 ? ' w2' : '') + '"><div class="il">' + pmcEsc_(p[0]) + '</div><div class="iv">' + (p[1] ? pmcEsc_(p[1]) : '&nbsp;') + '</div></div>'; }).join('');
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Ordem de Manutenção Preventiva — ' + pmcEsc_(d.maquina) + '</title><style>' +
    '*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;font-size:12px;color:#000;padding:10mm}@page{size:A4;margin:8mm}' +
    'h1{font-size:16px;text-align:center;color:#C41230;margin-bottom:2px}h2{font-size:13px;margin:10px 0 4px;background:#f0f0f0;padding:4px 8px;border-left:3px solid #C41230}' +
    '.header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #C41230;padding-bottom:8px;margin-bottom:10px}' +
    '.info-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}.ib{border:1px solid #ccc;border-radius:3px;padding:4px 7px;min-height:34px}.w2{grid-column:span 2}' +
    '.il{font-size:9px;color:#666;text-transform:uppercase}.iv{font-size:12px;font-weight:bold}' +
    'table{width:100%;border-collapse:collapse;margin-bottom:6px}th{background:#C41230;color:#fff;padding:4px 6px;text-align:left;font-size:10px}td{padding:5px 6px;border:1px solid #bbb;vertical-align:top}' +
    'tr.it td{height:34px}tr.sis td{background:#f7f7f7;font-weight:bold;font-size:10px;text-transform:uppercase;border-color:#ddd}.c{text-align:center;width:7%}' +
    '.cb{width:15px;height:15px;border:1.5px solid #666;border-radius:2px;display:inline-block}.fq{color:#666;font-size:10px}.epi{color:#b00020;font-size:10px}.op{color:#444;font-size:10px}' +
    'thead{display:table-header-group}tr{page-break-inside:avoid}.obs-title{font-size:12px;font-weight:bold;background:#f0f0f0;padding:4px 8px;border-left:3px solid #C41230;margin-top:10px}' +
    '.obs-l{border:1px solid #ccc;border-top:none}.obs-l div{height:22px;border-bottom:1px dotted #999}.ass{border-top:1px solid #000;width:200px;margin-top:34px;padding-top:4px;font-size:10px}' +
    '.leg{font-size:10px;color:#444;margin-top:6px}' +
    '</style></head><body><div class="header"><div style="display:flex;align-items:center;gap:10px">' +
    '<img src="https://muffatofoods.com.br/assets/images/foods_logo.png" style="height:44px;object-fit:contain" alt="Muffato"><div><b>MUFFATO FOODS</b><br>Gestão de Manutenção — PCM</div></div>' +
    '<div><h1>ORDEM DE MANUTENÇÃO PREVENTIVA</h1><div style="text-align:center;font-size:11px">' + pmcEsc_(freq) + '</div></div>' +
    '<div style="text-align:right;font-size:11px">Doc: SIGMAN-PREV<br>Rev: 02<br>Emitido: ' + pmcEsc_(emitidoEm || '') + '</div></div>' +
    '<div class="info-grid">' + grid + '</div>' + (corpo || '<p>Nenhum item aprovado para este plano.</p>') +
    '<div class="leg">Marque uma opção por tarefa. NOK: descrever o problema e informar se foi aberta corretiva ou se a máquina foi parada.</div>' +
    '<div class="obs-title">Observações</div><div class="obs-l">' + new Array(6).join('<div></div>') + '</div>' +
    '<div style="display:flex;justify-content:space-between;margin-top:10px"><div class="ass">Assinatura do Manutentor</div><div class="ass">Aprovação do Supervisor</div><div class="ass">Revisão Próxima</div></div>' +
    '<script>window.print();<\/script></body></html>';
}
function pmcImprimir_() {
  if (!PMC.dados) return;
  if (!(PMC.dados.itens || []).length) { pmToast_('Não há itens aprovados neste plano para imprimir.', 'war', 5000); return; }
  var w = window.open('', '_blank');
  if (!w) { pmToast_('O navegador bloqueou a janela de impressão. Libere pop-ups para este site.', 'war', 7000); return; }
  w.document.write(pmcHtmlImpressao_(PMC.dados, pmcFd_((typeof today === 'function') ? today() : '')));
  w.document.close();
}
