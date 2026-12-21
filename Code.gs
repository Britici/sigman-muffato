// ═══════════════════════════════════════════════════════════════════════════
// SIGMAN Enterprise — Google Apps Script + RACR Backend
// Muffato Foods | PCM · OEE · TPM
// Arquivo ÚNICO compartilhado por sigman-muffato e sigprod-muffato (colado
// direto no editor do Apps Script; cópias de Code.gs no GitHub não valem).
//
// v27 — Gestão das preventivas: renomear modelo (painel admin, prévia+token+frase RENOMEAR, nas 4 abas, tudo-ou-nada), vínculo ativo→modelo
//   com criação de planos em lote (POST pmImportarVinculo: prévia → gravar), capacidade por dia (PM_CAPACIDADE_DIA; só alerta) e GET pmGestao
//   (carga semanal × capacidade, cumprimento por mês, histórico por ativo). Sem coluna nova. Planilha de vínculo precisa ser Google Sheets (não .xlsx).
// v21 — FASE 2: inspeção diária lida da aba InspecaoItens; gravação da inspeção validada e idempotente; alerta de NÃO OK (GET inspAlertas).
//   Detalhes no bloco "v21 — INSPEÇÃO DIÁRIA". Rode pmCriarAbas() uma vez (cria a aba InspecaoItens) e importe o CSV da lista.
// v23 — coluna Sistema em ModelosItens (ex.: "Corrente de Arrasto de Filme"). OPCIONAL, até 60 caracteres, só agrupa o checklist.
//   • Rode pmCriarAbas() uma vez: acrescenta a coluna no fim da aba. Antes disso, gravar itens responde MIGRACAO (leitura segue funcionando).
//   • Criar/atualizar item, pmItensLote (campo Sistema por item), pmCopiarItens (copia o Sistema) e pmPlanosTela (devolve Sistema).
//   • Mudar só o Sistema NÃO volta o item aprovado para Rascunho (não muda o que é verificado). Importador lê a coluna Sistema se existir.
// v22 — PLANOS PM (Fase 3a). Administração ou Manutenção com Cargo PCM monta plano/itens (Cargo lido ao vivo; sem sessão = ninguém).
//   • GET pmPlanosTela (só leitura): planos, itens (com Status) e a data de hoje.
//   • POST pmSalvarPlanos {id_maquina, modelo, planos:[{Freq, Primeira?, Ativo?}]}: cria/atualiza/desativa por máquina+frequência
//     (ID_Plano = PM-<ID_Maquina>-<Freq>); validação do PMMotor; a máquina tem UM Modelo (os outros planos ativos acompanham).
//   • POST pmCopiarPlano {de_maquina, para_maquinas, primeira, passo_dias_uteis?, freqs?, modelo?, sobrescrever?}: copia o plano mantendo
//     a distância entre as datas; escalona por dias úteis; destino com plano é pulado (salvo sobrescrever).
//   • POST pmItensLote {modelo, itens:[{Disciplina, Freq, Descricao}]} e pmCopiarItens {de, para, freqs?}: itens novos SEMPRE Rascunho;
//     idempotente (mesma disciplina+descrição no modelo é pulada). Aprovar continua em pmAprovarItens.
//   • ACL: planosPM segue só da Administração (o PCM entra pelas ações acima). modelosItens append/update agora são P_OPER no ACL,
//     mas pmCriarItem_/pmAtualizarItem_ recusam quem não é Administração ou PCM; delete segue só da Administração.
// v20.1 — migrações pontuais removidas (migrarColunasV18/V19 já rodaram): pmCriarAbas() agora confere/cria as colunas de Ordens,
//   Planejadas, Solicitações, PlanosPM, ModelosItens e ExecucaoItens, o formato texto das datas e as listas suspensas (idempotente).
//   Colunas ausentes agora mandam rodar pmCriarAbas().
// v20 — LIMPEZA (sem mudar regra de negócio)
//   • Histórico de versões antigas (v9–v17) condensado no resumo abaixo; funções de teste que GRAVAM em produção
//     (pmSemearTeste/pmLimparTeste) removidas. pmPrevisaoTeste (só lê) continua.
//   • SCHEMAS alinhado à planilha real: Maquinas ganhou ModeloPadrao (a coluna existe e o front grava, mas o schema não a tinha);
//     Ordens_Executadas perdeu Pecas_Utilizadas (nunca usada, 100% vazia).
//   • Chave única no servidor também em Configuracoes (Chave), Usuarios (Login), Salas (ID_Sala) e Maquinas (ID_Maquina):
//     append duplicado volta NUMERO_DUPLICADO. Motivo: Configuracoes tinha 'salas_disponibilidade' duplicada — o front LÊ a última
//     linha e o update GRAVA na primeira, então a edição das salas do indicador não "pegava".
//   • limparBaseV20Preview() / limparBaseV20Real() (editor): backup, remove chave duplicada de Configuracoes (fica a mais recente)
//     e apaga a coluna Pecas_Utilizadas se estiver 100% vazia. A prévia não grava nada.
// v19 — GATILHO DE APROVAÇÃO dos itens do checklist + importador em Rascunho + ciclos do legado alinhados ao motor.
//   • ModelosItens ganha Status (Rascunho → Em revisao → Aprovado), Freq_Origem (Manual/PCM/Sugerida), Aprovado_Por, Aprovado_Em.
//     SÓ item Aprovado entra no checklist (pmGravarChecklist). Sem Status = Rascunho = fora do motor.
//   • POST pmAprovarItens {ids, para}: tudo ou nada, sob lock. Rascunho→Em revisao: Administração/Manutenção.
//     Em revisao→Aprovado e devolver p/ Rascunho: Administração ou Manutenção com Cargo 'PCM' (conferido no servidor).
//   • append/update genéricos em ModelosItens passam por pmCriarItem_/pmAtualizarItem_: cliente NÃO grava Status/Aprovado_*;
//     item novo = Rascunho; mudar Modelo/Disciplina/Descricao/Freq de item aprovado volta p/ Rascunho e zera a aprovação.
//   • Importador: item novo entra como Rascunho; Freq_Sugerida vira Freq com Freq_Origem 'Sugerida'; filtro de modelos (piloto TFS ULMA).
//   • Legado: Trimestral 84, Semestral 168, Anual 336, janela 84 e horizonte 336 — iguais ao motor de PM.
// v18.1 — appendBatch só aceita a aba de inspeções; append em Ordens_Executadas só aceita abertura direta; PMMotor: frequência só vale
//   se for chave própria de CICLO.
// v18 — Baixa no servidor, folha impressa, checklist do PM e importador dos modelos.
//   • concluirOS (POST): única porta para concluir planejada/solicitação. Sob lock: valida, gera o número da OS no servidor, grava
//     Ordens_Executadas e fecha a origem. Recusa baixa duplicada (JA_CONCLUIDA), data futura, parada > duração, hora fim < início
//     sem confirmação de meia-noite e manutentor fora do cadastro. Baixado_Por (sessão) fica separado de Manutentor.
//   • Reenvio da fila offline (offline:true) de O.S. que outra pessoa já concluiu vira OS COMPLEMENTAR (número novo, mesma origem).
//   • marcarImpressa (POST): grava Impressa_Em/Impressa_Por da folha em branco. Não conclui.
//   • update genérico NÃO conclui planejada/solicitação nem toca em Baixado_Por/Impressa_*/Concluido_Em (BLOQUEAR_BAIXA_GENERICA).
//   • ExecucaoItens sem append genérico: só entra por pmGravarChecklist (POST), que valida a ocorrência na grade de PM e os itens
//     do modelo, abre corretiva em CORRETIVA/PARAR (PARAR = prioridade 1) e só marca Feita_Em ao finalizar com todos os itens.
//   • Importador dos modelos: pmImportarModelosPreview / pmImportarModelosReal (planilha do PCM).
// v16–v17 — PLANO DE MANUTENÇÃO (PM), sem geração automática de OS
//   • Abas PlanosPM, ModelosItens (Freq Q/M/T/S/A por item) e ExecucaoItens. pmCriarAbas() cria/confere cabeçalhos, formato texto
//     nas datas e listas suspensas (pode repetir).
//   • Motor (seção PM-MOTOR): grade fixa por plano, ciclos ENCAIXADOS Q14/M28/T84/S168/A336, cascata (mesma máquina + mesma data =
//     1 OS, maior frequência), tolerância, "absorvida". Máquina é identificada por ID_Maquina, nunca por Tag.
//   • GET pmPrevisao (admin/manutenção): só lê.
// v14–v15 — SEGURANÇA
//   • Login emite token assinado (HMAC-SHA256, segredo em Script Properties; rodar setupSessionSecret() UMA vez). Validade ociosa 12h,
//     teto de 7 dias. O token não carrega perfil: perfil/ativo/senha vêm da aba Usuarios a cada validação (cache 60s).
//   • TODA ação exige token, exceto ping e login. ACL por ação e por aba (ACL_LEITURA / ACL_ESCRITA / ACL_GET), única fonte.
//   • readAll só devolve as abas que o perfil pode ler; cache por perfil. Perfil fora da lista recebe tudo vazio.
//   • "usuario" dos logs, Solicitante de compras e RACR vêm do token. trocarSenha só vale com o sentinela 'mudar123'.
//   • Login com bloqueio: 5 falhas → 10 min. uploadFoto: só imagem, limite de tamanho, nome/pasta sanitizados.
//   • Erros trazem "code" (AUTH, FORBIDDEN, VALIDATION, NOTFOUND, DUP, BUSY, LOCKED).
//   • AUTH_ENFORCE=false aceitaria chamadas SEM token (rollout antigo); hoje está true.
// v9–v13 — preventivas e desempenho
//   • Ciclos em múltiplos de 7 (mesmo dia da semana). Máquina SEM Ultima_Preventiva_Gerada não gera OS: a data vem de
//     agendarPreventivasInterno_ (dia útil com vaga, 6 OS/dia), chamada no início de toda geração real. Salas fora da preventiva:
//     SALAS_FORA_PREVENTIVA. Ativo lido por ativoSim_(); datas 'yyyy-MM-dd' lidas em data LOCAL (dataLocal_).
//   • Preventiva automática identifica a máquina pela LINHA da planilha e grava Ultima_Preventiva_Gerada após cada OS.
//   • readAll: planilha aberta 1x por execução (getSS_) + cache de 20s com invalidação por geração.
//   • Lock dedicado na geração de preventivas; idempotência genérica (Idempotency_Key) em appendRow; salvarManualSenha atômico.
// ═══════════════════════════════════════════════════════════════════════════

var SHEET_ID = '1zOXdRQoTOwPLhd3uPG7IdMx3rGTAtCM8wUm8WjvnDhg';

// ── Mapeamento nome curto → nome real da aba ────────────────────────────────
var SHEET_NAMES = {
  salas:         'Salas',
  maquinas:      'Maquinas',
  usuarios:      'Usuarios',
  ordens:        'Ordens_Executadas',
  planejadas:    'OS_Planejadas',
  solicitacoes:  'Solicitacoes',
  inspecoes:     'Inspecoes_Diarias',
  configuracoes: 'Configuracoes',
  preventiva:    'Preventiva',
  historico:     'Historico',
  racs:          'RAC',
  compras:       'OrdensCompra',
  manuaisSenhas: 'ManuaisSenhas',
  planosPM:      'PlanosPM',
  modelosItens:  'ModelosItens',
  execItens:     'ExecucaoItens',
  inspecaoItens: 'InspecaoItens'
};

// ── Sheets excluídas do readAll (muito grandes / lidas sob demanda). Inclui
// manuaisSenhas de propósito: credenciais de equipamento só saem pela action
// explícita 'readManuaisSenhas', nunca no carregamento em massa.
var SKIP_READ_ALL = ['historico', 'compras', 'inspecoes', 'racs', 'manuaisSenhas', 'planosPM', 'modelosItens', 'execItens', 'inspecaoItens'];

// ── Planilha aberta UMA vez por execução ────────────────────────────────────
// Variável global vive só durante a execução atual (cada request do Web App
// começa do zero), então não há risco de objeto velho entre requests.
var _ssCache = null;
function getSS_() {
  if (!_ssCache) _ssCache = SpreadsheetApp.openById(SHEET_ID);
  return _ssCache;
}

// ── Cache do readAll ────────────────────────────────────────────────────────
// Invalidação por "geração": o cache é gravado sob a chave 'ra:<gen>:...'.
// invalidarCacheReadAll_() troca <gen>; as entradas antigas ficam órfãs e
// expiram sozinhas pelo TTL. Qualquer falha de cache cai pro cálculo normal.
var CACHE_READALL_TTL_S  = 20;
var CACHE_READALL_CHUNK  = 30000; // chars por pedaço (limite do CacheService: 100KB por valor)
var CACHE_READALL_MAXCHK = 90;    // acima disso não cacheia (payload > ~2,7M chars)

function cacheGenReadAll_(cache) {
  return cache.get('ra_gen') || '0';
}

function invalidarCacheReadAll_() {
  try {
    CacheService.getScriptCache().put('ra_gen', String(Date.now()) + '_' + Math.floor(Math.random() * 1000000), 21600);
  } catch (e) {
    Logger.log('Cache: falha ao invalidar: ' + e);
  }
}

// Devolve o JSON (string) de readAll(sess), do cache quando possível.
// O cache é por perfil: cada perfil enxerga um conjunto diferente de abas.
// sess === null (modo compatível, sem token) usa a chave '*' e recebe tudo.
function readAllJson_(sess) {
  var cache = null;
  var gen = '0';
  var prefixo = '';
  var perfilChave = sess ? String(sess.tipo || '').replace(/[^a-z0-9_]/g, '').substring(0, 30) : '*';
  try {
    cache   = CacheService.getScriptCache();
    gen     = cacheGenReadAll_(cache);
    prefixo = 'ra:' + gen + ':' + perfilChave + ':';
    var n = parseInt(cache.get(prefixo + 'n'), 10);
    if (n > 0) {
      var keys = [];
      for (var i = 0; i < n; i++) keys.push(prefixo + i);
      var got = cache.getAll(keys);
      var partes = [];
      for (var j = 0; j < n; j++) {
        var p = got[prefixo + j];
        if (p === undefined || p === null) { partes = null; break; }
        partes.push(p);
      }
      if (partes) return partes.join('');
    }
  } catch (e) {
    Logger.log('Cache: falha ao ler: ' + e);
    cache = null;
  }

  var json = JSON.stringify(readAll(sess));

  if (cache) {
    try {
      // Só grava se ninguém invalidou enquanto calculávamos (senão guardaria
      // dado anterior a uma escrita recém-feita).
      if (cacheGenReadAll_(cache) === gen) {
        var total = Math.ceil(json.length / CACHE_READALL_CHUNK);
        if (total > 0 && total <= CACHE_READALL_MAXCHK) {
          var obj = {};
          for (var k = 0; k < total; k++) {
            obj[prefixo + k] = json.substr(k * CACHE_READALL_CHUNK, CACHE_READALL_CHUNK);
          }
          obj[prefixo + 'n'] = String(total);
          cache.putAll(obj, CACHE_READALL_TTL_S);
        }
      }
    } catch (e) {
      Logger.log('Cache: falha ao gravar: ' + e);
    }
  }
  return json;
}

// ── Schemas completos de cada aba ───────────────────────────────────────────
var SCHEMAS = {
  'Salas': [
    'ID_Sala','Nome','Descricao','Ativo','Criado_Em','Idempotency_Key'
  ],
  'Maquinas': [
    'ID_Maquina','Sala','Nome','Tag','Criticidade',
    'Periodicidade_Preventiva','ModeloPadrao','Descricao','Ativo','Criado_Em',
    'Ultima_Preventiva_Gerada','Idempotency_Key'
  ],
  'Ordens_Executadas': [
    'OS_Numero','Data','Sala','Maquina','Tag_Maquina','Tipo','Prioridade',
    'Manutentor','Hora_Inicio','Hora_Fim','Duracao_Min','Tempo_Parada_Min',
    'Problema','Acao_Executada','Acao_Preventiva','Foto_URL','Fotos',
    'Origem','OS_Origem_Ref','Criado_Em','Baixado_Por'
  ],
  'OS_Planejadas': [
    'PL_Numero','Sala','Maquina','Tag_Maquina','Tipo','Prioridade',
    'Prazo_Limite','Horas_Turno','Descricao_Planejada','Status',
    'Manutentor_Exec','Data_Execucao','Hora_Inicio','Hora_Fim',
    'Duracao_Min','Servico_Executado','Criado_Em','Concluido_Em','Fotos',
    'Baixado_Por','Impressa_Em','Impressa_Por','PM_Chave'
  ],
  'Solicitacoes': [
    'SOL_Numero','Sala','Maquina','Tipo','Prioridade','Descricao',
    'Status','Solicitante','Manutentor_Exec','Data_Execucao',
    'Servico_Executado','Foto_URL','Fotos','Criado_Em','Concluido_Em',
    'Baixado_Por','Impressa_Em','Impressa_Por'
  ],
  'Inspecoes_Diarias': [
    'ID_Inspecao','Data','Turno','Horas_Turno','Manutentor',
    'Sala','Equipamento','Sub_Item','Status','Hora','Observacoes','Criado_Em'
  ],
  'Usuarios': [
    'Login','Nome','Tipo_Acesso','Senha_Hash','Ativo','Criado_Em','Cargo','Idempotency_Key'
  ],
  'Configuracoes': [
    'Chave','Valor','Descricao','Atualizado_Em'
  ],
  'Preventiva': [
    'ID','Modelo','Data_Execucao','Maquina','Tag','Manutentor','Periodicidade',
    'Area','Tarefa','Status','Hora_Inicio','Hora_Fim','Materiais','Observacoes','Criado_Em','Idempotency_Key'
  ],
  'Historico': [
    'ID','Data_Hora','Usuario','Login','Acao','Numero_Ref','Detalhe','Idempotency_Key'
  ],
  'RAC': [
    'ID','Data_Abertura','OS_Numero','Equipamento','Sala','Criticidade',
    'Tempo_Parada_Min','Limite_Min','Falha','Causa_Raiz',
    'Why1','Why2','Why3','Why4','Why5',
    'Acao_Imediata','Acao_Preventiva','Resp_Producao','Resp_Manutencao',
    'Executantes','Status','Data_Fechamento','Fechado_Por',
    'Usuario_Criacao','Data_Criacao','Idempotency_Key'
  ],
  'OrdensCompra': [
    'ID', 'Data_Solicitacao', 'Solicitante',
    'Sala', 'Maquina', 'Tipo_Acao', 'Prioridade',
    'Descricao', 'Quantidade', 'Fornecedor_Sugerido',
    'Acao_Preventiva', 'Fotos', 'Status',
    'Data_Etapa1',
    'Data_Etapa2', 'Orcamento_Recusado', 'Valor_Orcamento',
    'Data_Etapa3', 'Numero_RC',
    'Data_Etapa4',
    'Data_Etapa5',
    'Data_Etapa6',
    'Data_Etapa7', 'Numero_NF',
    'Observacoes',
    'Obs_Etapa2', 'Obs_Etapa3', 'Obs_Etapa4',
    'Obs_Etapa5', 'Obs_Etapa6', 'Obs_Etapa7',
    'Foto_Etapa2', 'Foto_Etapa3', 'Foto_Etapa4',
    'Foto_Etapa5', 'Foto_Etapa6', 'Foto_Etapa7',
    'Idempotency_Key'
  ],
  'ManuaisSenhas': [
    'ID','Sala','Equipamento','Manual_URL','Credenciais','Atualizado_Por','Atualizado_Em'
  ],
  'PlanosPM': [
    'ID_Plano','ID_Maquina','Sala','Maquina','Tag','Freq','Modelo','Primeira',
    'Ciclo_Dias','Tol_Dias','Duracao_Min','Parada','Ativo','Criado_Em','Atualizado_Em','Idempotency_Key'
  ],
  'ModelosItens': [
    'ID_Item','Modelo','Disciplina','Ordem','Descricao','Ativo','Freq',
    'Status','Freq_Origem','Aprovado_Por','Aprovado_Em','Sistema','Obs_PCM','Seguranca_EPI'
  ],
  'InspecaoItens': [
    'ID_Item','Sala','Equipamento','Sub_Item','Ordem','Ativo'
  ],
  'ExecucaoItens': [
    'ID_Exec','OS_Numero','Chave','ID_Maquina','Venc','Tol_Ate','Feita_Em','Manutentor',
    'Modelo','Disciplina','Ordem','Item','Resultado','Observacao','Foto_URL','OS_Corretiva',
    'Criado_Em','Idempotency_Key'
  ],
  'LogFila': [
    'Data_Hora','Usuario','Acao','Sheet','ID_Ref','Status','Detalhe'
  ]
};

var REQUIRED_FIELDS = {
  ordens:       ['OS_Numero','Sala','Maquina','Tipo'],
  planejadas:   ['PL_Numero','Sala','Maquina','Tipo'],
  solicitacoes: ['SOL_Numero','Sala','Maquina','Descricao'],
  maquinas:     ['ID_Maquina','Sala','Nome'],
  salas:        ['Nome'],
  racs:         ['ID','OS_Numero'],
  compras:      ['ID','Sala','Descricao'],
  manuaisSenhas:['ID','Sala','Equipamento'],
  planosPM:     ['ID_Plano','ID_Maquina','Freq','Primeira'],
  modelosItens: ['ID_Item','Modelo','Disciplina','Descricao','Freq'],
  execItens:    ['ID_Exec','Chave','ID_Maquina','Item','Resultado'],
  inspecaoItens:['ID_Item','Sala','Equipamento']
};

function validarObrigatorios(key, rowObj, isUpdate) {
  var campos = REQUIRED_FIELDS[key];
  if (!campos) return null;
  for (var i = 0; i < campos.length; i++) {
    var c = campos[i];
    var v = rowObj[c];
    if (isUpdate) {
      if (v !== undefined && String(v).trim() === '') {
        return 'Campo obrigatório não pode ficar vazio: ' + c;
      }
    } else {
      if (v === undefined || String(v).trim() === '') {
        return 'Campo obrigatório ausente: ' + c;
      }
    }
  }
  if (key === 'planosPM') return pmValidarPlanoRow_(rowObj, isUpdate);
  if (key === 'modelosItens') return pmValidarItemRow_(rowObj, isUpdate);
  return null;
}

function comLock(fn) {
  var lock = LockService.getScriptLock();
  var gotLock = lock.tryLock(10000);
  if (!gotLock) {
    return { ok: false, code: 'BUSY', error: 'Sistema ocupado (outra gravação em andamento). Tente novamente em instantes.' };
  }
  try {
    return fn();
  } catch (e) {
    return { ok: false, error: e.toString() };
  } finally {
    invalidarCacheReadAll_(); // nunca lança; roda antes de soltar o lock
    lock.releaseLock();
  }
}

function logGravacao(usuario, acao, sheetKey, idRef, status, detalhe) {
  try {
    var sh = getSheet('LogFila');
    sh.appendRow([
      new Date().toISOString(),
      usuario || '',
      acao || '',
      sheetKey || '',
      idRef || '',
      status || '',
      detalhe || ''
    ]);
  } catch (e) {
    Logger.log('Erro ao gravar LogFila: ' + e.toString());
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SESSÃO E AUTORIZAÇÃO (v14)
// ═══════════════════════════════════════════════════════════════════════════
var AUTH_ENFORCE     = true;             // true = exige token em toda ação (exceto ping/login)
var SESSAO_IDLE_H    = 12;               // validade a partir do último uso
var SESSAO_MAX_H     = 168;              // teto absoluto desde o login (7 dias)
var SESSAO_RENOVA_MS = 30 * 60 * 1000;   // só emite token novo se o atual tem mais de 30 min
var SESSAO_TROCA_MS  = 15 * 60 * 1000;   // token de troca obrigatória de senha: 15 min
var LOGIN_MAX_FALHAS = 5;
var LOGIN_BLOQUEIO_S = 600;
var USR_CACHE_TTL_S  = 60;
var UPLOAD_MAX_B64   = 14000000;         // ~10 MB binário

var P_ADM = 'administracao', P_MAN = 'manutencao', P_PRO = 'producao', P_DIR = 'diretoria';
var P_TODOS = [P_ADM, P_MAN, P_PRO, P_DIR];
var P_OPER  = [P_ADM, P_MAN];
var P_GEST  = [P_ADM, P_MAN, P_DIR];

// MATRIZ DE ACESSO (regra de 15/10/2026) — telas e o que cada uma precisa do servidor:
//   produção     → Solicitação de O.S.
//   diretoria    → Dashboard, Solicitação de O.S., O.S. Executadas (somente consulta)
//   manutenção   → Dashboard e O.S. Planejadas (concluir planejadas/solicitações), O.S. Executadas,
//                  Abertura de O.S., Inspeção Diária, Manuais e Senhas (só leitura)
//   administração→ tudo (inclui PCM: planejamento, preventiva, RACR, compras; ativos; usuários)
// Mantenha estas tabelas e ROLES (js/core.js) iguais: tela sem permissão no servidor
// aparece como erro, e permissão sem tela é superfície de ataque à toa.

// Leitura por aba. Vale para a action 'read' e variantes E para o readAll (v15).
//   produção   → salas, maquinas (listas do formulário) e solicitacoes
//   diretoria  → + ordens, planejadas, configuracoes (Dashboard e O.S. Executadas)
//   manutenção → + usuarios (seletor de manutentor)
//   administração → tudo
// configuracoes só é usada pelo Dashboard; usuarios, só pelos seletores de
// manutentor e pela tela de Administração. Contadores osC/plC/solC do cliente
// vêm de ordens/planejadas/solicitacoes: cada perfil lê a aba em que cria registro.
var ACL_LEITURA = {
  salas: P_TODOS, maquinas: P_TODOS, solicitacoes: P_TODOS,
  ordens: P_GEST, planejadas: P_GEST, configuracoes: P_GEST,
  usuarios: P_OPER,
  inspecoes: P_OPER, racs: [P_ADM], historico: P_GEST, compras: P_GEST,
  manuaisSenhas: P_OPER,
  planosPM: [P_ADM], modelosItens: P_OPER, execItens: P_GEST,
  inspecaoItens: P_OPER
};

// Escrita por aba e operação. Aba/operação ausente = negado.
// racs, manuaisSenhas e compras (criação) só entram por salvarRACR,
// salvarManualSenha e addOrdemCompra, que têm regra própria no doPost.
var ACL_ESCRITA = {
  ordens:        { append: P_OPER, update: P_OPER, delete: P_OPER },
  planejadas:    { append: [P_ADM], update: P_OPER, delete: P_OPER }, // criar = Planejamento (PCM, só admin); concluir/excluir(5 min) = Planejadas e Dashboard
  solicitacoes:  { append: [P_ADM, P_PRO, P_DIR], update: P_OPER, delete: [P_ADM] },
  inspecoes:     { append: P_OPER },
  historico:     { append: P_TODOS },
  salas:         { append: [P_ADM], update: [P_ADM], delete: [P_ADM] },
  maquinas:      { append: [P_ADM], update: [P_ADM], delete: [P_ADM] },
  usuarios:      { append: [P_ADM], update: [P_ADM] },
  configuracoes: { append: [P_ADM], update: [P_ADM] },
  compras:       { update: [P_ADM] },
  planosPM:      { append: [P_ADM], update: [P_ADM], delete: [P_ADM] },
  modelosItens:  { append: P_OPER, update: P_OPER, delete: [P_ADM] }, // v22: append/update passam por pmCriarItem_/pmAtualizarItem_, que exigem Administração ou PCM
  inspecaoItens: { append: [P_ADM], update: [P_ADM], delete: [P_ADM] },
  execItens:     { update: [P_ADM] } // v18: sem append genérico; a gravação do checklist é só por pmGravarChecklist
};

function own_(obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); }
function perfilNorm_(v) { return semAcento_(v).toLowerCase().replace(/\s+/g, ''); }
function negar_(msg) { return { ok: false, code: 'FORBIDDEN', error: msg || 'Sem permissão para esta ação.' }; }
function erroAuth_(msg) { return { ok: false, code: 'AUTH', error: msg || 'Sessão inválida ou expirada. Faça login novamente.' }; }
// sess === null só ocorre em modo compatível (AUTH_ENFORCE=false, cliente sem token).
function pode_(sess, perfis) { return !sess || perfis.indexOf(sess.tipo) >= 0; }

var _segredoMemo = null; // vale só dentro desta execução (cada request começa do zero)
function segredoSessao_() {
  if (_segredoMemo) return _segredoMemo;
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('SESSION_SECRET');
  if (s) { _segredoMemo = s; return s; }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    s = props.getProperty('SESSION_SECRET');
    if (!s) {
      s = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
      props.setProperty('SESSION_SECRET', s);
    }
    _segredoMemo = s;
    return s;
  } finally {
    lock.releaseLock();
  }
}

// Rodar UMA vez no editor (evita corrida na criação do segredo). Rodar de novo
// NÃO troca o segredo existente; para derrubar todas as sessões: rotacionarSegredoSessao().
function setupSessionSecret() {
  segredoSessao_();
  Logger.log('✅ SESSION_SECRET pronto.');
}

// Derruba TODAS as sessões abertas (todos precisam fazer login de novo).
function rotacionarSegredoSessao() {
  PropertiesService.getScriptProperties().deleteProperty('SESSION_SECRET');
  _segredoMemo = null;
  segredoSessao_();
  Logger.log('✅ Segredo rotacionado: todas as sessões foram invalidadas.');
}

function assinar_(texto) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(texto, segredoSessao_()));
}

function iguais_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// "Versão" da senha: muda sempre que Senha_Hash muda (troca/reset) e invalida
// os tokens antigos. É um HMAC truncado — não expõe nada do hash armazenado.
function pvDe_(armazenado) {
  return assinar_('pv:' + String(armazenado)).substring(0, 12);
}

function emitirToken_(login, pv, origemMs, restrito) {
  var agora = Date.now();
  var o = origemMs || agora;
  var exp = restrito
    ? agora + SESSAO_TROCA_MS
    : Math.min(agora + SESSAO_IDLE_H * 3600000, o + SESSAO_MAX_H * 3600000);
  var corpo = Utilities.base64EncodeWebSafe(
    JSON.stringify({ l: login, i: agora, x: exp, o: o, p: pv, r: restrito ? 1 : 0 }),
    Utilities.Charset.UTF_8
  );
  return corpo + '.' + assinar_(corpo);
}

// Geração própria do cache de usuários: só muda quando a aba Usuarios é gravada pelo
// sistema (append/update/delete em 'usuarios', troca de senha, migração de hash).
// Antes dividia a geração do readAll, que muda a CADA gravação: depois de qualquer
// OS salva, a próxima leitura reabria a planilha só para validar o login.
function invalidarCacheUsuarios_() {
  try {
    CacheService.getScriptCache().put('usr_gen', String(Date.now()) + '_' + Math.floor(Math.random() * 1000000), 21600);
  } catch (e) {}
}

// Usuário "ao vivo" (perfil, ativo, versão da senha). Cache de 60s; edição feita direto
// na planilha demora até 60s para valer, edição pelo sistema vale na hora.
function usuarioPorLogin_(login) {
  var low = String(login || '').toLowerCase();
  if (!low) return null;
  var cache = null, ck = null;
  try {
    cache = CacheService.getScriptCache();
    ck = 'u:' + (cache.get('usr_gen') || '0') + ':' + low.substring(0, 100);
    var c = cache.get(ck);
    if (c) return JSON.parse(c);
  } catch (e) { cache = null; }

  var data = getSheet('usuarios').getDataRange().getValues();
  var h = data[0];
  var iL = h.indexOf('Login'), iS = h.indexOf('Senha_Hash'), iN = h.indexOf('Nome');
  var iT = h.indexOf('Tipo_Acesso'), iA = h.indexOf('Ativo');
  if (iL < 0 || iS < 0) return null;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][iL]).toLowerCase() !== low) continue;
    var armazenado = String(data[i][iS] || '');
    var u = {
      login: String(data[i][iL]),
      nome:  iN >= 0 ? String(data[i][iN]) : '',
      tipo:  iT >= 0 ? perfilNorm_(data[i][iT]) : '',
      ativo: iA >= 0 ? ativoSim_(data[i][iA]) : true,
      pv:    pvDe_(armazenado),
      mudar: armazenado === 'mudar123'
    };
    if (cache) { try { cache.put(ck, JSON.stringify(u), USR_CACHE_TTL_S); } catch (e2) {} }
    return u;
  }
  return null;
}

// → { ok:true, sess } | { ok:false, code:'AUTH', error }
function validarToken_(token) {
  if (!token || typeof token !== 'string') return erroAuth_('Sessão ausente. Faça login.');
  var partes = token.split('.');
  if (partes.length !== 2) return erroAuth_();
  if (!iguais_(assinar_(partes[0]), partes[1])) return erroAuth_();
  var p;
  try {
    p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString());
  } catch (e) { return erroAuth_(); }
  var agora = Date.now();
  if (!p || !p.l || !(p.x > agora) || !(p.o + SESSAO_MAX_H * 3600000 > agora)) {
    return erroAuth_('Sessão expirada. Faça login novamente.');
  }
  var u = usuarioPorLogin_(p.l);
  if (!u || !u.ativo || u.pv !== p.p) {
    return erroAuth_('Sessão encerrada (acesso alterado). Faça login novamente.');
  }
  var sess = { login: u.login, nome: u.nome, tipo: u.tipo, restrito: !!p.r, origem: p.o, novoToken: null };
  if (!p.r && (agora - p.i) > SESSAO_RENOVA_MS) {
    sess.novoToken = emitirToken_(u.login, u.pv, p.o, false);
  }
  return { ok: true, sess: sess };
}

// → { sess } | { erro }
function autenticar_(token) {
  if (!AUTH_ENFORCE && !token) return { sess: null };
  var r = validarToken_(token);
  return r.ok ? { sess: r.sess } : { erro: r };
}

function resp_(r, sess) {
  if (sess && sess.novoToken && r && typeof r === 'object') r.tk = sess.novoToken;
  return jsonOut(r);
}

function respRaw_(jsonStr, sess) {
  if (sess && sess.novoToken) {
    jsonStr = jsonStr.slice(0, -1) + ',"tk":' + JSON.stringify(sess.novoToken) + '}';
  }
  return jsonOutRaw_(jsonStr);
}

function checarLeitura_(sess, sheet) {
  if (!own_(SHEET_NAMES, sheet) || !own_(ACL_LEITURA, sheet)) return negar_('Aba não permitida para leitura.');
  if (!pode_(sess, ACL_LEITURA[sheet])) return negar_();
  return null;
}

function checarEscrita_(sess, acao, sheet) {
  if (!own_(SHEET_NAMES, sheet) || !own_(ACL_ESCRITA, sheet) || !own_(ACL_ESCRITA[sheet], acao)) {
    return negar_('Operação não permitida: ' + acao + ' em ' + sheet);
  }
  if (!pode_(sess, ACL_ESCRITA[sheet][acao])) return negar_();
  return null;
}

function doGet(e) {
  if (!e || !e.parameter) {
    return jsonOut({ ok: true, msg: 'SIGMAN API v23 online', ts: new Date().toISOString() });
  }
  var sess = null;
  try {
    var p = e.parameter;
    if (p.action === 'ping') return jsonOut({ ok: true, ts: new Date().toISOString() });

    var a = autenticar_(p.token);
    if (a.erro) return jsonOut(a.erro);
    sess = a.sess;
    if (sess && sess.restrito) return jsonOut(erroAuth_('Troca de senha pendente.'));

    var nega = null;
    switch (p.action) {
      case 'readAll':
        return respRaw_('{"ok":true,"data":' + readAllJson_(sess) + '}', sess);
      case 'read':
        nega = checarLeitura_(sess, p.sheet);
        return resp_(nega || { ok: true, data: readSheet(p.sheet) }, sess);
      case 'readHistorico':
        nega = checarLeitura_(sess, 'historico');
        return resp_(nega || { ok: true, data: readSheet('historico') }, sess);
      case 'readCompras':
        nega = checarLeitura_(sess, 'compras');
        return resp_(nega || { ok: true, data: readSheet('compras') }, sess);
      case 'readInspItens':
        nega = checarLeitura_(sess, 'inspecaoItens');
        return resp_(nega || inspItens_(), sess);
      case 'inspAlertas': // SÓ LEITURA: NÃO OK da inspeção sem OK posterior
        if (!pode_(sess, P_GEST)) return resp_(negar_(), sess);
        return resp_(inspAlertas_(p.dias), sess);
      case 'readInspecoes':
        nega = checarLeitura_(sess, 'inspecoes');
        return resp_(nega || { ok: true, data: readSheet('inspecoes') }, sess);
      case 'readRacs':
        nega = checarLeitura_(sess, 'racs');
        return resp_(nega || { ok: true, data: readSheet('racs') }, sess);
      case 'readManuaisSenhas':
        nega = checarLeitura_(sess, 'manuaisSenhas');
        return resp_(nega || { ok: true, data: readSheet('manuaisSenhas') }, sess);
      case 'pmPrevisao': // SÓ LEITURA: o que o motor de PM geraria hoje. Não grava nada.
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(pmPrevisao_(p.antecedencia, p.desde), sess);
      case 'pmChecklistTela': // v24: SÓ LEITURA, o plano (checklist) da ocorrência aberta em Planejadas → Preventivas
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(pmChecklistTela_(p.chave), sess);
      case 'pmPlanosTela': // v22: SÓ LEITURA para Administração/PCM (a página Planos PM)
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM abre Planos PM.'), sess);
        return resp_(pmPlanosTela_(sess), sess);
      case 'pmGestao': // v27: SÓ LEITURA, carga × capacidade e indicadores
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM abre a gestão das preventivas.'), sess);
        return resp_(pmGestaoDados_(), sess);
      case 'planos_list': // v23: nomes dos modelos de manutenção (aba ModelosItens), usado no cadastro de Ativos
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        return resp_(pmNomesModelos_(sheetToObjects(getSheet('modelosItens')), []), sess);
    }
    return resp_({ ok: false, error: 'GET action desconhecida: ' + p.action }, sess);
  } catch (err) {
    return jsonOut({ ok: false, error: err.toString() });
  }
}

function doPost(e) {
  if (!e || !e.postData) return jsonOut({ ok: false, error: 'POST sem dados' });
  var sess = null;
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.action === 'login') return jsonOut(verificarLogin(d.login, d.senha));

    var a = autenticar_(d.token);
    if (a.erro) return jsonOut(a.erro);
    sess = a.sess;
    if (sess && sess.restrito && d.action !== 'trocarSenha') return jsonOut(erroAuth_('Troca de senha pendente.'));

    // Com sessão, o nome vem do token (o cliente não escolhe quem é).
    var usuario = sess ? sess.nome : (d.usuario || '');
    var nega = null;

    switch (d.action) {
      case 'append':
        nega = checarEscrita_(sess, 'append', d.sheet);
        if (!nega && d.sheet === 'modelosItens') return resp_(pmCriarItem_(sess, d), sess); // v19: sempre Rascunho; sem Status do cliente
        if (!nega && d.sheet === 'ordens') nega = guardaAppendOrdens_(d.row, usuario); // v18.1: só abertura direta; Baixado_Por = sessão
        return resp_(nega || appendRow(d.sheet, d.row, usuario, d.idempotencyKey), sess);
      case 'appendBatch':
        nega = checarEscrita_(sess, 'append', d.sheet);
        if (!nega && APPEND_BATCH_PERMITIDO.indexOf(d.sheet) < 0) nega = negar_('Gravação em lote não permitida para ' + d.sheet + '.'); // v18.1
        if (!nega && (!Array.isArray(d.rows) || d.rows.length > 500)) nega = { ok: false, code: 'VALIDATION', error: 'Lote inválido (máx. 500 linhas).' };
        if (!nega && d.sheet === 'inspecoes') return resp_(inspGravar_(sess, d.rows), sess); // v21: valida, idempotente, texto
        return resp_(nega || appendBatch(d.sheet, d.rows, usuario), sess);
      case 'update':
        nega = checarEscrita_(sess, 'update', d.sheet);
        if (!nega && d.sheet === 'modelosItens') return resp_(pmAtualizarItem_(sess, d), sess); // v19: mudou conteúdo → volta p/ Rascunho
        if (!nega) nega = guardaUpdateGenerico_(d.sheet, d.id, d.idCol, d.row);
        return resp_(nega || updateRow(d.sheet, d.id, d.idCol, d.row, usuario), sess);
      case 'delete':
        nega = checarEscrita_(sess, 'delete', d.sheet);
        return resp_(nega || deleteRow(d.sheet, d.id, d.idCol, usuario), sess);
      case 'importarTodos':
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        return resp_(importarTodos(d.payload || {}), sess);
      case 'uploadFoto':
        if (!pode_(sess, P_TODOS)) return resp_(negar_(), sess);
        return resp_(uploadFoto(d.numero, d.fileName, d.mimeType, d.base64), sess);
      case 'salvarRACR':
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        if (d.racr && sess) d.racr.usuario = sess.nome;
        return resp_(salvarRACR(d.racr || {}), sess);
      case 'encerrarRACR':
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        return resp_(encerrarRACR(d.id, usuario), sess);
      case 'addOrdemCompra':
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        if (d.dados && sess) d.dados.solicitante = sess.nome;
        return resp_(addOrdemCompra(d.dados || {}), sess);
      case 'salvarManualSenha':
        if (!pode_(sess, [P_ADM])) return resp_(negar_(), sess);
        return resp_(salvarManualSenha(d.dados, usuario), sess);
      case 'trocarSenha':
        return resp_(trocarSenha(sess, d.login, d.novaSenha), sess);
      case 'concluirOS':
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(concluirOS(sess, d), sess);
      case 'marcarImpressa':
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(marcarImpressa(sess, d), sess);
      case 'pmGravarChecklist':
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(pmGravarChecklist(sess, d), sess);
      case 'pmAprovarItens':
        if (!pode_(sess, P_OPER)) return resp_(negar_(), sess);
        return resp_(pmAprovarItens(sess, d), sess);
      case 'pmSalvarPlanos':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM monta planos.'), sess);
        return resp_(pmSalvarPlanos(sess, d), sess);
      case 'pmCopiarPlano':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM monta planos.'), sess);
        return resp_(pmCopiarPlano(sess, d), sess);
      case 'pmItensLote':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM monta itens.'), sess);
        return resp_(pmItensLote(sess, d), sess);
      case 'pmGerarOS':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM gera as O.S. de preventiva.'), sess);
        return resp_(pmGerarOS_(sess ? sess.nome : ''), sess);
      case 'pmOcultar':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM oculta ativos.'), sess);
        return resp_(pmOcultar(sess, d), sess);
      case 'pmAdminEstado':
        if (!pmEhSuper_(sess)) return resp_(negar_('Somente o usuário admin.'), sess);
        return resp_(pmAdminEstado_(), sess);
      case 'pmAdminPreview':
        if (!pmEhSuper_(sess)) return resp_(negar_('Somente o usuário admin.'), sess);
        return resp_(pmAdminPreview(sess, d), sess);
      case 'pmAdminExecutar':
        if (!pmEhSuper_(sess)) return resp_(negar_('Somente o usuário admin.'), sess);
        return resp_(pmAdminExecutar(sess, d), sess);
      case 'pmImportarApp':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM importa modelos.'), sess);
        return resp_(pmImportarApp(sess, d), sess);
      case 'pmImportarVinculo':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM vincula ativos.'), sess);
        return resp_(pmImportarVinculo(sess, d), sess);
      case 'pmCapacidadeSalvar':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM muda a capacidade.'), sess);
        return resp_(pmCapacidadeSalvar(sess, d), sess);
      case 'pmCopiarItens':
        if (!pmPodeMontar_(sess)) return resp_(negar_('Só a Administração ou o PCM monta itens.'), sess);
        return resp_(pmCopiarItens(sess, d), sess);
    }
    return resp_({ ok: false, error: 'POST action desconhecida: ' + d.action }, sess);
  } catch (err) {
    return jsonOut({ ok: false, error: err.toString() });
  }
}

function getSheet(key) {
  var ss   = getSS_();
  var name = SHEET_NAMES[key] || key;
  var sh   = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); }
  if (sh.getLastRow() === 0 && SCHEMAS[name]) {
    var cols = SCHEMAS[name];
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    formatHeader(sh, cols.length);
  }
  return sh;
}

function formatHeader(sh, ncols) {
  var r = sh.getRange(1, 1, 1, ncols);
  r.setBackground('#C41230').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(10);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, ncols);
}

function sheetToObjects(sh) {
  if (sh.getLastRow() < 2) return [];
  var data    = sh.getDataRange().getValues();
  var headers = data[0];
  return data.slice(1).filter(function(row) {
    return row.some(function(c) { return c !== ''; });
  }).map(function(row) {
    var obj = {};
    headers.forEach(function(h, i) {
      var val = row[i];
      if (val instanceof Date) {
        var y  = val.getFullYear();
        var mo = String(val.getMonth() + 1).padStart(2, '0');
        var d  = String(val.getDate()).padStart(2, '0');
        var hr = String(val.getHours()).padStart(2, '0');
        var mi = String(val.getMinutes()).padStart(2, '0');
        if (y === 1899 || y === 1900) {
          val = hr + ':' + mi;
        } else {
          val = y + '-' + mo + '-' + d;
        }
      }
      obj[h] = val;
    });
    return obj;
  });
}

function readSheet(key) {
  var arr = sheetToObjects(getSheet(key));
  if (key === 'usuarios') return sanitizarUsuarios(arr);
  return arr;
}

// sess === null (modo compatível) lê tudo; com sessão, só as abas de ACL_LEITURA
// do perfil (negada = [] e a aba nem é aberta). Aba fora de ACL_LEITURA = negada.
function readAll(sess) {
  var r = {};
  Object.keys(SHEET_NAMES).forEach(function(k) {
    if (SKIP_READ_ALL.indexOf(k) >= 0 || !own_(ACL_LEITURA, k) || !pode_(sess, ACL_LEITURA[k])) {
      r[k] = [];
      return;
    }
    try {
      r[k] = sheetToObjects(getSheet(k));
      if (k === 'usuarios') r[k] = sanitizarUsuarios(r[k]);
    } catch(e) {
      r[k] = [];
      Logger.log('Erro ao ler ' + k + ': ' + e);
    }
  });
  return r;
}

// Senha_Hash NUNCA sai pro cliente, hasheada ou não — login e troca de senha
// são inteiramente server-side (verificarLogin/trocarSenha). No lugar, expõe
// só um booleano (MudarSenha) que a UI usa pra forçar a tela de troca —
// não é segredo, não ajuda um atacante a autenticar.
function sanitizarUsuarios(arr) {
  return arr.map(function(r) {
    var copia = {};
    Object.keys(r).forEach(function(k) { if (k !== 'Senha_Hash') copia[k] = r[k]; });
    copia.MudarSenha = (r.Senha_Hash === 'mudar123');
    return copia;
  });
}

function idRefDe(rowObj) {
  return rowObj.OS_Numero || rowObj.PL_Numero || rowObj.SOL_Numero ||
         rowObj.ID_Maquina || rowObj.ID || rowObj.Nome || '';
}

var NUMERO_COLS = {
  ordens:       'OS_Numero',
  planejadas:   'PL_Numero',
  solicitacoes: 'SOL_Numero',
  planosPM:     'ID_Plano',
  modelosItens: 'ID_Item',
  inspecaoItens:'ID_Item',
  configuracoes:'Chave',      // v20: Chave repetida fazia o front ler uma linha e o update gravar em outra
  usuarios:     'Login',
  salas:        'ID_Sala',
  maquinas:     'ID_Maquina'
};

// Verifica se já existe uma linha recente (últimos `minutos`) com a mesma
// Idempotency_Key nesta aba — usado por addOrdemCompra e salvarRACR, que
// geram ID por timestamp e não têm outra forma de detectar duplicata.
// IMPORTANTE: chamar só de DENTRO de um comLock() já ativo (esta função
// não abre lock própria — ver uso nos dois lugares que a chamam).
// Só olha as últimas ~50 linhas: appendRow sempre grava no fim, então
// qualquer duplicata dentro da janela de minutos está entre as mais
// recentes — evita reler a aba inteira a cada gravação.
function achouIdempotencyKeyRecente(sh, headers, idempotencyKey, minutos) {
  if (!idempotencyKey) return null;
  var keyIdx = headers.indexOf('Idempotency_Key');
  if (keyIdx < 0) return null; // coluna Idempotency_Key não existe nesta aba — checagem ignorada
  var idIdx     = headers.indexOf('ID');
  var totalRows = sh.getLastRow() - 1;
  if (totalRows < 1) return null;
  var scanRows = Math.min(totalRows, 50);
  var startRow = sh.getLastRow() - scanRows + 1;
  var corpo    = sh.getRange(startRow, 1, scanRows, headers.length).getValues();
  var dataIdx  = headers.indexOf('Data_Solicitacao');
  if (dataIdx < 0) dataIdx = headers.indexOf('Data_Criacao');
  if (dataIdx < 0) dataIdx = headers.indexOf('Criado_Em'); // salas/maquinas/usuarios/preventiva/historico usam esse nome
  var limite = new Date(Date.now() - minutos * 60 * 1000);
  for (var i = corpo.length - 1; i >= 0; i--) {
    if (String(corpo[i][keyIdx]) === String(idempotencyKey)) {
      if (dataIdx >= 0) {
        var dt = new Date(corpo[i][dataIdx]);
        if (!isNaN(dt.getTime()) && dt < limite) continue; // chave expirada, não conta
      }
      return { id: corpo[i][idIdx] };
    }
  }
  return null;
}

// idempotencyKey (opcional): protege contra o mesmo append ser reenviado
// duas vezes (retry da fila offline do core.js depois de um timeout em que
// o servidor já tinha terminado de gravar da primeira vez). Só tem efeito
// em abas com coluna Idempotency_Key (ver SCHEMAS);
// nas demais, achouIdempotencyKeyRecente() no-opa e o comportamento é o de
// sempre. Isso NÃO substitui a checagem de NUMERO_DUPLICADO (que já cobre
// ordens/planejadas/solicitacoes) — cobre os demais sheets (salas, maquinas,
// usuarios, preventiva, historico), que não tinham proteção nenhuma.
function appendRow(key, rowObj, usuario, idempotencyKey) {
  var erro = validarObrigatorios(key, rowObj, false);
  if (erro) {
    logGravacao(usuario, 'append', key, idRefDe(rowObj), 'falha', erro);
    return { ok: false, code: 'VALIDATION', error: erro };
  }
  var resultado = comLock(function() {
    var sh      = getSheet(key);
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];

    if (idempotencyKey) {
      var existente = achouIdempotencyKeyRecente(sh, headers, idempotencyKey, 60);
      if (existente) return { ok: true, sheet: key, duplicataEvitada: true };
    }

    var numCol = NUMERO_COLS[key];
    if (numCol) {
      var numColIdx = headers.indexOf(numCol);
      var numVal    = rowObj[numCol];
      if (numColIdx >= 0 && numVal && sh.getLastRow() > 1) {
        var coluna = sh.getRange(2, numColIdx + 1, sh.getLastRow() - 1, 1).getValues();
        for (var i = 0; i < coluna.length; i++) {
          if (String(coluna[i][0]) === String(numVal)) {
            return { ok: false, code: 'DUP', error: 'NUMERO_DUPLICADO', numeroConflito: numVal };
          }
        }
      }
    }

    var row = headers.map(function(h) {
      if (h === 'Idempotency_Key') return idempotencyKey || '';
      return rowObj[h] !== undefined ? rowObj[h] : '';
    });
    sh.appendRow(row);
    return { ok: true, sheet: key };
  });
  if (key === 'usuarios') invalidarCacheUsuarios_();
  logGravacao(usuario, 'append', key, idRefDe(rowObj), resultado.ok ? 'sucesso' : 'falha', resultado.error || '');
  return resultado;
}

// Gera o próximo número (prefixo + 4 dígitos) e grava a linha. SEM lock próprio:
// só chamar de dentro de um lock já ativo (hoje, só o lock dedicado de
// gerarPreventivasAutomaticas).
function appendComNumero_(key, coluna, prefixo, rowObj) {
  var sh      = getSheet(key);
  var data    = sh.getDataRange().getValues();
  var headers = data[0];
  var colIdx  = headers.indexOf(coluna);
  if (colIdx < 0) return { ok: false, error: 'Coluna não encontrada: ' + coluna };

  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var v = String(data[i][colIdx] || '');
    if (v.indexOf(prefixo) === 0) {
      var n = parseInt(v.substring(prefixo.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  }
  var numero = prefixo + String(max + 1).padStart(4, '0');
  rowObj[coluna] = numero;

  var erro = validarObrigatorios(key, rowObj, false);
  if (erro) return { ok: false, error: erro };

  var row = headers.map(function(h) { return rowObj[h] !== undefined ? rowObj[h] : ''; });
  sh.appendRow(row);
  return { ok: true, sheet: key, numero: numero };
}

function appendBatch(key, rowsObj, usuario) {
  if (!rowsObj || !rowsObj.length) return { ok: true, sheet: key, count: 0 };
  var resultado = comLock(function() {
    var sh      = getSheet(key);
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var rows    = rowsObj.map(function(rowObj) {
      return headers.map(function(h) {
        return rowObj[h] !== undefined ? rowObj[h] : '';
      });
    });
    var lastRow = sh.getLastRow();
    sh.getRange(lastRow + 1, 1, rows.length, headers.length).setValues(rows);
    return { ok: true, sheet: key, count: rows.length };
  });
  logGravacao(usuario, 'appendBatch', key, '', resultado.ok ? 'sucesso' : 'falha', resultado.error || ('' + (resultado.count || 0) + ' linha(s)'));
  return resultado;
}

function updateRow(key, id, idCol, newData, usuario) {
  var erro = validarObrigatorios(key, newData, true);
  if (erro) {
    logGravacao(usuario, 'update', key, id, 'falha', erro);
    return { ok: false, code: 'VALIDATION', error: erro };
  }
  var resultado = comLock(function() {
    var sh      = getSheet(key);
    var data    = sh.getDataRange().getValues();
    var headers = data[0];
    var idIdx   = headers.indexOf(idCol);
    if (idIdx < 0) return { ok: false, code: 'VALIDATION', error: 'Coluna não encontrada: ' + idCol };
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][idIdx]) === String(id)) {
        var row = headers.map(function(h, j) {
          return newData[h] !== undefined ? newData[h] : data[i][j];
        });
        sh.getRange(i + 1, 1, 1, headers.length).setValues([row]);
        return { ok: true };
      }
    }
    return { ok: false, code: 'NOTFOUND', error: 'Não encontrado: ' + id };
  });
  if (key === 'usuarios') invalidarCacheUsuarios_();
  logGravacao(usuario, 'update', key, id, resultado.ok ? 'sucesso' : 'falha', resultado.error || '');
  return resultado;
}

function deleteRow(key, id, idCol, usuario) {
  var resultado = comLock(function() {
    var sh    = getSheet(key);
    var data  = sh.getDataRange().getValues();
    var idIdx = data[0].indexOf(idCol);
    if (idIdx < 0) return { ok: false, code: 'VALIDATION', error: 'Coluna não encontrada: ' + idCol };
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][idIdx]) === String(id)) {
        sh.deleteRow(i + 1);
        return { ok: true };
      }
    }
    return { ok: false, code: 'NOTFOUND', error: 'Não encontrado: ' + id };
  });
  if (key === 'usuarios') invalidarCacheUsuarios_();
  logGravacao(usuario, 'delete', key, id, resultado.ok ? 'sucesso' : 'falha', resultado.error || '');
  return resultado;
}

// ══════════════════════════════════════════════════════════════════════
// LOGIN — validação de senha 100% server-side. Senha_Hash nunca sai
// daqui: o cliente manda login+senha em texto (protegido pelo HTTPS do
// Apps Script) e recebe de volta só o usuário (sem senha) + ok/erro.
// Mesmo algoritmo de hash que já existia no cliente (sha256("sigman:"+
// login+":"+senha), prefixo "h1:"), só que agora roda aqui.
// ══════════════════════════════════════════════════════════════════════
function hashSenha_(login, senha) {
  var msg = 'sigman:' + String(login).toLowerCase() + ':' + senha;
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, msg, Utilities.Charset.UTF_8);
  var hex = bytes.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
  return 'h1:' + hex;
}

function loginChaveFalha_(login) { return 'lf:' + String(login).toLowerCase().substring(0, 60); }

function loginBloqueado_(login) {
  try {
    var n = parseInt(CacheService.getScriptCache().get(loginChaveFalha_(login)), 10);
    return n >= LOGIN_MAX_FALHAS;
  } catch (e) { return false; }
}

function loginFalhou_(login) {
  try {
    var c = CacheService.getScriptCache(), k = loginChaveFalha_(login);
    var n = parseInt(c.get(k), 10) || 0;
    c.put(k, String(n + 1), LOGIN_BLOQUEIO_S);
  } catch (e) {}
}

function loginOk_(login) {
  try { CacheService.getScriptCache().remove(loginChaveFalha_(login)); } catch (e) {}
}

function verificarLogin(login, senha) {
  if (!login || !senha) return { ok: false, error: 'Usuário ou senha incorretos.' };
  login = String(login).trim();
  senha = String(senha);
  if (loginBloqueado_(login)) {
    return { ok: false, code: 'LOCKED', error: 'Muitas tentativas incorretas. Aguarde 10 minutos e tente de novo.' };
  }

  var sh      = getSheet('usuarios');
  var data    = sh.getDataRange().getValues();
  var headers = data[0];
  var loginIdx = headers.indexOf('Login');
  var senhaIdx = headers.indexOf('Senha_Hash');
  var nomeIdx  = headers.indexOf('Nome');
  var cargoIdx = headers.indexOf('Cargo');
  var tipoIdx  = headers.indexOf('Tipo_Acesso');
  var ativoIdx = headers.indexOf('Ativo');
  if (loginIdx < 0 || senhaIdx < 0) {
    return { ok: false, error: 'Configuração inválida: colunas Login/Senha_Hash ausentes.' };
  }

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][loginIdx]).toLowerCase() !== login.toLowerCase()) continue;

    var stored = String(data[i][senhaIdx] || '');
    var finalStored = stored;
    var ok = false;

    if (stored.indexOf('h1:') === 0) {
      ok = (hashSenha_(login, senha) === stored);
    } else {
      // Ainda em texto puro (inclui o sentinela 'mudar123'). Compara direto
      // e migra pra hash — exceto quando é o sentinela, porque aí quem
      // grava o hash definitivo é a troca obrigatória de senha (trocarSenha).
      ok = (stored === senha);
      if (ok && stored !== 'mudar123') {
        var novoHash = hashSenha_(login, senha);
        var rowFixa = i + 1, colFixa = senhaIdx + 1;
        var mig = comLock(function() { sh.getRange(rowFixa, colFixa).setValue(novoHash); return { ok: true }; });
        if (mig && mig.ok) { finalStored = novoHash; invalidarCacheUsuarios_(); } // se o lock falhar, segue em texto puro (migra no próximo login)
      }
    }

    if (!ok) { loginFalhou_(login); return { ok: false, error: 'Usuário ou senha incorretos.' }; }

    var ativo = ativoIdx >= 0 ? ativoSim_(data[i][ativoIdx]) : true;
    if (!ativo) return { ok: false, error: 'Usuário desativado. Fale com a Administração.' };

    loginOk_(login);
    var user = {
      login: data[i][loginIdx],
      nome:  nomeIdx  >= 0 ? data[i][nomeIdx]  : '',
      cargo: cargoIdx >= 0 ? data[i][cargoIdx] : '',
      tipo:  tipoIdx  >= 0 ? data[i][tipoIdx]  : '',
      ativo: true
    };
    var mudar = (finalStored === 'mudar123');
    // mudar=true → token restrito (15 min), só serve para trocarSenha.
    return { ok: true, user: user, mustChangePassword: mudar, token: emitirToken_(String(user.login), pvDe_(finalStored), 0, mudar) };
  }

  loginFalhou_(login); // login inexistente conta igual (não revela quais logins existem)
  return { ok: false, error: 'Usuário ou senha incorretos.' };
}

// Só troca quando a senha atual é o sentinela 'mudar123' (reset pela Administração
// ou usuário novo). Não existe troca voluntária: sem senha antiga, ela seria
// uma porta para tomar conta de uma sessão roubada.
// sess=null só em modo compatível (cliente antigo, sem token): aceita o login do
// corpo, mas a regra do sentinela continua valendo.
function trocarSenha(sess, loginLegado, novaSenha) {
  novaSenha = String(novaSenha === undefined || novaSenha === null ? '' : novaSenha);
  if (novaSenha.length < 4) return { ok: false, code: 'VALIDATION', error: 'Senha inválida (mínimo 4 caracteres).' };
  if (novaSenha === 'mudar123') return { ok: false, code: 'VALIDATION', error: 'Escolha uma senha diferente de "mudar123".' };
  var login = sess ? sess.login : String(loginLegado || '');
  if (!login) return { ok: false, code: 'VALIDATION', error: 'Login ausente.' };

  var res = comLock(function() {
    var sh       = getSheet('usuarios');
    var data     = sh.getDataRange().getValues();
    var headers  = data[0];
    var loginIdx = headers.indexOf('Login');
    var senhaIdx = headers.indexOf('Senha_Hash');
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][loginIdx]).toLowerCase() === login.toLowerCase()) {
        if (String(data[i][senhaIdx] || '') !== 'mudar123') {
          return negar_('A troca de senha só é permitida após reset pela Administração.');
        }
        var novoHash = hashSenha_(String(data[i][loginIdx]), novaSenha);
        sh.getRange(i + 1, senhaIdx + 1).setValue(novoHash);
        return { ok: true, hash: novoHash, login: String(data[i][loginIdx]) };
      }
    }
    return { ok: false, code: 'NOTFOUND', error: 'Usuário não encontrado.' };
  });
  if (!res.ok) return res;
  invalidarCacheUsuarios_();
  return { ok: true, token: emitirToken_(res.login, pvDe_(res.hash), sess ? sess.origem : 0, false) };
}

function addOrdemCompra(dados) {
  var resultado;
  try {
    resultado = comLock(function() {
      var sh      = getSheet('compras');
      var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];

      var existente = achouIdempotencyKeyRecente(sh, headers, dados.idempotencyKey, 10);
      if (existente) {
        return { ok: true, sheet: 'compras', id: existente.id, duplicado: true };
      }

      var now = new Date().toISOString();
      var linha = {
        ID:                  'OC_' + Date.now(),
        Data_Solicitacao:    now,
        Solicitante:         dados.solicitante    || '',
        Sala:                dados.sala           || '',
        Maquina:             dados.maquina        || '',
        Tipo_Acao:           dados.tipoAcao       || '',
        Prioridade:          dados.prioridade     || 2,
        Descricao:           dados.descricao      || '',
        Quantidade:          dados.quantidade     || '',
        Fornecedor_Sugerido: dados.fornecedor     || '',
        Acao_Preventiva:     dados.acaoPreventiva || '',
        Fotos:               JSON.stringify(dados.fotos || []),
        Status:              'em_andamento',
        Data_Etapa1:         now,
        Observacoes:         dados.observacoes    || '',
        Idempotency_Key:     dados.idempotencyKey || ''
      };

      var erro = validarObrigatorios('compras', linha, false);
      if (erro) return { ok: false, error: erro };

      // Colunas não citadas em `linha` (Data_Etapa2, Obs_EtapaN, etc.)
      // saem como '' automaticamente — mesmo padrão do appendRow().
      var row = headers.map(function(h) { return linha[h] !== undefined ? linha[h] : ''; });
      sh.appendRow(row);
      return { ok: true, sheet: 'compras', id: linha.ID };
    });
  } catch(e) {
    resultado = { ok: false, error: e.toString() };
  }
  logGravacao(
    dados.solicitante || '', 'addOrdemCompra', 'compras',
    (resultado && resultado.id) || '',
    (resultado && resultado.ok) ? 'sucesso' : 'falha',
    (resultado && resultado.error) || (resultado && resultado.duplicado ? 'idempotente (duplicata evitada)' : '')
  );
  return resultado;
}

// Upsert por ID, tudo dentro de UM comLock (achar → atualizar, ou criar).
// O ID é sempre gerado no CLIENTE (manuais-senhas.js) e reaproveitado em
// qualquer retry do mesmo registro: se a 1ª tentativa gravou no servidor mas
// o cliente achou que deu timeout, o retry encontra o ID e só atualiza.
function salvarManualSenha(dados, usuario) {
  if (!dados || !dados.sala || !dados.equipamento) {
    return { ok: false, error: 'Sala e Equipamento são obrigatórios.' };
  }
  if (!dados.id) {
    return { ok: false, error: 'ID obrigatório (gerado no cliente) — atualize manuais-senhas.js.' };
  }
  var now = new Date().toISOString();
  var linha = {
    ID: dados.id,
    Sala: dados.sala, Equipamento: dados.equipamento,
    Manual_URL: dados.manualUrl || '',
    Credenciais: JSON.stringify(dados.credenciais || []),
    Atualizado_Por: usuario || '', Atualizado_Em: now
  };
  var erro = validarObrigatorios('manuaisSenhas', linha, false);
  if (erro) {
    logGravacao(usuario, 'salvarManualSenha', 'manuaisSenhas', dados.id, 'falha', erro);
    return { ok: false, error: erro };
  }

  var resultado = comLock(function() {
    var sh      = getSheet('manuaisSenhas');
    var data    = sh.getDataRange().getValues();
    var headers = data[0];
    var idIdx   = headers.indexOf('ID');
    if (idIdx < 0) return { ok: false, error: 'Coluna não encontrada: ID' };

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][idIdx]) === String(dados.id)) {
        var atualizada = headers.map(function(h, j) {
          return linha[h] !== undefined ? linha[h] : data[i][j];
        });
        sh.getRange(i + 1, 1, 1, headers.length).setValues([atualizada]);
        return { ok: true, id: dados.id };
      }
    }
    var nova = headers.map(function(h) { return linha[h] !== undefined ? linha[h] : ''; });
    sh.appendRow(nova);
    return { ok: true, id: dados.id };
  });
  logGravacao(usuario, 'salvarManualSenha', 'manuaisSenhas', dados.id, resultado.ok ? 'sucesso' : 'falha', resultado.error || '');
  return resultado;
}

function salvarRACR(racrObj) {
  var resultado;
  try {
    resultado = comLock(function() {
      var sh      = getSheet('racs');
      var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];

      var existente = achouIdempotencyKeyRecente(sh, headers, racrObj.idempotencyKey, 10);
      if (existente) {
        return { ok: true, id: existente.id, msg: 'RACR salvo com sucesso', duplicado: true };
      }

      var now = new Date().toISOString();
      var novaLinha = {
        ID: 'RACR_' + Date.now(),
        Data_Abertura:    racrObj.data          || now.split('T')[0],
        OS_Numero:        racrObj.osNumero       || '',
        Equipamento:      racrObj.equipamento    || '',
        Sala:             racrObj.sala           || '',
        Criticidade:      racrObj.criticidade    || '',
        Tempo_Parada_Min: racrObj.tempoParada    || 0,
        Limite_Min:       racrObj.limiteMin      || 0,
        Falha:            racrObj.falha          || '',
        Causa_Raiz:       racrObj.causa          || '',
        Why1: racrObj.why1 || '', Why2: racrObj.why2 || '',
        Why3: racrObj.why3 || '', Why4: racrObj.why4 || '', Why5: racrObj.why5 || '',
        Acao_Imediata:    racrObj.acaoImediata   || '',
        Acao_Preventiva:  racrObj.acaoPreventiva || '',
        Resp_Producao:    racrObj.respProd       || '',
        Resp_Manutencao:  racrObj.respManu       || '',
        Executantes:      racrObj.executantes    || '',
        Fotos:            JSON.stringify(racrObj.fotos || []),
        Status: 'Aberto', Data_Fechamento: '', Fechado_Por: '',
        Usuario_Criacao:  racrObj.usuario        || 'Sistema',
        Data_Criacao:     now,
        Idempotency_Key:  racrObj.idempotencyKey || ''
      };

      var erro = validarObrigatorios('racs', novaLinha, false);
      if (erro) return { ok: false, error: erro };

      var row = headers.map(function(h) { return novaLinha[h] !== undefined ? novaLinha[h] : ''; });
      sh.appendRow(row);
      return { ok: true, id: novaLinha.ID, msg: 'RACR salvo com sucesso' };
    });
  } catch(e) {
    resultado = { ok: false, error: e.toString() };
  }
  logGravacao(
    (racrObj && racrObj.usuario) || '', 'salvarRACR', 'racs',
    (resultado && resultado.id) || '',
    (resultado && resultado.ok) ? 'sucesso' : 'falha',
    (resultado && resultado.error) || (resultado && resultado.duplicado ? 'idempotente (duplicata evitada)' : '')
  );
  return resultado;
}

function encerrarRACR(id, usuario) {
  var resultado = comLock(function() {
    var sh      = getSheet('racs');
    var data    = sh.getDataRange().getValues();
    var headers = data[0];
    var idIdx   = headers.indexOf('ID');
    var stIdx   = headers.indexOf('Status');
    var dtIdx   = headers.indexOf('Data_Fechamento');
    var fechIdx = headers.indexOf('Fechado_Por');
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][idIdx]) === String(id)) {
        sh.getRange(i + 1, stIdx   + 1).setValue('Fechado');
        sh.getRange(i + 1, dtIdx   + 1).setValue(new Date().toISOString());
        sh.getRange(i + 1, fechIdx + 1).setValue(usuario || 'Sistema');
        return { ok: true, msg: 'RACR fechado' };
      }
    }
    return { ok: false, error: 'RACR não encontrado: ' + id };
  });
  logGravacao(usuario || '', 'encerrarRACR', 'racs', id, resultado.ok ? 'sucesso' : 'falha', resultado.error || '');
  return resultado;
}

function importarTodos(payload) {
  var log = [];
  var now = new Date().toISOString();

  if (payload.salas && payload.salas.length) {
    var shSalas    = getSheet('salas');
    var existSalas = sheetToObjects(shSalas).map(function(r) { return r.Nome; });
    payload.salas.forEach(function(nome) {
      if (existSalas.indexOf(nome) >= 0) return;
      var id = nome.toUpperCase().replace(/\s+/g, '_');
      appendRow('salas', { ID_Sala:id, Nome:nome, Descricao:'', Ativo:'sim', Criado_Em:now }, 'Importação');
    });
    log.push('Salas: ' + payload.salas.length);
  }

  if (payload.maquinas && payload.maquinas.length) {
    var shMaq    = getSheet('maquinas');
    var existMaq = sheetToObjects(shMaq).map(function(r) { return r.Nome + '|' + r.Sala; });
    payload.maquinas.forEach(function(m) {
      if (existMaq.indexOf(m.nome + '|' + m.sala) >= 0) return;
      var id = (m.sala + '_' + m.nome).toUpperCase().replace(/\s+/g, '_');
      appendRow('maquinas', {
        ID_Maquina: id, Sala: m.sala, Nome: m.nome, Tag: m.tag || '',
        Criticidade: m.criticidade || 'Média',
        Periodicidade_Preventiva: m.periodicidade || 'Mensal',
        Descricao: '', Ativo: 'sim', Criado_Em: now
      }, 'Importação');
    });
    log.push('Máquinas: ' + payload.maquinas.length);
  }

  var shCfg    = getSheet('configuracoes');
  var existCfg = sheetToObjects(shCfg).map(function(r) { return r.Chave; });
  var cfgs = [
    ['horas_turno_1',        '10',            'Horas do 1º Turno'],
    ['horas_turno_2',        '10',            'Horas do 2º Turno'],
    ['horas_turno_3',        '10',            'Horas do 3º Turno'],
    ['meta_disponibilidade', '85',            'Meta Disponibilidade OEE (%)'],
    ['meta_performance',     '90',            'Meta Performance OEE (%)'],
    ['meta_qualidade',       '99',            'Meta Qualidade OEE (%)'],
    ['empresa',              'Muffato Foods', 'Nome da empresa'],
    ['unidade',              'Pato Branco - PR', 'Unidade']
  ];
  cfgs.forEach(function(cfg) {
    if (existCfg.indexOf(cfg[0]) >= 0) return;
    appendRow('configuracoes', { Chave:cfg[0], Valor:cfg[1], Descricao:cfg[2], Atualizado_Em:now }, 'Importação');
  });
  log.push('Configurações verificadas');

  Logger.log('Importação: ' + log.join(', '));
  return { ok: true, log: log };
}

function uploadFoto(numero, fileName, mimeType, base64) {
  try {
    if (typeof base64 !== 'string' || !base64.length) return { ok: false, code: 'VALIDATION', error: 'Arquivo vazio.' };
    if (base64.length > UPLOAD_MAX_B64) return { ok: false, code: 'VALIDATION', error: 'Arquivo grande demais (máx. ~10 MB).' };
    mimeType = String(mimeType || 'image/jpeg').toLowerCase();
    if (!/^(image\/(jpeg|jpg|png|webp|gif|heic|heif)|application\/pdf)$/.test(mimeType)) {
      return { ok: false, code: 'VALIDATION', error: 'Tipo de arquivo não permitido (só imagem ou PDF).' };
    }
    var ehPdf = (mimeType === 'application/pdf');
    if (ehPdf) {
      var cab;
      try { cab = Utilities.base64Decode(base64.substring(0, 8)); } catch (e) { cab = []; }
      if (String.fromCharCode(cab[0] & 255, cab[1] & 255, cab[2] & 255, cab[3] & 255) !== '%PDF') {
        return { ok: false, code: 'VALIDATION', error: 'Arquivo não é um PDF válido.' };
      }
    }
    numero   = String(numero || 'SEM_NUMERO').replace(/[^A-Za-z0-9_\-]/g, '_').substring(0, 60);
    fileName = String(fileName || (numero + (ehPdf ? '.pdf' : '.jpg'))).replace(/[\\\/:*?"<>|]/g, '_').substring(0, 100);
    if (ehPdf && !/\.pdf$/i.test(fileName)) fileName += '.pdf';
    var rootFolder    = DriveApp.getRootFolder();
    var sigmanFolders = rootFolder.getFoldersByName('sigman');
    var sigmanFolder  = sigmanFolders.hasNext()
      ? sigmanFolders.next()
      : rootFolder.createFolder('sigman');

    var subName    = numero || 'SEM_NUMERO';
    var subFolders = sigmanFolder.getFoldersByName(subName);
    var subFolder  = subFolders.hasNext()
      ? subFolders.next()
      : sigmanFolder.createFolder(subName);

    var decoded;
    try {
      decoded = Utilities.base64Decode(base64);
    } catch(e) {
      return { ok: false, error: 'Arquivo corrompido: ' + e.message };
    }

    var blob = Utilities.newBlob(decoded, mimeType || 'image/jpeg', fileName || (numero + '.jpg'));
    var file = subFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var fileId  = file.getId();
    var fileUrl = 'https://drive.google.com/file/d/' + fileId + '/view';
    Logger.log('Foto salva: ' + fileUrl);
    return { ok: true, fileId: fileId, fileUrl: fileUrl };
  } catch(e) {
    Logger.log('Erro uploadFoto: ' + e.toString());
    return { ok: false, error: e.toString() };
  }
}

function getOrCreateBackupFolder() {
  var root = DriveApp.getRootFolder();
  var it   = root.getFoldersByName('sigman_backups');
  return it.hasNext() ? it.next() : root.createFolder('sigman_backups');
}

function limparBackupsAntigos(pasta, manterDias) {
  var limite   = new Date(Date.now() - manterDias * 24 * 60 * 60 * 1000);
  var arquivos = pasta.getFiles();
  while (arquivos.hasNext()) {
    var f = arquivos.next();
    if (f.getDateCreated() < limite) f.setTrashed(true);
  }
}

function backupDiario() {
  try {
    var arquivoOriginal = DriveApp.getFileById(SHEET_ID);
    var pastaBackup     = getOrCreateBackupFolder();
    var nomeBackup = 'SIGMAN_backup_' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
    arquivoOriginal.makeCopy(nomeBackup, pastaBackup);
    limparBackupsAntigos(pastaBackup, 15);
    limparLogAntigo(90);
    Logger.log('✅ Backup criado: ' + nomeBackup);
  } catch(e) {
    Logger.log('❌ Erro no backup diário: ' + e.toString());
  }
}

function limparLogAntigo(dias) {
  dias = dias || 90;
  try {
    var sh = getSheet('LogFila');
    var data = sh.getDataRange().getValues();
    if (data.length < 2) { Logger.log('⏭ LogFila vazio, nada a limpar.'); return; }
    var limite = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
    var manter = [data[0]];
    var removidas = 0;
    for (var i = 1; i < data.length; i++) {
      var dh = new Date(data[i][0]);
      if (isNaN(dh.getTime()) || dh >= limite) {
        manter.push(data[i]);
      } else {
        removidas++;
      }
    }
    if (removidas > 0) {
      sh.clearContents();
      sh.getRange(1, 1, manter.length, manter[0].length).setValues(manter);
      formatHeader(sh, manter[0].length);
    }
    Logger.log('✅ limparLogAntigo — ' + removidas + ' linha(s) removida(s) (mais de ' + dias + ' dias).');
  } catch(e) {
    Logger.log('❌ Erro em limparLogAntigo: ' + e.toString());
  }
}

function criarTriggerBackup() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'backupDiario') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupDiario').timeBased().everyDays(1).atHour(3).create();
  Logger.log('✅ Trigger de backup diário criado (às 3h).');
}

// v24: gerador antigo de preventivas, agendador e leitura da planilha de planos antiga REMOVIDOS (vale o motor de PM / Planos de Manutenção).
function semAcento_(v) {
  return String(v === null || v === undefined ? '' : v)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Ativo: só é "inativo" quando o valor diz isso. Vazio = ativo.
function ativoSim_(v) {
  var s = semAcento_(v).toLowerCase();
  return ['nao', 'n', 'false', '0', 'inativo', 'desativado', 'off'].indexOf(s) < 0;
}

// Igual a jsonOut, mas recebe JSON já serializado (evita parse + stringify
// de novo quando o payload vem do cache).
function jsonOutRaw_(jsonStr) {
  return ContentService
    .createTextOutput(jsonStr)
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonOut(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}


// ═══════════════════════════════════════════════════════════════════════════
// PLANO DE MANUTENÇÃO (PM) — v16
// Tudo daqui para baixo é novo e independente do gerador antigo de preventivas.
// ═══════════════════════════════════════════════════════════════════════════

// ═══ PM-MOTOR:INICIO ═══ (cópia exata de pm-motor.js — não edite aqui; edite lá, rode node test.js e recopie)
/* SIGMAN PM - motor de vencimentos v3 (puro, sem I/O). Datas 'YYYY-MM-DD'. Sem fuso: aritmética em dias UTC.
   Este bloco é copiado TAL QUAL para o Code.gs (seção PM-MOTOR). Edite aqui, rode node test.js e recopie.
   plano.maquina deve ser o ID ÚNICO da máquina (ID_Maquina), nunca a Tag: tags repetem e fundiriam máquinas na cascata.
   v3: ciclos ENCAIXADOS (Q14 | M28 | T84 | S168 | A336, todos múltiplos de 28): toda data de frequência maior cai numa
       data das menores, então a cascata sempre junta inspeção e preventiva numa OS só (mesma primeira data-base).
       validar(plano) = regra única de cadastro (usada também na gravação da aba). pendentes(..., desde) ignora antes de 'desde'. */
var PMMotor = (function () {
  var CICLO = { Q: 14, M: 28, T: 84, S: 168, A: 336 };
  var TOL = { Q: 2, M: 5, T: 7, S: 14, A: 14 };
  var ORDEM = ['Q', 'M', 'T', 'S', 'A'];
  function ds(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }
  function sd(n) { return new Date(n * 864e5).toISOString().slice(0, 10); }
  function dataValida(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && sd(ds(s)) === s; }
  function vazio(v) { return v === null || v === undefined || v === ''; }
  function freqOk(f) { return typeof f === 'string' && Object.prototype.hasOwnProperty.call(CICLO, f); } // v18.1: 'constructor', '__proto__' etc. não são frequência
  function maior(a, b) { return ORDEM.indexOf(a) >= ORDEM.indexOf(b) ? a : b; }

  /* Números do plano (ciclo e tolerância) já normalizados, ou null se inválidos. */
  function numeros(plano) {
    if (!plano || !freqOk(plano.freq)) return null;
    var c = vazio(plano.ciclo) ? CICLO[plano.freq] : Number(plano.ciclo);
    var t = vazio(plano.tol) ? TOL[plano.freq] : Number(plano.tol);
    if (!isFinite(c) || c < 1 || Math.floor(c) !== c) return null; /* ciclo 0 ou inválido travaria o laço */
    if (!isFinite(t) || t < 0 || Math.floor(t) !== t) return null;
    return { c: c, t: t };
  }

  /* Regra única de cadastro. Devolve '' se o plano é válido, senão a mensagem de erro.
     Mais rígida que 'ocorrencias': ciclo próprio tem de ser múltiplo de 7 (mesmo dia da semana) e tolerância até 60. */
  function validar(plano) {
    if (!plano || !freqOk(plano.freq)) return 'Frequência inválida (use Q, M, T, S ou A).';
    if (!dataValida(plano.primeira)) return 'Primeira data inválida (use AAAA-MM-DD, data real).';
    var n = numeros(plano);
    if (!n) return 'Ciclo ou tolerância inválidos (números inteiros, ciclo ≥ 1, tolerância ≥ 0).';
    if (n.c % 7 !== 0) return 'Ciclo precisa ser múltiplo de 7 dias (mesmo dia da semana em todo ciclo).';
    if (n.t > 60) return 'Tolerância acima de 60 dias.';
    return '';
  }

  /* Ocorrências de UM plano até 'ate' (inclusive), a partir de plano.primeira, em grade fixa (primeira + n*ciclo). */
  function ocorrencias(plano, ate) {
    if (!plano.ativo || !dataValida(plano.primeira) || !dataValida(ate)) return [];
    var n = numeros(plano);
    if (!n) return [];
    var out = [], d = ds(plano.primeira), fim = ds(ate);
    for (; d <= fim; d += n.c) out.push({ plano: plano.id, maquina: plano.maquina, freq: plano.freq, venc: sd(d), tolAte: sd(d + n.t) });
    return out;
  }

  /* Junta ocorrências da mesma máquina na mesma data: 1 OS, frequência mais alta (cascata). Chave idempotente máquina|data. */
  function gerar(planos, ate) {
    var mapa = {};
    planos.forEach(function (p) {
      ocorrencias(p, ate).forEach(function (o) {
        var k = o.maquina + '|' + o.venc, x = mapa[k];
        if (!x) mapa[k] = { chave: k, maquina: o.maquina, venc: o.venc, tolAte: o.tolAte, freq: o.freq, planos: [o.plano] };
        else {
          x.freq = maior(x.freq, o.freq); x.planos.push(o.plano);
          if (o.tolAte > x.tolAte) x.tolAte = o.tolAte; /* tolerância do maior serviço */
        }
      });
    });
    return Object.keys(mapa).sort().map(function (k) { return mapa[k]; });
  }

  /* Situação de uma OS frente a 'hoje' e às chaves já executadas. */
  function situacao(os, hoje, feitas) {
    if (feitas && feitas[os.chave]) return 'feita';
    if (os.venc > hoje) return 'a_vencer';
    return hoje <= os.tolAte ? 'vencida' : 'atrasada';
  }

  /* Pendentes: ocorrências de 'desde' (opcional) até hoje+antecedência e não feitas. Atrasadas antigas NÃO se acumulam:
     se há ocorrência posterior da mesma máquina, já vencida, de frequência igual ou maior (pendente OU já feita),
     a anterior atrasada é marcada 'absorvida' (a mais alta cobre). */
  function pendentes(planos, hoje, feitas, antecedencia, desde) {
    var ate = sd(ds(hoje) + (antecedencia || 0));
    var todas = gerar(planos, ate).filter(function (o) { return !dataValida(desde) || o.venc >= desde; });
    var porMaq = {};
    todas.forEach(function (o) { (porMaq[o.maquina] = porMaq[o.maquina] || []).push(o); });
    return todas.filter(function (o) { return !(feitas && feitas[o.chave]); }).map(function (o) {
      var s = situacao(o, hoje, feitas);
      var absorvida = s === 'atrasada' && porMaq[o.maquina].some(function (p) {
        return p.venc > o.venc && p.venc <= hoje && ORDEM.indexOf(p.freq) >= ORDEM.indexOf(o.freq);
      });
      return Object.assign({}, o, { situacao: absorvida ? 'absorvida' : s });
    });
  }

  /* Indicador: % no prazo = feitas até tolAte / execuções cujo prazo já fechou.
     execs: [{tolAte, feitaEm}]. Com 'hoje', o que não foi feito e ainda está dentro da tolerância não entra na conta.
     Sem 'hoje', todas as execuções contam. */
  function noPrazo(execs, hoje) {
    var base = hoje ? execs.filter(function (e) { return e.feitaEm || e.tolAte < hoje; }) : execs;
    if (!base.length) return null;
    var ok = base.filter(function (e) { return e.feitaEm && e.feitaEm <= e.tolAte; }).length;
    return Math.round(100 * ok / base.length);
  }

  /* Dia da semana de uma data 'YYYY-MM-DD' (0 = domingo). */
  function diaSemana(s) { return new Date(ds(s) * 864e5).getUTCDay(); }

  return { CICLO: CICLO, TOL: TOL, dataValida: dataValida, validar: validar, diaSemana: diaSemana, ocorrencias: ocorrencias, gerar: gerar, situacao: situacao, pendentes: pendentes, noPrazo: noPrazo };
})();
// ═══ PM-MOTOR:FIM ═══

var PM_TZ = 'America/Sao_Paulo';
var PM_MAX_ITENS = 1000;

// ═══ PM-CALC:INICIO ═══ (puro: recebe linhas já lidas e devolve o resultado; testável fora do Apps Script)
function pmPrevisaoCalc_(planosRows, maquinasRows, execRows, hoje, antecedencia, desde) {
  var avisos = [], maq = {}, planos = [], vistos = {};
  maquinasRows.forEach(function(m) { maq[String(m.ID_Maquina).trim()] = m; });

  planosRows.forEach(function(r) {
    var p = {
      id: String(r.ID_Plano === undefined ? '' : r.ID_Plano).trim(),
      maquina: String(r.ID_Maquina === undefined ? '' : r.ID_Maquina).trim(),
      freq: String(r.Freq === undefined ? '' : r.Freq).trim().toUpperCase(),
      primeira: String(r.Primeira === undefined ? '' : r.Primeira).trim(),
      ciclo: r.Ciclo_Dias, tol: r.Tol_Dias, ativo: ativoSim_(r.Ativo)
    };
    if (!p.id && !p.maquina) return; // linha em branco
    if (!p.ativo) return;
    var m = maq[p.maquina];
    if (!m) { avisos.push({ tipo: 'plano_sem_maquina', plano: p.id, detalhe: 'ID_Maquina "' + p.maquina + '" não existe em Maquinas.' }); return; }
    if (!ativoSim_(m.Ativo)) { avisos.push({ tipo: 'maquina_inativa', plano: p.id, detalhe: 'Máquina inativa: plano ignorado.' }); return; }
    var erro = PMMotor.validar(p);
    if (erro) { avisos.push({ tipo: 'plano_invalido', plano: p.id, detalhe: erro }); return; }
    var dk = p.maquina + '|' + p.freq;
    if (vistos[dk]) { avisos.push({ tipo: 'plano_duplicado', plano: p.id, detalhe: 'Mesma máquina e frequência do plano ' + vistos[dk] + ': este foi ignorado.' }); return; }
    vistos[dk] = p.id;
    var dow = PMMotor.diaSemana(p.primeira);
    if (dow === 0 || dow === 6) avisos.push({ tipo: 'primeira_fim_de_semana', plano: p.id, detalhe: 'Primeira data cai em fim de semana: todas as OS desta grade cairão nele.' });
    planos.push(p);
  });

  // Tag repetida entre máquinas diferentes que têm plano (a chave usa ID_Maquina, então não funde; só avisa).
  var tags = {};
  Object.keys(vistos).forEach(function(dk) {
    var id = dk.split('|')[0], m = maq[id], tg = m ? String(m.Tag || '').trim() : '';
    if (!tg) return;
    (tags[tg] = tags[tg] || {})[id] = 1;
  });
  Object.keys(tags).forEach(function(tg) {
    var ids = Object.keys(tags[tg]);
    if (ids.length > 1) avisos.push({ tipo: 'tag_duplicada', plano: '', detalhe: 'Tag "' + tg + '" em ' + ids.length + ' máquinas (' + ids.join(', ') + '). O sistema usa ID_Maquina, mas corrija a Tag.' });
  });

  var feitas = {};
  execRows.forEach(function(e) {
    var k = String(e.Chave === undefined ? '' : e.Chave).trim();
    var f = String(e.Feita_Em === undefined ? '' : e.Feita_Em).trim();
    if (k && f) feitas[k] = f;
  });

  var lista = PMMotor.pendentes(planos, hoje, feitas, antecedencia, desde);
  var ordemSit = { atrasada: 0, vencida: 1, a_vencer: 2, absorvida: 3 };
  lista.sort(function(a, b) {
    return (ordemSit[a.situacao] - ordemSit[b.situacao]) || (a.venc < b.venc ? -1 : a.venc > b.venc ? 1 : 0) || (a.maquina < b.maquina ? -1 : 1);
  });
  var resumo = { atrasada: 0, vencida: 0, a_vencer: 0, absorvida: 0 };
  lista.forEach(function(o) { resumo[o.situacao]++; });
  var itens = lista.slice(0, PM_MAX_ITENS).map(function(o) {
    var m = maq[o.maquina] || {};
    return { chave: o.chave, maquina_id: o.maquina, maquina: m.Nome || '', tag: m.Tag || '', sala: m.Sala || '',
             freq: o.freq, venc: o.venc, tolAte: o.tolAte, planos: o.planos, situacao: o.situacao };
  });
  return { ok: true, hoje: hoje, antecedencia: antecedencia, desde: desde || '', planosAtivos: planos.length,
           total: lista.length, truncado: lista.length > PM_MAX_ITENS, resumo: resumo, itens: itens, avisos: avisos };
}
// ═══ PM-CALC:FIM ═══

function pmHoje_() { return Utilities.formatDate(new Date(), PM_TZ, 'yyyy-MM-dd'); }

// GET pmPrevisao. Só lê (3 abas). antecedencia: dias à frente (0 a 60, padrão 7). desde: AAAA-MM-DD opcional.
function pmPrevisao_(antecedencia, desde) {
  var a = parseInt(antecedencia, 10);
  if (isNaN(a) || a < 0) a = 7;
  if (a > 60) a = 60;
  var d = PMMotor.dataValida(String(desde || '')) ? String(desde) : '';
  return pmPrevisaoCalc_(
    sheetToObjects(getSheet('planosPM')),
    sheetToObjects(getSheet('maquinas')),
    sheetToObjects(getSheet('execItens')),
    pmHoje_(), a, d
  );
}

// Validação de gravação em PlanosPM (chamada por validarObrigatorios). Frequência exata (Q/M/T/S/A, maiúscula).
// Em update só vale o que veio no objeto; campo ausente não é revalidado.
function pmValidarPlanoRow_(r, isUpdate) {
  var p = {
    freq: r.Freq !== undefined ? String(r.Freq).trim() : 'Q',
    primeira: r.Primeira !== undefined ? String(r.Primeira).trim() : '2000-01-03',
    ciclo: r.Ciclo_Dias, tol: r.Tol_Dias
  };
  var erro = PMMotor.validar(p);
  if (erro) return erro;
  if (r.ID_Maquina !== undefined && !pmMaquinaExiste_(r.ID_Maquina)) {
    return 'ID_Maquina não existe em Maquinas: ' + r.ID_Maquina;
  }
  return null;
}

// Validação de gravação em ModelosItens. Freq exata (Q/M/T/S/A, maiúscula; regex, não lookup em objeto).
// Recusa gravar se a aba ainda não tem a coluna Freq (senão appendRow descartaria Freq sem avisar).
function pmValidarItemRow_(r, isUpdate) {
  if (r.Freq !== undefined || !isUpdate) {
    if (!/^[QMTSA]$/.test(String(r.Freq === undefined ? '' : r.Freq))) return 'Frequência inválida (use Q, M, T, S ou A).';
    var sh = getSheet('modelosItens');
    var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    var falta = ['Freq', 'Status', 'Freq_Origem', 'Aprovado_Por', 'Aprovado_Em', 'Sistema', 'Obs_PCM', 'Seguranca_EPI'].filter(function(c) { return h.indexOf(c) < 0; });
    if (falta.length) return 'A aba ModelosItens ainda não tem a(s) coluna(s) ' + falta.join(', ') + '. Rode pmCriarAbas() no editor.';
  }
  return null;
}

// Garante que as colunas do SCHEMAS existam no cabeçalho. Só ACRESCENTA no fim o que faltar;
// nunca remove nem reordena (dados já gravados ficam onde estão).
function pmGarantirColunas_(key) {
  var sh = getSheet(key), nome = SHEET_NAMES[key], cols = SCHEMAS[nome];
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var falta = cols.filter(function(c) { return h.indexOf(c) < 0; });
  if (!falta.length) return 0;
  sh.getRange(1, h.length + 1, 1, falta.length).setValues([falta]);
  formatHeader(sh, h.length + falta.length);
  Logger.log('➕ ' + nome + ': coluna(s) acrescentada(s): ' + falta.join(', '));
  return falta.length;
}

function pmMaquinaExiste_(id) {
  var dados = getSheet('maquinas').getDataRange().getValues();
  var idx = dados[0].indexOf('ID_Maquina');
  if (idx < 0) return false;
  var alvo = String(id).trim();
  for (var i = 1; i < dados.length; i++) {
    if (String(dados[i][idx]).trim() === alvo) return true;
  }
  return false;
}

// Rodar UMA vez no editor (pode repetir sem problema): cria as 3 abas com cabeçalho, deixa as colunas de
// data como TEXTO (evita a planilha converter 2026-10-26 em data e deslocar 1 dia por fuso) e põe listas
// suspensas em Freq, Ativo e Resultado.
function pmCriarAbas() {
  // Garante primeiro as colunas (acrescenta só o que falta, no fim) e depois formata: texto nas datas e listas suspensas.
  ['ordens', 'planejadas', 'solicitacoes', 'planosPM', 'modelosItens', 'execItens', 'inspecoes', 'inspecaoItens'].forEach(pmGarantirColunas_);
  var txt = { planosPM: ['Primeira'], execItens: ['Venc', 'Tol_Ate', 'Feita_Em'], modelosItens: ['Aprovado_Em'],
              planejadas: ['Impressa_Em'], solicitacoes: ['Impressa_Em'], inspecoes: ['ID_Inspecao', 'Data', 'Hora', 'Criado_Em'] };
  Object.keys(txt).forEach(function(k) {
    var sh = getSheet(k), h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    txt[k].forEach(function(c) {
      var i = h.indexOf(c);
      if (i >= 0) sh.getRange(2, i + 1, 2000, 1).setNumberFormat('@');
    });
  });
  var listas = [
    ['planosPM', 'Freq', ['Q', 'M', 'T', 'S', 'A']],
    ['planosPM', 'Ativo', ['Sim', 'Nao']],
    ['modelosItens', 'Ativo', ['Sim', 'Nao']],
    ['inspecaoItens', 'Ativo', ['Sim', 'Nao']],
    ['modelosItens', 'Disciplina', ['Mecanico', 'Eletrico']],
    ['modelosItens', 'Freq', ['Q', 'M', 'T', 'S', 'A']],
    ['modelosItens', 'Status', PM_STATUS_ITEM],
    ['modelosItens', 'Freq_Origem', PM_FREQ_ORIGENS],
    ['execItens', 'Resultado', ['OK', 'CORRIGI', 'CORRETIVA', 'PARAR', 'NA']]
  ];
  listas.forEach(function(l) {
    var sh = getSheet(l[0]), h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], i = h.indexOf(l[1]);
    if (i < 0) return;
    var regra = SpreadsheetApp.newDataValidation().requireValueInList(l[2], true).setAllowInvalid(false).build();
    sh.getRange(2, i + 1, 2000, 1).setDataValidation(regra);
  });
  Logger.log('✅ Colunas, formatos e listas conferidos (Ordens, Planejadas, Solicitações, PlanosPM, ModelosItens, ExecucaoItens, Inspeções, InspecaoItens).');
}

// ── TESTE NO EDITOR (só lê; não precisa implantar nada) ─────────────────────────────────────────────────
// pmPrevisaoTeste mostra no Registro de execução o que o motor geraria hoje, com os planos que existirem em PlanosPM.

function pmSomaDias_(s, n) {
  var p = s.split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 864e5).toISOString().slice(0, 10);
}

// Mostra no Registro de execução o que o motor geraria hoje (7 dias à frente). Só lê.
function pmPrevisaoTeste() {
  var r = pmPrevisao_(7, '');
  Logger.log('Hoje ' + r.hoje + ' | planos ativos ' + r.planosAtivos + ' | OS previstas ' + r.total +
             ' | atrasada ' + r.resumo.atrasada + ', vencida ' + r.resumo.vencida +
             ', a vencer ' + r.resumo.a_vencer + ', absorvida ' + r.resumo.absorvida);
  r.itens.forEach(function(o) {
    Logger.log(o.situacao.toUpperCase() + ' | ' + o.venc + ' (tol. até ' + o.tolAte + ') | ' + o.freq +
               ' | ' + o.maquina + ' [' + o.maquina_id + '] ' + o.sala + ' | planos: ' + o.planos.join(', '));
  });
  r.avisos.forEach(function(a) { Logger.log('AVISO ' + a.tipo + ' ' + a.plano + ': ' + a.detalhe); });
  if (!r.itens.length && !r.avisos.length) Logger.log('Nada previsto. Cadastre planos em PlanosPM.');
}

// ═════════════════════════════════════════════════════════════════
// v18 — BAIXA NO SERVIDOR, FOLHA IMPRESSA, CHECKLIST DO PM E IMPORTADOR
// ═════════════════════════════════════════════════════════════════

// true = a baixa (Status Concluída/Executada) só entra pela action concluirOS. O 'update' genérico
// que tente concluir planejada/solicitação é recusado. Troque para false só em emergência.
var BLOQUEAR_BAIXA_GENERICA = true;
var PM_PRAZO_CORRETIVA_DIAS = 7;   // prazo da corretiva aberta por item CORRETIVA (PARAR vence hoje)
var CAMPOS_BAIXA_PROTEGIDOS = ['Baixado_Por', 'Impressa_Em', 'Impressa_Por', 'Concluido_Em'];

function vErro_(msg, code) { return { ok: false, code: code || 'VALIDATION', error: msg }; }
function normLower_(v) { return semAcento_(v).toLowerCase(); }
function ehConcluida_(st) { var s = normLower_(st); return s === 'concluida' || s === 'executada'; }
function agoraTxt_() { return Utilities.formatDate(new Date(), PM_TZ, 'yyyy-MM-dd HH:mm'); }
function minutosHora_(hhmm) { var p = String(hhmm).split(':'); return (+p[0]) * 60 + (+p[1]); }

// Cabeçalho de uma aba + índice por nome. falta = colunas pedidas que a aba ainda não tem.
function cabecalho_(sh, exigidas) {
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var falta = (exigidas || []).filter(function(c) { return h.indexOf(c) < 0; });
  return { h: h, falta: falta };
}
function erroMigracao_(falta, aba) {
  return vErro_('A aba ' + aba + ' ainda não tem a(s) coluna(s) ' + falta.join(', ') + '. Rode pmCriarAbas() no editor do Apps Script.', 'MIGRACAO');
}

// Manutentor válido = usuário ATIVO de perfil administração ou manutenção. Devolve o Nome como está no cadastro.
function manutentorCanonico_(nome) {
  var alvo = normLower_(nome).replace(/\s+/g, ' ');
  if (!alvo) return '';
  var us = sheetToObjects(getSheet('usuarios'));
  for (var i = 0; i < us.length; i++) {
    var n = normLower_(us[i].Nome).replace(/\s+/g, ' ');
    if (n === alvo && ativoSim_(us[i].Ativo) && (perfilNorm_(us[i].Tipo_Acesso) === P_ADM || perfilNorm_(us[i].Tipo_Acesso) === P_MAN)) {
      return String(us[i].Nome).trim();
    }
  }
  return '';
}

function origemBaixa_(tipo, numero) {
  if (tipo === 'plan' && /^PL-\d{1,8}$/.test(numero)) return { key: 'planejadas', idCol: 'PL_Numero' };
  if (tipo === 'sol' && /^SOL-\d{1,8}$/.test(numero)) return { key: 'solicitacoes', idCol: 'SOL_Numero' };
  return null;
}

// Valida e normaliza os dados da baixa. Puro (sem planilha), testável. Devolve {erro} ou {v}.
function baixaValidar_(d, hoje) {
  var manut = String(d.manutentor === undefined ? '' : d.manutentor).trim();
  var desc  = String(d.desc === undefined ? '' : d.desc).trim();
  if (!manut || !desc) return { erro: vErro_('Preencha o manutentor e a descrição do serviço executado.') };
  if (desc.length > 2000) return { erro: vErro_('Descrição do serviço longa demais (máx. 2000 caracteres).') };
  var data = String(d.data === undefined || d.data === '' ? hoje : d.data).trim();
  if (!PMMotor.dataValida(data)) return { erro: vErro_('Data de execução inválida.') };
  if (data > hoje) return { erro: vErro_('A data de execução não pode ser futura.') };
  var ini = String(d.ini || '').trim(), fim = String(d.fim || '').trim();
  var reHora = /^([01]\d|2[0-3]):[0-5]\d$/;
  if ((ini && !reHora.test(ini)) || (fim && !reHora.test(fim))) return { erro: vErro_('Hora inválida (use HH:MM).') };
  if (!!ini !== !!fim) return { erro: vErro_('Informe a hora de início e a de fim, ou nenhuma das duas.') };
  var parada = (d.parada === undefined || d.parada === '' || d.parada === null) ? 0 : Number(d.parada);
  if (!isFinite(parada) || parada < 0 || Math.floor(parada) !== parada) return { erro: vErro_('Tempo de parada inválido.') };
  var dur = 0;
  if (ini && fim) {
    dur = minutosHora_(fim) - minutosHora_(ini);
    if (dur < 0) {
      if (d.viradaMeiaNoite !== true) return { erro: vErro_('Hora fim menor que o início: confirme que o serviço virou a meia-noite.', 'MEIA_NOITE') };
      dur += 1440;
    }
    var semParada = (d.semParada === true && PM_CONCLUINDO_ !== ''); // preventiva (checklist) não para a máquina nem entra no OEE
    if (semParada) parada = 0; else if (!parada) parada = dur;
    if (parada > dur) return { erro: vErro_('Tempo de parada (' + parada + ' min) maior que a duração (' + dur + ' min).') };
  } else if (parada > 1440) {
    return { erro: vErro_('Tempo de parada acima de 24 h sem horários informados.') };
  }
  var fotos = [];
  if (d.fotos !== undefined && d.fotos !== null) {
    if (!Array.isArray(d.fotos) || d.fotos.length > 10) return { erro: vErro_('Lista de fotos inválida (máx. 10).') };
    for (var i = 0; i < d.fotos.length; i++) {
      var f = String(d.fotos[i] || '');
      if (!/^https:\/\//.test(f) || f.length > 500) return { erro: vErro_('Endereço de foto inválido.') };
      fotos.push(f);
    }
  }
  return { v: { manut: manut, desc: desc, data: data, ini: ini, fim: fim, dur: dur, parada: parada, fotos: fotos } };
}

function linhaOS_(linha, v, tipo, numero, usuario, agora, acao) {
  return {
    Data: v.data, Sala: linha.Sala, Maquina: linha.Maquina, Tag_Maquina: linha.Tag_Maquina || '', Tipo: linha.Tipo,
    Prioridade: linha.Prioridade, Manutentor: v.manut, Hora_Inicio: v.ini, Hora_Fim: v.fim, Duracao_Min: v.dur,
    Tempo_Parada_Min: v.parada, Problema: linha.Descricao_Planejada || linha.Descricao || '', Acao_Executada: acao,
    Foto_URL: v.fotos[0] || '', Fotos: JSON.stringify(v.fotos), Origem: tipo, OS_Origem_Ref: numero,
    Criado_Em: agora, Baixado_Por: usuario
  };
}

// POST concluirOS — a ÚNICA porta para concluir O.S. planejada ou solicitação.
// Tudo sob um lock: confere a origem, gera o número da OS no servidor, grava a OS em Ordens_Executadas
// e fecha a origem. Quem executou (Manutentor) fica separado de quem deu a baixa (Baixado_Por = sessão).
function concluirOS(sess, d) {
  var usuario = sess ? sess.nome : String(d.usuario || '');
  var tipo = String(d.tipo || ''), numero = String(d.numero || '').trim();
  var org = origemBaixa_(tipo, numero);
  if (!org) return vErro_('Tipo ou número da O.S. inválido.');
  var chk = baixaValidar_(d, pmHoje_());
  if (chk.erro) return chk.erro;
  var v = chk.v;
  var canon = manutentorCanonico_(v.manut);
  if (!canon) return vErro_('Manutentor inválido: escolha um usuário ativo de Manutenção ou Administração.');
  v.manut = canon;

  var res = comLock(function() {
    var sh = getSheet(org.key), nomeAba = SHEET_NAMES[org.key];
    var exigidas = ['Status', 'Manutentor_Exec', 'Data_Execucao', 'Servico_Executado', 'Concluido_Em', 'Baixado_Por'];
    if (tipo === 'plan') exigidas = exigidas.concat(['Hora_Inicio', 'Hora_Fim', 'Duracao_Min']);
    var c1 = cabecalho_(sh, exigidas.concat([org.idCol]));
    if (c1.falta.length) return erroMigracao_(c1.falta, nomeAba);
    var shO = getSheet('ordens');
    var c2 = cabecalho_(shO, ['OS_Numero', 'OS_Origem_Ref', 'Baixado_Por', 'Criado_Em']);
    if (c2.falta.length) return erroMigracao_(c2.falta, SHEET_NAMES.ordens);

    var dados = sh.getDataRange().getValues(), h = dados[0], idx = h.indexOf(org.idCol), li = -1;
    for (var i = 1; i < dados.length; i++) { if (String(dados[i][idx]).trim() === numero) { li = i; break; } }
    if (li < 0) return vErro_('Não encontrada: ' + numero, 'NOTFOUND');
    var linha = {}; h.forEach(function(c, j) { linha[c] = dados[li][j]; });
    // v25: O.S. de plano de manutenção só conclui pelo checklist (pmGravarChecklist ajusta PM_CONCLUINDO_ por dentro do servidor).
    var pmCh = String(linha.PM_Chave === undefined ? '' : linha.PM_Chave).trim();
    if (tipo === 'plan' && pmCh && PM_CONCLUINDO_ !== pmCh && !ehConcluida_(linha.Status)) {
      return vErro_('Esta O.S. é de um plano de manutenção: abra o plano e finalize o checklist.', 'PM_CHECKLIST');
    }

    // O.S. já gravada para esta origem (conclusão anterior, ou sobra de uma gravação interrompida)
    var oc = shO.getDataRange().getValues(), oh = oc[0], iRef = oh.indexOf('OS_Origem_Ref'), iNum = oh.indexOf('OS_Numero');
    var iBx = oh.indexOf('Baixado_Por'), iCr = oh.indexOf('Criado_Em'), osExist = null;
    for (var k = 1; k < oc.length; k++) {
      if (String(oc[k][iRef]).trim() === numero) { osExist = { numero: String(oc[k][iNum]), por: String(oc[k][iBx]), criado: String(oc[k][iCr]) }; break; }
    }
    if (ehConcluida_(linha.Status)) {
      // Reenvio da MESMA baixa (fila offline, resposta perdida), mesmo horas depois: mesmo usuário, manutentor e texto = sucesso.
      var mesma = osExist && String(linha.Baixado_Por).trim() === usuario && String(linha.Manutentor_Exec).trim() === v.manut &&
                  String(linha.Servico_Executado).trim() === v.desc;
      if (mesma) return { ok: true, duplicataEvitada: true, numero: osExist.numero };
      // Reenvio vindo da FILA OFFLINE de outra pessoa que também executou: o trabalho real não se perde.
      // Vira uma OS COMPLEMENTAR (número novo, mesma origem). A origem fica como o primeiro a concluir deixou.
      if (d.offline === true) {
        var iAc = oh.indexOf('Acao_Executada'), iMn = oh.indexOf('Manutentor');
        for (var q = 1; q < oc.length; q++) {
          var ac = String(oc[q][iAc]);
          if (String(oc[q][iRef]).trim() === numero && String(oc[q][iBx]).trim() === usuario && String(oc[q][iMn]).trim() === v.manut &&
              ac.indexOf('[Complementar') === 0 && ac.slice(-v.desc.length) === v.desc) {
            return { ok: true, duplicataEvitada: true, complementar: true, numero: String(oc[q][iNum]) }; // reenvio repetido
          }
        }
        var quem = String(linha.Baixado_Por || linha.Manutentor_Exec || '').trim() || 'outra pessoa';
        var agoraC = new Date().toISOString();
        var rc = appendComNumero_('ordens', 'OS_Numero', 'OS-', linhaOS_(linha, v, tipo, numero, usuario, agoraC,
                   '[Complementar à ' + numero + ', já concluída antes por ' + quem + '] ' + v.desc));
        if (!rc.ok) return vErro_(rc.error || 'Falha ao gravar a O.S. complementar.');
        return { ok: true, complementar: true, numero: rc.numero, origem: numero, concluidaPor: quem, concluidoEm: agoraC,
                 baixadoPor: usuario, manutentor: v.manut, durMin: v.dur, paradaMin: v.parada, data: v.data };
      }
      return { ok: false, code: 'JA_CONCLUIDA', error: 'Esta O.S. já foi concluída' + (osExist ? ' (' + osExist.numero + (osExist.por ? ' por ' + osExist.por : '') + ')' : '') + '. Atualize a tela.', numero: osExist ? osExist.numero : '' };
    }

    var agora = new Date().toISOString(), osNum;
    if (osExist) {
      osNum = osExist.numero; // sobra de gravação interrompida: reaproveita, não duplica
    } else {
      var row = linhaOS_(linha, v, tipo, numero, usuario, agora, v.desc);
      var r = appendComNumero_('ordens', 'OS_Numero', 'OS-', row);
      if (!r.ok) return vErro_(r.error || 'Falha ao gravar a O.S.');
      osNum = r.numero;
    }
    var novo = { Status: 'Concluída', Manutentor_Exec: v.manut, Data_Execucao: v.data, Servico_Executado: v.desc,
                 Concluido_Em: agora, Baixado_Por: usuario };
    if (tipo === 'plan') { novo.Hora_Inicio = v.ini; novo.Hora_Fim = v.fim; novo.Duracao_Min = v.dur; }
    if (h.indexOf('Fotos') >= 0 && v.fotos.length) novo.Fotos = JSON.stringify(v.fotos);
    var out = h.map(function(c, j) { return novo[c] !== undefined ? novo[c] : dados[li][j]; });
    sh.getRange(li + 1, 1, 1, h.length).setValues([out]);
    return { ok: true, numero: osNum, concluidoEm: agora, baixadoPor: usuario, manutentor: v.manut,
             durMin: v.dur, paradaMin: v.parada, data: v.data };
  });
  logGravacao(usuario, 'concluirOS', org.key, numero, res.ok ? 'sucesso' : 'falha', res.error || res.numero || '');
  return res;
}

// POST marcarImpressa — registra que a folha em branco da O.S. aberta foi impressa (quem e quando).
// Não conclui nada. Recusa O.S. já concluída. Reimprimir atualiza a marca.
function marcarImpressa(sess, d) {
  var usuario = sess ? sess.nome : String(d.usuario || '');
  var numero = String(d.numero || '').trim();
  var org = origemBaixa_(String(d.tipo || ''), numero);
  if (!org) return vErro_('Tipo ou número da O.S. inválido.');
  var res = comLock(function() {
    var sh = getSheet(org.key);
    var c = cabecalho_(sh, [org.idCol, 'Status', 'Impressa_Em', 'Impressa_Por']);
    if (c.falta.length) return erroMigracao_(c.falta, SHEET_NAMES[org.key]);
    var dados = sh.getDataRange().getValues(), h = dados[0], idx = h.indexOf(org.idCol);
    for (var i = 1; i < dados.length; i++) {
      if (String(dados[i][idx]).trim() !== numero) continue;
      if (ehConcluida_(dados[i][h.indexOf('Status')])) return vErro_('Esta O.S. já está concluída.', 'JA_CONCLUIDA');
      var quando = agoraTxt_(), cE = h.indexOf('Impressa_Em') + 1, cP = h.indexOf('Impressa_Por') + 1;
      sh.getRange(i + 1, cE).setNumberFormat('@').setValue(quando);
      sh.getRange(i + 1, cP).setValue(usuario);
      return { ok: true, impressaEm: quando, impressaPor: usuario };
    }
    return vErro_('Não encontrada: ' + numero, 'NOTFOUND');
  });
  logGravacao(usuario, 'marcarImpressa', org.key, numero, res.ok ? 'sucesso' : 'falha', res.error || '');
  return res;
}

// v18.1: lote genérico NÃO valida campos nem aplica guardas (appendRow sim). Só inspeções usam lote.
var APPEND_BATCH_PERMITIDO = ['inspecoes'];

// v18.1: append genérico em Ordens_Executadas = só abertura direta de O.S. A baixa de planejada/solicitação é
// SÓ por concluirOS. Impede o cliente de fabricar O.S. "executada" apontando para uma origem. Baixado_Por = sessão.
function guardaAppendOrdens_(row, usuario) {
  if (!row || typeof row !== 'object') return { ok: false, code: 'VALIDATION', error: 'Linha inválida.' };
  var origem = String(row.Origem === undefined || row.Origem === null ? '' : row.Origem).trim();
  var ref = String(row.OS_Origem_Ref === undefined || row.OS_Origem_Ref === null ? '' : row.OS_Origem_Ref).trim();
  if ((origem !== '' && origem !== 'direta') || ref !== '') {
    return negar_('Para concluir planejada ou solicitação use o botão Concluir (a baixa é feita pelo servidor).');
  }
  row.Baixado_Por = usuario;
  return null;
}

// Guarda do 'update' genérico: não deixa concluir planejada/solicitação por fora de concluirOS,
// nem mexer nos campos de auditoria. Editar O.S. que JÁ está concluída (correção de admin) continua valendo.
function guardaUpdateGenerico_(sheet, id, idCol, row) {
  if (!row || typeof row !== 'object') return null;
  var ehOrigem = (sheet === 'planejadas' || sheet === 'solicitacoes');
  if (sheet === 'ordens' && own_(row, 'Baixado_Por')) return negar_('Campo Baixado_Por é gravado só pelo servidor.');
  if (!ehOrigem) return null;
  for (var i = 0; i < CAMPOS_BAIXA_PROTEGIDOS.length; i++) {
    if (own_(row, CAMPOS_BAIXA_PROTEGIDOS[i])) return negar_('Campo ' + CAMPOS_BAIXA_PROTEGIDOS[i] + ' é gravado só pelo servidor.');
  }
  if (BLOQUEAR_BAIXA_GENERICA && own_(row, 'Status') && ehConcluida_(row.Status)) {
    var sh = getSheet(sheet), dados = sh.getDataRange().getValues(), h = dados[0];
    var iId = h.indexOf(idCol), iSt = h.indexOf('Status');
    for (var j = 1; j < dados.length; j++) {
      if (String(dados[j][iId]) === String(id)) {
        if (ehConcluida_(dados[j][iSt])) return null; // já concluída: edição de correção
        break;
      }
    }
    return negar_('Para concluir use o botão Concluir (a baixa é feita pelo servidor).');
  }
  return null;
}

// ═════════════════════════════════════════════════════════════════
// v19 — GATILHO DE APROVAÇÃO DOS ITENS DO CHECKLIST (Rascunho → Em revisao → Aprovado)
// ═════════════════════════════════════════════════════════════════
var PM_STATUS_ITEM = ['Rascunho', 'Em revisao', 'Aprovado'];
var PM_FREQ_ORIGENS = ['Manual', 'PCM', 'Sugerida'];
// Além da Administração, aprova quem é de Manutenção E tem Cargo exatamente igual a um destes (sem acento/caixa/espaços).
var PM_CARGOS_APROVADORES = ['pcm'];
// Só o servidor grava estes campos. Conteúdo = mudar qualquer um deles em item já enviado/aprovado invalida a aprovação.
var PM_CAMPOS_ITEM_SERVIDOR = ['Status', 'Freq_Origem', 'Aprovado_Por', 'Aprovado_Em'];
var PM_CAMPOS_ITEM_CONTEUDO = ['Modelo', 'Disciplina', 'Descricao', 'Freq', 'Seguranca_EPI']; // v24: mudar a segurança invalida a aprovação; Obs_PCM não

// Qualquer valor → status canônico. Vazio/desconhecido = Rascunho (nunca Aprovado por acidente).
function pmStatusItem_(v) {
  var s = normLower_(v).replace(/\s+/g, '');
  if (s === 'aprovado') return 'Aprovado';
  if (s === 'emrevisao') return 'Em revisao';
  return 'Rascunho';
}

// Quem aprova: Administração, ou Manutenção com Cargo na lista. Puro.
function pmAprovadorCalc_(tipo, cargo) {
  if (tipo === P_ADM) return true;
  if (tipo !== P_MAN) return false;
  return PM_CARGOS_APROVADORES.indexOf(normLower_(cargo).replace(/\s+/g, '')) >= 0;
}

// Lê o Cargo ao vivo na aba Usuarios (o token não carrega cargo). Sem sessão = ninguém aprova.
function pmEhAprovador_(sess) {
  if (!sess) return false;
  if (sess.tipo === P_ADM) return true;
  var cargo = '', alvo = String(sess.login || '').toLowerCase();
  sheetToObjects(getSheet('usuarios')).forEach(function(u) {
    if (String(u.Login || '').toLowerCase() === alvo) cargo = u.Cargo;
  });
  return pmAprovadorCalc_(sess.tipo, cargo);
}

// Campos do item (puro). parcial = só valida o que veio (update). Devolve '' ou a mensagem.
function pmItemCamposErro_(r, parcial) {
  function tem(c) { return !parcial || r[c] !== undefined; }
  function txt(c) { return String(r[c] === undefined || r[c] === null ? '' : r[c]).trim(); }
  if (tem('ID_Item') && !/^[A-Z0-9][A-Z0-9-]{2,60}$/.test(txt('ID_Item'))) return 'ID_Item inválido (A-Z, 0-9 e hífen; 3 a 61 caracteres).';
  if (tem('Modelo') && (!txt('Modelo') || txt('Modelo').length > 60)) return 'Modelo vazio ou acima de 60 caracteres.';
  if (tem('Disciplina') && !/^(Mecanico|Eletrico)$/.test(txt('Disciplina'))) return 'Disciplina inválida (Mecanico ou Eletrico).';
  if (tem('Ordem')) {
    var o = txt('Ordem') === '' ? NaN : Number(txt('Ordem'));
    if (!isFinite(o) || Math.floor(o) !== o || o < 1 || o > 9999) return 'Ordem inválida (inteiro de 1 a 9999).';
  }
  if (tem('Descricao') && (txt('Descricao').length < 3 || txt('Descricao').length > 500)) return 'Descrição vazia ou acima de 500 caracteres.';
  if (r.Ativo !== undefined && !/^(Sim|Nao)$/.test(txt('Ativo'))) return 'Ativo inválido (Sim ou Nao).';
  if (r.Sistema !== undefined && r.Sistema !== null && typeof r.Sistema !== 'string') return 'Sistema inválido.';
  if (txt('Sistema').length > 60) return 'Sistema acima de 60 caracteres.';
  if (txt('Obs_PCM').length > 500) return 'Obs_PCM acima de 500 caracteres.';
  if (txt('Seguranca_EPI').length > 500) return 'Seguranca_EPI acima de 500 caracteres.';
  return '';
}

function pmCampoServidor_(row) {
  for (var i = 0; i < PM_CAMPOS_ITEM_SERVIDOR.length; i++) {
    if (own_(row, PM_CAMPOS_ITEM_SERVIDOR[i])) return 'Campo ' + PM_CAMPOS_ITEM_SERVIDOR[i] + ' é gravado só pelo servidor (use a aprovação).';
  }
  return '';
}

function pmNormConteudo_(campo, v) {
  var t = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
  return campo === 'Freq' ? t.toUpperCase() : t;
}

// Puro. atual = objeto da linha como está; novo = só os campos enviados. Devolve { valores, mudou, voltouRascunho }.
function pmItemAtualizarCalc_(atual, novo) {
  var mudou = false, freqMudou = false;
  PM_CAMPOS_ITEM_CONTEUDO.forEach(function(c) {
    if (novo[c] !== undefined && pmNormConteudo_(c, novo[c]) !== pmNormConteudo_(c, atual[c])) {
      mudou = true;
      if (c === 'Freq') freqMudou = true;
    }
  });
  var st = pmStatusItem_(atual.Status), valores = {};
  SCHEMAS.ModelosItens.forEach(function(c) {
    if (PM_CAMPOS_ITEM_SERVIDOR.indexOf(c) >= 0) return;
    valores[c] = novo[c] !== undefined ? novo[c] : atual[c];
  });
  if (valores.Freq !== undefined) valores.Freq = String(valores.Freq).trim().toUpperCase();
  if (valores.Obs_PCM !== undefined) valores.Obs_PCM = pmTxt_(valores.Obs_PCM);
  if (valores.Seguranca_EPI !== undefined) valores.Seguranca_EPI = pmTxt_(valores.Seguranca_EPI);
  if (valores.Sistema !== undefined) valores.Sistema = pmTxt_(valores.Sistema); // v23: só agrupamento; NÃO está em PM_CAMPOS_ITEM_CONTEUDO (não desfaz aprovação)
  var volta = mudou && st !== 'Rascunho';
  valores.Status = volta ? 'Rascunho' : st;
  valores.Aprovado_Por = volta ? '' : (atual.Aprovado_Por === undefined ? '' : atual.Aprovado_Por);
  valores.Aprovado_Em = volta ? '' : (atual.Aprovado_Em === undefined ? '' : atual.Aprovado_Em);
  valores.Freq_Origem = freqMudou ? 'Manual' : (atual.Freq_Origem === undefined || atual.Freq_Origem === '' ? 'Manual' : atual.Freq_Origem);
  return { valores: valores, mudou: mudou, voltouRascunho: volta };
}

// Transições permitidas. quem: 'oper' (Administração/Manutenção) ou 'aprov' (Administração/PCM).
var PM_TRANSICOES = {
  'Rascunho>Em revisao': 'oper',
  'Em revisao>Aprovado': 'aprov',
  'Em revisao>Rascunho': 'aprov',
  'Aprovado>Rascunho':   'aprov'
};

// Puro. rows = linhas da aba (objetos). Tudo ou nada: qualquer problema devolve erro e NADA muda.
function pmAprovarCalc_(rows, ids, para, ehAprovador, nome, agora) {
  if (PM_STATUS_ITEM.indexOf(para) < 0) return vErro_('Status de destino inválido (use Rascunho, Em revisao ou Aprovado).');
  if (!Array.isArray(ids) || !ids.length || ids.length > 600) return vErro_('Lista de itens inválida (1 a 600).');
  var porId = {};
  rows.forEach(function(r) { var k = String(r.ID_Item === undefined ? '' : r.ID_Item).trim(); if (k) porId[k] = r; });
  var vistos = {}, lista = [];
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i] === undefined || ids[i] === null ? '' : ids[i]).trim();
    if (!id) return vErro_('ID de item vazio na lista.');
    if (own_(vistos, id)) continue;
    vistos[id] = 1; lista.push(id);
  }
  var faltam = lista.filter(function(id) { return !own_(porId, id); });
  if (faltam.length) return vErro_('Item não encontrado: ' + faltam.slice(0, 10).join(', ') + (faltam.length > 10 ? '…' : ''), 'NOTFOUND');
  var mudancas = [], iguais = [];
  for (var j = 0; j < lista.length; j++) {
    var it = porId[lista[j]], de = pmStatusItem_(it.Status);
    if (de === para) { iguais.push(lista[j]); continue; }
    var quem = PM_TRANSICOES[de + '>' + para];
    if (!quem) return vErro_('Transição não permitida no item ' + lista[j] + ': ' + de + ' → ' + para + '.');
    if (quem === 'aprov' && !ehAprovador) return negar_('Só a Administração ou o PCM aprova ou devolve itens.');
    if (para !== 'Rascunho') {
      if (!ativoSim_(it.Ativo)) return vErro_('Item inativo não pode ser enviado nem aprovado: ' + lista[j] + '.');
      if (!/^[QMTSA]$/.test(String(it.Freq === undefined ? '' : it.Freq).trim())) return vErro_('Item sem frequência válida: ' + lista[j] + '.');
    }
    mudancas.push({ id: lista[j], de: de, Status: para,
                    Aprovado_Por: para === 'Aprovado' ? nome : '', Aprovado_Em: para === 'Aprovado' ? agora : '' });
  }
  return { ok: true, mudancas: mudancas, iguais: iguais };
}

// POST pmAprovarItens: { ids:[ID_Item…], para:'Em revisao'|'Aprovado'|'Rascunho' }
function pmAprovarItens(sess, d) {
  if (!sess) return negar_('Sessão obrigatória para aprovar.');
  var nome = sess.nome, aprov = pmEhAprovador_(sess);
  var res = comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var dados = sh.getDataRange().getValues(), h = c.h, iId = h.indexOf('ID_Item'), pos = {}, rows = [];
    for (var i = 1; i < dados.length; i++) {
      var o = {}; h.forEach(function(col, j) { o[col] = dados[i][j]; });
      rows.push(o);
      pos[String(dados[i][iId]).trim()] = i;
    }
    var r = pmAprovarCalc_(rows, d.ids, d.para, aprov, nome, agoraTxt_());
    if (!r.ok) return r;
    var iAe = h.indexOf('Aprovado_Em');
    r.mudancas.forEach(function(m) {
      var l = pos[m.id], linha = dados[l].slice();
      linha[h.indexOf('Status')] = m.Status;
      linha[h.indexOf('Aprovado_Por')] = m.Aprovado_Por;
      linha[iAe] = m.Aprovado_Em;
      sh.getRange(l + 1, iAe + 1).setNumberFormat('@');
      sh.getRange(l + 1, 1, 1, h.length).setValues([linha]);
    });
    return { ok: true, para: d.para, alterados: r.mudancas.length, iguais: r.iguais.length };
  });
  logGravacao(nome, 'pmAprovarItens', 'modelosItens', String((d.ids || []).length) + ' item(ns)', res.ok ? 'sucesso' : 'falha',
              res.error || (String(d.para) + ': ' + res.alterados + ' alterado(s)'));
  return res;
}

// append genérico em ModelosItens: item novo é SEMPRE Rascunho; ID único; cliente não grava Status/Aprovado_*.
function pmCriarItem_(sess, d) {
  var usuario = sess ? sess.nome : String(d.usuario || '');
  if (!pmEhAprovador_(sess)) return negar_('Só a Administração ou o PCM cria itens.'); // v22
  var row = d.row;
  if (!row || typeof row !== 'object' || Array.isArray(row)) return vErro_('Linha inválida.');
  var prot = pmCampoServidor_(row);
  if (prot) return negar_(prot);
  var erro = validarObrigatorios('modelosItens', row, false) || pmItemCamposErro_(row, false);
  if (erro) { logGravacao(usuario, 'append', 'modelosItens', String(row.ID_Item || ''), 'falha', erro); return vErro_(erro); }
  var res = comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var iId = c.h.indexOf('ID_Item'), id = String(row.ID_Item).trim();
    var col = sh.getLastRow() > 1 ? sh.getRange(2, iId + 1, sh.getLastRow() - 1, 1).getValues() : [];
    for (var i = 0; i < col.length; i++) {
      if (String(col[i][0]).trim() === id) return { ok: false, code: 'DUP', error: 'ID_Item já existe: ' + id };
    }
    var reg = {};
    SCHEMAS.ModelosItens.forEach(function(k) { reg[k] = row[k] !== undefined ? row[k] : ''; });
    reg.ID_Item = id; reg.Freq = String(row.Freq).trim(); reg.Sistema = pmTxt_(row.Sistema);
    reg.Obs_PCM = pmTxt_(row.Obs_PCM); reg.Seguranca_EPI = pmTxt_(row.Seguranca_EPI);
    reg.Ativo = row.Ativo === undefined || String(row.Ativo).trim() === '' ? 'Sim' : String(row.Ativo).trim();
    reg.Status = 'Rascunho'; reg.Freq_Origem = 'Manual'; reg.Aprovado_Por = ''; reg.Aprovado_Em = '';
    sh.appendRow(c.h.map(function(k) { return reg[k] !== undefined ? reg[k] : ''; }));
    return { ok: true, sheet: 'modelosItens' };
  });
  logGravacao(usuario, 'append', 'modelosItens', String(row.ID_Item || ''), res.ok ? 'sucesso' : 'falha', res.error || '');
  return res;
}

// update genérico em ModelosItens: conteúdo mudou em item enviado/aprovado → volta p/ Rascunho e zera a aprovação.
function pmAtualizarItem_(sess, d) {
  var usuario = sess ? sess.nome : String(d.usuario || '');
  if (!pmEhAprovador_(sess)) return negar_('Só a Administração ou o PCM edita itens.'); // v22
  var id = String(d.id === undefined || d.id === null ? '' : d.id).trim(), row = d.row;
  if (!id || !row || typeof row !== 'object' || Array.isArray(row)) return vErro_('Dados inválidos.');
  if (d.idCol !== undefined && d.idCol !== 'ID_Item') return vErro_('Coluna de identificação inválida.');
  if (own_(row, 'ID_Item') && String(row.ID_Item).trim() !== id) return vErro_('ID_Item não pode ser alterado.');
  var prot = pmCampoServidor_(row);
  if (prot) return negar_(prot);
  var erro = validarObrigatorios('modelosItens', row, true) || pmItemCamposErro_(row, true);
  if (erro) { logGravacao(usuario, 'update', 'modelosItens', id, 'falha', erro); return vErro_(erro); }
  var res = comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var dados = sh.getDataRange().getValues(), h = c.h, iId = h.indexOf('ID_Item');
    for (var i = 1; i < dados.length; i++) {
      if (String(dados[i][iId]).trim() !== id) continue;
      var atual = {}; h.forEach(function(col, j) { atual[col] = dados[i][j]; });
      var r = pmItemAtualizarCalc_(atual, row);
      var iAe = h.indexOf('Aprovado_Em');
      sh.getRange(i + 1, iAe + 1).setNumberFormat('@');
      sh.getRange(i + 1, 1, 1, h.length).setValues([h.map(function(col, j) { return r.valores[col] !== undefined ? r.valores[col] : dados[i][j]; })]);
      return { ok: true, voltouRascunho: r.voltouRascunho };
    }
    return { ok: false, code: 'NOTFOUND', error: 'Não encontrado: ' + id };
  });
  logGravacao(usuario, 'update', 'modelosItens', id, res.ok ? 'sucesso' : 'falha', res.error || (res.voltouRascunho ? 'voltou p/ Rascunho' : ''));
  return res;
}

// ═════════════════════════════════════════════════════════════════
// v22 — PLANOS PM (Fase 3a): montar o plano de cada máquina, os itens de cada modelo, copiar e aprovar
// ═════════════════════════════════════════════════════════════════
// Quem monta: Administração, ou Manutenção com Cargo PCM (mesma regra de aprovar; Cargo lido ao vivo).
// ACL: planosPM é só da Administração (o PCM entra por estas ações, que têm regra própria); modelosItens append/update passam pelo guarda de PCM.
// Plano = UMA linha por máquina+frequência (ID_Plano = PM-<ID_Maquina>-<Freq>). Modelo = nome compartilhado de itens;
// máquinas iguais usam o mesmo Modelo. A máquina tem UM Modelo: ao salvar, todos os planos ativos dela recebem esse Modelo.
// Nada é apagado: desativar = Ativo Nao. Toda gravação é sob lock e tudo-ou-nada.
var PM_FREQS = ['Q', 'M', 'T', 'S', 'A'];
var PM_MAX_LOTE_ITENS = 200;
var PM_MAX_COPIA_MAQUINAS = 100;
var PM_MAX_PASSO_DIAS_UTEIS = 10;

function pmPodeMontar_(sess) { return pmEhAprovador_(sess); }

// Só texto, número ou booleano viram texto. Objeto/array (['Q'], {}) vira '' e cai na validação de "vazio" (String([...]) deixaria passar).
function pmTxt_(v) { return (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') ? String(v).replace(/\s+/g, ' ').trim() : ''; }

// Texto → trecho de ID (A-Z, 0-9, hífen). Vazio se não sobrar nada.
function pmSlug_(t, max) {
  var s = semAcento_(t).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  s = s.slice(0, max || 24).replace(/-+$/, '');
  return s;
}

// Modelo: se já existe com a mesma grafia (sem acento/caixa/espaços repetidos) devolve a grafia existente
// (o checklist compara o texto exato do Modelo). '' = vazio ou acima de 60 caracteres.
function pmModeloCanonico_(nome, existentes) {
  var n = pmTxt_(nome);
  if (!n || n.length > 60) return '';
  var k = normLower_(n);
  for (var i = 0; i < existentes.length; i++) {
    var e = String(existentes[i] === undefined || existentes[i] === null ? '' : existentes[i]).trim();
    if (e && normLower_(pmTxt_(e)) === k) return e;
  }
  return n;
}

function pmNomesModelos_(itensRows, planosRows) {
  var vistos = {}, out = [];
  [itensRows, planosRows].forEach(function(rows) {
    rows.forEach(function(r) {
      var m = String(r.Modelo === undefined || r.Modelo === null ? '' : r.Modelo).trim();
      if (m && !own_(vistos, m)) { vistos[m] = 1; out.push(m); }
    });
  });
  return out;
}

function pmContaItens_(itensRows, modelo) {
  var k = normLower_(pmTxt_(modelo)), t = 0, a = 0, ap = 0;
  itensRows.forEach(function(it) {
    if (normLower_(pmTxt_(it.Modelo)) !== k) return;
    t++;
    if (!ativoSim_(it.Ativo)) return;
    a++;
    if (pmStatusItem_(it.Status) === 'Aprovado') ap++;
  });
  return { total: t, ativos: a, aprovados: ap };
}

// Dias entre duas datas AAAA-MM-DD (b - a). Puro.
function pmDiasEntre_(a, b) {
  var pa = a.split('-'), pb = b.split('-');
  return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 864e5);
}

// Soma n dias ÚTEIS (seg–sex) a uma data. n = 0 devolve a própria data. Puro.
function pmSomaDiasUteis_(s, n) {
  var d = s;
  for (var i = 0; i < n; i++) {
    d = pmSomaDias_(d, 1);
    var w = PMMotor.diaSemana(d);
    while (w === 0 || w === 6) { d = pmSomaDias_(d, 1); w = PMMotor.diaSemana(d); }
  }
  return d;
}

// Linhas da aba (matriz crua) → objetos com _linha (posição real na planilha, base 1). Pula linha totalmente vazia.
function pmLinhas_(dados) {
  var h = dados[0] || [], out = [];
  for (var i = 1; i < dados.length; i++) {
    if (!dados[i].some(function(c) { return c !== ''; })) continue;
    var o = { _linha: i + 1 };
    h.forEach(function(col, j) {
      var v = dados[i][j];
      if (v instanceof Date) v = Utilities.formatDate(v, PM_TZ, 'yyyy-MM-dd');
      o[col] = v;
    });
    out.push(o);
  }
  return out;
}

function pmPlanoAtivoDe_(planos, idMaq) {
  var por = {};
  planos.forEach(function(r) {
    if (String(r.ID_Maquina === undefined ? '' : r.ID_Maquina).trim() !== idMaq || !ativoSim_(r.Ativo)) return;
    var f = String(r.Freq === undefined ? '' : r.Freq).trim();
    if (PM_FREQS.indexOf(f) >= 0 && !own_(por, f)) por[f] = r;
  });
  return por;
}

// ── Plano de UMA máquina ─────────────────────────────────────────────────────
// Puro. planos = linhas de PlanosPM (com _linha); maq = linha de Maquinas; d = { modelo, planos:[{Freq, Primeira?, Ativo?}] }.
// Cada entrada: Ativo 'Sim' (padrão) cria/atualiza; 'Nao' desativa. Devolve { ok, modelo, ops, resumo, avisos } ou erro.
function pmPlanosSalvarCalc_(planos, maq, d, nomesModelos, agora) {
  if (!maq) return vErro_('Máquina não encontrada.', 'NOTFOUND');
  if (!ativoSim_(maq.Ativo)) return vErro_('Máquina inativa: não recebe plano.');
  var idMaq = String(maq.ID_Maquina).trim();
  var modelo = pmModeloCanonico_(d.modelo, nomesModelos);
  if (!modelo) return vErro_('Modelo vazio ou acima de 60 caracteres.');
  if (!Array.isArray(d.planos) || !d.planos.length || d.planos.length > PM_FREQS.length) return vErro_('Lista de planos inválida (1 a 5 frequências).');

  var propria = planos.filter(function(r) { return String(r.ID_Maquina === undefined ? '' : r.ID_Maquina).trim() === idMaq; });
  var porFreq = {};
  propria.forEach(function(r) {
    var f = String(r.Freq === undefined ? '' : r.Freq).trim();
    if (PM_FREQS.indexOf(f) < 0) return;
    if (!own_(porFreq, f) || (!ativoSim_(porFreq[f].Ativo) && ativoSim_(r.Ativo))) porFreq[f] = r;
  });

  var ops = [], avisos = [], vistos = {}, tocadas = {};
  var resumo = { criados: 0, atualizados: 0, desativados: 0, semMudanca: 0, modeloAjustado: 0 };
  for (var i = 0; i < d.planos.length; i++) {
    var e = d.planos[i];
    if (!e || typeof e !== 'object' || Array.isArray(e)) return vErro_('Item da lista de planos inválido.');
    var f = pmTxt_(e.Freq);
    if (PM_FREQS.indexOf(f) < 0) return vErro_('Frequência inválida (use Q, M, T, S ou A).');
    if (own_(vistos, f)) return vErro_('Frequência repetida na lista: ' + f + '.');
    vistos[f] = 1;
    var av = e.Ativo === undefined || e.Ativo === null || pmTxt_(e.Ativo) === '' ? 'sim' : normLower_(pmTxt_(e.Ativo));
    if (av !== 'sim' && av !== 'nao') return vErro_('Ativo inválido na frequência ' + f + ' (Sim ou Nao).');
    var ex = own_(porFreq, f) ? porFreq[f] : null;

    if (av === 'nao') {
      if (ex && ativoSim_(ex.Ativo)) {
        ops.push({ tipo: 'atualiza', linha: ex._linha, obj: { Ativo: 'Nao', Atualizado_Em: agora } });
        tocadas[ex._linha] = 1; resumo.desativados++;
      } else resumo.semMudanca++;
      continue;
    }

    var prim = e.Primeira !== undefined && e.Primeira !== null && pmTxt_(e.Primeira) !== '' ? pmTxt_(e.Primeira) : (ex ? pmTxt_(ex.Primeira) : '');
    if (!prim) return vErro_('Informe a primeira data da frequência ' + f + '.');
    var erroP = PMMotor.validar({ freq: f, primeira: prim, ciclo: ex ? ex.Ciclo_Dias : '', tol: ex ? ex.Tol_Dias : '' });
    if (erroP) return vErro_('Frequência ' + f + ': ' + erroP);
    var dow = PMMotor.diaSemana(prim);
    if (dow === 0 || dow === 6) avisos.push('Frequência ' + f + ': a primeira data cai em fim de semana; todas as O.S. desta grade cairão nesse dia da semana.');

    var desejado = { ID_Maquina: idMaq, Sala: maq.Sala === undefined ? '' : maq.Sala, Maquina: maq.Nome === undefined ? '' : maq.Nome,
                     Tag: maq.Tag === undefined || maq.Tag === null ? '' : maq.Tag, Freq: f, Modelo: modelo, Primeira: prim, Ativo: 'Sim' };
    if (!ex) {
      var novoId = 'PM-' + idMaq + '-' + f;
      var uso = planos.some(function(r) { return String(r.ID_Plano === undefined ? '' : r.ID_Plano).trim() === novoId; });
      if (uso) return vErro_('ID_Plano já em uso: ' + novoId + '. Corrija a aba PlanosPM.', 'DUP');
      ops.push({ tipo: 'novo', obj: Object.assign({ ID_Plano: novoId, Ciclo_Dias: '', Tol_Dias: '', Duracao_Min: '', Parada: '',
                                                     Criado_Em: agora, Atualizado_Em: agora, Idempotency_Key: '' }, desejado) });
      resumo.criados++;
    } else {
      var igual = String(ex.Modelo === undefined ? '' : ex.Modelo).trim() === modelo && pmTxt_(ex.Primeira) === prim && ativoSim_(ex.Ativo) &&
                  String(ex.Sala === undefined ? '' : ex.Sala).trim() === String(desejado.Sala).trim() &&
                  String(ex.Maquina === undefined ? '' : ex.Maquina).trim() === String(desejado.Maquina).trim() &&
                  String(ex.Tag === undefined ? '' : ex.Tag).trim() === String(desejado.Tag).trim();
      if (igual) resumo.semMudanca++;
      else {
        ops.push({ tipo: 'atualiza', linha: ex._linha, obj: Object.assign({}, desejado, { Atualizado_Em: agora }) });
        resumo.atualizados++;
      }
      tocadas[ex._linha] = 1;
    }
  }
  // A máquina tem um Modelo só: os outros planos ativos dela acompanham.
  propria.forEach(function(r) {
    if (!ativoSim_(r.Ativo) || own_(tocadas, r._linha)) return;
    if (String(r.Modelo === undefined ? '' : r.Modelo).trim() === modelo) return;
    ops.push({ tipo: 'atualiza', linha: r._linha, obj: { Modelo: modelo, Atualizado_Em: agora } });
    resumo.modeloAjustado++;
  });
  return { ok: true, modelo: modelo, ops: ops, resumo: resumo, avisos: avisos };
}

// Escreve as operações calculadas. Dentro do lock. dados = matriz crua lida da aba (a mesma de pmLinhas_).
function pmAplicarOpsPlanos_(sh, h, dados, ops) {
  var iPri = h.indexOf('Primeira'), novos = [];
  ops.forEach(function(op) {
    if (op.tipo === 'atualiza') {
      var linha = dados[op.linha - 1].slice();
      h.forEach(function(c, j) { if (own_(op.obj, c)) linha[j] = op.obj[c]; });
      if (iPri >= 0) sh.getRange(op.linha, iPri + 1).setNumberFormat('@');
      sh.getRange(op.linha, 1, 1, h.length).setValues([linha]);
    } else {
      novos.push(h.map(function(c) { return own_(op.obj, c) ? op.obj[c] : ''; }));
    }
  });
  if (novos.length) {
    var r0 = sh.getLastRow() + 1;
    if (iPri >= 0) sh.getRange(r0, iPri + 1, novos.length, 1).setNumberFormat('@');
    sh.getRange(r0, 1, novos.length, h.length).setValues(novos);
  }
}

function pmMaquinaPorId_(id) {
  var alvo = String(id === undefined || id === null ? '' : id).trim(), achou = null;
  sheetToObjects(getSheet('maquinas')).forEach(function(m) { if (!achou && String(m.ID_Maquina).trim() === alvo) achou = m; });
  return achou;
}

// POST pmSalvarPlanos: { id_maquina, modelo, planos:[{Freq, Primeira?, Ativo?}] }
function pmSalvarPlanos(sess, d) {
  var usuario = sess ? sess.nome : '';
  var id = pmTxt_(d.id_maquina);
  if (!id) return vErro_('Máquina não informada.');
  var res = comLock(function() {
    var shP = getSheet('planosPM'), cP = cabecalho_(shP, SCHEMAS.PlanosPM);
    if (cP.falta.length) return erroMigracao_(cP.falta, 'PlanosPM');
    var dadosP = shP.getDataRange().getValues(), planos = pmLinhas_(dadosP);
    var itens = sheetToObjects(getSheet('modelosItens'));
    var r = pmPlanosSalvarCalc_(planos, pmMaquinaPorId_(id), d, pmNomesModelos_(itens, planos), agoraTxt_());
    if (!r.ok) return r;
    pmAplicarOpsPlanos_(shP, cP.h, dadosP, r.ops);
    return { ok: true, modelo: r.modelo, resumo: r.resumo, avisos: r.avisos, itens: pmContaItens_(itens, r.modelo) };
  });
  logGravacao(usuario, 'pmSalvarPlanos', 'planosPM', id, res.ok ? 'sucesso' : 'falha', res.error || JSON.stringify(res.resumo || {}));
  return res;
}

// ── Copiar o plano de uma máquina para outras ────────────────────────────────
// Puro. d = { de_maquina, para_maquinas:[ID…], primeira, passo_dias_uteis?, freqs?, modelo?, sobrescrever? }.
// Mantém a distância entre as datas do plano de origem (a menor vira "primeira"). passo_dias_uteis escalona as máquinas
// (0 = todas na mesma data). Máquina de destino que já tem plano ativo é PULADA, salvo sobrescrever = true.
function pmCopiarPlanoCalc_(planos, maquinas, d, nomesModelos, agora) {
  var src = pmTxt_(d.de_maquina);
  if (!src) return vErro_('Máquina de origem não informada.');
  if (!Array.isArray(d.para_maquinas) || !d.para_maquinas.length) return vErro_('Escolha ao menos uma máquina de destino.');
  var alvos = [], vistos = {};
  for (var i = 0; i < d.para_maquinas.length; i++) {
    var a = pmTxt_(d.para_maquinas[i]);
    if (!a) return vErro_('ID de máquina de destino vazio.');
    if (a === src) return vErro_('A máquina de origem não pode ser destino.');
    if (!own_(vistos, a)) { vistos[a] = 1; alvos.push(a); }
  }
  if (alvos.length > PM_MAX_COPIA_MAQUINAS) return vErro_('Máximo de ' + PM_MAX_COPIA_MAQUINAS + ' máquinas por vez.');
  var prim = pmTxt_(d.primeira);
  if (!PMMotor.dataValida(prim)) return vErro_('Primeira data inválida (use AAAA-MM-DD, data real).');
  var passo = d.passo_dias_uteis === undefined || d.passo_dias_uteis === null || d.passo_dias_uteis === '' ? 0 : Number(d.passo_dias_uteis);
  if (!isFinite(passo) || Math.floor(passo) !== passo || passo < 0 || passo > PM_MAX_PASSO_DIAS_UTEIS) return vErro_('Escalonamento inválido (0 a ' + PM_MAX_PASSO_DIAS_UTEIS + ' dias úteis).');
  var freqs = null;
  if (d.freqs !== undefined && d.freqs !== null) {
    if (!Array.isArray(d.freqs) || !d.freqs.length) return vErro_('Lista de frequências inválida.');
    freqs = [];
    for (var q = 0; q < d.freqs.length; q++) {
      var fq = pmTxt_(d.freqs[q]);
      if (PM_FREQS.indexOf(fq) < 0) return vErro_('Frequência inválida (use Q, M, T, S ou A).');
      if (freqs.indexOf(fq) < 0) freqs.push(fq);
    }
  }
  var porFreqSrc = pmPlanoAtivoDe_(planos, src), srcPlanos = [];
  PM_FREQS.forEach(function(f) { if (own_(porFreqSrc, f) && (!freqs || freqs.indexOf(f) >= 0)) srcPlanos.push(porFreqSrc[f]); });
  if (!srcPlanos.length) return vErro_('A máquina de origem não tem plano ativo' + (freqs ? ' nessas frequências' : '') + '.', 'NOTFOUND');
  var minP = '';
  for (var s = 0; s < srcPlanos.length; s++) {
    var pp = pmTxt_(srcPlanos[s].Primeira);
    if (!PMMotor.dataValida(pp)) return vErro_('Plano de origem com primeira data inválida (' + pmTxt_(srcPlanos[s].Freq) + '). Corrija antes de copiar.');
    if (!minP || pp < minP) minP = pp;
  }
  var modelo;
  if (pmTxt_(d.modelo)) {
    modelo = pmModeloCanonico_(d.modelo, nomesModelos);
    if (!modelo) return vErro_('Modelo acima de 60 caracteres.');
  } else {
    var ms = [];
    srcPlanos.forEach(function(p) { var m = String(p.Modelo === undefined ? '' : p.Modelo).trim(); if (m && ms.indexOf(m) < 0) ms.push(m); });
    if (ms.length !== 1) return vErro_(ms.length ? 'Os planos de origem têm modelos diferentes: informe o Modelo.' : 'Os planos de origem não têm Modelo: informe o Modelo.');
    modelo = ms[0];
  }
  var maqPorId = {};
  maquinas.forEach(function(m) { maqPorId[String(m.ID_Maquina).trim()] = m; });

  var ops = [], avisos = [], pulados = [], copiadas = [], k = 0;
  var resumo = { criados: 0, atualizados: 0, desativados: 0, semMudanca: 0, modeloAjustado: 0 };
  for (var n = 0; n < alvos.length; n++) {
    var m = own_(maqPorId, alvos[n]) ? maqPorId[alvos[n]] : null;
    if (!m) return vErro_('Máquina de destino não encontrada: ' + alvos[n] + '.', 'NOTFOUND');
    if (!ativoSim_(m.Ativo)) return vErro_('Máquina de destino inativa: ' + alvos[n] + '.');
    if (Object.keys(pmPlanoAtivoDe_(planos, alvos[n])).length && d.sobrescrever !== true) { pulados.push({ id_maquina: alvos[n], motivo: 'ja_tem_plano' }); continue; }
    var base = pmSomaDiasUteis_(prim, k * passo);
    var entradas = srcPlanos.map(function(p) {
      return { Freq: String(p.Freq).trim(), Primeira: pmSomaDias_(base, pmDiasEntre_(minP, pmTxt_(p.Primeira))), Ativo: 'Sim' };
    });
    var r = pmPlanosSalvarCalc_(planos, m, { modelo: modelo, planos: entradas }, nomesModelos, agora);
    if (!r.ok) return vErro_(alvos[n] + ': ' + r.error, r.code);
    ops = ops.concat(r.ops);
    r.avisos.forEach(function(x) { avisos.push(alvos[n] + ' — ' + x); });
    Object.keys(resumo).forEach(function(c) { resumo[c] += r.resumo[c]; });
    copiadas.push(alvos[n]); k++;
  }
  return { ok: true, modelo: modelo, ops: ops, resumo: resumo, avisos: avisos, pulados: pulados, copiadas: copiadas };
}

// POST pmCopiarPlano
function pmCopiarPlano(sess, d) {
  var usuario = sess ? sess.nome : '';
  var res = comLock(function() {
    var shP = getSheet('planosPM'), cP = cabecalho_(shP, SCHEMAS.PlanosPM);
    if (cP.falta.length) return erroMigracao_(cP.falta, 'PlanosPM');
    var dadosP = shP.getDataRange().getValues(), planos = pmLinhas_(dadosP);
    var itens = sheetToObjects(getSheet('modelosItens'));
    var r = pmCopiarPlanoCalc_(planos, sheetToObjects(getSheet('maquinas')), d, pmNomesModelos_(itens, planos), agoraTxt_());
    if (!r.ok) return r;
    pmAplicarOpsPlanos_(shP, cP.h, dadosP, r.ops);
    return { ok: true, modelo: r.modelo, resumo: r.resumo, avisos: r.avisos, pulados: r.pulados, copiadas: r.copiadas, itens: pmContaItens_(itens, r.modelo) };
  });
  logGravacao(usuario, 'pmCopiarPlano', 'planosPM', pmTxt_(d && d.de_maquina), res.ok ? 'sucesso' : 'falha',
              res.error || ((res.copiadas || []).length + ' máquina(s) copiada(s), ' + (res.pulados || []).length + ' pulada(s)'));
  return res;
}

// ── Itens por modelo: criar em lote e copiar de outro modelo ─────────────────
// Puro. Gera as linhas NOVAS (sempre Rascunho). Pula o que já existe no modelo (mesma disciplina + mesma descrição),
// então reenviar o mesmo lote não duplica. ID = <MODELO>-NNN, sequência contínua entre TODOS os itens do mesmo prefixo.
function pmGerarItensNovos_(itensRows, modelo, lista) {
  var kMod = normLower_(pmTxt_(modelo)), ja = {}, prefixo = pmSlug_(modelo, 24) || 'ITEM';
  var maxSeq = 0, maxOrd = 0, re = new RegExp('^' + prefixo + '-(\\d+)$');
  itensRows.forEach(function(it) {
    var id = String(it.ID_Item === undefined ? '' : it.ID_Item).trim(), mm = re.exec(id);
    if (mm && Number(mm[1]) > maxSeq) maxSeq = Number(mm[1]);
    if (normLower_(pmTxt_(it.Modelo)) !== kMod) return;
    ja[String(it.Disciplina).trim() + '|' + normLower_(pmTxt_(it.Descricao))] = 1;
    var o = Number(it.Ordem);
    if (isFinite(o) && o > maxOrd) maxOrd = o;
  });
  var novos = [], pulados = 0;
  lista.forEach(function(x) {
    var chave = x.Disciplina + '|' + normLower_(x.Descricao);
    if (own_(ja, chave)) { pulados++; return; }
    ja[chave] = 1;
    maxSeq++; maxOrd++;
    var seq = String(maxSeq);
    while (seq.length < 3) seq = '0' + seq;
    novos.push({ ID_Item: prefixo + '-' + seq, Modelo: modelo, Disciplina: x.Disciplina, Ordem: maxOrd, Descricao: x.Descricao, Ativo: 'Sim',
                 Freq: x.Freq, Status: 'Rascunho', Freq_Origem: x.Freq_Origem || 'Manual', Aprovado_Por: '', Aprovado_Em: '', Sistema: x.Sistema || '',
                 Obs_PCM: x.Obs_PCM || '', Seguranca_EPI: x.Seguranca_EPI || '' });
  });
  return { novos: novos, pulados: pulados };
}

// Puro. d = { modelo, itens:[{Disciplina, Freq, Descricao}] }
function pmItensLoteCalc_(itensRows, planosRows, d) {
  var modelo = pmModeloCanonico_(d.modelo, pmNomesModelos_(itensRows, planosRows));
  if (!modelo) return vErro_('Modelo vazio ou acima de 60 caracteres.');
  if (!Array.isArray(d.itens) || !d.itens.length || d.itens.length > PM_MAX_LOTE_ITENS) return vErro_('Lista de itens inválida (1 a ' + PM_MAX_LOTE_ITENS + ').');
  var lista = [];
  for (var i = 0; i < d.itens.length; i++) {
    var x = d.itens[i];
    if (!x || typeof x !== 'object' || Array.isArray(x)) return vErro_('Item ' + (i + 1) + ' inválido.');
    var disc = pmTxt_(x.Disciplina), fr = pmTxt_(x.Freq), desc = pmTxt_(x.Descricao);
    var erro = pmItemCamposErro_({ ID_Item: 'TMP-000', Modelo: modelo, Disciplina: disc, Ordem: 1, Descricao: desc }, false);
    if (!erro && !/^[QMTSA]$/.test(fr)) erro = 'Frequência inválida (use Q, M, T, S ou A).';
    if (!erro && x.Sistema !== undefined && x.Sistema !== null && typeof x.Sistema !== 'string') erro = 'Sistema inválido.';
    var sis = pmTxt_(x.Sistema);
    if (!erro && sis.length > 60) erro = 'Sistema acima de 60 caracteres.';
    if (erro) return vErro_('Item ' + (i + 1) + ': ' + erro);
    lista.push({ Disciplina: disc, Freq: fr, Descricao: desc, Freq_Origem: 'Manual', Sistema: sis });
  }
  var g = pmGerarItensNovos_(itensRows, modelo, lista);
  return { ok: true, modelo: modelo, novos: g.novos, pulados: g.pulados };
}

// Puro. d = { de, para, freqs? }. Copia só itens ATIVOS e com Freq válida; entram como Rascunho (precisam de nova aprovação).
function pmCopiarItensCalc_(itensRows, planosRows, d) {
  var nomes = pmNomesModelos_(itensRows, planosRows);
  var de = pmTxt_(d.de), para = pmModeloCanonico_(d.para, nomes);
  if (!de) return vErro_('Modelo de origem não informado.');
  if (!para) return vErro_('Modelo de destino vazio ou acima de 60 caracteres.');
  if (normLower_(de) === normLower_(para)) return vErro_('Origem e destino são o mesmo modelo.');
  var freqs = null;
  if (d.freqs !== undefined && d.freqs !== null) {
    if (!Array.isArray(d.freqs) || !d.freqs.length) return vErro_('Lista de frequências inválida.');
    freqs = [];
    for (var q = 0; q < d.freqs.length; q++) {
      var fq = pmTxt_(d.freqs[q]);
      if (PM_FREQS.indexOf(fq) < 0) return vErro_('Frequência inválida (use Q, M, T, S ou A).');
      if (freqs.indexOf(fq) < 0) freqs.push(fq);
    }
  }
  var kDe = normLower_(de), fonte = itensRows.filter(function(it) { return normLower_(pmTxt_(it.Modelo)) === kDe; });
  if (!fonte.length) return vErro_('Modelo de origem sem itens: ' + de + '.', 'NOTFOUND');
  fonte.sort(function(a, b) {
    var oa = Number(a.Ordem), ob = Number(b.Ordem);
    oa = isFinite(oa) ? oa : 1e9; ob = isFinite(ob) ? ob : 1e9;
    if (oa !== ob) return oa - ob;
    return String(a.ID_Item) < String(b.ID_Item) ? -1 : 1;
  });
  var lista = [], invalidos = 0;
  fonte.forEach(function(it) {
    if (!ativoSim_(it.Ativo)) return;
    var fr = String(it.Freq === undefined ? '' : it.Freq).trim(), disc = String(it.Disciplina === undefined ? '' : it.Disciplina).trim(), desc = pmTxt_(it.Descricao);
    if (!/^[QMTSA]$/.test(fr) || !/^(Mecanico|Eletrico)$/.test(disc) || desc.length < 3 || desc.length > 500) { invalidos++; return; }
    if (freqs && freqs.indexOf(fr) < 0) return;
    var org = String(it.Freq_Origem === undefined ? '' : it.Freq_Origem).trim();
    var sisC = pmTxt_(it.Sistema); if (sisC.length > 60) sisC = '';
    var obsC = pmTxt_(it.Obs_PCM); if (obsC.length > 500) obsC = '';
    var segC = pmTxt_(it.Seguranca_EPI); if (segC.length > 500) segC = '';
    lista.push({ Disciplina: disc, Freq: fr, Descricao: desc, Freq_Origem: PM_FREQ_ORIGENS.indexOf(org) >= 0 ? org : 'Manual', Sistema: sisC, Obs_PCM: obsC, Seguranca_EPI: segC });
  });
  if (!lista.length) return vErro_('Nada para copiar: o modelo de origem não tem item ativo válido' + (freqs ? ' nessas frequências' : '') + '.', 'NOTFOUND');
  var g = pmGerarItensNovos_(itensRows, para, lista);
  return { ok: true, modelo: para, novos: g.novos, pulados: g.pulados, invalidos: invalidos };
}

function pmAnexarItens_(sh, h, novos) {
  if (!novos.length) return;
  var linhas = novos.map(function(o) { return h.map(function(c) { return own_(o, c) ? o[c] : ''; }); });
  sh.getRange(sh.getLastRow() + 1, 1, linhas.length, h.length).setValues(linhas);
}

// POST pmItensLote: { modelo, itens:[{Disciplina, Freq, Descricao}] } — tudo ou nada, itens novos = Rascunho
function pmItensLote(sess, d) {
  var usuario = sess ? sess.nome : '';
  var res = comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var itens = sheetToObjects(sh), planos = sheetToObjects(getSheet('planosPM'));
    var r = pmItensLoteCalc_(itens, planos, d);
    if (!r.ok) return r;
    pmAnexarItens_(sh, c.h, r.novos);
    return { ok: true, modelo: r.modelo, criados: r.novos.length, pulados: r.pulados };
  });
  logGravacao(usuario, 'pmItensLote', 'modelosItens', pmTxt_(d && d.modelo), res.ok ? 'sucesso' : 'falha',
              res.error || (res.criados + ' criado(s), ' + res.pulados + ' já existia(m)'));
  return res;
}

// POST pmCopiarItens: { de, para, freqs? }
function pmCopiarItens(sess, d) {
  var usuario = sess ? sess.nome : '';
  var res = comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var itens = sheetToObjects(sh), planos = sheetToObjects(getSheet('planosPM'));
    var r = pmCopiarItensCalc_(itens, planos, d);
    if (!r.ok) return r;
    pmAnexarItens_(sh, c.h, r.novos);
    return { ok: true, modelo: r.modelo, criados: r.novos.length, pulados: r.pulados, invalidos: r.invalidos };
  });
  logGravacao(usuario, 'pmCopiarItens', 'modelosItens', pmTxt_(d && d.de) + ' > ' + pmTxt_(d && d.para), res.ok ? 'sucesso' : 'falha',
              res.error || (res.criados + ' criado(s), ' + res.pulados + ' já existia(m)'));
  return res;
}

// GET pmPlanosTela: tudo que a página Planos PM precisa (só Administração/PCM). Só lê.
function pmPlanosTela_(sess) {
  var planos = sheetToObjects(getSheet('planosPM')).map(function(r) {
    return { ID_Plano: r.ID_Plano, ID_Maquina: r.ID_Maquina, Freq: r.Freq, Modelo: r.Modelo, Primeira: r.Primeira, Ativo: r.Ativo };
  });
  var itens = sheetToObjects(getSheet('modelosItens')).map(function(r) {
    return { ID_Item: r.ID_Item, Modelo: r.Modelo, Disciplina: r.Disciplina, Ordem: r.Ordem, Descricao: r.Descricao, Ativo: r.Ativo, Freq: r.Freq,
             Status: pmStatusItem_(r.Status), Freq_Origem: r.Freq_Origem === undefined || r.Freq_Origem === '' ? 'Manual' : r.Freq_Origem,
             Aprovado_Por: r.Aprovado_Por === undefined ? '' : r.Aprovado_Por, Aprovado_Em: r.Aprovado_Em === undefined ? '' : r.Aprovado_Em,
             Sistema: r.Sistema === undefined || r.Sistema === null ? '' : String(r.Sistema).trim(),
             Obs_PCM: r.Obs_PCM === undefined || r.Obs_PCM === null ? '' : String(r.Obs_PCM).trim(),
             Seguranca_EPI: r.Seguranca_EPI === undefined || r.Seguranca_EPI === null ? '' : String(r.Seguranca_EPI).trim() };
  });
  return { ok: true, hoje: pmHoje_(), planos: planos, itens: itens, ocultos: pmOcultosLer_(), liberado: pmLiberado_(), superAdmin: pmEhSuper_(sess) };
}

// ── Checklist do PM (3c) ─────────────────────────────────────────────────────
var PM_RESULTADOS = ['OK', 'CORRIGI', 'CORRETIVA', 'PARAR', 'NA']; // CORRIGI = "Reparado - OK"; CORRETIVA/PARAR = NOK; NA = Não se aplica (sem observação: o mesmo plano serve a máquinas diferentes)
var PM_ORDEM_FREQ = ['Q', 'M', 'T', 'S', 'A'];

// Itens que a OS da chave exige: ativos, do(s) modelo(s) dos planos da ocorrência, com Freq <= frequência da OS (cascata).
function pmItensExigidos_(modelos, freq, itensRows) {
  var r = PM_ORDEM_FREQ.indexOf(freq), out = [];
  itensRows.forEach(function(it) {
    if (!ativoSim_(it.Ativo)) return;
    if (pmStatusItem_(it.Status) !== 'Aprovado') return; // v19: só item aprovado entra no checklist
    if (modelos.indexOf(String(it.Modelo).trim()) < 0) return;
    var fi = PM_ORDEM_FREQ.indexOf(String(it.Freq).trim());
    if (fi < 0 || fi > r) return;
    out.push(it);
  });
  return out;
}

// Valida a lista enviada contra os itens exigidos. Puro. Devolve '' ou a mensagem.
function pmChecklistValidar_(enviados, exigidos) {
  var porId = {}, vistos = {};
  exigidos.forEach(function(it) { porId[String(it.ID_Item).trim()] = it; });
  for (var i = 0; i < enviados.length; i++) {
    var e = enviados[i] || {}, id = String(e.ID_Item === undefined ? '' : e.ID_Item).trim();
    if (!own_(porId, id)) return 'Item fora do checklist desta OS: ' + id;
    if (own_(vistos, id)) return 'Item repetido na lista: ' + id;
    vistos[id] = 1;
    if (PM_RESULTADOS.indexOf(e.Resultado) < 0) return 'Resultado inválido no item ' + id + ' (use OK, CORRIGI, CORRETIVA, PARAR ou NA).';
    if (e.Resultado !== 'OK' && e.Resultado !== 'NA' && String(e.Observacao || '').trim().length < 3) return 'Descreva o problema no item ' + id + ' (observação obrigatória em REPARADO e NOK; "Não se aplica" não exige).';
    if (String(e.Observacao || '').length > 1000) return 'Observação longa demais no item ' + id + '.';
    if (e.Foto_URL) return 'Foto por item não é aceita: anexe as fotos ao plano.';
  }
  return '';
}

// Fotos do PLANO (não do item): até 10 links do Drive. Ficam como JSON em Foto_URL da primeira linha gravada da ocorrência.
var PM_FOTO_RE = /^https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_\-]+\/view$/;
function pmFotosValidar_(fotos) {
  if (fotos === undefined || fotos === null) return '';
  if (!Array.isArray(fotos) || fotos.length > 10) return 'Fotos do plano inválidas (máx. 10).';
  for (var i = 0; i < fotos.length; i++) if (!PM_FOTO_RE.test(String(fotos[i]))) return 'Endereço de foto inválido.';
  return '';
}
function pmFotosLista_(v) {
  v = String(v === undefined || v === null ? '' : v).trim();
  if (!v) return [];
  if (v.charAt(0) === '[') { try { var a = JSON.parse(v); return Array.isArray(a) ? a.filter(function(u) { return PM_FOTO_RE.test(String(u)); }) : []; } catch (e) { return []; } }
  return PM_FOTO_RE.test(v) ? [v] : [];
}
function pmFotosUniao_(a, b) { var r = a.slice(); b.forEach(function(u) { if (r.indexOf(u) < 0) r.push(u); }); return r; }

// POST pmGravarChecklist — única porta de escrita em ExecucaoItens (v18 tirou o append genérico).
// d: { chave:'ID_Maquina|AAAA-MM-DD', itens:[{ID_Item,Resultado,Observacao}], fotos:[urlsDoDrive], finalizar:bool, manutentor, feitaEm?, osNumero? }
// Só a ocorrência que existe na grade de PM é aceita. CORRETIVA/PARAR abrem O.S. corretiva (PARAR = prioridade 1).
// A OS do PM só conta como feita (Feita_Em) quando finalizar=true e TODOS os itens exigidos têm resultado.
function pmGravarChecklist(sess, d) {
  var usuario = sess ? sess.nome : String(d.usuario || '');
  var m = /^(.+)\|(\d{4}-\d{2}-\d{2})$/.exec(String(d.chave || '').trim());
  if (!m || !PMMotor.dataValida(m[2])) return vErro_('Chave inválida (use ID_Maquina|AAAA-MM-DD).');
  var chave = m[1] + '|' + m[2], idMaq = m[1], venc = m[2];
  if (!Array.isArray(d.itens) || d.itens.length > 600) return vErro_('Lista de itens inválida (máx. 600).');
  var erroFotos = pmFotosValidar_(d.fotos);
  if (erroFotos) return vErro_(erroFotos);
  var fotosNovas = Array.isArray(d.fotos) ? d.fotos.map(String) : [];
  var canon = manutentorCanonico_(d.manutentor);
  if (!canon) return vErro_('Manutentor inválido: escolha um usuário ativo de Manutenção ou Administração.');
  var hoje = pmHoje_(), feitaEm = String(d.feitaEm || hoje).trim();
  if (d.finalizar === true && (!PMMotor.dataValida(feitaEm) || feitaEm > hoje)) return vErro_('Data de conclusão inválida ou futura.');
  if (d.finalizar === true) {
    var chkH = baixaValidar_({ manutentor: canon, desc: 'x', data: feitaEm, ini: d.ini, fim: d.fim, viradaMeiaNoite: d.viradaMeiaNoite === true, parada: 0 }, hoje);
    if (chkH.erro) return chkH.erro;
  }
  var osNum = String(d.osNumero || '').trim();
  if (osNum && !/^PL-\d{1,8}$/.test(osNum)) return vErro_('Número de O.S. inválido.');

  var res = comLock(function() {
    var shE = getSheet('execItens');
    var cE = cabecalho_(shE, SCHEMAS.ExecucaoItens);
    if (cE.falta.length) return erroMigracao_(cE.falta, 'ExecucaoItens');
    var shP = getSheet('planejadas');
    var cP = cabecalho_(shP, ['PL_Numero', 'Sala', 'Maquina', 'Tag_Maquina', 'Tipo', 'Prioridade', 'Prazo_Limite', 'Horas_Turno', 'Descricao_Planejada', 'Status', 'Criado_Em']);
    if (cP.falta.length) return erroMigracao_(cP.falta, 'OS_Planejadas');

    var maq = null;
    sheetToObjects(getSheet('maquinas')).forEach(function(x) { if (String(x.ID_Maquina).trim() === idMaq) maq = x; });
    if (!maq) return vErro_('ID_Maquina não existe em Maquinas: ' + idMaq, 'NOTFOUND');

    var planos = [];
    sheetToObjects(getSheet('planosPM')).forEach(function(r) {
      if (String(r.ID_Maquina).trim() !== idMaq || !ativoSim_(r.Ativo)) return;
      var p = { id: String(r.ID_Plano).trim(), maquina: idMaq, freq: String(r.Freq).trim().toUpperCase(), primeira: String(r.Primeira).trim(),
                ciclo: r.Ciclo_Dias, tol: r.Tol_Dias, ativo: true, modelo: String(r.Modelo || '').trim() };
      if (!PMMotor.validar(p)) planos.push(p);
    });
    var occ = null;
    PMMotor.gerar(planos, venc).forEach(function(o) { if (o.chave === chave) occ = o; });
    if (!occ) return vErro_('Esta chave não existe na grade de PM (máquina/data sem plano ativo).', 'NOTFOUND');
    var modelos = [];
    planos.forEach(function(p) { if (occ.planos.indexOf(p.id) >= 0 && p.modelo && modelos.indexOf(p.modelo) < 0) modelos.push(p.modelo); });
    if (!modelos.length) return vErro_('Os planos desta ocorrência não têm Modelo definido.');

    var itensTodos = sheetToObjects(getSheet('modelosItens'));
    var exigidos = pmItensExigidos_(modelos, occ.freq, itensTodos);
    if (!exigidos.length) {
      var pend = itensTodos.filter(function(it) {
        return ativoSim_(it.Ativo) && modelos.indexOf(String(it.Modelo).trim()) >= 0 && pmStatusItem_(it.Status) !== 'Aprovado';
      }).length;
      return vErro_(pend
        ? 'Nenhum item APROVADO para ' + modelos.join(', ') + ' na frequência ' + occ.freq + ' (' + pend + ' item(ns) aguardando aprovação).'
        : 'Nenhum item de checklist cadastrado para ' + modelos.join(', ') + ' na frequência ' + occ.freq + '.');
    }
    var erroLista = pmChecklistValidar_(d.itens, exigidos);
    if (erroLista) return vErro_(erroLista);

    var dados = shE.getDataRange().getValues(), h = dados[0];
    var iCh = h.indexOf('Chave'), iId = h.indexOf('ID_Exec'), iFe = h.indexOf('Feita_Em'), iRes = h.indexOf('Resultado');
    var existentes = {}, linhasChave = [], jaFinal = false;
    for (var i = 1; i < dados.length; i++) {
      if (String(dados[i][iCh]).trim() !== chave) continue;
      existentes[String(dados[i][iId])] = { res: String(dados[i][iRes]), linha: i };
      linhasChave.push(i);
      if (String(dados[i][iFe]).trim()) jaFinal = true;
    }
    var novos = d.itens.filter(function(e) { return !own_(existentes, chave + '|' + String(e.ID_Item).trim()); });
    var conflito = d.itens.filter(function(e) { var x = existentes[chave + '|' + String(e.ID_Item).trim()]; return x && x.res !== e.Resultado; });
    if (conflito.length) return vErro_('Item já registrado com outro resultado: ' + String(conflito[0].ID_Item) + '. Só a administração corrige.', 'DUP');
    if (jaFinal && novos.length) return vErro_('Esta ocorrência já foi finalizada.', 'JA_FINALIZADA');

    var totalApos = linhasChave.length + novos.length;
    var faltam = [];
    if (d.finalizar === true) {
      var ja = {}; Object.keys(existentes).forEach(function(k) { ja[k] = 1; });
      novos.forEach(function(e) { ja[chave + '|' + String(e.ID_Item).trim()] = 1; });
      exigidos.forEach(function(it) { if (!ja[chave + '|' + String(it.ID_Item).trim()]) faltam.push(String(it.ID_Item).trim()); });
      if (faltam.length) return vErro_('Faltam ' + faltam.length + ' item(ns) para finalizar: ' + faltam.slice(0, 10).join(', ') + (faltam.length > 10 ? '…' : ''));
      if (jaFinal && !novos.length) return { ok: true, _info: { freq: occ.freq, maquina: maq.Nome, sala: maq.Sala, tag: maq.Tag || '' }, duplicataEvitada: true, gravados: 0, finalizada: true, corretivas: [] };
    }

    var porId = {}; exigidos.forEach(function(it) { porId[String(it.ID_Item).trim()] = it; });
    var agora = new Date().toISOString(), corretivas = [], linhasNovas = [];
    var plOrigem = '';
    Repo.listar('planejadas').forEach(function(r) { if (String(r.PM_Chave === undefined ? '' : r.PM_Chave).trim() === chave) plOrigem = String(r.PL_Numero); });
    novos.forEach(function(e) {
      var id = String(e.ID_Item).trim(), it = porId[id], osCor = '';
      if (e.Resultado === 'CORRETIVA' || e.Resultado === 'PARAR') {
        var parar = e.Resultado === 'PARAR';
        var prazo = parar ? hoje : pmSomaDias_(hoje, PM_PRAZO_CORRETIVA_DIAS);
        var r = appendComNumero_('planejadas', 'PL_Numero', 'PL-', {
          Sala: maq.Sala, Maquina: maq.Nome, Tag_Maquina: maq.Tag || '', Tipo: 'Corretiva', Prioridade: parar ? '1' : '2',
          Prazo_Limite: prazo, Horas_Turno: 10, Status: 'Pendente', Criado_Em: agora,
          Descricao_Planejada: '[PM ' + chave + (plOrigem ? ' · origem ' + plOrigem : '') + '] ' + String(it.Descricao).trim() + ' — ' + String(e.Observacao).trim()
        });
        if (!r.ok) throw new Error('Falha ao abrir a corretiva do item ' + id + ': ' + (r.error || ''));
        osCor = r.numero; corretivas.push({ item: id, os: r.numero, prioridade: parar ? '1' : '2' });
      }
      var reg = {
        ID_Exec: chave + '|' + id, OS_Numero: osNum, Chave: chave, ID_Maquina: idMaq, Venc: venc, Tol_Ate: occ.tolAte,
        Feita_Em: '', Manutentor: canon, Modelo: String(it.Modelo).trim(), Disciplina: String(it.Disciplina).trim(),
        Ordem: it.Ordem, Item: String(it.Descricao).trim(), Resultado: e.Resultado, Observacao: String(e.Observacao || '').trim(),
        Foto_URL: String(e.Foto_URL || ''), OS_Corretiva: osCor, Criado_Em: agora, Idempotency_Key: ''
      };
      linhasNovas.push(h.map(function(c) { return reg[c] !== undefined ? reg[c] : ''; }));
    });
    if (d.finalizar === true) {
      var cFe = iFe + 1;
      linhasNovas.forEach(function(l) { l[iFe] = feitaEm; });
      linhasChave.forEach(function(li) { shE.getRange(li + 1, cFe).setNumberFormat('@').setValue(feitaEm); });
    }
    var iFoto = h.indexOf('Foto_URL');
    if (fotosNovas.length && iFoto >= 0) {
      if (linhasNovas.length) {
        linhasNovas[0][iFoto] = JSON.stringify(pmFotosUniao_([], fotosNovas));
      } else if (linhasChave.length) {
        var li0 = linhasChave[0], ant = pmFotosLista_(dados[li0][iFoto]);
        shE.getRange(li0 + 1, iFoto + 1).setNumberFormat('@').setValue(JSON.stringify(pmFotosUniao_(ant, fotosNovas)));
      }
    }
    if (linhasNovas.length) shE.getRange(shE.getLastRow() + 1, 1, linhasNovas.length, h.length).setValues(linhasNovas);
    return { ok: true, _info: { freq: occ.freq, maquina: maq.Nome, sala: maq.Sala, tag: maq.Tag || '' }, fotos: fotosNovas.length, gravados: linhasNovas.length, ja_registrados: d.itens.length - novos.length, total: totalApos,
             exigidos: exigidos.length, finalizada: d.finalizar === true, corretivas: corretivas };
  });
  if (res.ok && d.finalizar === true && res.finalizada) {
    res.os = pmConcluirOSDoPlano_(sess, d, chave, canon, feitaEm, res, fotosNovas);
  }
  delete res._info;
  logGravacao(usuario, 'pmGravarChecklist', 'execItens', chave, res.ok ? 'sucesso' : 'falha', res.error || ((res.gravados || 0) + ' item(ns)' + (res.os && res.os.numero ? ' · ' + res.os.numero : '')));
  return res;
}

// ── v24 — Checklist da ocorrência (SÓ LEITURA) ───────────────────────────────────────────────────────
// GET pmChecklistTela?chave=ID_Maquina|AAAA-MM-DD (P_OPER): o plano que o manutentor abre ao clicar na máquina em
// Planejadas → Preventivas. Mesma regra do pmGravarChecklist: itens ATIVOS e APROVADOS do(s) modelo(s) dos planos da
// ocorrência, com Freq <= frequência da ocorrência (cascata Q<M<T<S<A). Devolve também o que já foi gravado (retomar).
// Puro (sem planilha): recebe as linhas. Devolve { ok:true, ... } ou vErro_.
function pmOSDaChave_(rows, chave) {
  var o = '';
  (rows || []).forEach(function(r) { if (String(r.PM_Chave === undefined ? '' : r.PM_Chave).trim() === chave) o = String(r.PL_Numero); });
  return o;
}
function pmOSConcluida_(rows, chave) {
  var ok = false;
  (rows || []).forEach(function(r) { if (String(r.PM_Chave === undefined ? '' : r.PM_Chave).trim() === chave && ehConcluida_(r.Status)) ok = true; });
  return ok;
}
function pmChecklistTelaCalc_(planosRows, maquinasRows, itensRows, execRows, chave, hoje, planejadasRows) {
  var m = /^(.+)\|(\d{4}-\d{2}-\d{2})$/.exec(String(chave || '').trim());
  if (!m || !PMMotor.dataValida(m[2])) return vErro_('Chave inválida (use ID_Maquina|AAAA-MM-DD).');
  var ch = m[1] + '|' + m[2], idMaq = m[1], venc = m[2];
  var maq = null;
  maquinasRows.forEach(function(x) { if (String(x.ID_Maquina).trim() === idMaq) maq = x; });
  if (!maq) return vErro_('ID_Maquina não existe em Maquinas: ' + idMaq, 'NOTFOUND');
  var planos = [];
  planosRows.forEach(function(r) {
    if (String(r.ID_Maquina).trim() !== idMaq || !ativoSim_(r.Ativo)) return;
    var p = { id: String(r.ID_Plano).trim(), maquina: idMaq, freq: String(r.Freq).trim().toUpperCase(), primeira: String(r.Primeira).trim(),
              ciclo: r.Ciclo_Dias, tol: r.Tol_Dias, ativo: true, modelo: String(r.Modelo || '').trim() };
    if (!PMMotor.validar(p)) planos.push(p);
  });
  var occ = null;
  PMMotor.gerar(planos, venc).forEach(function(o) { if (o.chave === ch) occ = o; });
  if (!occ) return vErro_('Esta chave não existe na grade de PM (máquina/data sem plano ativo).', 'NOTFOUND');
  var modelos = [];
  planos.forEach(function(p) { if (occ.planos.indexOf(p.id) >= 0 && p.modelo && modelos.indexOf(p.modelo) < 0) modelos.push(p.modelo); });
  if (!modelos.length) return vErro_('Os planos desta ocorrência não têm Modelo definido.');
  var exigidos = pmItensExigidos_(modelos, occ.freq, itensRows);
  var aguardando = itensRows.filter(function(it) {
    return ativoSim_(it.Ativo) && modelos.indexOf(String(it.Modelo).trim()) >= 0 && pmStatusItem_(it.Status) !== 'Aprovado' &&
           PM_ORDEM_FREQ.indexOf(String(it.Freq).trim()) >= 0 && PM_ORDEM_FREQ.indexOf(String(it.Freq).trim()) <= PM_ORDEM_FREQ.indexOf(occ.freq);
  }).length;
  var feitos = {}, finalizada = false, feitaEm = '', manutentor = '', fotos = [];
  execRows.forEach(function(e) {
    if (String(e.Chave === undefined ? '' : e.Chave).trim() !== ch) return;
    var pre = ch + '|', id = String(e.ID_Exec === undefined ? '' : e.ID_Exec).trim();
    if (id.indexOf(pre) !== 0) return;
    feitos[id.substring(pre.length)] = { Resultado: String(e.Resultado || ''), Observacao: String(e.Observacao || ''), OS_Corretiva: String(e.OS_Corretiva || '') };
    fotos = pmFotosUniao_(fotos, pmFotosLista_(e.Foto_URL));
    var fe = String(e.Feita_Em === undefined ? '' : e.Feita_Em).trim();
    if (fe) { finalizada = true; feitaEm = fe; }
    if (e.Manutentor) manutentor = String(e.Manutentor);
  });
  var ordDisc = { Mecanico: 0, Eletrico: 1 };
  var itens = exigidos.map(function(it) {
    var id = String(it.ID_Item).trim(), f = own_(feitos, id) ? feitos[id] : null;
    return { ID_Item: id, Disciplina: String(it.Disciplina).trim(), Ordem: Number(it.Ordem) || 0, Sistema: pmTxt_(it.Sistema),
             Descricao: String(it.Descricao).trim(), Freq: String(it.Freq).trim(), Obs_PCM: pmTxt_(it.Obs_PCM), Seguranca_EPI: pmTxt_(it.Seguranca_EPI),
             Resultado: f ? f.Resultado : '', Observacao: f ? f.Observacao : '', OS_Corretiva: f ? f.OS_Corretiva : '' };
  });
  itens.sort(function(a, b) { return ((ordDisc[a.Disciplina] || 0) - (ordDisc[b.Disciplina] || 0)) || (a.Ordem - b.Ordem); });
  if (!itens.length) {
    return vErro_(aguardando
      ? 'Nenhum item APROVADO para ' + modelos.join(', ') + ' na frequência ' + occ.freq + ' (' + aguardando + ' item(ns) aguardando aprovação).'
      : 'Nenhum item de checklist cadastrado para ' + modelos.join(', ') + ' na frequência ' + occ.freq + '.');
  }
  return { ok: true, chave: ch, hoje: hoje, maquina_id: idMaq, maquina: maq.Nome || '', tag: maq.Tag || '', sala: maq.Sala || '',
           freq: occ.freq, venc: venc, tolAte: occ.tolAte, planos: occ.planos, modelos: modelos, itens: itens,
           aguardandoAprovacao: aguardando, os: pmOSDaChave_(planejadasRows, ch), osConcluida: pmOSConcluida_(planejadasRows, ch), fotos: fotos, finalizada: finalizada, feitaEm: feitaEm, manutentor: manutentor };
}

function pmChecklistTela_(chave) {
  return pmChecklistTelaCalc_(sheetToObjects(getSheet('planosPM')), sheetToObjects(getSheet('maquinas')),
                              sheetToObjects(getSheet('modelosItens')), sheetToObjects(getSheet('execItens')), chave, pmHoje_(),
                              Repo.listar('planejadas'));
}

// ═════════════════════════════════════════════════════════════════
// v25 — O.S. PREVENTIVA (PL) gerada pelo motor de PM e concluída pelo checklist
//   • pmGerarOS_: 10 dias antes do vencimento cria uma PL (Tipo Preventiva, Prioridade 3, Prazo = vencimento) em OS_Planejadas com PM_Chave
//     = "ID_Maquina|AAAA-MM-DD". Idempotente pela PM_Chave. Atrasadas só dos últimos 30 dias (não inunda no 1º uso). Plano maior absorve o menor.
//   • Finalizar o checklist conclui a PL por concluirOS (vira OS-xxxx em Ordens_Executadas, com horário/duração). Sem PL ainda, cria na hora.
//   • Baixa manual de PL de plano é recusada (PM_CHECKLIST): só o checklist conclui.
//   • Acesso a dados de código novo passa por Repo (hoje Sheets; ponto único de troca para SQL no futuro).
// ═════════════════════════════════════════════════════════════════
// Fase de TESTE: geração automática (gatilho) DESLIGADA. Só o botão "Gerar O.S. agora" cria O.S. preventivas.
// Quando validar tudo e limpar os dados de teste (pmLimparTesteApagar), troque para true, publique e rode pmCriarTriggerPreventivas().
// A liberação vive em Configuracoes (PM_GERACAO_AUTOMATICA = Sim/Nao), controlada só pelo login admin (painel Planos → Modelos → Abrir itens).
function pmLiberado_() { return pmCfgGet_('PM_GERACAO_AUTOMATICA').toLowerCase() === 'sim'; }
var PM_OS_ANTECEDENCIA = 10, PM_OS_JANELA_ATRASO = 30, PM_OS_MAX_POR_RODADA = 60;
var PM_FREQ_NOME_ = { Q: 'Quinzenal', M: 'Mensal', T: 'Trimestral', S: 'Semestral', A: 'Anual' };
var PM_CONCLUINDO_ = '';

var Repo = {
  listar: function(chave) { return sheetToObjects(getSheet(chave)); },
  inserirComNumero: function(chave, colunaId, prefixo, obj) { return appendComNumero_(chave, colunaId, prefixo, obj); }
};

function pmOSDescricao_(maquina, chave, freq) { return '[PM ' + chave + '] Preventiva ' + (PM_FREQ_NOME_[freq] || freq) + ' — ' + maquina; }

// Puro. itens = pmPrevisao_().itens; planejadasRows = linhas de OS_Planejadas. Devolve as PL a criar.
function pmGerarOSCalc_(itens, planejadasRows) {
  var tem = {};
  planejadasRows.forEach(function(r) { var k = String(r.PM_Chave === undefined ? '' : r.PM_Chave).trim(); if (k) tem[k] = 1; });
  var vistos = {};
  return itens.filter(function(i) {
    if (i.situacao === 'absorvida' || own_(tem, i.chave) || own_(vistos, i.chave)) return false;
    vistos[i.chave] = 1; return true;
  }).map(function(i) {
    return { chave: i.chave, Sala: i.sala, Maquina: i.maquina, Tag_Maquina: i.tag, Tipo: 'Preventiva', Prioridade: '3', Prazo_Limite: i.venc,
             Horas_Turno: 10, Descricao_Planejada: pmOSDescricao_(i.maquina, i.chave, i.freq), Status: 'Pendente', PM_Chave: i.chave };
  });
}

function pmGerarOS_(usuario) {
  var hoje = pmHoje_(), prev = pmPrevisao_(PM_OS_ANTECEDENCIA, pmSomaDias_(hoje, -PM_OS_JANELA_ATRASO));
  if (!prev.ok) return prev;
  var res = comLock(function() {
    var c = cabecalho_(getSheet('planejadas'), ['PL_Numero', 'Tipo', 'Status', 'Prazo_Limite', 'PM_Chave']);
    if (c.falta.length) return erroMigracao_(c.falta, 'OS_Planejadas');
    var novas = pmGerarOSCalc_(prev.itens, Repo.listar('planejadas')), agora = new Date().toISOString(), criadas = [];
    novas.slice(0, PM_OS_MAX_POR_RODADA).forEach(function(o) {
      var chave = o.chave; delete o.chave; o.Criado_Em = agora;
      var r = Repo.inserirComNumero('planejadas', 'PL_Numero', 'PL-', o);
      if (!r.ok) throw new Error('Falha ao criar a O.S. de ' + chave + ': ' + (r.error || ''));
      criadas.push(r.numero);
    });
    return { ok: true, criadas: criadas.length, restantes: novas.length - criadas.length, truncadoPrevisao: !!prev.truncado, lista: criadas.slice(0, 50) };
  });
  logGravacao(usuario || 'sistema', 'pmGerarOS', 'planejadas', '', res.ok ? 'sucesso' : 'falha', res.error || (res.criadas + ' O.S.'));
  return res;
}

// Trigger diário (instalado por pmCriarTriggerPreventivas). Só registra no log.
function pmGerarOSDiaria() {
  if (!pmLiberado_()) { Logger.log('Geração automática desligada (PM_GERACAO_AUTOMATICA = Nao). Nada criado.'); return; }
  var r = pmGerarOS_('trigger');
  var txt = r.ok ? ('O.S. preventivas criadas: ' + r.criadas + (r.restantes ? ' (restam ' + r.restantes + ' para a próxima rodada)' : '')) : ('FALHA: ' + (r.error || ''));
  Logger.log(txt);
  try { comLock(function() { pmCfgSet_('PM_ULTIMA_EXECUCAO', agoraTxt_() + ' — ' + txt, 'Último resultado da geração automática de preventivas'); return { ok: true }; }); } catch (e) {}
}

// Rode UMA vez no editor: instala o gatilho diário (5h). Idempotente: remove o anterior do mesmo nome.
function pmCriarTriggerPreventivas() {
  // Alternativa de editor ao botão "Liberar" do painel (mesmo efeito: instala o gatilho e liga a flag). Só use se o painel pedir autorização.
  pmInstalarTrigger_();
  comLock(function() { pmCfgSet_('PM_GERACAO_AUTOMATICA', 'Sim', 'Geração automática de O.S. preventivas (Sim/Nao)'); pmCfgSet_('PM_LIBERADO_POR', 'editor em ' + agoraTxt_(), 'Quem liberou a geração automática'); return { ok: true }; });
  Logger.log('Gatilho diário de O.S. preventivas instalado (5h) e geração automática LIGADA.');
}
function pmInstalarTrigger_() {
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'pmGerarOSDiaria') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pmGerarOSDiaria').timeBased().everyDays(1).atHour(5).inTimezone(PM_TZ).create();
}
function pmRemoverTrigger_() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'pmGerarOSDiaria') { ScriptApp.deleteTrigger(t); n++; } });
  return n;
}

// ── Limpeza dos dados de TESTE de preventiva (só enquanto PM_GERACAO_AUTOMATICA = false) ──
// Apaga: O.S. planejadas de plano (PM_Chave) e as corretivas abertas por checklist ("[PM ..."), as O.S. executadas geradas por elas
// e TODAS as linhas de ExecucaoItens. Fotos no Drive não são apagadas. Rode primeiro pmLimparTestePreview() (só conta).
function pmLimpezaCalc_(pl, ord, ex) {
  function ix(a, n) { return a.length ? a[0].indexOf(n) : -1; }
  var iN = ix(pl, 'PL_Numero'), iC = ix(pl, 'PM_Chave'), iD = ix(pl, 'Descricao_Planejada');
  var rPL = [], nums = {};
  for (var i = 1; i < pl.length; i++) {
    var ch = String(pl[i][iC] === undefined ? '' : pl[i][iC]).trim(), de = String(pl[i][iD] === undefined ? '' : pl[i][iD]);
    if (ch || de.indexOf('[PM ') === 0) { rPL.push(i + 1); nums[String(pl[i][iN]).trim()] = 1; }
  }
  var iR = ix(ord, 'OS_Origem_Ref'), rOrd = [];
  for (var j = 1; j < ord.length; j++) if (own_(nums, String(ord[j][iR]).trim())) rOrd.push(j + 1);
  var iE = ix(ex, 'ID_Exec'), rEx = [];
  for (var k = 1; k < ex.length; k++) if (String(ex[k][iE] === undefined ? '' : ex[k][iE]).trim()) rEx.push(k + 1);
  return { pl: rPL, ord: rOrd, ex: rEx };
}
function pmLimparTeste_(real) {
  if (pmLiberado_()) return { ok: false, error: 'Bloqueado: a geração automática já está liberada. Pause-a antes de limpar.' };
  return comLock(function() {
    var shP = getSheet('planejadas'), shO = getSheet('ordens'), shE = getSheet('execItens');
    var dE = shE.getDataRange().getValues();
    var c = pmLimpezaCalc_(shP.getDataRange().getValues(), shO.getDataRange().getValues(), dE);
    var fotos = pmFotosDeLinhas_(dE, c.ex);
    if (real) {
      [[shE, c.ex], [shO, c.ord], [shP, c.pl]].forEach(function(par) {
        par[1].slice().sort(function(a, b) { return b - a; }).forEach(function(n) {
          try { par[0].deleteRow(n); } catch (e) { par[0].getRange(n, 1, 1, par[0].getLastColumn()).clearContent(); }
        });
      });
    }
    var apagadas = 0;
    if (real) fotos.forEach(function(u) {
      try { DriveApp.getFileById(u.split('/d/')[1].split('/')[0]).setTrashed(true); apagadas++; } catch (e) {}
    });
    return { ok: true, real: !!real, planejadas: c.pl.length, executadas: c.ord.length, execItens: c.ex.length, fotos: fotos.length, fotosLixeira: apagadas };
  });
}
// Puro. Fotos (URLs do Drive, sem repetir) das linhas de ExecucaoItens indicadas (n° de linha 1-based, cabeçalho = 1).
function pmFotosDeLinhas_(dados, linhas) {
  var iF = dados.length ? dados[0].indexOf('Foto_URL') : -1, vistos = {}, out = [];
  if (iF < 0) return out;
  linhas.forEach(function(n) {
    pmFotosLista_(dados[n - 1][iF]).forEach(function(u) { if (!own_(vistos, u)) { vistos[u] = 1; out.push(u); } });
  });
  return out;
}
function pmLimparTestePreview() { Logger.log(JSON.stringify(pmLimparTeste_(false))); }
function pmLimparTesteApagar() { var r = pmLimparTeste_(true); Logger.log(JSON.stringify(r)); logGravacao('editor', 'pmLimparTeste', 'planejadas', '', r.ok ? 'sucesso' : 'falha', r.error || JSON.stringify(r)); }



// ═════════════════════════════════════════════════════════════════
// v26 — Ferramentas exclusivas do login "admin", ativos ocultos, liberação das preventivas
// ═════════════════════════════════════════════════════════════════
function pmEhSuper_(sess) { return !!sess && sess.tipo === P_ADM && String(sess.login || '').trim().toLowerCase() === 'admin'; }

function pmCfgGet_(chave) {
  var v = '';
  Repo.listar('configuracoes').forEach(function(x) { if (String(x.Chave).trim() === chave) v = String(x.Valor === undefined || x.Valor === null ? '' : x.Valor); });
  return v;
}
// Só dentro de comLock. Atualiza a ÚLTIMA linha da chave ou cria uma.
function pmCfgSet_(chave, valor, desc) {
  var sh = getSheet('configuracoes'), data = sh.getDataRange().getValues(), h = data[0];
  var iC = h.indexOf('Chave'), iV = h.indexOf('Valor'), iD = h.indexOf('Descricao'), iA = h.indexOf('Atualizado_Em'), alvo = -1;
  for (var i = 1; i < data.length; i++) if (String(data[i][iC]).trim() === chave) alvo = i + 1;
  var agora = new Date().toISOString();
  if (alvo > 0) {
    sh.getRange(alvo, iV + 1).setValue(valor);
    if (iA >= 0) sh.getRange(alvo, iA + 1).setValue(agora);
  } else {
    var linha = h.map(function(c) { return c === 'Chave' ? chave : c === 'Valor' ? valor : c === 'Descricao' ? (desc || '') : c === 'Atualizado_Em' ? agora : ''; });
    sh.appendRow(linha);
  }
}

// ── Ativos ocultos (só some das telas de preventiva; não afeta abertura de O.S.) ──
function pmOcultosLer_() {
  var raw = pmCfgGet_('PM_ATIVOS_OCULTOS'), o = {};
  if (!raw) return o;
  try { var j = JSON.parse(raw); if (j && typeof j === 'object' && !Array.isArray(j)) o = j; } catch (e) {}
  return o;
}
// Puro. d = { ids:[...], ocultar:bool, motivo? } | { todos:true, ocultar:false }.
function pmOcultarCalc_(atual, d, maquinasRows, planosRows, quem, quando) {
  var novo = {}; Object.keys(atual).forEach(function(k) { novo[k] = atual[k]; });
  if (d && d.todos === true && d.ocultar === false) { var n = Object.keys(novo).length; return { ok: true, ocultos: {}, alterados: n }; }
  if (!d || !Array.isArray(d.ids) || !d.ids.length || d.ids.length > 300) return vErro_('Lista de ativos inválida (1 a 300).');
  if (typeof d.ocultar !== 'boolean') return vErro_('Informe ocultar true/false.');
  var existe = {}; maquinasRows.forEach(function(m) { existe[String(m.ID_Maquina).trim()] = 1; });
  var comPlano = {}; planosRows.forEach(function(p) { if (ativoSim_(p.Ativo)) comPlano[String(p.ID_Maquina).trim()] = 1; });
  var motivo = String(d.motivo === undefined || d.motivo === null ? '' : d.motivo).replace(/\s+/g, ' ').trim().slice(0, 80);
  var alt = 0, bloqueados = [];
  for (var i = 0; i < d.ids.length; i++) {
    var id = String(d.ids[i]).trim();
    if (!id || !own_(existe, id)) return vErro_('Ativo não existe: ' + id);
    if (d.ocultar) {
      if (own_(comPlano, id)) { bloqueados.push(id); continue; }
      if (!own_(novo, id)) alt++;
      novo[id] = { motivo: motivo, por: quem || '', em: quando || '' };
    } else if (own_(novo, id)) { delete novo[id]; alt++; }
  }
  if (bloqueados.length && !alt) return vErro_('Ativo com plano ativo não pode ser ocultado: ' + bloqueados.join(', ') + '. Desative o plano antes.');
  return { ok: true, ocultos: novo, alterados: alt, bloqueados: bloqueados };
}
function pmOcultar(sess, d) {
  var res = comLock(function() {
    var r = pmOcultarCalc_(pmOcultosLer_(), d, Repo.listar('maquinas'), Repo.listar('planosPM'), sess ? sess.nome : '', agoraTxt_());
    if (!r.ok) return r;
    pmCfgSet_('PM_ATIVOS_OCULTOS', JSON.stringify(r.ocultos), 'Ativos ocultos das telas de preventiva (JSON)');
    return { ok: true, alterados: r.alterados, bloqueados: r.bloqueados || [], ocultos: r.ocultos };
  });
  logGravacao(sess ? sess.nome : '', 'pmOcultar', 'configuracoes', '', res.ok ? 'sucesso' : 'falha', res.error || (res.alterados + ' ativo(s)'));
  return res;
}

// ── Painel do admin: prévia → confirmação digitada → execução ──
var PM_FRASES_ = { limpar_testes: 'APAGAR TESTE', apagar_modelo: 'APAGAR ITENS', liberar: 'LIBERAR', pausar: 'PAUSAR', renomear_modelo: 'RENOMEAR' };

// Puro. ctx = { limpeza:{pl,ord,ex}, colsFalta:[], planos:[...], itens:[...], exec:n, simulacao:{novas,amostra}, trigger:bool }.
function pmProntidaoCalc_(ctx) {
  var bloq = [], av = [], ok = [];
  var nTeste = ctx.limpeza.pl.length + ctx.limpeza.ord.length + ctx.limpeza.ex.length;
  if (nTeste) bloq.push('Ainda há dados de teste (' + ctx.limpeza.pl.length + ' O.S. planejada(s), ' + ctx.limpeza.ord.length + ' executada(s), ' + ctx.limpeza.ex.length + ' linha(s) de execução). Use “Limpar testes de execução”.'); else ok.push('Nenhum dado de teste de execução.');
  if (ctx.colsFalta.length) bloq.push('Faltam colunas no banco (' + ctx.colsFalta.join(', ') + '). Rode pmCriarAbas().'); else ok.push('Colunas do banco conferem.');
  var ativos = ctx.planos.filter(function(p) { return ativoSim_(p.Ativo); });
  if (!ativos.length) bloq.push('Nenhum plano ativo de manutenção.'); else ok.push(ativos.length + ' plano(s) ativo(s).');
  var aprov = {}, rasc = {};
  ctx.itens.forEach(function(i) {
    if (!ativoSim_(i.Ativo)) return;
    var m = String(i.Modelo).trim(), st = pmStatusItem_(i.Status);
    if (st === 'Aprovado') aprov[m] = (aprov[m] || 0) + 1; else rasc[m] = (rasc[m] || 0) + 1;
  });
  var usados = {}; ativos.forEach(function(p) { usados[String(p.Modelo).trim()] = 1; });
  var semAprov = Object.keys(usados).filter(function(m) { return !aprov[m]; });
  var comRasc = Object.keys(usados).filter(function(m) { return rasc[m]; });
  if (semAprov.length) av.push(semAprov.length + ' modelo(s) em uso sem item aprovado: ' + semAprov.slice(0, 5).join('; ') + (semAprov.length > 5 ? '…' : '') + ' (a O.S. sai com checklist vazio).');
  if (comRasc.length) av.push(comRasc.length + ' modelo(s) em uso ainda com item em Rascunho/Revisão (não entram no checklist).');
  if (ctx.simulacao.novas > PM_OS_MAX_POR_RODADA) av.push('A 1ª rodada criaria ' + ctx.simulacao.novas + ' O.S.; o limite por rodada é ' + PM_OS_MAX_POR_RODADA + ' (o resto sai nos dias seguintes).');
  return { pronto: bloq.length === 0, bloqueios: bloq, avisos: av, ok: ok };
}

function pmAdminContexto_() {
  var shP = getSheet('planejadas'), shO = getSheet('ordens'), shE = getSheet('execItens');
  var limpeza = pmLimpezaCalc_(shP.getDataRange().getValues(), shO.getDataRange().getValues(), shE.getDataRange().getValues());
  var falta = [];
  [['modelosItens', SCHEMAS.ModelosItens], ['planejadas', ['PL_Numero', 'PM_Chave']]].forEach(function(p) { falta = falta.concat(cabecalho_(getSheet(p[0]), p[1]).falta); });
  var prev = pmPrevisao_(PM_OS_ANTECEDENCIA, pmSomaDias_(pmHoje_(), -PM_OS_JANELA_ATRASO)), novas = [];
  if (prev.ok) novas = pmGerarOSCalc_(prev.itens, Repo.listar('planejadas'));
  var trig = false;
  try { ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === 'pmGerarOSDiaria') trig = true; }); } catch (e) {}
  return { limpeza: limpeza, colsFalta: falta, planos: Repo.listar('planosPM'), itens: Repo.listar('modelosItens'), trigger: trig,
           simulacao: { novas: novas.length, amostra: novas.slice(0, 8).map(function(o) { return o.Descricao_Planejada + ' (prazo ' + o.Prazo_Limite + ')'; }), erro: prev.ok ? '' : (prev.error || '') } };
}

function pmAdminEstado_() {
  var ctx = pmAdminContexto_(), lib = pmLiberado_();
  return { ok: true, liberado: lib, trigger: ctx.trigger, liberadoPor: pmCfgGet_('PM_LIBERADO_POR'), ultimaExecucao: pmCfgGet_('PM_ULTIMA_EXECUCAO'),
           prontidao: pmProntidaoCalc_(ctx), simulacao: ctx.simulacao,
           testes: { planejadas: ctx.limpeza.pl.length, executadas: ctx.limpeza.ord.length, execItens: ctx.limpeza.ex.length } };
}

function pmModeloLinhas_(itensRows, modelo) {
  var alvo = normLower_(modelo).replace(/\s+/g, ' ').trim(), n = 0;
  itensRows.forEach(function(r) { if (normLower_(r.Modelo).replace(/\s+/g, ' ').trim() === alvo) n++; });
  return n;
}

// Prévia: devolve o que SERÁ feito, um token (5 min) e a frase que o admin tem de digitar.
function pmAdminPreview(sess, d) {
  var acao = String(d && d.acao || '');
  if (!own_(PM_FRASES_, acao)) return vErro_('Ação inválida.');
  var info = { ok: true, acao: acao, frase: PM_FRASES_[acao] }, lib = pmLiberado_(), modelo = '';
  if (acao === 'limpar_testes') {
    if (lib) return vErro_('Bloqueado: a geração automática está liberada. Pause-a antes.');
    var c = pmLimparTeste_(false); if (!c.ok) return c;
    info.contagem = { planejadas: c.planejadas, executadas: c.executadas, execItens: c.execItens, fotos: c.fotos };
  } else if (acao === 'apagar_modelo') {
    if (lib) return vErro_('Bloqueado: a geração automática está liberada. Pause-a antes.');
    modelo = String(d.modelo || '').trim(); if (!modelo) return vErro_('Informe o modelo.');
    var itens = Repo.listar('modelosItens'), n = pmModeloLinhas_(itens, modelo);
    if (!n) return vErro_('Modelo sem itens.');
    var alvo = normLower_(modelo).replace(/\s+/g, ' ').trim(), ex = 0;
    Repo.listar('execItens').forEach(function(r) { if (normLower_(r.Modelo).replace(/\s+/g, ' ').trim() === alvo) ex++; });
    if (ex) return vErro_('Este modelo já tem ' + ex + ' linha(s) de execução. Rode “Limpar testes de execução” primeiro.');
    var pl = 0; Repo.listar('planosPM').forEach(function(p) { if (ativoSim_(p.Ativo) && normLower_(p.Modelo).replace(/\s+/g, ' ').trim() === alvo) pl++; });
    info.contagem = { itens: n, planosAtivos: pl }; info.modelo = modelo;
  } else if (acao === 'renomear_modelo') {
    modelo = String(d.modelo || '').trim();
    var rn = pmRenomearContar_(modelo, d.novo); if (!rn.ok) return rn;
    info.contagem = rn.contagem; info.modelo = modelo; info.novo = rn.novo;
  } else if (acao === 'liberar') {
    if (lib) return vErro_('Já está liberado.');
    var est = pmAdminEstado_(); if (!est.prontidao.pronto) return { ok: false, code: 'VALIDATION', error: 'Há pendências que impedem a liberação.', estado: est };
    info.contagem = { simulacao: est.simulacao.novas };
  } else if (acao === 'pausar') {
    if (!lib) return vErro_('Já está pausado.');
  }
  var tk = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('pmadm_' + tk, JSON.stringify({ acao: acao, modelo: modelo, novo: info.novo || '', c: info.contagem || {}, login: sess.login }), 300);
  info.token = tk;
  return info;
}

function pmAdminExecutar(sess, d) {
  var acao = String(d && d.acao || ''), tk = String(d && d.token || '');
  if (!own_(PM_FRASES_, acao) || !/^[0-9a-f]{32}$/.test(tk)) return vErro_('Pedido inválido. Abra a prévia de novo.');
  var cache = CacheService.getScriptCache(), raw = cache.get('pmadm_' + tk);
  if (!raw) return vErro_('A confirmação expirou (5 min). Abra a prévia de novo.');
  var t; try { t = JSON.parse(raw); } catch (e) { return vErro_('Confirmação inválida.'); }
  if (t.acao !== acao || String(t.login) !== String(sess.login)) return vErro_('Confirmação não confere com a ação.');
  if (String(d.frase || '').trim() !== PM_FRASES_[acao]) return vErro_('Frase de confirmação incorreta. Digite exatamente: ' + PM_FRASES_[acao]);
  if ((acao === 'apagar_modelo' || acao === 'renomear_modelo') && String(d.modelo || '').trim() !== t.modelo) return vErro_('Modelo não confere com a prévia.');
  cache.remove('pmadm_' + tk); // uso único
  var res;
  if (acao === 'limpar_testes') {
    var c = pmLimparTeste_(false);
    if (!c.ok) return c;
    if (c.planejadas !== t.c.planejadas || c.executadas !== t.c.executadas || c.execItens !== t.c.execItens) return vErro_('Os dados mudaram desde a prévia. Nada foi apagado; abra a prévia de novo.');
    res = pmLimparTeste_(true);
  } else if (acao === 'apagar_modelo') {
    res = comLock(function() {
      if (pmLiberado_()) return vErro_('Bloqueado: a geração automática está liberada.');
      var sh = getSheet('modelosItens'), data = sh.getDataRange().getValues(), h = data[0], iM = h.indexOf('Modelo');
      var alvo = normLower_(t.modelo).replace(/\s+/g, ' ').trim(), linhas = [];
      for (var i = 1; i < data.length; i++) if (normLower_(data[i][iM]).replace(/\s+/g, ' ').trim() === alvo) linhas.push(i + 1);
      if (linhas.length !== t.c.itens) return vErro_('Os itens mudaram desde a prévia (' + linhas.length + ' ≠ ' + t.c.itens + '). Nada foi apagado.');
      var ex = 0; Repo.listar('execItens').forEach(function(r) { if (normLower_(r.Modelo).replace(/\s+/g, ' ').trim() === alvo) ex++; });
      if (ex) return vErro_('O modelo ganhou execuções. Nada foi apagado.');
      linhas.sort(function(a, b) { return b - a; }).forEach(function(n) { try { sh.deleteRow(n); } catch (e) { sh.getRange(n, 1, 1, sh.getLastColumn()).clearContent(); } });
      return { ok: true, apagados: linhas.length, modelo: t.modelo };
    });
  } else if (acao === 'renomear_modelo') {
    res = pmRenomearAplicar_(t.modelo, t.novo, t.c);
  } else if (acao === 'liberar') {
    var est = pmAdminEstado_();
    if (!est.prontidao.pronto) return { ok: false, code: 'VALIDATION', error: 'Há pendências que impedem a liberação.', estado: est };
    try { pmInstalarTrigger_(); }
    catch (e) { return vErro_('Não consegui criar o gatilho (' + e + '). Se for autorização, rode pmCriarTriggerPreventivas() uma vez no editor do Apps Script e aceite as permissões.'); }
    res = comLock(function() {
      pmCfgSet_('PM_GERACAO_AUTOMATICA', 'Sim', 'Geração automática de O.S. preventivas (Sim/Nao)');
      pmCfgSet_('PM_LIBERADO_POR', sess.nome + ' em ' + agoraTxt_(), 'Quem liberou a geração automática');
      return { ok: true, liberado: true };
    });
    if (!res.ok) { try { pmRemoverTrigger_(); } catch (e2) {} }
  } else if (acao === 'pausar') {
    var rem = 0; try { rem = pmRemoverTrigger_(); } catch (e3) { return vErro_('Não consegui remover o gatilho (' + e3 + ').'); }
    res = comLock(function() {
      pmCfgSet_('PM_GERACAO_AUTOMATICA', 'Nao', 'Geração automática de O.S. preventivas (Sim/Nao)');
      pmCfgSet_('PM_LIBERADO_POR', 'pausado por ' + sess.nome + ' em ' + agoraTxt_(), 'Quem liberou a geração automática');
      return { ok: true, liberado: false, gatilhosRemovidos: rem };
    });
  }
  logGravacao(sess.nome, 'pmAdmin:' + acao, 'planejadas', t.modelo || '', res && res.ok ? 'sucesso' : 'falha', (res && (res.error || JSON.stringify(res))) || '');
  return res;
}

// Pós-checklist: conclui a PL da ocorrência (cria se não existir). Idempotente.
function pmConcluirOSDoPlano_(sess, d, chave, canon, feitaEm, res, fotos) {
  var pl = null;
  Repo.listar('planejadas').forEach(function(r) { if (String(r.PM_Chave === undefined ? '' : r.PM_Chave).trim() === chave) pl = r; });
  if (pl && ehConcluida_(pl.Status)) return { ok: true, numero: String(pl.PL_Numero), jaConcluida: true };
  if (!pl) {
    var info = res._info;
    if (!info) return { ok: false, error: 'O.S. do plano não encontrada e sem dados para criar. Rode a geração de O.S. e finalize de novo.' };
    var cr = comLock(function() {
      var o = { Sala: info.sala, Maquina: info.maquina, Tag_Maquina: info.tag, Tipo: 'Preventiva', Prioridade: '3', Prazo_Limite: chave.split('|')[1],
                Horas_Turno: 10, Descricao_Planejada: pmOSDescricao_(info.maquina, chave, info.freq), Status: 'Pendente', Criado_Em: new Date().toISOString(), PM_Chave: chave };
      var r = Repo.inserirComNumero('planejadas', 'PL_Numero', 'PL-', o);
      return r.ok ? { ok: true, numero: r.numero } : { ok: false, error: r.error || 'Falha ao criar a O.S.' };
    });
    if (!cr.ok) return cr;
    pl = { PL_Numero: cr.numero };
  }
  var corr = (res.corretivas || []).map(function(c) { return c.os; });
  var desc = 'Preventiva executada pelo checklist ' + chave + '. ' + (corr.length ? 'Corretivas abertas: ' + corr.join(', ') + '.' : 'Sem pendências.');
  PM_CONCLUINDO_ = chave;
  var r2;
  try {
    r2 = concluirOS(sess, { tipo: 'plan', numero: String(pl.PL_Numero), manutentor: canon, desc: desc, data: feitaEm, ini: d.ini, fim: d.fim,
                            viradaMeiaNoite: d.viradaMeiaNoite === true, parada: 0, semParada: true, fotos: fotos || [], usuario: sess ? sess.nome : '' });
  } finally { PM_CONCLUINDO_ = ''; }
  return r2 && r2.ok ? { ok: true, numero: String(pl.PL_Numero), os: r2.numero } : { ok: false, numero: String(pl.PL_Numero), error: (r2 && r2.error) || 'Falha ao concluir a O.S.' };
}


// Rodar UMA vez no editor do Apps Script: apaga os gatilhos (triggers) dos geradores antigos que foram removidos.
// Um gatilho cujo função não existe mais só gera erro diário por e-mail. Só mexe nos nomes listados abaixo.
function pmRemoverTriggersAntigos() {
  var alvo = ['rodarGeracaoPreventivasDiaria', 'gerarPreventivasAutomaticas', 'agendarPreventivasReal'];
  var apagados = 0;
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (alvo.indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); apagados++; Logger.log('🗑 trigger removido: ' + t.getHandlerFunction()); }
  });
  Logger.log('✅ ' + apagados + ' trigger(s) removido(s).');
}

// ── Importador dos modelos (3b) — v19 ────────────────────────────────────────
// Lê a planilha preenchida pelo PCM (Google Sheets, aba "Itens") e grava em ModelosItens com a MESMA regra do servidor.
// Tudo ou nada POR MODELO: um erro em qualquer linha de um modelo deixa o modelo inteiro de fora (checklist pela metade engana).
// Idempotente por ID_Item. Nunca apaga linha: "APAGAR" na Obs_PCM vira Ativo = Nao. v24: texto livre da Obs_PCM e a Seguranca_EPI são GRAVADOS nas colunas próprias (não alteram a Descricao).
// v19: item NOVO entra como Rascunho (só vai ao motor depois de Em revisao → Aprovado). Item existente cujo conteúdo muda volta p/ Rascunho.
//   Colunas da planilha: Freq (definida pelo PCM → Freq_Origem 'PCM') e/ou Freq_Sugerida (→ Freq com Freq_Origem 'Sugerida').
var PM_IMPORT_PLANILHA_ID  = '';    // cole aqui o ID da planilha do PCM (Google Sheets) antes de rodar
var PM_IMPORT_ABA          = 'Itens';
var PM_IMPORT_OBS_VIRA_DESCRICAO = false; // true = texto da Obs_PCM (≠ APAGAR) substitui a Descricao
var PM_IMPORT_MODELOS      = ['TFS ULMA'];  // piloto: só estes modelos (sem acento/caixa/pontuação). [] = todos
// Correções de digitação conhecidas: [padrão regex, troca, flags]. Vazio de propósito: preencha depois da prévia mostrar os erros reais.
var PM_IMPORT_CORRECOES    = [];

function pmChaveTexto_(t) { return normLower_(t).replace(/[^a-z0-9]+/g, ' ').trim(); }

// Limpeza determinística (idempotente): espaços, espaço antes de pontuação, ponto final, 1ª letra maiúscula, correções do PCM.
function pmLimparTexto_(t, correcoes) {
  var x = String(t === undefined || t === null ? '' : t).replace(/\s+/g, ' ').trim();
  x = x.replace(/\s+([,.;:!?])/g, '$1');
  (correcoes || []).forEach(function(c) { x = x.replace(new RegExp(c[0], c[2] || 'g'), c[1]); });
  x = x.replace(/[.\s]+$/, '');
  if (x) x = x.charAt(0).toUpperCase() + x.slice(1);
  return x;
}

// Distância de edição com teto: devolve max+1 quando passa do teto.
function pmDistancia_(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  var prev = [], i, j;
  for (j = 0; j <= b.length; j++) prev[j] = j;
  for (i = 1; i <= a.length; i++) {
    var cur = [i], menor = i;
    for (j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      if (cur[j] < menor) menor = cur[j];
    }
    if (menor > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function pmImportarCalc_(fonte, existentes, opts) {
  opts = opts || {};
  var erros = [], avisos = [], ignoradas = [], validas = [], vistos = {}, foraDoFiltro = 0, modelosVistos = {};
  var ex = {}; existentes.forEach(function(r) { ex[String(r.ID_Item).trim()] = r; });
  var filtro = null;
  if (opts.modelos && opts.modelos.length) { filtro = {}; opts.modelos.forEach(function(m) { filtro[pmChaveTexto_(m)] = 1; }); }
  fonte.forEach(function(r, n) {
    var linha = n + 2;
    var id = String(r.ID_Item === undefined ? '' : r.ID_Item).trim();
    var desc = pmLimparTexto_(r.Descricao, opts.correcoes);
    if (!id && !desc) return; // linha em branco
    var obs = String(r.Obs_PCM === undefined ? '' : r.Obs_PCM).trim();
    var modelo = String(r.Modelo === undefined ? '' : r.Modelo).replace(/\s+/g, ' ').trim();
    modelosVistos[modelo] = 1;
    if (filtro && !own_(filtro, pmChaveTexto_(modelo))) { foraDoFiltro++; return; }
    var falhas = [];
    if (!/^[A-Z0-9][A-Z0-9-]{2,60}$/.test(id)) falhas.push('ID_Item inválido');
    if (own_(vistos, id)) falhas.push('ID_Item repetido na planilha (linha ' + vistos[id] + ')'); else if (id) vistos[id] = linha;
    if (!modelo || modelo.length > 60) falhas.push('Modelo vazio ou longo');
    var disc = normLower_(r.Disciplina);
    disc = disc === 'mecanico' ? 'Mecanico' : disc === 'eletrico' ? 'Eletrico' : '';
    if (!disc) falhas.push('Disciplina inválida (Mecanico ou Eletrico)');
    var ordem = Number(r.Ordem);
    if (String(r.Ordem === undefined ? '' : r.Ordem).trim() === '' || !isFinite(ordem) || Math.floor(ordem) !== ordem || ordem < 1 || ordem > 9999) falhas.push('Ordem inválida');
    var freqTxt = String(r.Freq === undefined ? '' : r.Freq).trim().toUpperCase();
    var sugTxt = String(r.Freq_Sugerida === undefined ? '' : r.Freq_Sugerida).trim().toUpperCase();
    var origem = 'PCM';
    if (!freqTxt && sugTxt) {
      if (/^[QMTSA]$/.test(sugTxt)) { freqTxt = sugTxt; origem = 'Sugerida'; } else falhas.push('Freq_Sugerida inválida (' + sugTxt + ')');
    } else if (!freqTxt) falhas.push('Freq vazia (o PCM ainda não preencheu e não há Freq_Sugerida)');
    else if (!/^[QMTSA]$/.test(freqTxt)) falhas.push('Freq inválida (' + freqTxt + ')');
    var atv = normLower_(r.Ativo === undefined || String(r.Ativo).trim() === '' ? 'sim' : r.Ativo);
    var ativo = atv === 'sim' ? 'Sim' : (atv === 'nao' ? 'Nao' : '');
    if (!ativo) falhas.push('Ativo inválido (Sim ou Nao)');
    if (obs.toUpperCase() === 'APAGAR') {
      if (own_(ex, id)) validas.push({ linha: linha, apagar: true, id: id, modelo: modelo || String(ex[id].Modelo).trim() });
      else ignoradas.push({ linha: linha, id: id, motivo: 'APAGAR: não importado' });
      return;
    }
    if (obs && opts.obsViraDescricao) desc = pmLimparTexto_(obs, opts.correcoes);
    // v24: Obs_PCM agora é GRAVADA na coluna Obs_PCM (nota do manual/PCM); coluna ausente na planilha = não mexe no que já existe.
    var obsImp = r.Obs_PCM === undefined ? undefined : pmTxt_(r.Obs_PCM);
    if (obsImp !== undefined && obsImp.length > 500) falhas.push('Obs_PCM acima de 500 caracteres');
    var segImp = r.Seguranca_EPI === undefined ? undefined : pmTxt_(r.Seguranca_EPI);
    if (segImp !== undefined && segImp.length > 500) falhas.push('Seguranca_EPI acima de 500 caracteres');
    if (desc.length < 3 || desc.length > 500) falhas.push('Descricao vazia ou acima de 500 caracteres');
    var sisImp = r.Sistema === undefined ? undefined : pmTxt_(r.Sistema);
    if (sisImp !== undefined && sisImp.length > 60) falhas.push('Sistema acima de 60 caracteres');
    if (falhas.length) { erros.push({ linha: linha, id: id, modelo: modelo, motivo: falhas.join('; ') }); return; }
    if (/(^|\s)([a-zA-ZÀ-ÿ]{3,})\s+\2(\s|$)/i.test(desc)) avisos.push({ linha: linha, id: id, motivo: 'Palavra repetida na descrição (confira a digitação): "' + desc.substring(0, 80) + '"' });
    validas.push({ linha: linha, id: id, modelo: modelo, obj: { ID_Item: id, Modelo: modelo, Disciplina: disc, Ordem: ordem, Descricao: desc, Ativo: ativo, Freq: freqTxt }, origem: origem, sis: sisImp, obsN: obsImp, segN: segImp });
  });

  // Duplicados dentro do mesmo modelo + disciplina (só linhas válidas, não APAGAR).
  var grupos = {}, descartadas = {};
  validas.forEach(function(x) {
    if (x.apagar) return;
    var g = x.modelo + '|' + x.obj.Disciplina, k = pmChaveTexto_(x.obj.Descricao), lista = (grupos[g] = grupos[g] || []);
    for (var i = 0; i < lista.length; i++) {
      var o = lista[i];
      if (o.k === k) {
        if (o.x.obj.Freq === x.obj.Freq) {
          ignoradas.push({ linha: x.linha, id: x.id, motivo: 'duplicado exato de ' + o.x.id + ' (linha ' + o.x.linha + '): não importado' });
          descartadas[x.id] = 1; return;
        }
        avisos.push({ linha: x.linha, id: x.id, motivo: 'mesmo texto de ' + o.x.id + ' com frequência diferente (' + x.obj.Freq + ' x ' + o.x.obj.Freq + ')' });
        break;
      }
      var max = Math.min(3, Math.floor(Math.max(k.length, o.k.length) * 0.12));
      if (Math.min(k.length, o.k.length) >= 15 && max >= 1 && pmDistancia_(k, o.k, max) <= max) {
        avisos.push({ linha: x.linha, id: x.id, motivo: 'quase duplicado de ' + o.x.id + ' (linha ' + o.x.linha + '): "' + x.obj.Descricao.substring(0, 60) + '"' });
        break;
      }
    }
    lista.push({ k: k, x: x });
  });

  var modelosComErro = {};
  erros.forEach(function(e) { if (e.modelo) modelosComErro[e.modelo] = 1; });
  var novos = [], atualizar = [], apagar = [], iguais = 0, excluidos = [], voltamRascunho = [];
  validas.forEach(function(x) {
    if (own_(descartadas, x.id)) return;
    if (own_(modelosComErro, x.modelo)) { excluidos.push({ linha: x.linha, id: x.id, modelo: x.modelo, motivo: 'modelo com erro em outra linha: nada deste modelo foi importado' }); return; }
    if (x.apagar) { if (normLower_(ex[x.id].Ativo) !== 'nao') apagar.push(x.id); else iguais++; return; }
    var a = ex[x.id];
    if (x.sis !== undefined) x.obj.Sistema = x.sis; // coluna Sistema ausente na planilha = não mexe no que já existe
    if (x.obsN !== undefined) x.obj.Obs_PCM = x.obsN;
    if (x.segN !== undefined) x.obj.Seguranca_EPI = x.segN;
    if (!a) {
      x.obj.Status = 'Rascunho'; x.obj.Freq_Origem = x.origem; x.obj.Aprovado_Por = ''; x.obj.Aprovado_Em = '';
      novos.push(x.obj); return;
    }
    var freqMudou = String(a.Freq).trim().toUpperCase() !== x.obj.Freq;
    var conteudoMudou = String(a.Modelo).trim() !== x.obj.Modelo || normLower_(a.Disciplina) !== normLower_(x.obj.Disciplina) ||
                        String(a.Descricao).trim() !== x.obj.Descricao || freqMudou ||
                        (x.obj.Seguranca_EPI !== undefined && pmTxt_(a.Seguranca_EPI) !== x.obj.Seguranca_EPI); // v24: segurança mudou = revisar de novo
    var outrosMudou = Number(a.Ordem) !== x.obj.Ordem || normLower_(a.Ativo || 'sim') !== normLower_(x.obj.Ativo) ||
                      (x.obj.Sistema !== undefined && pmTxt_(a.Sistema) !== x.obj.Sistema) || // Sistema: só agrupamento, não volta p/ Rascunho
                      (x.obj.Obs_PCM !== undefined && pmTxt_(a.Obs_PCM) !== x.obj.Obs_PCM);
    if (!conteudoMudou && !outrosMudou) { iguais++; return; }
    if (freqMudou) x.obj.Freq_Origem = x.origem;
    if (conteudoMudou && pmStatusItem_(a.Status) !== 'Rascunho') {
      x.obj.Status = 'Rascunho'; x.obj.Aprovado_Por = ''; x.obj.Aprovado_Em = '';
      voltamRascunho.push(x.id);
    }
    atualizar.push(x.obj);
  });
  var sugeridas = novos.filter(function(o) { return o.Freq_Origem === 'Sugerida'; }).length;
  var avisosGlobais = [];
  if (filtro && !Object.keys(modelosVistos).some(function(m) { return own_(filtro, pmChaveTexto_(m)); })) {
    avisosGlobais.push('Nenhuma linha dos modelos do piloto (' + opts.modelos.join(', ') + ') na planilha. Modelos encontrados: ' + Object.keys(modelosVistos).join(', '));
  }
  return { novos: novos, atualizar: atualizar, apagar: apagar, iguais: iguais, erros: erros, avisos: avisos,
           ignoradas: ignoradas, excluidos: excluidos, modelosComErro: Object.keys(modelosComErro),
           voltamRascunho: voltamRascunho, foraDoFiltro: foraDoFiltro, sugeridas: sugeridas, avisosGlobais: avisosGlobais };
}

function pmImportarLer_(planilhaId, aba) {
  planilhaId = planilhaId || PM_IMPORT_PLANILHA_ID; aba = aba || PM_IMPORT_ABA;
  if (!planilhaId) throw new Error('Preencha PM_IMPORT_PLANILHA_ID com o ID da planilha do PCM.');
  var sh = SpreadsheetApp.openById(planilhaId).getSheetByName(aba);
  if (!sh) throw new Error('A planilha não tem a aba "' + aba + '".');
  var v = sh.getDataRange().getValues(), h = v[0].map(function(c) { return String(c).trim(); });
  ['ID_Item', 'Modelo', 'Disciplina', 'Ordem', 'Descricao'].forEach(function(c) {
    if (h.indexOf(c) < 0) throw new Error('Coluna ausente na planilha do PCM: ' + c);
  });
  if (h.indexOf('Freq') < 0 && h.indexOf('Freq_Sugerida') < 0) throw new Error('A planilha do PCM precisa da coluna Freq ou Freq_Sugerida.');
  return v.slice(1).map(function(l) { var o = {}; h.forEach(function(c, j) { o[c] = l[j]; }); return o; });
}

function pmImportarOpts_() {
  return { obsViraDescricao: PM_IMPORT_OBS_VIRA_DESCRICAO, modelos: PM_IMPORT_MODELOS, correcoes: PM_IMPORT_CORRECOES };
}

function pmImportarLog_(r, real) {
  Logger.log((real ? 'IMPORTAÇÃO REAL' : 'PRÉVIA (nada foi gravado)') + ' | novos (Rascunho) ' + r.novos.length + ' (freq. sugerida ' + r.sugeridas +
             ') | atualizar ' + r.atualizar.length + ' (voltam p/ Rascunho ' + r.voltamRascunho.length + ') | desativar (APAGAR) ' + r.apagar.length +
             ' | iguais ' + r.iguais + ' | erros ' + r.erros.length + ' | fora por modelo com erro ' + r.excluidos.length +
             ' | duplicados ignorados ' + r.ignoradas.length + ' | fora do piloto ' + r.foraDoFiltro + ' | avisos ' + r.avisos.length);
  r.avisosGlobais.forEach(function(m) { Logger.log('⚠ ' + m); });
  r.modelosComErro.forEach(function(m) { Logger.log('MODELO FORA: ' + m); });
  r.erros.slice(0, 40).forEach(function(e) { Logger.log('ERRO linha ' + e.linha + ' ' + e.id + ': ' + e.motivo); });
  r.ignoradas.slice(0, 40).forEach(function(e) { Logger.log('IGNORADA linha ' + e.linha + ' ' + e.id + ': ' + e.motivo); });
  r.avisos.slice(0, 40).forEach(function(e) { Logger.log('AVISO linha ' + e.linha + ' ' + e.id + ': ' + e.motivo); });
  r.voltamRascunho.slice(0, 40).forEach(function(id) { Logger.log('VOLTA P/ RASCUNHO (conteúdo mudou): ' + id); });
}

function pmImportarModelosPreview() {
  var r = pmImportarCalc_(pmImportarLer_(), sheetToObjects(getSheet('modelosItens')), pmImportarOpts_());
  pmImportarLog_(r, false);
}

// Grava (com trava). Usado pelo editor (pmImportarModelosReal) e pelo app (pmImportarApp).
function pmImportarGravar_(fonte, opts) {
  return comLock(function() {
    var sh = getSheet('modelosItens'), c = cabecalho_(sh, SCHEMAS.ModelosItens);
    if (c.falta.length) return erroMigracao_(c.falta, 'ModelosItens');
    var r = pmImportarCalc_(fonte, sheetToObjects(sh), opts);
    var dados = sh.getDataRange().getValues(), h = dados[0], iId = h.indexOf('ID_Item'), iAt = h.indexOf('Ativo'), pos = {};
    var iAe = h.indexOf('Aprovado_Em');
    for (var i = 1; i < dados.length; i++) pos[String(dados[i][iId]).trim()] = i;
    r.atualizar.forEach(function(o) {
      var l = pos[o.ID_Item]; sh.getRange(l + 1, 1, 1, h.length).setValues([h.map(function(col, j) { return o[col] !== undefined ? o[col] : dados[l][j]; })]);
    });
    r.apagar.forEach(function(id) { sh.getRange(pos[id] + 1, iAt + 1).setValue('Nao'); });
    if (r.novos.length) {
      var rows = r.novos.map(function(o) { return h.map(function(col) { return o[col] !== undefined ? o[col] : ''; }); });
      sh.getRange(sh.getLastRow() + 1, iAe + 1, rows.length, 1).setNumberFormat('@');
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows);
    }
    return { ok: true, r: r };
  });
}

function pmImportarModelosReal() {
  var res = pmImportarGravar_(pmImportarLer_(), pmImportarOpts_());
  if (!res.ok) { Logger.log('❌ ' + res.error); return; }
  pmImportarLog_(res.r, true);
  logGravacao('editor', 'pmImportarModelos', 'modelosItens', '', 'sucesso', res.r.novos.length + ' novos, ' + res.r.atualizar.length + ' atualizados');
}

// ── v25 — Importar do Sheets pelo app (PCM → Planos → Modelos → "Importar do Sheets") ──
// POST pmImportarApp {planilha:<link ou ID>, aba?, modelos?:[nomes], real?:bool}. Sem real = PRÉVIA (nada é gravado).
// Lê com a conta dona do script: a planilha precisa estar compartilhada com ela. Mesma regra do importador do editor.
function pmSheetId_(txt) {
  var t = String(txt === undefined || txt === null ? '' : txt).trim();
  var m = /\/d\/([A-Za-z0-9_\-]{20,})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_\-]{20,}$/.test(t) ? t : '';
}
function pmImportarModelosDaFonte_(fonte) {
  var cont = {}, ordem = [];
  fonte.forEach(function(r) {
    var id = String(r.ID_Item === undefined ? '' : r.ID_Item).trim();
    var nome = String(r.Modelo === undefined ? '' : r.Modelo).replace(/\s+/g, ' ').trim();
    if (!id || !nome) return;
    if (!own_(cont, nome)) { cont[nome] = 0; ordem.push(nome); }
    cont[nome]++;
  });
  return ordem.map(function(n) { return { nome: n, itens: cont[n] }; });
}
function pmImportarResumo_(r) {
  function lim(a) { return a.slice(0, 40); }
  return { novos: r.novos.length, sugeridas: r.sugeridas, atualizar: r.atualizar.length, voltamRascunho: r.voltamRascunho.length,
           apagar: r.apagar.length, iguais: r.iguais, foraPorErro: r.excluidos.length, ignoradas: r.ignoradas.length,
           modelosComErro: r.modelosComErro, avisosGlobais: r.avisosGlobais,
           erros: lim(r.erros), avisos: lim(r.avisos), ignoradasLista: lim(r.ignoradas) };
}
function pmImportarApp(sess, d) {
  var id = pmSheetId_(d.planilha);
  if (!id) return vErro_('Cole o link (ou o ID) da planilha do Google Sheets.');
  var aba = pmTxt_(d.aba) || PM_IMPORT_ABA;
  if (aba.length > 60) return vErro_('Nome da aba longo demais.');
  var mods = [];
  if (d.modelos !== undefined) {
    if (!Array.isArray(d.modelos) || d.modelos.length > 100) return vErro_('Lista de modelos inválida.');
    mods = d.modelos.map(pmTxt_).filter(function(x) { return x; });
  }
  if (d.real === true && !mods.length) return vErro_('Marque ao menos um modelo para importar.');
  var fonte;
  try { fonte = pmImportarLer_(id, aba); }
  catch (e) { return vErro_('Não consegui ler a planilha: ' + String(e && e.message ? e.message : e) + ' (confira o link, a aba e se ela está compartilhada com a conta do sistema).'); }
  var opts = { obsViraDescricao: PM_IMPORT_OBS_VIRA_DESCRICAO, modelos: mods, correcoes: PM_IMPORT_CORRECOES };
  var lista = pmImportarModelosDaFonte_(fonte);
  if (d.real !== true) {
    var r = pmImportarCalc_(fonte, sheetToObjects(getSheet('modelosItens')), opts);
    return { ok: true, previa: true, modelos: lista, resumo: pmImportarResumo_(r) };
  }
  var res = pmImportarGravar_(fonte, opts);
  if (!res.ok) return res;
  logGravacao(sess ? sess.nome : 'app', 'pmImportarApp', 'modelosItens', '', 'sucesso', res.r.novos.length + ' novos, ' + res.r.atualizar.length + ' atualizados');
  return { ok: true, previa: false, modelos: lista, resumo: pmImportarResumo_(res.r) };
}

// ═════════════════════════════════════════════════════════════════
// v27 — Gestão: renomear modelo, vínculo ativo→modelo (com planos), capacidade × carga e indicadores
// ═════════════════════════════════════════════════════════════════
var PM_ALVOS_MODELO = [['modelosItens', 'Modelo'], ['planosPM', 'Modelo'], ['execItens', 'Modelo'], ['maquinas', 'ModeloPadrao']];
var PM_CAP_PADRAO = 6, PM_CARGA_SEMANAS = 16, PM_VINC_MAX = 500;

function pmChaveModelo_(v) { return normLower_(v).replace(/\s+/g, ' ').trim(); }

// Lê as 4 abas e devolve as linhas que usam o modelo. Qualquer coluna ausente = erro (renomear pela metade é pior que não renomear).
function pmRenomearLer_(de) {
  var alvo = pmChaveModelo_(de), out = [], falta = [];
  PM_ALVOS_MODELO.forEach(function(a) {
    var sh = getSheet(a[0]), dados = sh.getDataRange().getValues(), i = (dados[0] || []).indexOf(a[1]);
    if (i < 0) { falta.push(a[0] + '.' + a[1]); return; }
    var linhas = [];
    for (var r = 1; r < dados.length; r++) if (pmChaveModelo_(dados[r][i]) === alvo) linhas.push(r);
    out.push({ aba: a[0], sh: sh, col: i, dados: dados, linhas: linhas });
  });
  return { alvos: out, falta: falta };
}

// Puro. existentes = nomes de modelos já usados em itens/planos/ativos.
function pmRenomearValidar_(de, novo, existentes) {
  var n = pmTxt_(novo);
  if (!pmTxt_(de)) return vErro_('Informe o modelo atual.');
  if (!n || n.length > 60) return vErro_('Nome novo vazio ou acima de 60 caracteres.');
  if (/^[=+\-@]/.test(n)) return vErro_('O nome não pode começar com = + - ou @.');
  if (n === String(de).trim()) return vErro_('O nome novo é igual ao atual.');
  var kd = pmChaveModelo_(de), kn = pmChaveModelo_(n);
  if (kn !== kd && existentes.some(function(e) { return pmChaveModelo_(e) === kn; }))
    return vErro_('Já existe um modelo com esse nome. Juntar dois modelos não é permitido (duplicaria itens).');
  return { ok: true, novo: n };
}

function pmRenomearContar_(de, novo) {
  var l = pmRenomearLer_(de);
  if (l.falta.length) return vErro_('Faltam colunas: ' + l.falta.join(', ') + '. Rode pmCriarAbas().');
  var nomes = [];
  PM_ALVOS_MODELO.forEach(function(a) { Repo.listar(a[0]).forEach(function(r) { if (String(r[a[1]] || '').trim()) nomes.push(String(r[a[1]]).trim()); }); });
  var v = pmRenomearValidar_(de, novo, nomes);
  if (!v.ok) return v;
  var c = {}; l.alvos.forEach(function(a) { c[a.aba] = a.linhas.length; });
  if (!l.alvos.some(function(a) { return a.linhas.length; })) return vErro_('Modelo não encontrado: ' + de);
  return { ok: true, novo: v.novo, contagem: c };
}

function pmRenomearAplicar_(de, novo, esperado) {
  return comLock(function() {
    var chk = pmRenomearContar_(de, novo);
    if (!chk.ok) return chk;
    if (JSON.stringify(chk.contagem) !== JSON.stringify(esperado)) return vErro_('Os dados mudaram desde a prévia. Nada foi alterado.');
    pmRenomearLer_(de).alvos.forEach(function(a) {
      if (!a.linhas.length) return;
      var coluna = a.dados.slice(1).map(function(l) { return [l[a.col]]; });
      a.linhas.forEach(function(r) { coluna[r - 1][0] = chk.novo; });
      a.sh.getRange(2, a.col + 1, coluna.length, 1).setValues(coluna);
    });
    return { ok: true, de: de, novo: chk.novo, contagem: chk.contagem };
  });
}

// ── Vínculo ativo → modelo ──
// Puro. linhas = [{linha, id, modelo}]; modo 'menor' = a 1ª O.S. é só a menor frequência; 'completa' = todas na mesma data.
function pmVinculoCalc_(linhas, maquinas, planos, itens, opts, agora) {
  var maqPor = {}; maquinas.forEach(function(m) { maqPor[String(m.ID_Maquina).trim()] = m; });
  var nomes = pmNomesModelos_(itens, []), porModelo = {};
  nomes.forEach(function(n) { porModelo[pmChaveModelo_(n)] = n; });
  var erros = [], pulados = [], validos = [], vistos = {}, semModelo = 0;
  linhas.forEach(function(x) {
    var mod = pmTxt_(x.modelo), id = pmTxt_(x.id);
    if (!id) return;
    if (!mod || mod === '—' || pmChaveModelo_(mod) === 'sem modelo') { semModelo++; return; }
    function erro(m) { erros.push({ linha: x.linha, id: id, motivo: m }); }
    if (own_(vistos, id)) return erro('ativo repetido na planilha');
    vistos[id] = 1;
    var m = own_(maqPor, id) ? maqPor[id] : null;
    if (!m) return erro('ativo não existe');
    if (!ativoSim_(m.Ativo)) return erro('ativo inativo');
    var k = pmChaveModelo_(mod);
    if (!own_(porModelo, k)) return erro('modelo sem itens cadastrados: ' + mod);
    if (Object.keys(pmPlanoAtivoDe_(planos, id)).length) { pulados.push({ id: id, motivo: 'já tem plano (não alterado)' }); return; }
    var freqs = PM_FREQS.filter(function(f) {
      return itens.some(function(i) { return ativoSim_(i.Ativo) && pmChaveModelo_(i.Modelo) === k && String(i.Freq).trim() === f; });
    });
    validos.push({ id: id, maq: m, modelo: porModelo[k], freqs: freqs });
  });
  // Criticidade 1 primeiro; empate mantém a ordem da planilha.
  validos.forEach(function(v, i) { v.ord = i; v.crit = Number(v.maq.Criticidade) || 9; });
  validos.sort(function(a, b) { return (a.crit - b.crit) || (a.ord - b.ord); });

  var ops = [], k2 = 0, semFreq = 0, amostra = [], ultima = '';
  if (opts.criarPlanos) {
    validos.forEach(function(v) {
      if (!v.freqs.length) { semFreq++; return; }
      var base = pmSomaDiasUteis_(opts.inicio, Math.floor(k2 / opts.porDia));
      var entradas = v.freqs.map(function(f, i) {
        return { Freq: f, Primeira: (opts.modo === 'menor' && i > 0) ? pmSomaDias_(base, PMMotor.CICLO[f]) : base, Ativo: 'Sim' };
      });
      var r = pmPlanosSalvarCalc_(planos, v.maq, { modelo: v.modelo, planos: entradas }, nomes, agora);
      if (!r.ok) { erros.push({ linha: '', id: v.id, motivo: r.error }); return; }
      ops = ops.concat(r.ops); k2++; ultima = base;
      if (amostra.length < 8) amostra.push(v.maq.Nome + ' — ' + v.freqs.join('') + ' a partir de ' + base);
    });
  }
  return { validos: validos, ops: ops, comPlano: k2, semFreq: semFreq, semModelo: semModelo, erros: erros, pulados: pulados, amostra: amostra, ultima: ultima };
}

function pmVinculoLer_(id, aba) {
  var sh = SpreadsheetApp.openById(id).getSheetByName(aba);
  if (!sh) throw new Error('não existe a aba "' + aba + '"');
  var v = sh.getDataRange().getValues(), h = v[0].map(function(c) { return String(c).trim(); });
  var iId = h.indexOf('ID_Maquina'), iM = -1;
  h.forEach(function(c, j) { if (iM < 0 && c.indexOf('Modelo_Final') === 0) iM = j; });
  if (iId < 0 || iM < 0) throw new Error('faltam as colunas ID_Maquina e Modelo_Final');
  if (v.length - 1 > PM_VINC_MAX) throw new Error('mais de ' + PM_VINC_MAX + ' linhas');
  return v.slice(1).map(function(l, i) { return { linha: i + 2, id: l[iId], modelo: l[iM] }; });
}

function pmImportarVinculo(sess, d) {
  var id = pmSheetId_(d.planilha);
  if (!id) return vErro_('Cole o link (ou o ID) da planilha do Google Sheets.');
  var porDia = Number(d.porDia), inicio = pmTxt_(d.inicio), criar = d.criarPlanos === true;
  if (criar) {
    if (!PMMotor.dataValida(inicio) || inicio < pmHoje_()) return vErro_('Data inicial inválida ou no passado.');
    if (PMMotor.diaSemana(inicio) === 0 || PMMotor.diaSemana(inicio) === 6) return vErro_('A data inicial precisa ser dia útil.');
    if (!(porDia >= 1 && porDia <= 30 && Math.floor(porDia) === porDia)) return vErro_('Ativos por dia: 1 a 30.');
  }
  var linhas;
  try { linhas = pmVinculoLer_(id, pmTxt_(d.aba) || 'Vinculo'); }
  catch (e) { return vErro_('Não consegui ler a planilha: ' + String(e && e.message ? e.message : e) + '.'); }
  var opts = { inicio: inicio, porDia: porDia, criarPlanos: criar, modo: d.modo === 'completa' ? 'completa' : 'menor' };
  function resumo(r) {
    return { vincular: r.validos.length, comPlano: r.comPlano, planos: r.ops.filter(function(o) { return o.tipo === 'novo'; }).length,
             semFreq: r.semFreq, semModelo: r.semModelo, erros: r.erros.slice(0, 60), pulados: r.pulados.slice(0, 60), amostra: r.amostra, ultima: r.ultima };
  }
  if (d.real !== true) {
    var p = pmVinculoCalc_(linhas, sheetToObjects(getSheet('maquinas')), sheetToObjects(getSheet('planosPM')), sheetToObjects(getSheet('modelosItens')), opts, agoraTxt_());
    return { ok: true, previa: true, resumo: resumo(p) };
  }
  var res = comLock(function() {
    var shP = getSheet('planosPM'), cP = cabecalho_(shP, SCHEMAS.PlanosPM);
    if (cP.falta.length) return erroMigracao_(cP.falta, 'PlanosPM');
    var shM = getSheet('maquinas'), dm = shM.getDataRange().getValues(), iI = dm[0].indexOf('ID_Maquina'), iMp = dm[0].indexOf('ModeloPadrao');
    if (iI < 0 || iMp < 0) return vErro_('A aba Maquinas precisa das colunas ID_Maquina e ModeloPadrao.');
    var dadosP = shP.getDataRange().getValues();
    var r = pmVinculoCalc_(linhas, sheetToObjects(shM), pmLinhas_(dadosP), sheetToObjects(getSheet('modelosItens')), opts, agoraTxt_());
    var rs = resumo(r);
    if (!d.esperado || rs.vincular !== d.esperado.vincular || rs.planos !== d.esperado.planos) return vErro_('Os dados mudaram desde a prévia. Nada foi gravado.');
    if (!r.validos.length) return vErro_('Nada para vincular.');
    pmAplicarOpsPlanos_(shP, cP.h, dadosP, r.ops);
    var porId = {}; r.validos.forEach(function(v) { porId[v.id] = v.modelo; });
    var col = dm.slice(1).map(function(l) { var k = String(l[iI]).trim(); return [own_(porId, k) ? porId[k] : l[iMp]]; });
    if (col.length) shM.getRange(2, iMp + 1, col.length, 1).setValues(col);
    return { ok: true, previa: false, resumo: rs };
  });
  logGravacao(sess ? sess.nome : '', 'pmImportarVinculo', 'maquinas', '', res.ok ? 'sucesso' : 'falha', res.error || (res.resumo.vincular + ' ativos, ' + res.resumo.planos + ' planos'));
  return res;
}

// ── Capacidade × carga ──
function pmCapacidade_() { var n = Number(pmCfgGet_('PM_CAPACIDADE_DIA')); return (n >= 1 && n <= 50) ? Math.floor(n) : PM_CAP_PADRAO; }
function pmCapacidadeSalvar(sess, d) {
  var n = Number(d.porDia);
  if (!(n >= 1 && n <= 50 && Math.floor(n) === n)) return vErro_('Capacidade: 1 a 50 O.S. por dia.');
  var res = comLock(function() { pmCfgSet_('PM_CAPACIDADE_DIA', String(n), 'O.S. preventivas que a equipe executa por dia útil'); return { ok: true, porDia: n }; });
  logGravacao(sess ? sess.nome : '', 'pmCapacidadeSalvar', 'configuracoes', '', res.ok ? 'sucesso' : 'falha', res.error || String(n));
  return res;
}
function pmSegunda_(s) { var w = PMMotor.diaSemana(s); return pmSomaDias_(s, w === 0 ? -6 : 1 - w); }
// Puro. Uma O.S. por ativo/data (o motor junta as frequências).
function pmCargaCalc_(planosRows, hoje, porDia) {
  var planos = [];
  planosRows.forEach(function(r) {
    if (!ativoSim_(r.Ativo)) return;
    var p = { id: String(r.ID_Plano).trim(), maquina: String(r.ID_Maquina).trim(), freq: String(r.Freq).trim().toUpperCase(),
              primeira: String(r.Primeira).trim(), ciclo: r.Ciclo_Dias, tol: r.Tol_Dias, ativo: true };
    if (!PMMotor.validar(p)) planos.push(p);
  });
  var ini = pmSegunda_(hoje), semanas = [], pos = {};
  for (var i = 0; i < PM_CARGA_SEMANAS; i++) { var s = pmSomaDias_(ini, 7 * i); pos[s] = i; semanas.push({ semana: s, os: 0, capacidade: porDia * 5 }); }
  PMMotor.gerar(planos, pmSomaDias_(ini, 7 * PM_CARGA_SEMANAS - 1)).forEach(function(o) {
    if (o.venc < hoje) return;
    var s = pmSegunda_(o.venc); if (own_(pos, s)) semanas[pos[s]].os++;
  });
  return semanas;
}

// ── Indicadores ──
// Puro. Uma ocorrência = uma PM_Chave. "No prazo" = feita até Tol_Ate.
function pmIndicadoresCalc_(planejadas, execs, maquinas, hoje) {
  var occ = {};
  function o(ch) { return own_(occ, ch) ? occ[ch] : (occ[ch] = { maq: ch.split('|')[0], venc: ch.split('|')[1] || '', tol: '', feita: '', nok: 0, corr: 0, concluida: false }); }
  planejadas.forEach(function(r) { var ch = String(r.PM_Chave || '').trim(); if (ch) { var x = o(ch); if (ehConcluida_(r.Status)) x.concluida = true; } });
  execs.forEach(function(e) {
    var ch = String(e.Chave || '').trim(); if (!ch) return;
    var x = o(ch);
    if (e.Tol_Ate) x.tol = String(e.Tol_Ate);
    if (String(e.Feita_Em || '').trim()) x.feita = String(e.Feita_Em).trim();
    if (e.Resultado === 'CORRETIVA' || e.Resultado === 'PARAR') x.nok++;
    if (String(e.OS_Corretiva || '').trim()) x.corr++;
  });
  var meses = {}, ativos = {};
  var nomes = {}; maquinas.forEach(function(m) { nomes[String(m.ID_Maquina).trim()] = m.Nome; });
  Object.keys(occ).forEach(function(ch) {
    var x = occ[ch], mes = x.venc.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    var sit = x.feita ? (x.tol && x.feita > x.tol ? 'atrasada' : 'prazo') : x.concluida ? 'prazo' : x.venc < hoje ? 'vencida' : 'aberta';
    var m = own_(meses, mes) ? meses[mes] : (meses[mes] = { mes: mes, total: 0, prazo: 0, atrasada: 0, vencida: 0, aberta: 0, nok: 0 });
    m.total++; m[sit]++; m.nok += x.nok;
    var a = own_(ativos, x.maq) ? ativos[x.maq] : (ativos[x.maq] = { id: x.maq, nome: nomes[x.maq] || x.maq, feitas: 0, vencidas: 0, nok: 0, corretivas: 0, ultima: '' });
    if (x.feita) { a.feitas++; if (x.feita > a.ultima) a.ultima = x.feita; }
    if (sit === 'vencida') a.vencidas++;
    a.nok += x.nok; a.corretivas += x.corr;
  });
  return { meses: Object.keys(meses).sort().slice(-12).map(function(k) { return meses[k]; }),
           ativos: Object.keys(ativos).map(function(k) { return ativos[k]; }).sort(function(a, b) { return (b.vencidas - a.vencidas) || (b.nok - a.nok) || String(a.nome).localeCompare(String(b.nome)); }) };
}

function pmGestaoDados_() {
  var porDia = pmCapacidade_(), hoje = pmHoje_(), ind = pmIndicadoresCalc_(Repo.listar('planejadas'), Repo.listar('execItens'), Repo.listar('maquinas'), hoje);
  return { ok: true, porDia: porDia, carga: pmCargaCalc_(Repo.listar('planosPM'), hoje, porDia), meses: ind.meses, ativos: ind.ativos };
}

// ═════════════════════════════════════════════════════════════════
// v21 — INSPEÇÃO DIÁRIA: lista de itens vinda da aba, gravação validada/idempotente e alerta de NÃO OK
//   • Aba InspecaoItens (ID_Item, Sala, Equipamento, Sub_Item, Ordem, Ativo) = a lista que o inspetor vê. Sub_Item vazio = o próprio equipamento.
//   • GET readInspItens (P_OPER): itens ativos em ordem + avisos de linhas inválidas/duplicadas (o PCM edita a aba direto).
//   • appendBatch em 'inspecoes' passa por inspGravar_: valida tudo (tudo ou nada), é idempotente por ID_Inspecao, grava Data/Hora/
//     Criado_Em como TEXTO e usa o horário do servidor em Criado_Em.
//   • GET inspAlertas (P_GEST): último status de cada item na janela (padrão 30 dias); NÃO OK sem OK posterior = alerta. Só alerta, sem O.S.
// ═════════════════════════════════════════════════════════════════
var INSP_TURNOS = ['1º Turno', '2º Turno', '3º Turno'];
var INSP_JANELA_DIAS = 30;      // alerta olha este tanto para trás (1 a 90 por parâmetro)
var INSP_RETRO_MAX_DIAS = 31;   // uma inspeção pode ser gravada com data até 31 dias atrás (fila offline); futura, só amanhã
var INSP_LINHAS_CAUDA = 6000;   // lê só o fim da aba (o alerta não precisa do histórico inteiro)
var INSP_LOTE_MAX = 500;

function inspChave_(sala, equip, sub) {
  function n(x) { return normLower_(x).replace(/\s+/g, ' ').trim(); }
  return n(sala) + '|' + n(equip) + '|' + n(sub);
}
function inspTurnoRank_(t) { var i = INSP_TURNOS.indexOf(String(t === undefined || t === null ? '' : t).trim()); return i < 0 ? 0 : i + 1; }
function inspDataValida_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var p = s.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  return d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2];
}
function inspDiasEntre_(de, ate) { // ate - de, em dias (ambas AAAA-MM-DD válidas)
  var a = de.split('-'), b = ate.split('-');
  return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 864e5);
}
function inspTxt_(v) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); }

// Puro. Valida o lote de uma inspeção. hoje = 'AAAA-MM-DD'; agora = 'AAAA-MM-DD HH:mm' (servidor). Tudo ou nada.
function inspValidarLote_(rows, hoje, agora) {
  if (!Array.isArray(rows) || !rows.length) return vErro_('Nenhum item avaliado para gravar.');
  if (rows.length > INSP_LOTE_MAX) return vErro_('Lote inválido (máx. ' + INSP_LOTE_MAX + ' linhas).');
  var out = [], vistos = {}, id = '', data = '', turno = '', manut = '';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], n = i + 1;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return vErro_('Linha ' + n + ': inválida.');
    var rid = inspTxt_(r.ID_Inspecao), d = inspTxt_(r.Data), t = inspTxt_(r.Turno), m = inspTxt_(r.Manutentor);
    var sala = inspTxt_(r.Sala), eq = inspTxt_(r.Equipamento), sub = inspTxt_(r.Sub_Item), hora = inspTxt_(r.Hora), obs = inspTxt_(r.Observacoes);
    var st = normLower_(inspTxt_(r.Status)), hs = inspTxt_(r.Horas_Turno === undefined ? '10' : r.Horas_Turno);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(rid)) return vErro_('Linha ' + n + ': ID_Inspecao inválido.');
    if (!inspDataValida_(d)) return vErro_('Linha ' + n + ': data inválida (use AAAA-MM-DD).');
    if (d > pmSomaDias_(hoje, 1)) return vErro_('Linha ' + n + ': data no futuro.');
    if (d < pmSomaDias_(hoje, -INSP_RETRO_MAX_DIAS)) return vErro_('Linha ' + n + ': data anterior a ' + INSP_RETRO_MAX_DIAS + ' dias.');
    if (!inspTurnoRank_(t)) return vErro_('Linha ' + n + ': turno inválido.');
    if (!m || m.length > 80) return vErro_('Linha ' + n + ': manutentor vazio ou acima de 80 caracteres.');
    if (!sala || sala.length > 80 || !eq || eq.length > 80 || sub.length > 80) return vErro_('Linha ' + n + ': sala/equipamento/sub-item vazio ou acima de 80 caracteres.');
    if (st !== 'ok' && st !== 'nok') return vErro_('Linha ' + n + ': status inválido (ok ou nok).');
    if (hora !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return vErro_('Linha ' + n + ': hora inválida (HH:MM).');
    if (obs.length > 500) return vErro_('Linha ' + n + ': observação acima de 500 caracteres.');
    if (!/^\d{1,2}$/.test(hs) || +hs < 1 || +hs > 24) return vErro_('Linha ' + n + ': horas do turno inválidas (1 a 24).');
    if (i === 0) { id = rid; data = d; turno = t; manut = m; }
    else if (rid !== id || d !== data || t !== turno || m !== manut) return vErro_('Linha ' + n + ': o lote mistura inspeções diferentes (ID, data, turno ou manutentor).');
    var k = inspChave_(sala, eq, sub);
    if (own_(vistos, k)) return vErro_('Linha ' + n + ': item repetido no lote (' + eq + (sub ? ' / ' + sub : '') + ').');
    vistos[k] = 1;
    out.push({ ID_Inspecao: rid, Data: d, Turno: t, Horas_Turno: +hs, Manutentor: m, Sala: sala, Equipamento: eq, Sub_Item: sub,
               Status: st, Hora: hora, Observacoes: obs, Criado_Em: agora });
  }
  return { ok: true, id: id, linhas: out };
}

// appendBatch de 'inspecoes'. Idempotente: o mesmo ID_Inspecao já gravado (cauda da aba) devolve ok sem gravar de novo.
function inspGravar_(sess, rows) {
  var usuario = sess ? sess.nome : '';
  if (Array.isArray(rows) && !rows.length) return { ok: true, sheet: 'inspecoes', count: 0 }; // lote vazio = nada a fazer (compatível com v18.1)
  var v = inspValidarLote_(rows, pmHoje_(), agoraTxt_());
  if (!v.ok) { logGravacao(usuario, 'appendBatch', 'inspecoes', '', 'falha', v.error); return v; }
  var res = comLock(function() {
    var sh = getSheet('inspecoes'), c = cabecalho_(sh, SCHEMAS.Inspecoes_Diarias);
    if (c.falta.length) return erroMigracao_(c.falta, 'Inspecoes_Diarias');
    var h = c.h, ult = sh.getLastRow(), iId = h.indexOf('ID_Inspecao');
    if (ult > 1) {
      var ini = Math.max(2, ult - INSP_LINHAS_CAUDA + 1), col = sh.getRange(ini, iId + 1, ult - ini + 1, 1).getValues();
      for (var i = 0; i < col.length; i++) if (String(col[i][0]).trim() === v.id) return { ok: true, sheet: 'inspecoes', count: 0, duplicado: true };
    }
    var matriz = v.linhas.map(function(o) { return h.map(function(col2) { return o[col2] !== undefined ? o[col2] : ''; }); });
    var alvo = ult + 1;
    ['ID_Inspecao', 'Data', 'Hora', 'Criado_Em'].forEach(function(nome) { // texto: o Sheets não converte em Data/Hora
      var ci = h.indexOf(nome); if (ci >= 0) sh.getRange(alvo, ci + 1, matriz.length, 1).setNumberFormat('@');
    });
    sh.getRange(alvo, 1, matriz.length, h.length).setValues(matriz);
    return { ok: true, sheet: 'inspecoes', count: matriz.length };
  });
  logGravacao(usuario, 'appendBatch', 'inspecoes', v.id, res.ok ? 'sucesso' : 'falha', res.error || (res.duplicado ? 'duplicado ignorado' : res.count + ' linha(s)'));
  return res;
}

// Puro. rows = objetos da aba InspecaoItens. Devolve itens ativos e válidos, em ordem, + avisos.
function inspItensCalc_(rows) {
  var avisos = [], ids = {}, chaves = {}, lista = [];
  rows.forEach(function(r, i) {
    var linha = i + 2, id = inspTxt_(r.ID_Item), sala = inspTxt_(r.Sala), eq = inspTxt_(r.Equipamento), sub = inspTxt_(r.Sub_Item);
    if (!id && !sala && !eq && !sub) return; // linha em branco
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) { avisos.push('Linha ' + linha + ': ID_Item inválido; ignorada.'); return; }
    if (!sala || sala.length > 80 || !eq || eq.length > 80 || sub.length > 80) { avisos.push('Linha ' + linha + ' (' + id + '): sala/equipamento vazio ou longo; ignorada.'); return; }
    if (own_(ids, id)) { avisos.push('Linha ' + linha + ': ID_Item repetido (' + id + '); ignorada.'); return; }
    ids[id] = 1;
    var k = inspChave_(sala, eq, sub);
    if (own_(chaves, k)) { avisos.push('Linha ' + linha + ' (' + id + '): mesmo equipamento/sub-item de ' + chaves[k] + '; ignorada.'); return; }
    chaves[k] = id;
    if (!ativoSim_(r.Ativo)) return;
    var o = Number(inspTxt_(r.Ordem));
    lista.push({ ID_Item: id, Sala: sala, Equipamento: eq, Sub_Item: sub, Ordem: isFinite(o) && inspTxt_(r.Ordem) !== '' ? o : 9999, _i: i });
  });
  var temEq = {};
  lista.forEach(function(x) { if (!x.Sub_Item) temEq[inspChave_(x.Sala, x.Equipamento, '')] = 1; });
  var itens = lista.filter(function(x) {
    if (x.Sub_Item && !own_(temEq, inspChave_(x.Sala, x.Equipamento, ''))) { avisos.push(x.ID_Item + ': sub-item sem a linha do equipamento (Sub_Item vazio) ativa; ignorado.'); return false; }
    return true;
  }).sort(function(a, b) { return a.Ordem - b.Ordem || a._i - b._i; }).map(function(x) { delete x._i; return x; });
  return { itens: itens, avisos: avisos };
}

function inspItens_() {
  var r = inspItensCalc_(sheetToObjects(getSheet('inspecaoItens')));
  return { ok: true, itens: r.itens, avisos: r.avisos };
}

// Puro. rows = linhas da aba (Data 'AAAA-MM-DD', Hora 'HH:MM' já em texto; _ord = posição na aba). ativos (opcional) = {chave:1} dos itens
// ativos em InspecaoItens: se informado, item fora dele não gera alerta (equipamento desativado/removido).
function inspAlertasCalc_(rows, hoje, dias, ativos) {
  var ini = pmSomaDias_(hoje, -dias), porItem = {}, ignoradas = 0;
  rows.forEach(function(r, i) {
    var d = inspTxt_(r.Data), st = normLower_(inspTxt_(r.Status));
    if (!inspDataValida_(d) || d < ini || d > pmSomaDias_(hoje, 1) || (st !== 'ok' && st !== 'nok') || !inspTxt_(r.Sala) || !inspTxt_(r.Equipamento)) { ignoradas++; return; }
    var k = inspChave_(r.Sala, r.Equipamento, r.Sub_Item);
    (porItem[k] = porItem[k] || []).push({
      r: r, st: st, d: d, ord: d + '|' + inspTurnoRank_(r.Turno) + '|' + inspTxt_(r.Criado_Em) + '|' + ('00000000' + (r._ord === undefined ? i : r._ord)).slice(-8)
    });
  });
  var alertas = [];
  Object.keys(porItem).forEach(function(k) {
    if (ativos && !own_(ativos, k)) return;
    var l = porItem[k].sort(function(a, b) { return a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : 0; });
    var ult = l[l.length - 1];
    if (ult.st !== 'nok') return;
    var j = l.length - 1; while (j > 0 && l[j - 1].st === 'nok') j--; // início da sequência atual de NÃO OK
    alertas.push({
      sala: inspTxt_(ult.r.Sala), equipamento: inspTxt_(ult.r.Equipamento), sub_item: inspTxt_(ult.r.Sub_Item),
      data: ult.d, turno: inspTxt_(ult.r.Turno), hora: inspTxt_(ult.r.Hora), manutentor: inspTxt_(ult.r.Manutentor), obs: inspTxt_(ult.r.Observacoes),
      desde: l[j].d, dias: Math.max(0, inspDiasEntre_(l[j].d, hoje)), ocorrencias: l.length - j
    });
  });
  alertas.sort(function(a, b) { return b.dias - a.dias || (a.sala < b.sala ? -1 : a.sala > b.sala ? 1 : 0) || (a.equipamento < b.equipamento ? -1 : a.equipamento > b.equipamento ? 1 : 0); });
  return { alertas: alertas, ignoradas: ignoradas };
}

// GET inspAlertas?dias=30. Só lê. Lê o fim da aba; truncado=true quando a janela pode ter linhas mais antigas fora da leitura.
function inspAlertas_(diasParam) {
  var dias = parseInt(diasParam, 10);
  if (!isFinite(dias) || dias < 1 || dias > 90) dias = INSP_JANELA_DIAS;
  var hoje = pmHoje_(), sh = getSheet('inspecoes'), c = cabecalho_(sh, SCHEMAS.Inspecoes_Diarias);
  if (c.falta.length) return erroMigracao_(c.falta, 'Inspecoes_Diarias');
  var h = c.h, ult = sh.getLastRow(), rows = [], truncado = false;
  function txt(v, fmt) { return v instanceof Date ? Utilities.formatDate(v, PM_TZ, fmt) : String(v === undefined || v === null ? '' : v).trim(); }
  if (ult > 1) {
    var ini = Math.max(2, ult - INSP_LINHAS_CAUDA + 1), vals = sh.getRange(ini, 1, ult - ini + 1, h.length).getValues();
    vals.forEach(function(l, i) {
      var o = {}; h.forEach(function(col, j) { o[col] = l[j]; });
      o.Data = txt(o.Data, 'yyyy-MM-dd'); o.Hora = txt(o.Hora, 'HH:mm'); o.Criado_Em = txt(o.Criado_Em, 'yyyy-MM-dd HH:mm'); o._ord = ini + i;
      rows.push(o);
    });
    var primeira = rows.length ? rows[0].Data : '';
    truncado = ini > 2 && inspDataValida_(primeira) && primeira >= pmSomaDias_(hoje, -dias);
  }
  var ativos = null, it = inspItensCalc_(sheetToObjects(getSheet('inspecaoItens'))).itens;
  if (it.length) { ativos = {}; it.forEach(function(x) { ativos[inspChave_(x.Sala, x.Equipamento, x.Sub_Item)] = 1; }); }
  var r = inspAlertasCalc_(rows, hoje, dias, ativos);
  return { ok: true, hoje: hoje, dias: dias, total: r.alertas.length, alertas: r.alertas, truncado: truncado };
}

// ═════════════════════════════════════════════════════════════════
// v20 — LIMPEZA DA BASE (rodar no editor: Preview, ler o Registro de execução, depois Real)
// ═════════════════════════════════════════════════════════════════
var LIMPEZA_COLUNAS_VAZIAS = [['ordens', 'Pecas_Utilizadas']]; // só apaga a coluna se TODA a coluna estiver vazia

// Puro. rows = objetos de Configuracoes na ordem da aba. Devolve os índices (0 = 1ª linha de dados) a apagar:
// por Chave repetida, fica a linha de Atualizado_Em mais recente (empate: a primeira). Chave vazia é ignorada.
function limpezaConfigDuplicadas_(rows) {
  var grupos = {}, apagar = [];
  rows.forEach(function(r, i) {
    var k = String(r.Chave === undefined || r.Chave === null ? '' : r.Chave).trim();
    if (!k) return;
    (grupos[k] = grupos[k] || []).push(i);
  });
  Object.keys(grupos).forEach(function(k) {
    var idx = grupos[k];
    if (idx.length < 2) return;
    var melhor = idx[0], melhorT = String(rows[idx[0]].Atualizado_Em === undefined ? '' : rows[idx[0]].Atualizado_Em);
    idx.slice(1).forEach(function(i) {
      var t = String(rows[i].Atualizado_Em === undefined ? '' : rows[i].Atualizado_Em);
      if (t > melhorT) { melhor = i; melhorT = t; }
    });
    idx.forEach(function(i) { if (i !== melhor) apagar.push(i); });
  });
  return apagar.sort(function(a, b) { return a - b; });
}

// Puro. Coluna existe e nenhuma linha de dados tem valor (texto em branco conta como vazio).
function limpezaColunaVazia_(valores, nomeColuna) {
  var h = valores[0] || [], c = h.indexOf(nomeColuna);
  if (c < 0) return { existe: false, vazia: false, col: -1 };
  for (var i = 1; i < valores.length; i++) {
    if (String(valores[i][c] === undefined || valores[i][c] === null ? '' : valores[i][c]).trim() !== '') return { existe: true, vazia: false, col: c };
  }
  return { existe: true, vazia: true, col: c };
}

// Só relata (não mexe): problemas de dados que precisam de decisão humana.
function limpezaRelatorio_(maquinas, usuarios) {
  var out = [], tags = {};
  maquinas.forEach(function(m) {
    var t = String(m.Tag === undefined ? '' : m.Tag).trim();
    if (t) (tags[t] = tags[t] || []).push(String(m.ID_Maquina));
  });
  Object.keys(tags).forEach(function(t) { if (tags[t].length > 1) out.push('Tag repetida "' + t + '": ' + tags[t].join(' | ')); });
  var padrao = usuarios.filter(function(u) { return String(u.Senha_Hash === undefined ? '' : u.Senha_Hash) === 'mudar123'; });
  if (padrao.length) out.push(padrao.length + ' usuário(s) ainda com a senha padrão (troca pendente): ' + padrao.map(function(u) { return u.Login; }).join(', '));
  return out;
}

function limparBaseV20Preview() { limparBaseV20_(false); }
function limparBaseV20Real() { limparBaseV20_(true); }

function limparBaseV20_(real) {
  var plano = { cfgApagar: [], colunas: [] };
  var shC = getSheet('configuracoes'), cfg = sheetToObjects(shC);
  plano.cfgApagar = limpezaConfigDuplicadas_(cfg);
  LIMPEZA_COLUNAS_VAZIAS.forEach(function(x) {
    var sh = getSheet(x[0]), r = limpezaColunaVazia_(sh.getDataRange().getValues(), x[1]);
    if (r.existe) plano.colunas.push({ key: x[0], nome: x[1], vazia: r.vazia });
  });
  Logger.log((real ? 'LIMPEZA REAL' : 'PRÉVIA (nada foi gravado)') + ' | Configuracoes: ' + plano.cfgApagar.length + ' linha(s) duplicada(s) a apagar | colunas: ' +
             plano.colunas.map(function(c) { return c.nome + (c.vazia ? ' (vazia, será apagada)' : ' (TEM DADOS, será mantida)'); }).join('; '));
  plano.cfgApagar.forEach(function(i) { Logger.log('  apagar Configuracoes linha ' + (i + 2) + ' (Chave ' + cfg[i].Chave + ', Atualizado_Em ' + cfg[i].Atualizado_Em + ')'); });
  limpezaRelatorio_(sheetToObjects(getSheet('maquinas')), sheetToObjects(getSheet('usuarios'))).forEach(function(m) { Logger.log('ATENÇÃO (só relato): ' + m); });
  if (!real) return;
  if (!plano.cfgApagar.length && !plano.colunas.some(function(c) { return c.vazia; })) { Logger.log('Nada a limpar.'); return; }
  var nome = 'SIGMAN_pre_limpeza_v20_' + Utilities.formatDate(new Date(), PM_TZ, 'yyyy-MM-dd_HHmm');
  DriveApp.getFileById(SHEET_ID).makeCopy(nome); // falhou? lança e NADA é apagado
  Logger.log('Backup criado: ' + nome);
  var res = comLock(function() {
    var cfg2 = sheetToObjects(getSheet('configuracoes')), apagar = limpezaConfigDuplicadas_(cfg2), sh = getSheet('configuracoes'), n = 0, c = 0;
    // sheetToObjects descarta linhas totalmente vazias: pos[] mapeia o índice dele para a linha real da aba.
    var dados = sh.getDataRange().getValues(), iK = dados[0].indexOf('Chave'), pos = [];
    for (var i = 1; i < dados.length; i++) if (dados[i].some(function(x) { return x !== ''; })) pos.push(i);
    apagar.forEach(function(k) { // confere TODAS antes de apagar qualquer uma
      if (String(dados[pos[k]][iK]).trim() !== String(cfg2[k].Chave).trim()) throw new Error('Linha de Configuracoes mudou durante a limpeza. Nada foi apagado; rode de novo.');
    });
    apagar.slice().sort(function(a, b) { return b - a; }).forEach(function(k) { sh.deleteRow(pos[k] + 1); n++; }); // de baixo p/ cima
    LIMPEZA_COLUNAS_VAZIAS.forEach(function(x) {
      var s2 = getSheet(x[0]), r = limpezaColunaVazia_(s2.getDataRange().getValues(), x[1]);
      if (r.existe && r.vazia) { s2.deleteColumn(r.col + 1); c++; }
    });
    return { ok: true, linhas: n, colunas: c };
  });
  if (!res.ok) { Logger.log('❌ ' + res.error); return; }
  Logger.log('✅ Limpeza concluída: ' + res.linhas + ' linha(s) de Configuracoes e ' + res.colunas + ' coluna(s) apagada(s).');
  logGravacao('editor', 'limparBaseV20', 'configuracoes', '', 'sucesso', res.linhas + ' linhas, ' + res.colunas + ' colunas');
}
