/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
(() => {
  'use strict';
  const iconSvg = window.iconSvg;

  const DEFAULT_CATALOG = window.Util.DEFAULT_CATALOG;

  const DEFAULT_GOVERNANCE_SHIFTS = {
    'Turno A': { coordinator: '', leadership: '' },
    'Turno B': { coordinator: 'Anderson Andrade', leadership: 'Daniela Menezes' },
    'Turno C': { coordinator: '', leadership: '' },
    Geral: { coordinator: 'Anderson Andrade', leadership: 'Daniela Menezes' }
  };

  const SINGLE_SHIFT_PROFILES = window.Util.SINGLE_SHIFT_PROFILES;

  const LOTS_KEY = 'byd_active_lots_v1';
  const LOCAL_LOTS_KEY = 'byd_lotes';
  const UI_CONFIG_KEY = 'byd_ui_governance_v1';
  const SELECTED_LOT_KEY = 'byd_selected_lot_v1';
  const TRIP_DRAFT_KEY = 'byd_trip_draft_v1';

  const el = (id) => document.getElementById(id);
  const escapeHtml = (value) => window.Util.escapeHtml(value, true);
  const safeJson = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; }
    catch (_) { return fallback; }
  };

  function cloneDefaultGovernance() {
    return Object.fromEntries(
      Object.entries(DEFAULT_GOVERNANCE_SHIFTS).map(([shift, data]) => [shift, { ...data }])
    );
  }

  function normalizeShiftLabel(value) {
    const raw = String(value || '').trim();
    if (!raw || /^geral$/i.test(raw) || /^todos$/i.test(raw)) return 'Geral';
    const match = raw.match(/([ABC])$/i);
    return match ? `Turno ${match[1].toUpperCase()}` : 'Turno B';
  }

  function normalizeLotRow(lot) {
    const source = lot || {};
    return {
      id: source.ID_Lote || source.id || '',
      name: String(source.Nome_Lote || source.name || '').trim(),
      model: String(source.Modelo_Base || source.model || '').trim(),
      createdAt: source.Data_Criacao || source.createdAt || '',
      createdLocalAt: Number(source.createdLocalAt) || 0,
      shift: source.Turno_Vinculado || source.shift || '',
      Ativo: String(source.Ativo || 'SIM').trim().toUpperCase()
    };
  }

  function isActiveLot(lot) {
    return !['NAO', 'NÃO', 'INATIVO', 'FALSE', '0'].includes(String(lot.Ativo || 'SIM').toUpperCase());
  }

  function sameLot(left, right) {
    if (left.id && right.id && String(left.id) === String(right.id)) return true;
    return window.Util.mesmoLoteCanonico(left.model, left.name, right.model, right.name);
  }

  function isLotQueuedLocally(lot) {
    try {
      return DB.getQueue().some((item) =>
        ['criar_lote', 'salvar_lote'].includes(item.action) && (
          (lot.id && item.ID_Lote === lot.id) ||
          window.Util.mesmoLoteCanonico(item.Modelo_Base, item.Nome_Lote, lot.model, lot.name)
        )
      );
    } catch (_) {
      return false;
    }
  }

  function mergeLotCollections(remoteRows, localRows, authoritativeRemote = false) {
    const remote = remoteRows.map(normalizeLotRow);
    // Dedupe remoto×remoto pela identidade canônica (pacote 4):
    // cadastro duplicado "560" + "EQE 560" é um lote só, senão
    // Estoque/Cockpit dobravam o mesmo lote. Prefere grafia canônica.
    const merged = [];
    remote.filter(isActiveLot).forEach(({ Ativo, ...lot }) => {
      const idx = merged.findIndex((existing) => sameLot(existing, lot));
      if (idx === -1) { merged.push(lot); return; }
      const canonico = window.Util.rotuloLote(lot.model, lot.name);
      if (merged[idx].name !== canonico && lot.name === canonico) merged[idx] = lot;
    });
    const now = Date.now();
    localRows.map(normalizeLotRow).forEach((lot) => {
      if (!lot.name || !lot.model || !isActiveLot(lot)) return;
      if (remote.some((remoteLot) => sameLot(remoteLot, lot))) return;
      if (merged.some((existingLot) => sameLot(existingLot, lot))) return;
      if (authoritativeRemote) {
        const isRecentLocal = lot.createdLocalAt > 0 && (now - lot.createdLocalAt) < 45000;
        if (!isRecentLocal && !isLotQueuedLocally(lot)) return;
      }
      const { Ativo, ...activeLot } = lot;
      merged.push(activeLot);
    });
    return merged;
  }

  let CATALOG = cloneCatalog(DEFAULT_CATALOG);
  let uiConfig = {
    shifts: cloneDefaultGovernance()
  };
  let session = null;
  let SESSAO = null;
  // Separacao estoque x expedicao (Eric 16/12): todosLotes e o
  // cadastro completo (Estoque enxerga os dois tipos); activeLots
  // e SO expedicao/piso (Operacao, Cockpit e relatorio). Lote
  // unico do estoque nunca entra em activeLots.
  function lotesEstoqueConfig() {
    try { return DB.getCachedConfigFrota().lotes_estoque || []; } catch (_) { return []; }
  }
  function ehLoteEstoque(model, name) {
    return Boolean(window.Util.loteEhEstoque &&
      window.Util.loteEhEstoque(lotesEstoqueConfig(), model, name));
  }
  function somenteExpedicao(lots) {
    return (Array.isArray(lots) ? lots : [])
      .filter((lot) => !ehLoteEstoque(lot.model || lot.Modelo_Base, lot.name || lot.Nome_Lote));
  }
  let todosLotes = mergeLotCollections([], [
    ...safeJson(LOTS_KEY, []),
    ...safeJson(LOCAL_LOTS_KEY, []),
    ...safeJson('Cadastro_Lista_Lotes', [])
  ]);
  if (!Array.isArray(todosLotes)) todosLotes = [];
  let activeLots = somenteExpedicao(todosLotes);
  let lotProgress = safeJson('Progresso_Lotes', []);
  if (!Array.isArray(lotProgress)) lotProgress = [];
  let records = DB.getCache();
  if (!Array.isArray(records)) records = [];
  let shiftControls = DB.getCachedShiftControls();
  let stockBalances = typeof DB.getCachedEstoqueSaldo === 'function' ? DB.getCachedEstoqueSaldo() : safeJson('Estoque_Saldo', []);
  if (!Array.isArray(stockBalances)) stockBalances = [];
  let stockEntries = typeof DB.getCachedEntradasEstoque === 'function' ? DB.getCachedEntradasEstoque() : safeJson('Entradas_Estoque', []);
  if (!Array.isArray(stockEntries)) stockEntries = [];
  let hasStockTracking = stockBalances.length > 0;
  let latestSnapshot = null;
  // Sequencia de snapshot (Pacote 1 graves): geracao monotonica
  // do db.js ja aplicada nesta tela; snapshot velho nao entra.
  let appliedSnapshotGeneration = -1;
  const recentLocalRecords = new Map();
  let tripItems = [];
  // 2 entregas: operador lança uma viagem normal com o total;
  // quem confirma a dupla é o motorista (ciclo base+E2).
  let pendingLaunchContext = null;
  const pendenciasOperacaoMap = new Map();
  const pendenciasOperacaoAlertadas = new Set();
  let lastSavedTrip = [];
  let adminUsers = [];
  // Usuários do snapshot (sem PIN), guardados para TODOS os
  // perfis que lançam: adminUsers é só a visão filtrada de
  // Cadastros (operador enxerga []), mas a identidade do
  // motorista no lançamento precisa do cadastro completo.
  let snapshotUsers = DB.getCachedUsers();
  let allResources = DB.getCachedResources();
  let adminDataOffline = false;
  let selectedLotId = localStorage.getItem(SELECTED_LOT_KEY) || '';
  let editingUserOriginal = '';
  let selectedComponent = '';
  let quantity = 0;
  let evidenceFile = null;
  let evidenceObjectUrl = '';
  // Avaria: foto SÓ em memória (WhatsApp), nunca upload/localStorage.
  let avariaPhotoFile = null;
  let avariaPhotoObjectUrl = '';
  let avariasTurno = typeof DB.getCachedAvarias === 'function' ? DB.getCachedAvarias() : [];
  if (!Array.isArray(avariasTurno)) avariasTurno = [];
  let pollingTimer = null;
  // Polling de reserva com freio (otimização de egress, 11/12/2026):
  // sem realtime, sincroniza a cada 15 s → 30 s → 60 s (teto); quando
  // o realtime volta, o intervalo reseta para 15 s.
  let pollingBackoffMs = 15000;
  let silentSyncPending = false;

  function cloneCatalog(source) {
    return Object.fromEntries(Object.entries(source).map(([key, value]) => [
      key, { total: value.total, components: value.components.map((item) => ({ ...item })) }
    ]));
  }

  const showToast = (message, duration = 3200) => window.Util.toast(message, { duration, clearTimer: true });

  function persistTripDraft() {
    try {
      if (!session) return;
      const draft = {
        matricula: String(session.Matricula || ''),
        shift: currentShift(),
        date: dateRef(),
        selectedLotId: selectedLotId || '',
        driver: el('driverInput') ? el('driverInput').value : '',
        fleet: el('fleetInput') ? el('fleetInput').value : '',
        tripItems: Array.isArray(tripItems) ? tripItems : [],
        pendingLaunchContext: canCorrectPendencias() ? (pendingLaunchContext || null) : null,
        lastSavedTrip: Array.isArray(lastSavedTrip) ? lastSavedTrip : []
      };
      localStorage.setItem(TRIP_DRAFT_KEY, JSON.stringify(draft));
    } catch (_) {}
  }

  function restoreTripDraft() {
    try {
      const draft = safeJson(TRIP_DRAFT_KEY, null);
      if (!draft || !session) return false;
      if (String(draft.matricula || '') !== String(session.Matricula || '')) return false;
      if (draft.date !== dateRef()) {
        localStorage.removeItem(TRIP_DRAFT_KEY);
        return false;
      }
      if (draft.selectedLotId) {
        selectedLotId = draft.selectedLotId;
        localStorage.setItem(SELECTED_LOT_KEY, selectedLotId);
      }
      if (Array.isArray(draft.tripItems)) {
        tripItems = draft.tripItems.filter((item) =>
          item && item.Nome_Lote && item.Modelo_Base && item.Componente && Number(item.Qtd_Enviada) > 0
        ).map((item) => {
          // Draft legado: Entrega_Ordem não é mais etapa do operador.
          const limpo = { ...item };
          delete limpo.Entrega_Ordem;
          return limpo;
        });
      }
      pendingLaunchContext = (canCorrectPendencias()
        && draft.pendingLaunchContext && draft.pendingLaunchContext.cicloId)
        ? draft.pendingLaunchContext : null;
      if (Array.isArray(draft.lastSavedTrip)) {
        lastSavedTrip = draft.lastSavedTrip;
      }
      if (draft.driver && el('driverInput')) {
        const driverSelect = el('driverInput');
        if ([...driverSelect.options].some((opt) => opt.value === draft.driver)) {
          driverSelect.value = draft.driver;
          el('driverChips')?.querySelectorAll('.chip').forEach((chip) =>
            chip.classList.toggle('selected', chip.dataset.choice === draft.driver)
          );
        }
      }
      if (draft.fleet && el('fleetInput')) {
        const fleetSelect = el('fleetInput');
        if ([...fleetSelect.options].some((opt) => opt.value === draft.fleet)) {
          fleetSelect.value = draft.fleet;
          el('fleetChips')?.querySelectorAll('.chip').forEach((chip) =>
            chip.classList.toggle('selected', chip.dataset.choice === draft.fleet)
          );
        }
      }
      return tripItems.length > 0;
    } catch (_) {
      return false;
    }
  }

  function profile() {
    return session ? String(session.Perfil || '').toUpperCase() : '';
  }

  function isDriver() {
    return profile() === 'MOTORISTA';
  }

  function isEstoquista() {
    return profile() === 'ESTOQUISTA';
  }

  function isGeneralAdmin() {
    return profile() === 'ADMIN_GERAL';
  }

  function isLeader() {
    return profile() === 'LIDER_TURNO';
  }

  function isSupport() {
    return profile() === 'SUPORTE_TURNO';
  }

  // COORDENADOR: gestão somente leitura (Cockpit, Relatórios e Frotas),
  // sem turno vinculado — enxerga A/B/C e Geral, não opera nada.
  function isCoordinator() {
    return profile() === 'COORDENADOR';
  }

  function isSingleShiftProfile() {
    return SINGLE_SHIFT_PROFILES.includes(profile());
  }

  function canManageShiftLock() {
    return isGeneralAdmin() || isLeader() || isSupport();
  }

  function canOpenEstoque() {
    return ['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'LIDER_TURNO', 'ADMIN_GERAL'].includes(profile());
  }

  function canOpenCockpit() {
    return isGeneralAdmin() || isLeader() || isSupport() || isCoordinator();
  }

  function canOpenAdminViews() {
    return isGeneralAdmin() || isLeader();
  }

  // Trava de perfil nos handlers de escrita da UI (pacote 3): a
  // camada de dados continua sendo a autoridade; aqui o handler nem
  // monta payload para perfil sem permissao (motorista/coordenador
  // com form oculto, por exemplo).
  function canOperate() {
    return ['OPERADOR', 'LIDER_TURNO', 'SUPORTE_TURNO', 'ADMIN_GERAL'].includes(profile());
  }
  // Correcao da fila de viagens (Eric 15/12): somente Lideranca,
  // Suporte e Admin Geral. Operador faz lancamento normal, sem
  // banner/toast/fila de pendencia na tela dele, e nao lanca a
  // partir do ciclo nem grava o marcador [CICLO:...] (a camada de
  // dados tambem barra).
  function canCorrectPendencias() {
    return window.Util.podeCorrigirConferencia(profile());
  }
  function canRegisterAvaria() {
    return ['OPERADOR', 'ESTOQUISTA', 'LIDER_TURNO', 'SUPORTE_TURNO', 'ADMIN_GERAL'].includes(profile());
  }

  function currentOperator() {
    return session ? session.Nome || (session.user && session.user.Nome) || '' : '';
  }

  function linkedShift() {
    const raw = session && session.Turno_Vinculado
      ? session.Turno_Vinculado
      : (session && session.Turno ? session.Turno : 'Turno B');
    if (String(raw).toUpperCase() === 'TODOS') return 'Geral';
    return /^Turno\s+/i.test(raw) || raw === 'Geral' ? raw : `Turno ${raw}`;
  }

  function currentShift() {
    if (isSingleShiftProfile()) {
      return linkedShift();
    }
    const shift = session && session.Turno ? session.Turno : 'Turno A';
    if (String(shift).toUpperCase() === 'TODOS') return 'Geral';
    return /^Turno\s+/i.test(shift) || shift === 'Geral' ? shift : `Turno ${shift}`;
  }

  const turnKey = window.Util.turnKey;

  function scopedRecordsForShift() {
    if (!isSingleShiftProfile()) return records;
    const myTurn = turnKey(linkedShift());
    return records.filter((r) => turnKey(r.Turno) === myTurn);
  }

  function getShiftControl(shift = currentShift()) {
    const normalized = normalizeShiftLabel(shift);
    if (normalized === 'Geral') {
      return { Turno: 'Geral', Status: 'ABERTO', Atualizado_Por: '', Atualizado_Em: '' };
    }
    return shiftControls.find((item) => item.Turno === normalized) || {
      Turno: normalized,
      Status: 'ABERTO',
      Atualizado_Por: '',
      Atualizado_Em: ''
    };
  }

  function isCurrentShiftClosedForOperator() {
    if (!['OPERADOR', 'MOTORISTA', 'ESTOQUISTA'].includes(profile())) return false;
    return getShiftControl(currentShift()).Status === 'ENCERRADO';
  }

  function formatStatusTimestamp(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function buildCurrentSnapshot() {
    // Cadastro dedupado completo: Estoque enxerga expedicao E lote
    // unico do estoque; Operacao/Cockpit usam activeLots (so piso).
    const cadastroLotes = (todosLotes.length ? todosLotes : activeLots).map((lot) => ({
      ID_Lote: lot.id,
      Nome_Lote: lot.name,
      Modelo_Base: lot.model,
      Turno_Vinculado: lot.shift,
      Data_Criacao: lot.createdAt,
      Ativo: 'SIM'
    }));
    if (latestSnapshot) {
      return {
        ...latestSnapshot,
        Config_Usuarios: snapshotUsers,
        Cadastro_Lista_Lotes: cadastroLotes,
        TB_Apontamentos: records,
        Cadastro_Recursos_Turno: allResources,
        Cadastro_Modelos: modelList(),
        Controle_Turnos: shiftControls,
        Estoque_Saldo: stockBalances,
        Entradas_Estoque: stockEntries,
        Progresso_Lotes: lotProgress,
        Config_Frota: DB.getCachedConfigFrota()
      };
    }
    return {
      Config_Usuarios: snapshotUsers,
      TB_Apontamentos: records,
      Cadastro_Recursos_Turno: allResources,
      Cadastro_Modelos: modelList(),
      Cadastro_Lista_Lotes: cadastroLotes,
      Controle_Turnos: shiftControls,
      Estoque_Saldo: stockBalances,
      Entradas_Estoque: stockEntries,
      Progresso_Lotes: lotProgress,
      Config_Frota: DB.getCachedConfigFrota()
    };
  }

  function renderShiftControlBar() {
    const bar = el('shiftControlBar');
    if (!bar || !session) return;

    const shift = currentShift();
    const canManage = canManageShiftLock();

    if (shift === 'Geral') {
      const summary = shiftControls
        .map((c) => `${c.Turno}: <span class="status-dot ${c.Status === 'ENCERRADO' ? 'dot-danger' : 'dot-ok'}"></span> ${c.Status === 'ENCERRADO' ? 'ENCERRADO' : 'ABERTO'}`)
        .join(' · ');
      bar.innerHTML = `
        <div class="shift-control-card open">
          <div>
            <p class="shift-control-title">Status dos Turnos (Visão Geral)</p>
            <p class="shift-control-sub">${summary} · Selecione um turno específico no topo para abrir ou encerrar.</p>
          </div>
        </div>`;
      return;
    }

    const ctrl = getShiftControl(shift);
    const isClosed = ctrl.Status === 'ENCERRADO';
    const who = ctrl.Atualizado_Por ? ` por ${ctrl.Atualizado_Por}` : '';
    const when = ctrl.Atualizado_Em ? ` (${formatStatusTimestamp(ctrl.Atualizado_Em)})` : '';

    const titleIcon = isClosed ? iconSvg('lock', 16) : '<span class="status-dot dot-ok"></span>';
    const title = isClosed
      ? `${shift} ENCERRADO${who}${when}`
      : `${shift} ABERTO${who}${when}`;

    const subtitle = isClosed
      ? (canManage
        ? 'Lançamentos de operadores bloqueados. Você pode realizar correções ou reabrir o turno abaixo.'
        : 'Lançamentos e criação de lotes bloqueados pela liderança. Procure o Líder ou Suporte do turno.')
      : (canManage
        ? 'Operação liberada. Ao finalizar o expediente, clique em Encerrar Turno para travar lançamentos dos operadores.'
        : 'Turno liberado para criação de lotes e registro de viagens.');

    const actionButton = canManage
      ? (isClosed
        ? `<button id="toggleShiftLockBtn" class="button button-success" type="button" data-next-status="ABERTO">${iconSvg('lock-open', 16)} Abrir Turno</button>`
        : `<button id="toggleShiftLockBtn" class="button button-danger" type="button" data-next-status="ENCERRADO">${iconSvg('lock', 16)} Encerrar Turno</button>`)
      : '';

    bar.innerHTML = `
      <div class="shift-control-card ${isClosed ? 'closed' : 'open'}">
        <div class="u-6601ae16">
          <p class="shift-control-title">${titleIcon} ${escapeHtml(title)}</p>
          <p class="shift-control-sub">${escapeHtml(subtitle)}</p>
        </div>
        ${actionButton}
      </div>`;

    const btn = el('toggleShiftLockBtn');
    if (btn) {
      btn.addEventListener('click', () => toggleShiftLock(btn.dataset.nextStatus));
    }
  }

  async function toggleShiftLock(nextStatus) {
    if (!canManageShiftLock()) {
      showToast('Apenas Liderança, Suporte ou Admin Geral podem alterar o status do turno.', 4500);
      return;
    }
    const shift = currentShift();
    if (shift === 'Geral') {
      showToast('Selecione um turno específico (Turno A, B ou C) antes de abrir ou encerrar.');
      return;
    }
    const confirmMsg = nextStatus === 'ENCERRADO'
      ? `Confirma o ENCERRAMENTO do ${shift}?\n\nOs operadores e motoristas ficarão bloqueados até que o turno seja aberto novamente.`
      : `Confirma a ABERTURA do ${shift}?\n\nOs operadores e motoristas voltarão a ter acesso livre.`;

    if (!window.confirm(confirmMsg)) return;

    const btn = el('toggleShiftLockBtn');
    if (btn) btn.disabled = true;

    const payload = {
      action: 'alterar_status_turno',
      Turno: shift,
      Status: nextStatus
    };

    try {
      const result = await DB.sendOrQueue(payload);
      if (Array.isArray(result.shiftControls)) {
        shiftControls = result.shiftControls;
      } else {
        shiftControls = shiftControls.map((item) =>
          item.Turno === shift
            ? { ...item, Status: nextStatus, Atualizado_Por: currentOperator(), Atualizado_Em: new Date().toISOString() }
            : item
        );
      }
      refreshViews();
      showToast(result.mensagem || (nextStatus === 'ENCERRADO' ? `${shift} encerrado!` : `${shift} aberto!`), 4500);
    } catch (error) {
      if (!goToLoginIfUnauthorized(error)) {
        showToast(error.message || 'Não foi possível alterar o status do turno.', 5000);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function applyShiftLockState() {
    const locked = isCurrentShiftClosedForOperator();
    if (el('newBatchButton')) el('newBatchButton').disabled = locked;
    if (el('deleteBatchButton')) {
      const hasOpenLots = activeLots.filter((lot) => !lotIsComplete(lot)).length > 0;
      el('deleteBatchButton').disabled = locked || !hasOpenLots;
    }
    if (locked) {
      if (el('addTripItemButton')) el('addTripItemButton').disabled = true;
      if (el('saveRecordButton')) el('saveRecordButton').disabled = true;
    } else if (el('saveRecordButton')) {
      el('saveRecordButton').disabled = false;
    }
  }

  function governanceForShift(shift = currentShift()) {
    const key = normalizeShiftLabel(shift);
    const shifts = (uiConfig && uiConfig.shifts) || cloneDefaultGovernance();
    const entry = shifts[key] || { coordinator: '', leadership: '' };
    return {
      coordinator: String(entry.coordinator || '').trim(),
      leadership: String(entry.leadership || '').trim()
    };
  }

  // B9 (P9): splash de abertura — ponte até a primeira tela.
  let splashReady = false;
  let splashHidden = false;
  let splashBrandTimer = null;

  // B9 (P9): barra de progresso real do boot — só avança quando o trabalho acontece.
  function setSplashStage(percent, status) {
    const bar = document.getElementById('splashProgressBar');
    const label = document.getElementById('splashStatus');
    if (bar) bar.style.width = `${percent}%`;
    if (label) label.textContent = status;
  }

  function hideSplash() {
    const splash = document.getElementById('splash');
    if (!splash || splashHidden) return;
    splashHidden = true;
    if (splashBrandTimer) { clearTimeout(splashBrandTimer); splashBrandTimer = null; }
    // A primeira tela entra com o padrão P3 (fade + translateY 8 px, 240 ms).
    const first = !el('loginView').hidden ? el('loginView') : el('appShell');
    if (first) {
      first.classList.add('splash-reveal');
      setTimeout(() => first.classList.remove('splash-reveal'), 300);
    }
    if (prefersReducedMotion()) { splash.remove(); return; }
    splash.classList.add('splash-hidden');
    setTimeout(() => splash.remove(), 480);
  }

  // B9 (P9): teto de 900 ms para o momento de marca — se o boot demorar,
  // a splash vira estado de carregamento real (a marca some, a barra fica).
  // O teto conta a partir do início do app.js (a primeira pintura precede
  // o parse por dezenas de ms num celular comum).
  function armSplashBrandCeiling() {
    if (splashBrandTimer || splashHidden) return;
    splashBrandTimer = setTimeout(() => {
      const splash = document.getElementById('splash');
      const label = document.getElementById('splashStatus');
      if (splash && !splashReady) {
        splash.classList.add('splash-loading');
        if (label) label.textContent = 'Carregando…';
      }
    }, 900);
  }

  // B9 (P9): validação visual do login — borda + shake no inválido, check verde no válido.
  function setLoginFieldState(input, state) {
    const label = input.closest('label');
    if (!label) return;
    label.classList.remove('field-valid', 'field-invalid');
    if (!state) return;
    // Força o reflow para o shake (ou o pop) re-disparar a cada validação.
    void input.offsetWidth;
    label.classList.add(state === 'valid' ? 'field-valid' : 'field-invalid');
  }

  function validateLoginField(input, { strict = false } = {}) {
    const value = input.value.trim();
    const isPin = input.id === 'loginPin';
    const valid = isPin ? /^\d{4}$/.test(value) : value === '' || /^[A-Za-z0-9._-]{3,30}$/.test(value);
    if (valid) {
      // Matrícula vazia é neutra (motorista não precisa dela) — sem check verde.
      setLoginFieldState(input, value === '' ? null : 'valid');
      return true;
    }
    // Enquanto digita, campo incompleto fica neutro; só o blur/submit marca inválido.
    if (strict && value !== '') setLoginFieldState(input, 'invalid');
    else setLoginFieldState(input, null);
    return false;
  }

  function loginError(message) {
    el('loginFeedback').textContent = message;
  }

  function showLogin(message = '') {
    if (pollingTimer) clearTimeout(pollingTimer);
    pollingTimer = null;
    DB.stopRealtime();
    session = null;
    SESSAO = null;
    DB.clearSession();
    el('appShell').hidden = true;
    el('loginView').hidden = false;
    el('loginPin').value = '';
    loginError(message);
    // B9 (P9): primeira tela pronta — a splash some aqui; o estado dos
    // campos volta a refletir os valores atuais (matrícula mantida, PIN limpo).
    splashReady = true;
    setSplashStage(100, 'Pronto');
    hideSplash();
    validateLoginField(el('loginMatricula'));
    validateLoginField(el('loginPin'));
    setTimeout(() => el('loginPin').focus(), 0);
  }

  function renderSessionHeader() {
    const roleLabel = isCoordinator() ? 'COORDENADOR' : profile();
    const showRole = roleLabel && roleLabel.toUpperCase() !== String(currentOperator()).toUpperCase();
    el('operatorSummary').innerHTML = `<span title="${escapeHtml(currentOperator())}">${escapeHtml(currentOperator())}</span>${showRole ? `
      <span class="user-role">${escapeHtml(roleLabel)}</span>` : ''}`;
    const general = isGeneralAdmin() || isCoordinator();
    el('shiftSummary').hidden = general;
    el('generalShiftSelect').hidden = !general;
    el('generalShiftSelect').value = currentShift();
    el('shiftSummary').textContent = currentShift();
  }

  function renderAccess() {
    const driver = isDriver();
    const admin = canOpenAdminViews();
    const cockpitAllowed = canOpenCockpit();
    const estoqueAllowed = canOpenEstoque();

    if (el('motoristaView')) el('motoristaView').hidden = !driver;
    if (el('bottomNav')) el('bottomNav').hidden = driver;

    document.querySelectorAll('.estoque-only').forEach((item) => { item.hidden = !estoqueAllowed; });
    document.querySelectorAll('.admin-only').forEach((item) => { item.hidden = !admin; });
    document.querySelectorAll('.cockpit-only').forEach((item) => { item.hidden = !cockpitAllowed; });
    document.querySelectorAll('.admin-general-only').forEach((item) => { item.hidden = !isGeneralAdmin(); });
    document.querySelectorAll('.admin-general-only input, .admin-general-only select, .admin-general-only textarea, .admin-general-only button')
      .forEach((control) => { control.disabled = !isGeneralAdmin(); });

    document.querySelectorAll('[data-view="estoque"]').forEach((item) => {
      item.setAttribute('aria-hidden', String(!estoqueAllowed));
      item.tabIndex = estoqueAllowed ? 0 : -1;
    });
    document.querySelectorAll('[data-view="cockpit"]').forEach((item) => {
      item.setAttribute('aria-hidden', String(!cockpitAllowed));
      item.tabIndex = cockpitAllowed ? 0 : -1;
    });
    document.querySelectorAll('[data-view="frotas"]').forEach((item) => {
      item.setAttribute('aria-hidden', String(!cockpitAllowed));
      item.tabIndex = cockpitAllowed ? 0 : -1;
    });
    document.querySelectorAll('[data-view="settings"]').forEach((item) => {
      item.setAttribute('aria-hidden', String(!admin));
      item.tabIndex = admin ? 0 : -1;
    });
    // COORDENADOR não tem Operação: aba some da navegação.
    document.querySelectorAll('[data-view="operation"]').forEach((item) => {
      item.hidden = isCoordinator();
      item.setAttribute('aria-hidden', String(isCoordinator()));
      item.tabIndex = isCoordinator() ? -1 : 0;
    });

    const visibleTabs = (isCoordinator() ? 0 : 1) + (estoqueAllowed ? 1 : 0) + (cockpitAllowed ? 2 : 0) + (admin ? 1 : 0);
    el('navInner').style.gridTemplateColumns = `repeat(${visibleTabs}, minmax(0, 1fr))`;

    renderSessionHeader();
    applyUserFormPermissions();
    applyResourceFormPermissions();

    if (driver) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      if (el('motoristaView')) el('motoristaView').classList.add('active');
      moveNavPill();
      return;
    }

    if ((!estoqueAllowed && el('estoqueView')?.classList.contains('active')) ||
        (!cockpitAllowed && (el('cockpitView').classList.contains('active') || el('frotasView')?.classList.contains('active'))) ||
        (!admin && el('settingsView').classList.contains('active')) ||
        (isCoordinator() && el('operationView').classList.contains('active'))) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      const fallbackView = isCoordinator() ? 'cockpit' : 'operation';
      el(isCoordinator() ? 'cockpitView' : 'operationView').classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) =>
        button.classList.toggle('active', button.dataset.view === fallbackView)
      );
    }
    moveNavPill();
  }

  function showApp() {
    el('loginView').hidden = true;
    el('appShell').hidden = false;
    // B9 (P9): primeira tela pronta — a splash some aqui, antes do sync
    // (loadAuthenticatedData), que roda em segundo plano depois dela.
    splashReady = true;
    setSplashStage(100, 'Pronto');
    hideSplash();
    renderAccess();
    if (isDriver()) {
      if (window.Frota && typeof Frota.init === 'function') {
        Frota.init(session, {});
      }
      return;
    }
    resetUserForm();
    resetResourceForm();
    mudarAba(isCoordinator() ? 'cockpit' : isEstoquista() ? 'estoque' : 'operation');
  }

  function goToLoginIfUnauthorized(error) {
    if (error && error.code === 'AUTH_REQUIRED') {
      showLogin('Sua sessão expirou ou foi revogada. Entre novamente.');
      return true;
    }
    if (error && error.code === 'FORBIDDEN') {
      showToast(error.message || 'Seu perfil não tem permissão para esta ação.', 5000);
      return true;
    }
    return false;
  }

  async function handleLogin(event) {
    event.preventDefault();
    const button = el('loginButton');
    const matricula = el('loginMatricula').value.trim();
    const pin = el('loginPin').value.trim();
    const turno = el('loginShift').value;

    if (!/^\d{4}$/.test(pin)) {
      loginError('Informe o PIN de exatamente 4 dígitos.');
      setLoginFieldState(el('loginPin'), 'invalid');
      return;
    }
    if (matricula && !/^[A-Za-z0-9._-]{3,30}$/.test(matricula)) {
      loginError('Informe uma matrícula válida ou deixe vazio se for motorista.');
      setLoginFieldState(el('loginMatricula'), 'invalid');
      return;
    }

    button.disabled = true;
    button.textContent = 'Entrando…';
    loginError('Validando acesso no banco...');
    try {
      const authenticated = await DB.authenticate({ Matricula: matricula, PIN: pin, Turno: turno });
      if (SINGLE_SHIFT_PROFILES.includes(String(authenticated.Perfil || '').toUpperCase())) {
        authenticated.Turno = authenticated.Turno_Vinculado;
      }
      if (authenticated.expiresIn) authenticated.expiresAt = Date.now() + authenticated.expiresIn * 1000;
      session = DB.setSession(authenticated);
      SESSAO = session;
      localStorage.setItem('byd_operator', currentOperator());
      localStorage.setItem('byd_shift', currentShift());
      el('loginFeedback').textContent = '';
      showApp();
      loadGovernanceConfig();
      await loadAuthenticatedData();
    } catch (error) {
      if (error.code === 'INVALID_CREDENTIALS') {
        loginError('Matrícula, PIN ou status inválido.');
        setLoginFieldState(el('loginPin'), 'invalid');
      } else {
        loginError(error.message || 'Falha ao autenticar.');
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Entrar no Sistema';
    }
  }

  async function loadAuthenticatedData() {
    renderAccess();
    try {
      // B5 (P4): esqueleto nas listas enquanto o primeiro sync busca os dados.
      beginListSkeletons();
      const snapshot = await DB.sincronizarLeitura();
      applySnapshot(snapshot);
      if (!snapshot.offline && !snapshot.partial) setLastRefreshTime();
    } catch (error) {
      if (goToLoginIfUnauthorized(error)) return;
      showToast(error.message || 'Não foi possível sincronizar os dados.');
      records = DB.getCache();
      guardarUsuariosSnapshot(DB.getCachedUsers());
      allResources = DB.getCachedResources();
      shiftControls = DB.getCachedShiftControls();
      stockBalances = typeof DB.getCachedEstoqueSaldo === 'function' ? DB.getCachedEstoqueSaldo() : safeJson('Estoque_Saldo', []);
      stockEntries = typeof DB.getCachedEntradasEstoque === 'function' ? DB.getCachedEntradasEstoque() : safeJson('Entradas_Estoque', []);
      hasStockTracking = stockBalances.length > 0;
      todosLotes = readCachedLots();
      activeLots = somenteExpedicao(todosLotes);
      const cachedProgress = DB.getLotProgress();
      lotProgress = cachedProgress.length ? cachedProgress : deriveLocalProgress();
      if (canOpenAdminViews()) adminUsers = offlineUsers();
    }
    const storedSession = DB.getSession() || session;
    if (storedSession && SINGLE_SHIFT_PROFILES.includes(String(storedSession.Perfil || '').toUpperCase())) {
      storedSession.Turno = storedSession.Turno_Vinculado;
    }
    session = storedSession;
    SESSAO = session;
    loadGovernanceConfig();
    if (isDriver()) {
      if (window.Frota && typeof Frota.init === 'function') {
        Frota.init(session, {
          Cadastro_Recursos_Turno: allResources,
          Frotas_Patio: DB.getCachedFrotasPatio(),
          Ciclos_Viagens: DB.getCachedCiclosViagens(),
          Config_Frota: DB.getCachedConfigFrota()
        });
      }
      startRealtimeAndPolling();
      return;
    }
    renderModelSelect();
    renderOperationResources();
    const restoredDraft = restoreTripDraft();
    renderLots();
    fillGovernanceForm();
    renderUsers();
    renderResources();
    refreshViews();
    if (restoredDraft) {
      showToast(`Carga em andamento restaurada (${tripItems.length} ${tripItems.length === 1 ? 'item' : 'itens'}).`, 3800);
    }
    startRealtimeAndPolling();
  }

  function guardarUsuariosSnapshot(users) {
    if (!Array.isArray(users)) return snapshotUsers;
    // Snapshot já vem sem PIN do db.js; a cópia sem PIN/pin é
    // cinto e suspensório para cache legado/CRUD local.
    snapshotUsers = users.map((user) => {
      const copia = { ...(user || {}) };
      delete copia.PIN;
      delete copia.pin;
      return copia;
    });
    return snapshotUsers;
  }

  function offlineUsers() {
    return visibleUsers(DB.getCachedUsers());
  }

  function visibleUsers(users) {
    if (isGeneralAdmin()) {
      const filter = el('userShiftFilter') ? el('userShiftFilter').value : 'ALL';
      if (filter === 'ALL') return users;
      return users.filter((u) => turnKey(u.Turno_Vinculado) === turnKey(filter));
    }
    if (isLeader()) {
      return users.filter((user) =>
        ['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA', 'LIDER_TURNO'].includes(String(user.Perfil).toUpperCase()) &&
        turnKey(user.Turno_Vinculado) === turnKey(linkedShift())
      );
    }
    return [];
  }

  function visibleResourcesForAdmin(resources) {
    if (isGeneralAdmin()) {
      const filter = el('resourceShiftFilter') ? el('resourceShiftFilter').value : 'ALL';
      if (filter === 'ALL') return resources;
      return resources.filter((r) => turnKey(r.Turno_Vinculado) === turnKey(filter));
    }
    if (isLeader()) {
      return resources.filter((r) => turnKey(r.Turno_Vinculado) === turnKey(linkedShift()));
    }
    return [];
  }

  function allowedResourcesForShift(tipo, targetShift = currentShift()) {
    const active = allResources.filter((r) =>
      String(r.Tipo).toUpperCase() === tipo &&
      String(r.Ativo).toUpperCase() === 'SIM'
    );
    if (targetShift === 'Geral') {
      return active;
    }
    const shiftKey = turnKey(targetShift);
    return active.filter((r) => {
      const resTurn = turnKey(r.Turno_Vinculado);
      return resTurn === shiftKey || resTurn === 'TODOS';
    });
  }

  function renderOperationResources() {
    const shift = currentShift();
    const drivers = allowedResourcesForShift('MOTORISTA', shift);
    const fleets = allowedResourcesForShift('FROTA', shift);

    const driverSelect = el('driverInput');
    const fleetSelect = el('fleetInput');
    if (!driverSelect || !fleetSelect) return;
    const prevDriver = driverSelect.value;
    const prevFleet = fleetSelect.value;

    const formatOptionLabel = (item) =>
      shift === 'Geral' ? `${item.Nome} (${item.Turno_Vinculado})` : item.Nome;
    // Visão do operador limpa: chips/select mostram só o primeiro
    // nome. A identidade completa (nome + matrícula + turno) segue
    // interna na gravação/contagem/bloqueio (createTripPayload);
    // o VALUE continua sendo o Nome do recurso.
    const identidadePorRecurso = new Map(drivers.map((item) => [
      item,
      window.Util.resolverIdentidadeMotoristaLancamento(
        item, snapshotUsers, shift === 'Geral' ? item.Turno_Vinculado : shift)
    ]));
    const rotuloMotorista = (item) => {
      const identidade = identidadePorRecurso.get(item);
      const primeiroNome = String(item.Nome || '').trim().split(/\s+/)[0] || item.Nome;
      return primeiroNome +
        (identidade && !identidade.ok ? ' ⚠' : '') +
        (shift === 'Geral' ? ` (${item.Turno_Vinculado})` : '');
    };
    const motoristasDivergentes = new Set(drivers
      .filter((item) => !identidadePorRecurso.get(item).ok)
      .map((item) => item.Nome)).size;

    driverSelect.replaceChildren(
      new Option(drivers.length ? 'Selecione o motorista...' : `Nenhum motorista ativo no ${shift}`, ''),
      ...drivers.map((item) => new Option(rotuloMotorista(item), item.Nome))
    );
    if (drivers.some((d) => d.Nome === prevDriver)) driverSelect.value = prevDriver;

    fleetSelect.replaceChildren(
      new Option(fleets.length ? 'Selecione a frota...' : `Nenhuma frota ativa no ${shift}`, ''),
      ...fleets.map((item) => new Option(formatOptionLabel(item), item.Nome))
    );
    if (fleets.some((f) => f.Nome === prevFleet)) fleetSelect.value = prevFleet;

    renderResourceChips('driverChips', drivers, 'driverInput', rotuloMotorista);
    renderResourceChips('fleetChips', fleets, 'fleetInput');

    const hint = el('resourceLockHint');
    if (hint) {
      hint.textContent = (!drivers.length || !fleets.length)
        ? `Atenção: peça ao líder do ${shift} ou ao Admin Geral para cadastrar motoristas e frotas em Configurações.`
        : `Exibindo apenas motoristas (${drivers.length}) e frotas (${fleets.length}) autorizados para ${shift}.` +
          (motoristasDivergentes
            ? ` ⚠ ${motoristasDivergentes} motorista(s) com cadastro divergente (recurso × usuário): o lançamento deles fica bloqueado até a liderança corrigir em Cadastros.`
            : '');
    }
  }

  function renderResourceChips(containerId, items, selectId, labelFor) {
    const chipsHost = el(containerId);
    const select = el(selectId);
    if (!chipsHost || !select) return;
    const rotulo = typeof labelFor === 'function' ? labelFor : (item) => item.Nome;
    chipsHost.innerHTML = items.map((item) =>
      `<button class="chip${select.value === item.Nome ? ' selected' : ''}" type="button" data-choice="${escapeHtml(item.Nome)}">${escapeHtml(rotulo(item))}</button>`
    ).join('');
    chipsHost.onclick = (event) => {
      const button = event.target.closest('[data-choice]');
      if (!button) return;
      select.value = button.dataset.choice;
      chipsHost.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('selected', chip === button));
      persistTripDraft();
    };
    select.onchange = () => {
      chipsHost.querySelectorAll('.chip').forEach((chip) =>
        chip.classList.toggle('selected', chip.dataset.choice === select.value)
      );
      persistTripDraft();
    };
  }

  function rotuloMotoristaSelecionado() {
    const driver = el('driverInput') ? el('driverInput').value.trim() : '';
    if (!driver) return driver;
    return driver.trim().split(/\s+/)[0] || driver;
  }

  function applySnapshot(snapshot) {
    if (!snapshot) return false;
    if (!window.Util.aceitarSnapshot(appliedSnapshotGeneration, snapshot)) return false;
    const geracao = window.Util.geracaoSnapshot(snapshot);
    if (geracao !== null) appliedSnapshotGeneration = geracao;
    latestSnapshot = snapshot;
    const storedSession = DB.getSession() || session;
    if (storedSession && SINGLE_SHIFT_PROFILES.includes(String(storedSession.Perfil || '').toUpperCase())) {
      storedSession.Turno = storedSession.Turno_Vinculado;
    }
    session = storedSession;
    SESSAO = session;
    if (Array.isArray(snapshot.TB_Apontamentos)) {
      records = snapshot.TB_Apontamentos;
      // Lancamento local confirmado/enfileirado agora nao some
      // porque uma leitura comecou antes dele e voltou sem ele:
      // preserva por 3 min ate o snapshot incluir (ou estornar).
      const agoraLocal = Date.now();
      const idsSnapshot = new Map(records.map((r) => [String(r.ID_Apontamento || ''), r]));
      recentLocalRecords.forEach((entrada, id) => {
        const doSnapshot = idsSnapshot.get(id);
        if (doSnapshot || agoraLocal - entrada.em > 3 * 60000) {
          recentLocalRecords.delete(id);
          return;
        }
        records = [entrada.record, ...records];
      });
    }
    if (Array.isArray(snapshot.Cadastro_Recursos_Turno)) allResources = snapshot.Cadastro_Recursos_Turno;
    if (Array.isArray(snapshot.Cadastro_Modelos)) applyModels(snapshot.Cadastro_Modelos);
    if (Array.isArray(snapshot.Controle_Turnos)) shiftControls = snapshot.Controle_Turnos;
    if (Array.isArray(snapshot.Estoque_Saldo)) {
      stockBalances = snapshot.Estoque_Saldo;
      hasStockTracking = (!snapshot.offline && !(snapshot.partialTables || []).includes('estoque_saldo')) || stockBalances.length > 0;
    }
    if (Array.isArray(snapshot.Entradas_Estoque)) {
      stockEntries = snapshot.Entradas_Estoque;
    }
    if (Array.isArray(snapshot.Avarias_Turno)) {
      avariasTurno = snapshot.Avarias_Turno;
    }
    // Sync parcial de lotes: a lista veio do cache, não é autoritativa.
    const hasAuthoritativeLots = !snapshot.offline && !(snapshot.partialTables || []).includes('lotes') && Array.isArray(snapshot.Cadastro_Lista_Lotes);
    if (Array.isArray(snapshot.Cadastro_Lista_Lotes)) {
      todosLotes = mergeLotCollections(snapshot.Cadastro_Lista_Lotes, todosLotes, hasAuthoritativeLots);
      activeLots = somenteExpedicao(todosLotes);
      persistLots();
    } else {
      todosLotes = readCachedLots();
      activeLots = somenteExpedicao(todosLotes);
    }
    if (Array.isArray(snapshot.Progresso_Lotes) && snapshot.Progresso_Lotes.length) {
      lotProgress = mergeSnapshotProgress(snapshot.Progresso_Lotes);
    } else {
      lotProgress = deriveLocalProgress();
    }
    if (hasAuthoritativeLots) {
      // Chave canônica dos dois lados: montar "modelo|nome cru" aqui
      // descartava o progresso de lote com nome não canônico
      // (SA2/SA6 27 gravado como "27"/"SA6 27"): Cockpit mostrava
      // Piso 0 com Est cheio, mesmo com enviado no banco.
      const allowedKeys = new Set(activeLots.map((lot) =>
        window.Util.chaveLote(lot.model, lot.name)
      ));
      lotProgress = lotProgress.filter((progress) => allowedKeys.has(progressKey(progress)));
    }
    localStorage.setItem('Progresso_Lotes', JSON.stringify(lotProgress));
    if (Array.isArray(snapshot.Config_Usuarios)) {
      guardarUsuariosSnapshot(snapshot.Config_Usuarios);
      adminUsers = visibleUsers(snapshotUsers);
    } else if (canOpenAdminViews()) adminUsers = offlineUsers();
    adminDataOffline = Boolean(snapshot.offline) || (snapshot.partialTables || []).includes('usuarios');

    if (window.Frota && typeof Frota.updateFromSnapshot === 'function') {
      Frota.updateFromSnapshot(snapshot);
    }
    if (window.Estoque && typeof Estoque.init === 'function') {
      Estoque.init(session, buildCurrentSnapshot());
    }

    renderAccess();
    if (isDriver()) return true;
    if (!hasAuthoritativeLots) mergeExistingLots(lotProgress);
    renderOperationResources();
    renderUsers();
    renderResources();
    renderLots();
    return true;
  }

  function readCachedLots() {
    return mergeLotCollections([], [
      ...safeJson('Cadastro_Lista_Lotes', []),
      ...safeJson(LOCAL_LOTS_KEY, []),
      ...safeJson(LOTS_KEY, [])
    ]);
  }

  function persistAdminCache() {
    const cached = DB.getAdminCache() || {};
    DB.setAdminCache({ ...cached, users: adminUsers, resources: allResources, models: modelList(), records });
  }

  function normalizeModelKey(model) {
    const normalized = window.Util.normalizarModeloBase(model);
    if (!normalized) return '';
    // Modelo criado no cadastro (fora do catálogo de reserva) é ele
    // mesmo; a reserva continua só reserva.
    return Object.keys(CATALOG).find((key) => key.toUpperCase() === normalized) || normalized;
  }

  function modelList() {
    return Object.entries(CATALOG).map(([Modelo_Base, definition]) => ({
      Modelo_Base,
      Componentes: definition.components.map((component) => ({ Nome: component.name, Meta: component.meta })),
      Total_Meta: definition.total
    }));
  }

  function applyModels(models) {
    if (!Array.isArray(models) || !models.length) return;
    const next = cloneCatalog(DEFAULT_CATALOG);
    models.forEach((item) => {
      const key = normalizeModelKey(item.Modelo_Base);
      if (!key || !Array.isArray(item.Componentes) || !item.Componentes.length) return;
      const components = item.Componentes
        .map((component) => ({
          name: String(component.Nome || '').trim(),
          meta: Number(component.Meta)
        }))
        .filter((component) => component.name && Number.isInteger(component.meta) && component.meta > 0);
      if (!components.length || components.length > 4) return;
      const total = components.reduce((sum, component) => sum + component.meta, 0);
      next[key] = { total, components };
    });
    CATALOG = next;
  }

  function normalizeProgressMeta(progress) {
    const model = normalizeModelKey(progress.Modelo_Base);
    const definition = CATALOG[model];
    const existingItems = Array.isArray(progress.Itens) ? progress.Itens : [];
    const sentByComponent = new Map();
    existingItems.forEach((item) => {
      const chave = window.Util.normNomeChave(item.Componente);
      sentByComponent.set(chave, (sentByComponent.get(chave) || 0) + (Number(item.Enviado) || 0));
    });
    const sentFromItems = existingItems.reduce((sum, item) => sum + (Number(item.Enviado) || 0), 0);
    const sent = Math.max(Number(progress.Total_Enviado) || 0, sentFromItems);
    if (Number(progress.Total_Meta) > 0) {
      const total = Number(progress.Total_Meta);
      const items = existingItems.map((item) => ({
        ...item,
        Saldo: Math.max(0, (Number(item.Meta) || 0) - (Number(item.Enviado) || 0))
      }));
      return {
        ...progress,
        Itens: items,
        Total_Enviado: sent,
        Total_Saldo: Math.max(0, total - sent),
        Concluido: sent >= total
      };
    }
    if (!definition || definition.total <= 0) {
      return { ...progress, Total_Meta: 0, Total_Enviado: sent, Concluido: false };
    }
    const items = definition.components.map((component) => {
      const enviado = sentByComponent.get(window.Util.normNomeChave(component.name)) || 0;
      return {
        Componente: component.name,
        Meta: component.meta,
        Enviado: enviado,
        Saldo: Math.max(0, component.meta - enviado)
      };
    });
    return {
      ...progress,
      Itens: items,
      Total_Meta: definition.total,
      Total_Enviado: sent,
      Total_Saldo: Math.max(0, definition.total - sent),
      Concluido: sent >= definition.total
    };
  }

  function progressKey(progress) {
    return window.Util.chaveLote(progress.Modelo_Base, progress.Nome_Lote);
  }

  function mergeSnapshotProgress(remoteRows) {
    const remote = remoteRows.map(normalizeProgressMeta);
    const derived = deriveLocalProgress().map(normalizeProgressMeta);
    const activeKeys = new Set(activeLots.map((lot) =>
      window.Util.chaveLote(lot.model, lot.name)
    ));
    const pendingIds = new Set();
    DB.getQueue().forEach((item) => {
      if (Array.isArray(item.itens)) {
        item.itens.forEach((record) => {
          if (record.ID_Apontamento) pendingIds.add(String(record.ID_Apontamento));
        });
      } else if (item.ID_Apontamento) {
        pendingIds.add(String(item.ID_Apontamento));
      }
    });
    const pendingKeys = new Set(records.filter((record) => pendingIds.has(String(record.ID_Apontamento)))
      .map((record) => window.Util.chaveLote(record.Modelo_Base, record.Nome_Lote)));
    const derivedByKey = new Map(derived.map((progress) => [progressKey(progress), progress]));
    const merged = remote.map((progress) => {
      const key = progressKey(progress);
      return pendingKeys.has(key) ? derivedByKey.get(key) || progress : progress;
    });
    const mergedKeys = new Set(merged.map(progressKey));
    derived.forEach((progress) => {
      const key = progressKey(progress);
      if (!mergedKeys.has(key) && (activeKeys.has(key) || pendingKeys.has(key))) {
        merged.push(progress);
        mergedKeys.add(key);
      }
    });
    return merged;
  }

  function deriveLocalProgress() {
    const groups = new Map();
    function ensure(name, model, lot = null) {
      const key = window.Util.chaveLote(model, name);
      if (!groups.has(key)) {
        const definition = CATALOG[normalizeModelKey(model)];
        groups.set(key, {
          ID_Lote: lot && lot.id || '',
          Nome_Lote: String(name || '').trim(),
          Modelo_Base: String(model || '').trim(),
          Turno_Vinculado: lot && lot.shift || '',
          Data_Criacao: lot && lot.createdAt || '',
          Itens: (definition?.components || []).map((component) => ({
            Componente: component.name,
            Meta: component.meta,
            Enviado: 0,
            Saldo: component.meta
          })),
          MovidoHoje: false
        });
      }
      return groups.get(key);
    }
    activeLots.forEach((lot) => ensure(lot.name, lot.model, lot));
    records.forEach((record) => {
      const progress = ensure(record.Nome_Lote, record.Modelo_Base);
      if (normalizeDate(record.Data_Ref, record.DataHora, record.Turno) === dateRef(new Date(), record.Turno)) progress.MovidoHoje = true;
      if (record.Status === 'ESTORNADO') return;
      const component = progress.Itens.find((item) =>
        window.Util.normNomeChave(item.Componente) === window.Util.normNomeChave(record.Componente)
      );
      if (component) component.Enviado += Number(record.Qtd_Enviada) || 0;
    });
    return [...groups.values()].map((progress) => {
      progress.Itens.forEach((item) => { item.Saldo = Math.max(0, item.Meta - item.Enviado); });
      progress.Total_Meta = progress.Itens.reduce((sum, item) => sum + item.Meta, 0);
      progress.Total_Enviado = progress.Itens.reduce((sum, item) => sum + item.Enviado, 0);
      progress.Total_Saldo = progress.Itens.reduce((sum, item) => sum + item.Saldo, 0);
      progress.Concluido = progress.Total_Meta > 0 && progress.Total_Enviado >= progress.Total_Meta;
      return progress;
    });
  }

  function currentLot() {
    return activeLots.find((lot) => lot.id === selectedLotId) || null;
  }

  function persistLots() {
    const rows = (todosLotes.length ? todosLotes : activeLots).map((lot) => ({
      ID_Lote: lot.id,
      Nome_Lote: lot.name,
      Modelo_Base: lot.model,
      Turno_Vinculado: /^Turno\s+/i.test(lot.shift || '') ? lot.shift : `Turno ${lot.shift || 'A'}`,
      Ativo: 'SIM',
      Data_Criacao: lot.createdAt,
      createdLocalAt: lot.createdLocalAt || 0
    }));
    localStorage.setItem(LOTS_KEY, JSON.stringify(activeLots));
    localStorage.setItem(LOCAL_LOTS_KEY, JSON.stringify(rows));
    localStorage.setItem('Cadastro_Lista_Lotes', JSON.stringify(rows));
  }

  function mergeExistingLots(progressRows) {
    let changed = false;
    progressRows.forEach((progress) => {
      const model = normalizeModelKey(progress.Modelo_Base);
      const name = String(progress.Nome_Lote || '').trim();
      if (!model || !name || progressIsComplete(progress)) return;
      if (ehLoteEstoque(model, name)) return;
      const exists = activeLots.some((lot) =>
        window.Util.mesmoLoteCanonico(lot.model, lot.name, model, name)
      );
      if (!exists) {
        activeLots.push({
          id: progress.ID_Lote || `SHEET-${name.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}-${model}`,
          name,
          model,
          createdAt: progress.Data_Criacao || new Date().toISOString(),
          shift: progress.Turno_Vinculado || currentShift()
        });
        changed = true;
      }
    });
    if (changed) persistLots();
  }

  function renderLots() {
    const select = el('activeLotSelect');
    const deleteBtn = el('deleteBatchButton');
    const lots = activeLots.filter((lot) => !lotIsComplete(lot));
    if (!lots.length) {
      select.replaceChildren(new Option('Nenhum lote • crie um novo', ''));
      selectedLotId = '';
      localStorage.removeItem(SELECTED_LOT_KEY);
      if (deleteBtn) deleteBtn.disabled = true;
      renderSelectedLot();
      applyShiftLockState();
      return;
    }
    select.replaceChildren(...lots.map((lot) => new Option(
      `${window.Util.rotuloLote(lot.model, lot.name)} · ${lot.shift || 'Lote andando'}`,
      lot.id
    )));
    if (!lots.some((lot) => lot.id === selectedLotId)) selectedLotId = lots[lots.length - 1].id;
    select.value = selectedLotId;
    localStorage.setItem(SELECTED_LOT_KEY, selectedLotId);
    if (deleteBtn) deleteBtn.disabled = isCurrentShiftClosedForOperator();
    renderSelectedLot();
    applyShiftLockState();
  }

  function lotProgressFor(lot) {
    if (!lot) return null;
    return lotProgress.find((progress) =>
      window.Util.mesmoLoteCanonico(progress.Modelo_Base, progress.Nome_Lote, lot.model, lot.name)
    ) || null;
  }

  function progressItemFor(lot, componentName) {
    if (!lot) return null;
    // Grafias diferentes do mesmo lote: soma o enviado dos
    // progressos distintos, sem repetir o mesmo progresso.
    const c = window.Util.normNomeChave(componentName);
    const vistos = new Set();
    let achou = null;
    lotProgress.forEach((progress) => {
      if (!window.Util.mesmoLoteCanonico(progress.Modelo_Base, progress.Nome_Lote, lot.model, lot.name)) return;
      const pKey = `${progress.ID_Lote || ''}|${String(progress.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}`;
      if (vistos.has(pKey)) return;
      vistos.add(pKey);
      (Array.isArray(progress.Itens) ? progress.Itens : []).forEach((item) => {
        if (window.Util.normNomeChave(item.Componente) !== c) return;
        if (!achou) achou = { ...item, Enviado: 0 };
        achou.Enviado += Number(item.Enviado) || 0;
        achou.Meta = Math.max(Number(achou.Meta) || 0, Number(item.Meta) || 0);
      });
    });
    return achou;
  }

  function sentForLotComponent(lot, componentName) {
    const progressItem = progressItemFor(lot, componentName);
    if (progressItem) return Number(progressItem.Enviado) || 0;
    const chave = window.Util.chaveComponenteLote(lot.model, lot.name, componentName);
    return records.reduce((sum, record) => {
      const same = window.Util.chaveComponenteLote(record.Modelo_Base, record.Nome_Lote, record.Componente) === chave;
      return sum + (same && record.Status !== 'ESTORNADO' ? Number(record.Qtd_Enviada) || 0 : 0);
    }, 0);
  }

  function stagedQuantity(lot, componentName) {
    const chave = window.Util.chaveComponenteLote(lot.model, lot.name, componentName);
    return tripItems.reduce((sum, item) =>
      sum + (window.Util.chaveComponenteLote(item.Modelo_Base, item.Nome_Lote, item.Componente) === chave
        ? Number(item.Qtd_Enviada) || 0 : 0), 0);
  }

  function stockRowForLotComponent(lot, componentName) {
    if (!lot || !componentName) return null;
    // Funde grafias do lote somando saldo, igual Cockpit/Estoque.
    return window.Util.somarSaldoComponente(stockBalances, lot.model, lot.name, componentName);
  }

  function stockAvailableForLotComponent(lot, componentName) {
    const row = stockRowForLotComponent(lot, componentName);
    if (!row) return hasStockTracking ? -stagedQuantity(lot, componentName) : Infinity;
    return (Number(row.Em_Estoque) || 0) - stagedQuantity(lot, componentName);
  }

  function componentMetaSaldo(lot, component) {
    if (materialFinalizadoOperacao(lot.model, lot.name, component.name)) return 0;
    return Math.max(0, component.meta - sentForLotComponent(lot, component.name) - stagedQuantity(lot, component.name));
  }

  function componentSaldo(lot, component) {
    return componentMetaSaldo(lot, component);
  }

  function lotFinalizadoOperacao(modelo, nome) {
    try {
      const cfg = (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
        ? DB.getCachedConfigFrota() : null;
      return window.Util.loteEstaFinalizado(cfg?.lotes_finalizados || [], modelo, nome);
    } catch (_) { return false; }
  }

  // Material finalizado legado (leitura compativel, Eric 15/12):
  // registros antigos seguem bloqueando lancamento e completando
  // a saida ate a meta; nao ha mais finalizar/reabrir material.
  function materialFinalizadoOperacao(modelo, nome, componente) {
    try {
      const cfg = (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
        ? DB.getCachedConfigFrota() : null;
      return window.Util.materialEstaFinalizado(
        cfg?.materiais_finalizados || [], modelo, nome, componente);
    } catch (_) { return false; }
  }

  function lotIsComplete(lot) {
    // Lote finalizado pela lideranca sai do select/pendentes da
    // Operacao igual lote concluido (Eric 14/12 18:47).
    if (lotFinalizadoOperacao(lot.model, lot.name)) return true;
    const progress = lotProgressFor(lot);
    const total = progress && Number(progress.Total_Meta) > 0
      ? Number(progress.Total_Meta)
      : Number(CATALOG[normalizeModelKey(lot.model)]?.total) || 0;
    if (total <= 0) return false;
    const itemSent = progress && Array.isArray(progress.Itens)
      ? progress.Itens.reduce((sum, item) => sum + (Number(item.Enviado) || 0), 0)
      : 0;
    const sent = Math.max(
      progress ? Number(progress.Total_Enviado) || 0 : 0,
      itemSent,
      progress ? 0 : records.reduce((sum, record) => {
        const sameLot = window.Util.mesmoLoteCanonico(
          record.Modelo_Base, record.Nome_Lote, lot.model, lot.name);
        return sum + (sameLot && record.Status !== 'ESTORNADO' ? Number(record.Qtd_Enviada) || 0 : 0);
      }, 0)
    );
    if (sent >= total) return true;
    const definition = CATALOG[normalizeModelKey(lot.model)];
    return Boolean(definition && definition.components.length &&
      definition.components.every((component) =>
        materialFinalizadoOperacao(lot.model, lot.name, component.name) ||
        sentForLotComponent(lot, component.name) >= component.meta));
  }

  function progressIsComplete(progress) {
    const model = normalizeModelKey(progress.Modelo_Base);
    const total = Number(progress.Total_Meta) > 0
      ? Number(progress.Total_Meta)
      : Number(CATALOG[model]?.total) || 0;
    const sentFromItems = Array.isArray(progress.Itens)
      ? progress.Itens.reduce((sum, item) => sum + (Number(item.Enviado) || 0), 0)
      : 0;
    const sent = Math.max(Number(progress.Total_Enviado) || 0, sentFromItems);
    if (total > 0 && sent >= total) return true;
    return Array.isArray(progress.Itens) && progress.Itens.length > 0 &&
      progress.Itens.every((item) =>
        materialFinalizadoOperacao(progress.Modelo_Base, progress.Nome_Lote, item.Componente) ||
        (Number(item.Enviado) || 0) >= (Number(item.Meta) || 0));
  }

  function renderSelectedLot() {
    const lot = currentLot();
    const grid = el('componentGrid');
    if (!lot) {
      el('batchMeta').innerHTML = '<span class="meta-badge">Lote não selecionado</span>';
      grid.innerHTML = '<div class="empty-state u-1b9b41ec"><strong class="empty-state-title">Nenhum lote selecionado</strong><p class="empty-state-text">Crie um lote para carregar os componentes do catálogo.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="new-batch">' + iconSvg('plus', 16) + ' Criar lote</button></div>';
      el('componentMetaLabel').textContent = 'AGUARDANDO LOTE';
      selectedComponent = '';
      updateQuantityDisplay();
      return;
    }
    const definition = CATALOG[normalizeModelKey(lot.model)];
    if (!definition) {
      grid.innerHTML = '<div class="empty-state u-1b9b41ec"><strong class="empty-state-title">Modelo sem catálogo</strong><p class="empty-state-text">Este modelo não tem metas cadastradas. Sincronize para buscar o catálogo atualizado.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }
    el('batchMeta').innerHTML = `
      <span class="meta-badge">MODELO <strong>${escapeHtml(lot.model)}</strong></span>
      <span class="meta-badge">META TOTAL <strong>${definition.total} paletes</strong></span>
      <span class="meta-badge">COMPONENTES <strong>${definition.components.length}</strong></span>`;
    if (!definition.components.some((component) => component.name === selectedComponent) ||
        componentSaldo(lot, definition.components.find((component) => component.name === selectedComponent)) <= 0) {
      const next = definition.components.find((component) => componentSaldo(lot, component) > 0);
      selectedComponent = next ? next.name : definition.components[0].name;
    }
    grid.innerHTML = definition.components.map((component) => {
      const faltaLote = componentMetaSaldo(lot, component);
      const emEstoque = stockAvailableForLotComponent(lot, component.name);
      const stockTag = hasStockTracking
        ? ` · <span class="meta-unit">ESTOQUE ${emEstoque < 0 ? `<span class="u-abdc25d3">${emEstoque}</span>` : emEstoque}</span>`
        : '';
      return `
      <button class="component-button${component.name === selectedComponent ? ' selected' : ''}" type="button" data-component="${escapeHtml(component.name)}" ${faltaLote <= 0 ? 'disabled' : ''}>
        <span class="component-name">${escapeHtml(component.name)}${materialFinalizadoOperacao(lot.model, lot.name, component.name) ? ' <span class="status-tag ok">Finalizado</span>' : ''}</span>
        <span class="component-target"><span class="meta-unit">META ${component.meta}</span> · <span class="meta-unit">ENVIADO ${materialFinalizadoOperacao(lot.model, lot.name, component.name) ? Math.max(component.meta, sentForLotComponent(lot, component.name)) : sentForLotComponent(lot, component.name)}</span> · <span class="meta-unit">SALDO ${faltaLote}</span>${stockTag}</span>
      </button>`;
    }).join('');
    renderQuantityControls();
  }

  function renderQuantityControls() {
    const lot = currentLot();
    const definition = lot && CATALOG[normalizeModelKey(lot.model)];
    const component = definition && definition.components.find((item) => item.name === selectedComponent);
    const saldo = lot && component ? componentSaldo(lot, component) : 0;
    const emEstoque = lot && component ? stockAvailableForLotComponent(lot, component.name) : 0;
    // Revisão mobile (11/12): cada métrica é uma unidade que não quebra no
    // meio — o "0" não fica sozinho na linha de baixo (D6). Valores numéricos.
    el('componentMetaLabel').innerHTML = component
      ? (hasStockTracking ? `<span class="meta-unit">META ${component.meta}</span> · <span class="meta-unit">SALDO ${saldo}</span> · <span class="meta-unit">ESTOQUE ${emEstoque}</span>` : `<span class="meta-unit">META ${component.meta}</span> · <span class="meta-unit">SALDO ${saldo}</span>`)
      : 'SELECIONE O MATERIAL';
    el('metaCompleteButton').innerHTML = iconSvg('check', 16) + ` COMPLETAR SALDO (${saldo})`;
    el('metaCompleteButton').disabled = saldo <= 0;
    updateQuantityDisplay();
  }

  function updateQuantityDisplay() {
    el('quantityInput').value = String(quantity);
    const lot = currentLot();
    const definition = lot && CATALOG[normalizeModelKey(lot.model)];
    const component = definition && definition.components.find((item) => item.name === selectedComponent);
    const saldo = lot && component ? componentSaldo(lot, component) : 0;
    const emEstoque = lot && component ? stockAvailableForLotComponent(lot, component.name) : 0;
    const warning = el('quantityWarning');
    const exceedsMeta = quantity > saldo;
    const willDivergeStock = hasStockTracking && lot && component && !exceedsMeta && quantity > 0 && (emEstoque - quantity) < 0;
    const locked = isCurrentShiftClosedForOperator();

    if (exceedsMeta) {
      warning.textContent = `Quantidade excede o saldo pendente do lote (${saldo} paletes).`;
    } else if (willDivergeStock) {
      const diff = emEstoque - quantity;
      warning.textContent = `Divergência de estoque (${diff} paletes): lançamento liberado; o Estoquista será alertado para conferir a entrada.`;
    } else {
      warning.textContent = '';
    }
    warning.classList.toggle('visible', exceedsMeta || willDivergeStock);
    el('addTripItemButton').disabled = locked || !lot || !component || quantity <= 0 || exceedsMeta;
  }

  // Skeleton compartilhado (util.js, Pacote 3); app usa atualização no lugar.
  const maybeShowSkeleton = (container) => window.Util.maybeShowSkeleton(container);
  const setContainerHtml = (container, html) => window.Util.setContainerHtml(container, html, { inPlace: true });

  function beginListSkeletons() {
    if (isDriver()) return;
    maybeShowSkeleton(el('pendingLotsList'));
    maybeShowSkeleton(el('historyList'));
    if (window.Cockpit && typeof Cockpit.showLoading === 'function') Cockpit.showLoading();
  }

  function renderPendingLots() {
    const container = el('pendingLotsList');
    const pending = lotProgress.filter((progress) =>
      !progressIsComplete(progress) &&
      !lotFinalizadoOperacao(progress.Modelo_Base, progress.Nome_Lote));
    if (!pending.length) {
      setContainerHtml(container, '<div class="empty-state"><strong class="empty-state-title">Pátio zerado ✓</strong><p class="empty-state-text">Todos os lotes foram concluídos e baixados automaticamente.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="new-batch">' + iconSvg('plus', 16) + ' Criar lote</button></div>');
      return;
    }
    const pendingVisiveis = pending.filter((progress) =>
      (Array.isArray(progress.Itens) ? progress.Itens : []).some((item) =>
        Number(item.Saldo) > 0 &&
        !materialFinalizadoOperacao(progress.Modelo_Base, progress.Nome_Lote, item.Componente)));
    if (!pendingVisiveis.length) {
      setContainerHtml(container, '<div class="empty-state"><strong class="empty-state-title">Pátio zerado ✓</strong><p class="empty-state-text">Todos os lotes foram concluídos e baixados automaticamente.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="new-batch">' + iconSvg('plus', 16) + ' Criar lote</button></div>');
      return;
    }
    setContainerHtml(container, pendingVisiveis.map((progress) => {
      const progressIndex = lotProgress.indexOf(progress);
      const lot = activeLots.find((candidate) =>
        window.Util.mesmoLoteCanonico(candidate.model, candidate.name, progress.Modelo_Base, progress.Nome_Lote)
      ) || {
        id: progress.ID_Lote || `SHEET-${progressIndex}`,
        name: progress.Nome_Lote,
        model: progress.Modelo_Base,
        shift: progress.Turno_Vinculado
      };
      const components = Array.isArray(progress.Itens)
        ? progress.Itens.filter((item) => Number(item.Saldo) > 0 &&
            !materialFinalizadoOperacao(progress.Modelo_Base, progress.Nome_Lote, item.Componente))
        : [];
      const hasDivergence = hasStockTracking && components.some((item) => stockAvailableForLotComponent(lot, item.Componente) < 0);
      return `<article class="pending-lot${hasDivergence ? ' row-exception' : ''}">
        <h3 class="pending-lot-title">${escapeHtml(window.Util.rotuloLote(progress.Modelo_Base, progress.Nome_Lote))}${progress.Turno_Vinculado ? ` · ${escapeHtml(progress.Turno_Vinculado)}` : ''}</h3>
        ${components.map((item) => {
          const meta = Number(item.Meta) || 0;
          const sent = Number(item.Enviado) || 0;
          const balance = Number(item.Saldo) || 0;
          const percent = meta > 0 ? Math.min(100, (sent / meta) * 100) : 0;
          const emEstoque = hasStockTracking ? stockAvailableForLotComponent(lot, item.Componente) : null;
          const disp = Math.max(0, balance - stagedQuantity(lot, item.Componente));
          const stockLabel = hasStockTracking
            ? ` (Estoque: ${emEstoque < 0 ? `<span class="u-abdc25d3">${emEstoque}</span>` : emEstoque})`
            : '';
          return `<button class="pending-component" type="button" data-progress-index="${progressIndex}" data-component="${escapeHtml(item.Componente)}">
            <span class="saldo-row"><span class="saldo-name">${escapeHtml(item.Componente)}</span><span class="saldo-send">Enviar ${disp}</span></span>
            <span class="saldo-nums">${sent}/${meta} enviados · faltam ${balance}${stockLabel}</span>
            <span class="pending-track"><span style="width:${percent}%"></span></span>
          </button>`;
        }).join('')}
      </article>`;
    }).join(''));
  }

  function renderTripItems() {
    const container = el('tripItemsList');
    const total = tripItems.reduce((sum, item) => sum + (Number(item.Qtd_Enviada) || 0), 0);
    el('tripSummary').textContent = `${tripItems.length} ${tripItems.length === 1 ? 'item' : 'itens'} | ${total} paletes`;
    if (!tripItems.length) {
      container.innerHTML = `<div class="empty-state"><strong class="empty-state-title">Carga vazia</strong><p class="empty-state-text">Adicione um ou mais materiais para montar a carga.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="scroll-components">Escolher material</button></div>`;
      return;
    }
    container.innerHTML = tripItems.map((item, index) => {
      return `
      <article class="trip-item">
        <div>
          <h4 class="trip-item-title">${escapeHtml(window.Util.rotuloLote(item.Modelo_Base, item.Nome_Lote))} · ${escapeHtml(item.Componente)}</h4>
          <p class="trip-item-meta">${escapeHtml(item.Modelo_Base)} · ${Number(item.Qtd_Enviada)} paletes</p>
        </div>
        <button class="button button-danger remove-trip-item" type="button" data-index="${index}" aria-label="Remover item da viagem">Remover</button>
      </article>`;
    }).join('');
  }

  function selectPendingComponent(event) {
    const button = event.target.closest('.pending-component');
    if (!button) return;
    const progress = lotProgress[Number(button.dataset.progressIndex)];
    if (!progress || ehLoteEstoque(progress.Modelo_Base, progress.Nome_Lote)) return;
    let lot = activeLots.find((candidate) =>
      window.Util.mesmoLoteCanonico(candidate.model, candidate.name, progress.Modelo_Base, progress.Nome_Lote)
    );
    if (!lot) {
      lot = {
        id: progress.ID_Lote || `SHEET-${lotProgress.indexOf(progress)}`,
        name: progress.Nome_Lote,
        model: progress.Modelo_Base,
        createdAt: progress.Data_Criacao || new Date().toISOString(),
        shift: progress.Turno_Vinculado || currentShift()
      };
      activeLots.push(lot);
      persistLots();
    }
    selectedLotId = lot.id;
    selectedComponent = button.dataset.component;
    const component = CATALOG[normalizeModelKey(lot.model)].components.find((item) => item.name === selectedComponent);
    quantity = component ? componentSaldo(lot, component) : 0;
    persistTripDraft();
    renderLots();
    el('activeLotSelect').value = selectedLotId;
    updateQuantityDisplay();
  }

  // Data operacional: Turno C antes das 09:00 pertence ao dia
  // anterior — mesma regra de cockpit.js/estoque.js/frota.js.
  // Sem isso, apontamento de madrugada gravava data_ref do
  // calendário e sumia do filtro do turno (revisão 11/12).
  function dateRef(date = new Date(), shift = null) {
    const effective = shift || (session ? currentShift() : '');
    // turnKey === 'C' preservado: só 'C'/'Turno C' exatos contam,
    // normTurn também é estrito desde o pacote 6 (texto terminado em C não vira turno).
    return window.Util.operationalDate(turnKey(effective) === 'C' ? 'Turno C' : 'ALL', date, 9);
  }

  function nowParts() {
    const date = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return {
      DataHora: date.toISOString(),
      Data_Ref: dateRef(date),
      Hora_Ref: `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    };
  }

  function formatTime(record) {
    if (record.DataHora) {
      const parsed = new Date(record.DataHora);
      if (!Number.isNaN(parsed.getTime())) {
        return [parsed.getHours(), parsed.getMinutes(), parsed.getSeconds()]
          .map((value) => String(value).padStart(2, '0')).join(':');
      }
    }
    const time = String(record.Hora_Ref || '');
    if (/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return time.length === 5 ? `${time}:00` : time.slice(0, 8);
    const now = new Date();
    return [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((value) => String(value).padStart(2, '0')).join(':');
  }

  function formatDate(record) {
    const match = String(record.Data_Ref || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    const date = new Date(record.DataHora || record.Data_Ref);
    const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
    return [validDate.getDate(), validDate.getMonth() + 1, validDate.getFullYear()]
      .map((value, index) => index < 2 ? String(value).padStart(2, '0') : String(value)).join('/');
  }

  function formatFleetNumber(rawFleet) {
    const raw = String(rawFleet || '').trim();
    if (!raw) return '';
    const digits = raw.match(/\d+/);
    return digits ? digits[0] : raw;
  }

  function reportText(items, driver, fleet) {
    const first = items[0] || {};
    const total = items.reduce((sum, item) => sum + (Number(item.Qtd_Enviada) || 0), 0);

    const uniqueLots = [];
    const seenLots = new Set();
    items.forEach((item) => {
      const name = String(item.Nome_Lote || '').trim();
      const model = String(item.Modelo_Base || '').trim();
      const label = name ? (model ? `${name} (${model})` : name) : '';
      const key = label.toLocaleLowerCase('pt-BR');
      if (label && !seenLots.has(key)) {
        seenLots.add(key);
        uniqueLots.push(label);
      }
    });

    const lotLines = uniqueLots.length <= 1
      ? [`🏷️ Lote: ${uniqueLots[0] || 'Não informado'}`]
      : ['🏷️ Lotes:', ...uniqueLots.map((lot, idx) => `${idx + 1}. ${lot}`)];

    const materialLines = items.map((item) => {
      const lotName = String(item.Nome_Lote || '').trim();
      const compName = String(item.Componente || '').trim();
      const qty = Number(item.Qtd_Enviada) || 0;
      return `- ${lotName} — ${compName} (${qty} ${qty === 1 ? 'palete' : 'paletes'})`;
    });

    const fleetClean = formatFleetNumber(fleet || first.Frota);

    return [
      '📦 RELATÓRIO DE TRANSPORTE DE MATERIAL',
      '',
      ...lotLines,
      `👤 Motorista: ${String(driver || first.Motorista || '').trim()}`,
      `🚛 Frota: ${fleetClean}`,
      '📋 Materiais da Carga:',
      ...materialLines,
      `📦 Total Geral: ${total} ${total === 1 ? 'palete' : 'paletes'}`,
      `🕗 Horário: ${formatTime(first)}`,
      `📅 Data: ${formatDate(first)}`
    ].join('\n');
  }

  const copyText = window.Util.copyText;

  function downloadFile(file, filename) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openWhatsAppWithText(text) {
    const encoded = encodeURIComponent(text);
    const waUrl = `https://api.whatsapp.com/send?text=${encoded}`;
    const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      window.location.href = waUrl;
    }
  }

  async function shareTripReport(items, driver, fleet, file = null) {
    if (!Array.isArray(items) || !items.length) {
      throw new Error('Adicione ao menos um material para compartilhar no WhatsApp.');
    }
    const text = reportText(items, driver, fleet);
    await copyText(text);

    if (file && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      try {
        await navigator.share({
          files: [file],
          text
        });
        showToast('Imagem e relatório enviados! Texto também copiado na área de transferência.', 4200);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (file) {
      downloadFile(file, `relatorio-transporte-${Date.now()}.jpg`);
    }

    openWhatsAppWithText(text);
    showToast(
      file
        ? 'Abrindo WhatsApp com o relatório (imagem baixada para anexar).'
        : 'Abrindo WhatsApp com o relatório formatado!',
      4200
    );
  }

  async function shareReport(record, file = null) {
    const items = record.ID_Viagem
      ? records.filter((candidate) => candidate.ID_Viagem === record.ID_Viagem && candidate.Status !== 'ESTORNADO')
      : [record];
    return shareTripReport(
      items.length ? items : [record],
      record.Motorista,
      record.Frota,
      file || evidenceFile
    );
  }

  function normalizeDate(dateValue, dateTimeValue, turno) {
    const match = String(dateValue || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const date = new Date(dateTimeValue || dateValue);
    return Number.isNaN(date.getTime()) ? '' : dateRef(date, turno);
  }

  function renderHistory() {
    const today = dateRef();
    const history = records.filter((record) =>
      !window.Util.isCorrecaoConferencia(record) &&
      normalizeDate(record.Data_Ref, record.DataHora, record.Turno) === today &&
      (currentShift() === 'Geral' || turnKey(record.Turno) === turnKey(currentShift()))
    ).sort((a, b) => String(b.DataHora || '').localeCompare(String(a.DataHora || '')));
    const container = el('historyList');
    if (!history.length) {
      setContainerHtml(container, '<div class="empty-state"><strong class="empty-state-title">Nada lançado neste turno</strong><p class="empty-state-text">Nenhum lançamento registrado neste turno hoje.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="scroll-launch">Lançar primeira viagem</button></div>');
      return;
    }
    const tripCounts = new Map();
    history.forEach((record) => {
      if (record.ID_Viagem) tripCounts.set(record.ID_Viagem, (tripCounts.get(record.ID_Viagem) || 0) + 1);
    });
    setContainerHtml(container, history.map((record) => {
      const voided = record.Status === 'ESTORNADO';
      const tripLabel = record.ID_Viagem
        ? `<p class="history-sub"><span class="status-tag u-a187f239">VIAGEM ${escapeHtml(String(record.ID_Viagem).slice(-8))} · ${tripCounts.get(record.ID_Viagem)} item(ns)</span></p>`
        : '';
      return `<article class="history-item">
        <div class="history-top">
          <div>
            <h3 class="history-name">${escapeHtml(window.Util.rotuloLote(record.Modelo_Base, record.Nome_Lote) || 'Lote')} · ${escapeHtml(record.Componente || 'Material')}</h3>
            ${tripLabel}
            <p class="history-sub">${escapeHtml(record.Modelo_Base || '')} · ${escapeHtml(record.Motorista || 'Motorista não informado')} · ${escapeHtml(record.Frota || 'Frota não informada')} · ${escapeHtml(formatTime(record))}</p>
          </div>
          <div class="u-f6e3d7fe">
            <span class="status-tag ${voided ? 'void' : 'ok'}">${voided ? 'ESTORNADO' : 'REGISTRADO'}</span>
            <div class="history-qty u-351befcd">${escapeHtml(String(record.Qtd_Enviada ?? 0))} paletes</div>
          </div>
        </div>
        ${voided && record.Motivo_Estorno ? `<p class="history-sub">Motivo do estorno: ${escapeHtml(record.Motivo_Estorno)}</p>` : ''}
        <div class="history-actions">
          <button class="button button-cyan resend-button" type="button" data-id="${escapeHtml(record.ID_Apontamento)}">${iconSvg('message-circle', 16)} Compartilhar WhatsApp</button>
          <button class="button button-danger reverse-button" type="button" data-id="${escapeHtml(record.ID_Apontamento)}" ${voided ? 'disabled' : ''}>Estornar</button>
          <button class="button edit-record-button" type="button" data-id="${escapeHtml(record.ID_Apontamento)}">${iconSvg('pencil', 16)} Editar</button>
        </div>
      </article>`;
    }).join(''));
  }

  function updateSyncStatus() {
    const status = el('syncStatus');
    let pending = [];
    let queueErrors = [];
    try { pending = DB.getQueue().filter((item) => !item._queueError); } catch (_) {}
    try { queueErrors = DB.getQueueErrors ? DB.getQueueErrors() : []; } catch (_) {}
    status.classList.toggle('offline', !navigator.onLine);
    status.classList.toggle('pending', navigator.onLine && (pending.length > 0 || queueErrors.length > 0));
    if (!navigator.onLine) {
      status.textContent = `● Offline · ${pending.length} na fila`;
    } else if (pending.length) {
      status.textContent = `● Enviando ${pending.length} pendência(s)...`;
    } else if (queueErrors.length) {
      status.textContent = `● ${queueErrors.length} lançamento(s) não enviado(s) — verifique`;
    } else if (DB.isRealtimeConnected()) {
      // Selo limpo (11/12/2026): só "Sincronizado", sem tempo/latência.
      status.innerHTML = '<span class="status-dot dot-live"></span> Sincronizado';
    } else {
      status.innerHTML = '<span class="status-dot dot-ok"></span> Sincronizado';
    }
  }

  function setLastRefreshTime(date = new Date()) {
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((value) => String(value).padStart(2, '0')).join(':');
    el('lastRefreshLabel').textContent = `Atualizado às ${time}`;
  }

  async function silentSync() {
    if (!session || silentSyncPending || !navigator.onLine || document.visibilityState === 'hidden') return;
    silentSyncPending = true;
    try {
      // B5 (P4): esqueleto só aparece se as listas ainda estiverem vazias.
      beginListSkeletons();
      const snapshot = await DB.sincronizarLeitura();
      if (snapshot && !snapshot.offline) {
        applySnapshot(snapshot);
        refreshViews();
        if (!snapshot.partial) setLastRefreshTime();
      }
    } catch (error) {
      if (error.code === 'AUTH_REQUIRED') goToLoginIfUnauthorized(error);
    } finally {
      silentSyncPending = false;
    }
  }

  function startRealtimeAndPolling() {
    DB.subscribeRealtime(
      (snapshot) => {
        applySnapshot(snapshot);
        refreshViews();
        if (snapshot && !snapshot.offline && !snapshot.partial) setLastRefreshTime();
      },
      (status, connected) => {
        if (connected) pollingBackoffMs = 15000;
        updateSyncStatus();
      }
    );

    if (pollingTimer) clearTimeout(pollingTimer);
    pollingTimer = null;
    pollingBackoffMs = 15000;
    if (!session) return;
    const schedulePolling = () => {
      pollingTimer = setTimeout(() => {
        if (!session) { pollingTimer = null; return; }
        if (DB.isRealtimeConnected()) {
          pollingBackoffMs = 15000;
        } else {
          silentSync();
          pollingBackoffMs = Math.min(pollingBackoffMs * 2, 60000);
        }
        schedulePolling();
      }, pollingBackoffMs);
    };
    schedulePolling();
  }

  function cockpitContext() {
    const shift = currentShift();
    const gov = governanceForShift(shift);
    const singleShift = isSingleShiftProfile();
    const myTurn = turnKey(linkedShift());

    // Lote herdado pendente aparece no Cockpit do turno seguinte
    // (pacote 4): escopo é pendência/atividade, não turno criador.
    // Passagem de turno (Eric 21/12/2026): lote herdado que ESTE
    // turno finalizou (lote ou material) também entra, mesmo sem
    // lançamento dele — conta para quem finalizou. O Cockpit
    // filtra a data operacional; aqui entra qualquer data para o
    // relatório de dia anterior continuar enxergando o lote.
    const cfgFinalizados = (() => {
      try {
        return (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
          ? DB.getCachedConfigFrota() : null;
      } catch (_) { return null; }
    })();
    const finalizadoPorMim = (modelo, nome) => window.Util.finalizadoNoTurnoData(
      cfgFinalizados?.lotes_finalizados || [],
      cfgFinalizados?.materiais_finalizados || [],
      modelo, nome, linkedShift(), '');
    const progressPendente = (p) =>
      !progressIsComplete(p) && !lotFinalizadoOperacao(p.Modelo_Base, p.Nome_Lote);
    const scopedProgress = singleShift
      ? lotProgress.filter((p) =>
          !p.Turno_Vinculado || turnKey(p.Turno_Vinculado) === myTurn
          || progressPendente(p) || finalizadoPorMim(p.Modelo_Base, p.Nome_Lote))
      : lotProgress;

    const scopedLots = singleShift
      ? activeLots.filter((lot) =>
          !lot.shift || turnKey(lot.shift) === myTurn
          || finalizadoPorMim(lot.model, lot.name)
          || scopedProgress.some((p) =>
            (progressPendente(p) || finalizadoPorMim(p.Modelo_Base, p.Nome_Lote))
            && window.Util.mesmoLoteCanonico(p.Modelo_Base, p.Nome_Lote, lot.model, lot.name)))
      : activeLots;

    const scopedShiftControls = singleShift
      ? shiftControls.filter((c) => turnKey(c.Turno) === myTurn)
      : shiftControls;

    return {
      operator: currentOperator(),
      shift,
      linkedShift: linkedShift(),
      lockShiftFilter: singleShift,
      profile: profile(),
      coordinator: gov.coordinator,
      leadership: gov.leadership,
      activeLots: scopedLots,
      progressLots: scopedProgress,
      models: modelList(),
      stockBalances,
      stockSaldos: stockBalances,
      stockEntries,
      avarias: avariasTurno,
      shiftControls: scopedShiftControls
    };
  }

  // Regra simplificada (Eric 15/12 18:39): contagem nao depende
  // de conferencia/correcao/casar, entao nao ha fila nem alerta de
  // pendencia na Operacao para nenhum perfil.
  function pendenciasOperacao() { return []; }
  function renderPendenciasOperacao() {
    const host = el('viagensPendentesOperacao');
    const contextoHost = el('viagemPendenteContexto');
    if (!host) return;
    const pendencias = canCorrectPendencias() ? pendenciasOperacao() : [];
    const podeCorrigir = canCorrectPendencias();
    if (!podeCorrigir) pendingLaunchContext = null;
    pendenciasOperacaoMap.clear();
    pendencias.forEach((pend) => {
      pendenciasOperacaoMap.set(pend.chave, pend);
      const chaveAlerta = `${pend.chave}|${pend.dataRef}|${pend.turno}`;
      if (!pendenciasOperacaoAlertadas.has(chaveAlerta)) {
        pendenciasOperacaoAlertadas.add(chaveAlerta);
        showToast(pend.tipo === 'dupla_sem_ciclo'
          ? `Dupla pendente: frota ${pend.frota} sem ciclo E2. Confirme a dupla para fechar a fila.`
          : `Viagem pendente: frota ${pend.frota} (${pend.motorista || 'motorista'}) sem lançamento. Corrija sem material ou case com lançamento antecipado.`, 7000);
      }
    });
    host.innerHTML = pendencias.length ? `<article class="card" style="border:1px solid #F59E0B;background:rgba(245,158,11,.10)" role="alert">
      <strong>Viagens pendentes para conferir (${pendencias.length})</strong>
      <div style="margin-top:8px;display:grid;gap:8px">${pendencias.map((pend) => `
        <div>${escapeHtml(pend.motivo)}${pend.tipo === 'dupla_sem_ciclo'
            ? ` <button type="button" class="button button-primary" data-confirmar-dupla-pendencia="${escapeHtml(pend.chave)}">Confirmar dupla sem ciclo E2</button>`
            : `${(pend.candidatosAntecipados || []).map((cand) => ` <button type="button" class="button button-primary" data-vincular-pendencia="${escapeHtml(pend.chave)}" data-vincular-viagem="${escapeHtml(cand.id)}">Casar com lançamento antecipado ${escapeHtml(window.Util.formatarDataHora(new Date(cand.horarioMs), { hour: '2-digit', minute: '2-digit' }))} · ${cand.paletes} paletes</button>`).join('')}${pend.duplaSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-corrigir-pendencia="${escapeHtml(pend.chave)}">Corrigir dupla sem material</button>` : pend.correcaoSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-corrigir-pendencia="${escapeHtml(pend.chave)}">Corrigir viagem sem material</button>` : pend.aguardandoDuplaConcluir ? ' <strong>Aguardando a entrega 2 concluir para corrigir a dupla sem material.</strong>' : ' <strong>Aguardando o ciclo concluir para corrigir sem material.</strong>'}` }
        </div>`).join('')}</div>
    </article>` : '';
    if (contextoHost) {
      contextoHost.innerHTML = (podeCorrigir && pendingLaunchContext) ? `<article class="card" style="border:1px solid #38BDF8;background:rgba(56,189,248,.10)" role="status">
        <strong>Lançamento a partir do ciclo do motorista</strong>
        <div style="margin-top:6px">Frota ${escapeHtml(pendingLaunchContext.frota)} · ${escapeHtml(pendingLaunchContext.motorista)} · início ${escapeHtml(pendingLaunchContext.horaTxt || '')}${pendingLaunchContext.destino ? ` · destino ${escapeHtml(pendingLaunchContext.destino)}` : ''}. ${pendingLaunchContext.homonimo ? 'Há homônimos: selecione manualmente o motorista certo antes de gravar. ' : ''}Confirme só material e paletes e grave a viagem. <button type="button" class="button button-ghost" data-cancelar-pendencia-contexto="1">Cancelar correção</button></div>
      </article>` : '';
    }
  }
  function prefillLancamentoPendente(pend) {
    if (!pend || !canOperate() || !canCorrectPendencias()) return;
    mudarAba('operation');
    renderOperationResources();
    const drivers = allowedResourcesForShift('MOTORISTA', currentShift());
    const fleets = allowedResourcesForShift('FROTA', currentShift());
    const nomeChave = window.Util.normNomeChave(pend.motorista || '');
    const tokensPend = nomeChave.split(' ').filter(Boolean);
    const prefixoCompativel = (nome) => {
      const tokens = window.Util.normNomeChave(nome || '').split(' ').filter(Boolean);
      const menor = Math.min(tokens.length, tokensPend.length);
      return menor > 0 && tokens.slice(0, menor).join(' ') === tokensPend.slice(0, menor).join(' ');
    };
    let driver = drivers.find((d) => window.Util.normNomeChave(d.Nome) === nomeChave);
    let homonimo = false;
    if (!driver) {
      const candidatos = drivers.filter((d) => prefixoCompativel(d.Nome));
      if (candidatos.length === 1) driver = candidatos[0];
      else homonimo = candidatos.length > 1;
    }
    const fleet = fleets.find((f) =>
      String(f.Nome || '').trim().toUpperCase() === String(pend.frota || '').trim().toUpperCase());
    // Homonimo/sem cadastro: limpa a selecao anterior em vez de
    // manter motorista/frota errados de outra viagem.
    if (el('driverInput')) el('driverInput').value = driver ? driver.Nome : '';
    if (el('fleetInput')) el('fleetInput').value = fleet ? fleet.Nome : '';
    el('driverChips')?.querySelectorAll('.chip').forEach((chip) =>
      chip.classList.toggle('selected', chip.dataset.choice === el('driverInput')?.value));
    el('fleetChips')?.querySelectorAll('.chip').forEach((chip) =>
      chip.classList.toggle('selected', chip.dataset.choice === el('fleetInput')?.value));
    const horarioMs = pend.inicioMs || pend.horarioMs;
    const horario = horarioMs ? new Date(horarioMs) : new Date();
    pendingLaunchContext = {
      cicloId: pend.cicloId || '',
      motorista: driver ? driver.Nome : (pend.motorista || ''),
      frota: fleet ? fleet.Nome : (pend.frota || ''),
      destino: pend.destino || '',
      origem: pend.origem || '',
      homonimo,
      turno: pend.turno || currentShift(),
      dataRef: pend.dataRef || dateRef(),
      horarioIso: horario.toISOString(),
      horaTxt: window.Util.formatarDataHora(horario, { hour: '2-digit', minute: '2-digit' })
    };
    persistTripDraft();
    renderPendenciasOperacao();
    showToast(homonimo
      ? 'Há motoristas homônimos: selecione manualmente o motorista certo do ciclo antes de gravar.'
      : 'Motorista, frota, horário e destino preenchidos do ciclo. Confirme material e paletes.', 7000);
    scrollToEmptyTarget('activeLotSelect');
  }

  function refreshViews() {
    if (isDriver()) {
      updateSyncStatus();
      if (window.Frota && typeof Frota.render === 'function') Frota.render();
      return;
    }
    renderShiftControlBar();
    renderPendenciasOperacao();
    renderHistory();
    renderSelectedLot();
    renderPendingLots();
    renderTripItems();
    applyShiftLockState();
    updateSyncStatus();
    if (window.Cockpit && typeof Cockpit.update === 'function') {
      Cockpit.update(scopedRecordsForShift(), cockpitContext());
    }
    if (window.Frota && typeof Frota.render === 'function') {
      Frota.render();
    }
    if (window.Estoque && typeof Estoque.init === 'function') {
      Estoque.init(session, buildCurrentSnapshot());
    }
  }

  // Estoque usa após o refresh direcionado: sem isto, renderAll()
  // reconstruía a tela do snapshot antigo e revertia a atualização.
  window.applySnapshot = applySnapshot;

  window.renderAll = () => {
    renderLots();
    refreshViews();
  };

  async function compressPhoto(file) {
    const MAX_DIM = 960;
    let image = null;
    let objectUrl = '';
    const canvas = document.createElement('canvas');

    try {
      if ('createImageBitmap' in window) {
        try {
          image = await createImageBitmap(file, {
            resizeWidth: MAX_DIM,
            resizeQuality: 'medium',
            imageOrientation: 'from-image'
          });
        } catch (_) {
          try {
            image = await createImageBitmap(file);
          } catch (_) {
            image = null;
          }
        }
      }

      if (!image) {
        objectUrl = URL.createObjectURL(file);
        image = await new Promise((resolve, reject) => {
          const element = new Image();
          element.decoding = 'async';
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('Não foi possível abrir a imagem.'));
          element.src = objectUrl;
        });
      }

      const scale = Math.min(1, MAX_DIM / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Canvas indisponível para comprimir a evidência.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
      if (!blob) throw new Error('Falha ao comprimir a evidência fotográfica.');
      return new File([blob], `evidencia-byd-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
    } finally {
      if (image && typeof image.close === 'function') image.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  function clearEvidence() {
    evidenceFile = null;
    el('photoInput').value = '';
    el('photoPreview').removeAttribute('src');
    el('photoPreview').classList.remove('visible');
    el('removePhotoButton').hidden = true;
    el('photoHint').textContent = 'Foto leve até 960 px (economia de RAM)';
    if (evidenceObjectUrl) URL.revokeObjectURL(evidenceObjectUrl);
    evidenceObjectUrl = '';
  }

  // ---- Avaria: foto só WhatsApp, descrição no relatório ----
  function clearAvariaPhoto() {
    avariaPhotoFile = null;
    ['avariaPhotoInput', 'avariaUploadInput'].forEach((id) => {
      const input = el(id);
      if (input) { input.value = ''; input.disabled = false; }
    });
    ['avariaCameraButton', 'avariaUploadButton'].forEach((id) => {
      const button = el(id);
      if (button) button.disabled = false;
    });
    const preview = el('avariaPhotoPreview');
    if (preview) { preview.removeAttribute('src'); preview.classList.remove('visible'); }
    const removeBtn = el('removeAvariaPhotoButton');
    if (removeBtn) removeBtn.hidden = true;
    const hint = el('avariaPhotoHint');
    if (hint) hint.textContent = 'Foto obrigatória para o cartão';
    if (avariaPhotoObjectUrl) URL.revokeObjectURL(avariaPhotoObjectUrl);
    avariaPhotoObjectUrl = '';
  }

  function openAvariaSheet() {
    if (isCoordinator()) {
      showToast('Perfil Coordenador é somente leitura: avarias aparecem no relatório, sem registrar.', 4500);
      return;
    }
    const lot = currentLot();
    el('avariaLotInput').value = lot ? lot.name : '';
    el('avariaModelInput').value = lot ? lot.model : '';
    el('avariaComponentInput').value = selectedComponent || '';
    el('avariaQtyInput').value = '1';
    el('avariaError').textContent = '';
    openSheet('avariaModal', 'full');
  }

  function avariaCardText(d) {
    return [
      'AVARIA DE MATERIAL · 物料损坏',
      `Lote 批次: ${d.nomeLote} · ${d.modeloBase}`,
      `Componente 物料: ${d.componente}`,
      `Quantidade avariada 损坏数量: ${d.quantidade}`,
      `Descrição 描述: ${d.descricao}`,
      `${d.turno} · ${d.dataHoraTxt}`,
      `Operador 操作员: ${d.operador}`
    ].join('\n');
  }

  // Cartão PNG 1080x1350 no tema BYD, bilíngue. A foto entra só aqui,
  // em memória; o arquivo gerado vai para o compartilhamento e some.
  async function buildAvariaCardFile(d) {
    const W = 1080; const H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#060A13'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#F87171'; ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = '#E6EDF7';
    ctx.font = '700 54px "IBM Plex Sans", Arial, sans-serif';
    ctx.fillText('AVARIA DE MATERIAL', 56, 96);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 38px "IBM Plex Sans", Arial, sans-serif';
    ctx.fillText('物料损坏 · Entrega de Materiais BYD', 56, 148);
    // Foto (cover) em memória
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = reject;
      element.src = avariaPhotoObjectUrl;
    });
    const fx = 56; const fy = 190; const fw = W - 112; const fh = 620;
    const scale = Math.max(fw / img.width, fh / img.height);
    const dw = img.width * scale; const dh = img.height * scale;
    ctx.save();
    ctx.beginPath(); ctx.rect(fx, fy, fw, fh); ctx.clip();
    ctx.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
    ctx.restore();
    ctx.strokeStyle = '#1E2A44'; ctx.lineWidth = 2; ctx.strokeRect(fx, fy, fw, fh);
    let y = fy + fh + 64;
    const line = (label, value, bold = false) => {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 30px "IBM Plex Sans", Arial, sans-serif';
      ctx.fillText(label, 56, y);
      ctx.fillStyle = '#E6EDF7';
      ctx.font = `${bold ? '700' : '400'} 40px "IBM Plex Sans", Arial, sans-serif`;
      const words = String(value || '').split(/\s+/);
      let cur = ''; let first = true;
      const flush = () => { ctx.fillText(cur, first ? 430 : 56, y); y += 52; first = false; cur = ''; };
      words.forEach((wd) => {
        const t = cur ? `${cur} ${wd}` : wd;
        if (ctx.measureText(t).width > (first ? W - 486 : W - 112) && cur) flush();
        cur = cur ? `${cur} ${wd}` : wd;
      });
      if (cur) flush();
      y += 14;
    };
    line('LOTE 批次', `${d.nomeLote} · ${d.modeloBase}`, true);
    line('COMPONENTE 物料', d.componente);
    line('QTD. AVARIADA 损坏数量', String(d.quantidade), true);
    line('DESCRIÇÃO 描述', d.descricao);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 32px "IBM Plex Sans", Arial, sans-serif';
    ctx.fillText(`${d.turno} · ${d.dataHoraTxt} · ${d.operador}`, 56, H - 56);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = 0; canvas.height = 0;
    if (!blob) throw new Error('Falha ao gerar o cartão de avaria.');
    return new File([blob], `avaria-${Date.now()}.png`, { type: 'image/png' });
  }

  async function submitAvaria(event) {
    event.preventDefault();
    if (!canRegisterAvaria()) { showToast('Seu perfil não pode registrar avaria.', 4500); return; }
    const errBox = el('avariaError');
    errBox.textContent = '';
    const nomeLote = el('avariaLotInput').value.trim();
    const modeloBase = el('avariaModelInput').value.trim().toUpperCase();
    const componente = el('avariaComponentInput').value.trim();
    const quantidade = Number(el('avariaQtyInput').value);
    const descricao = el('avariaDescInput').value.trim();
    const fail = (msg) => { errBox.textContent = msg; showToast(msg, 4500); };
    if (!avariaPhotoFile) return fail('Fotografe ou envie uma foto da avaria para montar o cartão.');
    if (!nomeLote || !modeloBase || !componente) return fail('Informe lote, modelo e componente.');
    if (!Number.isInteger(quantidade) || quantidade <= 0) return fail('Quantidade avariada deve ser um número inteiro maior que zero.');
    if (!descricao) return fail('Descreva a avaria — a descrição entra no relatório do turno.');
    if (currentShift() === 'Geral') return fail('Selecione um turno específico antes de registrar a avaria.');
    const now = new Date();
    const pad = (v) => String(v).padStart(2, '0');
    const dados = {
      nomeLote, modeloBase, componente, quantidade, descricao,
      turno: currentShift(),
      operador: currentOperator(),
      dataHoraTxt: `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    };
    const btn = el('shareAvariaButton');
    btn.disabled = true;
    let descricaoGravada = false;
    try {
      // 1) Descrição (texto) grava / fila offline. Foto NÃO vai junto.
      try {
        await DB.sendOrQueue({
          action: 'registrar_avaria',
          ID_Avaria: `AV-${now.getTime()}-${Math.floor(Math.random() * 900 + 100)}`,
          Data_Ref: dateRef(now),
          Turno: dados.turno,
          Nome_Lote: nomeLote,
          Modelo_Base: modeloBase,
          Componente: componente,
          Quantidade: quantidade,
          Descricao: descricao,
          Criado_Em: now.toISOString()
        });
        descricaoGravada = true;
      } catch (err) {
        if (err && err.code === 'NETWORK_ERROR') {
          descricaoGravada = true; // fila offline: sobe ao reconectar
          showToast('Sem internet: descrição na fila offline, sobe ao reconectar.', 4500);
        } else {
          // Erro visível, descrição continua na tela para tentar de novo.
          errBox.textContent = err.message || 'Não foi possível gravar a descrição.';
          showToast(errBox.textContent, 6000);
        }
      }
      // 2) Cartão com a foto -> WhatsApp (Web Share), fallback baixar.
      const cardFile = await buildAvariaCardFile(dados);
      const text = avariaCardText(dados);
      await copyText(text).catch(() => {});
      let compartilhado = false;
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [cardFile] }))) {
        try {
          await navigator.share({ files: [cardFile], text });
          compartilhado = true;
        } catch (err) {
          if (err && err.name === 'AbortError') compartilhado = true; // cancelou: descarta igual
        }
      }
      if (!compartilhado) {
        downloadFile(cardFile, cardFile.name);
        openWhatsAppWithText(text);
        showToast('Cartão baixado para anexar no WhatsApp; texto copiado.', 4500);
      } else {
        showToast(descricaoGravada ? 'Avaria compartilhada e descrição registrada.' : 'Cartão compartilhado. Descrição NÃO gravada — confira o aviso e tente de novo.', 5000);
      }
      // 3) Foto descartada sempre; campos só limpam se a descrição gravou.
      clearAvariaPhoto();
      if (descricaoGravada) {
        el('avariaDescInput').value = '';
        closeSheet('avariaModal');
        silentSync();
      }
    } catch (err) {
      fail(err.message || 'Falha ao registrar a avaria.');
    } finally {
      btn.disabled = false;
    }
  }

  function addTripItem() {
    if (isCurrentShiftClosedForOperator()) {
      throw new Error('Turno encerrado pela liderança. Lançamentos bloqueados para operadores.');
    }
    const lot = currentLot();
    const definition = lot && CATALOG[normalizeModelKey(lot.model)];
    const component = definition && definition.components.find((item) => item.name === selectedComponent);
    if (!currentOperator()) throw new Error('Sessão inválida. Entre novamente.');
    if (currentShift() === 'Geral') throw new Error('Selecione um turno específico antes de gravar o lançamento.');
    if (!lot) throw new Error('Crie ou selecione um lote ativo.');
    if (!component) throw new Error('Selecione um componente do catálogo.');
    if (materialFinalizadoOperacao(lot.model, lot.name, component.name)) {
      throw new Error(`Material finalizado: ${window.Util.rotuloLote(lot.model, lot.name)} · ${component.name}. Lançamento bloqueado (registro antigo de material finalizado); avise a liderança.`);
    }
    if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('Informe uma quantidade de paletes maior que zero.');
    const saldo = componentSaldo(lot, component);
    if (quantity > saldo) throw new Error(`Quantidade excede o saldo pendente do lote (${saldo} paletes).`);
    tripItems.push({
      Nome_Lote: lot.name,
      Modelo_Base: lot.model,
      Componente: component.name,
      Qtd_Enviada: quantity
    });
    quantity = 0;
    persistTripDraft();
    renderSelectedLot();
    renderPendingLots();
    renderTripItems();
  }

  function createTripPayload() {
    if (isCurrentShiftClosedForOperator()) {
      throw new Error('Turno encerrado pela liderança. Lançamentos bloqueados para operadores.');
    }
    if (!tripItems.length) throw new Error('Adicione ao menos um material à viagem.');
    if (currentShift() === 'Geral') throw new Error('Selecione um turno específico antes de gravar a viagem.');
    const driver = el('driverInput').value.trim();
    const fleet = el('fleetInput').value.trim();
    const allowedDriverResources = allowedResourcesForShift('MOTORISTA', currentShift());
    const allowedFleets = allowedResourcesForShift('FROTA', currentShift()).map((f) => f.Nome);
    const recursoMotorista = allowedDriverResources.find((d) => d.Nome === driver);
    if (!driver || !recursoMotorista) {
      throw new Error('Selecione um motorista cadastrado para este turno.');
    }
    if (!fleet || !allowedFleets.includes(fleet)) {
      throw new Error('Selecione uma frota cadastrada para este turno.');
    }
    // Identidade única recurso × usuário × turno: ambíguo ou sem
    // usuário bloqueia com cadastro divergente — nunca troca o
    // motorista selecionado por um homônimo.
    const identidadeMotorista = window.Util.resolverIdentidadeMotoristaLancamento(
      recursoMotorista, snapshotUsers, currentShift());
    if (!identidadeMotorista.ok) {
      throw new Error(
        `Cadastro do motorista divergente: ${identidadeMotorista.motivo} ` +
        'Não troquei o motorista selecionado; peça à liderança para corrigir em Cadastros antes de gravar.');
    }
    const totals = new Map();
    tripItems.forEach((item) => {
      const key = window.Util.chaveComponenteLote(item.Modelo_Base, item.Nome_Lote, item.Componente);
      const atual = totals.get(key) || { item, total: 0 };
      atual.total += Number(item.Qtd_Enviada) || 0;
      totals.set(key, atual);
    });
    for (const { item, total } of totals.values()) {
      if (materialFinalizadoOperacao(item.Modelo_Base, item.Nome_Lote, item.Componente)) {
        throw new Error(`Material finalizado: ${window.Util.rotuloLote(item.Modelo_Base, item.Nome_Lote)} · ${item.Componente}. Remova o item da viagem e avise a liderança.`);
      }
      const model = normalizeModelKey(item.Modelo_Base);
      const lotName = window.Util.rotuloLote(item.Modelo_Base, item.Nome_Lote);
      const componentName = window.Util.normNomeChave(item.Componente);
      const lot = activeLots.find((candidate) =>
        window.Util.mesmoLoteCanonico(candidate.model, candidate.name, item.Modelo_Base, item.Nome_Lote)
      );
      const component = CATALOG[model]?.components.find((item) => window.Util.normNomeChave(item.name) === componentName);
      if (!lot || !component || total > component.meta - sentForLotComponent(lot, component.name)) {
        throw new Error(`O saldo de ${lotName} · ${item.Componente} mudou. Atualize os dados e revise a viagem.`);
      }
    }
    const now = nowParts();
    const motoristaContextoCompativel = (() => {
      if (!pendingLaunchContext) return false;
      const a = window.Util.normNomeChave(pendingLaunchContext.motorista || '').split(' ').filter(Boolean);
      const b = window.Util.normNomeChave(identidadeMotorista.nomeCompleto || '').split(' ').filter(Boolean);
      const menor = Math.min(a.length, b.length);
      return menor > 0 && a.slice(0, menor).join(' ') === b.slice(0, menor).join(' ');
    })();
    if (pendingLaunchContext && canCorrectPendencias()) {
      if (pendingLaunchContext.dataRef !== dateRef() ||
          pendingLaunchContext.turno !== currentShift() ||
          !motoristaContextoCompativel ||
          String(pendingLaunchContext.frota).trim().toUpperCase() !== fleet.trim().toUpperCase()) {
        throw new Error('Correção de ciclo aberta com motorista/frota diferentes do formulário. Confira a seleção ou cancele a correção antes de gravar.');
      }
    }
    const contextoCiclo = (canCorrectPendencias() && pendingLaunchContext
      && pendingLaunchContext.dataRef === dateRef()
      && pendingLaunchContext.turno === currentShift()
      && motoristaContextoCompativel
      && String(pendingLaunchContext.frota).trim().toUpperCase() === fleet.trim().toUpperCase())
      ? pendingLaunchContext : null;
    const horarioCiclo = contextoCiclo ? new Date(contextoCiclo.horarioIso) : null;
    const partesHorario = (horarioCiclo && !Number.isNaN(horarioCiclo.getTime())) ? {
      DataHora: horarioCiclo.toISOString(),
      Data_Ref: contextoCiclo.dataRef,
      Hora_Ref: [horarioCiclo.getHours(), horarioCiclo.getMinutes(), horarioCiclo.getSeconds()]
        .map((value) => String(value).padStart(2, '0')).join(':')
    } : now;
    const tripId = `TR-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    // Lançamento único com material/paletes totais. Se o motorista
    // confirmar 2 entregas, o par base+E2 deriva a segunda viagem.
    return {
      action: 'criar_viagem',
      ID_Viagem: tripId,
      itens: tripItems.map((item) => {
        return {
          ID_Apontamento: `AP-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
          ID_Viagem: tripId,
          DataHora: partesHorario.DataHora,
          Data_Ref: partesHorario.Data_Ref,
          Hora_Ref: partesHorario.Hora_Ref,
          Operador: currentOperator(),
          Turno: currentShift(),
          Nome_Lote: item.Nome_Lote,
          Modelo_Base: item.Modelo_Base,
          Componente: item.Componente,
          Qtd_Enviada: Number(item.Qtd_Enviada),
          // Nome completo do usuário + marcador de identidade em
          // todos os itens; [CICLO] continua primeiro quando a
          // liderança lança a partir do ciclo.
          Motorista: identidadeMotorista.nomeCompleto,
          Frota: fleet,
          Status: 'ENTREGUE',
          Motivo_Estorno: '',
          Observacao_Auditoria: contextoCiclo
            ? `[CICLO:${contextoCiclo.cicloId}] ${identidadeMotorista.marcador} Lançamento a partir do ciclo do motorista${contextoCiclo.destino ? ` · destino ${contextoCiclo.destino}` : ''}`
            : identidadeMotorista.marcador
        };
      })
    };
  }

  function upsertProgressForRecord(record, delta) {
    let progress = lotProgress.find((item) =>
      window.Util.mesmoLoteCanonico(item.Modelo_Base, item.Nome_Lote, record.Modelo_Base, record.Nome_Lote)
    );
    if (!progress) {
      const lot = activeLots.find((item) =>
        window.Util.mesmoLoteCanonico(item.model, item.name, record.Modelo_Base, record.Nome_Lote)
      );
      const definition = CATALOG[normalizeModelKey(record.Modelo_Base)];
      if (!definition) return;
      progress = {
        ID_Lote: lot && lot.id || '',
        Nome_Lote: record.Nome_Lote,
        Modelo_Base: record.Modelo_Base,
        Turno_Vinculado: lot && lot.shift || record.Turno,
        Data_Criacao: lot && lot.createdAt || record.DataHora,
        Itens: definition.components.map((component) => ({
          Componente: component.name,
          Meta: component.meta,
          Enviado: 0,
          Saldo: component.meta
        })),
        MovidoHoje: true
      };
      lotProgress.push(progress);
    }
    const component = progress.Itens.find((item) =>
      window.Util.normNomeChave(item.Componente) === window.Util.normNomeChave(record.Componente)
    );
    if (!component) return;
    component.Enviado = Math.max(0, (Number(component.Enviado) || 0) + delta);
    component.Saldo = Math.max(0, Number(component.Meta) - component.Enviado);
    progress.MovidoHoje = true;
    progress.Total_Meta = progress.Itens.reduce((sum, item) => sum + Number(item.Meta || 0), 0);
    progress.Total_Enviado = progress.Itens.reduce((sum, item) => sum + Number(item.Enviado || 0), 0);
    progress.Total_Saldo = progress.Itens.reduce((sum, item) => sum + Number(item.Saldo || 0), 0);
    progress.Concluido = progress.Total_Meta > 0 && progress.Total_Enviado >= progress.Total_Meta;
    localStorage.setItem('Progresso_Lotes', JSON.stringify(lotProgress));

    if (hasStockTracking) {
      let stockRow = stockRowForLotComponent({ model: record.Modelo_Base, name: record.Nome_Lote }, record.Componente);
      if (!stockRow && delta > 0) {
        stockRow = {
          Nome_Lote: record.Nome_Lote,
          Modelo_Base: record.Modelo_Base,
          Componente: record.Componente,
          Entrado_Total: 0,
          Enviado_Total: 0,
          Em_Estoque: 0
        };
        stockBalances.push(stockRow);
      }
      if (stockRow) {
        stockRow.Enviado_Total = Math.max(0, (Number(stockRow.Enviado_Total) || 0) + delta);
        stockRow.Em_Estoque = (Number(stockRow.Entrado_Total) || 0) - stockRow.Enviado_Total;
        // stockRow é o total fundido das grafias: colapsa as
        // linhas locais numa só para a mutação valer na tela.
        const chaveSaldo = window.Util.chaveComponenteLote(
          record.Modelo_Base, record.Nome_Lote, record.Componente);
        stockBalances = [stockRow, ...stockBalances.filter((row) =>
          row !== stockRow &&
          window.Util.chaveComponenteLote(row.Modelo_Base, row.Nome_Lote, row.Componente) !== chaveSaldo)];
        localStorage.setItem('Estoque_Saldo', JSON.stringify(stockBalances));
      }
    }
  }

  function addRecordToCache(record) {
    records = [record, ...records.filter((item) => item.ID_Apontamento !== record.ID_Apontamento)];
    if (record && record.ID_Apontamento) {
      recentLocalRecords.set(String(record.ID_Apontamento), { record, em: Date.now() });
    }
    DB.setCache(records);
  }

  function queued(payload) {
    return DB.getQueue().some((item) => {
      if (item.action !== payload.action) return false;
      if (payload.ID_Apontamento) return item.ID_Apontamento === payload.ID_Apontamento;
      if (payload.ID_Lote) return item.ID_Lote === payload.ID_Lote;
      if (payload.Grupo_Dupla) return item.Grupo_Dupla === payload.Grupo_Dupla;
      if (payload.Ciclo_Id) return item.Ciclo_Id === payload.Ciclo_Id;
      if (payload.ID_Viagem) return item.ID_Viagem === payload.ID_Viagem;
      if (payload.ID_Recurso) return item.ID_Recurso === payload.ID_Recurso;
      if (payload.Modelo_Base) return item.Modelo_Base === payload.Modelo_Base;
      if (payload.action === 'excluir_usuario') return item.Matricula === payload.Matricula;
      return item.Matricula_Original === payload.Matricula_Original &&
        item.Matricula === payload.Matricula;
    });
  }

  async function saveTrip() {
    if (!canOperate()) { showToast('Seu perfil não pode lançar viagem.', 4500); return; }
    if (isCurrentShiftClosedForOperator()) {
      showToast('Turno encerrado pela liderança. Lançamentos bloqueados para operadores.', 5000);
      return;
    }
    const button = el('saveRecordButton');
    if (button._savedOriginalHtml === undefined) button._savedOriginalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('button-loading');
    button.innerHTML = '<span class="button-spinner" aria-hidden="true"></span> Gravando…';
    let savedOk = false;
    try {
      const payload = createTripPayload();
      // Lançamento dividido: mesma frota/motorista/data/turno em
      // até 10 min pede confirmação explícita ANTES de gravar;
      // cancelar não grava, não enfileira e mantém a carga na tela.
      const alertaDividido = window.Util.detectarLancamentoDividido(
        records, payload.itens[0], { janelaMinutos: 10 });
      if (alertaDividido && !window.confirm(
        `${alertaDividido.mensagem}\n\nGravar outra viagem mesmo assim?`)) {
        showToast('Lançamento cancelado: nada foi gravado.', 5000);
        return;
      }
      try {
        await DB.sendOrQueue(payload);
        showToast('Viagem gravada e sincronizada em tempo real!');
      } catch (error) {
        if (error.code === 'SHIFT_CLOSED') {
          await silentSync();
          throw error;
        }
        if (!queued(payload)) {
          if (goToLoginIfUnauthorized(error)) return;
          throw error;
        }
        showToast('Sem conexão: viagem salva na fila do celular.');
      }
      payload.itens.forEach((record) => {
        addRecordToCache(record);
        upsertProgressForRecord(record, Number(record.Qtd_Enviada));
      });
      lastSavedTrip = payload.itens;
      pendingLaunchContext = null;
      tripItems = [];
      quantity = 0;
      persistTripDraft();
      renderLots();
      refreshViews();
      setLastRefreshTime();
      savedOk = true;
    } catch (error) {
      showToast(error.message || 'Não foi possível gravar a viagem.', 5000);
    } finally {
      // B4 (P5): estado de sucesso (check + verde) só quando gravou.
      button.classList.remove('button-loading');
      if (savedOk) flashTripSavedState(button, false);
      else { button.innerHTML = button._savedOriginalHtml; button.disabled = isCurrentShiftClosedForOperator(); }
    }
  }

  // B4 (P5): estado de sucesso do botão de registrar viagem — check
  // desenhado + verde por 450 ms; depois volta o rótulo original.
  function flashTripSavedState(button, duasViagens = false) {
    if (!button) return;
    if (button._savedTimer) window.clearTimeout(button._savedTimer);
    if (button._savedOriginalHtml === undefined) button._savedOriginalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('button-success-state');
    button.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg> ${duasViagens ? '2 viagens gravadas!' : 'Viagem gravada!'}`;
    button._savedTimer = window.setTimeout(() => {
      button.classList.remove('button-success-state');
      button.innerHTML = button._savedOriginalHtml;
      button.disabled = isCurrentShiftClosedForOperator();
    }, 450);
  }

  async function syncNow() {
    const button = el('syncButton');
    if (button) button.disabled = true;
    try {
      // B5 (P4): esqueleto só aparece se as listas ainda estiverem vazias.
      beginListSkeletons();
      const result = await DB.syncAll();
      const snapshotAplicado = result.snapshot ? applySnapshot(result.snapshot) : false;
      if (!result.snapshot && Array.isArray(result.records)) records = result.records;
      const storedSession = DB.getSession() || session;
      if (storedSession && SINGLE_SHIFT_PROFILES.includes(String(storedSession.Perfil || '').toUpperCase())) {
        storedSession.Turno = storedSession.Turno_Vinculado;
      }
      session = storedSession;
      SESSAO = session;
      if (isDriver()) {
        if (snapshotAplicado && window.Frota && typeof Frota.updateFromSnapshot === 'function') {
          Frota.updateFromSnapshot(result.snapshot || {});
        }
        if (result.snapshot && !result.snapshot.offline && !result.snapshot.partial) setLastRefreshTime();
        showToast(`Sincronizado! ${result.sent || 0} pendência(s) enviada(s).`);
        return;
      }
      loadGovernanceConfig();
      fillGovernanceForm();
      mergeExistingLots(lotProgress);
      renderLots();
      DB.setCache(records);
      refreshViews();
      if (result.snapshot && !result.snapshot.offline && !result.snapshot.partial) setLastRefreshTime();
      showToast(`Sincronizado! ${result.sent || 0} pendência(s) enviada(s).`);
    } catch (error) {
      if (!goToLoginIfUnauthorized(error)) showToast(error.message || 'Falha ao sincronizar.', 5000);
    } finally {
      if (button) button.disabled = false;
      updateSyncStatus();
    }
  }

  // Puxar para atualizar (11/12/2026, pedido do Eric): gesto estilo
  // Instagram no topo da tela chama a mesma sincronização do antigo
  // botão Atualizar — sem recarregar a página nem perder preenchimento.
  function initPullToRefresh() {
    const indicator = el('ptrIndicator');
    const label = el('ptrLabel');
    if (!indicator || !label) return;
    const THRESHOLD = 72;
    let startY = null;
    let pulling = false;
    let refreshing = false;
    const reset = () => {
      pulling = false;
      startY = null;
      indicator.style.transform = 'translate(-50%, -64px)';
      indicator.style.opacity = '0';
      indicator.classList.remove('ptr-loading');
      label.textContent = 'Puxe para atualizar';
    };
    document.addEventListener('touchstart', (event) => {
      if (refreshing || event.touches.length !== 1) return;
      const shell = el('appShell');
      if (!shell || shell.hidden) return;
      if (window.scrollY > 0) return;
      if (event.target.closest('.sheet, .modal, input, select, textarea')) return;
      startY = event.touches[0].clientY;
      pulling = false;
    }, { passive: true });
    document.addEventListener('touchmove', (event) => {
      if (startY === null || refreshing) return;
      const dy = event.touches[0].clientY - startY;
      if (dy <= 0) { if (pulling) reset(); return; }
      pulling = true;
      const shown = Math.min(dy * 0.55, 96);
      indicator.style.transform = `translate(-50%, ${shown - 64}px)`;
      indicator.style.opacity = String(Math.min(1, dy / THRESHOLD));
      label.textContent = dy >= THRESHOLD ? 'Solte para atualizar' : 'Puxe para atualizar';
      indicator.querySelector('.ptr-spinner').style.transform = `rotate(${dy * 2.4}deg)`;
    }, { passive: true });
    const finish = async () => {
      if (startY === null) return;
      const dy = pulling ? (lastDy || 0) : 0;
      startY = null;
      if (!pulling || dy < THRESHOLD || refreshing) { reset(); return; }
      refreshing = true;
      indicator.classList.add('ptr-loading');
      indicator.style.transform = 'translate(-50%, 0)';
      indicator.style.opacity = '1';
      label.textContent = 'Atualizando…';
      try { await syncNow(); } finally { refreshing = false; reset(); }
    };
    let lastDy = 0;
    document.addEventListener('touchmove', (event) => {
      if (startY !== null) lastDy = event.touches[0].clientY - startY;
    }, { passive: true });
    document.addEventListener('touchend', finish, { passive: true });
    document.addEventListener('touchcancel', () => { startY = null; if (!refreshing) reset(); }, { passive: true });
  }

  function loadGovernanceConfig() {
    const defaults = cloneDefaultGovernance();
    const stored = safeJson(UI_CONFIG_KEY, {});
    const shifts = cloneDefaultGovernance();

    if (stored && typeof stored.shifts === 'object' && stored.shifts !== null) {
      Object.keys(shifts).forEach((shiftKey) => {
        if (stored.shifts[shiftKey]) {
          shifts[shiftKey] = {
            coordinator: String(stored.shifts[shiftKey].coordinator ?? defaults[shiftKey].coordinator),
            leadership: String(stored.shifts[shiftKey].leadership ?? defaults[shiftKey].leadership)
          };
        }
      });
    } else if (stored && (stored.coordinator || stored.leadership)) {
      shifts['Turno B'] = {
        coordinator: String(stored.coordinator || defaults['Turno B'].coordinator),
        leadership: String(stored.leadership || defaults['Turno B'].leadership)
      };
      shifts.Geral = { ...shifts['Turno B'] };
    }

    uiConfig = { shifts };
    try {
      const gov = DB.getCachedConfigFrota && DB.getCachedConfigFrota().governanca;
      if (gov && typeof gov === 'object') {
        Object.keys(shifts).forEach((k) => { if (gov[k]) shifts[k] = { coordinator: String(gov[k].coordinator || ''), leadership: String(gov[k].leadership || '') }; });
        uiConfig = { shifts };
      }
    } catch (_) {}
  }

  function persistUiConfig() {
    if (isGeneralAdmin()) {
      const current = safeJson(UI_CONFIG_KEY, {});
      localStorage.setItem(UI_CONFIG_KEY, JSON.stringify({
        ...current,
        shifts: uiConfig.shifts
      }));
    }
  }

  function ensureGovernanceShiftSelector() {
    let shiftSelect = el('governanceShiftSelect');
    if (shiftSelect) return shiftSelect;

    const coordInput = el('settingsCoordinator');
    const coordLabel = coordInput ? coordInput.closest('label') : null;
    if (!coordLabel || !coordLabel.parentNode) return null;

    const wrapper = document.createElement('label');
    wrapper.innerHTML = `
      <span class="field-label">Turno da Liderança</span>
      <select id="governanceShiftSelect" class="control">
        <option value="Turno A">Turno A</option>
        <option value="Turno B">Turno B</option>
        <option value="Turno C">Turno C</option>
        <option value="Geral">Geral (Visão Consolidada)</option>
      </select>`;
    coordLabel.parentNode.insertBefore(wrapper, coordLabel);

    shiftSelect = el('governanceShiftSelect');
    shiftSelect.addEventListener('change', () => {
      const selected = normalizeShiftLabel(shiftSelect.value);
      const gov = governanceForShift(selected);
      el('settingsCoordinator').value = gov.coordinator;
      el('settingsLeadership').value = gov.leadership;
    });
    return shiftSelect;
  }

  function fillGovernanceForm(targetShift = null) {
    const shiftSelect = ensureGovernanceShiftSelector();
    const activeShiftKey = normalizeShiftLabel(
      targetShift || (shiftSelect && shiftSelect.value) || currentShift()
    );
    if (shiftSelect) {
      shiftSelect.value = activeShiftKey;
      shiftSelect.disabled = !isGeneralAdmin();
    }
    const gov = governanceForShift(activeShiftKey);
    el('settingsCoordinator').value = gov.coordinator;
    el('settingsLeadership').value = gov.leadership;
  }

  async function testConnection() {
    if (!isGeneralAdmin()) {
      showToast('Somente ADMIN_GERAL pode testar a conexão.');
      return;
    }
    const button = el('testConnectionButton');
    button.disabled = true;
    try {
      const result = await DB.testConnection();
      showToast(result.message || 'Conexão autenticada com sucesso.', 4500);
    } catch (error) {
      if (!goToLoginIfUnauthorized(error)) showToast(error.message || 'Falha ao testar conexão.', 5000);
    } finally {
      button.disabled = false;
    }
  }

  async function saveGovernance(event) {
    event.preventDefault();
    if (!isGeneralAdmin()) return;
    const submitButton = event.submitter || null;
    if (submitButton) submitButton.disabled = true;
    try {
      const shiftSelect = ensureGovernanceShiftSelector();
      const targetShift = normalizeShiftLabel(shiftSelect ? shiftSelect.value : currentShift());

      if (!uiConfig.shifts) uiConfig.shifts = cloneDefaultGovernance();
      // Foto de antes da edição: a camada de dados mescla só o turno
      // que mudou sobre o valor fresco do banco (pacote 5), sem apagar
      // liderança de outro turno salva por outro aparelho no meio.
      const shiftsBase = JSON.parse(JSON.stringify(uiConfig.shifts));
      const nextShifts = JSON.parse(JSON.stringify(shiftsBase));
      nextShifts[targetShift] = {
        coordinator: el('settingsCoordinator').value.trim(),
        leadership: el('settingsLeadership').value.trim()
      };

      // Só diz "salva" depois que o banco aceita (ou a fila offline
      // guarda para replay, mesmo padrão de salvar modelo/recurso):
      // antes o toast de sucesso saía sem esperar e uma recusa do
      // banco sumia no catch vazio, com o aparelho já alterado.
      let naFilaOffline = false;
      try {
        await DB.sendOrQueue({ action: 'salvar_governanca', shifts: nextShifts, shifts_base: shiftsBase });
      } catch (error) {
        // sendOrQueue enfileira e relança só o transitório (offline/
        // rede, 429, 5xx); recusa definitiva volta sem enfileirar.
        // Confere a fila de verdade: transitório sem item guardado
        // também é erro, nunca "salva".
        const transitorio = error && (error.code === 'NETWORK_ERROR'
          || Number(error.status) === 429 || Number(error.status) >= 500);
        naFilaOffline = Boolean(transitorio) && DB.getQueue().some((item) =>
          item && item.action === 'salvar_governanca' && !item._queueError
          && JSON.stringify(item.shifts) === JSON.stringify(nextShifts));
        if (!naFilaOffline) {
          if (goToLoginIfUnauthorized(error)) return;
          showToast(`Liderança do ${targetShift} NÃO salva: ${(error && error.message) || 'o banco recusou o salvamento.'} Nada foi alterado neste aparelho; o que você digitou ficou na tela para corrigir e tentar de novo.`, 7000);
          return;
        }
      }

      // Banco aceitou ou fila guardou: só agora o estado local muda.
      uiConfig.shifts = nextShifts;
      persistUiConfig();

      showToast(naFilaOffline
        ? `Liderança do ${targetShift} salva na fila offline — envia ao reconectar.`
        : `Liderança do ${targetShift} salva com sucesso.`);
      refreshViews();
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  }

  function modelComponents(model) {
    return CATALOG[normalizeModelKey(model)]?.components || [];
  }

  const NEW_MODEL_OPTION = '__NOVO_MODELO__';
  function renderModelSelect(selected = '') {
    const select = el('settingsModelSelect');
    const current = selected || select.value || Object.keys(CATALOG)[0];
    select.replaceChildren(
      ...Object.keys(CATALOG).filter((m) => m !== 'SA2/SA6').map((model) => new Option(model, model)),
      new Option('+ Novo modelo…', NEW_MODEL_OPTION)
    );
    select.value = current === NEW_MODEL_OPTION || CATALOG[current] ? current : Object.keys(CATALOG)[0];
    loadModelEditor();
  }

  function loadModelEditor() {
    const model = el('settingsModelSelect').value;
    const creating = model === NEW_MODEL_OPTION;
    const definition = creating ? { total: 0, components: [] } : CATALOG[model];
    const nameRow = el('newModelNameRow');
    if (nameRow) nameRow.hidden = !creating;
    if (creating && el('newModelName')) el('newModelName').value = '';
    el('saveModelButton').textContent = creating ? 'Criar Modelo' : 'Salvar Metas do Modelo';
    const container = el('modelComponentsEditor');
    const slots = [0, 1, 2, 3].map((index) => {
      const existing = definition.components[index] || { name: '', meta: 0 };
      const isOptional = index > 0;
      return `
      <div class="model-editor-grid">
        <label>
          <span class="field-label">Componente ${index + 1}${isOptional ? ' (Opcional)' : ''}</span>
          <input class="control model-component-name" data-slot="${index}" maxlength="100" ${isOptional ? 'placeholder="Opcional"' : 'required'} value="${escapeHtml(existing.name)}">
        </label>
        <label>
          <span class="field-label">Meta</span>
          <input class="control model-component-meta" data-slot="${index}" type="number" min="0" step="1" ${isOptional ? '' : 'required'} value="${existing.meta}">
        </label>
      </div>`;
    }).join('');

    container.innerHTML = slots + `
      <p class="muted-small">De 1 a 4 componentes: preencha só os materiais do modelo, cada um com meta inteira maior que zero.</p>
      <label>
        <span class="field-label">Total_Meta</span>
        <input id="modelTotalInput" class="control" type="number" min="0" step="1" value="${definition.total}" readonly>
      </label>`;

    container.querySelectorAll('.model-component-meta, .model-component-name').forEach((input) =>
      input.addEventListener('input', updateModelTotal)
    );
    updateModelTotal();
  }

  function updateModelTotal() {
    const names = [...document.querySelectorAll('.model-component-name')];
    const metas = [...document.querySelectorAll('.model-component-meta')];
    const total = metas.reduce((sum, input, index) => {
      const value = Number(input.value) || 0;
      if (!names[index]?.value.trim() && value === 0) return sum;
      return sum + value;
    }, 0);
    el('modelTotalInput').value = String(total);
  }

  function captureModelForm() {
    const names = [...document.querySelectorAll('.model-component-name')];
    const metas = [...document.querySelectorAll('.model-component-meta')];
    const components = [];
    for (let index = 0; index < names.length; index++) {
      const nome = names[index].value.trim();
      const metaRaw = metas[index].value.trim();
      const meta = metaRaw === '' ? 0 : Number(metaRaw);
      if (!nome && meta === 0) continue;
      components.push({ Nome: nome, Meta: meta, slot: index + 1 });
    }
    const creating = el('settingsModelSelect').value === NEW_MODEL_OPTION;
    return {
      Novo: creating,
      Modelo_Base: creating ? (el('newModelName')?.value || '') : el('settingsModelSelect').value,
      Componentes: components,
      Total_Meta: components.reduce((sum, item) => sum + (Number(item.Meta) || 0), 0)
    };
  }

  async function saveModel() {
    // Cadastro de modelos aberto (Eric 14/12 17:12): ADMIN_GERAL e
    // LIDER_TURNO criam/editam; Coordenador/Operador/Motorista não.
    if (!isGeneralAdmin() && !isLeader()) {
      showToast('Somente Admin Geral e Liderança podem cadastrar modelos e metas.');
      return;
    }
    const captured = captureModelForm();
    const validacao = window.Util.validarCadastroModelo(
      captured.Modelo_Base, captured.Componentes, modelList(), captured.Novo
    );
    if (!validacao.ok) {
      showToast(validacao.erro, 5000);
      return;
    }
    const payload = {
      action: 'salvar_modelo',
      Novo: captured.Novo,
      Modelo_Base: validacao.Modelo_Base,
      Componentes: validacao.Componentes,
      Total_Meta: validacao.Total_Meta
    };
    const button = el('saveModelButton');
    button.disabled = true;
    try {
      try {
        await DB.sendOrQueue(payload);
        showToast(captured.Novo ? `Modelo ${payload.Modelo_Base} criado e já disponível nos selects!` : 'Modelo e metas atualizados em tempo real!');
      } catch (error) {
        if (!queued(payload)) {
          if (goToLoginIfUnauthorized(error)) return;
          throw error;
        }
        showToast('Modelo salvo na fila offline.');
      }
      const updated = {
        Modelo_Base: payload.Modelo_Base,
        Componentes: payload.Componentes,
        Total_Meta: payload.Total_Meta
      };
      applyModels([updated, ...modelList().filter((item) => item.Modelo_Base !== updated.Modelo_Base)]);
      lotProgress = deriveLocalProgress();
      localStorage.setItem('Progresso_Lotes', JSON.stringify(lotProgress));
      renderModelSelect(updated.Modelo_Base);
      el('newLotModel').replaceChildren(...Object.keys(CATALOG).filter((m) => m !== 'SA2/SA6').map((model) => new Option(model, model)));
      persistAdminCache();
      renderSelectedLot();
      refreshViews();
    } catch (error) {
      showToast(error.message || 'Não foi possível salvar o modelo.', 5000);
    } finally {
      button.disabled = false;
    }
  }

  // Divergências recurso MOTORISTA × usuário MOTORISTA no escopo
  // de quem está em Cadastros (líder: o turno dele; Admin: filtro
  // das listas). Só sinaliza — nada é apagado/corrigido sozinho.
  function divergenciasCadastroVisiveis() {
    if (!canOpenAdminViews()) return [];
    const todas = window.Util.divergenciasCadastroMotoristas(allResources, snapshotUsers);
    const matriculasVisiveis = new Set(visibleUsers(snapshotUsers).map((u) => String(u.Matricula)));
    const recursosVisiveis = new Set(visibleResourcesForAdmin(allResources).map((r) => String(r.ID_Recurso)));
    return todas.filter((d) => {
      if (d.recursoId && recursosVisiveis.has(String(d.recursoId))) return true;
      if (d.matricula && matriculasVisiveis.has(String(d.matricula))) return true;
      if ((d.candidatos || []).some((c) => matriculasVisiveis.has(String(c.matricula)))) return true;
      if (turnKey(d.turno) === 'TODOS' || turnKey(d.turno) === 'ALL') return true;
      if (isLeader()) return turnKey(d.turno) === turnKey(linkedShift());
      if (isGeneralAdmin()) {
        const filtroUsuario = el('userShiftFilter') ? el('userShiftFilter').value : 'ALL';
        const filtroRecurso = el('resourceShiftFilter') ? el('resourceShiftFilter').value : 'ALL';
        if (filtroUsuario === 'ALL' && filtroRecurso === 'ALL') return true;
        return turnKey(d.turno) === turnKey(filtroUsuario) ||
          turnKey(d.turno) === turnKey(filtroRecurso);
      }
      return false;
    });
  }

  function resumoDivergenciasCadastroHtml(divergencias) {
    if (!divergencias.length) return '';
    const visiveis = divergencias.slice(0, 20);
    return `<article class="user-row" role="alert" style="border:1px solid #F59E0B;background:rgba(245,158,11,.10)">
      <div>
        <div class="user-name">⚠ Divergências de cadastro motorista × usuário (${divergencias.length})</div>
        <div class="user-detail">Nada foi apagado. Corrija recurso/usuário para o lançamento identificar um único motorista (nome completo + matrícula + turno).</div>
        <ul style="margin:8px 0 0;padding-left:18px;display:grid;gap:4px">${visiveis.map((d) =>
          `<li>${escapeHtml(d.mensagem)}</li>`).join('')}</ul>
        ${divergencias.length > visiveis.length
          ? `<div class="user-detail">… e mais ${divergencias.length - visiveis.length} divergência(s).</div>` : ''}
      </div>
    </article>`;
  }

  function avisoDivergenciasHtml(divergencias) {
    if (!divergencias.length) return '';
    const mensagens = [...new Set(divergencias.map((d) => d.mensagem))].slice(0, 2);
    return mensagens.map((mensagem) =>
      `<div class="user-detail" role="alert" style="color:#F59E0B">⚠ ${escapeHtml(mensagem)}</div>`
    ).join('');
  }

  function renderUsers() {
    const container = el('usersList');
    const status = el('userManagementStatus');
    const source = snapshotUsers;
    const list = visibleUsers(source);
    adminUsers = list;
    const divergenciasCadastro = divergenciasCadastroVisiveis();
    status.textContent = (isLeader()
      ? `Mostrando ${list.length} cadastro(s) vinculados ao ${linkedShift()}.`
      : `Mostrando ${list.length} usuário(s) cadastrados.`) +
      (divergenciasCadastro.length
        ? ` ⚠ ${divergenciasCadastro.length} divergência(s) de cadastro motorista × usuário para corrigir (detalhe em Motoristas e frotas).`
        : '');
    if (!list.length) {
      container.innerHTML = '<div class="empty-state"><strong class="empty-state-title">Nenhum funcionário</strong><p class="empty-state-text">Nenhum funcionário encontrado para este filtro/turno.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }
    const canDeleteAny = canOpenAdminViews();
    container.innerHTML = list.slice().sort((a, b) =>
      String(a.Nome).localeCompare(String(b.Nome), 'pt-BR')
    ).map((user) => {
      const self = String(user.Matricula) === String(session.Matricula);
      const active = String(user.Ativo).toUpperCase() === 'SIM';
      const role = String(user.Perfil).toUpperCase();
      const isGeneralAdminUser = role === 'ADMIN_GERAL';
      const isAdminRole = !['OPERADOR', 'ESTOQUISTA', 'MOTORISTA'].includes(role);
      const canEditRow = isGeneralAdmin() || (isLeader() && ['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(role));
      const canDeleteRow = canDeleteAny && !isGeneralAdminUser && !self &&
        (isGeneralAdmin() || ['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(role));

      const editButton = canEditRow
        ? `<button class="button edit-user" type="button" data-id="${escapeHtml(user.Matricula)}">${iconSvg('pencil', 16)} Editar</button>`
        : '';
      const deleteButton = canDeleteRow
        ? `<button class="button button-danger delete-user" type="button" data-id="${escapeHtml(user.Matricula)}">${iconSvg('trash-2', 16)} Excluir</button>`
        : (isGeneralAdminUser ? `<span class="user-detail" title="Admin Geral só pode ser removido diretamente no banco de dados">Protegido (BD)</span>` : '');

      const divergenciasUsuario = divergenciasCadastro.filter((d) =>
        String(d.matricula || '') === String(user.Matricula) ||
        (d.candidatos || []).some((c) => String(c.matricula) === String(user.Matricula)));
      return `<article class="user-row">
        <div>
          <div class="user-name">${escapeHtml(user.Nome)}${self ? ' (você)' : ''}</div>
          <div class="user-detail">Matrícula ${escapeHtml(user.Matricula)}</div>
          ${avisoDivergenciasHtml(divergenciasUsuario)}
        </div>
        <div class="user-badges">
          <span class="role-tag${isAdminRole ? ' admin' : ''}">${escapeHtml(role === 'COORDENADOR' ? 'Coordenador' : role)}</span>
          <span class="user-detail">${escapeHtml(user.Turno_Vinculado || 'Sem turno')}</span>
          <span class="user-status${active ? '' : ' inactive'}">${active ? 'ATIVO' : 'BLOQUEADO'}</span>
        </div>
        <div class="user-actions">
          ${editButton}
          ${deleteButton}
        </div>
      </article>`;
    }).join('');
  }

  function applyUserFormPermissions() {
    const role = el('newUserRole');
    const turn = el('newUserShift');
    if (isLeader()) {
      [...role.options].forEach((opt) => {
        opt.hidden = !['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(opt.value);
      });
      if (!['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(role.value)) role.value = 'OPERADOR';
      role.disabled = false;
      turn.value = linkedShift();
      turn.disabled = true;
    } else {
      [...role.options].forEach((opt) => { opt.hidden = false; });
      role.disabled = !isGeneralAdmin();
      // Coordenador/Admin Geral não têm turno vinculado: TODOS, travado.
      if (['COORDENADOR', 'ADMIN_GERAL'].includes(role.value)) turn.value = 'TODOS';
      turn.disabled = !isGeneralAdmin() || ['COORDENADOR', 'ADMIN_GERAL'].includes(role.value);
    }
  }

  function handleUserRoleChange() {
    if (!isGeneralAdmin()) return;
    if (['ADMIN_GERAL', 'COORDENADOR'].includes(el('newUserRole').value)) {
      el('newUserShift').value = 'TODOS';
    } else if (el('newUserShift').value === 'TODOS') {
      el('newUserShift').value = currentShift() === 'Geral' ? 'Turno A' : currentShift();
    }
    applyUserFormPermissions();
  }

  function resetUserForm() {
    editingUserOriginal = '';
    el('userOriginalMatricula').value = '';
    el('userForm').reset();
    el('newUserRole').value = 'OPERADOR';
    el('newUserShift').value = isLeader()
      ? linkedShift()
      : (currentShift() === 'Geral' ? 'Turno A' : currentShift());
    el('newUserActive').value = 'SIM';
    el('createUserButton').textContent = '＋ Cadastrar funcionário';
    el('cancelUserEditButton').hidden = true;
    applyUserFormPermissions();
  }

  function openUserEdit(matricula) {
    const user = adminUsers.find((item) => String(item.Matricula) === String(matricula));
    if (!user) return;
    if (!canOpenAdminViews()) { showToast('Apenas Liderança e Admin Geral podem editar cadastros.'); return; }
    if (isLeader() && (!['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(String(user.Perfil).toUpperCase())
      || turnKey(user.Turno_Vinculado) !== turnKey(linkedShift()))) {
      showToast('Líder de turno só pode editar Operador, Estoquista, Suporte ou Motorista do seu próprio turno.');
      return;
    }
    editingUserOriginal = String(user.Matricula);
    el('userOriginalMatricula').value = editingUserOriginal;
    el('newUserMatricula').value = user.Matricula;
    el('newUserName').value = user.Nome;
    el('newUserPin').value = '';
    el('newUserPin').placeholder = 'Deixe vazio para manter o PIN atual';
    el('newUserRole').value = user.Perfil;
    el('newUserShift').value = user.Turno_Vinculado;
    el('newUserActive').value = user.Ativo;
    el('createUserButton').textContent = 'Salvar alterações';
    el('cancelUserEditButton').hidden = false;
    applyUserFormPermissions();
    el('newUserName').focus();
  }

  function updateLocalUser(payload) {
    const original = String(payload.Matricula_Original || '');
    const updated = {
      Matricula: String(payload.Matricula),
      Nome: String(payload.Nome),
      Perfil: String(payload.Perfil),
      Turno_Vinculado: String(payload.Turno_Vinculado),
      Ativo: String(payload.Ativo)
    };
    const all = snapshotUsers.filter((user) =>
      String(user.Matricula) !== original && String(user.Matricula) !== updated.Matricula
    );
    const nextAll = [...all, updated];
    guardarUsuariosSnapshot(nextAll);
    localStorage.setItem('Config_Usuarios', JSON.stringify(snapshotUsers));
    persistAdminCache();
    renderUsers();
    renderResources();
    renderOperationResources();
  }

  function updateActiveSessionFromUser(payload) {
    const original = String(payload.Matricula_Original || '');
    if (original !== session.Matricula && payload.Matricula !== session.Matricula) return false;
    if (String(payload.Ativo).toUpperCase() !== 'SIM') {
      showLogin('A matrícula desta sessão foi bloqueada.');
      return true;
    }
    const newTurn = ['ADMIN_GERAL', 'COORDENADOR'].includes(payload.Perfil)
      ? currentShift()
      : payload.Turno_Vinculado;
    session = DB.setSession({
      ...session,
      Matricula: payload.Matricula,
      Nome: payload.Nome,
      Perfil: payload.Perfil,
      Turno: newTurn,
      Turno_Vinculado: payload.Turno_Vinculado,
      user: {
        Matricula: payload.Matricula,
        Nome: payload.Nome,
        Perfil: payload.Perfil,
        Turno_Vinculado: payload.Turno_Vinculado,
        Ativo: payload.Ativo
      }
    });
    SESSAO = session;
    localStorage.setItem('byd_operator', session.Nome);
    localStorage.setItem('byd_shift', session.Turno);
    renderAccess();
    return true;
  }

  async function saveUser(payload) {
    try {
      const result = await DB.sendOrQueue(payload);
      if (result.sessionRevoked) {
        showLogin('A sessão foi encerrada porque o acesso foi bloqueado.');
        return false;
      }
      updateActiveSessionFromUser(payload);
      if (Array.isArray(result.users)) {
        guardarUsuariosSnapshot(result.users);
        localStorage.setItem('Config_Usuarios', JSON.stringify(snapshotUsers));
      } else {
        updateLocalUser(payload);
      }
      adminDataOffline = false;
      persistAdminCache();
      renderUsers();
      renderResources();
      renderOperationResources();
      resetUserForm();
      refreshViews();
      showToast(result.mensagem || 'Usuário salvo com sucesso.');
      return true;
    } catch (error) {
      if (!queued(payload)) {
        if (error.code === 'DUPLICATE_MATRICULA') {
          alert('Matrícula já cadastrada para outro funcionário.');
          return false;
        }
        if (goToLoginIfUnauthorized(error)) return false;
        showToast(error.message || 'Não foi possível salvar o funcionário.', 5000);
        return false;
      }
      const changesCurrentUser = payload.Matricula_Original === session.Matricula ||
        payload.Matricula === session.Matricula;
      if (changesCurrentUser) updateActiveSessionFromUser(payload);
      updateLocalUser(payload);
      resetUserForm();
      refreshViews();
      showToast('Alteração salva na fila offline.');
      return true;
    }
  }

  async function createUser(event) {
    event.preventDefault();
    if (!canOpenAdminViews()) { showToast('Apenas Liderança e Admin Geral podem cadastrar funcionários.'); return; }
    const chosenRole = el('newUserRole').value;
    const payload = {
      action: 'salvar_usuario',
      Matricula_Original: el('userOriginalMatricula').value.trim(),
      Matricula: el('newUserMatricula').value.trim(),
      Nome: el('newUserName').value.trim(),
      PIN: el('newUserPin').value.trim(),
      Perfil: isLeader()
        ? (['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(chosenRole) ? chosenRole : 'OPERADOR')
        : chosenRole,
      Turno_Vinculado: isLeader() ? linkedShift() : el('newUserShift').value,
      Ativo: el('newUserActive').value
    };
    const editingUser = Boolean(payload.Matricula_Original);
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(payload.Matricula) || !payload.Nome ||
        (payload.PIN ? !/^\d{4}$/.test(payload.PIN) : !editingUser)) {
      showToast(editingUser
        ? 'Matrícula e nome são obrigatórios. PIN novo, se informado, precisa ter 4 dígitos.'
        : 'Matrícula, nome e PIN de exatamente 4 dígitos são obrigatórios.');
      return;
    }
    const duplicate = DB.getCachedUsers().some((user) =>
      String(user.Matricula) === payload.Matricula &&
      String(user.Matricula) !== payload.Matricula_Original
    );
    if (duplicate) {
      alert('Matrícula já cadastrada para outro funcionário.');
      return;
    }
    if (!['ADMIN_GERAL', 'COORDENADOR', 'LIDER_TURNO', 'SUPORTE_TURNO', 'OPERADOR', 'ESTOQUISTA', 'MOTORISTA'].includes(payload.Perfil)) {
      showToast('Perfil inválido.');
      return;
    }
    if (['ADMIN_GERAL', 'COORDENADOR'].includes(payload.Perfil)) payload.Turno_Vinculado = 'TODOS';
    if (isLeader()) {
      payload.Turno_Vinculado = linkedShift();
    }
    await saveUser(payload);
  }

  async function deleteUser(matricula, triggerButton = null) {
    if (!canOpenAdminViews()) {
      showToast('Apenas Liderança e Admin Geral podem excluir cadastros.');
      return;
    }
    const user = adminUsers.find((item) => String(item.Matricula) === String(matricula));
    if (!user) return;
    if (String(user.Perfil).toUpperCase() === 'ADMIN_GERAL') {
      showToast('Admin Geral não pode ser excluído pelo sistema. Remoção permitida somente no banco de dados.', 5000);
      return;
    }
    if (String(user.Perfil).toUpperCase() === 'COORDENADOR' && !isGeneralAdmin()) {
      showToast('Somente Admin Geral pode excluir cadastro de Coordenador.', 5000);
      return;
    }
    if (isLeader() && (!['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'MOTORISTA'].includes(String(user.Perfil).toUpperCase())
      || turnKey(user.Turno_Vinculado) !== turnKey(linkedShift()))) {
      showToast('Líder de turno só pode excluir cadastros do seu próprio turno.', 5000);
      return;
    }
    if (String(user.Matricula) === String(session.Matricula)) {
      showToast('Não é permitido excluir o usuário atualmente logado.');
      return;
    }
    if (!window.confirm(`Deseja realmente excluir o cadastro de "${user.Nome}" (Matrícula ${user.Matricula} · ${user.Perfil})?\n\nEsta ação remove o registro do sistema.`)) {
      return;
    }

    if (triggerButton) triggerButton.disabled = true;
    const payload = {
      action: 'excluir_usuario',
      Matricula: String(user.Matricula)
    };

    try {
      const result = await DB.sendOrQueue(payload);
      if (Array.isArray(result.users)) {
        guardarUsuariosSnapshot(result.users);
      } else {
        guardarUsuariosSnapshot(snapshotUsers.filter((item) => String(item.Matricula) !== String(user.Matricula)));
      }
      localStorage.setItem('Config_Usuarios', JSON.stringify(snapshotUsers));
      if (editingUserOriginal === String(user.Matricula)) resetUserForm();
      persistAdminCache();
      renderUsers();
      renderResources();
      renderOperationResources();
      refreshViews();
      showToast(result.mensagem || `Cadastro de ${user.Nome} excluído com sucesso.`);
    } catch (error) {
      if (queued(payload)) {
        guardarUsuariosSnapshot(snapshotUsers.filter((item) => String(item.Matricula) !== String(user.Matricula)));
        localStorage.setItem('Config_Usuarios', JSON.stringify(snapshotUsers));
        if (editingUserOriginal === String(user.Matricula)) resetUserForm();
        persistAdminCache();
        renderUsers();
        renderResources();
        renderOperationResources();
        refreshViews();
        showToast(`Cadastro de ${user.Nome} removido localmente; exclusão na fila.`);
        return;
      }
      if (!goToLoginIfUnauthorized(error)) {
        showToast(error.message || 'Não foi possível excluir o cadastro.', 5000);
      }
    } finally {
      if (triggerButton) triggerButton.disabled = false;
    }
  }

  function handleUsersList(event) {
    const edit = event.target.closest('.edit-user');
    if (edit) {
      openUserEdit(edit.dataset.id);
      return;
    }
    const del = event.target.closest('.delete-user');
    if (del) {
      deleteUser(del.dataset.id, del);
    }
  }

  function applyResourceFormPermissions() {
    const shiftSelect = el('resourceShift');
    if (!shiftSelect) return;
    if (isLeader()) {
      shiftSelect.value = linkedShift();
      shiftSelect.disabled = true;
    } else {
      shiftSelect.disabled = !isGeneralAdmin();
    }
  }

  function resetResourceForm() {
    if (!el('resourceForm')) return;
    el('resourceEditId').value = '';
    el('resourceForm').reset();
    el('resourceType').value = 'MOTORISTA';
    el('resourceShift').value = isLeader()
      ? linkedShift()
      : (currentShift() === 'Geral' ? 'Turno B' : currentShift());
    el('resourceActive').value = 'SIM';
    el('saveResourceButton').textContent = '＋ Cadastrar motorista / frota';
    el('cancelResourceEditButton').hidden = true;
    applyResourceFormPermissions();
  }

  function renderResources() {
    const container = el('resourcesList');
    const status = el('resourceManagementStatus');
    if (!container) return;
    const list = visibleResourcesForAdmin(allResources);
    const divergenciasCadastro = divergenciasCadastroVisiveis();
    status.textContent = (isLeader()
      ? `Mostrando ${list.length} motorista(s) e frota(s) exclusivos do ${linkedShift()}.`
      : `Mostrando ${list.length} recurso(s) cadastrados entre os turnos.`) +
      (divergenciasCadastro.length
        ? ` ⚠ ${divergenciasCadastro.length} divergência(s) de cadastro motorista × usuário para corrigir.`
        : '');

    if (!list.length) {
      container.innerHTML = resumoDivergenciasCadastroHtml(divergenciasCadastro) +
        '<div class="empty-state"><strong class="empty-state-title">Nenhum motorista ou frota</strong><p class="empty-state-text">Nenhum motorista ou frota cadastrado neste turno ainda.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="focus-resource">＋ Cadastrar motorista / frota</button></div>';
      return;
    }

    const canDeleteResource = canOpenAdminViews();
    container.innerHTML = resumoDivergenciasCadastroHtml(divergenciasCadastro) + list.slice().sort((a, b) => {
      const typeCmp = String(a.Tipo).localeCompare(String(b.Tipo));
      if (typeCmp !== 0) return typeCmp;
      return String(a.Nome).localeCompare(String(b.Nome), 'pt-BR');
    }).map((res) => {
      const active = String(res.Ativo).toUpperCase() === 'SIM';
      const isFleet = String(res.Tipo).toUpperCase() === 'FROTA';
      const isSeed = String(res.ID_Recurso || '').startsWith('seed-');
      const deleteBtn = (canDeleteResource && !isSeed)
        ? `<button class="button button-danger delete-resource" type="button" data-id="${escapeHtml(res.ID_Recurso)}">${iconSvg('trash-2', 16)} Excluir</button>`
        : '';
      const divergenciasRecurso = isFleet ? [] : divergenciasCadastro.filter((d) =>
        String(d.recursoId || '') === String(res.ID_Recurso) ||
        (d.recursoIds || []).map(String).includes(String(res.ID_Recurso)) ||
        (window.Util.normNomeChave(d.recursoNome) === window.Util.normNomeChave(res.Nome) &&
          turnKey(d.turno) === turnKey(res.Turno_Vinculado)));
      return `<article class="user-row">
        <div>
          <div class="user-name">${escapeHtml(res.Nome)}</div>
          <div class="user-detail">${isFleet ? 'Veículo / Rebocador' : 'Condutor autorizado'}</div>
          ${avisoDivergenciasHtml(divergenciasRecurso)}
        </div>
        <div class="user-badges">
          <span class="role-tag${isFleet ? ' fleet' : ''}">${escapeHtml(res.Tipo)}</span>
          <span class="user-detail">${escapeHtml(res.Turno_Vinculado || 'Sem turno')}</span>
          <span class="user-status${active ? '' : ' inactive'}">${active ? 'ATIVO' : 'BLOQUEADO'}</span>
        </div>
        <div class="user-actions">
          <button class="button edit-resource" type="button" data-id="${escapeHtml(res.ID_Recurso)}">${iconSvg('pencil', 16)} Editar</button>
          ${deleteBtn}
        </div>
      </article>`;
    }).join('');
  }

  function openResourceEdit(id) {
    if (!canOpenAdminViews()) { showToast('Apenas Liderança e Admin Geral podem editar cadastros.'); return; }
    const res = allResources.find((item) => String(item.ID_Recurso) === String(id));
    if (!res) return;
    if (isLeader() && turnKey(res.Turno_Vinculado) !== turnKey(linkedShift())) {
      showToast('Líder de turno só pode editar motoristas e frotas do seu próprio turno.');
      return;
    }
    el('resourceEditId').value = res.ID_Recurso;
    el('resourceType').value = res.Tipo;
    el('resourceName').value = res.Nome;
    el('resourceShift').value = res.Turno_Vinculado;
    el('resourceActive').value = res.Ativo;
    el('saveResourceButton').textContent = 'Salvar alteração';
    el('cancelResourceEditButton').hidden = false;
    applyResourceFormPermissions();
    el('resourceName').focus();
  }

  async function saveResource(event) {
    event.preventDefault();
    if (!canOpenAdminViews()) { showToast('Apenas Liderança e Admin Geral podem cadastrar motorista/frota.'); return; }
    if (isLeader() && el('resourceEditId').value.trim()) {
      const existing = allResources.find((item) => String(item.ID_Recurso) === el('resourceEditId').value.trim());
      if (existing && turnKey(existing.Turno_Vinculado) !== turnKey(linkedShift())) {
        showToast('Líder de turno só pode editar motoristas e frotas do seu próprio turno.');
        return;
      }
    }
    const payload = {
      action: 'salvar_recurso',
      ID_Recurso: el('resourceEditId').value.trim(),
      Tipo: el('resourceType').value,
      Nome: el('resourceName').value.trim().toUpperCase(),
      Turno_Vinculado: isLeader() ? linkedShift() : el('resourceShift').value,
      Ativo: el('resourceActive').value
    };
    if (!payload.Nome) {
      showToast('Informe o nome do motorista ou identificação da frota.');
      return;
    }
    const button = el('saveResourceButton');
    button.disabled = true;
    try {
      const result = await DB.sendOrQueue(payload);
      if (Array.isArray(result.resources)) {
        allResources = result.resources;
      } else {
        const idx = allResources.findIndex((r) => r.ID_Recurso === payload.ID_Recurso);
        const item = { ...payload, ID_Recurso: payload.ID_Recurso || `local-${Date.now()}` };
        if (idx >= 0) allResources[idx] = item;
        else allResources.push(item);
        localStorage.setItem('Cadastro_Recursos_Turno', JSON.stringify(allResources));
      }
      resetResourceForm();
      renderResources();
      renderOperationResources();
      showToast(result.mensagem || 'Cadastro salvo e liberado para o turno!');
    } catch (error) {
      if (!queued(payload)) {
        if (goToLoginIfUnauthorized(error)) return;
        showToast(error.message || 'Erro ao salvar motorista/frota.', 5000);
        return;
      }
      resetResourceForm();
      renderResources();
      renderOperationResources();
      showToast('Salvo na fila offline.');
    } finally {
      button.disabled = false;
    }
  }

  async function deleteResource(id, triggerButton = null) {
    if (!canOpenAdminViews()) {
      showToast('Apenas Liderança e Admin Geral podem excluir cadastros.');
      return;
    }
    const res = allResources.find((item) => String(item.ID_Recurso) === String(id));
    if (!res) return;
    if (isLeader() && turnKey(res.Turno_Vinculado) !== turnKey(linkedShift())) {
      showToast('Líder de turno só pode excluir cadastros do seu próprio turno.');
      return;
    }
    if (String(res.ID_Recurso || '').startsWith('seed-')) {
      showToast('Cadastro padrão do sistema não pode ser excluído; edite para bloquear.');
      return;
    }
    const tipoLabel = String(res.Tipo).toUpperCase() === 'FROTA' ? 'a frota' : 'o motorista';
    if (!window.confirm(`Deseja realmente excluir ${tipoLabel} "${res.Nome}" (${res.Turno_Vinculado})?`)) {
      return;
    }

    if (triggerButton) triggerButton.disabled = true;
    const payload = {
      action: 'excluir_recurso',
      ID_Recurso: String(res.ID_Recurso)
    };

    try {
      const result = await DB.sendOrQueue(payload);
      if (Array.isArray(result.resources)) {
        allResources = result.resources;
      } else {
        allResources = allResources.filter((item) => String(item.ID_Recurso) !== String(res.ID_Recurso));
        localStorage.setItem('Cadastro_Recursos_Turno', JSON.stringify(allResources));
      }
      if (el('resourceEditId') && el('resourceEditId').value === String(res.ID_Recurso)) {
        resetResourceForm();
      }
      persistAdminCache();
      renderResources();
      renderOperationResources();
      refreshViews();
      showToast(`${res.Nome} excluído com sucesso.`);
    } catch (error) {
      if (queued(payload)) {
        allResources = allResources.filter((item) => String(item.ID_Recurso) !== String(res.ID_Recurso));
        localStorage.setItem('Cadastro_Recursos_Turno', JSON.stringify(allResources));
        if (el('resourceEditId') && el('resourceEditId').value === String(res.ID_Recurso)) {
          resetResourceForm();
        }
        persistAdminCache();
        renderResources();
        renderOperationResources();
        refreshViews();
        showToast(`${res.Nome} removido localmente; exclusão na fila.`);
        return;
      }
      if (!goToLoginIfUnauthorized(error)) {
        showToast(error.message || 'Erro ao excluir cadastro.', 5000);
      }
    } finally {
      if (triggerButton) triggerButton.disabled = false;
    }
  }

  function handleResourcesList(event) {
    const edit = event.target.closest('.edit-resource');
    if (edit) {
      openResourceEdit(edit.dataset.id);
      return;
    }
    const del = event.target.closest('.delete-resource');
    if (del) {
      deleteResource(del.dataset.id, del);
    }
  }

  function openEdit(record) {
    if (String(record.Status || '').toUpperCase() === 'ESTORNADO') {
      showToast('Lançamento estornado não pode ser editado. Lance uma nova viagem.', 4500);
      return;
    }
    el('editRecordId').value = record.ID_Apontamento;
    el('editLotName').value = window.Util.rotuloLote(record.Modelo_Base, record.Nome_Lote) || '';
    // Modelo legado SA2/SA6 não é ofertado (pacote 4): registro
    // antigo escolhe SA2 ou SA6 na edição, igual ao lançamento novo.
    const modelosEditaveis = Object.keys(CATALOG).filter((model) => model !== 'SA2/SA6');
    el('editModelSelect').replaceChildren(
      new Option('Selecione o modelo', ''),
      ...modelosEditaveis.map((model) => new Option(model, model))
    );
    const model = normalizeModelKey(record.Modelo_Base);
    el('editModelSelect').value = modelosEditaveis.includes(model) ? model : '';
    el('editQuantityInput').value = String(record.Qtd_Enviada ?? 1);

    const shift = record.Turno || currentShift();
    const driverResources = allowedResourcesForShift('MOTORISTA', shift);
    const marcadorRecord = window.Util.parseMarcadorMotoristaId(record);
    const identidadePorRecurso = new Map(driverResources.map((item) => [
      item,
      window.Util.resolverIdentidadeMotoristaLancamento(item, snapshotUsers, shift)
    ]));
    const opcoesMotorista = driverResources.map((item) => {
      const identidade = identidadePorRecurso.get(item);
      const rotulo = String(item.Nome || '').trim().split(/\s+/)[0] +
        (identidade.ok ? '' : ' ⚠');
      return new Option(rotulo, item.Nome);
    });
    const recursoSelecionado = driverResources.find((item) => {
      const identidade = identidadePorRecurso.get(item);
      return (marcadorRecord && identidade.ok &&
          identidade.matricula === marcadorRecord.matricula) ||
        (identidade.ok &&
          window.Util.normNomeChave(identidade.nomeCompleto) ===
            window.Util.normNomeChave(record.Motorista)) ||
        item.Nome === record.Motorista;
    });
    if (record.Motorista && !recursoSelecionado) {
      opcoesMotorista.unshift(new Option(
        String(record.Motorista || '').trim().split(/\s+/)[0] || record.Motorista,
        record.Motorista));
    }
    el('editDriverInput').replaceChildren(...opcoesMotorista);
    el('editDriverInput').value = recursoSelecionado
      ? recursoSelecionado.Nome : (record.Motorista || '');

    const fleets = allowedResourcesForShift('FROTA', shift).map((f) => f.Nome);
    if (record.Frota && !fleets.includes(record.Frota)) fleets.unshift(record.Frota);
    el('editFleetInput').replaceChildren(...fleets.map((name) => new Option(name, name)));
    el('editFleetInput').value = record.Frota || '';

    renderEditComponents(record.Componente);
    openSheet('editModal', 'full');
  }

  function renderEditComponents(selected = '') {
    const components = modelComponents(el('editModelSelect').value);
    el('editComponentSelect').replaceChildren(...components.map((component) => new Option(component.name, component.name)));
    if (components.some((component) => component.name === selected)) el('editComponentSelect').value = selected;
  }

  async function submitEdit(event) {
    event.preventDefault();
    if (!canOperate()) { showToast('Seu perfil não pode editar lançamento.', 4500); return; }
    const record = records.find((item) => item.ID_Apontamento === el('editRecordId').value);
    if (!record) {
      showToast('Lançamento não encontrado no histórico.', 5000);
      return;
    }
    if (String(record.Status || '').toUpperCase() === 'ESTORNADO') {
      showToast('Lançamento estornado não pode ser editado. Lance uma nova viagem.', 4500);
      return;
    }
    const quantity = Number(el('editQuantityInput').value);
    const modeloEditado = window.Util.normalizarModeloBase(el('editModelSelect').value);
    if (!modeloEditado || modeloEditado === 'SA2/SA6') {
      showToast('Escolha o modelo do lançamento (SA2 e SA6 são modelos diferentes).', 5000);
      return;
    }
    // Lote canonizado modelo+código, igual ao lançamento (pacote 4):
    // texto livre sem canonizar criava grafia nova do mesmo lote.
    const loteCanonico = window.Util.normalizarLote(modeloEditado, el('editLotName').value);
    if (!loteCanonico) {
      showToast('Confira o lote: modelo primeiro, depois o código (ex.: EQE 540).', 5000);
      return;
    }
    // Identidade na edição: recurso selecionado resolve para o
    // nome completo; com marcador gravado, trocar de motorista
    // sem trocar a matrícula creditaria a pessoa errada — bloqueia
    // e orienta estornar + lançar nova viagem. Manter o mesmo
    // motorista legado (sem marcador) não trava a edição.
    const motoristaSelecionado = el('editDriverInput').value.trim();
    const marcadorRecord = window.Util.parseMarcadorMotoristaId(record);
    const recursoSelecionado = allowedResourcesForShift(
      'MOTORISTA', record.Turno || currentShift())
      .find((item) => item.Nome === motoristaSelecionado);
    let motoristaEditado = motoristaSelecionado;
    if (recursoSelecionado) {
      const identidade = window.Util.resolverIdentidadeMotoristaLancamento(
        recursoSelecionado, snapshotUsers, record.Turno || currentShift());
      if (identidade.ok) {
        if (marcadorRecord && identidade.matricula !== marcadorRecord.matricula) {
          showToast('Este lançamento já tem identidade do motorista gravada. Para trocar de motorista, estorne e lance uma nova viagem.', 6000);
          return;
        }
        motoristaEditado = identidade.nomeCompleto;
      } else if (marcadorRecord ||
          window.Util.normNomeChave(motoristaSelecionado) !==
            window.Util.normNomeChave(record.Motorista)) {
        showToast(`Cadastro do motorista divergente: ${identidade.motivo} Não troquei o motorista; peça à liderança para corrigir em Cadastros.`, 6000);
        return;
      } else {
        motoristaEditado = record.Motorista;
      }
    } else if (marcadorRecord &&
        window.Util.normNomeChave(motoristaSelecionado) !==
          window.Util.normNomeChave(record.Motorista)) {
      showToast('Este lançamento já tem identidade do motorista gravada. Para trocar de motorista, estorne e lance uma nova viagem.', 6000);
      return;
    }
    const payload = {
      action: 'editar_apontamento',
      ID_Apontamento: record.ID_Apontamento,
      Nome_Lote: loteCanonico.nome,
      Modelo_Base: modeloEditado,
      Componente: el('editComponentSelect').value,
      Qtd_Enviada: quantity,
      Motorista: motoristaEditado,
      Frota: el('editFleetInput').value.trim()
    };
    if (!payload.Nome_Lote || !payload.Componente || !Number.isInteger(quantity) || quantity <= 0) {
      showToast('Confira lote, componente e quantidade.', 5000);
      return;
    }
    // Mesmas travas do lançamento novo, antes de enfileirar offline:
    // lote ativo, lote/material não finalizados e teto da meta.
    const lotDestino = activeLots.find((lot) =>
      window.Util.mesmoLoteCanonico(lot.model, lot.name, payload.Modelo_Base, payload.Nome_Lote));
    if (!lotDestino) {
      showToast(`Lote ${payload.Nome_Lote} (${payload.Modelo_Base}) não está ativo. Confira modelo e código.`, 5000);
      return;
    }
    if (lotFinalizadoOperacao(payload.Modelo_Base, payload.Nome_Lote)) {
      showToast(`Lote finalizado: ${payload.Nome_Lote}. Edição bloqueada até reabrir o lote no Cockpit.`, 5000);
      return;
    }
    if (materialFinalizadoOperacao(payload.Modelo_Base, payload.Nome_Lote, payload.Componente)) {
      showToast(`Material finalizado: ${payload.Nome_Lote} · ${payload.Componente}. Edição bloqueada (registro antigo de material finalizado).`, 5000);
      return;
    }
    const definitionDestino = CATALOG[normalizeModelKey(payload.Modelo_Base)];
    const compDestino = definitionDestino?.components.find(
      (c) => window.Util.normNomeChave(c.name) === window.Util.normNomeChave(payload.Componente));
    if (compDestino && compDestino.meta > 0) {
      const mesmoDestino = window.Util.chaveComponenteLote(
          record.Modelo_Base, record.Nome_Lote, record.Componente)
        === window.Util.chaveComponenteLote(payload.Modelo_Base, payload.Nome_Lote, payload.Componente);
      const enviadoAtual = sentForLotComponent(lotDestino, compDestino.name);
      const enviadoOutros = Math.max(0, enviadoAtual - (mesmoDestino ? Number(record.Qtd_Enviada) || 0 : 0));
      const teto = mesmoDestino ? Math.max(compDestino.meta, enviadoAtual) : compDestino.meta;
      if (enviadoOutros + quantity > teto) {
        showToast(
          `Quantidade (${enviadoOutros + quantity}) ultrapassa a meta do lote ${payload.Nome_Lote} · ${compDestino.name} (${compDestino.meta} paletes).`,
          5000
        );
        return;
      }
    }
    const button = el('saveEditButton');
    button.disabled = true;
    try {
      try {
        await DB.sendOrQueue(payload);
        showToast('Lançamento atualizado em tempo real.');
      } catch (error) {
        if (!queued(payload)) {
          if (goToLoginIfUnauthorized(error)) return;
          throw error;
        }
        showToast('Edição salva na fila offline.');
      }
      const previousRecord = { ...record };
      if (previousRecord.Status !== 'ESTORNADO') {
        upsertProgressForRecord(previousRecord, -Number(previousRecord.Qtd_Enviada));
      }
      Object.assign(record, {
        Nome_Lote: payload.Nome_Lote,
        Modelo_Base: payload.Modelo_Base,
        Componente: payload.Componente,
        Qtd_Enviada: payload.Qtd_Enviada,
        Motorista: payload.Motorista,
        Frota: payload.Frota
      });
      if (record.Status !== 'ESTORNADO') upsertProgressForRecord(record, Number(payload.Qtd_Enviada));
      const lot = activeLots.find((item) =>
        window.Util.mesmoLoteCanonico(item.model, item.name, record.Modelo_Base, record.Nome_Lote)
      );
      if (lot) lot.model = record.Modelo_Base;
      persistLots();
      DB.setCache(records);
      closeSheet('editModal');
      renderLots();
      refreshViews();
    } catch (error) {
      showToast(error.message || 'Não foi possível editar o lançamento.', 5000);
    } finally {
      button.disabled = false;
    }
  }

  async function handleHistoryClick(event) {
    const resend = event.target.closest('.resend-button');
    const reverse = event.target.closest('.reverse-button');
    const edit = event.target.closest('.edit-record-button');
    if (resend) {
      const record = records.find((item) => item.ID_Apontamento === resend.dataset.id);
      if (record) await shareReport(record);
      return;
    }
    if (edit) {
      const record = records.find((item) => item.ID_Apontamento === edit.dataset.id);
      if (record) openEdit(record);
      return;
    }
    if (!reverse) return;
    const record = records.find((item) => item.ID_Apontamento === reverse.dataset.id);
    if (!record || record.Status === 'ESTORNADO') return;
    el('reverseRecordId').value = record.ID_Apontamento;
    el('reverseReasonInput').value = '';
    openSheet('reverseModal', 'peek');
  }

  async function submitReverse(event) {
    event.preventDefault();
    if (!canOperate()) { showToast('Seu perfil não pode estornar lançamento.', 4500); return; }
    const record = records.find((item) => item.ID_Apontamento === el('reverseRecordId').value);
    const reason = el('reverseReasonInput').value.trim();
    if (!record || record.Status === 'ESTORNADO' || !reason) return;
    const payload = {
      action: 'reverse',
      ID_Apontamento: record.ID_Apontamento,
      Status: 'ESTORNADO',
      Motivo_Estorno: reason
    };
    const button = el('confirmReverseButton');
    button.disabled = true;
    try {
      try {
        await DB.sendOrQueue(payload);
        showToast('Lançamento estornado em tempo real.');
      } catch (error) {
        if (!queued(payload)) {
          if (goToLoginIfUnauthorized(error)) return;
          throw error;
        }
        showToast('Estorno salvo na fila offline.');
      }
      record.Status = 'ESTORNADO';
      record.Motivo_Estorno = reason;
      upsertProgressForRecord(record, -Number(record.Qtd_Enviada));
      DB.setCache(records);
      closeSheet('reverseModal');
      refreshViews();
    } catch (error) {
      showToast(error.message || 'Não foi possível estornar o lançamento.', 5000);
    } finally {
      button.disabled = false;
    }
  }

  // B1 (P3): pill da nav, saída em fade e volta à raiz.
  let pendingScreenSwitch = null;

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function moveNavPill() {
    const pill = el('navPill');
    const inner = el('navInner');
    if (!pill || !inner) return;
    const active = inner.querySelector('.nav-button.active:not([hidden])');
    if (!active || (el('bottomNav') && el('bottomNav').hidden)) {
      pill.style.opacity = '0';
      return;
    }
    pill.style.opacity = '1';
    pill.style.left = `${active.offsetLeft}px`;
    pill.style.width = `${active.offsetWidth}px`;
  }


  // Correção da conferência (Eric 14/12 16:26): só Suporte/
  // Liderança/Admin, um toque + confirmação, sem formulário e sem
  // material. O registro local entra no cache na hora (divergência
  // some mesmo se cair na fila offline); ID determinístico evita
  // duplicar em toque duplo/replay.
  async function corrigirViagemDireto(payload) {
    if (!payload || !window.Util.podeCorrigirConferencia(profile()) || isCoordinator()) {
      refreshViews();
      return;
    }
    const ok = window.confirm(
      `Adicionar esta viagem à conta de ${payload.Motorista} (frota ${payload.Frota})?\n` +
      'Sem material e sem paletes — só corrige a conferência e a viagem conta para o motorista.'
    );
    if (!ok) { refreshViews(); return; }
    const record = {
      ID_Apontamento: payload.ID_Apontamento,
      ID_Viagem: payload.ID_Viagem,
      DataHora: payload.DataHora,
      Data_Ref: payload.Data_Ref,
      Hora_Ref: payload.Hora_Ref,
      Operador: currentOperator(),
      Turno: payload.Turno,
      Nome_Lote: '',
      Modelo_Base: '',
      Componente: '',
      Qtd_Enviada: 0,
      Motorista: payload.Motorista,
      Frota: payload.Frota,
      Status: 'ENTREGUE',
      Motivo_Estorno: '',
      Observacao_Auditoria: `${window.Util.CORRECAO_MARCADOR} Viagem adicionada ao motorista sem material`
    };
    let fila = false;
    try {
      await DB.sendOrQueue(payload);
    } catch (error) {
      if (!queued(payload)) {
        if (!goToLoginIfUnauthorized(error)) {
          showToast(error.message || 'Não foi possível corrigir a viagem.', 6000);
        }
        refreshViews();
        return;
      }
      fila = true;
    }
    addRecordToCache(record);
    refreshViews();
    showToast(fila
      ? `Correção na fila offline: viagem de ${payload.Motorista} (frota ${payload.Frota}) entra ao reconectar.`
      : `Corrigido: viagem adicionada à conta de ${payload.Motorista} (frota ${payload.Frota}), sem material.`, 6000);
  }

  async function corrigirFrotaLancamento(viagem, novaFrota) {
    if (!viagem || !window.Util.podeCorrigirConferencia(profile()) || isCoordinator()) return;
    const payloads = window.Util.correcaoFrotaPayloads(viagem, novaFrota);
    if (!payloads.length) {
      showToast('Nada para corrigir: confira a frota selecionada.', 5000);
      refreshViews();
      return;
    }
    let fila = false;
    try {
      for (const payload of payloads) {
        try {
          await DB.sendOrQueue(payload);
        } catch (error) {
          if (!queued(payload)) throw error;
          fila = true;
        }
        const record = records.find((r) => r.ID_Apontamento === payload.ID_Apontamento);
        if (record) record.Frota = payload.Frota;
      }
      DB.setCache(records);
      refreshViews();
      showToast(fila
        ? `Correção de frota na fila offline (${payloads.length} item(ns) -> frota ${novaFrota}).`
        : `Frota corrigida para ${novaFrota} em ${payloads.length} item(ns) da viagem.`, 6000);
    } catch (error) {
      if (!goToLoginIfUnauthorized(error)) {
        showToast(error.message || 'Não foi possível corrigir a frota.', 6000);
      }
      refreshViews();
    }
  }

  function mudarAba(view) {
    if (!session) {
      showLogin('Faça login para acessar o sistema.');
      return false;
    }
    if (isDriver()) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      if (el('motoristaView')) el('motoristaView').classList.add('active');
      if (window.Frota && typeof Frota.render === 'function') Frota.render();
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return true;
    }
    if (isCoordinator() && !['cockpit', 'frotas'].includes(view)) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      el('cockpitView').classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === 'cockpit'));
      moveNavPill();
      showToast('Perfil Coordenador é somente leitura: Cockpit, Relatórios e Frotas.', 4500);
      return false;
    }
    if (view === 'estoque' && !canOpenEstoque()) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      el('operationView').classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === 'operation'));
      moveNavPill();
      showToast('Acesso ao Estoque restrito.', 4500);
      return false;
    }
    if (['cockpit', 'frotas'].includes(view) && !canOpenCockpit()) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      el('operationView').classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === 'operation'));
      moveNavPill();
      showToast('Acesso restrito a Liderança, Suporte, Coordenador ou Admin Geral.', 4500);
      return false;
    }
    if (view === 'settings' && !canOpenAdminViews()) {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      el('operationView').classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === 'operation'));
      moveNavPill();
      showToast('Acesso restrito a ADMIN_GERAL ou LIDER_TURNO.', 4500);
      return false;
    }
    const views = {
      operation: 'operationView',
      estoque: 'estoqueView',
      cockpit: 'cockpitView',
      frotas: 'frotasView',
      settings: 'settingsView'
    };
    if (!views[view] || !el(views[view])) return false;
    const target = el(views[view]);
    // B1 (P3): tocar na aba ativa volta à raiz — e cancela uma troca em curso.
    if (target.classList.contains('active')) {
      clearTimeout(pendingScreenSwitch);
      pendingScreenSwitch = null;
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return true;
    }
    clearTimeout(pendingScreenSwitch);
    pendingScreenSwitch = null;
    const activate = () => {
      document.querySelectorAll('.screen').forEach((screen) => screen.classList.remove('active'));
      target.classList.add('active');
      document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
      moveNavPill();
      // B1 (P3): entrada escalonada dos cards — stagger de 40 ms, teto 400 ms.
      target.querySelectorAll('.card').forEach((card, index) => {
        card.style.setProperty('--i', String(Math.min(index, 10)));
      });
      target.classList.add('entering');
      setTimeout(() => target.classList.remove('entering'), 700);
      if (view === 'estoque' && window.Estoque && typeof Estoque.init === 'function') {
        Estoque.init(session, buildCurrentSnapshot());
      }
      if (view === 'cockpit' && window.Cockpit && typeof Cockpit.update === 'function') {
        Cockpit.update(scopedRecordsForShift(), cockpitContext());
      }
      if (view === 'frotas' && window.Frota && typeof Frota.init === 'function') {
        Frota.init(session, {
          Cadastro_Recursos_Turno: allResources,
          Frotas_Patio: DB.getCachedFrotasPatio(),
          Ciclos_Viagens: DB.getCachedCiclosViagens(),
          Config_Frota: DB.getCachedConfigFrota()
        });
      }
      if (view === 'settings') {
        renderAccess();
        fillGovernanceForm();
        renderUsers();
        renderResources();
      }
    };
    const current = document.querySelector('.screen.active');
    if (current && current !== target && !prefersReducedMotion()) {
      // B1 (P3): saída em fade de 150 ms antes de entrar a próxima tela.
      current.classList.add('screen-leaving');
      pendingScreenSwitch = setTimeout(() => {
        current.classList.remove('screen-leaving');
        pendingScreenSwitch = null;
        activate();
      }, 150);
    } else {
      activate();
    }
    return true;
  }

  function changeGeneralShift() {
    if (!isGeneralAdmin() && !isCoordinator()) return;
    const turn = el('generalShiftSelect').value;
    if (!['Turno A', 'Turno B', 'Turno C', 'Geral'].includes(turn)) return;
    session = DB.setSession({ ...session, Turno: turn });
    SESSAO = session;
    if (!DB.isGuestSession()) localStorage.setItem('byd_shift', turn);
    renderAccess();
    fillGovernanceForm(turn);
    renderOperationResources();
    renderLots();
    refreshViews();
  }

  function updateLoginShiftForUser() {
    const matricula = el('loginMatricula').value.trim();
    const user = DB.getCachedUsers().find((item) => String(item.Matricula) === matricula);
    const select = el('loginShift');
    const generalOption = select.querySelector('[data-admin-general="true"]');
    const isGeneral = user && ['ADMIN_GERAL', 'COORDENADOR'].includes(String(user.Perfil).toUpperCase());
    generalOption.hidden = !isGeneral;
    if (isGeneral) {
      select.disabled = false;
      return;
    }
    if (user && SINGLE_SHIFT_PROFILES.includes(String(user.Perfil).toUpperCase())) {
      select.value = user.Turno_Vinculado;
      select.disabled = true;
      return;
    }
    select.disabled = false;
    if (select.value === 'Geral') select.value = 'Turno B';
  }

  // Origem do novo lote: botao do Estoque marca ESTOQUE antes de
  // abrir o mesmo modal; botao da Operacao = EXPEDICAO (piso).
  let tipoNovoLote = 'EXPEDICAO';
  function podeCriarLote(tipo) {
    if (canOperate()) return true;
    return tipo === 'ESTOQUE' && profile() === 'ESTOQUISTA';
  }

  async function createLot(event) {
    event.preventDefault();
    const tipoLote = tipoNovoLote === 'ESTOQUE' ? 'ESTOQUE' : 'EXPEDICAO';
    if (!podeCriarLote(tipoLote)) { showToast('Seu perfil não pode criar lote.', 4500); return; }
    if (isCurrentShiftClosedForOperator()) {
      showToast('Turno encerrado pela liderança. Criação de lote bloqueada para operadores.', 5000);
      return;
    }
    const modelSelecionado = el('newLotModel').value;
    const codigoDigitado = el('newLotName').value.trim();
    if (currentShift() === 'Geral') {
      showToast('Selecione um turno específico antes de abrir um lote.');
      return;
    }
    // Modelo primeiro, código depois — formato obrigatório
    // MODELO+CÓDIGO ("EQE 540", "SC3HBL 30"), sem repetir prefixo.
    const canonico = window.Util.normalizarLote(modelSelecionado, codigoDigitado);
    if (!canonico || !CATALOG[canonico.modeloBase]) {
      showToast('Informe o modelo e o código do lote (ex.: EQE 540).');
      return;
    }
    const model = canonico.modeloBase;
    const name = canonico.nome;
    const existente = todosLotes.find((lot) =>
      window.Util.mesmoLoteCanonico(lot.model, lot.name, model, name)
    );
    if (existente && (tipoLote === 'ESTOQUE') !== ehLoteEstoque(model, name)) {
      // Codigo unico entre os tipos: nao reaproveita nem converte.
      showToast(tipoLote === 'ESTOQUE'
        ? `Lote ${canonico.rotulo} já existe como expedição da operação — use outro código para o estoque.`
        : `Lote ${canonico.rotulo} é lote único do estoque — use outro código para a expedição.`, 6000);
      return;
    }
    if (existente && tipoLote === 'ESTOQUE') {
      closeSheet('batchModal');
      el('batchForm').reset();
      refreshViews();
      showToast(`Lote do estoque ${canonico.rotulo} já estava ativo — sem duplicar.`, 5000);
      return;
    }
    if (existente) {
      // Duplicado não cria segundo: seleciona o que já existe.
      selectedLotId = existente.id;
      selectedComponent = CATALOG[model].components[0].name;
      quantity = 0;
      persistTripDraft();
      closeSheet('batchModal');
      el('batchForm').reset();
      renderLots();
      refreshViews();
      showToast(`Lote ${canonico.rotulo} já estava ativo — selecionado, sem duplicar.`, 5000);
      return;
    }
    const lot = {
      id: `LOT-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      name,
      model,
      createdAt: new Date().toISOString(),
      createdLocalAt: Date.now(),
      shift: currentShift()
    };
    const payload = {
      action: 'salvar_lote',
      ID_Lote: lot.id,
      Nome_Lote: lot.name,
      Modelo_Base: lot.model,
      Turno_Vinculado: lot.shift,
      Data_Criacao: lot.createdAt,
      Tipo_Lote: tipoLote
    };
    todosLotes.push(lot);
    if (tipoLote !== 'ESTOQUE') {
      activeLots.push(lot);
      selectedLotId = lot.id;
      selectedComponent = CATALOG[model].components[0].name;
      quantity = 0;
    }
    persistLots();
    persistTripDraft();
    closeSheet('batchModal');
    el('batchForm').reset();
    renderLots();
    refreshViews();
    try {
      await DB.sendOrQueue(payload);
    } catch (error) {
      if (error.code === 'SHIFT_CLOSED') {
        activeLots = activeLots.filter((item) => item.id !== lot.id);
        todosLotes = todosLotes.filter((item) => item.id !== lot.id);
        DB.removeLotFromLocal({ ID_Lote: lot.id, Nome_Lote: lot.name, Modelo_Base: lot.model });
        await silentSync();
        showToast(error.message, 5000);
        return;
      }
      if (!queued(payload)) {
        activeLots = activeLots.filter((item) => item.id !== lot.id);
        todosLotes = todosLotes.filter((item) => item.id !== lot.id);
        DB.removeLotFromLocal({ ID_Lote: lot.id, Nome_Lote: lot.name, Modelo_Base: lot.model });
        renderLots();
        refreshViews();
        if (goToLoginIfUnauthorized(error)) return;
        showToast(error.message || 'Não foi possível salvar o lote.', 5000);
        return;
      }
    }
    renderLots();
    refreshViews();
    showToast(DB.getQueue().some((item) => item.ID_Lote === lot.id)
      ? `Lote ${name} salvo na fila offline.`
      : tipoLote === 'ESTOQUE'
        ? `Lote do estoque ${name} criado — fora da operação e do relatório.`
        : `Lote ${name} criado e visível para todos os operadores!`);
  }

  async function deleteSelectedLot() {
    if (!canOperate()) { showToast('Seu perfil não pode excluir lote.', 4500); return; }
    if (isCurrentShiftClosedForOperator()) {
      showToast('Turno encerrado pela liderança. Ação bloqueada para operadores.', 4500);
      return;
    }
    const lot = currentLot();
    if (!lot) {
      showToast('Selecione um lote para excluir.');
      return;
    }
    const hasStagedItems = tripItems.some((item) =>
      window.Util.mesmoLoteCanonico(item.Modelo_Base, item.Nome_Lote, lot.model, lot.name)
    );
    if (hasStagedItems) {
      showToast('Remova os materiais deste lote da carga atual antes de excluí-lo.', 4500);
      return;
    }
    const hasActiveRecords = records.some((record) =>
      String(record.Status || '').toUpperCase() !== 'ESTORNADO' &&
      window.Util.mesmoLoteCanonico(record.Modelo_Base, record.Nome_Lote, lot.model, lot.name)
    );
    if (hasActiveRecords) {
      showToast('Este lote possui lançamentos ativos. Estorne-os antes de excluir o lote.', 5000);
      return;
    }
    if (!window.confirm(`Deseja realmente excluir o lote "${lot.name} (${lot.model})"?`)) {
      return;
    }

    const button = el('deleteBatchButton');
    if (button) button.disabled = true;

    const payload = {
      action: 'excluir_lote',
      ID_Lote: lot.id,
      Nome_Lote: lot.name,
      Modelo_Base: lot.model
    };

    try {
      activeLots = activeLots.filter((item) => !sameLot(item, lot));
      lotProgress = lotProgress.filter((progress) =>
        !window.Util.mesmoLoteCanonico(progress.Modelo_Base, progress.Nome_Lote, lot.model, lot.name)
      );
      DB.removeLotFromLocal({ ID_Lote: lot.id, Nome_Lote: lot.name, Modelo_Base: lot.model });
      persistLots();
      localStorage.setItem('Progresso_Lotes', JSON.stringify(lotProgress));
      selectedLotId = '';
      quantity = 0;
      persistTripDraft();
      renderLots();
      refreshViews();

      try {
        await DB.sendOrQueue(payload);
        showToast(`Lote ${lot.name} excluído em tempo real.`);
      } catch (error) {
        if (queued(payload)) {
          showToast(`Lote ${lot.name} removido localmente; exclusão na fila.`);
          updateSyncStatus();
          return;
        }
        if (goToLoginIfUnauthorized(error)) return;
        showToast(error.message || 'Não foi possível excluir o lote.', 5000);
        await silentSync();
      }
    } finally {
      if (button) {
        button.disabled = isCurrentShiftClosedForOperator() ||
          activeLots.filter((item) => !lotIsComplete(item)).length === 0;
      }
    }
  }

  function openNewLot() {
    tipoNovoLote = window.__novoLoteEstoque ? 'ESTOQUE' : 'EXPEDICAO';
    window.__novoLoteEstoque = false;
    if (!podeCriarLote(tipoNovoLote)) { showToast('Seu perfil não pode criar lote.', 4500); return; }
    if (isCurrentShiftClosedForOperator()) {
      showToast('Turno encerrado pela liderança. Criação de lote bloqueada para operadores.', 5000);
      return;
    }
    if (currentShift() === 'Geral') {
      showToast('Selecione um turno específico antes de abrir um lote.');
      return;
    }
    el('newLotModel').replaceChildren(...Object.keys(CATALOG).filter((m) => m !== 'SA2/SA6').map((model) => new Option(model, model)));
    el('newLotModel').value = 'EQE';
    el('newLotName').value = '';
    openSheet('batchModal', 'peek');
    // Foco após a entrada da sheet (300 ms), para não brigar com a animação.
    setTimeout(() => el('newLotName').focus(), 320);
  }

  function updateSyncStatusOnOnline() {
    updateSyncStatus();
    if (navigator.onLine && session && DB.getQueue().length) syncNow();
  }

  function logout() {
    if (pollingTimer) clearTimeout(pollingTimer);
    pollingTimer = null;
    const guest = typeof DB.isGuestSession === 'function' && DB.isGuestSession();
    // Na visão convidada, sair não apaga rascunho nem sessão de quem
    // usa o aparelho de verdade — e o parâmetro sai da URL para um
    // recarregamento não reabrir a visão do Coordenador sozinho.
    if (!guest) {
      localStorage.removeItem(TRIP_DRAFT_KEY);
    }
    if (guest) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('coordenador');
        window.history.replaceState(null, '', url.toString());
      } catch (_) { /* sem History API: o login continua valendo */ }
    }
    showLogin('');
    el('loginMatricula').value = '';
    el('loginPin').value = '';
    el('loginShift').value = 'Turno B';
    el('loginShift').disabled = false;
    el('loginShift').querySelector('[data-admin-general="true"]').hidden = true;
  }

  // Hook usado por Estoque/Frotas ao concluir passagem de turno
  // (Pacote 3: antes nunca era definido e cada módulo tinha um
  // fallback duplicado). Reusa showLogin, o núcleo do logout():
  // para realtime, limpa a sessão e mostra o login com a mensagem.
  // Não limpa matrícula/rascunho, preservando o comportamento que
  // os fallbacks tinham na passagem de turno.
  window.AppLogout = function (message) { showLogin(message || ''); };

  function attachEvents() {
    el('loginForm').addEventListener('submit', handleLogin);
    el('loginMatricula').addEventListener('input', updateLoginShiftForUser);
    // B9 (P9): validação visual ao vivo — check verde quando o campo fica
    // válido; borda + shake só no blur (campo preenchido e inválido) e no submit.
    el('loginMatricula').addEventListener('input', () => validateLoginField(el('loginMatricula')));
    el('loginPin').addEventListener('input', () => validateLoginField(el('loginPin')));
    el('loginMatricula').addEventListener('blur', () => validateLoginField(el('loginMatricula'), { strict: true }));
    el('loginPin').addEventListener('blur', () => validateLoginField(el('loginPin'), { strict: true }));
    // B9 (P9): toque na splash também a dispensa, se a primeira tela já estiver pronta.
    const splash = document.getElementById('splash');
    if (splash) splash.addEventListener('click', () => { if (splashReady) hideSplash(); });
    el('logoutButton').addEventListener('click', logout);
    initPullToRefresh();
    el('generalShiftSelect').addEventListener('change', changeGeneralShift);
    el('newBatchButton').addEventListener('click', openNewLot);
    el('deleteBatchButton').addEventListener('click', deleteSelectedLot);
    el('batchForm').addEventListener('submit', createLot);
    el('addTripItemButton').addEventListener('click', () => {
      try {
        addTripItem();
      } catch (error) {
        showToast(error.message || 'Não foi possível adicionar o material.', 4500);
      }
    });
    el('tripItemsList').addEventListener('click', (event) => {
      const button = event.target.closest('.remove-trip-item');
      if (!button) return;
      tripItems.splice(Number(button.dataset.index), 1);
      persistTripDraft();
      renderLots();
      refreshViews();
    });
    el('pendingLotsList').addEventListener('click', selectPendingComponent);
    el('componentGrid').addEventListener('click', (event) => {
      const button = event.target.closest('[data-component]');
      if (!button) return;
      selectedComponent = button.dataset.component;
      quantity = 0;
      renderSelectedLot();
    });
    el('activeLotSelect').addEventListener('change', () => {
      selectedLotId = el('activeLotSelect').value;
      localStorage.setItem(SELECTED_LOT_KEY, selectedLotId);
      persistTripDraft();
      selectedComponent = '';
      quantity = 0;
      renderSelectedLot();
    });
    el('quantitySteps').addEventListener('click', (event) => {
      const button = event.target.closest('[data-step]');
      const lot = currentLot();
      const definition = lot && CATALOG[normalizeModelKey(lot.model)];
      const component = definition && definition.components.find((item) => item.name === selectedComponent);
      if (button && component) {
        quantity = Math.max(0, quantity + Number(button.dataset.step));
        updateQuantityDisplay();
        // B4 (P5): "pop" de confirmação no step-btn.
        if (button.classList.contains('step-btn')) {
          button.classList.remove('step-pop');
          void button.offsetWidth;
          button.classList.add('step-pop');
        }
      }
      if (event.target.closest('#metaCompleteButton') && component) {
        quantity = componentSaldo(lot, component);
        updateQuantityDisplay();
      }
    });
    document.querySelectorAll('.quantity-arrow').forEach((button) => button.addEventListener('click', () => {
      quantity = Math.max(0, quantity + Number(button.dataset.step));
      updateQuantityDisplay();
    }));
    el('quantityInput').addEventListener('input', () => {
      quantity = Math.max(0, Math.floor(Number(el('quantityInput').value) || 0));
      updateQuantityDisplay();
    });
    el('saveRecordButton').addEventListener('click', saveTrip);
    el('shareCurrentButton').addEventListener('click', async () => {
      try {
        const now = nowParts();
        const items = tripItems.length
          ? tripItems.map((item) => ({ ...item, ...now }))
          : lastSavedTrip;
        await shareTripReport(items, rotuloMotoristaSelecionado(), el('fleetInput').value.trim(), evidenceFile);
      } catch (error) {
        showToast(error.message || 'Não foi possível compartilhar no WhatsApp.', 5000);
      }
    });
    el('photoInput').addEventListener('change', async () => {
      const source = el('photoInput').files[0];
      if (!source) return;
      el('photoHint').textContent = 'Comprimindo evidência (modo leve)…';
      try {
        evidenceFile = await compressPhoto(source);
        el('photoInput').value = '';
        if (evidenceObjectUrl) URL.revokeObjectURL(evidenceObjectUrl);
        evidenceObjectUrl = URL.createObjectURL(evidenceFile);
        el('photoPreview').src = evidenceObjectUrl;
        el('photoPreview').classList.add('visible');
        el('removePhotoButton').hidden = false;
        el('photoHint').textContent = `${Math.max(1, Math.round(evidenceFile.size / 1024))} KB · JPEG até 960 px`;
      } catch (error) {
        clearEvidence();
        showToast(error.message || 'Falha ao processar a foto.', 5000);
      }
    });
    el('removePhotoButton').addEventListener('click', clearEvidence);
    el('openAvariaButton').addEventListener('click', openAvariaSheet);
    el('avariaForm').addEventListener('submit', submitAvaria);
    el('removeAvariaPhotoButton').addEventListener('click', clearAvariaPhoto);
    const handleAvariaPhoto = async (input) => {
      const source = input.files && input.files[0];
      if (!source) return;
      const MAX_AV = 25 * 1024 * 1024;
      const nome = String(source.name || '').toLowerCase();
      const tipoOk = String(source.type || '').startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/.test(nome);
      if (!tipoOk) { input.value = ''; showToast('Envie uma imagem válida da avaria.', 5000); return; }
      if (source.size > MAX_AV) { input.value = ''; showToast('Foto muito grande (máx. 25 MB). Escolha outra ou fotografe.', 5000); return; }
      el('avariaPhotoHint').textContent = 'Comprimindo foto (modo leve)…';
      try {
        avariaPhotoFile = await compressPhoto(source);
        input.value = '';
        if (avariaPhotoObjectUrl) URL.revokeObjectURL(avariaPhotoObjectUrl);
        avariaPhotoObjectUrl = URL.createObjectURL(avariaPhotoFile);
        el('avariaPhotoPreview').src = avariaPhotoObjectUrl;
        el('avariaPhotoPreview').classList.add('visible');
        el('removeAvariaPhotoButton').hidden = false;
        el('avariaPhotoHint').textContent = 'Foto pronta — confira se é da avaria atual; só para o WhatsApp';
      } catch (error) {
        clearAvariaPhoto();
        showToast(error.message || 'Falha ao processar a foto da avaria.', 5000);
      }
    };
    el('avariaCameraButton').addEventListener('click', () => el('avariaPhotoInput').click());
    el('avariaUploadButton').addEventListener('click', () => el('avariaUploadInput').click());
    el('avariaPhotoInput').addEventListener('change', (e) => handleAvariaPhoto(e.target));
    el('avariaUploadInput').addEventListener('change', (e) => handleAvariaPhoto(e.target));
    el('historyList').addEventListener('click', handleHistoryClick);
    el('reverseForm').addEventListener('submit', submitReverse);
    el('editForm').addEventListener('submit', submitEdit);
    el('editModelSelect').addEventListener('change', () => renderEditComponents());

    el('userForm').addEventListener('submit', createUser);
    el('usersList').addEventListener('click', handleUsersList);
    el('cancelUserEditButton').addEventListener('click', resetUserForm);
    el('newUserRole').addEventListener('change', handleUserRoleChange);
    if (el('userShiftFilter')) el('userShiftFilter').addEventListener('change', renderUsers);

    if (el('resourceForm')) el('resourceForm').addEventListener('submit', saveResource);
    if (el('resourcesList')) el('resourcesList').addEventListener('click', handleResourcesList);
    if (el('cancelResourceEditButton')) el('cancelResourceEditButton').addEventListener('click', resetResourceForm);
    if (el('resourceShiftFilter')) el('resourceShiftFilter').addEventListener('change', renderResources);

    el('settingsModelSelect').addEventListener('change', loadModelEditor);
    el('loadModelButton').addEventListener('click', loadModelEditor);
    el('saveModelButton').addEventListener('click', saveModel);
    el('governanceForm').addEventListener('submit', saveGovernance);
    el('testConnectionButton').addEventListener('click', testConnection);
    document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => {
      closeSheet(button.dataset.close);
    }));
    // B10 (P6): tocar no backdrop fecha a sheet; Esc fecha a sheet aberta.
    document.querySelectorAll('[data-sheet-close]').forEach((backdrop) => backdrop.addEventListener('click', () => {
      closeSheet(backdrop.dataset.sheetClose);
    }));
    document.querySelectorAll('.sheet-root').forEach(attachSheetDrag);
    document.addEventListener('keydown', (event) => {
      const open = document.querySelector('.sheet-root.sheet-open');
      if (!open) return;
      if (event.key === 'Escape') { closeSheet(open.id); return; }
      // Tab preso dentro da sheet aberta (fundo ja esta inert).
      if (event.key !== 'Tab') return;
      const focusables = [...open.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter((node) => node.offsetParent !== null || node === document.activeElement);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !open.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !open.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    });
    document.querySelectorAll('.nav-button').forEach((button) =>
      button.addEventListener('click', () => mudarAba(button.dataset.view))
    );

    // B8 (P8): primeira ação dos estados vazios — um único ouvinte
    // delegado no documento cobre os botões renderizados por app.js,
    // cockpit.js, frota.js e estoque.js.
    document.addEventListener('click', (event) => {
      const button = event.target.closest('[data-empty-action]');
      if (!button) return;
      const action = button.dataset.emptyAction;
      if (action === 'new-batch') el('newBatchButton')?.click();
      else if (action === 'sync') syncNow();
      else if (action === 'goto-settings') mudarAba('settings');
      else if (action === 'scroll-launch') scrollToEmptyTarget('activeLotSelect');
      else if (action === 'scroll-components') scrollToEmptyTarget('componentGrid');
      else if (action === 'focus-resource') scrollToEmptyTarget('resourceName');
      else if (action === 'focus-stock-lot') scrollToEmptyTarget('estLotSelect');
    });
    document.addEventListener('click', async (event) => {
      const vincBtn = event.target.closest('[data-vincular-pendencia]');
      if (vincBtn && !vincBtn.disabled) {
        const pend = pendenciasOperacaoMap.get(vincBtn.dataset.vincularPendencia);
        const cand = pend && (pend.candidatosAntecipados || [])
          .find((c) => c.id === vincBtn.dataset.vincularViagem);
        if (!pend || !cand || !canCorrectPendencias()) return;
        const itensTxt = (cand.itens || []).map((i) =>
          [window.Util.rotuloLote(i.modelo, i.lote), i.componente, i.paletes + ' paletes']
            .filter(Boolean).join(' ')).join('; ');
        if (!window.confirm(`Casar o ciclo da frota ${pend.frota} (${pend.motorista || 'motorista'}) com o lançamento antecipado das ${window.Util.formatarDataHora(new Date(cand.horarioMs), { hour: '2-digit', minute: '2-digit' })} (${cand.paletes} paletes${itensTxt ? ' · ' + itensTxt : ''})?\n\nNenhum material novo será lançado: viagem e paletes contam uma vez só, pelo lançamento antecipado.`)) return;
        vincBtn.disabled = true;
        try {
          const res = await DB.sendOrQueue({
            action: 'vincular_ciclo_lancamento',
            Ciclo_Id: pend.cicloId, ID_Viagem: cand.id,
            Frota: pend.frota, Motorista: pend.motorista,
            Turno: pend.turno, Data_Ref: pend.dataRef
          });
          showToast(res?.mensagem || 'Ciclo casado com o lançamento antecipado.', 6000);
        } catch (error) {
          showToast(queued({ action: 'vincular_ciclo_lancamento', Ciclo_Id: pend.cicloId })
            ? 'Sem conexão: o vínculo ficou na fila do aparelho.'
            : `Não consegui casar: ${error.message || error}`, 7000);
        } finally {
          vincBtn.disabled = false;
          try { await silentSync(); } catch (_) {}
          refreshViews();
        }
        return;
      }
      const btn = event.target.closest('[data-corrigir-pendencia]');
      if (!btn || btn.disabled) return;
      const pend = pendenciasOperacaoMap.get(btn.dataset.corrigirPendencia);
      if (!pend || !canCorrectPendencias()) return;
      if (!window.confirm(pend.duplaSemMaterialDisponivel ? `Corrigir a dupla da frota ${pend.frota} (${pend.motorista || 'motorista'}) sem material?\n\nConta 2 viagens na meta/ranking do motorista, 0 paletes, sem mexer no estoque.` : `Corrigir a viagem da frota ${pend.frota} (${pend.motorista || 'motorista'}) sem material?\n\nConta 1 viagem na meta/ranking do motorista, 0 paletes, sem mexer no estoque.`)) return;
      btn.disabled = true;
      try {
        const res = await DB.sendOrQueue({
          action: 'corrigir_viagem_conferencia', Ciclo_Id: pend.cicloId,
          Dupla_Sem_Material: Boolean(pend.duplaSemMaterialDisponivel),
          Frota: pend.frota, Motorista: pend.motorista,
          Turno: pend.turno, Data_Ref: pend.dataRef
        });
        showToast(res?.mensagem || (pend.duplaSemMaterialDisponivel ? 'Dupla corrigida sem material — conta 2 viagens, estoque intacto.' : 'Viagem corrigida sem material — estoque intacto.'), 6000);
      } catch (error) {
        showToast(queued({ action: 'corrigir_viagem_conferencia', Ciclo_Id: pend.cicloId })
          ? 'Sem conexão: a correção ficou na fila do aparelho.'
          : `Não consegui corrigir: ${error.message || error}`, 7000);
      } finally {
        btn.disabled = false;
        try { await silentSync(); } catch (_) {}
        refreshViews();
      }
    });
    document.addEventListener('click', async (event) => {
      const cancelBtn = event.target.closest('[data-cancelar-pendencia-contexto]');
      if (cancelBtn) {
        pendingLaunchContext = null;
        persistTripDraft();
        renderPendenciasOperacao();
        showToast('Correção de ciclo cancelada. Nenhum lançamento foi gravado.', 5000);
        return;
      }
      const btn = event.target.closest('[data-confirmar-dupla-pendencia]');
      if (!btn || btn.disabled) return;
      const pend = pendenciasOperacaoMap.get(btn.dataset.confirmarDuplaPendencia);
      if (!pend || !canCorrectPendencias()) return;
      if (!window.confirm(`Confirmar a dupla da frota ${pend.frota} sem ciclo E2 do motorista?\n\nAs 2 viagens já contam pelo lançamento do operador. Nenhum horário será inventado.`)) return;
      btn.disabled = true;
      try {
        const res = await DB.sendOrQueue({
          action: 'confirmar_dupla_sem_ciclo', Grupo_Dupla: pend.grupoDupla,
          Frota: pend.frota, Motorista: pend.motorista,
          Turno: pend.turno, Data_Ref: pend.dataRef
        });
        showToast(res?.mensagem || 'Dupla confirmada sem ciclo E2.', 6000);
      } catch (error) {
        showToast(queued({ action: 'confirmar_dupla_sem_ciclo', Grupo_Dupla: pend.grupoDupla })
          ? 'Sem conexão: confirmação da dupla ficou na fila do aparelho.'
          : `Não consegui confirmar a dupla: ${error.message || error}`, 7000);
      } finally {
        btn.disabled = false;
        try { await silentSync(); } catch (_) {}
        refreshViews();
      }
    });
    window.addEventListener('byd:lancar-pendencia', (event) => {
      if (event.detail) prefillLancamentoPendente(event.detail);
    });
    window.addEventListener('byd:corrigir-conferencia', (event) => {
      const detail = event.detail || {};
      if (detail.tipo === 'corrigir-viagem') corrigirViagemDireto(detail.payload);
      else if (detail.tipo === 'corrigir-frota') corrigirFrotaLancamento(detail.viagem, detail.novaFrota);
    });
    window.addEventListener('byd:fila-offline-erro', (event) => {
      const detail = event.detail || {};
      if (detail.bestEffort) return;
      showToast(`Lançamento não enviado: ${detail.message || 'verifique e lance novamente.'}`, 7000);
      updateSyncStatus();
    });
    window.addEventListener('online', updateSyncStatusOnOnline);
    window.addEventListener('offline', updateSyncStatus);
    window.addEventListener('resize', moveNavPill);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') silentSync();
      else persistTripDraft();
    });
    window.addEventListener('pagehide', persistTripDraft);
    window.addEventListener('focus', silentSync);
  }

  // B8 (P8): rola até o alvo da primeira ação e foca quando é campo.
  function scrollToEmptyTarget(id) {
    const target = el(id);
    if (!target) return;
    target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    if (typeof target.focus === 'function') target.focus({ preventScroll: true });
  }

  // B10 (P6): bottom sheet — substitui os 3 modais <dialog>.
  // Detents: resumo (45vh, conteúdo curto) e completo (88vh, formulário longo).
  const SHEET_CLOSE_MS = 200;
  const sheetCloseTimers = {};
  const sheetReturnFocus = {};

  function setSheetBackgroundInert(inert) {
    for (const id of ['appShell', 'loginView']) {
      const node = document.getElementById(id);
      if (!node) continue;
      if (inert) node.setAttribute('inert', '');
      else node.removeAttribute('inert');
    }
  }

  function openSheet(id, detent = 'peek') {
    const root = el(id);
    if (!root) return;
    if (sheetCloseTimers[id]) { clearTimeout(sheetCloseTimers[id]); delete sheetCloseTimers[id]; }
    root.classList.remove('sheet-closing');
    root.classList.toggle('sheet-detent-full', detent === 'full');
    root.hidden = false;
    setSheetBackgroundInert(true);
    void root.offsetWidth; // reflow para a entrada animar a partir de translateY(102%)
    root.classList.add('sheet-open');
    // Acessibilidade: foco entra na sheet (sem abrir teclado: foco no
    // container, nao em campo) e volta para quem abriu ao fechar.
    // Quem precisa de campo focado continua focando depois (batch).
    if (!sheetReturnFocus[id]) sheetReturnFocus[id] = document.activeElement;
    const sheet = root.querySelector('.sheet');
    if (sheet) {
      if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1');
      sheet.focus({ preventScroll: true });
    }
  }

  function closeSheet(id) {
    const root = el(id);
    if (!root || root.hidden || !root.classList.contains('sheet-open')) return;
    root.classList.add('sheet-closing');
    root.classList.remove('sheet-open');
    sheetCloseTimers[id] = setTimeout(() => {
      root.hidden = true;
      root.classList.remove('sheet-closing');
      setSheetBackgroundInert(false);
      delete sheetCloseTimers[id];
      const back = sheetReturnFocus[id];
      delete sheetReturnFocus[id];
      if (back && document.contains(back) && typeof back.focus === 'function') {
        back.focus({ preventScroll: true });
      }
    }, SHEET_CLOSE_MS);
  }

  function setSheetDetent(id, detent) {
    const root = el(id);
    if (!root) return;
    root.classList.toggle('sheet-detent-full', detent === 'full');
  }

  // B10 (P6): arrastar pelo handle — segue o dedo 1:1, resolve por velocidade.
  // Para baixo: a sheet desce junto (fechar ou voltar ao resumo). Para cima:
  // a altura máxima cresce junto (resumo → completo). Interrompível: um novo
  // toque durante a entrada/saída cancela a transição e o gesto assume.
  function attachSheetDrag(root) {
    const handle = root.querySelector('[data-sheet-drag]');
    const sheet = root.querySelector('.sheet');
    if (!handle || !sheet) return;
    let startY = 0;
    let startTime = 0;
    let dragging = false;
    handle.addEventListener('pointerdown', (event) => {
      if (!root.classList.contains('sheet-open')) return;
      dragging = true;
      startY = event.clientY;
      startTime = Date.now();
      sheet.style.transition = 'none';
      try { handle.setPointerCapture(event.pointerId); } catch (_) { /* sem captura: o gesto segue pelo handle */ }
    });
    handle.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const dy = event.clientY - startY;
      if (dy > 0) {
        sheet.style.transform = `translateY(${dy}px)`;
      } else if (!root.classList.contains('sheet-detent-full')) {
        const peekPx = window.innerHeight * 0.45;
        const fullPx = window.innerHeight * 0.88;
        sheet.style.maxHeight = `${Math.min(fullPx, peekPx + (-dy))}px`;
      }
    });
    const endDrag = (event) => {
      if (!dragging) return;
      dragging = false;
      const dy = event.clientY - startY;
      const dt = Math.max(1, Date.now() - startTime);
      const velocity = dy / dt; // px/ms — positivo = para baixo
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.maxHeight = '';
      if (dy > 100 || velocity > 0.6) { closeSheet(root.id); return; }
      if (root.classList.contains('sheet-detent-full') && dy > 60) { setSheetDetent(root.id, 'peek'); return; }
      if (!root.classList.contains('sheet-detent-full') && (dy < -60 || velocity < -0.6)) { setSheetDetent(root.id, 'full'); return; }
      // Soltou sem atravessar o limiar: volta ao lugar (a transição cuida do snap).
    };
    handle.addEventListener('pointerup', endDrag);
    // Cancelamento (ex.: ligação entrando): só solta, sem resolver detent nem fechar.
    handle.addEventListener('pointercancel', () => {
      if (!dragging) return;
      dragging = false;
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.maxHeight = '';
    });
  }

  // Link direto do Coordenador (?coordenador=1): abre a visão somente
  // leitura sem pedir matrícula/PIN. Sem o parâmetro, login normal.
  function isGuestCoordinatorLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has('coordenador') && params.get('coordenador') !== '0';
    } catch (_) {
      return false;
    }
  }

  async function restoreSession() {
    // B9 (P9): segundo estágio do boot — verificação da sessão.
    setSplashStage(66, 'Verificando sessão…');
    if (isGuestCoordinatorLink()) {
      // Sessão convidada só em memória: a sessão real salva neste
      // aparelho (se houver) fica intacta por baixo dela.
      session = DB.startGuestCoordinatorSession();
      SESSAO = session;
      showApp();
      await loadAuthenticatedData();
      return;
    }
    const saved = DB.getSession();
    const valid = saved && saved.Matricula && saved.Nome &&
      ['OPERADOR', 'ESTOQUISTA', 'SUPORTE_TURNO', 'LIDER_TURNO', 'ADMIN_GERAL', 'COORDENADOR', 'MOTORISTA'].includes(saved.Perfil) &&
      (['ADMIN_GERAL', 'COORDENADOR'].includes(saved.Perfil)
        ? ['Turno A', 'Turno B', 'Turno C', 'Geral'].includes(saved.Turno)
        : ['Turno A', 'Turno B', 'Turno C'].includes(saved.Turno_Vinculado)) &&
      (Number(saved.expiresAt) > Date.now());
    if (!valid) {
      showLogin();
      return;
    }
    if (SINGLE_SHIFT_PROFILES.includes(String(saved.Perfil || '').toUpperCase())) {
      saved.Turno = saved.Turno_Vinculado;
    }
    session = DB.setSession(saved);
    SESSAO = session;
    showApp();
    await loadAuthenticatedData();
  }

  function initialize() {
    // B9 (P9): primeiro estágio do boot — scripts parseados, app iniciando.
    setSplashStage(33, 'Abrindo…');
    armSplashBrandCeiling();
    loadGovernanceConfig();
    attachEvents();
    Object.keys(CATALOG).filter((m) => m !== 'SA2/SA6').forEach((model) => el('newLotModel').add(new Option(model, model)));
    renderOperationResources();
    renderLots();
    renderModelSelect();
    resetUserForm();
    resetResourceForm();
    updateLoginShiftForUser();
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
    }
    restoreSession();
  }

  initialize();
})();
