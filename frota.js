const Frota = (() => {
  'use strict';

  const DEFAULT_LOCATIONS = ['Tenda 1', 'Tenda 10', 'Fábrica 1', 'Fábrica 8', 'Fábrica 14'];
  const CUSTOM_LOCAL_VALUE = '__OUTRO_LOCAL__';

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
    { id: '🔋 Bateria OK', label: '🔋 Bateria OK' },
    { id: '🔌 Em Carga', label: '🔌 Em Carga' },
    { id: '⚠️ Avaria / Obs.', label: '⚠️ Avaria / Obs.' }
  ];

  const HANDOVER_CARGO_TYPES = [
    { id: 'Vazia', label: 'Vazia' },
    { id: 'Caixaria', label: '📦 Caixaria' },
    { id: 'Aramados', label: '🔲 Aramados' },
    { id: 'Resíduo', label: '♻️ Resíduo' }
  ];

  const STATUS_META = {
    AGUARDANDO_TURNO: { label: 'AGUARDANDO TURNO', icon: '⏳', color: '#94A3B8', bg: 'rgba(148,163,184,.16)' },
    DISPONIVEL: { label: 'DISPONÍVEL', icon: '🟢', color: '#22C55E', bg: 'rgba(34,197,94,.16)' },
    CARREGANDO: { label: 'CARREGANDO', icon: '📦', color: '#38BDF8', bg: 'rgba(56,189,248,.16)' },
    EM_ROTA: { label: 'EM ROTA', icon: '🚛', color: '#F59E0B', bg: 'rgba(245,158,11,.16)' },
    DESCARREGANDO: { label: 'DESCARREGANDO', icon: '📍', color: '#A855F7', bg: 'rgba(168,85,247,.16)' },
    RETORNANDO: { label: 'RETORNANDO', icon: '🔄', color: '#2DD4BF', bg: 'rgba(45,212,191,.16)' },
    MANUTENCAO: { label: 'MANUTENÇÃO', icon: '🔧', color: '#EF4444', bg: 'rgba(239,68,68,.18)' }
  };

  let state = {
    session: null,
    resources: [],
    frotasPatio: [],
    ciclosViagens: [],
    configFrota: { meta_viagens_turno: 6, 'Turno A': 6, 'Turno B': 6, 'Turno C': 6 },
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
    manageShift: '',
    busy: false
  };

  let tickerId = null;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));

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

  function getMetaForShift(shiftValue) {
    const cfg = state.configFrota || {};
    const fallback = Number(cfg.meta_viagens_turno) || 6;
    const normalized = normTurn(shiftValue);
    if (normalized !== 'ALL' && Number(cfg[normalized]) > 0) {
      return Number(cfg[normalized]);
    }
    return fallback;
  }

  // Data operacional: para o Turno C (23:15 até 09:00, cobrindo hora extra aos sábados),
  // horários entre 00:00 e 09:00 pertencem ao dia em que o turno iniciou (dia anterior).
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
      stageTitle = '📦 Etapa: Carregamento';
      stageItems = OCCURRENCES_BY_STAGE.CARREGANDO;
    } else if (status === 'EM_ROTA' || status === 'DESCARREGANDO') {
      stageTitle = '🚛 Etapa: Rota / Descarga';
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

  // Lista dinâmica de locais: padrão + cadastrados em Recursos (Tipo LOCAL) + usados no pátio/viagens
  function getAvailableLocations(extraLocals = []) {
    const seen = new Map();
    const addLoc = (val) => {
      const clean = String(val || '').trim();
      if (!clean || clean === CUSTOM_LOCAL_VALUE) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };

    DEFAULT_LOCATIONS.forEach(addLoc);
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() === 'LOCAL' && String(r.Ativo || 'SIM').toUpperCase() === 'SIM') {
        addLoc(r.Nome);
      }
    });
    (state.frotasPatio || []).forEach((fp) => {
      addLoc(fp.local_atual);
      addLoc(fp.destino);
    });
    (state.ciclosViagens || []).slice(-60).forEach((c) => {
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

  function formatElapsed(isoStart) {
    const ms = Date.now() - new Date(isoStart || '').getTime();
    if (Number.isNaN(ms) || ms < 0) return '00:00';
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  function elapsedMinutes(isoStart) {
    const ms = Date.now() - new Date(isoStart || '').getTime();
    return Number.isNaN(ms) || ms < 0 ? 0 : Math.floor(ms / 60000);
  }

  function toast(msg, duration = 3800) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    setTimeout(() => el.classList.remove('visible'), duration);
  }

  function startTicker() {
    if (tickerId) return;
    tickerId = setInterval(() => {
      document.querySelectorAll('[data-frota-timer]').forEach((node) => {
        const start = node.getAttribute('data-frota-timer');
        if (start) node.textContent = formatElapsed(start);
      });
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
    state.showPostDeliveryChoice = false;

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
    const map = new Map();
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'FROTA') return;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const rTurn = normTurn(r.Turno_Vinculado);
      if (shiftFilter !== 'ALL' && rTurn !== 'ALL' && rTurn !== shiftFilter) return;
      const code = String(r.Nome || '').trim().toUpperCase();
      if (code && !map.has(code)) {
        map.set(code, { frota: code, turno_cadastro: rTurn === 'ALL' ? '' : rTurn });
      }
    });

    (state.frotasPatio || []).forEach((fp) => {
      const code = String(fp.frota || '').trim().toUpperCase();
      if (!code) return;
      if (!map.has(code)) {
        map.set(code, { frota: code, turno_cadastro: '' });
      }
    });

    return [...map.values()].map((item) => {
      const patio = (state.frotasPatio || []).find((f) => f.frota === item.frota);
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
    return getCatalogFrotas('ALL').find((f) =>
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
    const meta = getMetaForShift(targetShift);
    const valid = (state.ciclosViagens || []).filter((c) => {
      if (c.status === 'ESTORNADA') return false;
      if (targetDate && c.data_ref !== targetDate) return false;
      if (targetShift !== 'ALL' && normTurn(c.turno) !== targetShift) return false;
      return true;
    });

    const byDriver = new Map();
    const occurrenceLogs = [];
    let totalOccurrences = 0;

    // Garante que motoristas cadastrados no turno apareçam mesmo com 0 viagens
    (state.resources || []).forEach((r) => {
      if (String(r.Tipo || '').toUpperCase() !== 'MOTORISTA') return;
      if (String(r.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const rTurn = normTurn(r.Turno_Vinculado);
      if (targetShift !== 'ALL' && rTurn !== 'ALL' && rTurn !== targetShift) return;
      const name = String(r.Nome || '').trim().toUpperCase();
      if (name && !byDriver.has(name)) {
        const driverShift = rTurn !== 'ALL' ? rTurn : targetShift;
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
          ocorrencias: 0
        });
      }
    });

    valid.forEach((c) => {
      const name = String(c.motorista || '').trim().toUpperCase();
      if (!name) return;
      if (!byDriver.has(name)) {
        const rowShift = normTurn(c.turno) !== 'ALL' ? normTurn(c.turno) : targetShift;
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
          ocorrencias: 0
        });
      }
      const d = byDriver.get(name);
      if (c.status === 'CONCLUIDA') {
        d.concluidas += 1;
        d.totalMin += Number(c.min_total) || 0;
        d.carregMin += Number(c.min_carregamento) || 0;
        d.transitoMin += Number(c.min_transito) || 0;
        d.descargaMin += Number(c.min_descarga) || 0;
        if (Number(c.min_retorno) > 0) {
          d.retornoMin += Number(c.min_retorno);
          d.retornoCount += 1;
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

    return {
      meta,
      valid,
      completedCount: completedTrips.length,
      inProgressCount: inProgressTrips.length,
      totalOccurrences,
      occurrenceLogs,
      metasBatidas: ranking.filter((r) => r.concluidas >= (r.meta || meta)).length,
      totalDrivers: ranking.length,
      avgCycleMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_total') / completedTrips.length) : 0,
      avgLoadMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_carregamento') / completedTrips.length) : 0,
      avgTransitMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_transito') / completedTrips.length) : 0,
      avgUnloadMin: completedTrips.length ? Math.round(sumField(completedTrips, 'min_descarga') / completedTrips.length) : 0,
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
      // Sincroniza imediatamente para refletir bloqueios/mudanças feitas por outros motoristas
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
    const s = state.session;
    if (!s) return;
    const myTurn = normTurn(s.Turno || s.Turno_Vinculado || 'Turno B');
    const opDate = operationalDateStr(myTurn);
    const stats = computeShiftStats(opDate, myTurn);
    const myName = String(s.Nome || '').trim().toUpperCase();
    const myStats = stats.ranking.find((r) => r.motorista === myName) || {
      concluidas: 0, emCurso: 0, meta: stats.meta, avgTotal: null, ocorrencias: 0
    };
    const myMeta = myStats.meta || stats.meta;
    const myRankPos = stats.ranking.findIndex((r) => r.motorista === myName) + 1;

    const allFrotas = getCatalogFrotas('ALL');
    const currentFrota = getDriverCurrentFrota();

    // Se a frota selecionada foi assumida por outro motorista em tempo real, desmarca ou troca para uma livre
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

    // CASO A: Motorista ainda não assumiu frota no turno -> Tela de Passagem de Turno / Disponibilidade
    if (!currentFrota) {
      mainActionHtml = `
        <article class="card" style="border:1px solid rgba(34,197,94,.35);">
          <div class="card-header">
            <div>
              <h2 class="card-title">🚛 Assumir Frota & Iniciar Turno</h2>
              <p class="card-sub">Selecione uma frota disponível. Frotas em uso por outro motorista ficam travadas até a passagem de turno.</p>
            </div>
          </div>

          <div style="display:grid;gap:10px;margin-top:12px;">
            ${allFrotas.map((f) => {
              const isLockedOther = isFrotaLockedForOther(f, s);
              const isMaint = f.status === 'MANUTENCAO';
              const isSelected = !isLockedOther && f.frota === state.selectedFrota;
              const badge = isMaint
                ? '🔧 EM MANUTENÇÃO'
                : (isLockedOther
                  ? `🔒 EM USO · ${esc(f.motorista_atual)} (${esc(f.turno_atual || 'Em turno')})`
                  : '⏳ DISPONÍVEL P/ ASSUMIR');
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
              const badgeBg = isMaint || isLockedOther ? 'rgba(239,68,68,.2)' : 'rgba(34,197,94,.2)';
              const badgeColor = isMaint || isLockedOther ? '#FCA5A5' : '#86EFAC';

              return `
                <button type="button" data-pick-frota="${esc(f.frota)}" ${isLockedOther ? 'disabled aria-disabled="true"' : ''}
                  style="text-align:left;padding:12px 14px;border-radius:12px;border:2px solid ${borderCol};background:${bgCol};color:inherit;cursor:${isLockedOther ? 'not-allowed' : 'pointer'};opacity:${isLockedOther ? '0.68' : '1'};">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:1rem;">${isLockedOther ? '🔒' : '🚛'} ${esc(f.frota)}</strong>
                    <span style="font-size:.75rem;font-weight:800;padding:3px 9px;border-radius:999px;background:${badgeBg};color:${badgeColor};">${badge}</span>
                  </div>
                  <div style="font-size:.86rem;margin-top:4px;opacity:.95;">
                    📍 <strong>${esc(f.local_atual)}</strong>${f.ponto_referencia ? ` · <em>${esc(f.ponto_referencia)}</em>` : ''}
                  </div>
                  <div style="font-size:.76rem;opacity:.78;margin-top:3px;">${lastInfo}</div>
                </button>`;
            }).join('')}
          </div>

          ${!state.selectedFrota ? `
            <div style="margin-top:12px;padding:12px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.4);font-size:.86rem;font-weight:700;color:#FCA5A5;">
              🔒 Nenhuma frota livre no momento. Aguarde a passagem de turno de um motorista ou a liberação da liderança.
            </div>
          ` : `
            <div class="field-grid" style="margin-top:14px;">
              <label class="field">
                <span>Confirmar Localização Atual</span>
                ${renderLocationSelect('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal, state.customLocalText)}
              </label>
            </div>
          `}

          <div style="display:grid;gap:10px;margin-top:14px;">
            <button type="button" id="btnFrotaAssumir" class="button button-primary" style="min-height:52px;font-size:1rem;font-weight:800;" ${state.busy || !canAssumeChosen ? 'disabled' : ''}>
              ${canAssumeChosen
                ? `🟢 FICAR DISPONÍVEL (${esc(state.selectedFrota)})`
                : '🔒 SELECIONE UMA FROTA DISPONÍVEL'}
            </button>
            ${chosenFrotaObj?.status === 'MANUTENCAO' ? `
              <button type="button" id="btnFrotaLiberarManutencao" class="button button-cyan" ${state.busy ? 'disabled' : ''}>
                🔧 Liberar ${esc(chosenFrotaObj.frota)} da Manutenção e Assumir
              </button>` : ''}
          </div>
        </article>`;
    } else {
      // CASO B: Motorista já está operando uma frota -> Máquina de Estados em 1 Toque
      const st = STATUS_META[currentFrota.status] || STATUS_META.DISPONIVEL;
      const elapsed = formatElapsed(currentFrota.etapa_inicio);
      const tripLocked = hasOpenTrip(currentFrota);

      let stepActionBlock = '';

      if (state.showPostDeliveryChoice && currentFrota.status === 'DISPONIVEL') {
        stepActionBlock = `
          <div style="padding:14px;border-radius:12px;background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.4);margin-top:12px;">
            <strong style="display:block;font-size:.98rem;margin-bottom:4px;">✅ Entrega Concluída em ${esc(currentFrota.local_atual)}!</strong>
            <p style="font-size:.84rem;opacity:.9;margin-bottom:12px;">Qual será seu próximo movimento agora?</p>
            <label class="field" style="margin-bottom:10px;">
              <span>Se for retornar vazio, para qual base?</span>
              ${renderLocationSelect('frotaRetornoSelect', 'frotaRetornoCustom', state.selectedRetorno || 'Tenda 10', state.customRetornoText)}
            </label>
            <div style="display:grid;gap:8px;">
              <button type="button" id="btnFrotaRetornarVazio" class="button button-cyan" style="min-height:48px;font-weight:800;" ${state.busy ? 'disabled' : ''}>
                🔄 RETORNAR VAZIO PARA BASE
              </button>
              <button type="button" id="btnFrotaNovoCarregamentoAqui" class="button button-primary" style="min-height:48px;font-weight:800;" ${state.busy ? 'disabled' : ''}>
                📦 INICIAR NOVO CARREGAMENTO AQUI (${esc(currentFrota.local_atual)})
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
            <button type="button" id="btnFrotaIniciarCarregamento" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:900;" ${state.busy ? 'disabled' : ''}>
              📦 INICIAR CARREGAMENTO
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
            <button type="button" id="btnFrotaSairRota" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:900;" ${state.busy ? 'disabled' : ''}>
              🚛 SAIR PARA ENTREGA (${esc(destinoLabel)})
            </button>
          </div>`;
      } else if (currentFrota.status === 'EM_ROTA') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaChegadaDescarga" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:900;" ${state.busy ? 'disabled' : ''}>
              📍 CHEGADA NO DESTINO / DESCARGA (${esc(currentFrota.destino)})
            </button>
          </div>`;
      } else if (currentFrota.status === 'DESCARREGANDO') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaFinalizarEntrega" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:900;" ${state.busy ? 'disabled' : ''}>
              ✅ FINALIZAR ENTREGA (+1 NA META)
            </button>
          </div>`;
      } else if (currentFrota.status === 'RETORNANDO') {
        stepActionBlock = `
          <div style="margin-top:12px;">
            <button type="button" id="btnFrotaConcluirRetorno" class="button button-primary" style="width:100%;min-height:56px;font-size:1.05rem;font-weight:900;" ${state.busy ? 'disabled' : ''}>
              🟢 CHEGUEI NA BASE (${esc(currentFrota.destino || 'Tenda 10')}) · FICAR DISPONÍVEL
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
              <span style="font-size:.75rem;font-weight:800;opacity:.75;">FROTA EM OPERAÇÃO · TRAVADA PARA VOCÊ</span>
              <h2 style="font-size:1.3rem;margin:2px 0;">🚛 ${esc(currentFrota.frota)}</h2>
            </div>
            <div style="text-align:right;">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:.78rem;font-weight:800;background:${st.bg};color:${st.color};">
                ${st.icon} ${st.label}
              </span>
              <div style="font-family:monospace;font-size:1.15rem;font-weight:900;margin-top:4px;" data-frota-timer="${esc(currentFrota.etapa_inicio)}">${elapsed}</div>
            </div>
          </div>

          <div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.04);font-size:.88rem;">
            📍 Local: <strong>${esc(currentFrota.local_atual)}</strong>
            ${currentFrota.destino ? ` → 🎯 Destino: <strong>${esc(currentFrota.destino)}</strong>` : ''}
            ${activeTripOccs.length > 0
              ? `<div style="color:#F59E0B;margin-top:6px;font-size:.82rem;">⚠️ <strong>Ocorrências nesta viagem (${activeTripOccs.length}):</strong><br>${activeTripOccs.map((o) => `• ${esc(o)}`).join('<br>')}</div>`
              : (currentFrota.observacao ? `<div style="color:#F59E0B;margin-top:4px;">⚠️ ${esc(currentFrota.observacao)}</div>` : '')}
          </div>

          ${stepActionBlock}

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:14px;">
            <button type="button" id="btnFrotaOpenOcorrencia" class="button" style="font-size:.8rem;padding:10px 6px;">
              ⚠️ Ocorrência${activeTripOccs.length > 0 ? ` (${activeTripOccs.length})` : ''}
            </button>
            <button type="button" id="btnFrotaOpenManutencao" class="button" style="font-size:.8rem;padding:10px 6px;">
              🔧 Manutenção
            </button>
            <button type="button" id="btnFrotaOpenPassarTurno" class="button" style="font-size:.8rem;padding:10px 6px;${tripLocked ? 'opacity:.55;' : ''}">
              🅿️ Passar Turno
            </button>
          </div>
          ${tripLocked ? `<div style="font-size:.75rem;color:#F59E0B;margin-top:8px;">ℹ️ Finalize a viagem em curso antes de passar o turno.</div>` : ''}
        </article>`;
    }

    // Modal de Ocorrência (Contextual por etapa + campo opcional + acúmulo na viagem)
    const ctxOcc = getContextualOccurrences(currentFrota?.status);
    if (!state.selectedOccurrence || !ctxOcc.all.includes(state.selectedOccurrence)) {
      state.selectedOccurrence = ctxOcc.all[0] || OCCURRENCES_BY_STAGE.GERAL[0];
    }

    const occurrenceModalHtml = state.showOccurrenceModal ? `
      <article class="card" style="border:1px solid #F59E0B;">
        <div class="card-header">
          <div>
            <h3 class="card-title">⚠️ Reportar Ocorrência</h3>
            <p class="card-sub">Acumula no histórico da viagem atual (${myStats.ocorrencias} registrada(s) por você no turno).</p>
          </div>
          <button type="button" id="btnCloseOcorrencia" class="button">Fechar</button>
        </div>

        ${ctxOcc.stageItems.length ? `
          <div style="margin-top:10px;">
            <div style="font-size:.76rem;font-weight:800;opacity:.75;margin-bottom:6px;">${esc(ctxOcc.stageTitle)}</div>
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
          <div style="font-size:.76rem;font-weight:800;opacity:.75;margin-bottom:6px;">📋 Ocorrências Gerais / Operacionais</div>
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

        <button type="button" id="btnConfirmOcorrencia" class="button button-primary" style="width:100%;margin-top:12px;" ${state.busy ? 'disabled' : ''}>
          Registrar Ocorrência
        </button>
      </article>` : '';

    // Modal de Passagem de Turno (inclui Material/Carga deixado na frota)
    const handoverModalHtml = (state.showHandoverModal && currentFrota) ? `
      <article class="card" style="border:1px solid #38BDF8;">
        <div class="card-header">
          <h3 class="card-title">🅿️ Passagem de Turno (${esc(currentFrota.frota)})</h3>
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
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
              ${HANDOVER_CONDITIONS.map((cond) => `
                <button type="button" data-pick-cond="${esc(cond.id)}"
                  style="padding:9px 6px;border-radius:10px;font-size:.78rem;font-weight:700;border:1px solid ${state.handoverCondition === cond.id ? '#38BDF8' : 'var(--border)'};background:${state.handoverCondition === cond.id ? 'rgba(56,189,248,.18)' : 'transparent'};color:inherit;cursor:pointer;">
                  ${esc(cond.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Material / Carga na Frota</span>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;">
              ${HANDOVER_CARGO_TYPES.map((cargo) => `
                <button type="button" data-pick-cargo="${esc(cargo.id)}"
                  style="padding:9px 4px;border-radius:10px;font-size:.76rem;font-weight:700;border:1px solid ${state.handoverCargo === cargo.id ? '#22C55E' : 'var(--border)'};background:${state.handoverCargo === cargo.id ? 'rgba(34,197,94,.18)' : 'transparent'};color:inherit;cursor:pointer;">
                  ${esc(cargo.label)}
                </button>`).join('')}
            </div>
          </label>
          <label class="field">
            <span>Ponto de Referência (Doca / Carregador / Setor)</span>
            <input type="text" id="frotaHandoverRef" placeholder="Ex.: Doca 2 / Próximo ao carregador" value="${esc(state.pontoRef)}">
          </label>
        </div>
        <button type="button" id="btnConfirmPassarTurno" class="button button-primary" style="width:100%;margin-top:12px;" ${state.busy ? 'disabled' : ''}>
          Confirmar Estacionamento & Encerrar Turno
        </button>
      </article>` : '';

    // Modal de Manutenção
    const maintenanceModalHtml = (state.showMaintenanceModal && currentFrota) ? `
      <article class="card" style="border:1px solid #EF4444;">
        <div class="card-header">
          <h3 class="card-title">🔧 Sinalizar Manutenção (${esc(currentFrota.frota)})</h3>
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
        <button type="button" id="btnConfirmManutencao" class="button button-danger" style="width:100%;margin-top:12px;" ${state.busy ? 'disabled' : ''}>
          Confirmar Parada para Manutenção
        </button>
      </article>` : '';

    // Card de Meta Pessoal + Ranking Ao Vivo
    const progressAndRankingHtml = `
      <article class="card">
        <div class="card-header">
          <h3 class="card-title">🎯 Minha Meta (${esc(myTurn)})</h3>
          <span class="status-tag ${myStats.concluidas >= myMeta ? 'ok' : ''}">
            ${myStats.concluidas} de ${myMeta} concluídas${myStats.emCurso > 0 ? ` (+${myStats.emCurso} em curso)` : ''}
          </span>
        </div>
        <div class="pending-track" style="margin:10px 0;"><span style="width:${pctMeta}%"></span></div>
        <div style="display:flex;justify-content:space-between;font-size:.84rem;opacity:.9;flex-wrap:wrap;gap:6px;">
          <span>Ranking: <strong>${myRankPos > 0 ? `${myRankPos}º lugar` : '--'}</strong></span>
          <span>Média: <strong>${myStats.avgTotal !== null ? `${myStats.avgTotal} min` : '--'}</strong></span>
          <span>Ocorrências: <strong>${myStats.ocorrencias || 0}</strong></span>
        </div>
      </article>

      <article class="card">
        <div class="card-header">
          <h3 class="card-title">🏆 Ranking do Turno (${esc(myTurn)})</h3>
          <span style="font-size:.78rem;opacity:.75;">Meta: ${myMeta} viagens</span>
        </div>
        <div style="display:grid;gap:8px;margin-top:10px;">
          ${stats.ranking.length ? stats.ranking.map((r, idx) => {
            const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
            const isMe = r.motorista === myName;
            const rowMeta = r.meta || myMeta;
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 12px;border-radius:10px;background:${isMe ? 'rgba(56,189,248,.14)' : 'rgba(255,255,255,.03)'};border:1px solid ${isMe ? '#38BDF8' : 'var(--border)'};">
                <div>
                  <strong>${medal} ${esc(r.motorista)}</strong>
                  <div style="font-size:.76rem;opacity:.78;">
                    ${r.avgTotal !== null ? `Média: ${r.avgTotal} min` : 'Sem ciclo fechado'}
                    ${r.emCurso > 0 ? ` · 📦 ${r.emCurso} em curso` : ''}
                    ${r.ocorrencias > 0 ? ` · ⚠️ ${r.ocorrencias}` : ''}
                  </div>
                </div>
                <div style="text-align:right;">
                  <strong style="font-size:1rem;">${r.concluidas}/${rowMeta}</strong>
                  <div style="font-size:.72rem;color:${r.concluidas >= rowMeta ? '#22C55E' : '#94A3B8'};">
                    ${r.concluidas >= rowMeta ? 'META BATIDA' : 'EM ANDAMENTO'}
                  </div>
                </div>
              </div>`;
          }).join('') : '<div class="empty-state">Nenhum motorista cadastrado para este turno.</div>'}
        </div>
      </article>`;

    container.innerHTML = mainActionHtml + occurrenceModalHtml + handoverModalHtml + maintenanceModalHtml + progressAndRankingHtml;
    bindDriverEvents(currentFrota, myStats, myMeta);
  }

  function bindDriverEvents(currentFrota, myStats, myMeta) {
    document.querySelectorAll('[data-pick-frota]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const code = btn.getAttribute('data-pick-frota');
        const found = getCatalogFrotas('ALL').find((f) => f.frota === code);
        if (!found || isFrotaLockedForOther(found, state.session)) {
          toast(`🔒 ${code} já está em uso por ${found?.motorista_atual || 'outro motorista'}.`);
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
      const chosen = getCatalogFrotas('ALL').find((f) => f.frota === state.selectedFrota);
      if (!chosen || isFrotaLockedForOther(chosen, s)) {
        toast(`🔒 Frota bloqueada! Em condução por ${chosen?.motorista_atual || 'outro motorista'}.`);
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
        turno: s.Turno || s.Turno_Vinculado
      });
    });

    document.getElementById('btnFrotaLiberarManutencao')?.addEventListener('click', () => {
      const s = state.session;
      const local = resolveLocationValue('frotaDriverStartLocal', 'frotaDriverStartLocalCustom', state.selectedLocal || 'Tenda 10');
      runAction({
        action: 'assumir_frota',
        frota: state.selectedFrota,
        local_atual: local,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: s.Turno || s.Turno_Vinculado,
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
      if (!currentFrota) return;
      const s = state.session;
      const turno = s.Turno || s.Turno_Vinculado;
      const origem = resolveLocationValue('frotaOrigemSelect', 'frotaOrigemCustom', currentFrota.local_atual);
      state.selectedLocal = origem;
      state.customLocalText = '';
      state.showPostDeliveryChoice = false;
      runAction({
        action: 'iniciar_carregamento_frota',
        id_viagem: `VG-${Date.now()}`,
        data_ref: operationalDateStr(turno),
        frota: currentFrota.frota,
        origem,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno
      }, '📦 Carregamento iniciado! Viagem aberta no painel.');
    });

    document.getElementById('frotaDestinoSelect')?.addEventListener('change', (e) => {
      state.selectedDestino = e.target.value;
      render();
    });
    document.getElementById('frotaDestinoCustom')?.addEventListener('input', (e) => {
      state.customDestinoText = e.target.value;
    });

    document.getElementById('btnFrotaSairRota')?.addEventListener('click', () => {
      if (!currentFrota) return;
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
        turno: s.Turno || s.Turno_Vinculado
      }, `🚛 Em rota para ${destino}!`);
    });

    document.getElementById('btnFrotaChegadaDescarga')?.addEventListener('click', () => {
      if (!currentFrota) return;
      const s = state.session;
      runAction({
        action: 'avancar_etapa_frota',
        etapa: 'CHEGADA_DESCARGA',
        id_viagem: currentFrota.viagem_atual_id,
        frota: currentFrota.frota,
        destino: currentFrota.destino,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno: s.Turno || s.Turno_Vinculado
      }, `📍 Descarga iniciada em ${currentFrota.destino}!`);
    });

    document.getElementById('btnFrotaFinalizarEntrega')?.addEventListener('click', () => {
      if (!currentFrota) return;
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
        turno: s.Turno || s.Turno_Vinculado
      }, '✅ Entrega contabilizada na meta e no ranking!');
    });

    document.getElementById('frotaRetornoSelect')?.addEventListener('change', (e) => {
      state.selectedRetorno = e.target.value;
      render();
    });
    document.getElementById('frotaRetornoCustom')?.addEventListener('input', (e) => {
      state.customRetornoText = e.target.value;
    });

    document.getElementById('btnFrotaRetornarVazio')?.addEventListener('click', () => {
      if (!currentFrota) return;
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
        turno: s.Turno || s.Turno_Vinculado
      }, `🔄 Retornando para ${retornoPara}!`);
    });

    document.getElementById('btnFrotaNovoCarregamentoAqui')?.addEventListener('click', () => {
      if (!currentFrota) return;
      const s = state.session;
      const turno = s.Turno || s.Turno_Vinculado;
      state.selectedLocal = currentFrota.local_atual;
      state.showPostDeliveryChoice = false;
      runAction({
        action: 'iniciar_carregamento_frota',
        id_viagem: `VG-${Date.now()}`,
        data_ref: operationalDateStr(turno),
        frota: currentFrota.frota,
        origem: currentFrota.local_atual,
        motorista: s.Nome,
        matricula: s.Matricula,
        turno
      }, `📦 Novo carregamento iniciado em ${currentFrota.local_atual}!`);
    });

    document.getElementById('btnFrotaConcluirRetorno')?.addEventListener('click', () => {
      if (!currentFrota) return;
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
        turno: s.Turno || s.Turno_Vinculado
      }, '🟢 Chegada confirmada! Frota disponível.');
    });

    // Ocorrência (acumula com horário no histórico da viagem)
    document.getElementById('btnFrotaOpenOcorrencia')?.addEventListener('click', () => {
      const ctx = getContextualOccurrences(currentFrota?.status);
      state.selectedOccurrence = ctx.all[0] || OCCURRENCES_BY_STAGE.GERAL[0];
      state.customOccurrence = '';
      state.showOccurrenceModal = true;
      state.showHandoverModal = false;
      state.showMaintenanceModal = false;
      render();
    });
    document.getElementById('btnCloseOcorrencia')?.addEventListener('click', () => {
      state.showOccurrenceModal = false;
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
      state.customOccurrence = '';
      runAction({
        action: 'reportar_ocorrencia_frota',
        frota: currentFrota.frota,
        id_viagem: tripId,
        ocorrencia: accumulatedOcc
      }, `⚠️ Ocorrência registrada (${prevEntries.length + 1}ª na viagem)!`);
    });

    // Passagem de Turno (inclui condição e material/carga na frota)
    document.getElementById('btnFrotaOpenPassarTurno')?.addEventListener('click', () => {
      if (hasOpenTrip(currentFrota)) {
        toast('⚠️ Finalize a entrega em andamento antes de passar o turno!');
        return;
      }
      state.handoverLocal = currentFrota.local_atual;
      state.customHandoverLocalText = '';
      state.showHandoverModal = true;
      state.showOccurrenceModal = false;
      state.showMaintenanceModal = false;
      render();
    });
    document.getElementById('btnClosePassarTurno')?.addEventListener('click', () => {
      state.showHandoverModal = false;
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
        toast('⚠️ Finalize a entrega em andamento antes de passar o turno!');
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
          turno: s.Turno || s.Turno_Vinculado
        },
        summaryMsg,
        { logoutAfter: true }
      );
    });

    // Manutenção
    document.getElementById('btnFrotaOpenManutencao')?.addEventListener('click', () => {
      state.maintLocal = currentFrota.local_atual;
      state.customMaintLocalText = '';
      state.showMaintenanceModal = true;
      state.showOccurrenceModal = false;
      state.showHandoverModal = false;
      render();
    });
    document.getElementById('btnCloseManutencao')?.addEventListener('click', () => {
      state.showMaintenanceModal = false;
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
      runAction({
        action: 'manutencao_frota',
        ativo: true,
        frota: currentFrota.frota,
        local_atual: local,
        observacao: reason,
        motorista: s.Nome,
        turno: s.Turno || s.Turno_Vinculado
      });
    });
  }

  // =========================================================================
  // RENDERIZAÇÃO 2: PAINEL DA GESTÃO (ABA 🚛 FROTAS)
  // =========================================================================
  function renderManagementPanel(container) {
    const s = state.session;
    if (!state.manageShift) {
      state.manageShift = s.Perfil === 'ADMIN_GERAL' ? 'ALL' : normTurn(s.Turno || s.Turno_Vinculado || 'Turno B');
    }
    if (!state.manageDate) {
      state.manageDate = operationalDateStr(state.manageShift);
    }

    const frotas = getCatalogFrotas('ALL');
    const stats = computeShiftStats(state.manageDate, state.manageShift);
    const targetConfigShift = state.manageShift === 'ALL'
      ? normTurn(s.Turno || s.Turno_Vinculado || 'Turno B')
      : state.manageShift;
    const metaLabelTurn = targetConfigShift === 'ALL' ? 'Turno B' : targetConfigShift;

    const emOperacao = frotas.filter((f) => ['DISPONIVEL', 'CARREGANDO', 'EM_ROTA', 'DESCARREGANDO'].includes(f.status)).length;
    const retornando = frotas.filter((f) => f.status === 'RETORNANDO').length;
    const aguardandoTurno = frotas.filter((f) => f.status === 'AGUARDANDO_TURNO').length;
    const emManutencao = frotas.filter((f) => f.status === 'MANUTENCAO').length;

    container.innerHTML = `
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">🚛 Gestão de Frotas & Ciclos de Viagem</h2>
            <p class="card-sub">Localização física das frotas (inclusive na troca de turno), lead time por etapa e ranking.</p>
          </div>
        </div>
        <div class="field-grid" style="margin-top:12px;">
          <label class="field">
            <span>Data Operacional</span>
            <input type="date" id="frotaManageDate" value="${esc(state.manageDate)}">
          </label>
          <label class="field">
            <span>Turno</span>
            <select id="frotaManageShift">
              <option value="ALL" ${state.manageShift === 'ALL' ? 'selected' : ''}>Todos os Turnos</option>
              <option value="Turno A" ${state.manageShift === 'Turno A' ? 'selected' : ''}>Turno A</option>
              <option value="Turno B" ${state.manageShift === 'Turno B' ? 'selected' : ''}>Turno B</option>
              <option value="Turno C" ${state.manageShift === 'Turno C' ? 'selected' : ''}>Turno C (23:15–09:00)</option>
            </select>
          </label>
          <label class="field">
            <span>Meta Viagens (${esc(metaLabelTurn)})</span>
            <div style="display:flex;gap:6px;">
              <input type="number" id="frotaMetaInput" min="1" max="30" value="${getMetaForShift(metaLabelTurn)}">
              <button type="button" id="btnSalvarMetaFrota" class="button button-primary">Salvar</button>
            </div>
          </label>
        </div>
      </article>

      <div class="kpi-grid">
        <article class="kpi-card">
          <div class="kpi-label">Viagens no Turno</div>
          <div class="kpi-value">${stats.completedCount}</div>
          <div class="kpi-sub">${stats.inProgressCount} em curso · ${stats.metasBatidas}/${stats.totalDrivers} metas · ⚠️ ${stats.totalOccurrences} ocorrências</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Status das Frotas (${frotas.length})</div>
          <div class="kpi-value">${emOperacao} ativas · ${retornando} retornando</div>
          <div class="kpi-sub">⏳ ${aguardandoTurno} aguardando turno · 🔧 ${emManutencao} manutenção</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Lead Time Médio</div>
          <div class="kpi-value">${stats.avgCycleMin} min</div>
          <div class="kpi-sub">Carreg: ${stats.avgLoadMin}m · Rota: ${stats.avgTransitMin}m · Desc: ${stats.avgUnloadMin}m</div>
        </article>
      </div>

      <article class="card">
        <div class="card-header">
          <h3 class="card-title">📍 Radar de Frotas no Pátio (Tempo Real)</h3>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-top:12px;">
          ${frotas.length ? frotas.map((f) => {
            const st = STATUS_META[f.status] || STATUS_META.AGUARDANDO_TURNO;
            const isWaiting = f.status === 'AGUARDANDO_TURNO';
            const isMaint = f.status === 'MANUTENCAO';
            const mins = elapsedMinutes(f.etapa_inicio);
            const alertSlow = !isWaiting && ['CARREGANDO', 'DESCARREGANDO', 'EM_ROTA'].includes(f.status) && mins >= 25;
            const parkedAt = formatTimeHM(f.etapa_inicio);
            const timeRowHtml = isWaiting
              ? `<span>${parkedAt ? `Estacionada às <strong>${parkedAt}</strong>` : 'Aguardando início de turno'}</span>`
              : `<span>Tempo na etapa: <strong data-frota-timer="${esc(f.etapa_inicio)}">${formatElapsed(f.etapa_inicio)}</strong></span>`;
            const actionBtnHtml = isMaint
              ? `<button type="button" data-liberar-frota="${esc(f.frota)}" class="button" style="padding:4px 8px;font-size:.72rem;">Liberar</button>`
              : (!isWaiting
                ? `<button type="button" data-forcar-passagem="${esc(f.frota)}" data-frota-local="${esc(f.local_atual)}" class="button button-danger" style="padding:4px 8px;font-size:.72rem;" title="Destravar frota caso o motorista tenha esquecido a passagem de turno">🔓 Encerrar Turno</button>`
                : '');
            return `
              <div style="padding:12px;border-radius:12px;border:1px solid ${alertSlow ? '#EF4444' : 'var(--border)'};background:rgba(255,255,255,.02);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong style="font-size:1rem;">🚛 ${esc(f.frota)}</strong>
                  <span style="padding:3px 8px;border-radius:999px;font-size:.72rem;font-weight:800;background:${st.bg};color:${st.color};">
                    ${st.icon} ${st.label}
                  </span>
                </div>
                <div style="font-size:.86rem;margin-top:6px;">
                  ${f.motorista_atual
                    ? `🔒 <strong>${esc(f.motorista_atual)}</strong> (${esc(f.turno_atual)})`
                    : `⏳ <em>Livre no pátio</em>${f.ultimo_motorista ? ` · Último: ${esc(f.ultimo_motorista)}` : ''}`}
                </div>
                <div style="font-size:.84rem;margin-top:4px;">
                  📍 Local: <strong>${esc(f.local_atual)}</strong>${f.ponto_referencia ? ` (${esc(f.ponto_referencia)})` : ''}
                  ${f.destino ? ` → 🎯 <strong>${esc(f.destino)}</strong>` : ''}
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:.78rem;opacity:.85;margin-top:6px;gap:6px;">
                  ${timeRowHtml}
                  ${actionBtnHtml}
                </div>
                ${f.observacao ? `<div style="margin-top:6px;font-size:.78rem;color:#F59E0B;">⚠️ ${esc(f.observacao)}</div>` : ''}
              </div>`;
          }).join('') : '<div class="empty-state">Nenhuma frota cadastrada em Cadastros.</div>'}
        </div>
      </article>

      <article class="card">
        <div class="card-header">
          <h3 class="card-title">🏆 Desempenho Individual & Lead Time por Motorista</h3>
        </div>
        <div class="table-wrap" style="margin-top:10px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Pos.</th>
                <th>Motorista</th>
                <th>Viagens</th>
                <th>Carreg.</th>
                <th>Trânsito</th>
                <th>Descarga</th>
                <th>Retorno</th>
                <th>Ciclo Total</th>
                <th>Ocorr.</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${stats.ranking.length ? stats.ranking.map((r, i) => {
                const rowMeta = r.meta || stats.meta;
                return `
                <tr>
                  <td><strong>${i === 0 ? '🥇 1º' : i === 1 ? '🥈 2º' : i === 2 ? '🥉 3º' : `${i + 1}º`}</strong></td>
                  <td><strong>${esc(r.motorista)}</strong></td>
                  <td><strong>${r.concluidas}/${rowMeta}</strong>${r.emCurso > 0 ? ` <small>(+${r.emCurso} em curso)</small>` : ''}</td>
                  <td>${r.avgCarreg !== null ? `${r.avgCarreg} min` : '--'}</td>
                  <td>${r.avgTransito !== null ? `${r.avgTransito} min` : '--'}</td>
                  <td>${r.avgDescarga !== null ? `${r.avgDescarga} min` : '--'}</td>
                  <td>${r.avgRetorno !== null ? `${r.avgRetorno} min` : '--'}</td>
                  <td><strong>${r.avgTotal !== null ? `${r.avgTotal} min` : '--'}</strong></td>
                  <td>${r.ocorrencias > 0 ? `<span style="color:#F59E0B;font-weight:800;">⚠️ ${r.ocorrencias}</span>` : '0'}</td>
                  <td>
                    <span class="status-tag ${r.concluidas >= rowMeta ? 'ok' : ''}">
                      ${r.concluidas >= rowMeta ? 'META BATIDA' : (r.concluidas > 0 || r.emCurso > 0 ? 'EM ANDAMENTO' : 'AGUARDANDO')}
                    </span>
                  </td>
                </tr>`;
              }).join('') : '<tr><td colspan="10" class="empty-state">Sem motoristas cadastrados neste filtro.</td></tr>'}
            </tbody>
          </table>
        </div>
      </article>

      <article class="card">
        <div class="card-header">
          <h3 class="card-title">⚠️ Ocorrências Registradas no Turno (${stats.totalOccurrences})</h3>
        </div>
        <div style="display:grid;gap:8px;margin-top:10px;">
          ${stats.occurrenceLogs.length ? stats.occurrenceLogs.slice().reverse().map((log) => `
            <div style="padding:10px 12px;border-radius:10px;border:1px solid rgba(245,158,11,.35);background:rgba(245,158,11,.06);font-size:.84rem;">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong>🚛 ${esc(log.frota)} · 👷 ${esc(log.motorista)}</strong>
                <span style="opacity:.78;font-size:.76rem;">${esc(log.turno)} · ${esc(log.rota)}</span>
              </div>
              <div style="margin-top:4px;color:#F59E0B;">${esc(log.texto)}</div>
            </div>`).join('') : '<div class="empty-state">Nenhuma ocorrência registrada neste turno/data.</div>'}
        </div>
      </article>`;

    bindManagementEvents(metaLabelTurn);
  }

  function bindManagementEvents(metaLabelTurn) {
    document.getElementById('frotaManageDate')?.addEventListener('change', (e) => {
      state.manageDate = e.target.value;
      render();
    });
    document.getElementById('frotaManageShift')?.addEventListener('change', (e) => {
      state.manageShift = e.target.value;
      state.manageDate = operationalDateStr(state.manageShift);
      render();
    });
    document.getElementById('btnSalvarMetaFrota')?.addEventListener('click', () => {
      const val = Number(document.getElementById('frotaMetaInput')?.value) || 6;
      runAction({
        action: 'salvar_config_frota',
        turno: metaLabelTurn,
        meta_viagens_turno: val
      });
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
          turno: state.session?.Turno || 'Turno B'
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
          forcar_gestao: true
        });
      });
    });
  }

  function render() {
    startTicker();
    const s = state.session;
    if (!s) return;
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
    state.session = DB.getSession();
    if (!state.session) return;
    if (Array.isArray(snapshot.Cadastro_Recursos_Turno)) state.resources = snapshot.Cadastro_Recursos_Turno;
    if (Array.isArray(snapshot.Frotas_Patio)) state.frotasPatio = snapshot.Frotas_Patio;
    if (Array.isArray(snapshot.Ciclos_Viagens)) state.ciclosViagens = snapshot.Ciclos_Viagens;
    if (snapshot.Config_Frota) state.configFrota = snapshot.Config_Frota;
    render();
  }

  function init(session, snapshot = {}) {
    state.session = session || DB.getSession();
    state.resources = snapshot.Cadastro_Recursos_Turno || DB.getCachedResources();
    state.frotasPatio = snapshot.Frotas_Patio || DB.getCachedFrotasPatio();
    state.ciclosViagens = snapshot.Ciclos_Viagens || DB.getCachedCiclosViagens();
    state.configFrota = snapshot.Config_Frota || DB.getCachedConfigFrota();
    render();
  }

  return { init, updateFromSnapshot, render };
})();

window.Frota = Frota;