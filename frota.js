/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
const Frota = (() => {
  'use strict';
  const iconSvg = window.iconSvg;

  const SINGLE_SHIFT_PROFILES = window.Util.SINGLE_SHIFT_PROFILES;
  const DEFAULT_LOCATIONS = ['Tenda 1', 'Tenda 10', 'Fábrica 1', 'Fábrica 8', 'Fábrica 14'];
  const CUSTOM_LOCAL_VALUE = '__OUTRO_LOCAL__';

  // SLA do lead SAIR -> CONCLUIR (trânsito + espera/descarga);
  // retorno é KPI separado, fora do lead (Eric 16/12/2026).
  const CYCLE_SLA_LIMIT_MIN = 50;
  const CYCLE_SLA_WARN_MIN = 40;

  const DELAY_REASONS = [
    'Fila de espera para descarregar na linha.',
    'Falta de empilhadeira / operador na descarga.',
    'Área de descarga / doca congestionada.',
    'Atraso na conferência / recebimento.',
    'Retenção no retorno / desvio operacional.',
    'Troca de bateria / abastecimento.'
  ];

  const OCCURRENCES_BY_STAGE = {
    CARREGANDO: [
      'Aguardando separação de material.',
      'Falta de empilhadeira / operador.',
      'Divergência de etiqueta / lote.',
      'Doca ocupada.'
    ],
    TRANSITO_DESCARGA: [
      'Fila de espera para descarregar.',
      'Atraso na conferência / recebimento.',
      'Falta de espaço na área de descarga.',
      'Portão / acesso bloqueado.'
    ],
    GERAL: [
      'Troca de bateria / abastecimento.',
      'Desvio para atividade extra.',
      'Retorno com embalagens vazias / resíduo.',
      'Alerta técnico na frota (rodando).'
    ]
  };

  const HANDOVER_CONDITIONS = [
    { id: '🔋 Bateria OK', label: 'Bateria OK', icon: 'battery-medium' },
    { id: '🔌 Em Carga', label: 'Em Carga', icon: 'plug-zap' },
    { id: '⚠️ Avaria / Obs.', label: 'Avaria / Obs.', icon: 'triangle-alert' }
  ];

  const HANDOVER_CARGO_TYPES = [
    { id: 'Vazia', label: 'Vazia', icon: 'circle' },
    { id: 'Caixaria', label: 'Caixaria', icon: 'package' },
    { id: 'Aramados', label: 'Aramados', icon: 'layout-grid' },
    { id: 'Resíduo', label: 'Resíduo', icon: 'recycle' }
  ];

  const STATUS_META = {
    AGUARDANDO_TURNO: { label: 'AGUARDANDO TURNO', icon: 'hourglass', color: 'var(--muted)', bg: 'rgba(148,163,184,.16)' },
    DISPONIVEL: { label: 'DISPONÍVEL', icon: 'circle-check', color: 'var(--success-text)', bg: 'var(--success-soft)' },
    CARREGANDO: { label: 'CARREGANDO', icon: 'package', color: 'var(--byd-cyan-text)', bg: 'var(--byd-cyan-soft)' },
    EM_ROTA: { label: '1. SAÍDA / EM ROTA', icon: 'truck', color: 'var(--warning-text)', bg: 'var(--warning-soft)' },
    DESCARREGANDO: { label: '2. ESPERA / DESCARGA', icon: 'map-pin', color: 'var(--byd-blue-text)', bg: 'var(--byd-blue-soft)' },
    RETORNANDO: { label: '3. RETORNANDO', icon: 'refresh-cw', color: 'var(--byd-cyan-text)', bg: 'var(--byd-cyan-soft)' },
    MANUTENCAO: { label: 'MANUTENÇÃO', icon: 'wrench', color: 'var(--danger-text)', bg: 'var(--danger-soft)' }
  };

  let state = {
    session: null,
    resources: [],
    frotasPatio: [],
    ciclosViagens: [],
    configFrota: { meta_viagens_turno: 6, 'Turno A': 6, 'Turno B': 6, 'Turno C': 6, meta_viagens_dia: 56, 'Dia Turno A': 56, 'Dia Turno B': 56, 'Dia Turno C': 56 },
    selectedFrota: '',
    selectedLocal: 'Tenda 10',
    customLocalText: '',
    pontoRef: '',
    handoverCondition: '🔋 Bateria OK',
    handoverCargo: 'Vazia',
    selectedDestino: 'Fábrica 1',
    customDestinoText: '',
    duasEntregas: false,
    selectedDestino2: 'Fábrica 8',
    customDestino2Text: '',
    selectedRetorno: 'Tenda 10',
    customRetornoText: '',
    handoverLocal: '',
    customHandoverLocalText: '',
    maintLocal: '',
    customMaintLocalText: '',
    showPostDeliveryChoice: false,
    modoApoio: Boolean(localStorage.getItem('byd_modo_apoio')),
    lastCompletedTripId: '',
    lastDeliveryLocation: '',
    showHandoverModal: false,
    showOccurrenceModal: false,
    showMaintenanceModal: false,
    selectedOccurrence: '',
    customOccurrence: '',
    maintenanceReason: 'Problemas técnicos com a frota.',
    manageDate: '',
    manageDateManual: false,
    manageShift: '',
    soundEnabled: localStorage.getItem('byd_frota_sound') !== 'off',
    alertedTripKeys: new Set(),
    delayModalTarget: null,
    openFolds: new Set(),
    selectedDelayReason: DELAY_REASONS[0],
    customDelayReason: '',
    busy: false
  };

  let tickerId = null;
  let tickCount = 0;

  const esc = window.Util.escapeHtml;

  // Frotas enxuto (11/12/2026): seções recolhíveis no padrão do Cockpit
  // (details.cockpit-fold). O render recria o DOM, então o estado
  // aberto/fechado vive em state.openFolds e é capturado antes de cada
  // re-render — bloco aberto não fecha no meio do preenchimento.
  const FOLD_CHEVRON = '<span class="cockpit-fold-chevron" aria-hidden="true"><svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>';

  function foldHtml(id, titleHtml, summary, bodyHtml, opts = {}) {
    const open = state.openFolds.has(id) ? ' open' : '';
    const style = opts.style ? ` style="${opts.style}"` : '';
    const sumClass = opts.summaryClass ? ` ${opts.summaryClass}` : '';
    return `
      <details class="card cockpit-fold" data-fold-id="${id}"${open}${style}>
        <summary>
          <span class="cockpit-fold-title">${titleHtml}</span>
          <span class="cockpit-fold-summary${sumClass}">${esc(summary)}</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">${bodyHtml}</div>
      </details>`;
  }

  function captureFoldState(container) {
    if (!container) return;
    // Folds-modais do motorista só capturam com o modal ativo: ao fechar
    // pelo botão, o DOM antigo ainda está aberto e não pode ressuscitar.
    const modalAtivo = {
      'driver-ocorrencia': state.showOccurrenceModal,
      'driver-passagem': state.showHandoverModal,
      'driver-manutencao': state.showMaintenanceModal
    };
    container.querySelectorAll('details[data-fold-id]').forEach((d) => {
      const id = d.dataset.foldId;
      if (id in modalAtivo && !modalAtivo[id]) return;
      if (d.open) state.openFolds.add(id);
      else state.openFolds.delete(id);
    });
  }

  function bindFoldToggles() {
    document.querySelectorAll('details[data-fold-id]').forEach((d) => {
      d.addEventListener('toggle', () => {
        if (d.open) state.openFolds.add(d.dataset.foldId);
        else state.openFolds.delete(d.dataset.foldId);
      });
    });
  }

  const todayStr = window.Util.todayStr;

  const normTurn = window.Util.normTurn;

  function getLockedShiftInfo(session = state.session) {
    const s = session || (typeof DB !== 'undefined' && typeof DB.getSession === 'function' ? DB.getSession() : null);
    return window.Util.lockedShiftInfo({
      profile: s?.Perfil || '',
      turn: s?.Turno_Vinculado || s?.Turno || ''
    });
  }

  function normalizeSessionTurn(sessionObj) {
    if (!sessionObj) return null;
    const lock = getLockedShiftInfo(sessionObj);
    if (lock.isLocked && lock.lockedTurn) {
      return { ...sessionObj, Turno: lock.lockedTurn, Turno_Vinculado: lock.lockedTurn };
    }
    return sessionObj;
  }

  // Faixas das metas (mesmas dos inputs max=30/max=300; padroes
  // 6/motorista e 56/dia). Valor fora da faixa, negativo, zero ou
  // fracionario e invalido: na leitura cai para o fallback valido
  // e no salvar e rejeitado com erro visivel, sem gravar nada.
  const META_MOTORISTA_MAX = 30;
  const META_DIA_MAX = 300;
  function metaValida(valor, maximo, padrao) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 1 && n <= maximo ? n : padrao;
  }

  function getMetaForShift(shiftValue) {
    const cfg = state.configFrota || {};
    const fallback = metaValida(cfg.meta_viagens_turno, META_MOTORISTA_MAX, 6);
    const normalized = normTurn(shiftValue);
    if (normalized === 'ALL') return fallback;
    return metaValida(cfg[normalized], META_MOTORISTA_MAX, fallback);
  }

  // Meta de viagens do dia/turno (progresso geral do Relatório do
  // Turno, padrão 56). Não confundir com a meta individual (6/motorista).
  function getMetaDiaForShift(shiftValue) {
    const cfg = state.configFrota || {};
    const fallback = metaValida(cfg.meta_viagens_dia, META_DIA_MAX, 56);
    const normalized = normTurn(shiftValue);
    if (normalized === 'ALL') return fallback;
    return metaValida(cfg[`Dia ${normalized}`], META_DIA_MAX, fallback);
  }

  function operationalDateStr(shiftValue, now = new Date()) {
    return window.Util.operationalDate(shiftValue, now, 9);
  }

  function getContextualOccurrences(status) {
    let stageTitle = 'Sugestões da Etapa Atual';
    let stageItems = [];
    if (status === 'CARREGANDO') {
      stageTitle = 'Etapa: Carregamento';
      stageItems = OCCURRENCES_BY_STAGE.CARREGANDO;
    } else if (status === 'EM_ROTA' || status === 'DESCARREGANDO') {
      stageTitle = 'Etapa: Rota / Descarga';
      stageItems = OCCURRENCES_BY_STAGE.TRANSITO_DESCARGA;
    }
    return {
      stageTitle,
      stageItems,
      generalItems: OCCURRENCES_BY_STAGE.GERAL,
      all: [...stageItems, ...OCCURRENCES_BY_STAGE.GERAL]
    };
  }

  function splitOccurrenceEntries(rawText) {
    // Auditoria do sistema (passagem automatica/descarga herdada)
    // nao e ocorrencia do motorista: fora de contagem/PNG.
    return String(rawText || '')
      .split(/\s*\|\s*/)
      .map((s) => s.trim())
      .filter((s) => s && !/^\[(PASSAGEM AUTOMÁTICA|DESCARGA HERDADA|ENTREGA 2 HERDADA)/.test(s));
  }

  function getAvailableLocations(extraLocals = []) {
    const seen = new Map();
    const lock = getLockedShiftInfo();
    const addLoc = (val) => {
      const clean = String(val || '').trim();
      if (!clean || clean === CUSTOM_LOCAL_VALUE || clean.toUpperCase() === 'APOIO') return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };

    DEFAULT_LOCATIONS.forEach(addLoc);
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() === 'LOCAL' && String(r.Ativo || 'SIM').toUpperCase() === 'SIM') {
        const rTurn = normTurn(r.Turno_Vinculado);
        if (lock.isLocked && lock.lockedTurn && rTurn !== 'ALL' && rTurn !== lock.lockedTurn) return;
        addLoc(r.Nome);
      }
    });
    (state.frotasPatio || []).forEach((fp) => {
      if (lock.isLocked && lock.lockedTurn) {
        const fpTurn = normTurn(fp.turno_atual || fp.ultimo_turno);
        if (fpTurn !== 'ALL' && fpTurn !== lock.lockedTurn) return;
      }
      addLoc(fp.local_atual);
      addLoc(fp.destino);
    });
    (state.ciclosViagens || []).slice(-60).forEach((c) => {
      if (lock.isLocked && lock.lockedTurn && normTurn(c.turno) !== lock.lockedTurn) return;
      addLoc(c.origem);
      addLoc(c.destino);
    });
    extraLocals.forEach(addLoc);

    return [...seen.values()];
  }

  function renderLocationSelect(selectId, inputId, selectedVal, customText, excludeLoc = '') {
    const locs = getAvailableLocations([selectedVal]).filter((l) => !excludeLoc || l !== excludeLoc);
    const isCustom = selectedVal === CUSTOM_LOCAL_VALUE || (selectedVal && !locs.includes(selectedVal));
    const activeVal = isCustom ? CUSTOM_LOCAL_VALUE : (locs.includes(selectedVal) ? selectedVal : (locs[0] || ''));
    const textVal = isCustom ? (customText || (selectedVal !== CUSTOM_LOCAL_VALUE ? selectedVal : '')) : '';

    return `
      <select class="control" id="${selectId}">
        ${locs.map((loc) => `<option value="${esc(loc)}" ${loc === activeVal ? 'selected' : ''}>${esc(loc)}</option>`).join('')}
        <option value="${CUSTOM_LOCAL_VALUE}" ${activeVal === CUSTOM_LOCAL_VALUE ? 'selected' : ''}>+ Outro local (digitar)...</option>
      </select>
      ${activeVal === CUSTOM_LOCAL_VALUE ? `
        <input class="control u-d4316970" type="text" id="${inputId}" placeholder="Digite o nome do novo local" value="${esc(textVal)}">
      ` : ''}
    `;
  }

  function resolveLocationValue(selectId, inputId, fallback = 'Tenda 10') {
    const sel = document.getElementById(selectId)?.value || fallback;
    if (sel === CUSTOM_LOCAL_VALUE) {
      const typed = (document.getElementById(inputId)?.value || '').trim();
      return typed || fallback;
    }
    return sel;
  }

  function formatTimeHM(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  // Durações da aba Frotas sempre em HH:MM (largura fixa, igual aos
  // horários acima dos cards), sem mudar nenhum cálculo em minutos.
  function formatDurationHM(totalMinutes) {
    if (totalMinutes === null || totalMinutes === undefined || totalMinutes === '') return '--:--';
    const min = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const p = (n) => String(n).padStart(2, '0');
    return `${p(Math.floor(min / 60))}:${p(min % 60)}`;
  }

  // Contador do ciclo/etapa também em HH:MM decorrido (ex.: 180 min
  // corridos viram 03:00), nunca minutos:segundos nem minutos soltos.
  function formatSecondsHM(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    return formatDurationHM(Math.floor(sec / 60));
  }

  function formatElapsed(isoStart, offsetSec = 0) {
    const ms = Date.now() - new Date(isoStart || '').getTime();
    const baseSec = Number.isNaN(ms) || ms < 0 ? 0 : Math.floor(ms / 1000);
    return formatSecondsHM(baseSec + (Number(offsetSec) || 0));
  }

  function elapsedSeconds(isoStart) {
    const ms = Date.now() - new Date(isoStart || '').getTime();
    return Number.isNaN(ms) || ms < 0 ? 0 : Math.floor(ms / 1000);
  }

  function playBottleneckBeep() {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.22].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, ctx.currentTime + delay);
        gain.gain.setValueAtTime(0.14, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.17);
      });
    } catch (_) {}
  }

  const copyTextToClipboard = window.Util.copyText;
  const toast = (msg, duration = 3800) => window.Util.toast(msg, { duration });

  // =========================================================================
  // CÁLCULO DOS 3 TEMPOS DO CICLO (SAÍDA/TRÂNSITO + ESPERA/DESCARGA + RETORNO)
  // =========================================================================
  function analyzeActiveFleetCycle(frotaObj) {
    const activeStatuses = ['EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'];
    // Fonte unica (Eric 15/12 22:10): em viagem exige
    // viagem_atual_id + etapa ativa (CARREGANDO inclusive);
    // o SLA de 3 tempos so rastreia rota/descarga/retorno.
    const isEmViagem = Boolean(frotaObj.viagem_atual_id
      && ['CARREGANDO', ...activeStatuses].includes(frotaObj.status));
    const isTrackedCycle = Boolean(frotaObj.viagem_atual_id
      && activeStatuses.includes(frotaObj.status));

    const trip = frotaObj.viagem_atual_id
      ? (state.ciclosViagens || []).find((c) => c.id_viagem === frotaObj.viagem_atual_id)
      : null;

    if (!isTrackedCycle) {
      return {
        isTrackedCycle: false,
        isEmViagem,
        trip,
        transitoMin: 0,
        descargaMin: 0,
        retornoMin: 0,
        totalMin: 0,
        totalSec: 0,
        priorSec: 0,
        bottleneckStage: '',
        severity: 'IDLE',
        pctSla: 0,
        occurrences: trip ? splitOccurrenceEntries(trip.ocorrencia || trip.descricao_ocorrencia) : []
      };
    }

    const stageSec = elapsedSeconds(frotaObj.etapa_inicio);
    const stageMin = Math.floor(stageSec / 60);

    let transitoSec = 0;
    let descargaSec = 0;
    let retornoSec = 0;

    if (frotaObj.status === 'EM_ROTA') {
      transitoSec = stageSec;
    } else if (frotaObj.status === 'DESCARREGANDO') {
      // Transito dos timestamps (saida -> chegada); min_* legado
      // so como reserva quando o marco nao veio no snapshot.
      const saida = trip?.saida_rota || trip?.hora_saida;
      const chegada = trip?.chegada_descarga || frotaObj.etapa_inicio;
      if (saida && chegada) {
        const diff = Math.floor((new Date(chegada).getTime() - new Date(saida).getTime()) / 1000);
        transitoSec = diff > 0 ? diff : 0;
      } else if (Number(trip?.min_transito) > 0) {
        transitoSec = Number(trip.min_transito) * 60;
      }
      descargaSec = stageSec;
    } else if (frotaObj.status === 'RETORNANDO') {
      const diffSec = (a, b) => {
        if (!a || !b) return 0;
        const d = Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 1000);
        return d > 0 ? d : 0;
      };
      transitoSec = diffSec(trip?.saida_rota, trip?.chegada_descarga)
        || (Number(trip?.min_transito) || 0) * 60;
      descargaSec = diffSec(trip?.chegada_descarga, trip?.fim_entrega)
        || (Number(trip?.min_descarga) || 0) * 60;
      retornoSec = stageSec;
    }

    const transitoMin = Math.floor(transitoSec / 60);
    const descargaMin = Math.floor(descargaSec / 60);
    const retornoMin = Math.floor(retornoSec / 60);
    // Lead em curso = SAIR ate agora/concluir; retorno nao entra.
    const totalSec = transitoSec + descargaSec;
    const totalMin = Math.floor(totalSec / 60);
    const priorSec = frotaObj.status === 'RETORNANDO' ? totalSec : Math.max(0, totalSec - stageSec);

    let bottleneckStage = '1. Saída / Rota';
    let maxStage = transitoSec;
    if (descargaSec > maxStage) {
      maxStage = descargaSec;
      bottleneckStage = '2. Espera / Descarga';
    }
    // Retorno fora do lead: gargalo do SLA e transito/descarga.

    let severity = 'OK';
    if (totalMin >= CYCLE_SLA_LIMIT_MIN) severity = 'CRITICAL';
    else if (totalMin >= CYCLE_SLA_WARN_MIN) severity = 'WARN';

    const pctSla = Math.min(100, Math.round((totalMin / CYCLE_SLA_LIMIT_MIN) * 100));
    const occurrences = trip ? splitOccurrenceEntries(trip.ocorrencia || trip.descricao_ocorrencia) : [];

    return {
      isTrackedCycle: true,
      isEmViagem,
      trip,
      transitoMin,
      descargaMin,
      retornoMin,
      stageMin,
      totalMin,
      totalSec,
      priorSec,
      bottleneckStage,
      severity,
      pctSla,
      occurrences
    };
  }

  function evaluateBottleneckAlerts(frotas) {
    let newlyExceeded = null;
    frotas.forEach((f) => {
      const cycle = analyzeActiveFleetCycle(f);
      if (cycle.isTrackedCycle && cycle.severity === 'CRITICAL') {
        const key = `${f.frota}|${f.viagem_atual_id || f.etapa_inicio}`;
        if (!state.alertedTripKeys.has(key)) {
          state.alertedTripKeys.add(key);
          newlyExceeded = { frota: f, cycle };
        }
      }
    });

    if (newlyExceeded) {
      playBottleneckBeep();
      toast(
        `ALERTA GARGALO (≥${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}): ${newlyExceeded.frota.frota} (${newlyExceeded.frota.motorista_atual || 'Motorista'}) atingiu ${formatDurationHM(newlyExceeded.cycle.totalMin)}!`,
        6000
      );
    }
  }

  // B2 (P1): geometria do anel de SLA (r=46 → circunferência 289,03).
  // B7 (P10): anel maior (104 px) para o número herói de 28 px caber.
  const SLA_RING_CIRCUMFERENCE = 289.03;
  function slaRingOffset(pctSla) {
    const pct = Math.min(100, Math.max(0, Number(pctSla) || 0));
    return (SLA_RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2);
  }
  function slaRingBand(totalMin) {
    if (totalMin >= CYCLE_SLA_LIMIT_MIN) return 'critical';
    if (totalMin >= CYCLE_SLA_WARN_MIN) return 'warn';
    return 'ok';
  }

  // B3 (P2): faixa "Atenção agora" — só liderança, suporte e admin geral (Q3).
  function canSeeAttentionStrip() {
    const perfil = String((state.session && state.session.Perfil) || '').toUpperCase();
    return ['LIDER_TURNO', 'SUPORTE_TURNO', 'ADMIN_GERAL', 'COORDENADOR'].includes(perfil);
  }

  // COORDENADOR: gestão somente leitura — sem metas, cobrança, liberar
  // frota nem forçar passagem (a camada de dados também nega a escrita).
  function isReadOnlyCoordinator() {
    return String((state.session && state.session.Perfil) || '').toUpperCase() === 'COORDENADOR';
  }

  // Fonte unica em viagem x parada (Util.resumoEstadoFrotas):
  // Frotas, Cockpit e ranking leem daqui, nunca de ciclo solto.
  function estadoFrotasAtual(shiftFilter = 'ALL', frotas) {
    return window.Util.resumoEstadoFrotas(
      frotas || getCatalogFrotas(shiftFilter),
      state.ciclosViagens || [],
      { turno: shiftFilter }
    );
  }

  // CARREGANDO inferido (Eric 16/12): lancamento do operador sem
  // SAIR do motorista. So leitura (Util.carregandoInferidoPorFrota):
  // nao grava status/ciclo, nao trava e nao muda contagem/lead.
  function carregandoInferidoMap(frotas, opts) {
    try {
      const apontamentos = (typeof DB !== 'undefined' && DB.getCachedApontamentos)
        ? DB.getCachedApontamentos() : [];
      return window.Util.carregandoInferidoPorFrota(
        frotas || state.frotasPatio || [], apontamentos, state.ciclosViagens || [], opts || {});
    } catch (_) { return {}; }
  }
  function carregandoInferidoDe(frotaObj) {
    if (!frotaObj) return null;
    return carregandoInferidoMap([frotaObj])[String(frotaObj.frota || '').toUpperCase()] || null;
  }

  function orfaosSaneamentoHtml(orfaos) {
    if (!orfaos || !orfaos.length) return '';
    const lista = orfaos.slice(0, 4)
      .map((o) => `Frota ${esc(o.frota || '?')}${o.motorista ? ` · ${esc(o.motorista)}` : ''}`)
      .join('; ');
    const resto = orfaos.length > 4 ? ` e mais ${orfaos.length - 4}` : '';
    return `<div class="u-00ac3a03">${iconSvg('triangle-alert', 14)} Saneamento: ${orfaos.length} ciclo(s) órfão(s) fora da contagem (${lista}${resto}) — liderança conferir e fechar o ciclo antigo.</div>`;
  }

  // B3 (P2): o item de atenção das frotas a partir de cards já calculados.
  // O pior ciclo SLA (maior tempo) vence; a contagem "em viagem"
  // e os orfaos vem da fonte unica, nao dos ciclos EM_CURSO.
  function fleetAttentionFromCards(cards, estado) {
    const fonte = estado || window.Util.resumoEstadoFrotas(
      cards.map((r) => r.frotaObj), state.ciclosViagens || [], {});
    const comum = {
      trackedCount: fonte.emViagem,
      emViagemCount: fonte.emViagem,
      entregas2Aguardando: fonte.entregas2Aguardando,
      orfaos: fonte.orfaos,
      estadoFrotas: fonte
    };
    const tracked = cards.filter((r) => r.cycle.isTrackedCycle)
      .sort((a, b) => b.cycle.totalSec - a.cycle.totalSec);
    if (!tracked.length) {
      return (fonte.emViagem || fonte.orfaos.length)
        ? { ...comum, kind: 'clear' } : null;
    }
    const worst = tracked[0];
    const c = worst.cycle;
    const base = {
      ...comum,
      frota: worst.frotaObj.frota,
      motorista: worst.frotaObj.motorista_atual || 'Motorista',
      totalMin: c.totalMin,
      transitoMin: c.transitoMin,
      descargaMin: c.descargaMin,
      retornoMin: c.retornoMin,
      bottleneckStage: c.bottleneckStage
    };
    if (c.severity === 'CRITICAL') return { ...base, kind: 'critical', overMin: c.totalMin - CYCLE_SLA_LIMIT_MIN };
    if (c.severity === 'WARN') return { ...base, kind: 'warn', minLeft: CYCLE_SLA_LIMIT_MIN - c.totalMin };
    return { ...base, kind: 'clear' };
  }

  // B3 (P2): o item de atenção das frotas para um filtro de turno.
  // Exposto no window.Frota para o cockpit reutilizar o mesmo cálculo.
  function computeFleetAttention(shiftFilter = 'ALL') {
    const frotas = getCatalogFrotas(shiftFilter);
    const cards = frotas.map((f) => ({ frotaObj: f, cycle: analyzeActiveFleetCycle(f) }));
    return fleetAttentionFromCards(cards, estadoFrotasAtual(shiftFilter, frotas));
  }

  function fleetAttentionStripHtml(att, scopeLabel) {
    const label = `Atenção agora · ${scopeLabel}`;
    if (!att || att.kind === 'clear') {
      const n = att ? att.emViagemCount : 0;
      const e2 = att && att.entregas2Aguardando
        ? ` · ${att.entregas2Aguardando} entrega 2 aguardando` : '';
      return `<article class="card card-hero attention-strip attention-clear">
        <div class="attention-strip-inner">
          <div>
            <div class="u-97a34db3">${esc(label)}</div>
            <strong class="u-fd91441e">${iconSvg('circle-check', 18)} Tudo no trilho — nenhuma frota perto do limite${n ? ` (${n} em viagem${e2})` : ''}.</strong>
            ${att ? orfaosSaneamentoHtml(att.orfaos) : ''}
          </div>
        </div>
      </article>`;
    }
    const sub = `Saída ${formatDurationHM(att.transitoMin)} + Descarga ${formatDurationHM(att.descargaMin)} + Retorno ${formatDurationHM(att.retornoMin)} · Maior retenção: ${esc(att.bottleneckStage)}`;
    if (att.kind === 'critical') {
      return `<article class="card card-hero attention-strip attention-critical">
        <div class="attention-strip-inner">
          <div>
            <div class="u-97a34db3">${esc(label)}</div>
            <strong class="u-fd91441e">${iconSvg('siren', 18)} Frota ${esc(att.frota)} a ${formatDurationHM(att.totalMin)} — atraso a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)} (+${formatDurationHM(att.overMin)}) · ${esc(att.motorista)}</strong>
            <div class="u-00ac3a03">${sub}</div>
            ${orfaosSaneamentoHtml(att.orfaos)}
          </div>
          <button type="button" class="button button-danger" data-attention-action="frota">Ver frota</button>
        </div>
      </article>`;
    }
    return `<article class="card card-hero attention-strip attention-warn">
      <div class="attention-strip-inner">
        <div>
          <div class="u-97a34db3">${esc(label)}</div>
          <strong class="u-fd91441e">${iconSvg('triangle-alert', 18)} Frota ${esc(att.frota)} a ${formatDurationHM(att.totalMin)} de ciclo — faltam ${formatDurationHM(att.minLeft)} para ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)} · ${esc(att.motorista)}</strong>
          <div class="u-00ac3a03">${sub}</div>
          ${orfaosSaneamentoHtml(att.orfaos)}
        </div>
        <button type="button" class="button" data-attention-action="frota">Ver frota</button>
      </div>
    </article>`;
  }

  function ensureAttentionStripHost() {
    let host = document.getElementById('attentionStrip');
    if (host) return host;
    const manageHost = document.getElementById('frotasManageContainer');
    if (!manageHost) return null;
    host = document.createElement('div');
    host.id = 'attentionStrip';
    host.className = 'attention-strip-host';
    host.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-attention-action]') : null;
      if (!btn || btn.dataset.attentionAction !== 'frota') return;
      const grid = document.getElementById('fleetCardsGrid');
      if (grid) grid.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    manageHost.insertAdjacentElement('beforebegin', host);
    return host;
  }

  // B3 (P2): atualiza a faixa só quando o conteúdo muda (nunca "pisca").
  function updateAttentionStripHost(host, att, scopeLabel) {
    if (!host) return;
    const key = att ? `${att.kind}|${att.frota || ''}|${att.totalMin || 0}|${att.emViagemCount || 0}|${att.entregas2Aguardando || 0}|orf${(att.orfaos || []).length}|${scopeLabel}` : `clear|${scopeLabel}`;
    if (host.dataset.attentionKey === key) return;
    host.dataset.attentionKey = key;
    const html = fleetAttentionStripHtml(att, scopeLabel);
    if (!host.innerHTML.trim()) { host.innerHTML = html; return; }
    host.classList.add('attention-swapping');
    if (host._attentionTimer) window.clearTimeout(host._attentionTimer);
    host._attentionTimer = window.setTimeout(() => {
      host.innerHTML = html;
      host.classList.remove('attention-swapping');
    }, 100);
  }

  // B3 (P2): recalcula a faixa a cada minuto — o número e a banda
  // (40/50 min) mudam com o tempo, não só quando chega dado novo.
  function refreshAttentionStrip() {
    if (!canSeeAttentionStrip()) return;
    const host = document.getElementById('attentionStrip');
    if (!host) return;
    const lock = getLockedShiftInfo();
    const shift = (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : state.manageShift;
    const scopeLabel = (lock.isLocked && lock.lockedTurn)
      ? `${lock.lockedTurn} (Turno Vinculado)`
      : (shift === 'ALL' ? 'Todos os Turnos' : shift);
    updateAttentionStripHost(host, computeFleetAttention(shift), scopeLabel);
  }

  function startTicker() {
    if (tickerId) return;
    // Aba oculta: nao gasta bateria/CPU redesenhando timer que ninguem
    // ve. Na volta, avalia na hora (atencao + passagem automatica),
    // sem esperar o proximo ciclo de 60 ticks.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      refreshAttentionStrip();
      avaliarPassagemAutomatica();
    });
    tickerId = setInterval(() => {
      if (document.hidden) return;
      document.querySelectorAll('[data-frota-timer]').forEach((node) => {
        const start = node.getAttribute('data-frota-timer');
        const offset = Number(node.getAttribute('data-frota-offset') || 0);
        if (start) {
          const next = formatElapsed(start, offset);
          // HH:MM só muda a cada minuto: não reescrever a cada segundo
          // evita layout shift ("hora saltando") nos cards.
          if (node.textContent !== next) node.textContent = next;
        }
      });
      // B2 (P1): atualiza o anel de SLA a cada tick (1 s, linear).
      document.querySelectorAll('[data-sla-ring]').forEach((node) => {
        const start = node.getAttribute('data-sla-ring');
        const offset = Number(node.getAttribute('data-sla-offset') || 0);
        if (!start) return;
        const totalSec = elapsedSeconds(start) + offset;
        const totalMin = totalSec / 60;
        const circle = node.querySelector('.sla-ring-progress');
        if (circle) circle.style.strokeDashoffset = slaRingOffset(Math.min(100, (totalMin / CYCLE_SLA_LIMIT_MIN) * 100));
        const band = slaRingBand(totalMin);
        node.classList.remove('sla-ring-ok', 'sla-ring-warn', 'sla-ring-critical');
        node.classList.add(`sla-ring-${band}`);
      });
      // B3 (P2): a faixa "Atenção agora" também envelhece com o tempo.
      tickCount += 1;
      if (tickCount % 60 === 0) {
        refreshAttentionStrip();
        avaliarPassagemAutomatica();
        const chave = pendenciasPassagemAutomatica()
          .map((p) => `${p.frota.frota}|${p.janela.estado}|${p.janela.minutosParaFim}`).join(',');
        if (chave !== passagemBannerChave) {
          passagemBannerChave = chave;
          if (state.session && !state.busy) render();
        }
      }
    }, 1000);
  }

  function returnToInitialScreen(message = 'Passagem de turno concluída! Informe o PIN para iniciar.') {
    state.session = null;
    state.selectedFrota = '';
    state.pontoRef = '';
    state.handoverCondition = '🔋 Bateria OK';
    state.handoverCargo = 'Vazia';
    state.showHandoverModal = false;
    state.showOccurrenceModal = false;
    state.showMaintenanceModal = false;
    state.openFolds.delete('driver-ocorrencia');
    state.openFolds.delete('driver-passagem');
    state.openFolds.delete('driver-manutencao');
    state.showPostDeliveryChoice = false;
    state.delayModalTarget = null;

    window.AppLogout(message);
  }

  function getCatalogFrotas(shiftFilter = 'ALL') {
    const lock = getLockedShiftInfo();
    const effectiveShift = (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : normTurn(shiftFilter);

    const registeredFrotasByCode = new Map();
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'FROTA') return;
      const code = String(r.Nome || '').trim().toUpperCase();
      if (code) registeredFrotasByCode.set(code, r);
    });

    const map = new Map();
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'FROTA') return;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const rTurn = normTurn(r.Turno_Vinculado);
      if (effectiveShift !== 'ALL' && rTurn !== 'ALL' && rTurn !== effectiveShift) return;
      const code = String(r.Nome || '').trim().toUpperCase();
      if (code && !map.has(code)) {
        map.set(code, { frota: code, turno_cadastro: rTurn === 'ALL' ? '' : rTurn });
      }
    });

    (state.frotasPatio || []).forEach((fp) => {
      const code = String(fp.frota || '').trim().toUpperCase();
      if (!code || map.has(code)) return;

      const reg = registeredFrotasByCode.get(code);
      if (reg) {
        if (String(reg.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
        const rTurn = normTurn(reg.Turno_Vinculado);
        if (effectiveShift !== 'ALL' && rTurn !== 'ALL' && rTurn !== effectiveShift) return;
        map.set(code, { frota: code, turno_cadastro: rTurn === 'ALL' ? '' : rTurn });
        return;
      }

      const fpTurn = normTurn(fp.turno_atual || fp.ultimo_turno);
      if (effectiveShift !== 'ALL' && fpTurn !== 'ALL' && fpTurn !== effectiveShift) return;
      map.set(code, { frota: code, turno_cadastro: fpTurn === 'ALL' ? '' : fpTurn });
    });

    return [...map.values()].map((item) => {
      const patio = (state.frotasPatio || []).find((f) => String(f.frota || '').trim().toUpperCase() === item.frota);
      return {
        frota: item.frota,
        local_atual: patio?.local_atual || 'Tenda 10',
        ponto_referencia: patio?.ponto_referencia || '',
        status: patio?.status || 'AGUARDANDO_TURNO',
        motorista_atual: patio?.motorista_atual || '',
        matricula_atual: patio?.matricula_atual || '',
        turno_atual: patio?.turno_atual || '',
        ultimo_motorista: patio?.ultimo_motorista || '',
        ultimo_turno: patio?.ultimo_turno || '',
        destino: patio?.destino || '',
        viagem_atual_id: patio?.viagem_atual_id || '',
        etapa_inicio: patio?.etapa_inicio || '',
        observacao: patio?.observacao || '',
        atualizado_em: patio?.atualizado_em || ''
      };
    }).sort((a, b) => a.frota.localeCompare(b.frota, 'pt-BR'));
  }

  // Mesmo canonico do db.js: acento/espaco/zero a esquerda nao
  // bloqueiam o titular na propria frota.
  function canonMatriculaFrota(v) {
    const t = String(v || '').trim().toUpperCase();
    return /^\d+$/.test(t) ? (t.replace(/^0+/, '') || '0') : t;
  }
  function canonNomeFrota(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().toUpperCase().replace(/\s+/g, ' ');
  }
  // Trava motorista = matricula + turno (espelho do db.js): nome
  // igual nao libera homonimo com matricula diferente, e frota de
  // outro turno nao e do motorista. Legado sem matricula: nome
  // completo igual no mesmo turno.
  function isSameDriver(frotaObj, session = state.session) {
    if (!frotaObj || !session) return false;
    const turnoFrota = normTurn(frotaObj.turno_atual);
    const turnoSessao = normTurn(session.Turno_Vinculado || session.Turno);
    if (['Turno A', 'Turno B', 'Turno C'].includes(turnoFrota)
      && ['Turno A', 'Turno B', 'Turno C'].includes(turnoSessao)
      && turnoFrota !== turnoSessao) return false;
    const mat = canonMatriculaFrota(session.Matricula);
    const nome = canonNomeFrota(session.Nome);
    const rowMat = canonMatriculaFrota(frotaObj.matricula_atual);
    if (mat && rowMat) return mat === rowMat;
    if (nome && frotaObj.motorista_atual && canonNomeFrota(frotaObj.motorista_atual) === nome) return true;
    return false;
  }

  function isFrotaLockedForOther(frotaObj, session = state.session) {
    if (!frotaObj) return false;
    if (['AGUARDANDO_TURNO', 'MANUTENCAO'].includes(frotaObj.status)) return false;
    const hasHolder = Boolean(frotaObj.motorista_atual || frotaObj.matricula_atual);
    if (!hasHolder) return false;
    return !isSameDriver(frotaObj, session);
  }

  function getDriverCurrentFrota() {
    const s = state.session;
    if (!s) return null;
    const lock = getLockedShiftInfo(s);
    return getCatalogFrotas(lock.lockedTurn || 'ALL').find((f) =>
      f.status !== 'AGUARDANDO_TURNO' &&
      f.status !== 'MANUTENCAO' &&
      isSameDriver(f, s)
    ) || null;
  }

  function hasOpenTrip(frotaObj) {
    if (!frotaObj) return false;
    return ['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO'].includes(frotaObj.status);
  }

  // 2 entregas mesma saída (Eric 15/12): ciclo 2 nasce aguardando
  // (id determinístico <id1>-E2) na saída e ativa sozinho ao
  // finalizar a entrega 1 — sem retorno/carregamento entre elas.
  function cicloSegundaEntregaAguardando(frotaObj) {
    const id1 = String(frotaObj?.viagem_atual_id || '');
    if (!id1 || id1.endsWith('-E2')) return null;
    return (state.ciclosViagens || []).find((c) =>
      c.id_viagem === `${id1}-E2`
      && String(c.status || '').toUpperCase() === 'AGUARDANDO_ENTREGA2') || null;
  }
  function duplaLocal(frotaObj) {
    try {
      const raw = JSON.parse(localStorage.getItem('byd_dupla_entrega') || 'null');
      if (raw && raw.idViagem1 === String(frotaObj?.viagem_atual_id || '')
        && String(raw.matricula || '') === String(state.session?.Matricula || '')) return raw;
    } catch (_) {}
    return null;
  }
  function infoDuplaAtual(frotaObj) {
    const ciclo2 = cicloSegundaEntregaAguardando(frotaObj);
    if (ciclo2) return { destino2: ciclo2.destino || '', ciclo2 };
    const local = duplaLocal(frotaObj);
    return local ? { destino2: local.destino2 || '', ciclo2: null } : null;
  }


  // Passagem automática (Eric 15/12): alerta 10 min antes do fim
  // do turno e, se esquecer, no fim do turno o app finaliza a
  // viagem e passa a frota (carregada/local preservados).
  let passagemAutoEmAndamento = false;
  const passagemAutoTentativas = new Map();
  const passagemAlertasEmitidos = new Set();
  let passagemBannerChave = '';

  function pendenciasPassagemAutomatica(now = new Date()) {
    return (state.frotasPatio || []).map((f) => {
      const status = String(f.status || '').toUpperCase();
      if (!['DISPONIVEL', 'CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(status)) return null;
      if (!f.motorista_atual && !f.matricula_atual) return null;
      const janela = window.Util.janelaPassagemMotorista(f.turno_atual, now);
      if (!janela) return null;
      const etapaInicio = f.etapa_inicio ? new Date(f.etapa_inicio) : null;
      if (etapaInicio && !Number.isNaN(etapaInicio.getTime())) {
        if (janela.proximoInicio && etapaInicio >= janela.proximoInicio) return null;
        // Disponível assumida depois do fim pode ser o motorista
        // seguinte: não alerta nem dispara contra ele.
        if (janela.estado === 'VENCIDA' && status === 'DISPONIVEL' && etapaInicio > janela.fim) return null;
      }
      return { frota: f, janela };
    }).filter(Boolean);
  }

  function cargaHerdadaInfo(frotaObj) {
    if (!frotaObj?.viagem_atual_id) return null;
    const texto = `${frotaObj.ponto_referencia || ''} ${frotaObj.observacao || ''}`;
    if (!texto.includes('[CARGA-HERDADA-PASSAGEM]')) return null;
    const m = texto.match(/proxima=([^;\s]+);destino2=([^;]+)/);
    let proxima = null;
    if (m) {
      try { proxima = { idViagem: decodeURIComponent(m[1]), destino: decodeURIComponent(m[2]).trim() }; } catch (_) {}
    }
    const ciclo = (state.ciclosViagens || []).find((c) => c.id_viagem === frotaObj.viagem_atual_id) || null;
    return { ciclo, proxima, motoristaOriginal: ciclo?.motorista || frotaObj.ultimo_motorista || '' };
  }

  function frotaCarregadaAguardando(frotaObj) {
    return Boolean(frotaObj?.status === 'AGUARDANDO_TURNO' && frotaObj.viagem_atual_id
      && `${frotaObj.ponto_referencia || ''} ${frotaObj.observacao || ''}`.includes('[PASSAGEM-AUTOMATICA-CARREGADA]'));
  }

  function passagemBannerHtml(pendencias, paraMotorista) {
    if (!pendencias.length) return '';
    const vencidas = pendencias.filter((p) => p.janela.estado === 'VENCIDA');
    const lista = pendencias.map(({ frota: f, janela }) => {
      const fim = window.Util.formatarDataHora(janela.fim, { hour: '2-digit', minute: '2-digit' });
      return janela.estado === 'VENCIDA'
        ? `<div><strong>${esc(f.frota)}</strong> · ${esc(f.motorista_atual || 'Motorista')} (${esc(janela.turno)}) — fim às ${fim}: passagem automática ${isReadOnlyCoordinator() ? 'pendente de disparo por motorista/gestão' : 'sendo registrada'}.</div>`
        : `<div><strong>${esc(f.frota)}</strong> · ${esc(f.motorista_atual || 'Motorista')} (${esc(janela.turno)}) — finalize a viagem e passe o turno até <strong>${fim}</strong> (faltam ${janela.minutosParaFim} min).</div>`;
    }).join('');
    return `<article class="card" style="border:1px solid ${vencidas.length ? '#EF4444' : '#F59E0B'};background:${vencidas.length ? 'rgba(239,68,68,.10)' : 'rgba(245,158,11,.10)'}">
      <strong>${iconSvg('siren', 18)} ${paraMotorista ? 'PASSAGEM DE TURNO' : 'ALERTA DE PASSAGEM DE TURNO'} (${pendencias.length})</strong>
      <div style="margin-top:8px;display:grid;gap:6px">${lista}</div>
      <div style="margin-top:8px">${paraMotorista
        ? 'Se não passar, no fim do turno o app finaliza a viagem e passa automaticamente, mantendo a frota carregada no local se for o caso.'
        : 'Se o motorista esquecer, no fim do turno o app finaliza a viagem e passa automaticamente, mantendo frota carregada/local.'}</div>
    </article>`;
  }

  // Fila de viagens pendentes (Eric 15/12): lancamento do operador
  // sem ciclo alerta motorista (aguardando inicio) e lideranca;
  // ciclo sem lancamento aparece na gestao para lancar. Apoio,
  // dupla pre-amarrada e carga herdada nao geram falso alerta
  // (conferirViagens ja separa).
  const pendenciasViagensFrotaMap = new Map();
  const pendenciasViagensAlertadas = new Set();
  function pendenciasViagensFrota(targetDate, targetShift) {
    // Contagem simplificada nao gera pendencia/correcao/casar nem
    // alerta para gestao/motorista; ciclo normal e so tempos.
    return [];
  }
  function pendenciasBannerHtml(pendencias, paraMotorista) {
    pendenciasViagensFrotaMap.clear();
    pendencias.forEach((pend) => {
      pendenciasViagensFrotaMap.set(pend.chave, pend);
      const chave = `${pend.chave}|${pend.dataRef}|${pend.turno}|${paraMotorista ? 'mot' : 'gestao'}`;
      if (!pendenciasViagensAlertadas.has(chave)) {
        pendenciasViagensAlertadas.add(chave);
        playBottleneckBeep();
        toast(pend.tipo === 'dupla_sem_ciclo'
          ? `Dupla pendente: frota ${pend.frota} sem ciclo E2 do motorista.`
          : pend.tipo === 'lancamento_sem_ciclo'
            ? `Viagem lançada aguardando início: frota ${pend.frota}. Inicie o ciclo para conferir.`
            : `Viagem pendente: frota ${pend.frota} sem lançamento do operador. Corrija sem material ou case com lançamento antecipado.`, 7000);
      }
    });
    if (!pendencias.length) return '';
    const perfil = String(state.session?.Perfil || '').toUpperCase();
    // Correcao da fila somente Lideranca/Suporte/Admin Geral
    // (Eric 15/12); operador nao corrige pendencia.
    const podeConfirmar = window.Util.podeCorrigirConferencia(perfil);
    const podeLancar = podeConfirmar;
    const lista = pendencias.map((pend) => {
      const vinculos = (paraMotorista || !podeConfirmar) ? ''
        : (pend.candidatosAntecipados || []).map((cand) =>
            ` <button type="button" class="button button-primary" data-pendencia-frota-acao="vincular-antecipado" data-pendencia-chave="${esc(pend.chave)}" data-pendencia-viagem="${esc(cand.id)}">Casar com lançamento antecipado ${esc(window.Util.formatarDataHora(new Date(cand.horarioMs), { hour: '2-digit', minute: '2-digit' }))} · ${cand.paletes} paletes</button>`).join('')
          + (pend.candidatosCiclos || []).map((ciclo) =>
            ` <button type="button" class="button button-primary" data-pendencia-frota-acao="vincular-antecipado" data-pendencia-chave="${esc(pend.chave)}" data-pendencia-ciclo="${esc(ciclo.id)}">Casar com ciclo de ${esc(ciclo.motorista || 'motorista')}</button>`).join('');
      const acao = paraMotorista
        ? (pend.tipo === 'lancamento_sem_ciclo'
          ? ' <strong>Inicie o carregamento/ciclo nesta frota para a conferência fechar.</strong>' : '')
        : pend.tipo === 'ciclo_sem_lancamento' && podeLancar
          ? `${vinculos}${pend.duplaSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-pendencia-frota-acao="corrigir-sem-material" data-pendencia-chave="${esc(pend.chave)}">Corrigir dupla sem material</button>` : pend.correcaoSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-pendencia-frota-acao="corrigir-sem-material" data-pendencia-chave="${esc(pend.chave)}">Corrigir viagem sem material</button>` : pend.aguardandoDuplaConcluir ? ' <strong>Aguardando a entrega 2 concluir para corrigir a dupla sem material.</strong>' : ' <strong>Aguardando o ciclo concluir para corrigir sem material.</strong>'}`
          : pend.tipo === 'ambiguo' && podeConfirmar
            ? vinculos
            : pend.tipo === 'dupla_sem_ciclo' && podeConfirmar
              ? ` <button type="button" class="button button-primary" data-pendencia-frota-acao="confirmar-dupla-sem-ciclo" data-pendencia-chave="${esc(pend.chave)}">Confirmar dupla sem ciclo E2</button>`
              : pend.tipo === 'lancamento_sem_ciclo' && podeConfirmar
                ? `${vinculos}${pend.correcaoDuplaParaCasar ? '' : ` <button type="button" class="button button-ghost" data-pendencia-frota-acao="confirmar-sem-ciclo" data-pendencia-chave="${esc(pend.chave)}">Confirmar execução sem ciclo</button>`}`
              : '';
      return `<div>${esc(pend.motivo)}${acao}</div>`;
    }).join('');
    return `<article class="card" style="border:1px solid #F59E0B;background:rgba(245,158,11,.10)" role="alert">
      <strong>${iconSvg('siren', 18)} VIAGENS PENDENTES (${pendencias.length})</strong>
      <div style="margin-top:8px;display:grid;gap:8px">${lista}</div>
    </article>`;
  }
  function bindPendenciasViagens(container) {
    if (!container) return;
    container.querySelectorAll('[data-pendencia-frota-acao]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pend = pendenciasViagensFrotaMap.get(btn.dataset.pendenciaChave);
        if (!pend || !window.Util.podeCorrigirConferencia(state.session?.Perfil)) return;
        if (btn.dataset.pendenciaFrotaAcao === 'corrigir-sem-material') {
          if (!window.confirm(pend.duplaSemMaterialDisponivel ? `Corrigir a dupla da frota ${pend.frota} (${pend.motorista || 'motorista'}) sem material?\n\nConta 2 viagens na meta/ranking do motorista, 0 paletes, sem mexer no estoque.` : `Corrigir a viagem da frota ${pend.frota} (${pend.motorista || 'motorista'}) sem material?\n\nConta 1 viagem na meta/ranking do motorista, 0 paletes, sem mexer no estoque.`)) return;
          await runAction({
            action: 'corrigir_viagem_conferencia', Ciclo_Id: pend.cicloId,
            Dupla_Sem_Material: Boolean(pend.duplaSemMaterialDisponivel),
            Frota: pend.frota, Motorista: pend.motorista,
            Turno: pend.turno, Data_Ref: pend.dataRef
          }, pend.duplaSemMaterialDisponivel ? 'Dupla corrigida sem material — conta 2 viagens, estoque intacto.' : 'Viagem corrigida sem material — estoque intacto.');
          return;
        }
        if (btn.dataset.pendenciaFrotaAcao === 'vincular-antecipado') {
          const cand = (pend.candidatosAntecipados || [])
            .find((c) => c.id === btn.dataset.pendenciaViagem);
          const cicloCand = (pend.candidatosCiclos || [])
            .find((c) => c.id === btn.dataset.pendenciaCiclo);
          const paletes = cand ? cand.paletes : pend.paletes;
          if (!window.confirm(`Casar o ciclo da frota ${pend.frota} com o lançamento antecipado (${paletes} paletes)?\n\nNenhum material novo será lançado: viagem e paletes contam uma vez só, pelo lançamento antecipado.`)) return;
          await runAction({
            action: 'vincular_ciclo_lancamento',
            Ciclo_Id: (cicloCand && cicloCand.id) || pend.cicloId,
            ID_Viagem: (cand && cand.id) || pend.viagemId,
            Frota: pend.frota,
            Motorista: (cicloCand && cicloCand.motorista) || pend.motorista,
            Turno: pend.turno, Data_Ref: pend.dataRef
          }, 'Ciclo casado com o lançamento antecipado — nenhum material novo foi lançado.');
          return;
        }
        if (btn.dataset.pendenciaFrotaAcao === 'confirmar-dupla-sem-ciclo') {
          if (!window.confirm(`Confirmar a dupla da frota ${pend.frota} sem ciclo E2 do motorista?\n\nAs 2 viagens já contam pelo lançamento do operador. Nenhum horário será inventado.`)) return;
          await runAction({
            action: 'confirmar_dupla_sem_ciclo', Grupo_Dupla: pend.grupoDupla,
            Frota: pend.frota, Motorista: pend.motorista,
            Turno: pend.turno, Data_Ref: pend.dataRef
          }, 'Dupla confirmada sem ciclo E2.');
          return;
        }
        if (!window.confirm(`Confirmar que a viagem da frota ${pend.frota} foi executada sem ciclo registrado?\n\nNenhum horário será inventado; fica a auditoria de quem confirmou.`)) return;
        await runAction({
          action: 'confirmar_viagem_sem_ciclo',
          ID_Viagem: pend.viagemId, Frota: pend.frota,
          Motorista: pend.motorista, Turno: pend.turno, Data_Ref: pend.dataRef
        }, 'Execução confirmada sem ciclo registrado.');
      });
    });
  }

  function avaliarPassagemAutomatica() {
    if (!state.session || typeof DB === 'undefined') return;
    const now = new Date();
    const pendencias = pendenciasPassagemAutomatica(now);
    const perfil = String(state.session.Perfil || '').toUpperCase();
    pendencias.forEach(({ frota: f, janela }) => {
      const souMotorista = perfil === 'MOTORISTA' && isSameDriver(f, state.session);
      const souLideranca = ['LIDER_TURNO', 'SUPORTE_TURNO', 'ADMIN_GERAL', 'COORDENADOR'].includes(perfil);
      if (!souMotorista && !souLideranca) return;
      const key = `${f.frota}|${janela.dataOperacional}|${janela.chave}|${janela.estado}|${perfil}`;
      if (passagemAlertasEmitidos.has(key)) return;
      passagemAlertasEmitidos.add(key);
      playBottleneckBeep();
      const fim = window.Util.formatarDataHora(janela.fim, { hour: '2-digit', minute: '2-digit' });
      toast(janela.estado === 'VENCIDA'
        ? `Passagem automática: ${f.frota} (${f.motorista_atual || 'motorista'}) passou do fim do ${janela.turno} (${fim}).`
        : `Passagem de turno: ${f.frota} finalize a viagem e passe o turno até ${fim}.`, 7000);
    });

    const vencidas = pendencias.filter((p) => p.janela.estado === 'VENCIDA');
    if (!vencidas.length || perfil === 'COORDENADOR' || passagemAutoEmAndamento || state.busy) return;
    const chave = vencidas.map((p) => `${p.frota.frota}|${p.janela.dataOperacional}|${p.janela.chave}`).sort().join(',');
    const ultima = passagemAutoTentativas.get(chave) || 0;
    if (Date.now() - ultima < 60000) return;
    passagemAutoTentativas.set(chave, Date.now());
    passagemAutoEmAndamento = true;
    const idPassagem = `PASSAGEM-AUTO-${chave.replace(/[^A-Za-z0-9_-]/g, '-')}`.slice(0, 120);
    DB.sendOrQueue({
      action: 'passagem_automatica_frotas',
      id_passagem_automatica: idPassagem,
      executar_em: now.toISOString(),
      // Snapshot da varredura: replay offline só passa estas
      // frotas se titular/status/etapa/viagem continuarem iguais.
      snapshot_frotas: vencidas.map(({ frota: f, janela }) => ({
        frota: f.frota,
        motorista_atual: f.motorista_atual || '',
        matricula_atual: f.matricula_atual || '',
        turno_atual: f.turno_atual || '',
        status: f.status || '',
        etapa_inicio: f.etapa_inicio || '',
        viagem_atual_id: f.viagem_atual_id || '',
        data_operacional: janela.dataOperacional
      }))
    }).then(async (res) => {
      if (res?.processadas?.length) toast(res.mensagem, 7000);
      const snapshot = await DB.sincronizarLeitura().catch(() => null);
      if (snapshot) updateFromSnapshot(snapshot);
    }).catch((err) => {
      // Offline: sendOrQueue já guardou na fila com executar_em;
      // banner continua visível e replay fecha no horário certo.
      if (err?.code !== 'NETWORK_ERROR') toast(err?.message || 'Passagem automática não registrada.', 7000);
    }).finally(() => { passagemAutoEmAndamento = false; });
  }

  function computeShiftStats(targetDate, targetShift) {
    const lock = getLockedShiftInfo();
    const effectiveShift = (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : normTurn(targetShift);
    const meta = getMetaForShift(effectiveShift);

    const valid = (state.ciclosViagens || []).filter((c) => {
      if (c.status === 'ESTORNADA') return false;
      if (targetDate && c.data_ref !== targetDate) return false;
      if (effectiveShift !== 'ALL' && normTurn(c.turno) !== effectiveShift) return false;
      return true;
    });

    const byDriver = new Map();
    const occurrenceLogs = [];
    const delayedTrips = [];
    let totalOccurrences = 0;

    // Identidade unica do motorista (Eric 14/12, duplicidade do
    // Jucie): o cadastro de recursos semeia o nome curto (JUCIE)
    // e ciclos/resumo trazem o completo (JUCIE FERREIRA) — sem
    // resolver aqui, o Desempenho Individual mostrava as duas
    // linhas (completa 2/6 + curta 0/6 AGUARDANDO). Resumo e
    // registro sao montados antes da semeadura para toda linha
    // nascer ja no nome completo linkado pelo primeiro nome.
    const recursosMotoristas = (state.resources || []).filter((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'MOTORISTA') return false;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return false;
      const rTurn = normTurn(r.Turno_Vinculado);
      return effectiveShift === 'ALL' || rTurn === 'ALL' || rTurn === effectiveShift;
    });
    let resumoOperador = null;
    try {
      const apontamentos = (typeof DB !== 'undefined' && DB.getCachedApontamentos) ? DB.getCachedApontamentos() : [];
      const eventosResumo = (typeof DB !== 'undefined' && DB.getCachedMotoristaEventos) ? (DB.getCachedMotoristaEventos() || []) : [];
      const cfgResumo = state.configFrota || {};
      resumoOperador = window.Util.resumoViagensOperador(apontamentos, state.ciclosViagens || [], {
        targetDate, targetShift: effectiveShift, patio: state.frotasPatio || [], eventos: eventosResumo,
        motoristasRegistro: recursosMotoristas.map((r) => ({ nome: r.Nome, turno: r.Turno_Vinculado })),
        confirmacoesSemCiclo: cfgResumo.confirmacoes_sem_ciclo || [],
        confirmacoesDuplaSemCiclo: cfgResumo.confirmacoes_dupla_sem_ciclo || [],
        vinculosCicloLancamento: cfgResumo.vinculos_ciclo_lancamento || []
      });
    } catch (_) {}
    const registroNomes = [];
    recursosMotoristas.forEach((r) => registroNomes.push({ nome: r.Nome }));
    valid.forEach((c) => registroNomes.push({ nome: c.motorista, frota: c.frota }));
    (state.frotasPatio || []).forEach((f) => {
      if (f.motorista_atual) registroNomes.push({ nome: f.motorista_atual, frota: f.frota });
      if (f.ultimo_motorista) registroNomes.push({ nome: f.ultimo_motorista, frota: f.frota });
    });
    if (resumoOperador) Object.values(resumoOperador.porMotorista).forEach((r) => registroNomes.push({ nome: r.nome, frota: r.frota }));
    const resolverNome = (nome, frota) => {
      const bruto = String(nome || '').trim().toUpperCase();
      if (!bruto || !window.Util || !window.Util.resolverNomeMotorista) return bruto;
      return window.Util.resolverNomeMotorista(bruto, frota, registroNomes).nome || bruto;
    };

    // Tempos fonte unica (Eric 16/12): lead SAIR->CONCLUIR,
    // nao medido fora da media, cobertura e atrasos vem do
    // Util; esta tela nao recalcula min_* por conta propria.
    let tempos = null;
    try {
      const eventosTempos = (typeof DB !== 'undefined' && DB.getCachedMotoristaEventos)
        ? (DB.getCachedMotoristaEventos() || []) : [];
      tempos = window.Util.resumoTemposMotoristas(state.ciclosViagens || [], eventosTempos, {
        targetDate, targetShift: effectiveShift,
        resolverNome: (nome, frota) => resolverNome(nome, frota)
      });
    } catch (_) { tempos = null; }
    // Chave de exibicao por matricula (Eric 16/12): homonimo de
    // nome completo identico nao funde ranking/tempos. Legado sem
    // matricula funde so quando o nome tem UMA matricula no recorte.
    const matriculasPorNome = new Map();
    const registrarMatricula = (nome, frota, matricula) => {
      const mat = String(matricula || '').trim();
      if (!mat) return;
      const resolvido = resolverNome(nome, frota);
      if (!resolvido) return;
      if (!matriculasPorNome.has(resolvido)) matriculasPorNome.set(resolvido, new Set());
      matriculasPorNome.get(resolvido).add(mat);
    };
    valid.forEach((c) => registrarMatricula(c.motorista, c.frota, c.matricula));
    if (resumoOperador) Object.values(resumoOperador.porMotorista)
      .forEach((r) => registrarMatricula(r.nome, r.frota, r.matricula));
    if (tempos) tempos.lista.forEach((t) => registrarMatricula(t.nome, t.frota, t.matricula));
    (state.frotasPatio || []).forEach((f) =>
      registrarMatricula(f.motorista_atual, f.frota, f.matricula_atual));
    const chaveMotorista = (nome, frota, matricula) => {
      const resolvido = resolverNome(nome, frota);
      let mat = String(matricula || '').trim();
      if (!mat) {
        const candidatas = matriculasPorNome.get(resolvido);
        if (candidatas && candidatas.size === 1) mat = [...candidatas][0];
      }
      return {
        nome: resolvido, matricula: mat,
        chave: window.Util.chaveExibicaoMotorista(resolvido, mat)
      };
    };
    const temposPorChave = new Map();
    if (tempos) tempos.lista.forEach((t) => {
      const { chave } = chaveMotorista(t.nome, t.frota, t.matricula);
      if (!chave) return;
      if (!temposPorChave.has(chave)) temposPorChave.set(chave, []);
      temposPorChave.get(chave).push(t);
    });
    const somarTemposChave = (chave) => {
      const linhas = temposPorChave.get(chave) || [];
      if (!linhas.length) return null;
      const soma = (campo) => linhas.reduce((acc, t) => acc + (Number(t[campo]) || 0), 0);
      const media = (somaCampo, qtdCampo) => soma(qtdCampo) > 0
        ? Math.round(soma(somaCampo) / soma(qtdCampo)) : null;
      return {
        ciclosConcluidos: soma('ciclosConcluidos'),
        leadMedioMin: media('leadSomaMin', 'leadMedidos'),
        coberturaLead: soma('ciclosConcluidos') > 0
          ? { medidos: soma('leadMedidos'), total: soma('ciclosConcluidos') } : null,
        atrasos50: soma('atrasos50'),
        conferirTempos: soma('conferirTempos'),
        carregamentoMedioMin: media('carregamentoSomaMin', 'carregamentoMedidos'),
        transitoMedioMin: media('transitoSomaMin', 'transitoMedidos'),
        descargaMedioMin: media('descargaSomaMin', 'descargaMedidos'),
        retornoMedioMin: media('retornoSomaMin', 'retornoMedidos')
      };
    };

    const semearMotoristaRanking = (identidade, driverShift) => {
      if (!identidade || !identidade.nome || !identidade.chave) return;
      if (byDriver.has(identidade.chave)) return;
      byDriver.set(identidade.chave, {
        motorista: identidade.nome,
        matricula: identidade.matricula || '',
        chave: identidade.chave,
        meta: getMetaForShift(driverShift),
        concluidas: 0,
        emCurso: 0,
        totalMin: 0,
        carregMin: 0,
        transitoMin: 0,
        descargaMin: 0,
        retornoMin: 0,
        retornoCount: 0,
        ocorrencias: 0,
        atrasos50: 0
      });
    };

    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'MOTORISTA') return;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const rTurn = normTurn(r.Turno_Vinculado);
      if (effectiveShift !== 'ALL' && rTurn !== 'ALL' && rTurn !== effectiveShift) return;
      const identidadeRecurso = chaveMotorista(r.Nome);
      const candidatas = matriculasPorNome.get(identidadeRecurso.nome);
      // Recurso nao tem matricula. Com UMA matricula conhecida
      // (ex.: motorista DISPONIVEL no patio, ainda sem lancamento
      // nem ciclo), semeia 0/meta ja nessa chave: resumo/ciclo
      // depois caem na mesma linha, sem duplicar. Com duas ou
      // mais, o recurso e ambiguo e nao semeia pelo nome (linha
      // fantasma do homonimo); quem esta disponivel entra abaixo
      // pela propria matricula do patio.
      if (candidatas && candidatas.size > 1) return;
      const driverShift = rTurn !== 'ALL' ? rTurn : effectiveShift;
      semearMotoristaRanking(identidadeRecurso, driverShift);
    });

    // Disponivel no patio sem lancamento/ciclo tambem aparece no
    // Desempenho Individual (0/meta), chaveado pela matricula da
    // frota assumida — mesma fonte/filtro de data e turno do
    // relatorio. Se a linha ja nasceu do recurso/resumo/ciclo,
    // a chave e a mesma e nada duplica.
    try {
      window.Util.motoristasDisponiveisRelatorio(state.frotasPatio || [], {
        targetDate, targetShift: effectiveShift
      }).forEach((disp) => {
        semearMotoristaRanking(
          chaveMotorista(disp.nome, disp.frota, disp.matricula),
          disp.turno || effectiveShift
        );
      });
    } catch (_) {}

    valid.forEach((c) => {
      const identidadeCiclo = chaveMotorista(c.motorista, c.frota, c.matricula);
      const name = identidadeCiclo.nome;
      if (!name) return;
      if (!byDriver.has(identidadeCiclo.chave)) {
        const rowShift = normTurn(c.turno) !== 'ALL' ? normTurn(c.turno) : effectiveShift;
        byDriver.set(identidadeCiclo.chave, {
          motorista: name,
          matricula: identidadeCiclo.matricula,
          chave: identidadeCiclo.chave,
          meta: getMetaForShift(rowShift),
          concluidas: 0,
          emCurso: 0,
          totalMin: 0,
          carregMin: 0,
          transitoMin: 0,
          descargaMin: 0,
          retornoMin: 0,
          retornoCount: 0,
          ocorrencias: 0,
          atrasos50: 0
        });
      }
      const d = byDriver.get(identidadeCiclo.chave);
      const rawOcc = c.ocorrencia || c.descricao_ocorrencia || c.observacao || '';
      const entries = splitOccurrenceEntries(rawOcc);
      const occCount = entries.length > 0 ? entries.length : (c.houve_ocorrencia === 'Sim' ? 1 : 0);
      if (occCount > 0) {
        d.ocorrencias += occCount;
        totalOccurrences += occCount;
        const itemsToLog = entries.length ? entries : ['Ocorrência registrada'];
        itemsToLog.forEach((text) => {
          occurrenceLogs.push({
            id_viagem: c.id_viagem || '',
            frota: c.frota || '',
            motorista: name,
            turno: normTurn(c.turno),
            rota: `${c.origem || '?'} → ${c.destino || '?'}`,
            texto: text
          });
        });
      }
    });

    // Viagens do motorista = operador + correcoes + apoio (Eric
    // 14/12 18:00), mesma base do Cockpit/relatorio. Medias de
    // ciclo continuam sobre ciclos concluidos reais.
    // Contagem unica (pacote 1): concluidas vem SO do resumo
    // deduplicado, igual Cockpit/PNG. Se o resumo falhar, fica 0
    // (falha visivel) em vez de trocar silenciosamente para a
    // base de ciclos, que contava diferente. Ciclos concluidos
    // seguem guardados para medias de ciclo/lead time.
    if (tempos) tempos.atrasadas.forEach((a) => {
      const transito = a.transitoMin === null ? 0 : Math.round(a.transitoMin);
      const descarga = a.descargaMin === null ? 0 : Math.round(a.descargaMin);
      delayedTrips.push({
        id_viagem: a.id_viagem, frota: a.frota,
        motorista: resolverNome(a.motorista, a.frota), turno: a.turno,
        rota: a.rota, transito, descarga,
        retorno: a.retornoMin === null ? 0 : Math.round(a.retornoMin),
        total: a.leadMin,
        maiorEtapa: descarga > transito ? '2. Espera / Descarga' : '1. Saída / Rota',
        justificativa: a.ocorrencia || 'Sem justificativa registrada'
      });
    });
    let totalOperador = null;
    byDriver.forEach((d) => {
      const t = somarTemposChave(d.chave);
      d.ciclosConcluidos = t ? t.ciclosConcluidos : 0;
      d.concluidas = 0;
    });
    if (resumoOperador) {
      const resumo = resumoOperador;
      totalOperador = resumo.totalViagens;
      Object.values(resumo.porMotorista).forEach((r) => {
        const identidade = chaveMotorista(r.nome, r.frota, r.matricula);
        if (!byDriver.has(identidade.chave)) byDriver.set(identidade.chave, { motorista: identidade.nome, matricula: identidade.matricula, chave: identidade.chave, meta, concluidas: 0, ciclosConcluidos: 0, emCurso: 0, totalMin: 0, carregMin: 0, transitoMin: 0, descargaMin: 0, retornoMin: 0, retornoCount: 0, ocorrencias: 0, atrasos50: 0 });
        byDriver.get(identidade.chave).concluidas += Number(r.viagens) || 0;
      });
    }
    // Em viagem agora (fonte unica): ranking, KPI e Cockpit
    // mostram o mesmo numero; ciclo orfao nao credita ninguem.
    const estadoFrotas = estadoFrotasAtual(effectiveShift);
    estadoFrotas.itens.forEach((item) => {
      if (!item.emViagem || !item.motorista) return;
      if (effectiveShift !== 'ALL' && item.turnoAtual !== 'ALL'
        && item.turnoAtual !== effectiveShift) return;
      const identidade = chaveMotorista(item.motorista, item.frota, item.matricula);
      if (!identidade.nome) return;
      if (!byDriver.has(identidade.chave)) byDriver.set(identidade.chave, { motorista: identidade.nome, matricula: identidade.matricula, chave: identidade.chave, meta, concluidas: 0, ciclosConcluidos: 0, emCurso: 0, totalMin: 0, carregMin: 0, transitoMin: 0, descargaMin: 0, retornoMin: 0, retornoCount: 0, ocorrencias: 0, atrasos50: 0 });
      byDriver.get(identidade.chave).emCurso += 1;
    });
    const ranking = [...byDriver.values()].map((d) => {
      const t = somarTemposChave(d.chave);
      return {
        ...d,
        ciclosConcluidos: t ? t.ciclosConcluidos : (d.ciclosConcluidos || 0),
        atrasos50: t ? t.atrasos50 : 0,
        conferirTempos: t ? t.conferirTempos : 0,
        coberturaLead: t ? t.coberturaLead : null,
        avgTotal: t ? t.leadMedioMin : null,
        avgCarreg: t ? t.carregamentoMedioMin : null,
        avgTransito: t ? t.transitoMedioMin : null,
        avgDescarga: t ? t.descargaMedioMin : null,
        avgRetorno: t ? t.retornoMedioMin : null
      };
    }).sort((a, b) => {
      if (b.concluidas !== a.concluidas) return b.concluidas - a.concluidas;
      if (a.avgTotal !== null && b.avgTotal !== null && a.avgTotal !== b.avgTotal) return a.avgTotal - b.avgTotal;
      if (b.emCurso !== a.emCurso) return b.emCurso - a.emCurso;
      return a.motorista.localeCompare(b.motorista, 'pt-BR');
    });

    const geralTempos = tempos ? tempos.geral : null;
    return {
      meta,
      valid,
      completedCount: totalOperador !== null ? totalOperador : 0,
      inProgressCount: estadoFrotas.emViagem,
      estadoFrotas,
      totalOccurrences,
      occurrenceLogs,
      delayedTrips,
      metasBatidas: ranking.filter((r) => r.concluidas >= (r.meta || meta)).length,
      totalDrivers: ranking.length,
      avgCycleMin: geralTempos && geralTempos.leadMedioMin !== null ? geralTempos.leadMedioMin : 0,
      coberturaLead: geralTempos ? geralTempos.coberturaLead : null,
      conferirTempos: geralTempos ? geralTempos.conferirTempos : 0,
      avgLoadMin: geralTempos && geralTempos.carregamentoMedioMin !== null ? geralTempos.carregamentoMedioMin : 0,
      avgTransitMin: geralTempos && geralTempos.transitoMedioMin !== null ? geralTempos.transitoMedioMin : 0,
      avgUnloadMin: geralTempos && geralTempos.descargaMedioMin !== null ? geralTempos.descargaMedioMin : 0,
      avgReturnMin: geralTempos && geralTempos.retornoMedioMin !== null ? geralTempos.retornoMedioMin : 0,
      ranking
    };
  }

  async function runAction(payload, successMsg, options = {}) {
    if (state.busy) return;
    // Pendente offline da mesma etapa/frota: nao enfileira de novo
    // (tela nao avancou sem internet e o toque repetido duplicava).
    const etapaPendente = ['assumir_frota', 'sair_entrega_frota', 'iniciar_carregamento_frota',
      'avancar_etapa_frota', 'concluir_descarga_herdada', 'passar_turno_frota'];
    if (etapaPendente.includes(payload.action)) {
      const pendentesFrota = (DB.getQueue() || []).filter((q) => !q._queueError
        && etapaPendente.includes(q.action)
        && String(q.frota || '') === String(payload.frota || '')
        && String(q._queuedBy || '') === String(state.session?.Matricula || ''));
      const ultimaPendente = pendentesFrota[pendentesFrota.length - 1];
      const jaPendente = Boolean(ultimaPendente
        && ultimaPendente.action === payload.action
        && String(ultimaPendente.etapa || '') === String(payload.etapa || ''));
      if (jaPendente) {
        toast('Aguardando sincronizar: essa etapa já está na fila offline.');
        return;
      }
    }
    state.busy = true;
    render();
    try {
      const res = await DB.sendOrQueue(payload);
      if (options.logoutAfter) {
        state.busy = false;
        const msg = successMsg || res?.mensagem || 'Passagem de turno realizada! Informe o PIN para iniciar.';
        toast(msg, 4500);
        returnToInitialScreen(msg);
        return res;
      }
      const snapshot = await DB.sincronizarLeitura();
      updateFromSnapshot(snapshot);
      if (successMsg || res?.mensagem) toast(successMsg || res.mensagem);
      return res;
    } catch (err) {
      if (options.logoutAfter && DB.getQueue().some((q) => q.action === payload.action && q.frota === payload.frota)) {
        state.busy = false;
        returnToInitialScreen('Passagem de turno salva na fila offline! Informe o PIN para o próximo turno.');
        return;
      }
      toast(err.message || 'Erro ao registrar operação.');
      const snapshot = await DB.sincronizarLeitura().catch(() => null);
      if (snapshot) updateFromSnapshot(snapshot);
    } finally {
      state.busy = false;
      if (state.session) render();
    }
  }

  // =========================================================================
  // RENDERIZAÇÃO 1: TELA EXCLUSIVA DO MOTORISTA (MOBILE-FIRST)
  // =========================================================================
  function renderDriverPortal(container) {
    captureFoldState(container);
    const s = normalizeSessionTurn(state.session);
    if (!s) return;
    state.session = s;

    const myTurn = normTurn(s.Turno_Vinculado || s.Turno || 'Turno B');
    // Modo Apoio é do motorista que entrou: outro login no mesmo
    // aparelho não herda o modo.
    const apoioDono = localStorage.getItem('byd_modo_apoio');
    if (apoioDono && apoioDono !== '1' && apoioDono !== String(s.Matricula || '')) {
      state.modoApoio = false;
      localStorage.removeItem('byd_modo_apoio');
    } else if (apoioDono) {
      // Reload restaura o Modo Apoio do dono (gravado por matricula).
      state.modoApoio = true;
    } else {
      state.modoApoio = false;
    }
    const opDate = operationalDateStr(myTurn);
    const stats = computeShiftStats(opDate, myTurn);
    const myNameBruto = String(s.Nome || '').trim().toUpperCase();
    const myName = (window.Util && window.Util.resolverNomeMotorista)
      ? window.Util.resolverNomeMotorista(myNameBruto, '', stats.ranking.map((r) => ({ nome: r.motorista }))).nome
      : myNameBruto;
    const myStats = stats.ranking.find((r) => r.motorista === myName) || {
      concluidas: 0, emCurso: 0, meta: stats.meta, avgTotal: null, ocorrencias: 0
    };
    const myMeta = myStats.meta || stats.meta;
    const myRankPos = stats.ranking.findIndex((r) => r.motorista === myName) + 1;

    const allFrotas = getCatalogFrotas(myTurn);
    const currentFrota = getDriverCurrentFrota();
    const pendenciasPassagem = pendenciasPassagemAutomatica()
      .filter((p) => isSameDriver(p.frota, s) || p.janela.estado === 'VENCIDA');
    const passagemHtml = passagemBannerHtml(pendenciasPassagem, true);
    const primeiroNomeSessao = window.Util.normNomeChave(s.Nome || '').split(' ')[0] || '';
    const pendenciasMotorista = pendenciasViagensFrota(opDate, myTurn)
      .filter((pend) => pend.tipo === 'lancamento_sem_ciclo'
        && window.Util.normNomeChave(pend.motorista || '').split(' ')[0] === primeiroNomeSessao);
    const pendenciasHtml = pendenciasBannerHtml(pendenciasMotorista, true);

    const currentSelectedObj = allFrotas.find((f) => f.frota === state.selectedFrota) || null;
    if (!currentSelectedObj || isFrotaLockedForOther(currentSelectedObj, s)) {
      const freeOne = allFrotas.find((f) => !isFrotaLockedForOther(f, s) && f.status !== 'MANUTENCAO')
        || allFrotas.find((f) => !isFrotaLockedForOther(f, s))
        || null;
      state.selectedFrota = freeOne ? freeOne.frota : '';
      if (freeOne && freeOne.local_atual) {
        state.selectedLocal = freeOne.local_atual;
      }
    }

    const chosenFrotaObj = allFrotas.find((f) => f.frota === state.selectedFrota) || null;
    const canAssumeChosen = Boolean(chosenFrotaObj && !isFrotaLockedForOther(chosenFrotaObj, s) && chosenFrotaObj.status !== 'MANUTENCAO');
    const pctMeta = Math.min(100, Math.round((myStats.concluidas / Math.max(1, myMeta)) * 100));

    let mainActionHtml = '';

    if (!currentFrota) {
      mainActionHtml = `
        <article class="card u-e031805a">
          <div class="card-header">
            <div>
              <h2 class="card-title">${iconSvg('truck', 18)} Assumir Frota & Iniciar Turno (${esc(myTurn)})</h2>
              <p class="card-sub">Selecione uma frota vinculada ao seu turno. Frotas em uso por outro motorista ficam travadas até a passagem de turno.</p>
            </div>
          </div>

          <div class="u-492b14b5">
            ${allFrotas.map((f) => {
              const isLockedOther = isFrotaLockedForOther(f, s);
              const isMaint = f.status === 'MANUTENCAO';
              const isSelected = !isLockedOther && f.frota === state.selectedFrota;
              const carregadaPassagem = frotaCarregadaAguardando(f);
              const badge = isMaint
                ? iconSvg('wrench', 12) + ' EM MANUTENÇÃO'
                : (isLockedOther
                  ? `${iconSvg('lock', 12)} EM USO · ${esc(f.motorista_atual)} (${esc(f.turno_atual || 'Em turno')})`
                  : (carregadaPassagem
                    ? iconSvg('package', 12) + ' CARREGADA P/ DESCARREGAR'
                    : iconSvg('hourglass', 12) + ' DISPONÍVEL P/ ASSUMIR'));
              const parkedTime = f.etapa_inicio ? ` às ${formatTimeHM(f.etapa_inicio)}` : '';
              const lastInfo = isLockedOther
                ? `Travada para outros motoristas até ${esc(f.motorista_atual)} fazer a passagem de turno.`
                : (carregadaPassagem
                  ? `Passagem automática: deixada CARREGADA por ${esc(f.ultimo_motorista || 'motorista anterior')} em ${esc(f.local_atual)} — descarregar/retornar sem viagem nova.`
                  : (f.ultimo_motorista
                    ? `Deixada por ${esc(f.ultimo_motorista)} (${esc(f.ultimo_turno || '')})${parkedTime}`
                    : 'Aguardando primeiro check-in'));
              const borderCol = isLockedOther
                ? 'rgba(239,68,68,.45)'
                : (isSelected ? '#22C55E' : 'var(--border)');
              const bgCol = isLockedOther
                ? 'rgba(239,68,68,.06)'
                : (isSelected ? 'rgba(34,197,94,.12)' : 'var(--surface-2, rgba(255,255,255,.03))');
              const badgeBg = isMaint || isLockedOther ? 'var(--danger-soft)' : 'var(--success-soft)';
              const badgeColor = isMaint || isLockedOther ? 'var(--danger-text)' : 'var(--success-text)';

              return `
                <button type="button" data-pick-frota="${esc(f.frota)}" ${isLockedOther ? 'disabled aria-disabled="true"' : ''}
                  style="text-align:left;padding:12px 14px;border-radius:12px;border:2px solid ${borderCol};background:${bgCol};color:inherit;cursor:${isLockedOther ? 'not-allowed' : 'pointer'};opacity:${isLockedOther ? '0.68' : '1'}">
                  <div class="u-0ac045cc">
                    <strong class="u-fd91441e">${iconSvg(isLockedOther ? 'lock' : 'truck', 18)} ${esc(f.frota)}</strong>
                    <span style="font-size:.75rem;font-weight:600;padding:3px 9px;border-radius:6px;background:${badgeBg};color:${badgeColor}">${badge}</span>
                  </div>
                  <div class="u-2bfb9bb6">
                    ${iconSvg('map-pin', 14)} <strong>${esc(f.local_atual)}</strong>${f.ponto_referencia ? ` · <em>${esc(String(f.ponto_referencia).replace(/\[PASSAGEM-AUTOMATICA-CARREGADA\]/g, '').replace(/;proxima=[^;\s]+;destino2=[^;]+/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim())}</em>` : ''}
                  </div>
                  <div class="u-a99607f9">${lastInfo}</div>
                </button>`;
            }).join('')}
          </div>

          ${!state.selectedFrota ? `
            <div class="u-b921ed98">
              ${iconSvg('lock', 16)} Nenhuma frota livre vinculada ao ${esc(myTurn)} no momento. Aguarde a passagem de turno ou a liberação da liderança.
            </div>
          ` : `
            <div class="field-grid u-553a645f">
              <label class="field">
                <span>Confirmar Localização Atual</span>
                ${renderLocationSelect('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal, state.customLocalText)}
              </label>
            </div>
          `}

          <div class="u-b6ebf64b">
            <button type="button" id="btnFrotaAssumir" class="button button-primary u-9dc2a9ab" ${state.busy || !canAssumeChosen ? 'disabled' : ''}>
              ${canAssumeChosen
                ? (frotaCarregadaAguardando(chosenFrotaObj)
                  ? `${iconSvg('package', 18)} ASSUMIR CARREGADA EM ${esc(chosenFrotaObj.local_atual)} (${esc(state.selectedFrota)})`
                  : `${iconSvg('circle-check', 18)} FICAR DISPONÍVEL (${esc(state.selectedFrota)})`)
                : iconSvg('lock', 18) + ' SELECIONE UMA FROTA DISPONÍVEL'}
            </button>
            ${chosenFrotaObj?.status === 'MANUTENCAO' ? `
              <button type="button" id="btnFrotaLiberarManutencao" class="button button-cyan" ${state.busy ? 'disabled' : ''}>
                ${iconSvg('wrench', 16)} Liberar ${esc(chosenFrotaObj.frota)} da Manutenção e Assumir
              </button>` : ''}
          </div>
        </article>`;
    } else {
      const cargaHerdada = cargaHerdadaInfo(currentFrota);
      // CARREGANDO inferido: selo/relogio do lancamento do operador
      // enquanto o motorista nao sai (status gravado segue
      // DISPONIVEL/RETORNANDO, sem trava).
      const carregandoInferido = (!cargaHerdada && !state.modoApoio)
        ? carregandoInferidoDe(currentFrota) : null;
      const stBase = STATUS_META[currentFrota.status] || STATUS_META.DISPONIVEL;
      const st = (carregandoInferido && currentFrota.status === 'DISPONIVEL')
        ? { ...STATUS_META.CARREGANDO, label: 'CARREGANDO · LANÇADO' } : stBase;
      const elapsed = formatElapsed(
        (carregandoInferido && currentFrota.status === 'DISPONIVEL')
          ? carregandoInferido.desdeIso : currentFrota.etapa_inicio);
      const tripLocked = hasOpenTrip(currentFrota) && !cargaHerdada;

      let stepActionBlock = '';

      if (currentFrota.status === 'DISPONIVEL' && state.modoApoio) {
        stepActionBlock = `
          <div class="u-002535c2">
            <div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Modo Apoio ativo</strong> — você lança suas viagens de apoio até sair deste modo. Conta na meta, sem quantidade.</div>
            <button type="button" id="btnFrotaIniciarApoio" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('route', 20)} INICIAR VIAGEM DE APOIO
            </button>
            <button type="button" id="btnFrotaSairApoio" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('package', 18)} SAIR DO APOIO · VOLTAR ÀS ENTREGAS
            </button>
          </div>`;
      } else if (['DISPONIVEL', 'RETORNANDO'].includes(currentFrota.status) && !cargaHerdada) {
        // 3 toques (Eric 16/12): SAIR -> CHEGUEI ESPERA/DESCARGA
        // -> CONCLUIR (retornando) -> CHEGUEI NA BASE (secundario)
        // ou SAIR direto para a proxima entrega. Sem iniciar
        // carregamento: CARREGANDO e inferido do lancamento.
        if (!state.selectedLocal) state.selectedLocal = currentFrota.local_atual;
        const destOptions = getAvailableLocations([state.selectedDestino]).filter((l) => l !== state.selectedLocal);
        if (state.selectedDestino !== CUSTOM_LOCAL_VALUE && !destOptions.includes(state.selectedDestino)) {
          state.selectedDestino = destOptions[0] || 'Fábrica 1';
        }
        const destinoLabel = state.selectedDestino === CUSTOM_LOCAL_VALUE
          ? (state.customDestinoText.trim() || 'Novo Local')
          : state.selectedDestino;
        const dest2Options = getAvailableLocations([state.selectedDestino2])
          .filter((l) => l !== state.selectedLocal && l !== destinoLabel);
        if (state.selectedDestino2 !== CUSTOM_LOCAL_VALUE && !dest2Options.includes(state.selectedDestino2)) {
          state.selectedDestino2 = dest2Options[0] || 'Fábrica 8';
        }
        const destino2Label = state.selectedDestino2 === CUSTOM_LOCAL_VALUE
          ? (state.customDestino2Text.trim() || 'Novo Local')
          : state.selectedDestino2;
        stepActionBlock = `
          <div class="u-002535c2">
            ${currentFrota.status === 'RETORNANDO' ? `
            <div class="u-8cc0e684">${iconSvg('refresh-cw', 16)} <strong>Retornando para ${esc(currentFrota.destino || 'Tenda 10')}</strong> — relógio do retorno correndo. Chegou na base, toque abaixo; se já tiver próxima entrega, saia direto sem voltar.</div>
            <button type="button" id="btnFrotaConcluirRetorno" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 18)} CHEGUEI NA BASE (${esc(currentFrota.destino || 'Tenda 10')}) · FICAR DISPONÍVEL
            </button>` : ''}
            ${carregandoInferido ? `
            <div class="u-8cc0e684">${iconSvg('package', 16)} <strong>Viagem lançada pelo operador às ${esc(formatTimeHM(carregandoInferido.desdeIso))}</strong>${carregandoInferido.paletes ? ` · ${carregandoInferido.paletes} paletes` : ''}${carregandoInferido.lotes.length ? ` · ${esc(carregandoInferido.lotes.join(', '))}` : ''} — você está <strong>CARREGANDO</strong> há <strong data-frota-timer="${esc(carregandoInferido.desdeIso)}">${formatElapsed(carregandoInferido.desdeIso)}</strong>. Toque SAIR quando sair.</div>` : ''}
            ${state.showPostDeliveryChoice && currentFrota.status === 'DISPONIVEL' ? `
            <div class="u-8cc0e684">${iconSvg('circle-check', 16)} <strong>Entrega concluída em ${esc(currentFrota.local_atual)} — você está disponível.</strong> Saia para a próxima ou retorne vazio.</div>
            <label class="field u-a7409f75">
              <span>Se for retornar vazio, para qual base?</span>
              ${renderLocationSelect('frotaRetornoSelect', 'frotaRetornoCustom', state.selectedRetorno || 'Tenda 10', state.customRetornoText)}
            </label>
            <button type="button" id="btnFrotaRetornarVazio" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('refresh-cw', 18)} RETORNAR VAZIO PARA BASE
            </button>` : ''}
            <label class="field u-a7409f75">
              <span>Origem (onde você está)</span>
              ${renderLocationSelect('frotaOrigemSelect', 'frotaOrigemCustom', state.selectedLocal, state.customLocalText)}
            </label>
            <button type="button" id="btnFrotaDuasEntregas" class="button u-6b45df93" aria-pressed="${state.duasEntregas ? 'true' : 'false'}" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('route', 18)} ${state.duasEntregas ? '2 ENTREGAS ATIVO · CONTA 2 NA META (toque para voltar a 1)' : '2 ENTREGAS NA MESMA SAÍDA · CONTA 2 NA META'}
            </button>
            <label class="field u-a7409f75">
              <span>${state.duasEntregas ? 'Destino da Entrega 1' : 'Destino da Entrega'}</span>
              ${renderLocationSelect('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino, state.customDestinoText, state.selectedLocal)}
            </label>
            ${state.duasEntregas ? `
            <label class="field u-a7409f75">
              <span>Destino da Entrega 2</span>
              ${renderLocationSelect('frotaDestino2Select', 'frotaDestino2Custom', state.selectedDestino2, state.customDestino2Text, state.selectedLocal)}
            </label>
            <div class="u-8cc0e684">${iconSvg('route', 16)} Carregou os dois juntos: entrega em <strong>${esc(destinoLabel)}</strong>, depois segue direto para <strong>${esc(destino2Label)}</strong> sem voltar. Conta <strong>2 viagens</strong>.</div>` : ''}
            <button type="button" id="btnFrotaSairDireto" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('truck', 20)} ${state.duasEntregas ? `SAIR · 2 ENTREGAS (${esc(destinoLabel)} → ${esc(destino2Label)})` : `SAIR · ENTREGA (${esc(destinoLabel)})`}
            </button>
            <button type="button" id="btnFrotaEntrarApoio" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('route', 18)} VIAGEM DE APOIO
            </button>
          </div>`;
      } else if (['CARREGANDO', 'EM_ROTA'].includes(currentFrota.status) && String(currentFrota.destino || '').trim().toUpperCase() === 'APOIO') {
        stepActionBlock = `
          <div class="u-002535c2">
            <div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Viagem de apoio em curso</strong> — finalize ao concluir. Conta na meta.</div>
            <button type="button" id="btnFrotaFinalizarApoio" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 20)} FINALIZAR VIAGEM DE APOIO (+1 NA META)
            </button>
          </div>`;
      } else if (currentFrota.status === 'CARREGANDO') {
        const destOptions = getAvailableLocations([state.selectedDestino]).filter((l) => l !== currentFrota.local_atual);
        if (state.selectedDestino !== CUSTOM_LOCAL_VALUE && !destOptions.includes(state.selectedDestino)) {
          state.selectedDestino = destOptions[0] || 'Fábrica 1';
        }
        const destinoLabel = state.selectedDestino === CUSTOM_LOCAL_VALUE
          ? (state.customDestinoText.trim() || 'Novo Local')
          : state.selectedDestino;
        const dest2Options = getAvailableLocations([state.selectedDestino2])
          .filter((l) => l !== currentFrota.local_atual && l !== destinoLabel);
        if (state.selectedDestino2 !== CUSTOM_LOCAL_VALUE && !dest2Options.includes(state.selectedDestino2)) {
          state.selectedDestino2 = dest2Options[0] || 'Fábrica 8';
        }
        const destino2Label = state.selectedDestino2 === CUSTOM_LOCAL_VALUE
          ? (state.customDestino2Text.trim() || 'Novo Local')
          : state.selectedDestino2;
        stepActionBlock = `
          <div class="u-002535c2">
            <button type="button" id="btnFrotaDuasEntregas" class="button u-6b45df93" aria-pressed="${state.duasEntregas ? 'true' : 'false'}" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('route', 18)} ${state.duasEntregas ? '2 ENTREGAS ATIVO · CONTA 2 NA META (toque para voltar a 1)' : '2 ENTREGAS NA MESMA SAÍDA · CONTA 2 NA META'}
            </button>
            <label class="field u-a7409f75">
              <span>${state.duasEntregas ? 'Destino da Entrega 1' : 'Destino da Entrega'}</span>
              ${renderLocationSelect('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino, state.customDestinoText, currentFrota.local_atual)}
            </label>
            ${state.duasEntregas ? `
            <label class="field u-a7409f75">
              <span>Destino da Entrega 2</span>
              ${renderLocationSelect('frotaDestino2Select', 'frotaDestino2Custom', state.selectedDestino2, state.customDestino2Text, currentFrota.local_atual)}
            </label>
            <div class="u-8cc0e684">${iconSvg('route', 16)} Carregou os dois juntos: entrega em <strong>${esc(destinoLabel)}</strong>, depois segue direto para <strong>${esc(destino2Label)}</strong> sem voltar. Conta <strong>2 viagens</strong>.</div>` : ''}
            <button type="button" id="btnFrotaSairRota" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('truck', 20)} ${state.duasEntregas ? `SAIR · 2 ENTREGAS (${esc(destinoLabel)} → ${esc(destino2Label)})` : `SAIR · ENTREGA (${esc(destinoLabel)})`}
            </button>
          </div>`;
      } else if (currentFrota.status === 'EM_ROTA') {
        const dupla = infoDuplaAtual(currentFrota);
        const ehEntrega2 = String(currentFrota.viagem_atual_id || '').endsWith('-E2');
        stepActionBlock = `
          <div class="u-002535c2">
            ${dupla ? `<div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Entrega 1 de 2</strong> em ${esc(currentFrota.destino)} · depois segue direto para <strong>${esc(dupla.destino2)}</strong>, sem voltar.</div>` : ''}
            ${ehEntrega2 ? `<div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Entrega 2 de 2</strong> em ${esc(currentFrota.destino)}.</div>` : ''}
            <button type="button" id="btnFrotaChegadaDescarga" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('map-pin', 20)} CHEGUEI · ESPERA/DESCARGA (${esc(currentFrota.destino)})
            </button>
            <button type="button" id="btnFrotaConcluirSemChegada" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 18)} ${dupla ? 'CONCLUIR ENTREGA 1 SEM CHEGUEI · SEGUIR ENTREGA 2' : 'CONCLUIR ENTREGA SEM CHEGUEI · RETORNAR'}
            </button>
          </div>`;
      } else if (currentFrota.status === 'DESCARREGANDO' && cargaHerdada) {
        stepActionBlock = `
          <div class="u-002535c2">
            <div class="u-8cc0e684">${iconSvg('package', 16)} <strong>Carga herdada da passagem automática</strong> em ${esc(currentFrota.local_atual)}. A viagem já contou para ${esc(cargaHerdada.motoristaOriginal || 'o motorista anterior')}; você só descarrega${cargaHerdada.proxima ? ` e segue a entrega 2 para ${esc(cargaHerdada.proxima.destino)}` : ' e retorna'}, sem viagem nova.</div>
            <button type="button" id="btnConcluirDescargaHerdada" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 20)} ${cargaHerdada.proxima ? `DESCARREGUEI · SEGUIR ENTREGA 2 (${esc(cargaHerdada.proxima.destino)})` : 'DESCARREGUEI · RETORNAR (SEM VIAGEM NOVA)'}
            </button>
          </div>`;
      } else if (currentFrota.status === 'DESCARREGANDO') {
        const dupla = infoDuplaAtual(currentFrota);
        const ehEntrega2 = String(currentFrota.viagem_atual_id || '').endsWith('-E2');
        stepActionBlock = `
          <div class="u-002535c2">
            ${dupla ? `<div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Entrega 1 de 2</strong> · ao finalizar, a <strong>entrega 2 (${esc(dupla.destino2)}) inicia sozinha</strong>, sem retorno nem novo carregamento.</div>` : ''}
            ${ehEntrega2 ? `<div class="u-8cc0e684">${iconSvg('route', 16)} <strong>Entrega 2 de 2</strong> · ao finalizar, escolha retornar ou novo carregamento.</div>` : ''}
            <button type="button" id="btnFrotaFinalizarEntrega" class="button button-primary u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 20)} ${dupla ? `CONCLUIR ENTREGA 1 · SEGUIR ENTREGA 2` : 'CONCLUIR ENTREGA · RETORNAR'}
            </button>
          </div>`;
      } else if (currentFrota.status === 'RETORNANDO') {
        stepActionBlock = `
          <div class="u-002535c2">
            ${cargaHerdada ? `<div class="u-8cc0e684">${iconSvg('package', 16)} Retorno da descarga herdada — sem viagem nova.</div>` : ''}
            <button type="button" id="${cargaHerdada ? 'btnConcluirRetornoHerdado' : 'btnFrotaConcluirRetorno'}" class="button u-6b45df93" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 18)} CHEGUEI NA BASE (${esc(currentFrota.destino || 'Tenda 10')}) · FICAR DISPONÍVEL
            </button>
          </div>`;
      }
      if (cargaHerdada && ['CARREGANDO', 'EM_ROTA'].includes(currentFrota.status)) {
        stepActionBlock = `<div class="u-8cc0e684">${iconSvg('package', 16)} <strong>Carga herdada da passagem automática</strong> — siga a mesma viagem de ${esc(cargaHerdada.motoristaOriginal || 'motorista anterior')}; conta para ele, sem viagem nova para você.</div>` + stepActionBlock;
      }

      const activeTrip = currentFrota.viagem_atual_id
        ? (state.ciclosViagens || []).find((c) => c.id_viagem === currentFrota.viagem_atual_id)
        : null;
      const activeTripOccs = activeTrip ? splitOccurrenceEntries(activeTrip.ocorrencia || activeTrip.descricao_ocorrencia) : [];

      mainActionHtml = `
        <article class="card" style="border:1px solid ${st.color}">
          <div class="u-0ac045cc">
            <div>
              <span class="u-8133fced">FROTA EM OPERAÇÃO · TRAVADA PARA VOCÊ (${esc(myTurn)})</span>
              <h2 class="u-5bd7407d">${iconSvg('truck', 22)} ${esc(currentFrota.frota)}</h2>
            </div>
            <div class="u-f6e3d7fe">
              <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:.78rem;font-weight:600;background:${st.bg};color:${st.color}">
                ${iconSvg(st.icon, 14)} ${st.label}
              </span>
              <div class="u-05377174" data-frota-timer="${esc((carregandoInferido && currentFrota.status === 'DISPONIVEL') ? carregandoInferido.desdeIso : currentFrota.etapa_inicio)}">${elapsed}</div>
            </div>
          </div>

          <div class="u-f580140e">
            ${iconSvg('map-pin', 14)} Local: <strong>${esc(currentFrota.local_atual)}</strong>
            ${currentFrota.destino ? ` → ${iconSvg('target', 14)} Destino: <strong>${esc(currentFrota.destino)}</strong>` : ''}
            ${activeTripOccs.length > 0
              ? `<div class="u-8cc0e684">${iconSvg('triangle-alert', 14)} <strong>Ocorrências nesta viagem (${activeTripOccs.length}):</strong><br>${activeTripOccs.map((o) => `• ${esc(o)}`).join('<br>')}</div>`
              : (currentFrota.observacao ? `<div class="u-629411f0">${iconSvg('triangle-alert', 14)} ${esc(currentFrota.observacao)}</div>` : '')}
          </div>

          ${stepActionBlock}

          <div class="u-6306735c">
            <button type="button" id="btnFrotaOpenOcorrencia" class="button u-8be04c77">
              ${iconSvg('triangle-alert', 16)} Ocorrência${activeTripOccs.length > 0 ? ` (${activeTripOccs.length})` : ''}
            </button>
            <button type="button" id="btnFrotaOpenManutencao" class="button u-8be04c77">
              ${iconSvg('wrench', 16)} Manutenção
            </button>
            <button type="button" id="btnFrotaOpenPassarTurno" class="button u-8be04c77" style="${tripLocked ? 'opacity:.55;' : ''}">
              ${iconSvg('arrow-right-left', 16)} Passar Turno
            </button>
          </div>
          ${tripLocked ? `<div class="u-bc98abf7">${iconSvg('info', 14)} Finalize a viagem em curso antes de passar o turno.</div>` : ''}
        </article>`;
    }

    const ctxOcc = getContextualOccurrences(currentFrota?.status);
    if (!state.selectedOccurrence || !ctxOcc.all.includes(state.selectedOccurrence)) {
      state.selectedOccurrence = ctxOcc.all[0] || OCCURRENCES_BY_STAGE.GERAL[0];
    }

    const occurrenceModalHtml = state.showOccurrenceModal ? foldHtml(
      'driver-ocorrencia',
      `${iconSvg('triangle-alert', 18)} Reportar Ocorrência`,
      `${myStats.ocorrencias || 0} registrada(s) no turno`,
      `
        <div class="card-header">
          <p class="card-sub">Acumula no histórico da viagem atual (${myStats.ocorrencias} registrada(s) por você no turno).</p>
          <button type="button" id="btnCloseOcorrencia" class="button">Fechar</button>
        </div>

        ${ctxOcc.stageItems.length ? `
          <div class="u-5371db16">
            <div class="u-7a9113fd">${esc(ctxOcc.stageTitle)}</div>
            <div class="u-16eb649c">
              ${ctxOcc.stageItems.map((occ) => `
                <button type="button" data-pick-occ="${esc(occ)}"
                  style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedOccurrence === occ ? 'var(--warning)' : 'var(--border)'};background:${state.selectedOccurrence === occ ? 'rgba(245,158,11,.18)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem">
                  ${esc(occ)}
                </button>`).join('')}
            </div>
          </div>
        ` : ''}

        <div class="u-5371db16">
          <div class="u-7a9113fd">${iconSvg('clipboard-list', 14)} Ocorrências Gerais / Operacionais</div>
          <div class="u-16eb649c">
            ${ctxOcc.generalItems.map((occ) => `
              <button type="button" data-pick-occ="${esc(occ)}"
                style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedOccurrence === occ ? 'var(--warning)' : 'var(--border)'};background:${state.selectedOccurrence === occ ? 'rgba(245,158,11,.18)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem">
                ${esc(occ)}
              </button>`).join('')}
          </div>
        </div>

        <label class="field u-5371db16">
          <span>Detalhe adicional (opcional)</span>
          <input type="text" class="control" id="frotaCustomOccInput" placeholder="Ex.: Doca 3 ocupada / Aguardando conferente" value="${esc(state.customOccurrence)}">
        </label>

        <button type="button" id="btnConfirmOcorrencia" class="button button-primary u-5c42ae58" ${state.busy ? 'disabled' : ''}>
          Registrar Ocorrência
        </button>`,
      { style: 'border:1px solid #F59E0B;' }
    ) : '';

    const handoverModalHtml = (state.showHandoverModal && currentFrota) ? foldHtml(
      'driver-passagem',
      `${iconSvg('arrow-right-left', 18)} Passagem de Turno (${esc(currentFrota.frota)})`,
      currentFrota.local_atual,
      `
        <div class="card-header">
          <span></span>
          <button type="button" id="btnClosePassarTurno" class="button">Cancelar</button>
        </div>
        <p class="card-sub u-a18ac805">Ao confirmar, a frota será destravada para o próximo motorista assumir.</p>
        <div class="field-grid u-5371db16">
          <label class="field">
            <span>Local onde estacionou</span>
            ${renderLocationSelect('frotaHandoverLocal', 'frotaHandoverLocalCustom', state.handoverLocal || currentFrota.local_atual, state.customHandoverLocalText)}
          </label>
          <label class="field">
            <span>Condição da Frota</span>
            <div class="u-dd91a905">
              ${HANDOVER_CONDITIONS.map((cond) => `
                <button type="button" data-pick-cond="${esc(cond.id)}"
                  style="min-height:48px;padding:8px 6px;border-radius:10px;font-size:.78rem;font-weight:600;border:1px solid ${state.handoverCondition === cond.id ? 'var(--byd-blue)' : 'var(--border)'};background:${state.handoverCondition === cond.id ? 'var(--byd-blue-soft)' : 'transparent'};color:inherit;cursor:pointer">
                  ${iconSvg(cond.icon, 16)} ${esc(cond.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Material / Carga na Frota</span>
            <div class="u-84cc3fc5">
              ${HANDOVER_CARGO_TYPES.map((cargo) => `
                <button type="button" data-pick-cargo="${esc(cargo.id)}"
                  style="min-height:48px;padding:8px 4px;border-radius:10px;font-size:.76rem;font-weight:600;border:1px solid ${state.handoverCargo === cargo.id ? 'var(--byd-blue)' : 'var(--border)'};background:${state.handoverCargo === cargo.id ? 'var(--byd-blue-soft)' : 'transparent'};color:inherit;cursor:pointer">
                  ${iconSvg(cargo.icon, 16)} ${esc(cargo.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Ponto de Referência (Doca / Carregador / Setor)</span>
            <input type="text" class="control" id="frotaHandoverRef" placeholder="Ex.: Doca 2 / Próximo ao carregador" value="${esc(state.pontoRef)}">
          </label>
        </div>
        <button type="button" id="btnConfirmPassarTurno" class="button button-primary u-5c42ae58" ${state.busy ? 'disabled' : ''}>
          Confirmar Estacionamento & Encerrar Turno
        </button>`,
      { style: 'border:1px solid var(--border-strong);' }
    ) : '';

    const maintenanceModalHtml = (state.showMaintenanceModal && currentFrota) ? foldHtml(
      'driver-manutencao',
      `${iconSvg('wrench', 18)} Sinalizar Manutenção (${esc(currentFrota.frota)})`,
      currentFrota.local_atual,
      `
        <div class="card-header">
          <span></span>
          <button type="button" id="btnCloseManutencao" class="button">Cancelar</button>
        </div>
        <div class="field-grid u-5371db16">
          <label class="field">
            <span>Local onde a frota ficou parada</span>
            ${renderLocationSelect('frotaMaintLocal', 'frotaMaintLocalCustom', state.maintLocal || currentFrota.local_atual, state.customMaintLocalText)}
          </label>
          <label class="field">
            <span>Motivo da parada</span>
            <input type="text" class="control" id="frotaMaintReason" value="${esc(state.maintenanceReason)}">
          </label>
        </div>
        <button type="button" id="btnConfirmManutencao" class="button button-danger u-5c42ae58" ${state.busy ? 'disabled' : ''}>
          Confirmar Parada para Manutenção
        </button>`,
      { style: 'border:1px solid #EF4444;' }
    ) : '';

    const progressAndRankingHtml = foldHtml(
      'driver-meta',
      `${iconSvg('target', 18)} Minha Meta (${esc(myTurn)})`,
      `${myStats.concluidas}/${myMeta} concluídas`,
      `
        <div class="card-header">
          <span class="status-tag ${myStats.concluidas >= myMeta ? 'ok' : ''}">
            ${myStats.concluidas} de ${myMeta} concluídas${myStats.emCurso > 0 ? ` (+${myStats.emCurso} em viagem)` : ''}
          </span>
        </div>
        <div class="pending-track u-cca18063"><span style="width:${pctMeta}%"></span></div>
        <div class="u-2f5a90a2">
          <span>Ranking: <strong>${myRankPos > 0 ? `${myRankPos}º lugar` : '--'}</strong></span>
          <span>Média: <strong>${myStats.avgTotal !== null ? formatDurationHM(myStats.avgTotal) : '--:--'}</strong></span>
          <span>Ocorrências: <strong>${myStats.ocorrencias || 0}</strong></span>
        </div>`
    ) + foldHtml(
      'driver-ranking',
      `${iconSvg('trophy', 18)} Ranking do Turno (${esc(myTurn)})`,
      `${stats.ranking.length} motorista(s)${myRankPos > 0 ? ` · você em ${myRankPos}º` : ''}`,
      `
        <div class="card-header">
          <span class="u-85c63c6f">Meta: ${myMeta} viagens</span>
        </div>
        <div class="u-1e91ed3e">
          ${stats.ranking.length ? stats.ranking.map((r, idx) => {
            const medal = `#${idx + 1}`;
            const isMe = r.motorista === myName;
            const rowMeta = r.meta || myMeta;
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;background:${isMe ? 'var(--byd-blue-soft)' : 'var(--surface-2)'};border:1px solid ${isMe ? 'var(--byd-blue)' : 'var(--border)'}">
                <div>
                  <strong>${medal} ${esc(r.motorista)}</strong>
                  <div class="u-bd4371a2">
                    ${r.avgTotal !== null ? `Média: ${formatDurationHM(r.avgTotal)}` : 'Sem ciclo fechado'}
                    ${r.emCurso > 0 ? ` · ${iconSvg('package', 12)} ${r.emCurso} em viagem` : ''}
                    ${r.ocorrencias > 0 ? ` · ${iconSvg('triangle-alert', 12)} ${r.ocorrencias}` : ''}
                  </div>
                </div>
                <div class="u-f6e3d7fe">
                  <strong class="u-fd91441e">${r.concluidas}/${rowMeta}</strong>
                  <div style="font-size:.72rem;color:${r.concluidas >= rowMeta ? 'var(--success)' : 'var(--muted)'}">
                    ${r.concluidas >= rowMeta ? 'META BATIDA' : 'EM ANDAMENTO'}
                  </div>
                </div>
              </div>`;
          }).join('') : '<div class="empty-state"><strong class="empty-state-title">Nenhum motorista</strong><p class="empty-state-text">Nenhum motorista cadastrado para este turno.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="goto-settings">Ir para Cadastros</button></div>'}
        </div>`
    );

    container.innerHTML = passagemHtml + pendenciasHtml + mainActionHtml + occurrenceModalHtml + handoverModalHtml + maintenanceModalHtml + progressAndRankingHtml;
    bindPendenciasViagens(container);
    bindDriverEvents(currentFrota, myStats, myMeta, myTurn);
  }

  function bindDriverEvents(currentFrota, myStats, myMeta, myTurn) {
    document.querySelectorAll('[data-pick-frota]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const code = btn.getAttribute('data-pick-frota');
        const found = getCatalogFrotas(myTurn).find((f) => f.frota === code);
        if (!found || isFrotaLockedForOther(found, state.session)) {
          toast(`${code} já está em uso ou indisponível para ${myTurn}.`);
          render();
          return;
        }
        state.selectedFrota = code;
        if (found.local_atual) {
          state.selectedLocal = found.local_atual;
          state.customLocalText = '';
        }
        render();
      });
    });

    document.getElementById('frotaDriverStartLocal')?.addEventListener('change', (e) => {
      state.selectedLocal = e.target.value;
      render();
    });
    document.getElementById('frotaDriverStartLocalCustom')?.addEventListener('input', (e) => {
      state.customLocalText = e.target.value;
    });

    document.getElementById('btnFrotaAssumir')?.addEventListener('click', () => {
      const s = state.session;
      const chosen = getCatalogFrotas(myTurn).find((f) => f.frota === state.selectedFrota);
      if (!chosen || isFrotaLockedForOther(chosen, s)) {
        toast(`Frota bloqueada! Em condução por ${chosen?.motorista_atual || 'outro motorista'}.`);
        render();
        return;
      }
      const local = resolveLocationValue('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal || 'Tenda 10');
      state.selectedLocal = local;
      runAction({
        action: 'assumir_frota',
        frota: state.selectedFrota,
        local_atual: local,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      });
    });

    document.getElementById('btnFrotaLiberarManutencao')?.addEventListener('click', () => {
      const chosen = getCatalogFrotas(myTurn).find((f) => f.frota === state.selectedFrota);
      if (!chosen || chosen.status !== 'MANUTENCAO') { render(); return; }
      const s = state.session;
      const local = resolveLocationValue('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal || 'Tenda 10');
      runAction({
        action: 'assumir_frota',
        frota: state.selectedFrota,
        local_atual: local,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn,
        forcar: true
      });
    });

    document.getElementById('frotaOrigemSelect')?.addEventListener('change', (e) => {
      state.selectedLocal = e.target.value;
      render();
    });
    document.getElementById('frotaOrigemCustom')?.addEventListener('input', (e) => {
      state.customLocalText = e.target.value;
    });

    document.getElementById('btnFrotaSairDireto')?.addEventListener('click', () => {
      if (!currentFrota || !['DISPONIVEL', 'RETORNANDO'].includes(currentFrota.status)) return;
      const s = state.session;
      const origem = resolveLocationValue('frotaOrigemSelect', 'frotaOrigemCustom', currentFrota.local_atual);
      const destino = resolveLocationValue('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino);
      state.selectedLocal = origem;
      state.selectedDestino = destino;
      state.customLocalText = '';
      state.customDestinoText = '';
      let destino2 = '';
      const idViagem = `VG-${Date.now()}`;
      if (state.duasEntregas) {
        destino2 = resolveLocationValue('frotaDestino2Select', 'frotaDestino2Custom', state.selectedDestino2);
        if (!destino2 || destino2.trim().toLowerCase() === destino.trim().toLowerCase()) {
          toast('Escolha destinos diferentes para a entrega 1 e a entrega 2.');
          return;
        }
        state.selectedDestino2 = destino2;
        state.customDestino2Text = '';
        try {
          localStorage.setItem('byd_dupla_entrega', JSON.stringify({
            idViagem1: idViagem, destino1: destino, destino2,
            matricula: String(s.Matricula || '')
          }));
        } catch (_) {}
      }
      state.showPostDeliveryChoice = false;
      const carregandoInferido = carregandoInferidoDe(currentFrota);
      runAction({
        action: 'sair_entrega_frota',
        id_viagem: idViagem,
        data_ref: operationalDateStr(myTurn),
        frota: currentFrota.frota,
        origem,
        destino,
        ...(carregandoInferido ? {
          carregamento_desde: carregandoInferido.desdeIso,
          lancamento_id: carregandoInferido.idViagemLancamento
        } : {}),
        ...(currentFrota.status === 'RETORNANDO'
          ? { retorno_anterior_id: currentFrota.viagem_atual_id || '' } : {}),
        ...(destino2 ? { duas_entregas: true, destino2 } : {}),
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, destino2 ? `Em rota para 2 entregas: ${destino} → ${destino2}!` : `Em rota para ${destino}!`);
    });

    document.getElementById('btnFrotaEntrarApoio')?.addEventListener('click', () => {
      state.modoApoio = true;
      localStorage.setItem('byd_modo_apoio', String(state.session?.Matricula || '1'));
      state.showPostDeliveryChoice = false;
      render();
    });
    document.getElementById('btnFrotaSairApoio')?.addEventListener('click', () => {
      state.modoApoio = false;
      localStorage.removeItem('byd_modo_apoio');
      render();
    });
    document.getElementById('btnFrotaIniciarApoio')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DISPONIVEL') return;
      const s = state.session;
      runAction({
        action: 'iniciar_carregamento_frota',
        apoio: true,
        id_viagem: `VG-${Date.now()}`,
        data_ref: operationalDateStr(myTurn),
        frota: currentFrota.frota,
        origem: currentFrota.local_atual,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Viagem de apoio iniciada!');
    });
    document.getElementById('btnFrotaFinalizarApoio')?.addEventListener('click', () => {
      if (!currentFrota || !['CARREGANDO', 'EM_ROTA'].includes(currentFrota.status)) return;
      const s = state.session;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'FINALIZAR_APOIO',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Viagem de apoio contabilizada na meta!');
    });

    document.getElementById('frotaDestinoSelect')?.addEventListener('change', (e) => {
      state.selectedDestino = e.target.value;
      render();
    });
    document.getElementById('frotaDestinoCustom')?.addEventListener('input', (e) => {
      state.customDestinoText = e.target.value;
    });
    document.getElementById('btnFrotaDuasEntregas')?.addEventListener('click', () => {
      state.duasEntregas = !state.duasEntregas;
      render();
    });
    document.getElementById('frotaDestino2Select')?.addEventListener('change', (e) => {
      state.selectedDestino2 = e.target.value;
      render();
    });
    document.getElementById('frotaDestino2Custom')?.addEventListener('input', (e) => {
      state.customDestino2Text = e.target.value;
    });

    document.getElementById('btnFrotaSairRota')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'CARREGANDO') return;
      const s = state.session;
      const destino = resolveLocationValue('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino);
      state.selectedDestino = destino;
      state.customDestinoText = '';
      let destino2 = '';
      if (state.duasEntregas) {
        destino2 = resolveLocationValue('frotaDestino2Select', 'frotaDestino2Custom', state.selectedDestino2);
        if (!destino2 || destino2.trim().toLowerCase() === destino.trim().toLowerCase()) {
          toast('Escolha destinos diferentes para a entrega 1 e a entrega 2.');
          return;
        }
        state.selectedDestino2 = destino2;
        state.customDestino2Text = '';
        try {
          localStorage.setItem('byd_dupla_entrega', JSON.stringify({
            idViagem1: currentFrota.viagem_atual_id, destino1: destino, destino2,
            matricula: String(s.Matricula || '')
          }));
        } catch (_) {}
      }
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'SAIDA_ROTA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        origem: currentFrota.local_atual,
        destino,
        ...(destino2 ? { duas_entregas: true, destino2 } : {}),
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, destino2 ? `Em rota para 2 entregas: ${destino} → ${destino2}!` : `Em rota para ${destino}!`);
    });

    document.getElementById('btnFrotaChegadaDescarga')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'EM_ROTA') return;
      const s = state.session;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'CHEGADA_DESCARGA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        destino: currentFrota.destino,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, `Descarga iniciada em ${currentFrota.destino}!`);
    });

    const concluirEntregaAtual = () => {
      if (!currentFrota || !['DESCARREGANDO', 'EM_ROTA'].includes(currentFrota.status)) return;
      const s = state.session;
      const dupla = infoDuplaAtual(currentFrota);
      state.lastCompletedTripId = currentFrota.viagem_atual_id;
      state.lastDeliveryLocation = currentFrota.destino || currentFrota.local_atual;
      state.selectedLocal = currentFrota.destino || currentFrota.local_atual;
      // Entrega 1 de 2: nada de escolha pós-entrega — a entrega 2
      // inicia sozinha no mesmo toque (camada de dados ativa o
      // ciclo aguardando e aponta a frota para ele).
      state.showPostDeliveryChoice = false;
      // CONCLUIR ja entra RETORNANDO para a origem da viagem
      // (relogio do retorno desde o fim da entrega). CHEGUEI NA
      // BASE e secundario; SAIR para a proxima entrega continua
      // liberado direto do retorno, sem travar.
      const cicloAtual = (state.ciclosViagens || [])
        .find((c) => c.id_viagem === currentFrota.viagem_atual_id);
      // Entrega 2: origem do ciclo E2 e o destino da entrega 1;
      // retorno e para a origem da viagem base.
      const cicloBase = String(currentFrota.viagem_atual_id || '').endsWith('-E2')
        ? (state.ciclosViagens || []).find((c) =>
            c.id_viagem === String(currentFrota.viagem_atual_id).slice(0, -3))
        : null;
      const retornoPara = dupla ? '' : (cicloBase?.origem || cicloAtual?.origem || 'Tenda 10');
      if (!dupla) {
        state.duasEntregas = false;
        try { localStorage.removeItem('byd_dupla_entrega'); } catch (_) {}
      }
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'FINALIZAR_ENTREGA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        destino: currentFrota.destino || currentFrota.local_atual,
        local_atual: currentFrota.destino || currentFrota.local_atual,
        retorno_para: retornoPara,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, dupla ? `Entrega 1 concluída! Entrega 2 para ${dupla.destino2}.` : `Entrega concluída! Retornando para ${retornoPara}.`);
    };
    document.getElementById('btnFrotaFinalizarEntrega')?.addEventListener('click', concluirEntregaAtual);
    document.getElementById('btnFrotaConcluirSemChegada')?.addEventListener('click', concluirEntregaAtual);

    document.getElementById('frotaRetornoSelect')?.addEventListener('change', (e) => {
      state.selectedRetorno = e.target.value;
      render();
    });
    document.getElementById('frotaRetornoCustom')?.addEventListener('input', (e) => {
      state.customRetornoText = e.target.value;
    });

    document.getElementById('btnFrotaRetornarVazio')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DISPONIVEL' || !state.showPostDeliveryChoice) return;
      const s = state.session;
      const retornoPara = resolveLocationValue('frotaRetornoSelect', 'frotaRetornoCustom', 'Tenda 10');
      state.selectedRetorno = retornoPara;
      state.customRetornoText = '';
      state.showPostDeliveryChoice = false;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'FINALIZAR_ENTREGA',
        id_viagem: state.lastCompletedTripId,
        frota: currentFrota.frota,
        destino: currentFrota.local_atual,
        local_atual: currentFrota.local_atual,
        retorno_para: retornoPara,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, `Retornando para ${retornoPara}!`);
    });

    document.getElementById('btnFrotaConcluirRetorno')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'RETORNANDO') return;
      const s = state.session;
      const chegadaLocal = currentFrota.destino || 'Tenda 10';
      state.selectedLocal = chegadaLocal;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'CONCLUIR_RETORNO',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        local_atual: chegadaLocal,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Chegada confirmada! Frota disponível.');
    });

    document.getElementById('btnConcluirDescargaHerdada')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DESCARREGANDO') return;
      const s = state.session;
      runAction({
        action: 'concluir_descarga_herdada',
        etapa: 'DESCARGA',
        frota: currentFrota.frota,
        id_viagem: currentFrota.viagem_atual_id,
        retorno_para: 'Tenda 10',
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Descarga herdada concluída!');
    });
    document.getElementById('btnConcluirRetornoHerdado')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'RETORNANDO') return;
      const s = state.session;
      const chegadaLocal = currentFrota.destino || 'Tenda 10';
      state.selectedLocal = chegadaLocal;
      runAction({
        action: 'concluir_descarga_herdada',
        etapa: 'RETORNO',
        frota: currentFrota.frota,
        id_viagem: currentFrota.viagem_atual_id,
        local_atual: chegadaLocal,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Retorno concluído! Frota disponível.');
    });

    document.getElementById('btnFrotaOpenOcorrencia')?.addEventListener('click', () => {
      const ctx = getContextualOccurrences(currentFrota?.status);
      state.selectedOccurrence = ctx.all[0] || OCCURRENCES_BY_STAGE.GERAL[0];
      state.customOccurrence = '';
      state.showOccurrenceModal = true;
      state.showHandoverModal = false;
      state.showMaintenanceModal = false;
      state.openFolds.add('driver-ocorrencia');
      state.openFolds.delete('driver-passagem');
      state.openFolds.delete('driver-manutencao');
      render();
    });
    document.getElementById('btnCloseOcorrencia')?.addEventListener('click', () => {
      state.showOccurrenceModal = false;
      state.openFolds.delete('driver-ocorrencia');
      render();
    });
    document.querySelectorAll('[data-pick-occ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedOccurrence = btn.getAttribute('data-pick-occ');
        render();
      });
    });
    document.getElementById('frotaCustomOccInput')?.addEventListener('input', (e) => {
      state.customOccurrence = e.target.value;
    });
    document.getElementById('btnConfirmOcorrencia')?.addEventListener('click', () => {
      if (!currentFrota) return;
      const detail = (document.getElementById('frotaCustomOccInput')?.value || '').trim();
      const timeTag = formatTimeHM(new Date().toISOString());
      const baseText = detail ? `${state.selectedOccurrence} (${detail})` : state.selectedOccurrence;
      const newEntry = timeTag ? `[${timeTag}] ${baseText}` : baseText;

      const tripId = currentFrota.viagem_atual_id;
      const activeTrip = tripId
        ? (state.ciclosViagens || []).find((c) => c.id_viagem === tripId)
        : null;
      const prevRaw = activeTrip ? (activeTrip.ocorrencia || activeTrip.descricao_ocorrencia || '') : '';
      const prevEntries = splitOccurrenceEntries(prevRaw);
      const accumulatedOcc = [...prevEntries, newEntry].join(' | ');

      state.showOccurrenceModal = false;
      state.openFolds.delete('driver-ocorrencia');
      state.customOccurrence = '';
      runAction({
        action: 'reportar_ocorrencia_frota',
        frota: currentFrota.frota,
        id_viagem: tripId,
        ocorrencia: accumulatedOcc
      }, `Ocorrência registrada (${prevEntries.length + 1}ª na viagem)!`);
    });

    document.getElementById('btnFrotaOpenPassarTurno')?.addEventListener('click', () => {
      if (hasOpenTrip(currentFrota) && !cargaHerdadaInfo(currentFrota)) {
        toast('Finalize a entrega em andamento antes de passar o turno!');
        return;
      }
      state.handoverLocal = currentFrota.local_atual;
      state.customHandoverLocalText = '';
      state.showHandoverModal = true;
      state.showOccurrenceModal = false;
      state.showMaintenanceModal = false;
      state.openFolds.add('driver-passagem');
      state.openFolds.delete('driver-ocorrencia');
      state.openFolds.delete('driver-manutencao');
      render();
    });
    document.getElementById('btnClosePassarTurno')?.addEventListener('click', () => {
      state.showHandoverModal = false;
      state.openFolds.delete('driver-passagem');
      render();
    });
    document.getElementById('frotaHandoverLocal')?.addEventListener('change', (e) => {
      state.handoverLocal = e.target.value;
      render();
    });
    document.getElementById('frotaHandoverLocalCustom')?.addEventListener('input', (e) => {
      state.customHandoverLocalText = e.target.value;
    });
    document.querySelectorAll('[data-pick-cond]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.handoverCondition = btn.getAttribute('data-pick-cond');
        render();
      });
    });
    document.querySelectorAll('[data-pick-cargo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.handoverCargo = btn.getAttribute('data-pick-cargo');
        render();
      });
    });
    document.getElementById('btnConfirmPassarTurno')?.addEventListener('click', () => {
      if (!currentFrota) return;
      if (hasOpenTrip(currentFrota) && !cargaHerdadaInfo(currentFrota)) {
        toast('Finalize a entrega em andamento antes de passar o turno!');
        return;
      }
      const s = state.session;
      const local = resolveLocationValue('frotaHandoverLocal', 'frotaHandoverLocalCustom', currentFrota.local_atual);
      const rawRef = (document.getElementById('frotaHandoverRef')?.value || '').trim();
      const cargoTag = state.handoverCargo && state.handoverCargo !== 'Vazia'
        ? `Carga: ${state.handoverCargo}`
        : 'Vazia';
      const fullRef = [state.handoverCondition, cargoTag, rawRef].filter(Boolean).join(' · ');
      state.pontoRef = rawRef;
      state.showHandoverModal = false;
      state.openFolds.delete('driver-passagem');
      state.showPostDeliveryChoice = false;

      const viagensFeitas = myStats?.concluidas ?? 0;
      const metaTurno = myMeta ?? 6;
      const mediaTxt = myStats?.avgTotal !== null ? ` · Média ${formatDurationHM(myStats.avgTotal)}` : '';
      const summaryMsg = `🅿️ Turno encerrado (${viagensFeitas}/${metaTurno} viagens${mediaTxt}). ${currentFrota.frota} em ${local}.`;

      runAction(
        {
          action: 'passar_turno_frota',
          frota: currentFrota.frota,
          local_atual: local,
          ponto_referencia: fullRef,
          motorista: s.Nome,
          turno: myTurn
        },
        summaryMsg,
        { logoutAfter: true }
      );
    });

    document.getElementById('btnFrotaOpenManutencao')?.addEventListener('click', () => {
      state.maintLocal = currentFrota.local_atual;
      state.customMaintLocalText = '';
      state.showMaintenanceModal = true;
      state.showOccurrenceModal = false;
      state.showHandoverModal = false;
      state.openFolds.add('driver-manutencao');
      state.openFolds.delete('driver-ocorrencia');
      state.openFolds.delete('driver-passagem');
      render();
    });
    document.getElementById('btnCloseManutencao')?.addEventListener('click', () => {
      state.showMaintenanceModal = false;
      state.openFolds.delete('driver-manutencao');
      render();
    });
    document.getElementById('frotaMaintLocal')?.addEventListener('change', (e) => {
      state.maintLocal = e.target.value;
      render();
    });
    document.getElementById('frotaMaintLocalCustom')?.addEventListener('input', (e) => {
      state.customMaintLocalText = e.target.value;
    });
    document.getElementById('btnConfirmManutencao')?.addEventListener('click', () => {
      if (!currentFrota) return;
      const s = state.session;
      const local = resolveLocationValue('frotaMaintLocal', 'frotaMaintLocalCustom', currentFrota.local_atual);
      const reason = document.getElementById('frotaMaintReason')?.value || 'Problemas técnicos com a frota.';
      state.maintenanceReason = reason;
      state.showMaintenanceModal = false;
      state.openFolds.delete('driver-manutencao');
      runAction({
        action: 'manutencao_frota',
        ativo: true,
        frota: currentFrota.frota,
        local_atual: local,
        observacao: reason,
        motorista: s.Nome,
        turno: myTurn
      });
    });

    bindFoldToggles();
  }

  // =========================================================================
  // RENDERIZAÇÃO 2: PAINEL DA GESTÃO (ABA 🚛 FROTAS - CARDS MOBILE-FIRST)
  // =========================================================================
  function renderManagementPanel(container) {
    captureFoldState(container);
    const s = normalizeSessionTurn(state.session);
    if (!s) return;
    state.session = s;

    const lock = getLockedShiftInfo(s);
    if (lock.isLocked && lock.lockedTurn) {
      state.manageShift = lock.lockedTurn;
    } else if (!state.manageShift) {
      state.manageShift = ['ADMIN_GERAL', 'COORDENADOR'].includes(String(s.Perfil || '').toUpperCase())
        ? 'ALL'
        : normTurn(s.Turno || s.Turno_Vinculado || 'Turno B');
    }

    if (!state.manageDateManual) {
      state.manageDate = operationalDateStr(state.manageShift);
    }

    const effectiveManageShift = (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : state.manageShift;
    const frotas = getCatalogFrotas(effectiveManageShift);
    evaluateBottleneckAlerts(frotas);

    const stats = computeShiftStats(state.manageDate, effectiveManageShift);
    const targetConfigShift = effectiveManageShift === 'ALL'
      ? normTurn(s.Turno || s.Turno_Vinculado || 'Turno B')
      : effectiveManageShift;
    const metaLabelTurn = targetConfigShift === 'ALL' ? 'Turno B' : targetConfigShift;

    // Ordenação: em viagem primeiro (SLA do maior tempo para o
    // menor) -> paradas -> aguardando/manutenção.
    const carregandoMap = carregandoInferidoMap(frotas, { dataRef: state.manageDate });
    const fleetCards = frotas.map((f) => ({
      frotaObj: f,
      cycle: analyzeActiveFleetCycle(f),
      carregandoInferido: carregandoMap[String(f.frota || '').toUpperCase()] || null
    })).sort((a, b) => {
      if (a.cycle.isEmViagem !== b.cycle.isEmViagem) {
        return a.cycle.isEmViagem ? -1 : 1;
      }
      if (a.cycle.isTrackedCycle !== b.cycle.isTrackedCycle) {
        return a.cycle.isTrackedCycle ? -1 : 1;
      }
      if (a.cycle.isTrackedCycle && b.cycle.isTrackedCycle) {
        return b.cycle.totalSec - a.cycle.totalSec;
      }
      return a.frotaObj.frota.localeCompare(b.frotaObj.frota, 'pt-BR');
    });

    const criticalFrotas = fleetCards.filter((r) => r.cycle.isTrackedCycle && r.cycle.severity === 'CRITICAL');
    const warnFrotas = fleetCards.filter((r) => r.cycle.isTrackedCycle && r.cycle.severity === 'WARN');
    const okActiveFrotas = fleetCards.filter((r) => r.cycle.isTrackedCycle && r.cycle.severity === 'OK');

    // KPI fecha no total de frotas pela fonte unica. Carregando
    // inferido e recorte visual dos disponiveis (nao entra em
    // viagem nem muda a fonte unica).
    const estadoAtual = stats.estadoFrotas;
    const carregandoInferidoCount = fleetCards
      .filter((r) => r.carregandoInferido && r.frotaObj.status === 'DISPONIVEL').length;

    const shiftScopeLabel = (lock.isLocked && lock.lockedTurn)
      ? `${lock.lockedTurn} (Turno Vinculado)`
      : (effectiveManageShift === 'ALL' ? 'Todos os Turnos' : effectiveManageShift);

    // B3 (P2): faixa "Atenção agora" no topo da tela de Frotas.
    if (canSeeAttentionStrip()) {
      const attHost = ensureAttentionStripHost();
      if (attHost) updateAttentionStripHost(attHost, fleetAttentionFromCards(fleetCards, estadoAtual), shiftScopeLabel);
    } else {
      const oldStrip = document.getElementById('attentionStrip');
      if (oldStrip) oldStrip.remove();
    }

    const shiftOptions = [
      { value: 'ALL', label: 'Todos os Turnos' },
      { value: 'Turno A', label: 'Turno A' },
      { value: 'Turno B', label: 'Turno B' },
      { value: 'Turno C', label: 'Turno C' }
    ];

    const shiftSelectOptionsHtml = shiftOptions.map((opt) => {
      const hiddenAttr = (lock.isLocked && lock.lockedTurn && opt.value !== lock.lockedTurn) ? 'hidden disabled' : '';
      const selectedAttr = effectiveManageShift === opt.value ? 'selected' : '';
      return `<option value="${esc(opt.value)}" ${selectedAttr} ${hiddenAttr}>${esc(opt.label)}</option>`;
    }).join('');

    const passagemHtml = passagemBannerHtml(pendenciasPassagemAutomatica(), false);
    const pendenciasHtml = pendenciasBannerHtml(
      pendenciasViagensFrota(state.manageDate, effectiveManageShift), false);
    const alertBannerHtml = criticalFrotas.length ? `
      <article class="card u-7e939511">
        <div class="u-2ac259f3">
          <div>
            <strong class="u-6a26a7ea">${iconSvg('siren', 18)} ALERTA DE GARGALO (${criticalFrotas.length} FROTA(S) ≥ ${CYCLE_SLA_LIMIT_MIN} MIN)</strong>
            <div class="u-7b751689">
              ${criticalFrotas.map((r) => `
                <div>
- <strong>${esc(r.frotaObj.frota)}</strong> (${esc(r.frotaObj.motorista_atual || 'Motorista')}):
                  <strong>${formatDurationHM(r.cycle.totalMin)}</strong> (Saída ${formatDurationHM(r.cycle.transitoMin)} + Desc. ${formatDurationHM(r.cycle.descargaMin)} + Ret. ${formatDurationHM(r.cycle.retornoMin)}) — Maior retenção: <strong>${esc(r.cycle.bottleneckStage)}</strong>.
                </div>
              `).join('')}
            </div>
          </div>
          <button type="button" id="btnTestarBeepFrota" class="button button-danger u-bb0425a5">
            ${iconSvg(state.soundEnabled ? 'bell' : 'bell-off', 16)} ${state.soundEnabled ? 'Som Ativo' : 'Som Silenciado'}
          </button>
        </div>
      </article>` : '';

    const delayModalHtml = (state.delayModalTarget && !isReadOnlyCoordinator()) ? `
      <article class="card u-c8736656">
        <div class="card-header">
          <div>
            <h3 class="card-title">${iconSvg('siren', 18)} Cobrar & Justificar — ${esc(state.delayModalTarget.frota)}</h3>
            <p class="card-sub">
              Motorista: <strong>${esc(state.delayModalTarget.motorista)}</strong> ·
              Total: <strong>${formatDurationHM(state.delayModalTarget.totalMin)}</strong>
              (Saída ${formatDurationHM(state.delayModalTarget.transitoMin)} + Desc. ${formatDurationHM(state.delayModalTarget.descargaMin)} + Ret. ${formatDurationHM(state.delayModalTarget.retornoMin)})
            </p>
          </div>
          <button type="button" id="btnCloseDelayModal" class="button">Fechar</button>
        </div>

        <div class="u-5367f25a">
          ${DELAY_REASONS.map((reason) => `
            <button type="button" data-pick-delay-reason="${esc(reason)}"
              style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedDelayReason === reason ? 'var(--danger)' : 'var(--border)'};background:${state.selectedDelayReason === reason ? 'rgba(239,68,68,.16)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem">
              ${esc(reason)}
            </button>`).join('')}
        </div>

        <label class="field u-5371db16">
          <span>Detalhe / Justificativa informada pelo motorista</span>
          <input type="text" class="control" id="frotaCustomDelayInput" placeholder="Ex.: Linha parada aguardando empilhadeira / Fila com 3 carretas" value="${esc(state.customDelayReason)}">
        </label>

        <div class="u-d1e949d3">
          <button type="button" id="btnCopyDelayCharge" class="button button-cyan">
            ${iconSvg('copy', 16)} Copiar Cobrança
          </button>
          <button type="button" id="btnSaveDelayReason" class="button button-danger" ${state.busy ? 'disabled' : ''}>
            ${iconSvg('check', 16)} Salvar Motivo
          </button>
        </div>
      </article>` : '';

    container.innerHTML = `
      ${passagemHtml}
      ${pendenciasHtml}
      ${alertBannerHtml}
      ${delayModalHtml}

      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${iconSvg('truck', 18)} Controle de Frotas & Radar de Gargalos · ${esc(shiftScopeLabel)}</h2>
            <p class="card-sub">Lead em curso <strong>SAIR → CONCLUIR</strong> (trânsito + espera/descarga; retorno separado), atraso a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}).</p>
          </div>
          <button type="button" id="btnToggleFrotaSound" class="button ${state.soundEnabled ? 'button-cyan' : 'button-ghost'} u-bb0425a5">
            ${iconSvg(state.soundEnabled ? 'bell' : 'bell-off', 16)} ${state.soundEnabled ? 'Som: ON' : 'Som: OFF'}
          </button>
        </div>
        <div class="field-grid frota-filter-grid u-002535c2">
          <label class="field">
            <span>Data Operacional</span>
            <input type="date" class="control" id="frotaManageDate" value="${esc(state.manageDate)}">
          </label>
          <label class="field">
            <span>Turno${lock.isLocked ? ' (Travado)' : ''}</span>
            <select class="control" id="frotaManageShift" ${lock.isLocked ? 'disabled' : ''}>
              ${shiftSelectOptionsHtml}
            </select>
          </label>
        </div>
      </article>

      <details class="card cockpit-fold" data-fold-id="gestao-metas"${state.openFolds.has('gestao-metas') ? ' open' : ''}${isReadOnlyCoordinator() ? ' hidden' : ''}>
        <summary>
          <span class="cockpit-fold-title">${iconSvg('target', 18)} Configurações de Metas · ${esc(metaLabelTurn)}</span>
          <span class="cockpit-fold-summary">${getMetaForShift(metaLabelTurn)}/motorista · ${getMetaDiaForShift(metaLabelTurn)}/dia</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">
          <div class="field-grid frota-filter-grid">
            <label class="field">
              <span>Meta/Motorista · ${esc(metaLabelTurn)}</span>
              <div class="meta-edit-row">
                <input type="number" id="frotaMetaInput" class="control" min="1" max="30" step="1" inputmode="numeric" value="${getMetaForShift(metaLabelTurn)}">
                <button type="button" id="btnSalvarMetaFrota" class="button button-primary">Salvar</button>
              </div>
            </label>
            <label class="field">
              <span>Meta do Dia · ${esc(metaLabelTurn)}</span>
              <div class="meta-edit-row">
                <input type="number" id="frotaMetaDiaInput" class="control" min="1" max="300" step="1" inputmode="numeric" value="${getMetaDiaForShift(metaLabelTurn)}">
                <button type="button" id="btnSalvarMetaDiaFrota" class="button button-primary">Salvar</button>
              </div>
            </label>
          </div>
        </div>
      </details>

      <div class="kpi-grid">
        ${(() => {
          const ativas = criticalFrotas.length + warnFrotas.length + okActiveFrotas.length;
          const pct = ativas ? Math.round((okActiveFrotas.length / ativas) * 100) : 100;
          const estado = criticalFrotas.length ? ['danger','Frota atrasada', `${criticalFrotas.length} frota(s) no atraso (SLA a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)})`]
            : warnFrotas.length ? ['warn','Atenção ao ciclo', `${warnFrotas.length} frota(s) perto do limite de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}`]
            : ['ok','Frotas no prazo', ativas ? 'Todas em ciclo de entrega dentro do SLA' : 'Nenhuma em ciclo de entrega agora'];
          return `<div class="semaforo-turno ${estado[0]}">
            <span class="semaforo-dot" aria-hidden="true"></span>
            <span class="semaforo-text"><strong>${estado[1]}</strong><small>${estado[2]}</small></span>
            <span class="semaforo-pct">${pct}%</span>
          </div>`;
        })()}
        <article class="kpi-card">
          <div class="kpi-head"><div class="kpi-label">Gargalos Ativos</div><span class="kpi-tile">${iconSvg('siren', 16)}</span></div>
          <div class="kpi-value" style="color:${criticalFrotas.length ? 'var(--danger-text)' : 'var(--success-text)'}">${criticalFrotas.length}</div>
          <span class="kpi-chip ${criticalFrotas.length ? 'danger' : warnFrotas.length ? 'warn' : 'ok'}">${criticalFrotas.length ? 'Cobrar agora' : warnFrotas.length ? 'Atenção' : 'Sem gargalo'}</span>
          <div class="kpi-sub"><span class="status-dot dot-warn"></span> ${warnFrotas.length} atenção · <span class="status-dot dot-ok"></span> ${okActiveFrotas.length} no prazo</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-head"><div class="kpi-label">Lead Médio SAIR→CONCLUIR</div><span class="kpi-tile">${iconSvg('timer', 16)}</span></div>
          <div class="kpi-value frota-time-value">${formatDurationHM(stats.avgCycleMin)}</div>
          <span class="kpi-chip ${stats.avgCycleMin >= CYCLE_SLA_LIMIT_MIN ? 'danger' : stats.avgCycleMin >= CYCLE_SLA_WARN_MIN ? 'warn' : 'ok'}">${stats.avgCycleMin >= CYCLE_SLA_LIMIT_MIN ? `Atraso a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}` : `Meta < ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}`}</span>
          <div class="kpi-sub frota-kpi-times"><span>Saída<strong>${formatDurationHM(stats.avgTransitMin)}</strong></span><span>Desc.<strong>${formatDurationHM(stats.avgUnloadMin)}</strong></span><span>Ret.<strong>${formatDurationHM(stats.avgReturnMin)}</strong></span>${stats.coberturaLead ? `<span>Medido<strong>${stats.coberturaLead.medidos}/${stats.coberturaLead.total}</strong></span>` : ''}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-head"><div class="kpi-label">Viagens · ${frotas.length} frotas</div><span class="kpi-tile">${iconSvg('truck', 16)}</span></div>
          <div class="kpi-value">${stats.completedCount} feitas · ${estadoAtual.emViagem} em viagem</div>
          <span class="kpi-chip ${estadoAtual.emViagem ? 'warn' : 'ok'}">${estadoAtual.emViagem ? 'Em viagem agora' : 'Nenhuma em viagem'}</span>
          <div class="kpi-sub">${iconSvg('truck', 12)} ${estadoAtual.emViagem} em viagem${carregandoInferidoCount ? ` · ${iconSvg('package', 12)} ${carregandoInferidoCount} carregando (lançado)` : ''} · ${iconSvg('circle-check', 12)} ${Math.max(0, estadoAtual.disponiveis - carregandoInferidoCount)} disponíveis · ${iconSvg('hourglass', 12)} ${estadoAtual.aguardando} aguardando · ${iconSvg('wrench', 12)} ${estadoAtual.manutencao} manut.${estadoAtual.outros ? ` · ${estadoAtual.outros} outra(s)` : ''}${estadoAtual.entregas2Aguardando ? ` · ${estadoAtual.entregas2Aguardando} entrega 2 aguardando` : ''}</div>
        </article>
      </div>

      <article class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${iconSvg('map-pin', 18)} Radar de Frotas no Pátio & Ciclos (Tempo Real)</h3>
            <p class="card-sub">Visualização frota por frota com horários, localização, ponto de referência e soma das 3 etapas.</p>
          </div>
        </div>

        <div class="u-d356fef0" id="fleetCardsGrid">
          ${fleetCards.length ? fleetCards.map(({ frotaObj: f, cycle, carregandoInferido }) => {
            const st = (carregandoInferido && f.status === 'DISPONIVEL')
              ? { ...STATUS_META.CARREGANDO, label: 'CARREGANDO · LANÇADO' }
              : (STATUS_META[f.status] || STATUS_META.AGUARDANDO_TURNO);
            const isWaiting = f.status === 'AGUARDANDO_TURNO';
            const isMaint = f.status === 'MANUTENCAO';
            const startedAt = formatTimeHM(f.etapa_inicio);
            const tripStartAt = formatTimeHM(cycle.trip?.hora_saida || cycle.trip?.hora_inicio || f.etapa_inicio);

            // Cores do card por criticidade do ciclo de 50 min
            let cardBorder = 'var(--border)';
            let cardBg = 'var(--surface-2)';
            let accentColor = st.color;

            if (cycle.isTrackedCycle) {
              if (cycle.severity === 'CRITICAL') {
                cardBorder = '#EF4444';
                cardBg = 'rgba(239,68,68,.10)';
                accentColor = '#EF4444';
              } else if (cycle.severity === 'WARN') {
                cardBorder = '#F59E0B';
                cardBg = 'rgba(245,158,11,.08)';
                accentColor = '#F59E0B';
              } else {
                cardBorder = 'rgba(34,197,94,.45)';
                accentColor = '#22C55E';
              }
            } else if (isMaint) {
              cardBorder = 'rgba(239,68,68,.55)';
              cardBg = 'rgba(239,68,68,.07)';
            }

            const slaPillHtml = cycle.isTrackedCycle
              ? (cycle.severity === 'CRITICAL'
                ? `<span class="sla-pill u-22229dd7">${iconSvg('triangle-alert', 14)} ATRASADO ≥<span class="frota-time-value">${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}</span> (+<span class="frota-time-value">${formatDurationHM(cycle.totalMin - CYCLE_SLA_LIMIT_MIN)}</span>)</span>`
                : (cycle.severity === 'WARN'
                  ? `<span class="sla-pill u-17996e89">${iconSvg('triangle-alert', 14)} ATENÇÃO (<span class="frota-time-value">${formatDurationHM(cycle.totalMin)}</span>)</span>`
                  : `<span class="sla-pill u-7c9fd284">${iconSvg('circle-check', 14)} NO PRAZO</span>`))
              : '';

            // Bloco visual dos 3 tempos (quando a frota está em ciclo de entrega/retorno)
            const threeStagesBlockHtml = cycle.isTrackedCycle ? `
              <div class="u-c53228ba">
                <div class="u-a719ec1b">
                  <span class="u-347f9765">Lead SAIR→CONCLUIR (Meta < ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)})</span>
                  <div class="sla-ring sla-ring-${cycle.severity.toLowerCase()}" data-sla-ring="${esc(f.etapa_inicio)}" data-sla-offset="${cycle.priorSec}">
                    <svg class="sla-ring-svg" viewBox="0 0 104 104" aria-hidden="true">
                      <circle class="sla-ring-track" cx="52" cy="52" r="46"></circle>
                      <circle class="sla-ring-progress" cx="52" cy="52" r="46" stroke-dasharray="289.03" stroke-dashoffset="${slaRingOffset(cycle.pctSla)}"></circle>
                    </svg>
                    <strong class="sla-ring-time" data-frota-timer="${esc(f.etapa_inicio)}" data-frota-offset="${cycle.priorSec}">${formatSecondsHM(cycle.totalSec)}</strong>
                  </div>
                </div>

                <div class="u-f3b356f0">
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'EM_ROTA' ? 'var(--warning)' : 'var(--border)'}">
                    <div class="u-1c537ee2">1. SAÍDA</div>
                    <strong class="u-58180d3d frota-time-value">${formatDurationHM(cycle.transitoMin)}</strong>
                    <div class="pending-track u-ac9513a3"><span style="width:${Math.min(100, Math.round((cycle.transitoMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:var(--warning)"></span></div>
                  </div>
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'DESCARREGANDO' ? 'var(--byd-blue-text)' : 'var(--border)'}">
                    <div class="u-1c537ee2">2. DESCARGA</div>
                    <strong class="frota-time-value" style="font-size:.88rem;color:${cycle.descargaMin >= 25 ? 'var(--danger-text)' : 'inherit'}">${formatDurationHM(cycle.descargaMin)}</strong>
                    <div class="pending-track u-ac9513a3"><span style="width:${Math.min(100, Math.round((cycle.descargaMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:var(--byd-blue-text)"></span></div>
                  </div>
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'RETORNANDO' ? 'var(--byd-cyan-text)' : 'var(--border)'}">
                    <div class="u-1c537ee2">3. RETORNO</div>
                    <strong class="u-58180d3d frota-time-value">${formatDurationHM(cycle.retornoMin)}</strong>
                    <div class="pending-track u-ac9513a3"><span style="width:${Math.min(100, Math.round((cycle.retornoMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:var(--byd-cyan-text)"></span></div>
                  </div>
                </div>

                <div class="u-e9cf66e3">
                  <span>${tripStartAt ? `Saída: <strong class="frota-time-value">${tripStartAt}</strong>` : ''}</span>
                  <span>Etapa atual: <strong data-frota-timer="${esc(f.etapa_inicio)}">${formatElapsed(f.etapa_inicio)}</strong></span>
                </div>
              </div>` : `
              <div class="u-eed0e3d9">
                ${(carregandoInferido && f.status === 'DISPONIVEL')
                  ? `<span>Viagem lançada pelo operador às <strong class="frota-time-value">${formatTimeHM(carregandoInferido.desdeIso)}</strong>${carregandoInferido.paletes ? ` · ${carregandoInferido.paletes} paletes` : ''} — carregando, aguardando SAIR</span>
                     <strong class="u-cb83cd8e" data-frota-timer="${esc(carregandoInferido.desdeIso)}">${formatElapsed(carregandoInferido.desdeIso)}</strong>`
                  : isWaiting
                  ? `<span>${startedAt ? `Estacionada às <strong class="frota-time-value">${startedAt}</strong>` : 'Aguardando início de turno'}</span>`
                  : `<span>Na etapa desde <strong class="frota-time-value">${startedAt || '--:--'}</strong></span>
                     <strong class="u-cb83cd8e" data-frota-timer="${esc(f.etapa_inicio)}">${formatElapsed(f.etapa_inicio)}</strong>`}
              </div>`;

            const canCharge = !isReadOnlyCoordinator() && cycle.isTrackedCycle && (cycle.severity === 'CRITICAL' || cycle.severity === 'WARN');

            return `
              <div style="padding:14px;border-radius:8px;border:2px solid ${cardBorder};background:${cardBg};display:flex;flex-direction:column;justify-content:space-between;gap:8px;box-shadow:var(--shadow-card);min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden">
                <!-- Cabeçalho do Card: Frota + Status -->
                <div>
                  <div class="u-5a5cc70f">
                    <strong class="u-f298c1e4">${iconSvg('truck', 18)} ${esc(f.frota)}</strong>
                    <span style="padding:4px 9px;border-radius:6px;font-size:.74rem;font-weight:600;background:${st.bg};color:${st.color}">
                      ${iconSvg(st.icon, 14)} ${st.label}
                    </span>
                  </div>

                  ${slaPillHtml ? `<div class="u-9e3c4ccb">${slaPillHtml}</div>` : ''}

                  <!-- Motorista / Último Turno -->
                  <div class="u-96f9716e">
                    ${f.motorista_atual
                      ? `${iconSvg('hard-hat', 14)} <strong>${esc(f.motorista_atual)}</strong> <span class="u-e142487b">(${esc(f.turno_atual)})</span>`
                      : `<em>Livre no pátio</em>${f.ultimo_motorista ? ` · Último: <strong>${esc(f.ultimo_motorista)}</strong> (${esc(f.ultimo_turno || '')})` : ''}`}
                  </div>

                  <!-- Localização, Destino e Ponto de Referência -->
                  <div class="u-2ea3d2a9">
                    ${iconSvg('map-pin', 14)} Local: <strong>${esc(f.local_atual)}</strong>
                    ${f.destino ? `<br>${iconSvg('target', 14)} Destino: <strong>${esc(f.destino)}</strong>` : ''}
                    ${f.ponto_referencia ? `<br>${iconSvg('tag', 14)} Ref.: <em>${esc(String(f.ponto_referencia).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim())}</em>` : ''}
                  </div>

                  <!-- Ocorrências / Observações -->
                  ${cycle.occurrences.length > 0
                    ? `<div class="u-b6410c46">
                        ${iconSvg('triangle-alert', 14)} ${esc(cycle.occurrences[cycle.occurrences.length - 1])}
                      </div>`
                    : (f.observacao ? `<div class="u-c609348d">${iconSvg('triangle-alert', 14)} ${esc(f.observacao)}</div>` : '')}

                  <!-- Bloco de Tempos (3 Etapas ou Tempo Parado) -->
                  ${threeStagesBlockHtml}
                </div>

                <!-- Botões de Ação Mobile -->
                <div class="u-2cdea6f5">
                  ${canCharge ? `
                    <button type="button"
                      data-open-delay-modal="${esc(f.frota)}"
                      data-delay-motorista="${esc(f.motorista_atual || 'Motorista')}"
                      data-delay-viagem="${esc(f.viagem_atual_id || '')}"
                      data-delay-transito="${cycle.transitoMin}"
                      data-delay-descarga="${cycle.descargaMin}"
                      data-delay-retorno="${cycle.retornoMin}"
                      data-delay-total="${cycle.totalMin}"
                      data-delay-stage="${esc(cycle.bottleneckStage)}"
                      class="button button-danger u-591717ce">
                      ${iconSvg('siren', 16)} Cobrar Atraso
                    </button>` : ''}
                  ${isReadOnlyCoordinator() ? '' : isMaint ? `
                    <button type="button" data-liberar-frota="${esc(f.frota)}" class="button button-cyan u-591717ce">
                      ${iconSvg('wrench', 16)} Liberar Frota
                    </button>` : (!isWaiting ? `
                    <button type="button" data-forcar-passagem="${esc(f.frota)}" data-frota-local="${esc(f.local_atual)}" class="button button-ghost u-65db6af5" title="Destravar frota caso o motorista tenha esquecido a passagem de turno">
                      ${iconSvg('lock-open', 16)} Encerrar Turno
                    </button>` : '')}
                </div>
              </div>`;
          }).join('') : `<div class="empty-state"><strong class="empty-state-title">Nenhuma frota</strong><p class="empty-state-text">Nenhuma frota cadastrada para este turno em Cadastros.</p>${isReadOnlyCoordinator() ? '' : '<button type="button" class="button button-cyan empty-state-action" data-empty-action="goto-settings">Ir para Cadastros</button>'}</div>`}
        </div>
      </article>

      <details class="card cockpit-fold u-8b81daf2" data-fold-id="gestao-atrasadas"${state.openFolds.has('gestao-atrasadas') ? ' open' : ''}>
        <summary>
          <span class="cockpit-fold-title">${iconSvg('siren', 18)} Viagens Encerradas a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}</span>
          <span class="cockpit-fold-summary${stats.delayedTrips.length ? ' fold-summary-danger' : ''}">${stats.delayedTrips.length} viagem(ns)</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">
          <p class="card-sub">Histórico de gargalos e motivos cobrados no turno.</p>
          <div class="u-1e91ed3e">
            ${stats.delayedTrips.length ? '' : '<div class="empty-state"><strong class="empty-state-title">Nenhuma viagem a partir do SLA</strong><p class="empty-state-text">Todas as viagens encerradas abaixo de ' + formatDurationHM(CYCLE_SLA_LIMIT_MIN) + ' neste filtro.</p></div>'}
            ${stats.delayedTrips.slice().reverse().map((dt) => `
              <div class="u-8a97b50f">
                <div class="u-0ac045cc">
                  <strong>${iconSvg('truck', 14)} ${esc(dt.frota)} · ${iconSvg('hard-hat', 14)} ${esc(dt.motorista)}</strong>
                  <span class="status-tag void">Total: ${formatDurationHM(dt.total)}</span>
                </div>
                <div class="u-e23251a8">
                  Rota: <strong>${esc(dt.rota)}</strong> · Etapas: Saída <strong>${formatDurationHM(dt.transito)}</strong> + Desc. <strong>${formatDurationHM(dt.descarga)}</strong> + Ret. <strong>${formatDurationHM(dt.retorno)}</strong>
                </div>
                <div class="u-5b71a412">
                  Gargalo principal: <strong>${esc(dt.maiorEtapa)}</strong>
                </div>
                <div class="u-d7c52ec6">
                  ${iconSvg('file-text', 14)} ${esc(dt.justificativa)}
                </div>
              </div>`).join('')}
          </div>
        </div>
      </details>

      <details class="card cockpit-fold" data-fold-id="gestao-desempenho"${state.openFolds.has('gestao-desempenho') ? ' open' : ''}>
        <summary>
          <span class="cockpit-fold-title">${iconSvg('trophy', 18)} Desempenho Individual & Lead Time por Motorista</span>
          <span class="cockpit-fold-summary">${stats.ranking.length} motorista(s)</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">
        <div class="lead-time-list" role="table" aria-label="Lead Time por motorista em horas e minutos">
          <div class="lead-time-head" role="row">
            <span>Pos.</span><span>Motorista</span><span>Viagens</span>
            <span>Carreg.</span><span>1. Saída</span><span>2. Descarga</span><span>3. Retorno</span><span>Lead</span>
            <span>Atrasos ≥${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}</span><span>Status</span>
          </div>
          ${stats.ranking.length ? stats.ranking.map((r, i) => {
            const rowMeta = r.meta || stats.meta;
            const ltCell = (area, label, value, strong = false) => `<span class="lead-time-cell lt-${area}"><small>${label}</small>${strong ? `<strong>${formatDurationHM(value)}</strong>` : formatDurationHM(value)}</span>`;
            return `
            <div class="lead-time-row" role="row">
              <span class="lead-time-pos"><strong>${i + 1}º</strong></span>
              <span class="lead-time-name"><strong>${esc(r.motorista)}</strong></span>
              <span class="lead-time-trips"><strong>${r.concluidas}/${rowMeta}</strong>${r.emCurso > 0 ? `<small>+${r.emCurso} em viagem</small>` : ''}</span>
              ${ltCell('carreg', 'Carreg.', r.avgCarreg)}
              ${ltCell('saida', '1. Saída', r.avgTransito)}
              ${ltCell('descarga', '2. Desc.', r.avgDescarga)}
              ${ltCell('retorno', '3. Retorno', r.avgRetorno)}
              ${ltCell('ciclo', r.coberturaLead ? `Lead ${r.coberturaLead.medidos}/${r.coberturaLead.total}` : 'Lead', r.avgTotal, true)}
              <span class="lead-time-delays"><small>Atrasos ≥${formatDurationHM(CYCLE_SLA_LIMIT_MIN)}</small>${r.atrasos50 > 0 ? `<span class="u-fe5f684b">${iconSvg('siren', 12)} ${r.atrasos50}</span>` : '0'}</span>
              <span class="lead-time-status">
                <span class="status-tag ${r.concluidas >= rowMeta ? 'ok' : ''}">
                  ${r.concluidas >= rowMeta ? 'META BATIDA' : (r.concluidas > 0 || r.emCurso > 0 ? 'EM ANDAMENTO' : 'AGUARDANDO')}
                </span>
              </span>
            </div>`;
          }).join('') : '<div class="empty-state"><strong class="empty-state-title">Sem motoristas</strong><p class="empty-state-text">Sem motoristas cadastrados neste filtro.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>'}
        </div>
        </div>
      </details>

      <details class="card cockpit-fold" data-fold-id="gestao-ocorrencias"${state.openFolds.has('gestao-ocorrencias') ? ' open' : ''}>
        <summary>
          <span class="cockpit-fold-title">${iconSvg('triangle-alert', 18)} Ocorrências & Justificativas Registradas no Turno</span>
          <span class="cockpit-fold-summary${stats.totalOccurrences ? ' fold-summary-warn' : ''}">${stats.totalOccurrences} ocorrência(s)</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">
        <div class="u-1e91ed3e">
          ${stats.occurrenceLogs.length ? stats.occurrenceLogs.slice().reverse().map((log) => `
            <div class="u-dd352b43">
              <div class="u-57915ef2">
                <strong>${iconSvg('truck', 14)} ${esc(log.frota)} · ${iconSvg('hard-hat', 14)} ${esc(log.motorista)}</strong>
                <span class="u-9221c755">${esc(log.turno)} · ${esc(log.rota)}</span>
              </div>
              <div class="u-ba755a3a">${esc(log.texto)}</div>
            </div>`).join('') : '<div class="empty-state"><strong class="empty-state-title">Nenhuma ocorrência</strong><p class="empty-state-text">Nenhuma ocorrência registrada neste turno/data.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>'}
        </div>
        </div>
      </details>`;

    bindManagementEvents(container, metaLabelTurn);
  }

  function bindManagementEvents(container, metaLabelTurn) {
    const lock = getLockedShiftInfo();
    const targetShift = (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : metaLabelTurn;

    document.getElementById('frotaManageDate')?.addEventListener('change', (e) => {
      state.manageDate = e.target.value;
      state.manageDateManual = true;
      render();
    });
    document.getElementById('frotaManageShift')?.addEventListener('change', (e) => {
      if (lock.isLocked && lock.lockedTurn) {
        state.manageShift = lock.lockedTurn;
        e.target.value = lock.lockedTurn;
        render();
        return;
      }
      state.manageShift = e.target.value;
      state.manageDateManual = false;
      state.manageDate = operationalDateStr(state.manageShift);
      render();
    });
    // Le e valida a meta digitada: 999/negativo/zero/fracionario/
    // vazio sao rejeitados com erro visivel e nada e salvo (antes
    // Number(...) || padrao deixava 999 e -5 passarem e trocava
    // zero pelo padrao em silencio).
    const lerMetaInput = (id, maximo, rotulo) => {
      const input = document.getElementById(id);
      const bruto = String(input?.value ?? '').trim();
      const val = Number(bruto);
      if (!bruto || !Number.isInteger(val) || val < 1 || val > maximo) {
        toast(`${rotulo} inválida: informe um número inteiro entre 1 e ${maximo}. Nada foi salvo.`, 5000);
        if (input) { input.focus(); if (input.select) input.select(); }
        return null;
      }
      return val;
    };
    bindPendenciasViagens(container);
    document.getElementById('btnSalvarMetaFrota')?.addEventListener('click', () => {
      if (!['ADMIN_GERAL', 'LIDER_TURNO'].includes(String(state.session?.Perfil || '').toUpperCase())) { toast('Apenas Liderança ou Admin podem editar a meta de viagens.'); return; }
      const val = lerMetaInput('frotaMetaInput', META_MOTORISTA_MAX, 'Meta por motorista');
      if (val === null) return;
      runAction({
        action: 'salvar_config_frota',
        turno: targetShift,
        meta_viagens_turno: val
      });
    });
    document.getElementById('btnSalvarMetaDiaFrota')?.addEventListener('click', () => {
      if (!['ADMIN_GERAL', 'LIDER_TURNO'].includes(String(state.session?.Perfil || '').toUpperCase())) { toast('Apenas Liderança ou Admin podem editar a meta de viagens.'); return; }
      const val = lerMetaInput('frotaMetaDiaInput', META_DIA_MAX, 'Meta do dia');
      if (val === null) return;
      runAction({
        action: 'salvar_config_frota',
        turno: targetShift,
        meta_viagens_dia: val
      });
    });

    const toggleSound = () => {
      state.soundEnabled = !state.soundEnabled;
      localStorage.setItem('byd_frota_sound', state.soundEnabled ? 'on' : 'off');
      if (state.soundEnabled) playBottleneckBeep();
      render();
    };
    document.getElementById('btnToggleFrotaSound')?.addEventListener('click', toggleSound);
    document.getElementById('btnTestarBeepFrota')?.addEventListener('click', toggleSound);

    document.querySelectorAll('[data-open-delay-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.delayModalTarget = {
          frota: btn.getAttribute('data-open-delay-modal'),
          motorista: btn.getAttribute('data-delay-motorista'),
          id_viagem: btn.getAttribute('data-delay-viagem'),
          transitoMin: Number(btn.getAttribute('data-delay-transito')) || 0,
          descargaMin: Number(btn.getAttribute('data-delay-descarga')) || 0,
          retornoMin: Number(btn.getAttribute('data-delay-retorno')) || 0,
          totalMin: Number(btn.getAttribute('data-delay-total')) || 0,
          bottleneckStage: btn.getAttribute('data-delay-stage') || ''
        };
        state.selectedDelayReason = DELAY_REASONS[0];
        state.customDelayReason = '';
        render();
      });
    });

    document.getElementById('btnCloseDelayModal')?.addEventListener('click', () => {
      state.delayModalTarget = null;
      render();
    });

    document.querySelectorAll('[data-pick-delay-reason]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedDelayReason = btn.getAttribute('data-pick-delay-reason');
        render();
      });
    });

    document.getElementById('frotaCustomDelayInput')?.addEventListener('input', (e) => {
      state.customDelayReason = e.target.value;
    });

    document.getElementById('btnCopyDelayCharge')?.addEventListener('click', () => {
      const t = state.delayModalTarget;
      if (!t) return;
      const shiftDisplay = (lock.isLocked && lock.lockedTurn)
        ? lock.lockedTurn
        : (state.manageShift === 'ALL' ? 'Geral' : state.manageShift);
      const msg = [
        `⚠️ *COBRANÇA DE CICLO · FROTA ${t.frota}* (${shiftDisplay})`,
        `👷 Motorista: *${t.motorista}*`,
        `⏱️ Tempo acumulado: *${formatDurationHM(t.totalMin)}* (atraso a partir de ${formatDurationHM(CYCLE_SLA_LIMIT_MIN)})`,
        `📊 Etapas: Saída ${formatDurationHM(t.transitoMin)} | Espera/Descarga ${formatDurationHM(t.descargaMin)} | Retorno ${formatDurationHM(t.retornoMin)}`,
        `📍 Maior retenção: *${t.bottleneckStage}*`,
        `Qual o status atual e motivo do atraso para retorno?`
      ].join('\n');
      copyTextToClipboard(msg).then(() => toast('Mensagem de cobrança copiada! Cole no WhatsApp.'));
    });

    document.getElementById('btnSaveDelayReason')?.addEventListener('click', () => {
      const t = state.delayModalTarget;
      if (!t) return;
      const detail = (document.getElementById('frotaCustomDelayInput')?.value || '').trim();
      const timeTag = formatTimeHM(new Date().toISOString());
      const baseText = detail ? `${state.selectedDelayReason} (${detail})` : state.selectedDelayReason;
      const newEntry = `[${timeTag || '--:--'} · COBRANÇA ${formatDurationHM(t.totalMin)}] ${baseText}`;

      const activeTrip = t.id_viagem
        ? (state.ciclosViagens || []).find((c) => c.id_viagem === t.id_viagem)
        : null;
      const prevRaw = activeTrip ? (activeTrip.ocorrencia || activeTrip.descricao_ocorrencia || '') : '';
      const prevEntries = splitOccurrenceEntries(prevRaw);
      const accumulatedOcc = [...prevEntries, newEntry].join(' | ');

      state.delayModalTarget = null;
      state.customDelayReason = '';
      runAction({
        action: 'reportar_ocorrencia_frota',
        frota: t.frota,
        id_viagem: t.id_viagem,
        ocorrencia: accumulatedOcc
      }, `Justificativa de atraso salva para ${t.frota}!`);
    });

    document.querySelectorAll('[data-liberar-frota]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const frota = btn.getAttribute('data-liberar-frota');
        runAction({
          action: 'manutencao_frota',
          ativo: false,
          frota,
          local_atual: 'Tenda 10',
          motorista: state.session?.Nome || 'GESTAO',
          turno: (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : (state.session?.Turno || 'Turno B')
        });
      });
    });

    document.querySelectorAll('[data-forcar-passagem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const frota = btn.getAttribute('data-forcar-passagem');
        const local = btn.getAttribute('data-frota-local') || 'Tenda 10';
        const titular = (state.frotasPatio || []).find((f) => String(f.frota || '').trim().toUpperCase() === String(frota || '').trim().toUpperCase());
        runAction({
          action: 'passar_turno_frota',
          frota,
          motorista: titular?.motorista_atual || '',
          matricula: titular?.matricula_atual || '',
          local_atual: local,
          ponto_referencia: `Liberada pela gestão (${state.session?.Nome || 'Liderança'})`,
          turno: (lock.isLocked && lock.lockedTurn) ? lock.lockedTurn : (state.session?.Turno || 'Turno B'),
          forcar_gestao: true
        });
      });
    });

    bindFoldToggles();
  }

  function render() {
    startTicker();
    avaliarPassagemAutomatica();
    const s = normalizeSessionTurn(state.session);
    if (!s) return;
    state.session = s;

    const isDriver = String(s.Perfil || '').toUpperCase() === 'MOTORISTA';
    if (isDriver) {
      const driverHost = document.getElementById('motoristaView');
      if (driverHost) renderDriverPortal(driverHost);
    } else {
      const manageHost = document.getElementById('frotasManageContainer');
      if (manageHost) renderManagementPanel(manageHost);
    }
  }

  let appliedSnapshotGeneration = -1;
  function updateFromSnapshot(snapshot = {}) {
    // Sequencia de snapshot (Pacote 1 graves): leitura velha nao
    // sobrescreve frota/ciclo mais novos ja aplicados.
    if (!window.Util.aceitarSnapshot(appliedSnapshotGeneration, snapshot)) return false;
    const geracao = window.Util.geracaoSnapshot(snapshot);
    if (geracao !== null) appliedSnapshotGeneration = geracao;
    state.session = normalizeSessionTurn(DB.getSession());
    if (!state.session) return false;
    const lock = getLockedShiftInfo(state.session);
    if (lock.isLocked && lock.lockedTurn) {
      state.manageShift = lock.lockedTurn;
    }
    if (Array.isArray(snapshot.Cadastro_Recursos_Turno)) state.resources = snapshot.Cadastro_Recursos_Turno;
    if (Array.isArray(snapshot.Frotas_Patio)) state.frotasPatio = snapshot.Frotas_Patio;
    if (Array.isArray(snapshot.Ciclos_Viagens)) state.ciclosViagens = snapshot.Ciclos_Viagens;
    if (snapshot.Config_Frota) state.configFrota = snapshot.Config_Frota;
    render();
    return true;
  }

  function init(session, snapshot = {}) {
    appliedSnapshotGeneration = window.Util.geracaoSnapshot(snapshot) ?? -1;
    state.session = normalizeSessionTurn(session || DB.getSession());
    const lock = getLockedShiftInfo(state.session);
    if (lock.isLocked && lock.lockedTurn) {
      state.manageShift = lock.lockedTurn;
    }
    state.resources = snapshot.Cadastro_Recursos_Turno || DB.getCachedResources();
    state.frotasPatio = snapshot.Frotas_Patio || DB.getCachedFrotasPatio();
    state.ciclosViagens = snapshot.Ciclos_Viagens || DB.getCachedCiclosViagens();
    state.configFrota = snapshot.Config_Frota || DB.getCachedConfigFrota();
    render();
  }

  return { init, updateFromSnapshot, render, getFleetAttention: computeFleetAttention, getEstadoFrotas: estadoFrotasAtual, getMetaForShift, getMetaDiaForShift, computeShiftStats };
})();

window.Frota = Frota;