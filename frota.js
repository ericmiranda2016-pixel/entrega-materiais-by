/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — responsável pela criação do sistema, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
const Frota = (() => {
  'use strict';
  const iconSvg = window.iconSvg;

  const SINGLE_SHIFT_PROFILES = ['SUPORTE_TURNO', 'LIDER_TURNO', 'OPERADOR', 'ESTOQUISTA', 'MOTORISTA'];
  const DEFAULT_LOCATIONS = ['Tenda 1', 'Tenda 10', 'Fábrica 1', 'Fábrica 8', 'Fábrica 14'];
  const CUSTOM_LOCAL_VALUE = '__OUTRO_LOCAL__';

  // SLA do Ciclo Completo (Saída/Trânsito + Espera/Descarga + Retorno)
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
    selectedRetorno: 'Tenda 10',
    customRetornoText: '',
    handoverLocal: '',
    customHandoverLocalText: '',
    maintLocal: '',
    customMaintLocalText: '',
    showPostDeliveryChoice: false,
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

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));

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

  function todayStr(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  }

  function normTurn(value) {
    const s = String(value || '').trim();
    if (!s || /^todos/i.test(s) || /^geral$/i.test(s)) return 'ALL';
    const m = s.match(/([ABC])$/i);
    return m ? `Turno ${m[1].toUpperCase()}` : s;
  }

  function getLockedShiftInfo(session = state.session) {
    const s = session || (typeof DB !== 'undefined' && typeof DB.getSession === 'function' ? DB.getSession() : null);
    const rawProfile = String(s?.Perfil || '').trim().toUpperCase();
    const isLocked = SINGLE_SHIFT_PROFILES.includes(rawProfile);
    const rawTurn = s?.Turno_Vinculado || s?.Turno || '';
    const normalizedTurn = normTurn(rawTurn);
    return {
      isLocked,
      profile: rawProfile,
      lockedTurn: (isLocked && normalizedTurn !== 'ALL') ? normalizedTurn : ''
    };
  }

  function normalizeSessionTurn(sessionObj) {
    if (!sessionObj) return null;
    const lock = getLockedShiftInfo(sessionObj);
    if (lock.isLocked && lock.lockedTurn) {
      return { ...sessionObj, Turno: lock.lockedTurn, Turno_Vinculado: lock.lockedTurn };
    }
    return sessionObj;
  }

  function getMetaForShift(shiftValue) {
    const cfg = state.configFrota || {};
    const fallback = Number(cfg.meta_viagens_turno) || 6;
    const normalized = normTurn(shiftValue);
    if (normalized !== 'ALL' && Number(cfg[normalized]) > 0) {
      return Number(cfg[normalized]);
    }
    return fallback;
  }

  // Meta de viagens do dia/turno (progresso geral do Relatório do
  // Turno, padrão 56). Não confundir com a meta individual (6/motorista).
  function getMetaDiaForShift(shiftValue) {
    const cfg = state.configFrota || {};
    const fallback = Number(cfg.meta_viagens_dia) || 56;
    const normalized = normTurn(shiftValue);
    if (normalized !== 'ALL' && Number(cfg[`Dia ${normalized}`]) > 0) {
      return Number(cfg[`Dia ${normalized}`]);
    }
    return fallback;
  }

  function operationalDateStr(shiftValue, now = new Date()) {
    const shift = normTurn(shiftValue);
    const d = new Date(now.getTime());
    const mins = d.getHours() * 60 + d.getMinutes();
    if (shift === 'Turno C' && mins < 9 * 60) {
      d.setDate(d.getDate() - 1);
    }
    return todayStr(d);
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
    return String(rawText || '')
      .split(/\s*\|\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function getAvailableLocations(extraLocals = []) {
    const seen = new Map();
    const lock = getLockedShiftInfo();
    const addLoc = (val) => {
      const clean = String(val || '').trim();
      if (!clean || clean === CUSTOM_LOCAL_VALUE) return;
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
      <select id="${selectId}">
        ${locs.map((loc) => `<option value="${esc(loc)}" ${loc === activeVal ? 'selected' : ''}>${esc(loc)}</option>`).join('')}
        <option value="${CUSTOM_LOCAL_VALUE}" ${activeVal === CUSTOM_LOCAL_VALUE ? 'selected' : ''}>+ Outro local (digitar)...</option>
      </select>
      ${activeVal === CUSTOM_LOCAL_VALUE ? `
        <input type="text" id="${inputId}" placeholder="Digite o nome do novo local" value="${esc(textVal)}" style="margin-top:8px;">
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

  function formatSecondsMMSS(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  function formatElapsed(isoStart, offsetSec = 0) {
    const ms = Date.now() - new Date(isoStart || '').getTime();
    const baseSec = Number.isNaN(ms) || ms < 0 ? 0 : Math.floor(ms / 1000);
    return formatSecondsMMSS(baseSec + (Number(offsetSec) || 0));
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

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    fallbackCopy(text);
    return Promise.resolve();
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }

  function toast(msg, duration = 3800) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    setTimeout(() => el.classList.remove('visible'), duration);
  }

  // =========================================================================
  // CÁLCULO DOS 3 TEMPOS DO CICLO (SAÍDA/TRÂNSITO + ESPERA/DESCARGA + RETORNO)
  // =========================================================================
  function analyzeActiveFleetCycle(frotaObj) {
    const activeStatuses = ['EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'];
    const isTrackedCycle = activeStatuses.includes(frotaObj.status);

    const trip = frotaObj.viagem_atual_id
      ? (state.ciclosViagens || []).find((c) => c.id_viagem === frotaObj.viagem_atual_id)
      : null;

    if (!isTrackedCycle) {
      return {
        isTrackedCycle: false,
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
      const savedTransito = Number(trip?.min_transito);
      if (savedTransito > 0) {
        transitoSec = savedTransito * 60;
      } else if (trip?.hora_saida && frotaObj.etapa_inicio) {
        const diff = Math.floor((new Date(frotaObj.etapa_inicio).getTime() - new Date(trip.hora_saida).getTime()) / 1000);
        transitoSec = diff > 0 ? diff : 0;
      }
      descargaSec = stageSec;
    } else if (frotaObj.status === 'RETORNANDO') {
      const savedTransito = Number(trip?.min_transito) || 0;
      const savedDescarga = Number(trip?.min_descarga) || 0;
      transitoSec = savedTransito * 60;
      descargaSec = savedDescarga * 60;
      retornoSec = stageSec;
    }

    const transitoMin = Math.floor(transitoSec / 60);
    const descargaMin = Math.floor(descargaSec / 60);
    const retornoMin = Math.floor(retornoSec / 60);
    const totalSec = transitoSec + descargaSec + retornoSec;
    const totalMin = Math.floor(totalSec / 60);
    const priorSec = Math.max(0, totalSec - stageSec);

    let bottleneckStage = '1. Saída / Rota';
    let maxStage = transitoSec;
    if (descargaSec > maxStage) {
      maxStage = descargaSec;
      bottleneckStage = '2. Espera / Descarga';
    }
    if (retornoSec > maxStage) {
      maxStage = retornoSec;
      bottleneckStage = '3. Retorno';
    }

    let severity = 'OK';
    if (totalMin >= CYCLE_SLA_LIMIT_MIN) severity = 'CRITICAL';
    else if (totalMin >= CYCLE_SLA_WARN_MIN) severity = 'WARN';

    const pctSla = Math.min(100, Math.round((totalMin / CYCLE_SLA_LIMIT_MIN) * 100));
    const occurrences = trip ? splitOccurrenceEntries(trip.ocorrencia || trip.descricao_ocorrencia) : [];

    return {
      isTrackedCycle: true,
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
        `ALERTA GARGALO (+${CYCLE_SLA_LIMIT_MIN}m): ${newlyExceeded.frota.frota} (${newlyExceeded.frota.motorista_atual || 'Motorista'}) atingiu ${newlyExceeded.cycle.totalMin} min!`,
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

  // B3 (P2): o item de atenção das frotas a partir de cards já calculados.
  // O pior ciclo (maior tempo) vence; null quando não há frota em ciclo.
  function fleetAttentionFromCards(cards) {
    const tracked = cards.filter((r) => r.cycle.isTrackedCycle)
      .sort((a, b) => b.cycle.totalSec - a.cycle.totalSec);
    if (!tracked.length) return null;
    const worst = tracked[0];
    const c = worst.cycle;
    const base = {
      frota: worst.frotaObj.frota,
      motorista: worst.frotaObj.motorista_atual || 'Motorista',
      totalMin: c.totalMin,
      transitoMin: c.transitoMin,
      descargaMin: c.descargaMin,
      retornoMin: c.retornoMin,
      bottleneckStage: c.bottleneckStage,
      trackedCount: tracked.length
    };
    if (c.severity === 'CRITICAL') return { ...base, kind: 'critical', overMin: c.totalMin - CYCLE_SLA_LIMIT_MIN };
    if (c.severity === 'WARN') return { ...base, kind: 'warn', minLeft: CYCLE_SLA_LIMIT_MIN - c.totalMin };
    return { ...base, kind: 'clear' };
  }

  // B3 (P2): o item de atenção das frotas para um filtro de turno.
  // Exposto no window.Frota para o cockpit reutilizar o mesmo cálculo.
  function computeFleetAttention(shiftFilter = 'ALL') {
    const cards = getCatalogFrotas(shiftFilter).map((f) => ({ frotaObj: f, cycle: analyzeActiveFleetCycle(f) }));
    return fleetAttentionFromCards(cards);
  }

  function fleetAttentionStripHtml(att, scopeLabel) {
    const label = `Atenção agora · ${scopeLabel}`;
    if (!att || att.kind === 'clear') {
      const n = att ? att.trackedCount : 0;
      return `<article class="card card-hero attention-strip attention-clear">
        <div class="attention-strip-inner">
          <div>
            <div style="font-size:.72rem;font-weight:600;text-transform:uppercase;opacity:.8;">${esc(label)}</div>
            <strong style="font-size:1rem;">${iconSvg('circle-check', 18)} Tudo no trilho — nenhuma frota perto do limite${n ? ` (${n} em ciclo)` : ''}.</strong>
          </div>
        </div>
      </article>`;
    }
    const sub = `Saída ${att.transitoMin}m + Descarga ${att.descargaMin}m + Retorno ${att.retornoMin}m · Maior retenção: ${esc(att.bottleneckStage)}`;
    if (att.kind === 'critical') {
      return `<article class="card card-hero attention-strip attention-critical">
        <div class="attention-strip-inner">
          <div>
            <div style="font-size:.72rem;font-weight:600;text-transform:uppercase;opacity:.8;">${esc(label)}</div>
            <strong style="font-size:1rem;">${iconSvg('siren', 18)} Frota ${esc(att.frota)} a ${att.totalMin} min — ${att.overMin} min acima do limite · ${esc(att.motorista)}</strong>
            <div style="font-size:.82rem;opacity:.85;">${sub}</div>
          </div>
          <button type="button" class="button button-danger" data-attention-action="frota">Ver frota</button>
        </div>
      </article>`;
    }
    return `<article class="card card-hero attention-strip attention-warn">
      <div class="attention-strip-inner">
        <div>
          <div style="font-size:.72rem;font-weight:600;text-transform:uppercase;opacity:.8;">${esc(label)}</div>
          <strong style="font-size:1rem;">${iconSvg('triangle-alert', 18)} Frota ${esc(att.frota)} a ${att.totalMin} min do limite — faltam ${att.minLeft} min · ${esc(att.motorista)}</strong>
          <div style="font-size:.82rem;opacity:.85;">${sub}</div>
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
    const key = att ? `${att.kind}|${att.frota || ''}|${att.totalMin || 0}|${att.trackedCount || 0}|${scopeLabel}` : `clear|${scopeLabel}`;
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
    tickerId = setInterval(() => {
      document.querySelectorAll('[data-frota-timer]').forEach((node) => {
        const start = node.getAttribute('data-frota-timer');
        const offset = Number(node.getAttribute('data-frota-offset') || 0);
        if (start) {
          node.textContent = formatElapsed(start, offset);
          // B7 (P10): número herói do anel — texto longo (HH:MM:SS) usa fonte menor.
          if (node.classList.contains('sla-ring-time')) {
            node.classList.toggle('sla-ring-time-long', node.textContent.length > 5);
          }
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
      if (tickCount % 60 === 0) refreshAttentionStrip();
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

    if (typeof window.AppLogout === 'function') {
      window.AppLogout(message);
      return;
    }

    if (window.DB && typeof DB.stopRealtime === 'function') DB.stopRealtime();
    if (window.DB && typeof DB.clearSession === 'function') DB.clearSession();

    const appShell = document.getElementById('appShell');
    const loginView = document.getElementById('loginView');
    const loginPin = document.getElementById('loginPin');
    const loginFeedback = document.getElementById('loginFeedback');

    if (appShell) appShell.hidden = true;
    if (loginView) loginView.hidden = false;
    if (loginPin) {
      loginPin.value = '';
      setTimeout(() => loginPin.focus(), 0);
    }
    if (loginFeedback) loginFeedback.textContent = message;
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

  function isSameDriver(frotaObj, session = state.session) {
    if (!frotaObj || !session) return false;
    const mat = String(session.Matricula || '').trim();
    const nome = String(session.Nome || '').trim().toUpperCase();
    if (mat && frotaObj.matricula_atual && frotaObj.matricula_atual === mat) return true;
    if (nome && frotaObj.motorista_atual && frotaObj.motorista_atual === nome) return true;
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

    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'MOTORISTA') return;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const rTurn = normTurn(r.Turno_Vinculado);
      if (effectiveShift !== 'ALL' && rTurn !== 'ALL' && rTurn !== effectiveShift) return;
      const name = String(r.Nome || '').trim().toUpperCase();
      if (name && !byDriver.has(name)) {
        const driverShift = rTurn !== 'ALL' ? rTurn : effectiveShift;
        byDriver.set(name, {
          motorista: name,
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
      }
    });

    valid.forEach((c) => {
      const name = String(c.motorista || '').trim().toUpperCase();
      if (!name) return;
      if (!byDriver.has(name)) {
        const rowShift = normTurn(c.turno) !== 'ALL' ? normTurn(c.turno) : effectiveShift;
        byDriver.set(name, {
          motorista: name,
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
      const d = byDriver.get(name);
      const tTransito = Number(c.min_transito) || 0;
      const tDescarga = Number(c.min_descarga) || 0;
      const tRetorno = Number(c.min_retorno) || 0;
      const soma3Etapas = tTransito + tDescarga + tRetorno;
      const cicloRef = soma3Etapas > 0 ? soma3Etapas : (Number(c.min_total) || 0);

      if (c.status === 'CONCLUIDA') {
        d.concluidas += 1;
        d.totalMin += cicloRef;
        d.carregMin += Number(c.min_carregamento) || 0;
        d.transitoMin += tTransito;
        d.descargaMin += tDescarga;
        if (tRetorno > 0) {
          d.retornoMin += tRetorno;
          d.retornoCount += 1;
        }
        if (cicloRef >= CYCLE_SLA_LIMIT_MIN) {
          d.atrasos50 += 1;
          let maiorEtapa = '1. Saída / Rota';
          let maiorValor = tTransito;
          if (tDescarga > maiorValor) { maiorValor = tDescarga; maiorEtapa = '2. Espera / Descarga'; }
          if (tRetorno > maiorValor) { maiorValor = tRetorno; maiorEtapa = '3. Retorno'; }
          delayedTrips.push({
            id_viagem: c.id_viagem || '',
            frota: c.frota || '',
            motorista: name,
            turno: normTurn(c.turno),
            rota: `${c.origem || '?'} → ${c.destino || '?'}`,
            transito: tTransito,
            descarga: tDescarga,
            retorno: tRetorno,
            total: cicloRef,
            maiorEtapa,
            justificativa: c.ocorrencia || c.descricao_ocorrencia || 'Sem justificativa registrada'
          });
        }
      } else if (c.status === 'EM_CURSO') {
        d.emCurso += 1;
      }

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

    const ranking = [...byDriver.values()].map((d) => ({
      ...d,
      avgTotal: d.concluidas > 0 ? Math.round(d.totalMin / d.concluidas) : null,
      avgCarreg: d.concluidas > 0 ? Math.round(d.carregMin / d.concluidas) : null,
      avgTransito: d.concluidas > 0 ? Math.round(d.transitoMin / d.concluidas) : null,
      avgDescarga: d.concluidas > 0 ? Math.round(d.descargaMin / d.concluidas) : null,
      avgRetorno: d.retornoCount > 0 ? Math.round(d.retornoMin / d.retornoCount) : null
    })).sort((a, b) => {
      if (b.concluidas !== a.concluidas) return b.concluidas - a.concluidas;
      if (a.avgTotal !== null && b.avgTotal !== null && a.avgTotal !== b.avgTotal) return a.avgTotal - b.avgTotal;
      if (b.emCurso !== a.emCurso) return b.emCurso - a.emCurso;
      return a.motorista.localeCompare(b.motorista, 'pt-BR');
    });

    const completedTrips = valid.filter((c) => c.status === 'CONCLUIDA');
    const inProgressTrips = valid.filter((c) => c.status === 'EM_CURSO');
    const sumField = (arr, field) => arr.reduce((s, x) => s + (Number(x[field]) || 0), 0);
    const sum3Cycle = completedTrips.reduce((s, x) => {
      const t3 = (Number(x.min_transito) || 0) + (Number(x.min_descarga) || 0) + (Number(x.min_retorno) || 0);
      return s + (t3 > 0 ? t3 : (Number(x.min_total) || 0));
    }, 0);

    return {
      meta,
      valid,
      completedCount: completedTrips.length,
      inProgressCount: inProgressTrips.length,
      totalOccurrences,
      occurrenceLogs,
      delayedTrips,
      metasBatidas: ranking.filter((r) => r.concluidas >= (r.meta || meta)).length,
      totalDrivers: ranking.length,
      avgCycleMin: completedTrips.length ? Math.round(sum3Cycle / completedTrips.length) : 0,
      avgLoadMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_carregamento') / completedTrips.length) : 0,
      avgTransitMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_transito') / completedTrips.length) : 0,
      avgUnloadMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_descarga') / completedTrips.length) : 0,
      avgReturnMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_retorno') / completedTrips.length) : 0,
      ranking
    };
  }

  async function runAction(payload, successMsg, options = {}) {
    if (state.busy) return;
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
    const opDate = operationalDateStr(myTurn);
    const stats = computeShiftStats(opDate, myTurn);
    const myName = String(s.Nome || '').trim().toUpperCase();
    const myStats = stats.ranking.find((r) => r.motorista === myName) || {
      concluidas: 0, emCurso: 0, meta: stats.meta, avgTotal: null, ocorrencias: 0
    };
    const myMeta = myStats.meta || stats.meta;
    const myRankPos = stats.ranking.findIndex((r) => r.motorista === myName) + 1;

    const allFrotas = getCatalogFrotas(myTurn);
    const currentFrota = getDriverCurrentFrota();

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
        <article class="card" style="border:1px solid rgba(34,197,94,.35);">
          <div class="card-header">
            <div>
              <h2 class="card-title">${iconSvg('truck', 18)} Assumir Frota & Iniciar Turno (${esc(myTurn)})</h2>
              <p class="card-sub">Selecione uma frota vinculada ao seu turno. Frotas em uso por outro motorista ficam travadas até a passagem de turno.</p>
            </div>
          </div>

          <div style="display:grid;gap:12px;margin-top:12px;">
            ${allFrotas.map((f) => {
              const isLockedOther = isFrotaLockedForOther(f, s);
              const isMaint = f.status === 'MANUTENCAO';
              const isSelected = !isLockedOther && f.frota === state.selectedFrota;
              const badge = isMaint
                ? iconSvg('wrench', 12) + ' EM MANUTENÇÃO'
                : (isLockedOther
                  ? `${iconSvg('lock', 12)} EM USO · ${esc(f.motorista_atual)} (${esc(f.turno_atual || 'Em turno')})`
                  : iconSvg('hourglass', 12) + ' DISPONÍVEL P/ ASSUMIR');
              const parkedTime = f.etapa_inicio ? ` às ${formatTimeHM(f.etapa_inicio)}` : '';
              const lastInfo = isLockedOther
                ? `Travada para outros motoristas até ${esc(f.motorista_atual)} fazer a passagem de turno.`
                : (f.ultimo_motorista
                  ? `Deixada por ${esc(f.ultimo_motorista)} (${esc(f.ultimo_turno || '')})${parkedTime}`
                  : 'Aguardando primeiro check-in');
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
                  style="text-align:left;padding:12px 14px;border-radius:12px;border:2px solid ${borderCol};background:${bgCol};color:inherit;cursor:${isLockedOther ? 'not-allowed' : 'pointer'};opacity:${isLockedOther ? '0.68' : '1'};">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:1rem;">${iconSvg(isLockedOther ? 'lock' : 'truck', 18)} ${esc(f.frota)}</strong>
                    <span style="font-size:.75rem;font-weight:600;padding:3px 9px;border-radius:999px;background:${badgeBg};color:${badgeColor};">${badge}</span>
                  </div>
                  <div style="font-size:.86rem;margin-top:4px;opacity:.95;">
                    ${iconSvg('map-pin', 14)} <strong>${esc(f.local_atual)}</strong>${f.ponto_referencia ? ` · <em>${esc(f.ponto_referencia)}</em>` : ''}
                  </div>
                  <div style="font-size:.76rem;opacity:.78;margin-top:3px;">${lastInfo}</div>
                </button>`;
            }).join('')}
          </div>

          ${!state.selectedFrota ? `
            <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.4);font-size:.86rem;font-weight:600;color:var(--danger-text);">
              ${iconSvg('lock', 16)} Nenhuma frota livre vinculada ao ${esc(myTurn)} no momento. Aguarde a passagem de turno ou a liberação da liderança.
            </div>
          ` : `
            <div class="field-grid" style="margin-top:14px;">
              <label class="field">
                <span>Confirmar Localização Atual</span>
                ${renderLocationSelect('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal, state.customLocalText)}
              </label>
            </div>
          `}

          <div style="display:grid;gap:12px;margin-top:16px;">
            <button type="button" id="btnFrotaAssumir" class="button button-primary" style="min-height:52px;font-size:1rem;font-weight:600;" ${state.busy || !canAssumeChosen ? 'disabled' : ''}>
              ${canAssumeChosen
                ? `${iconSvg('circle-check', 18)} FICAR DISPONÍVEL (${esc(state.selectedFrota)})`
                : iconSvg('lock', 18) + ' SELECIONE UMA FROTA DISPONÍVEL'}
            </button>
            ${chosenFrotaObj?.status === 'MANUTENCAO' ? `
              <button type="button" id="btnFrotaLiberarManutencao" class="button button-cyan" ${state.busy ? 'disabled' : ''}>
                ${iconSvg('wrench', 16)} Liberar ${esc(chosenFrotaObj.frota)} da Manutenção e Assumir
              </button>` : ''}
          </div>
        </article>`;
    } else {
      const st = STATUS_META[currentFrota.status] || STATUS_META.DISPONIVEL;
      const elapsed = formatElapsed(currentFrota.etapa_inicio);
      const tripLocked = hasOpenTrip(currentFrota);

      let stepActionBlock = '';

      if (state.showPostDeliveryChoice && currentFrota.status === 'DISPONIVEL') {
        stepActionBlock = `
          <div style="padding:14px;border-radius:12px;background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.4);margin-top:12px;">
            <strong style="display:block;font-size:.98rem;margin-bottom:4px;">${iconSvg('circle-check', 18)} Entrega Concluída em ${esc(currentFrota.local_atual)}!</strong>
            <p style="font-size:.84rem;opacity:.9;margin-bottom:12px;">Qual será seu próximo movimento agora?</p>
            <label class="field" style="margin-bottom:10px;">
              <span>Se for retornar vazio, para qual base?</span>
              ${renderLocationSelect('frotaRetornoSelect', 'frotaRetornoCustom', state.selectedRetorno || 'Tenda 10', state.customRetornoText)}
            </label>
            <div style="display:grid;gap:8px;">
              <button type="button" id="btnFrotaRetornarVazio" class="button button-cyan" style="min-height:48px;font-weight:600;" ${state.busy ? 'disabled' : ''}>
                ${iconSvg('refresh-cw', 18)} RETORNAR VAZIO PARA BASE
              </button>
              <button type="button" id="btnFrotaNovoCarregamentoAqui" class="button button-primary" style="min-height:48px;font-weight:600;" ${state.busy ? 'disabled' : ''}>
                ${iconSvg('package', 18)} INICIAR NOVO CARREGAMENTO AQUI (${esc(currentFrota.local_atual)})
              </button>
            </div>
          </div>`;
      } else if (currentFrota.status === 'DISPONIVEL') {
        if (!state.selectedLocal) state.selectedLocal = currentFrota.local_atual;
        stepActionBlock = `
          <div style="margin-top:12px;">
            <label class="field" style="margin-bottom:10px;">
              <span>Local de Carregamento (Origem)</span>
              ${renderLocationSelect('frotaOrigemSelect', 'frotaOrigemCustom', state.selectedLocal, state.customLocalText)}
            </label>
            <button type="button" id="btnFrotaIniciarCarregamento" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:600;" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('package', 20)} INICIAR CARREGAMENTO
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
        stepActionBlock = `
          <div style="margin-top:12px;">
            <label class="field" style="margin-bottom:10px;">
              <span>Destino da Entrega</span>
              ${renderLocationSelect('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino, state.customDestinoText, currentFrota.local_atual)}
            </label>
            <button type="button" id="btnFrotaSairRota" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:600;" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('truck', 20)} SAIR PARA ENTREGA (${esc(destinoLabel)})
            </button>
          </div>`;
      } else if (currentFrota.status === 'EM_ROTA') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaChegadaDescarga" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:600;" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('map-pin', 20)} CHEGADA NO DESTINO / DESCARGA (${esc(currentFrota.destino)})
            </button>
          </div>`;
      } else if (currentFrota.status === 'DESCARREGANDO') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaFinalizarEntrega" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:600;" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 20)} FINALIZAR ENTREGA (+1 NA META)
            </button>
          </div>`;
      } else if (currentFrota.status === 'RETORNANDO') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaConcluirRetorno" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:600;" ${state.busy ? 'disabled' : ''}>
              ${iconSvg('circle-check', 20)} CHEGUEI NA BASE (${esc(currentFrota.destino || 'Tenda 10')}) · FICAR DISPONÍVEL
            </button>
          </div>`;
      }

      const activeTrip = currentFrota.viagem_atual_id
        ? (state.ciclosViagens || []).find((c) => c.id_viagem === currentFrota.viagem_atual_id)
        : null;
      const activeTripOccs = activeTrip ? splitOccurrenceEntries(activeTrip.ocorrencia || activeTrip.descricao_ocorrencia) : [];

      mainActionHtml = `
        <article class="card" style="border:1px solid ${st.color};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <span style="font-size:.75rem;font-weight:600;opacity:.75;">FROTA EM OPERAÇÃO · TRAVADA PARA VOCÊ (${esc(myTurn)})</span>
              <h2 style="font-size:1.3rem;margin:2px 0;">${iconSvg('truck', 22)} ${esc(currentFrota.frota)}</h2>
            </div>
            <div style="text-align:right;">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:.78rem;font-weight:600;background:${st.bg};color:${st.color};">
                ${iconSvg(st.icon, 14)} ${st.label}
              </span>
              <div style="font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:1.15rem;font-weight:600;margin-top:4px;" data-frota-timer="${esc(currentFrota.etapa_inicio)}">${elapsed}</div>
            </div>
          </div>

          <div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.04);font-size:.88rem;">
            ${iconSvg('map-pin', 14)} Local: <strong>${esc(currentFrota.local_atual)}</strong>
            ${currentFrota.destino ? ` → ${iconSvg('target', 14)} Destino: <strong>${esc(currentFrota.destino)}</strong>` : ''}
            ${activeTripOccs.length > 0
              ? `<div style="color:var(--warning-text);margin-top:6px;font-size:.82rem;">${iconSvg('triangle-alert', 14)} <strong>Ocorrências nesta viagem (${activeTripOccs.length}):</strong><br>${activeTripOccs.map((o) => `• ${esc(o)}`).join('<br>')}</div>`
              : (currentFrota.observacao ? `<div style="color:var(--warning-text);margin-top:4px;">${iconSvg('triangle-alert', 14)} ${esc(currentFrota.observacao)}</div>` : '')}
          </div>

          ${stepActionBlock}

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px;">
            <button type="button" id="btnFrotaOpenOcorrencia" class="button" style="font-size:.8rem;padding:10px 6px;min-height:52px;">
              ${iconSvg('triangle-alert', 16)} Ocorrência${activeTripOccs.length > 0 ? ` (${activeTripOccs.length})` : ''}
            </button>
            <button type="button" id="btnFrotaOpenManutencao" class="button" style="font-size:.8rem;padding:10px 6px;min-height:52px;">
              ${iconSvg('wrench', 16)} Manutenção
            </button>
            <button type="button" id="btnFrotaOpenPassarTurno" class="button" style="font-size:.8rem;padding:10px 6px;min-height:52px;${tripLocked ? 'opacity:.55;' : ''}">
              ${iconSvg('arrow-right-left', 16)} Passar Turno
            </button>
          </div>
          ${tripLocked ? `<div style="font-size:.75rem;color:var(--warning-text);margin-top:8px;">${iconSvg('info', 14)} Finalize a viagem em curso antes de passar o turno.</div>` : ''}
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
          <div style="margin-top:10px;">
            <div style="font-size:.76rem;font-weight:600;opacity:.75;margin-bottom:6px;">${esc(ctxOcc.stageTitle)}</div>
            <div style="display:grid;gap:6px;">
              ${ctxOcc.stageItems.map((occ) => `
                <button type="button" data-pick-occ="${esc(occ)}"
                  style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedOccurrence === occ ? '#F59E0B' : 'var(--border)'};background:${state.selectedOccurrence === occ ? 'rgba(245,158,11,.18)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem;">
                  ${esc(occ)}
                </button>`).join('')}
            </div>
          </div>
        ` : ''}

        <div style="margin-top:10px;">
          <div style="font-size:.76rem;font-weight:600;opacity:.75;margin-bottom:6px;">${iconSvg('clipboard-list', 14)} Ocorrências Gerais / Operacionais</div>
          <div style="display:grid;gap:6px;">
            ${ctxOcc.generalItems.map((occ) => `
              <button type="button" data-pick-occ="${esc(occ)}"
                style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedOccurrence === occ ? '#F59E0B' : 'var(--border)'};background:${state.selectedOccurrence === occ ? 'rgba(245,158,11,.18)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem;">
                ${esc(occ)}
              </button>`).join('')}
          </div>
        </div>

        <label class="field" style="margin-top:10px;">
          <span>Detalhe adicional (opcional)</span>
          <input type="text" id="frotaCustomOccInput" placeholder="Ex.: Doca 3 ocupada / Aguardando conferente" value="${esc(state.customOccurrence)}">
        </label>

        <button type="button" id="btnConfirmOcorrencia" class="button button-primary" style="width:100%;margin-top:12px;min-height:52px;" ${state.busy ? 'disabled' : ''}>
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
        <p class="card-sub" style="margin-top:4px;">Ao confirmar, a frota será destravada para o próximo motorista assumir.</p>
        <div class="field-grid" style="margin-top:10px;">
          <label class="field">
            <span>Local onde estacionou</span>
            ${renderLocationSelect('frotaHandoverLocal', 'frotaHandoverLocalCustom', state.handoverLocal || currentFrota.local_atual, state.customHandoverLocalText)}
          </label>
          <label class="field">
            <span>Condição da Frota</span>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
              ${HANDOVER_CONDITIONS.map((cond) => `
                <button type="button" data-pick-cond="${esc(cond.id)}"
                  style="min-height:48px;padding:8px 6px;border-radius:10px;font-size:.78rem;font-weight:600;border:1px solid ${state.handoverCondition === cond.id ? 'var(--byd-blue)' : 'var(--border)'};background:${state.handoverCondition === cond.id ? 'var(--byd-blue-soft)' : 'transparent'};color:inherit;cursor:pointer;">
                  ${iconSvg(cond.icon, 16)} ${esc(cond.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Material / Carga na Frota</span>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">
              ${HANDOVER_CARGO_TYPES.map((cargo) => `
                <button type="button" data-pick-cargo="${esc(cargo.id)}"
                  style="min-height:48px;padding:8px 4px;border-radius:10px;font-size:.76rem;font-weight:600;border:1px solid ${state.handoverCargo === cargo.id ? 'var(--byd-blue)' : 'var(--border)'};background:${state.handoverCargo === cargo.id ? 'var(--byd-blue-soft)' : 'transparent'};color:inherit;cursor:pointer;">
                  ${iconSvg(cargo.icon, 16)} ${esc(cargo.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Ponto de Referência (Doca / Carregador / Setor)</span>
            <input type="text" id="frotaHandoverRef" placeholder="Ex.: Doca 2 / Próximo ao carregador" value="${esc(state.pontoRef)}">
          </label>
        </div>
        <button type="button" id="btnConfirmPassarTurno" class="button button-primary" style="width:100%;margin-top:12px;min-height:52px;" ${state.busy ? 'disabled' : ''}>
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
        <div class="field-grid" style="margin-top:10px;">
          <label class="field">
            <span>Local onde a frota ficou parada</span>
            ${renderLocationSelect('frotaMaintLocal', 'frotaMaintLocalCustom', state.maintLocal || currentFrota.local_atual, state.customMaintLocalText)}
          </label>
          <label class="field">
            <span>Motivo da parada</span>
            <input type="text" id="frotaMaintReason" value="${esc(state.maintenanceReason)}">
          </label>
        </div>
        <button type="button" id="btnConfirmManutencao" class="button button-danger" style="width:100%;margin-top:12px;min-height:52px;" ${state.busy ? 'disabled' : ''}>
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
            ${myStats.concluidas} de ${myMeta} concluídas${myStats.emCurso > 0 ? ` (+${myStats.emCurso} em curso)` : ''}
          </span>
        </div>
        <div class="pending-track" style="margin:10px 0;"><span style="width:${pctMeta}%"></span></div>
        <div style="display:flex;justify-content:space-between;font-size:.84rem;opacity:.9;flex-wrap:wrap;gap:6px;">
          <span>Ranking: <strong>${myRankPos > 0 ? `${myRankPos}º lugar` : '--'}</strong></span>
          <span>Média: <strong>${myStats.avgTotal !== null ? `${myStats.avgTotal} min` : '--'}</strong></span>
          <span>Ocorrências: <strong>${myStats.ocorrencias || 0}</strong></span>
        </div>`
    ) + foldHtml(
      'driver-ranking',
      `${iconSvg('trophy', 18)} Ranking do Turno (${esc(myTurn)})`,
      `${stats.ranking.length} motorista(s)${myRankPos > 0 ? ` · você em ${myRankPos}º` : ''}`,
      `
        <div class="card-header">
          <span style="font-size:.78rem;opacity:.75;">Meta: ${myMeta} viagens</span>
        </div>
        <div style="display:grid;gap:8px;margin-top:10px;">
          ${stats.ranking.length ? stats.ranking.map((r, idx) => {
            const medal = `#${idx + 1}`;
            const isMe = r.motorista === myName;
            const rowMeta = r.meta || myMeta;
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;background:${isMe ? 'var(--byd-blue-soft)' : 'rgba(255,255,255,.03)'};border:1px solid ${isMe ? 'var(--byd-blue)' : 'var(--border)'};">
                <div>
                  <strong>${medal} ${esc(r.motorista)}</strong>
                  <div style="font-size:.76rem;opacity:.78;">
                    ${r.avgTotal !== null ? `Média: ${r.avgTotal} min` : 'Sem ciclo fechado'}
                    ${r.emCurso > 0 ? ` · ${iconSvg('package', 12)} ${r.emCurso} em curso` : ''}
                    ${r.ocorrencias > 0 ? ` · ${iconSvg('triangle-alert', 12)} ${r.ocorrencias}` : ''}
                  </div>
                </div>
                <div style="text-align:right;">
                  <strong style="font-size:1rem;">${r.concluidas}/${rowMeta}</strong>
                  <div style="font-size:.72rem;color:${r.concluidas >= rowMeta ? '#22C55E' : '#94A3B8'};">
                    ${r.concluidas >= rowMeta ? 'META BATIDA' : 'EM ANDAMENTO'}
                  </div>
                </div>
              </div>`;
          }).join('') : '<div class="empty-state"><strong class="empty-state-title">Nenhum motorista</strong><p class="empty-state-text">Nenhum motorista cadastrado para este turno.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="goto-settings">Ir para Cadastros</button></div>'}
        </div>`
    );

    container.innerHTML = mainActionHtml + occurrenceModalHtml + handoverModalHtml + maintenanceModalHtml + progressAndRankingHtml;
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

    document.getElementById('btnFrotaIniciarCarregamento')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DISPONIVEL') return;
      const s = state.session;
      const origem = resolveLocationValue('frotaOrigemSelect', 'frotaOrigemCustom', currentFrota.local_atual);
      state.selectedLocal = origem;
      state.customLocalText = '';
      state.showPostDeliveryChoice = false;
      runAction({
        action: 'iniciar_carregamento_frota',
        id_viagem: `VG-${Date.now()}`,
        data_ref: operationalDateStr(myTurn),
        frota: currentFrota.frota,
        origem,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Carregamento iniciado! Viagem aberta no painel.');
    });

    document.getElementById('frotaDestinoSelect')?.addEventListener('change', (e) => {
      state.selectedDestino = e.target.value;
      render();
    });
    document.getElementById('frotaDestinoCustom')?.addEventListener('input', (e) => {
      state.customDestinoText = e.target.value;
    });

    document.getElementById('btnFrotaSairRota')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'CARREGANDO') return;
      const s = state.session;
      const destino = resolveLocationValue('frotaDestinoSelect', 'frotaDestinoCustom', state.selectedDestino);
      state.selectedDestino = destino;
      state.customDestinoText = '';
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'SAIDA_ROTA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        origem: currentFrota.local_atual,
        destino,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, `Em rota para ${destino}!`);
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

    document.getElementById('btnFrotaFinalizarEntrega')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DESCARREGANDO') return;
      const s = state.session;
      state.lastCompletedTripId = currentFrota.viagem_atual_id;
      state.lastDeliveryLocation = currentFrota.local_atual;
      state.selectedLocal = currentFrota.local_atual;
      state.showPostDeliveryChoice = true;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'FINALIZAR_ENTREGA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        destino: currentFrota.local_atual,
        local_atual: currentFrota.local_atual,
        retorno_para: '',
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, 'Entrega contabilizada na meta e no ranking!');
    });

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

    document.getElementById('btnFrotaNovoCarregamentoAqui')?.addEventListener('click', () => {
      if (!currentFrota || currentFrota.status !== 'DISPONIVEL' || !state.showPostDeliveryChoice) return;
      const s = state.session;
      state.selectedLocal = currentFrota.local_atual;
      state.showPostDeliveryChoice = false;
      runAction({
        action: 'iniciar_carregamento_frota',
        id_viagem: `VG-${Date.now()}`,
        data_ref: operationalDateStr(myTurn),
        frota: currentFrota.frota,
        origem: currentFrota.local_atual,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: myTurn
      }, `Novo carregamento iniciado em ${currentFrota.local_atual}!`);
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
      if (hasOpenTrip(currentFrota)) {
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
      if (hasOpenTrip(currentFrota)) {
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
      const mediaTxt = myStats?.avgTotal !== null ? ` · Média ${myStats.avgTotal}m` : '';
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

    // Ordenação: Frotas em ciclo ativo (do maior tempo para o menor) -> Disponíveis/Carregando -> Aguardando/Manutenção
    const fleetCards = frotas.map((f) => ({
      frotaObj: f,
      cycle: analyzeActiveFleetCycle(f)
    })).sort((a, b) => {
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

    const emOperacao = frotas.filter((f) => ['DISPONIVEL', 'CARREGANDO', 'EM_ROTA', 'DESCARREGANDO'].includes(f.status)).length;
    const retornando = frotas.filter((f) => f.status === 'RETORNANDO').length;
    const aguardandoTurno = frotas.filter((f) => f.status === 'AGUARDANDO_TURNO').length;
    const emManutencao = frotas.filter((f) => f.status === 'MANUTENCAO').length;

    const shiftScopeLabel = (lock.isLocked && lock.lockedTurn)
      ? `${lock.lockedTurn} (Turno Vinculado)`
      : (effectiveManageShift === 'ALL' ? 'Todos os Turnos' : effectiveManageShift);

    // B3 (P2): faixa "Atenção agora" no topo da tela de Frotas.
    if (canSeeAttentionStrip()) {
      const attHost = ensureAttentionStripHost();
      if (attHost) updateAttentionStripHost(attHost, fleetAttentionFromCards(fleetCards), shiftScopeLabel);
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

    const alertBannerHtml = criticalFrotas.length ? `
      <article class="card" style="border:2px solid #EF4444;background:rgba(220,38,38,.14);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
          <div>
            <strong style="color:var(--danger-text);font-size:.98rem;">${iconSvg('siren', 18)} ALERTA DE GARGALO (${criticalFrotas.length} FROTA(S) ≥ ${CYCLE_SLA_LIMIT_MIN} MIN)</strong>
            <div style="font-size:.84rem;margin-top:6px;display:grid;gap:4px;">
              ${criticalFrotas.map((r) => `
                <div>
- <strong>${esc(r.frotaObj.frota)}</strong> (${esc(r.frotaObj.motorista_atual || 'Motorista')}):
                  <strong>${r.cycle.totalMin} min</strong> (Saída ${r.cycle.transitoMin}m + Desc. ${r.cycle.descargaMin}m + Ret. ${r.cycle.retornoMin}m) — Maior retenção: <strong>${esc(r.cycle.bottleneckStage)}</strong>.
                </div>
              `).join('')}
            </div>
          </div>
          <button type="button" id="btnTestarBeepFrota" class="button button-danger" style="font-size:.78rem;">
            ${iconSvg(state.soundEnabled ? 'bell' : 'bell-off', 16)} ${state.soundEnabled ? 'Som Ativo' : 'Som Silenciado'}
          </button>
        </div>
      </article>` : '';

    const delayModalHtml = (state.delayModalTarget && !isReadOnlyCoordinator()) ? `
      <article class="card" style="border:2px solid #EF4444;background:var(--surface);">
        <div class="card-header">
          <div>
            <h3 class="card-title">${iconSvg('siren', 18)} Cobrar & Justificar — ${esc(state.delayModalTarget.frota)}</h3>
            <p class="card-sub">
              Motorista: <strong>${esc(state.delayModalTarget.motorista)}</strong> ·
              Total: <strong>${state.delayModalTarget.totalMin} min</strong>
              (Saída ${state.delayModalTarget.transitoMin}m + Desc. ${state.delayModalTarget.descargaMin}m + Ret. ${state.delayModalTarget.retornoMin}m)
            </p>
          </div>
          <button type="button" id="btnCloseDelayModal" class="button">Fechar</button>
        </div>

        <div style="display:grid;gap:6px;margin-top:12px;">
          ${DELAY_REASONS.map((reason) => `
            <button type="button" data-pick-delay-reason="${esc(reason)}"
              style="text-align:left;padding:10px 12px;border-radius:10px;border:1px solid ${state.selectedDelayReason === reason ? '#EF4444' : 'var(--border)'};background:${state.selectedDelayReason === reason ? 'rgba(239,68,68,.16)' : 'transparent'};color:inherit;cursor:pointer;font-size:.86rem;">
              ${esc(reason)}
            </button>`).join('')}
        </div>

        <label class="field" style="margin-top:10px;">
          <span>Detalhe / Justificativa informada pelo motorista</span>
          <input type="text" id="frotaCustomDelayInput" placeholder="Ex.: Linha parada aguardando empilhadeira / Fila com 3 carretas" value="${esc(state.customDelayReason)}">
        </label>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;">
          <button type="button" id="btnCopyDelayCharge" class="button button-cyan">
            ${iconSvg('copy', 16)} Copiar Cobrança
          </button>
          <button type="button" id="btnSaveDelayReason" class="button button-danger" ${state.busy ? 'disabled' : ''}>
            ${iconSvg('check', 16)} Salvar Motivo
          </button>
        </div>
      </article>` : '';

    container.innerHTML = `
      ${alertBannerHtml}
      ${delayModalHtml}

      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${iconSvg('truck', 18)} Controle de Frotas & Radar de Gargalos · ${esc(shiftScopeLabel)}</h2>
            <p class="card-sub">Monitoramento mobile da soma: <strong>1. Saída + 2. Descarga + 3. Retorno</strong> (Limite: ${CYCLE_SLA_LIMIT_MIN}m).</p>
          </div>
          <button type="button" id="btnToggleFrotaSound" class="button ${state.soundEnabled ? 'button-cyan' : 'button-ghost'}" style="font-size:.78rem;">
            ${iconSvg(state.soundEnabled ? 'bell' : 'bell-off', 16)} ${state.soundEnabled ? 'Som: ON' : 'Som: OFF'}
          </button>
        </div>
        <div class="field-grid frota-filter-grid" style="margin-top:12px;">
          <label class="field">
            <span>Data Operacional</span>
            <input type="date" id="frotaManageDate" value="${esc(state.manageDate)}">
          </label>
          <label class="field">
            <span>Turno${lock.isLocked ? ' (Travado)' : ''}</span>
            <select id="frotaManageShift" ${lock.isLocked ? 'disabled' : ''}>
              ${shiftSelectOptionsHtml}
            </select>
          </label>
        </div>
      </article>

      <details class="card cockpit-fold" data-fold-id="gestao-metas"${state.openFolds.has('gestao-metas') ? ' open' : ''}${isReadOnlyCoordinator() ? ' hidden style="display:none"' : ''}>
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
                <input type="number" id="frotaMetaInput" class="control" min="1" max="30" value="${getMetaForShift(metaLabelTurn)}">
                <button type="button" id="btnSalvarMetaFrota" class="button button-primary">Salvar</button>
              </div>
            </label>
            <label class="field">
              <span>Meta do Dia · ${esc(metaLabelTurn)}</span>
              <div class="meta-edit-row">
                <input type="number" id="frotaMetaDiaInput" class="control" min="1" max="300" value="${getMetaDiaForShift(metaLabelTurn)}">
                <button type="button" id="btnSalvarMetaDiaFrota" class="button button-primary">Salvar</button>
              </div>
            </label>
          </div>
        </div>
      </details>

      <div class="kpi-grid">
        <article class="kpi-card kpi-hero" style="border-top-color:${criticalFrotas.length ? '#EF4444' : '#22C55E'};">
          <div class="kpi-label">Gargalos Ativos</div>
          <div class="kpi-value" style="color:${criticalFrotas.length ? 'var(--danger-text)' : 'var(--success-text)'};">${criticalFrotas.length}</div>
          <div class="kpi-sub"><span class="status-dot dot-warn"></span> ${warnFrotas.length} atenção · <span class="status-dot dot-ok"></span> ${okActiveFrotas.length} no prazo</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Ciclo Médio</div>
          <div class="kpi-value">${stats.avgCycleMin} min</div>
          <div class="kpi-sub">Saída: ${stats.avgTransitMin}m · Desc: ${stats.avgUnloadMin}m · Ret: ${stats.avgReturnMin}m</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Viagens & Frotas (${frotas.length})</div>
          <div class="kpi-value">${stats.completedCount} feitas · ${stats.inProgressCount} em curso</div>
          <div class="kpi-sub">${iconSvg('truck', 12)} ${emOperacao} ativas · ${iconSvg('refresh-cw', 12)} ${retornando} ret. · ${iconSvg('hourglass', 12)} ${aguardandoTurno} livres · ${iconSvg('wrench', 12)} ${emManutencao} manut.</div>
        </article>
      </div>

      <article class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">${iconSvg('map-pin', 18)} Radar de Frotas no Pátio & Ciclos (Tempo Real)</h3>
            <p class="card-sub">Visualização frota por frota com horários, localização, ponto de referência e soma das 3 etapas.</p>
          </div>
        </div>

        <div id="fleetCardsGrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:12px;margin-top:12px;">
          ${fleetCards.length ? fleetCards.map(({ frotaObj: f, cycle }) => {
            const st = STATUS_META[f.status] || STATUS_META.AGUARDANDO_TURNO;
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
                ? `<span class="sla-pill" style="padding:3px 8px;border-radius:999px;font-size:.72rem;font-weight:600;background:var(--danger-soft);color:var(--danger-text);"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ATRASADO +${cycle.totalMin - CYCLE_SLA_LIMIT_MIN}m</span>`
                : (cycle.severity === 'WARN'
                  ? `<span class="sla-pill" style="padding:3px 8px;border-radius:999px;font-size:.72rem;font-weight:600;background:var(--warning-soft);color:var(--warning-text);"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ATENÇÃO (${cycle.totalMin}m)</span>`
                  : `<span class="sla-pill" style="padding:3px 8px;border-radius:999px;font-size:.72rem;font-weight:600;background:var(--success-soft);color:var(--success-text);"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> NO PRAZO</span>`))
              : '';

            // Bloco visual dos 3 tempos (quando a frota está em ciclo de entrega/retorno)
            const threeStagesBlockHtml = cycle.isTrackedCycle ? `
              <div style="margin-top:10px;padding:10px;border-radius:10px;background:rgba(0,0,0,.22);border:1px solid var(--border);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px;">
                  <span style="font-size:.74rem;font-weight:600;text-transform:uppercase;opacity:.85;">Ciclo Total (Meta ≤ ${CYCLE_SLA_LIMIT_MIN}m)</span>
                  <div class="sla-ring sla-ring-${cycle.severity.toLowerCase()}" data-sla-ring="${esc(f.etapa_inicio)}" data-sla-offset="${cycle.priorSec}">
                    <svg class="sla-ring-svg" viewBox="0 0 104 104" aria-hidden="true">
                      <circle class="sla-ring-track" cx="52" cy="52" r="46"></circle>
                      <circle class="sla-ring-progress" cx="52" cy="52" r="46" stroke-dasharray="289.03" stroke-dashoffset="${slaRingOffset(cycle.pctSla)}"></circle>
                    </svg>
                    <strong class="sla-ring-time" data-frota-timer="${esc(f.etapa_inicio)}" data-frota-offset="${cycle.priorSec}">${formatSecondsMMSS(cycle.totalSec)}</strong>
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;text-align:center;">
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'EM_ROTA' ? '#F59E0B' : 'var(--border)'};">
                    <div style="font-size:.66rem;opacity:.75;font-weight:600;">1. SAÍDA</div>
                    <strong style="font-size:.88rem;">${cycle.transitoMin} min</strong>
                    <div class="pending-track" style="height:5px;margin-top:5px;"><span style="width:${Math.min(100, Math.round((cycle.transitoMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:#F59E0B;"></span></div>
                  </div>
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'DESCARREGANDO' ? '#A855F7' : 'var(--border)'};">
                    <div style="font-size:.66rem;opacity:.75;font-weight:600;">2. DESCARGA</div>
                    <strong style="font-size:.88rem;color:${cycle.descargaMin >= 25 ? 'var(--danger-text)' : 'inherit'};">${cycle.descargaMin} min</strong>
                    <div class="pending-track" style="height:5px;margin-top:5px;"><span style="width:${Math.min(100, Math.round((cycle.descargaMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:#A855F7;"></span></div>
                  </div>
                  <div style="padding:6px 4px;border-radius:8px;background:var(--surface);border:1px solid ${f.status === 'RETORNANDO' ? '#2DD4BF' : 'var(--border)'};">
                    <div style="font-size:.66rem;opacity:.75;font-weight:600;">3. RETORNO</div>
                    <strong style="font-size:.88rem;">${cycle.retornoMin} min</strong>
                    <div class="pending-track" style="height:5px;margin-top:5px;"><span style="width:${Math.min(100, Math.round((cycle.retornoMin / CYCLE_SLA_LIMIT_MIN) * 100))}%;background:#2DD4BF;"></span></div>
                  </div>
                </div>

                <div style="display:flex;justify-content:space-between;font-size:.74rem;opacity:.82;margin-top:7px;">
                  <span>${tripStartAt ? `Saída: <strong>${tripStartAt}</strong>` : ''}</span>
                  <span>Etapa atual: <strong data-frota-timer="${esc(f.etapa_inicio)}">${formatElapsed(f.etapa_inicio)}</strong></span>
                </div>
              </div>` : `
              <div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:.8rem;">
                ${isWaiting
                  ? `<span>${startedAt ? `🅿️ Estacionada às <strong>${startedAt}</strong>` : '⏳ Aguardando início de turno'}</span>`
                  : `<span>⏱️ Na etapa desde <strong>${startedAt || '--:--'}</strong></span>
                     <strong style="font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:.95rem;" data-frota-timer="${esc(f.etapa_inicio)}">${formatElapsed(f.etapa_inicio)}</strong>`}
              </div>`;

            const canCharge = !isReadOnlyCoordinator() && cycle.isTrackedCycle && (cycle.severity === 'CRITICAL' || cycle.severity === 'WARN');

            return `
              <div style="padding:14px;border-radius:14px;border:2px solid ${cardBorder};background:${cardBg};display:flex;flex-direction:column;justify-content:space-between;gap:8px;box-shadow:var(--shadow-card);">
                <!-- Cabeçalho do Card: Frota + Status -->
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong style="font-size:1.12rem;letter-spacing:-0.01em;">${iconSvg('truck', 18)} ${esc(f.frota)}</strong>
                    <span style="padding:4px 9px;border-radius:999px;font-size:.74rem;font-weight:600;background:${st.bg};color:${st.color};">
                      ${iconSvg(st.icon, 14)} ${st.label}
                    </span>
                  </div>

                  ${slaPillHtml ? `<div style="margin-top:6px;">${slaPillHtml}</div>` : ''}

                  <!-- Motorista / Último Turno -->
                  <div style="font-size:.86rem;margin-top:8px;">
                    ${f.motorista_atual
                      ? `${iconSvg('hard-hat', 14)} <strong>${esc(f.motorista_atual)}</strong> <span style="opacity:.78;">(${esc(f.turno_atual)})</span>`
                      : `⏳ <em>Livre no pátio</em>${f.ultimo_motorista ? ` · Último: <strong>${esc(f.ultimo_motorista)}</strong> (${esc(f.ultimo_turno || '')})` : ''}`}
                  </div>

                  <!-- Localização, Destino e Ponto de Referência -->
                  <div style="font-size:.85rem;margin-top:5px;line-height:1.4;">
                    ${iconSvg('map-pin', 14)} Local: <strong>${esc(f.local_atual)}</strong>
                    ${f.destino ? `<br>${iconSvg('target', 14)} Destino: <strong>${esc(f.destino)}</strong>` : ''}
                    ${f.ponto_referencia ? `<br>${iconSvg('tag', 14)} Ref.: <em>${esc(f.ponto_referencia)}</em>` : ''}
                  </div>

                  <!-- Ocorrências / Observações -->
                  ${cycle.occurrences.length > 0
                    ? `<div style="margin-top:7px;padding:7px 9px;border-radius:8px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.35);font-size:.78rem;color:var(--warning-text);">
                        ${iconSvg('triangle-alert', 14)} ${esc(cycle.occurrences[cycle.occurrences.length - 1])}
                      </div>`
                    : (f.observacao ? `<div style="margin-top:7px;font-size:.78rem;color:var(--warning-text);">${iconSvg('triangle-alert', 14)} ${esc(f.observacao)}</div>` : '')}

                  <!-- Bloco de Tempos (3 Etapas ou Tempo Parado) -->
                  ${threeStagesBlockHtml}
                </div>

                <!-- Botões de Ação Mobile -->
                <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap;">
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
                      class="button button-danger" style="flex:1;min-height:40px;font-size:.8rem;">
                      ${iconSvg('siren', 16)} Cobrar Atraso
                    </button>` : ''}
                  ${isReadOnlyCoordinator() ? '' : isMaint ? `
                    <button type="button" data-liberar-frota="${esc(f.frota)}" class="button button-cyan" style="flex:1;min-height:40px;font-size:.8rem;">
                      ${iconSvg('wrench', 16)} Liberar Frota
                    </button>` : (!isWaiting ? `
                    <button type="button" data-forcar-passagem="${esc(f.frota)}" data-frota-local="${esc(f.local_atual)}" class="button button-ghost" style="flex:1;min-height:40px;font-size:.78rem;" title="Destravar frota caso o motorista tenha esquecido a passagem de turno">
                      ${iconSvg('lock-open', 16)} Encerrar Turno
                    </button>` : '')}
                </div>
              </div>`;
          }).join('') : `<div class="empty-state"><strong class="empty-state-title">Nenhuma frota</strong><p class="empty-state-text">Nenhuma frota cadastrada para este turno em Cadastros.</p>${isReadOnlyCoordinator() ? '' : '<button type="button" class="button button-cyan empty-state-action" data-empty-action="goto-settings">Ir para Cadastros</button>'}</div>`}
        </div>
      </article>

      <details class="card cockpit-fold" data-fold-id="gestao-atrasadas"${state.openFolds.has('gestao-atrasadas') ? ' open' : ''} style="border:1px solid rgba(239,68,68,.45);">
        <summary>
          <span class="cockpit-fold-title">${iconSvg('siren', 18)} Viagens Encerradas Acima de ${CYCLE_SLA_LIMIT_MIN} min</span>
          <span class="cockpit-fold-summary${stats.delayedTrips.length ? ' fold-summary-danger' : ''}">${stats.delayedTrips.length} viagem(ns)</span>
          ${FOLD_CHEVRON}
        </summary>
        <div class="cockpit-fold-body">
          <p class="card-sub">Histórico de gargalos e motivos cobrados no turno.</p>
          <div style="display:grid;gap:8px;margin-top:10px;">
            ${stats.delayedTrips.length ? '' : '<div class="empty-state"><strong class="empty-state-title">Nenhuma viagem acima do SLA</strong><p class="empty-state-text">Todas as viagens encerradas dentro do limite neste filtro.</p></div>'}
            ${stats.delayedTrips.slice().reverse().map((dt) => `
              <div style="padding:11px 12px;border-radius:12px;border:1px solid rgba(239,68,68,.38);background:rgba(239,68,68,.07);font-size:.84rem;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong>${iconSvg('truck', 14)} ${esc(dt.frota)} · ${iconSvg('hard-hat', 14)} ${esc(dt.motorista)}</strong>
                  <span class="status-tag void">Total: ${dt.total} min</span>
                </div>
                <div style="font-size:.78rem;opacity:.88;margin-top:4px;">
                  Rota: <strong>${esc(dt.rota)}</strong> · Etapas: Saída <strong>${dt.transito}m</strong> + Desc. <strong>${dt.descarga}m</strong> + Ret. <strong>${dt.retorno}m</strong>
                </div>
                <div style="font-size:.78rem;color:var(--danger-text);margin-top:3px;">
                  Gargalo principal: <strong>${esc(dt.maiorEtapa)}</strong>
                </div>
                <div style="font-size:.8rem;margin-top:4px;color:var(--warning-text);">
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
        <div class="table-wrap" style="margin-top:10px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Pos.</th>
                <th>Motorista</th>
                <th>Viagens</th>
                <th>Carreg.</th>
                <th>1. Saída</th>
                <th>2. Descarga</th>
                <th>3. Retorno</th>
                <th>Ciclo (3 Etapas)</th>
                <th>Atrasos ≥50m</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${stats.ranking.length ? stats.ranking.map((r, i) => {
                const rowMeta = r.meta || stats.meta;
                return `
                <tr>
                  <td><strong>${i + 1}º</strong></td>
                  <td><strong>${esc(r.motorista)}</strong></td>
                  <td><strong>${r.concluidas}/${rowMeta}</strong>${r.emCurso > 0 ? ` <small>(+${r.emCurso} em curso)</small>` : ''}</td>
                  <td>${r.avgCarreg !== null ? `${r.avgCarreg} min` : '--'}</td>
                  <td>${r.avgTransito !== null ? `${r.avgTransito} min` : '--'}</td>
                  <td>${r.avgDescarga !== null ? `${r.avgDescarga} min` : '--'}</td>
                  <td>${r.avgRetorno !== null ? `${r.avgRetorno} min` : '--'}</td>
                  <td><strong>${r.avgTotal !== null ? `${r.avgTotal} min` : '--'}</strong></td>
                  <td>${r.atrasos50 > 0 ? `<span style="color:var(--danger-text);font-weight:600;">${iconSvg('siren', 12)} ${r.atrasos50}</span>` : '0'}</td>
                  <td>
                    <span class="status-tag ${r.concluidas >= rowMeta ? 'ok' : ''}">
                      ${r.concluidas >= rowMeta ? 'META BATIDA' : (r.concluidas > 0 || r.emCurso > 0 ? 'EM ANDAMENTO' : 'AGUARDANDO')}
                    </span>
                  </td>
                </tr>`;
              }).join('') : '<tr><td colspan="10"><div class="empty-state"><strong class="empty-state-title">Sem motoristas</strong><p class="empty-state-text">Sem motoristas cadastrados neste filtro.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div></td></tr>'}
            </tbody>
          </table>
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
        <div style="display:grid;gap:8px;margin-top:10px;">
          ${stats.occurrenceLogs.length ? stats.occurrenceLogs.slice().reverse().map((log) => `
            <div style="padding:10px 12px;border-radius:10px;border:1px solid rgba(245,158,11,.35);background:rgba(245,158,11,.06);font-size:.84rem;">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong>${iconSvg('truck', 14)} ${esc(log.frota)} · ${iconSvg('hard-hat', 14)} ${esc(log.motorista)}</strong>
                <span style="opacity:.78;font-size:.76rem;">${esc(log.turno)} · ${esc(log.rota)}</span>
              </div>
              <div style="margin-top:4px;color:var(--warning-text);">${esc(log.texto)}</div>
            </div>`).join('') : '<div class="empty-state"><strong class="empty-state-title">Nenhuma ocorrência</strong><p class="empty-state-text">Nenhuma ocorrência registrada neste turno/data.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>'}
        </div>
        </div>
      </details>`;

    bindManagementEvents(metaLabelTurn);
  }

  function bindManagementEvents(metaLabelTurn) {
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
    document.getElementById('btnSalvarMetaFrota')?.addEventListener('click', () => {
      const val = Number(document.getElementById('frotaMetaInput')?.value) || 6;
      runAction({
        action: 'salvar_config_frota',
        turno: targetShift,
        meta_viagens_turno: val
      });
    });
    document.getElementById('btnSalvarMetaDiaFrota')?.addEventListener('click', () => {
      const val = Number(document.getElementById('frotaMetaDiaInput')?.value) || 56;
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
        `⏱️ Tempo acumulado: *${t.totalMin} min* (Limite: ${CYCLE_SLA_LIMIT_MIN} min)`,
        `📊 Etapas: Saída ${t.transitoMin}m | Espera/Descarga ${t.descargaMin}m | Retorno ${t.retornoMin}m`,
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
      const newEntry = `[${timeTag || '--:--'} · COBRANÇA ${t.totalMin}m] ${baseText}`;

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
        runAction({
          action: 'passar_turno_frota',
          frota,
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

  function updateFromSnapshot(snapshot = {}) {
    state.session = normalizeSessionTurn(DB.getSession());
    if (!state.session) return;
    const lock = getLockedShiftInfo(state.session);
    if (lock.isLocked && lock.lockedTurn) {
      state.manageShift = lock.lockedTurn;
    }
    if (Array.isArray(snapshot.Cadastro_Recursos_Turno)) state.resources = snapshot.Cadastro_Recursos_Turno;
    if (Array.isArray(snapshot.Frotas_Patio)) state.frotasPatio = snapshot.Frotas_Patio;
    if (Array.isArray(snapshot.Ciclos_Viagens)) state.ciclosViagens = snapshot.Ciclos_Viagens;
    if (snapshot.Config_Frota) state.configFrota = snapshot.Config_Frota;
    render();
  }

  function init(session, snapshot = {}) {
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

  return { init, updateFromSnapshot, render, getFleetAttention: computeFleetAttention, getMetaForShift, getMetaDiaForShift, computeShiftStats };
})();

window.Frota = Frota;