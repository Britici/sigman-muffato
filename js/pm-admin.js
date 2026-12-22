/* ═════════════════════════════════════════════════════════════════
   SIGMAN — Manutenção Preventiva: impressão do modelo, ativos ocultos e painel do administrador (login "admin")
   Depende de planos-pm.js (PM, pmModal_, pmFechar_, pmChamar_, pmToast_, pmRecarregar_, pmRender_, pmNorm_).
   O servidor confere de novo toda ação (pmEhSuper_ = login admin); esconder botão aqui é só conforto.
   ═════════════════════════════════════════════════════════════════ */

// ═══ PMA-PURO:INICIO ═══ (sem DOM: testado em Node)
var PMA_ORDEM = ['Q', 'M', 'T', 'S', 'A'];
var PMA_FREQ_NOME = { Q: 'Quinzenal', M: 'Mensal', T: 'Trimestral', S: 'Semestral', A: 'Anual' };
var PMA_DISC = { Mecanico: 'Mecânico', Eletrico: 'Elétrico' };
function pmaEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// Cascata: item de freq F cai em F e em todas as maiores (Q → Q M T S A; A → só A).
function pmaMarcas_(freq) { var i = PMA_ORDEM.indexOf(String(freq).trim()); return PMA_ORDEM.map(function (f, j) { return i >= 0 && j >= i; }); }
function pmaAtivoItem_(v) { return ['nao', 'n', 'false', '0', 'inativo'].indexOf(String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()) < 0; }
function pmaStatus_(v) { var s = String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ''); return s === 'aprovado' ? 'Aprovado' : s === 'emrevisao' ? 'Em revisão' : 'Rascunho'; }
function pmaHtmlModelo_(nome, itens, emitidoEm, qtdMaq) {
  var grupos = {}, ordem = [];
  (itens || []).slice().sort(function (a, b) { return (Number(a.Ordem) || 0) - (Number(b.Ordem) || 0); }).forEach(function (it) {
    var g = PMA_DISC[it.Disciplina] || it.Disciplina || 'Outros';
    if (!grupos[g]) { grupos[g] = []; ordem.push(g); }
    grupos[g].push(it);
  });
  var cont = { Q: 0, M: 0, T: 0, S: 0, A: 0 }, nInativos = 0;
  function box() { return '<span class="cb"></span>'; }
  var corpo = ordem.map(function (g) {
    var sis = null, linhas = '';
    grupos[g].forEach(function (it) {
      var s = String(it.Sistema || '').trim();
      if (s !== sis) { sis = s; if (s) linhas += '<tr class="sis"><td colspan="10">' + pmaEsc_(s) + '</td></tr>'; }
      var at = pmaAtivoItem_(it.Ativo), st = pmaStatus_(it.Status), m = pmaMarcas_(it.Freq);
      if (!at) nInativos++; else if (PMA_ORDEM.indexOf(String(it.Freq).trim()) >= 0) cont[String(it.Freq).trim()]++;
      linhas += '<tr class="it' + (at ? '' : ' ina') + '"><td><b>' + pmaEsc_(it.Descricao) + '</b>' +
        (st !== 'Aprovado' ? ' <span class="stt">' + pmaEsc_(st) + '</span>' : '') + (at ? '' : ' <span class="stt">INATIVO</span>') +
        (it.Seguranca_EPI ? '<div class="epi">⚠ ' + pmaEsc_(it.Seguranca_EPI) + '</div>' : '') +
        (it.Obs_PCM ? '<div class="op">ℹ ' + pmaEsc_(it.Obs_PCM) + '</div>' : '') + '</td>' +
        m.map(function (x) { return '<td class="c f">' + (x ? '●' : '') + '</td>'; }).join('') +
        '<td class="c">' + box() + '</td><td class="c">' + box() + '</td><td class="nt"></td></tr>';
    });
    return '<h2>' + pmaEsc_(g) + '</h2><table><thead><tr><th style="width:40%">Tarefa</th><th class="c f" title="Quinzenal">Q</th><th class="c f" title="Mensal">M</th><th class="c f" title="Trimestral">T</th><th class="c f" title="Semestral">S</th><th class="c f" title="Anual">A</th><th class="c">OK</th><th class="c">Corrigir</th><th>Notas do planejador</th></tr></thead><tbody>' + linhas + '</tbody></table>';
  }).join('');
  var resumo = PMA_ORDEM.map(function (f) { return f + ' = ' + PMA_FREQ_NOME[f] + ' (' + cont[f] + ' itens próprios)'; }).join(' · ');
  return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Modelo de inspeção — ' + pmaEsc_(nome) + '</title><style>' +
    '*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;font-size:11px;color:#000;padding:8mm}@page{size:A4 landscape;margin:7mm}' +
    'h1{font-size:15px;color:#C41230}h2{font-size:12px;margin:10px 0 4px;background:#f0f0f0;padding:4px 8px;border-left:3px solid #C41230}' +
    '.header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #C41230;padding-bottom:6px;margin-bottom:8px}' +
    'table{width:100%;border-collapse:collapse;margin-bottom:6px}th{background:#C41230;color:#fff;padding:4px 5px;text-align:left;font-size:10px}td{padding:4px 5px;border:1px solid #bbb;vertical-align:top}' +
    '.c{text-align:center;width:5%}td.f{font-size:13px;color:#C41230}tr.it td{height:28px}tr.sis td{background:#f7f7f7;font-weight:bold;font-size:10px;text-transform:uppercase}' +
    'tr.ina td{color:#888;background:#fafafa}.nt{width:22%}.cb{width:14px;height:14px;border:1.5px solid #666;border-radius:2px;display:inline-block}' +
    '.stt{font-size:9px;border:1px solid #999;border-radius:3px;padding:0 4px;color:#555}.epi{color:#b00020;font-size:10px}.op{color:#444;font-size:10px}' +
    'thead{display:table-header-group}tr{page-break-inside:avoid}.leg{font-size:10px;color:#444;margin:6px 0}' +
    '</style></head><body><div class="header"><div><h1>MODELO DE INSPEÇÃO — ' + pmaEsc_(nome) + '</h1><div>Conferência do planejador · ' + pmaEsc_(String(qtdMaq || 0)) + ' ativo(s) usam este modelo</div></div>' +
    '<div style="text-align:right">Doc: SIGMAN-PREV-MOD<br>Emitido: ' + pmaEsc_(emitidoEm || '') + '</div></div>' +
    '<div class="leg"><b>Indexador de periodicidade</b> (cascata): ● marca em quais planos o item entra — um item Quinzenal entra em Q, M, T, S e A; um Anual só em A. ' + pmaEsc_(resumo) + '. ' +
    'Itens em Rascunho/Revisão aparecem identificados (ainda não entram no checklist)' + (nInativos ? '; ' + nInativos + ' inativo(s) em cinza' : '') + '.</div>' +
    (corpo || '<p>Este modelo não tem itens.</p>') + '<div class="leg">Marque OK se o item está correto ou Corrigir se deve ser editado no sistema; use as notas para o que falta ou não faz sentido.</div>' +
    '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>';
}
// ═══ PMA-PURO:FIM ═══

function pmaSuper_() { return !!(PM.dados && PM.dados.superAdmin); }

// ── Impressão do modelo (um por vez) ──
function pmaImprimirModelo_() {
  if (!PM.modelo) return;
  var md = PM.idx.mod[PM.modelo.key]; if (!md || !(md.itens || []).length) { pmToast_('Este modelo não tem itens para imprimir.', 'war', 5000); return; }
  var w = window.open('', '_blank');
  if (!w) { pmToast_('O navegador bloqueou a janela de impressão. Libere pop-ups para este site.', 'war', 7000); return; }
  var hoje = (typeof pmFmtData_ === 'function') ? pmFmtData_(pmHoje_()) : '';
  w.document.write(pmaHtmlModelo_(md.nome, md.itens, hoje, Object.keys(md.maqs || {}).length));
  w.document.close();
}

// ── Ativos ocultos ──
async function pmaOcultar_(id) {
  var m = pmMaq_(id); if (!m) return;
  var motivo = prompt('Ocultar “' + m.nome + '” das telas de Manutenção Preventiva?\nMotivo (opcional, ex.: manutenção predial — nunca terá plano):', '');
  if (motivo === null) return;
  var r = await pmChamar_({ action: 'pmOcultar', ids: [id], ocultar: true, motivo: motivo });
  if (!r || !r.ok) return;
  pmToast_('Ativo ocultado. Use “Mostrar ativos ocultos” para vê-lo de novo.', 'ok');
  if (await pmRecarregar_()) pmRender_();
}
async function pmaMostrar_(id) {
  var r = await pmChamar_({ action: 'pmOcultar', ids: [id], ocultar: false });
  if (!r || !r.ok) return;
  if (await pmRecarregar_()) pmRender_();
}

// ── Painel do administrador ──
var PMA_TEXTO = {
  renomear_modelo: { titulo: 'Renomear modelo', cor: 'var(--org)',
    explica: function (c, m) { return 'Renomear <b>' + pmaEsc_(m) + '</b> para <b>' + pmaEsc_(PM.adm.novo) + '</b>: ' + (c.modelosItens || 0) + ' item(ns), ' + (c.planosPM || 0) + ' plano(s), ' + (c.execItens || 0) + ' linha(s) de execução e ' + (c.maquinas || 0) + ' ativo(s). Se a sua planilha de itens ainda tiver o nome antigo, corrija-a também: reimportar traria o nome velho de volta.'; } },
  limpar_testes: { titulo: 'Limpar testes de execução', cor: 'var(--red)',
    explica: function (c) { return 'Será APAGADO em definitivo: <b>' + c.planejadas + '</b> O.S. planejada(s) de preventiva (e corretivas abertas por checklist), <b>' + c.executadas + '</b> O.S. executada(s) geradas por elas e <b>' + c.execItens + '</b> linha(s) de execução dos itens, e as <b>' + (c.fotos || 0) + '</b> foto(s) do plano serão enviadas para a lixeira do Drive (30 dias para recuperar lá). Os planos, os modelos e os itens NÃO são tocados. No sistema não dá para desfazer.'; } },
  apagar_modelo: { titulo: 'Apagar itens do modelo', cor: 'var(--red)',
    explica: function (c, m) { return 'Será APAGADO em definitivo: <b>' + c.itens + '</b> item(ns) do modelo <b>' + pmaEsc_(m) + '</b> (todos os status, inclusive inativos). ' + (c.planosAtivos ? '<b>' + c.planosAtivos + '</b> plano(s) ativo(s) usam este modelo e ficarão sem itens até você importar/criar de novo. ' : '') + 'O modelo some da lista se ficar sem itens e sem plano. Não dá para desfazer (a planilha do Sheets continua sendo a sua origem para reimportar).'; } },
  liberar: { titulo: 'Liberar geração automática das preventivas', cor: 'var(--org)',
    explica: function (c) { return 'Será instalado o gatilho diário (5h) e a geração automática ficará LIGADA. Na primeira rodada seriam criadas ' + c.simulacao + ' O.S. de preventiva. Depois de liberado, “Limpar testes” e “Apagar itens” ficam bloqueados. Você pode pausar a qualquer momento.'; } },
  pausar: { titulo: 'Pausar geração automática', cor: 'var(--org)',
    explica: function () { return 'O gatilho diário será removido e a geração automática ficará DESLIGADA. As O.S. já criadas continuam como estão. Você pode liberar de novo depois.'; } }
};

async function pmaRenomear_() {
  var atual = PM.modelo.nome, novo = prompt('Novo nome do modelo (até 60 caracteres):', atual);
  if (novo === null) return;
  await pmaPedir_('renomear_modelo', atual, novo);
}

async function pmaPedir_(acao, modelo, novo) {
  var r = await pmChamar_({ action: 'pmAdminPreview', acao: acao, modelo: modelo || '', novo: novo || '' });
  if (!r) return;
  if (!r.ok) { if (r.estado) pmaLiberacaoHtml_(r.estado); return; }
  var T = PMA_TEXTO[acao];
  PM.adm = { acao: acao, modelo: modelo || '', novo: r.novo || '', confirma: r.confirma, frase: r.frase };
  pmModal_('m-pma-conf', '⚠ ' + T.titulo, '<div style="font-size:15px;line-height:1.5;margin-bottom:12px">' + T.explica(r.contagem || {}, modelo) + '</div>' +
    '<div class="fg"><label>Para confirmar, digite exatamente: <b>' + pmaEsc_(r.frase) + '</b></label><input type="text" id="pma-frase" autocomplete="off" oninput="pmaFraseOk_()"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn btn-p" onclick="pmFechar_(\'m-pma-conf\')">Cancelar</button>' +
    '<button class="btn btn-sm btn-gh" id="pma-ok" disabled style="color:' + T.cor + '" onclick="pmaConfirmar_()">Confirmar</button></div>' +
    '<div style="font-size:12px;color:var(--txt3);margin-top:8px">A confirmação vale por 5 minutos e só pode ser usada uma vez.</div>', 560);
  setTimeout(function () { var e = document.getElementById('pma-frase'); if (e) e.focus(); }, 50);
}
function pmaFraseOk_() { var e = document.getElementById('pma-frase'), b = document.getElementById('pma-ok'); if (e && b) b.disabled = e.value.trim() !== PM.adm.frase; }
async function pmaConfirmar_() {
  var a = PM.adm; if (!a) return;
  var e = document.getElementById('pma-frase'); if (!e) return;
  if (e.value.trim() !== a.frase) { pmToast_('Digite exatamente: ' + a.frase, 'war', 5000); return; }
  var r = await pmChamar_({ action: 'pmAdminExecutar', acao: a.acao, modelo: a.modelo, confirma: a.confirma, frase: e.value.trim() });
  if (!r || !r.ok) { if (r && r.estado) pmaLiberacaoHtml_(r.estado); return; }
  pmFechar_('m-pma-conf'); PM.adm = null;
  pmToast_(a.acao === 'liberar' ? 'Geração automática LIBERADA.' : a.acao === 'pausar' ? 'Geração automática pausada.' : 'Feito.', 'ok', 6000);
  if (await pmRecarregar_()) { pmRender_(); if (PM.modelo && (a.acao === 'apagar_modelo' || a.acao === 'renomear_modelo')) pmFechar_('m-pm-modelo'); }
  if (a.acao === 'renomear_modelo' && typeof PREV_MODELOS_CACHE !== 'undefined') PREV_MODELOS_CACHE = null;
  if (a.acao === 'renomear_modelo') (db.maquinas || []).forEach(function (m) { if (pmNorm_(m.modeloPadrao) === pmNorm_(a.modelo)) m.modeloPadrao = a.novo; });
  if (a.acao === 'liberar' || a.acao === 'pausar') pmaLiberacaoAbrir_();
}

async function pmaLiberacaoAbrir_() {
  var r = await pmChamar_({ action: 'pmAdminEstado' });
  if (!r || !r.ok) return;
  pmaLiberacaoHtml_(r);
}
function pmaLiberacaoHtml_(e) {
  var p = e.prontidao, lib = e.liberado;
  var li = function (arr, ic, cor) { return (arr || []).map(function (t) { return '<div style="font-size:14px;color:' + cor + ';margin:3px 0">' + ic + ' ' + pmaEsc_(t) + '</div>'; }).join(''); };
  var h = '<div style="font-size:15px;margin-bottom:10px">Situação: <b style="color:' + (lib ? 'var(--grn,green)' : 'var(--org)') + '">' + (lib ? 'LIBERADA (gatilho diário às 5h)' : 'DESLIGADA (fase de teste)') + '</b></div>' +
    (e.liberadoPor ? '<div style="font-size:13px;color:var(--txt3)">Registro: ' + pmaEsc_(e.liberadoPor) + '</div>' : '') +
    (e.ultimaExecucao ? '<div style="font-size:13px;color:var(--txt3)">Última execução automática: ' + pmaEsc_(e.ultimaExecucao) + '</div>' : '') +
    '<div style="font-weight:700;margin:12px 0 4px">Checklist de liberação</div>' + li(p.bloqueios, '✖', 'var(--red)') + li(p.avisos, '⚠', 'var(--org)') + li(p.ok, '✔', 'var(--txt2)') +
    '<div style="font-weight:700;margin:12px 0 4px">Simulação da 1ª rodada</div><div style="font-size:14px">' + e.simulacao.novas + ' O.S. seriam criadas.</div>' +
    (e.simulacao.amostra || []).map(function (t) { return '<div style="font-size:12px;color:var(--txt3)">• ' + pmaEsc_(t) + '</div>'; }).join('') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;justify-content:flex-end">' +
    (lib ? '<button class="btn btn-sm btn-gh" onclick="pmaPedir_(\'pausar\')">⏸ Pausar geração automática</button>'
         : '<button class="btn btn-sm btn-gh" onclick="pmaPedir_(\'limpar_testes\')">🧹 Limpar testes de execução</button><button class="btn btn-sm btn-p" ' + (p.pronto ? '' : 'disabled title="Resolva as pendências"') + ' onclick="pmaPedir_(\'liberar\')">🚀 Liberar preventivas</button>') + '</div>';
  pmModal_('m-pma-lib', '🔒 Liberação das preventivas (admin)', h, 640);
}
