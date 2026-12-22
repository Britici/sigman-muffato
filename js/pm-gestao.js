/* SIGMAN — Gestão das preventivas: vincular ativos (com planos), capacidade × carga e indicadores.
   Depende de planos-pm.js (PM, pmModal_, pmChamar_, pmToast_, pmRecarregar_, pmRender_, pmFmtData_). */
var PMG = { v: { planilha: '', aba: 'Vinculo', inicio: '', porDia: 4, modo: 'menor', criar: true, ocultar: false, prev: null, pedido: null }, dados: null };

function pmgVinculoAbrir_() { PMG.v.prev = null; if (!PMG.v.inicio) PMG.v.inicio = pmProxSegunda_(pmHoje_()); pmgVinculoRender_(); }

function pmgVinculoRender_() {
  const v = PMG.v, r = v.prev, x = r && r.resumo;
  let h = `<div style="font-size:13px;color:var(--txt2);margin-bottom:8px">Planilha do Google Sheets com as colunas <b>ID_Maquina</b> e <b>Modelo_Final</b>. Linha sem modelo é ignorada. Ativo que já tem plano não é alterado.</div>
    <input id="pmg-url" style="width:100%;margin-bottom:8px" placeholder="Link ou ID da planilha" value="${_esc(v.planilha)}">
    <div class="fg-row"><div class="fg"><label>Aba</label><input type="text" id="pmg-aba" value="${_esc(v.aba)}"></div>
      <div class="fg"><label>Criar planos</label><select id="pmg-criar"><option value="1"${v.criar ? ' selected' : ''}>Sim</option><option value="0"${v.criar ? '' : ' selected'}>Não, só vincular</option></select></div></div>
    <div class="fg-row"><div class="fg"><label>Primeira data</label><input type="date" id="pmg-ini" value="${_esc(v.inicio)}"></div>
      <div class="fg"><label>Ativos por dia útil</label><input type="number" id="pmg-dia" min="1" max="30" value="${v.porDia}"></div></div>
    <div class="fg"><label>Primeira O.S.</label><select id="pmg-modo">
      <option value="menor"${v.modo === 'menor' ? ' selected' : ''}>Começa pela menor frequência (as maiores entram após um ciclo)</option>
      <option value="completa"${v.modo === 'completa' ? ' selected' : ''}>Já completa (todas as frequências, inclusive anual)</option></select></div>
    <label style="display:flex;gap:6px;align-items:center;font-size:14px;margin:8px 0"><input type="checkbox" id="pmg-ocu" style="width:16px;height:16px"${v.ocultar ? ' checked' : ''}> Ocultar das preventivas os ativos marcados com “—” (fora do escopo)</label>
    <button class="btn btn-sm btn-gh" onclick="pmgVinculoPrevia_()">Prévia</button>`;
  if (x) {
    const lista = (t, a) => a.length ? `<div style="margin-top:6px;font-weight:600">${t} (${a.length})</div><div style="max-height:120px;overflow:auto;font-size:12px">${a.map(e => `${e.linha ? 'linha ' + e.linha + ' · ' : ''}${_esc(e.id)}: ${_esc(e.motivo)}`).join('<br>')}</div>` : '';
    h += `<div style="margin-top:12px;font-size:14px">${r.previa ? 'PRÉVIA (nada gravado)' : '<b>GRAVADO</b>'}: <b>${x.vincular}</b> ativo(s) vinculados · <b>${x.comPlano}</b> com plano novo (${x.planos} planos) · ${x.semModelo} sem modelo${x.foraEscopo ? ' (' + x.foraEscopo + ' fora do escopo)' : ''}${x.ocultados ? ' · ' + x.ocultados + ' ocultado(s)' : ''}${x.semFreq ? ' · ' + x.semFreq + ' com modelo sem item ativo' : ''}${x.ultima ? ' · última primeira data ' + pmFmtData_(x.ultima) : ''}</div>`
      + (x.amostra.length ? `<div style="font-size:12px;color:var(--txt3)">${x.amostra.map(_esc).join('<br>')}</div>` : '')
      + lista('Erros (não entram)', x.erros) + lista('Pulados', x.pulados)
      + (r.previa && x.vincular ? '<div style="margin-top:12px"><button class="btn btn-p" onclick="pmgVinculoGravar_()">Gravar</button></div>' : '');
  }
  pmModal_('pmg-vinc', '🔗 Vincular ativos a modelos', h, 660);
}

function pmgVinculoLer_() {
  const v = PMG.v, g = id => document.getElementById(id);
  v.planilha = g('pmg-url').value.trim(); v.aba = g('pmg-aba').value.trim() || 'Vinculo';
  v.criar = g('pmg-criar').value === '1'; v.inicio = g('pmg-ini').value; v.porDia = Number(g('pmg-dia').value); v.modo = g('pmg-modo').value; v.ocultar = g('pmg-ocu').checked;
  return { action: 'pmImportarVinculo', ocultarForaEscopo: v.ocultar, planilha: v.planilha, aba: v.aba, criarPlanos: v.criar, inicio: v.inicio, porDia: v.porDia, modo: v.modo };
}
async function pmgVinculoPrevia_() {
  const p = pmgVinculoLer_();
  const r = await pmChamar_({ ...p, real: false });
  if (!r || !r.ok) return;
  PMG.v.prev = r; PMG.v.pedido = p; pmgVinculoRender_();
}
async function pmgVinculoGravar_() {
  // Grava exatamente o que foi mostrado na prévia (não relê os campos, que podem ter mudado).
  const r0 = PMG.v.prev; if (!r0 || !PMG.v.pedido) return;
  if (!confirm('Gravar ' + r0.resumo.vincular + ' vínculo(s) e ' + r0.resumo.planos + ' plano(s)?')) return;
  const r = await pmChamar_({ ...PMG.v.pedido, real: true, esperado: { vincular: r0.resumo.vincular, planos: r0.resumo.planos } });
  if (!r || !r.ok) return;
  PMG.v.prev = r; pmgVinculoRender_(); pmToast_('Vínculos gravados.', 'ok');
  const vin = r.vinculos || {};
  (db.maquinas || []).forEach(m => { if (Object.prototype.hasOwnProperty.call(vin, m.id)) m.modeloPadrao = vin[m.id]; });
  PREV_MODELOS_CACHE = null;
  if (await pmRecarregar_()) pmRender_();
}

async function pmgAbrir_() {
  const r = await apiGet({ action: 'pmGestao' });
  if (!r || !r.ok) { pmToast_((r && r.error) || 'Não foi possível carregar.', 'er', 7000); return; }
  PMG.dados = r; pmgRender_();
}
function pmgRender_() {
  const d = PMG.dados, max = Math.max(1, ...d.carga.map(s => Math.max(s.os, s.capacidade)));
  const th = a => '<tr>' + a.map(t => `<th style="text-align:left;padding:4px 6px">${t}</th>`).join('') + '</tr>';
  const tr = a => '<tr>' + a.map(t => `<td style="padding:4px 6px;border-top:1px solid var(--bord)">${t}</td>`).join('') + '</tr>';
  const tab = (cab, linhas, vazio) => linhas.length ? `<div style="overflow:auto;max-height:260px"><table style="width:100%;border-collapse:collapse;font-size:13px">${th(cab)}${linhas.join('')}</table></div>` : `<div style="color:var(--txt3);font-size:13px">${vazio}</div>`;
  const carga = d.carga.map(s => { const exc = s.os > s.capacidade;
    return tr([pmFmtData_(s.semana), `${s.os} / ${s.capacidade}${exc ? ' <b style="color:var(--red)">⚠ ACIMA</b>' : ''}`,
      `<div style="width:220px;background:var(--bord);height:10px;border-radius:3px"><div style="width:${Math.round(s.os / max * 100)}%;height:10px;border-radius:3px;background:${exc ? 'var(--red)' : '#3A7BD5'}"></div></div>`]); });
  const meses = d.meses.map(m => { const venc = m.prazo + m.atrasada + m.vencida;
    return tr([m.mes.slice(5) + '/' + m.mes.slice(0, 4), m.total, m.prazo, m.atrasada, m.vencida, m.aberta, venc ? Math.round(m.prazo / venc * 100) + '%' : '—', m.nok]); });
  const ativos = d.ativos.map(a => tr([_esc(a.nome), a.feitas, a.vencidas, a.nok, a.corretivas, pmFmtData_(a.ultima) || '—']));
  pmModal_('pmg-gestao', '📊 Carga e indicadores', `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><b>Capacidade</b>
      <input type="number" id="pmg-cap" min="1" max="50" value="${d.porDia}" style="width:80px"> O.S. por dia útil
      <button class="btn btn-sm btn-gh" onclick="pmgCapSalvar_()">Salvar</button></div>
    <div style="font-weight:700;margin:10px 0 4px">Carga prevista por semana (O.S. / capacidade)</div>
    ${tab(['Semana de', 'O.S.', ''], carga, '')}
    <div style="font-size:12px;color:var(--txt3)">A capacidade só alerta; não muda as datas dos planos.</div>
    <div style="font-weight:700;margin:14px 0 4px">Cumprimento por mês de vencimento</div>
    ${tab(['Mês', 'O.S.', 'No prazo', 'Com atraso', 'Vencidas', 'A vencer', '% no prazo', 'NOK'], meses, 'Sem O.S. de preventiva ainda.')}
    <div style="font-weight:700;margin:14px 0 4px">Histórico por ativo</div>
    ${tab(['Ativo', 'Feitas', 'Vencidas', 'NOK', 'Corretivas', 'Última'], ativos, 'Sem execuções ainda.')}`, 820);
}
async function pmgCapSalvar_() {
  const r = await pmChamar_({ action: 'pmCapacidadeSalvar', porDia: Number(document.getElementById('pmg-cap').value) });
  if (!r || !r.ok) return;
  pmToast_('Capacidade salva.', 'ok'); pmgAbrir_();
}
