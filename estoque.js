/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
window.Estoque = (() => {
  'use strict';
  const iconSvg = window.iconSvg;

  const SINGLE_SHIFT_PROFILES = window.Util.SINGLE_SHIFT_PROFILES;
  const HANDOVER_STORAGE_KEY = 'byd_estoque_handover_v1';

  const state = {
    session: null,
    snapshot: null,
    mode: 'LOTE', // 'LOTE' | 'AVULSO'
    selectedLotKey: '',
    selectedModel: '',
    selectedComponent: '',
    quantity: 0,
    origin: '',
    submitting: false,
    allocatingItem: null
  };

  const esc = window.Util.escapeHtml;

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  const normTurn = window.Util.normTurn;

  function getLockedShiftInfo(session = state.session) {
    const s = session || (typeof DB !== 'undefined' && typeof DB.getSession === 'function' ? DB.getSession() : null);
    return window.Util.lockedShiftInfo({
      profile: s?.Perfil || '',
      turn: s?.Turno_Vinculado || s?.Turno || ''
    });
  }

  const formatBrDate = (isoDate) => window.Util.formatBrDate(isoDate, String(isoDate || ''));

  function operationalDateStr(shiftValue = '', date = new Date()) {
    return window.Util.operationalDate(shiftValue || getActiveShift(), date, 9);
  }

  const notify = (msg, isError = false) => window.Util.toast(msg, { duration: 3600, isError, clearTimer: true });

  const copyText = window.Util.copyText;

  function readLocalHandover() {
    try {
      const raw = localStorage.getItem(HANDOVER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveLocalHandover(data) {
    try {
      localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function returnToInitialScreen(message = 'Passagem de turno do estoque concluída! Informe o PIN para iniciar.') {
    state.session = null;
    state.quantity = 0;
    state.origin = '';

    window.AppLogout(message);
  }

  function getActiveShift() {
    const lock = getLockedShiftInfo();
    if (lock.isLocked && lock.lockedTurn) {
      return lock.lockedTurn;
    }
    if (!state.session) return 'Turno B';
    const sel = document.getElementById('generalShiftSelect');
    if (String(state.session.Perfil || '').toUpperCase() === 'ADMIN_GERAL' && sel && sel.value && sel.value !== 'Geral') {
      return normTurn(sel.value) === 'ALL' ? 'Turno B' : normTurn(sel.value);
    }
    const fromSessionTurn = normTurn(state.session.Turno);
    if (fromSessionTurn !== 'ALL') return fromSessionTurn;
    const fromLinkedTurn = normTurn(state.session.Turno_Vinculado);
    return fromLinkedTurn !== 'ALL' ? fromLinkedTurn : 'Turno B';
  }

  function getModels() {
    return Array.isArray(state.snapshot?.Cadastro_Modelos) ? state.snapshot.Cadastro_Modelos : [];
  }

  function getSaldos() {
    return Array.isArray(state.snapshot?.Estoque_Saldo) ? state.snapshot.Estoque_Saldo : [];
  }

  function getEntradas() {
    return Array.isArray(state.snapshot?.Entradas_Estoque) ? state.snapshot.Entradas_Estoque : [];
  }

  function getProgressLots() {
    return Array.isArray(state.snapshot?.Progresso_Lotes) ? state.snapshot.Progresso_Lotes : [];
  }

  function getRecords() {
    return Array.isArray(state.snapshot?.TB_Apontamentos) ? state.snapshot.TB_Apontamentos : [];
  }

  // Finalizar material do turno ANTERIOR (Eric 15/12): botao so
  // para material/lote herdado de outro turno, nunca do atual.
  // Lista em config_frota (materiais_finalizados), sem apagar
  // dado; finalizado sai de cobranca/divergencia e completa a
  // saida ate a meta na leitura. Reabrir desfaz.
  function materiaisFinalizados() {
    const lista = state.snapshot?.Config_Frota?.materiais_finalizados
      || (typeof DB !== 'undefined' && DB.getCachedConfigFrota
        ? DB.getCachedConfigFrota().materiais_finalizados : []);
    return window.Util.normalizarMateriaisFinalizados(lista || []);
  }
  function materialFinalizado(modelo, lote, componente) {
    return window.Util.materialEstaFinalizado(materiaisFinalizados(), modelo, lote, componente);
  }
  function lotesFinalizados() {
    const lista = state.snapshot?.Config_Frota?.lotes_finalizados
      || (typeof DB !== 'undefined' && DB.getCachedConfigFrota
        ? DB.getCachedConfigFrota().lotes_finalizados : []);
    return window.Util.normalizarLotesFinalizados(lista || []);
  }
  function loteFinalizado(modelo, lote) {
    return window.Util.loteEstaFinalizado(lotesFinalizados(), modelo, lote);
  }
  function canFinalizarMaterialAnterior() {
    const role = String(state.session?.Perfil || '').toUpperCase();
    return ['ADMIN_GERAL', 'LIDER_TURNO', 'SUPORTE_TURNO', 'ESTOQUISTA'].includes(role);
  }
  // Herdado = origem conhecida diferente do turno ativo: vinculo
  // do lote ou PRIMEIRA movimentacao (entrada/lancamento) de
  // outro turno. Olhar a ultima movimentacao fazia o botao sumir
  // assim que o turno atual movimentava o lote herdado (Eric
  // 15/12 18:21). Lote nascido no turno atual nao mostra o botao.
  function turnoOrigemHerdado(lot) {
    if (!lot) return '';
    const chave = window.Util.chaveLote(lot.Modelo_Base, lot.Nome_Lote);
    const movimentos = []
      .concat(getEntradas().filter((e) =>
        String(e.Status || '').toUpperCase() !== 'ESTORNADO'
        && window.Util.chaveLote(e.Modelo_Base, e.Nome_Lote) === chave)
        .map((e) => ({ turno: e.Turno, dataHora: e.DataHora })))
      .concat(getRecords().filter((r) =>
        String(r.Status || '').toUpperCase() !== 'ESTORNADO'
        && window.Util.chaveLote(r.Modelo_Base, r.Nome_Lote) === chave)
        .map((r) => ({ turno: r.Turno, dataHora: r.DataHora })));
    return window.Util.turnoOrigemHerdadoLote(lot, movimentos, getActiveShift());
  }
  // Todos os lotes herdados em aberto (nao so o selecionado no
  // passo 1): o card de finalizar material tem que aparecer
  // mesmo se o lote selecionado for do turno atual.
  function lotesHerdadosParaMaterial() {
    if (!canFinalizarMaterialAnterior()) return [];
    const models = getModels();
    return getActiveLots()
      .filter((lot) => !loteFinalizado(lot.Modelo_Base, lot.Nome_Lote))
      .map((lot) => {
        const origem = turnoOrigemHerdado(lot);
        if (!origem) return null;
        const model = models.find((m) => mesmoModelo(m.Modelo_Base, lot.Modelo_Base));
        if (!model || !Array.isArray(model.Componentes) || !model.Componentes.length) return null;
        return {
          lot,
          origem,
          componentes: model.Componentes.map((c) =>
            getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, c))
        };
      })
      .filter(Boolean);
  }
  let finalizarMaterialBusy = false;
  async function handleFinalizarMaterialAnterior(btn) {
    if (finalizarMaterialBusy || !canFinalizarMaterialAnterior()) return;
    const modelo = btn.getAttribute('data-mat-model') || '';
    const lote = btn.getAttribute('data-mat-lot') || '';
    const componente = btn.getAttribute('data-mat-comp') || '';
    const turnoOrigem = btn.getAttribute('data-mat-origem') || '';
    const saldo = Math.max(0, Number(btn.getAttribute('data-mat-saldo')) || 0);
    const emEstoque = Number(btn.getAttribute('data-mat-estoque')) || 0;
    const reabrir = btn.getAttribute('data-mat-acao') === 'reabrir';
    if (!turnoOrigem || normTurn(turnoOrigem) === normTurn(getActiveShift())) {
      notify('Finalizar material é só para material herdado do turno anterior.', true);
      return;
    }
    const rotulo = window.Util.rotuloLote(modelo, lote);
    const pergunta = reabrir
      ? `Reabrir o material ${componente} do lote ${rotulo} (herdado do ${turnoOrigem})? Ele volta para cobrança, pendentes e aceita lançamento.`
      : `Finalizar o material ${componente} do lote ${rotulo}, herdado do ${turnoOrigem}?\n\nFalta enviar: ${saldo} palete(s) · Em estoque: ${emEstoque}.\nO saldo de saída será completado até a meta no Cockpit e no relatório, sem gerar viagem nem lançamento e sem apagar dado nenhum. Ele sai de cobrança, divergência e pendentes até reabrir.`;
    if (!window.confirm(pergunta)) return;
    finalizarMaterialBusy = true;
    btn.disabled = true;
    try {
      const res = await DB.sendOrQueue({
        action: reabrir ? 'reabrir_material' : 'finalizar_material',
        Nome_Lote: lote,
        Modelo_Base: modelo,
        Componente: componente,
        Turno: getActiveShift(),
        Turno_Origem: turnoOrigem,
        Saldo_Restante: saldo,
        Em_Estoque: emEstoque
      });
      notify(res?.mensagem || (reabrir ? 'Material reaberto.' : 'Material do turno anterior finalizado.'));
    } catch (err) {
      notify(err.code === 'NETWORK_ERROR'
        ? 'Sem internet: ficou na fila do aparelho e será enviado ao reconectar.'
        : `Não consegui ${reabrir ? 'reabrir' : 'finalizar'}: ${err.message || 'erro desconhecido'}`, true);
    } finally {
      finalizarMaterialBusy = false;
      try { await refreshFromBackend(); } catch (_) { render(); }
    }
  }
  // Comparação por modelo canônico: SA2 ≠ SA6 ≠ SA2/SA6 legado
  // (Eric 14/12 17:10); grafia do lote ("27" x "SA6 27") funde.
  function mesmoModelo(a, b) {
    return window.Util.normalizarModeloBase(a) === window.Util.normalizarModeloBase(b);
  }
  function buildLotKey(lot) {
    return window.Util.chaveLote(lot.Modelo_Base, lot.Nome_Lote);
  }

  function findSaldo(modelo, lote, componente) {
    // Mesma chave canônica do Cockpit: funde grafias do lote
    // ("560" + "EQE 560") somando recebido/enviado uma vez por
    // registro — nome exato fazia Estoque e Cockpit divergirem.
    return window.Util.somarSaldoComponente(getSaldos(), modelo, lote, componente);
  }

  function findSentToFloor(modelo, lote, componente) {
    const c = window.Util.normNomeChave(componente);
    const chave = window.Util.chaveLote(modelo, lote);

    const saldo = findSaldo(modelo, lote, componente);
    const fromSaldo = saldo ? (Number(saldo.Enviado_Total) || 0) : 0;

    // Progressos em grafias diferentes do mesmo lote somam, sem
    // repetir o mesmo progresso (ID + grafia) duas vezes.
    const progVistos = new Set();
    let fromProg = 0;
    getProgressLots().forEach((p) => {
      if (window.Util.chaveLote(p.Modelo_Base, p.Nome_Lote) !== chave) return;
      const pKey = `${p.ID_Lote || ''}|${String(p.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}`;
      if (progVistos.has(pKey)) return;
      progVistos.add(pKey);
      (Array.isArray(p.Itens) ? p.Itens : []).forEach((it) => {
        if (window.Util.normNomeChave(it.Componente) === c) {
          fromProg += Number(it.Enviado) || 0;
        }
      });
    });

    const chaveComp = window.Util.chaveComponenteLote(modelo, lote, componente);
    const fromRecords = getRecords().reduce((sum, r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return sum;
      if (window.Util.chaveComponenteLote(r.Modelo_Base, r.Nome_Lote, r.Componente) !== chaveComp) return sum;
      return sum + (Number(r.Qtd_Enviada) || 0);
    }, 0);

    return Math.max(fromSaldo, fromProg, fromRecords);
  }

  function getComponentMetrics(modelo, lote, compCatalog) {
    const saldo = findSaldo(modelo, lote, compCatalog.Nome);
    const meta = Number(compCatalog.Meta) || 0;
    // Lote finalizado completa o progresso de todos os
    // componentes ate a meta (100%), igual material finalizado.
    const finalizado = materialFinalizado(modelo, lote, compCatalog.Nome)
      || loteFinalizado(modelo, lote);
    // Finalizado completa saida ate a meta na leitura (sem viagem/
    // lancamento); recebido acompanha, em estoque/falta nao
    // negativam. Reabrir volta aos numeros reais abaixo.
    const efetivo = window.Util.saldoSaidaComponente({
      meta,
      sent: findSentToFloor(modelo, lote, compCatalog.Nome),
      received: Number(saldo?.Entrado_Total) || 0,
      finalizado
    });
    const entrado = efetivo.received;
    const enviado = efetivo.sent;
    const emEstoque = efetivo.stock;
    const faltaReceber = efetivo.missingReceive;
    const faltaEnviar = efetivo.balance;
    // Acerto de divergência: se o piso já recebeu acima da meta, a
    // entrada faltante passa do teto da meta — o teto de entrada é o
    // maior entre falta receber e o furo (enviado - entrado). Sem
    // isso o pré-preenchimento era cortado e a divergência nunca baixava.
    const tetoEntrada = Math.max(faltaReceber, Math.max(0, enviado - entrado));
    return {
      finalizado,
      entradoReal: efetivo.receivedReal,
      enviadoReal: efetivo.sentReal,
      nome: compCatalog.Nome,
      meta,
      entrado,
      enviado,
      emEstoque,
      faltaReceber,
      faltaEnviar,
      tetoEntrada
    };
  }

  function isLotFinished(lot) {
    const models = getModels();
    const modelObj = models.find(
      (m) => mesmoModelo(m.Modelo_Base, lot.Modelo_Base)
    );
    if (!modelObj || !Array.isArray(modelObj.Componentes) || !modelObj.Componentes.length) {
      const prog = getProgressLots().find(
        (p) => window.Util.mesmoLoteCanonico(p.Modelo_Base, p.Nome_Lote, lot.Modelo_Base, lot.Nome_Lote)
      );
      return Boolean(prog && prog.Concluido);
    }

    let totalMeta = 0;
    let totalEntrado = 0;
    let totalEnviado = 0;
    let hasNegativeStock = false;

    modelObj.Componentes.forEach((comp) => {
      const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, comp);
      totalMeta += m.meta;
      // Material finalizado conta como concluido: nao segura o lote
      // aberto nem gera divergencia (Eric 14/12 18:56).
      totalEntrado += m.finalizado ? Math.max(m.entrado, m.meta) : m.entrado;
      totalEnviado += m.finalizado ? Math.max(m.enviado, m.meta) : m.enviado;
      if (!m.finalizado && m.emEstoque < 0) hasNegativeStock = true;
    });

    if (totalMeta <= 0) return false;
    return totalEnviado >= totalMeta && totalEntrado >= totalMeta && !hasNegativeStock;
  }

  // Lotes ativos dos 3 turnos para continuidade operacional entre Turno A, Turno B e Turno C.
  // Dedupe pela identidade canônica (pacote 4): cadastro duplicado
  // "560" + "EQE 560" é um lote só — sem dedupe, divergência,
  // passagem e Saldo Físico dobravam. Prefere a grafia canônica.
  function getActiveLots() {
    const all = Array.isArray(state.snapshot?.Cadastro_Lista_Lotes) ? state.snapshot.Cadastro_Lista_Lotes : [];
    const porChave = new Map();
    all.forEach((l) => {
      if (String(l.Ativo || 'SIM').toUpperCase() !== 'SIM') return;
      const chave = buildLotKey(l);
      const atual = porChave.get(chave);
      if (!atual) { porChave.set(chave, l); return; }
      const canonico = window.Util.rotuloLote(l.Modelo_Base, l.Nome_Lote);
      if (String(atual.Nome_Lote || '').trim() !== canonico
        && String(l.Nome_Lote || '').trim() === canonico) {
        porChave.set(chave, l);
      }
    });
    return [...porChave.values()].filter((l) => !isLotFinished(l));
  }

  // Lotes que aceitam entrada/alocação: ativo, não concluído e não
  // finalizado pela liderança (finalizado continua no saldo físico
  // do pátio, mas não recebe material novo — pacote 4).
  function getLotsParaEntrada() {
    return getActiveLots().filter((l) => !loteFinalizado(l.Modelo_Base, l.Nome_Lote));
  }

  function getSelectedLotObj() {
    const lots = getLotsParaEntrada();
    if (!lots.length) {
      state.selectedLotKey = '';
      return null;
    }
    const found = lots.find((l) => buildLotKey(l) === state.selectedLotKey);
    if (found) return found;
    state.selectedLotKey = buildLotKey(lots[0]);
    return lots[0];
  }

  function getDivergences() {
    const seen = new Set();
    const list = [];

    const lots = getActiveLots();
    const models = getModels();
    lots.forEach((lot) => {
      if (loteFinalizado(lot.Modelo_Base, lot.Nome_Lote)) return;
      const model = models.find(
        (m) => mesmoModelo(m.Modelo_Base, lot.Modelo_Base)
      );
      if (!model) return;
      (model.Componentes || []).forEach((comp) => {
        const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, comp);
        const key = window.Util.chaveComponenteLote(lot.Modelo_Base, lot.Nome_Lote, comp.Nome);
        seen.add(key);
        if (!m.finalizado && m.emEstoque < 0) {
          list.push({
            Modelo_Base: lot.Modelo_Base,
            Nome_Lote: lot.Nome_Lote,
            Componente: comp.Nome,
            Entrado_Total: m.entrado,
            Enviado_Total: m.enviado,
            Em_Estoque: m.emEstoque,
            Falta_Lancar_Entrada: Math.abs(m.emEstoque)
          });
        }
      });
    });

    Object.values(window.Util.agruparSaldosPorComponente(getSaldos())).forEach((s) => {
      if (String(s.Nome_Lote || '').toUpperCase() === 'AVULSO') return;
      const key = window.Util.chaveComponenteLote(s.Modelo_Base, s.Nome_Lote, s.Componente);
      if (seen.has(key)) return;
      const entrado = Number(s.Entrado_Total) || 0;
      const enviado = Number(s.Enviado_Total) || 0;
      const emEstoque = entrado - enviado;
      if (emEstoque < 0 && !loteFinalizado(s.Modelo_Base, s.Nome_Lote)
        && !materialFinalizado(s.Modelo_Base, s.Nome_Lote, s.Componente)) {
        list.push({
          Modelo_Base: s.Modelo_Base,
          Nome_Lote: s.Nome_Lote,
          Componente: s.Componente,
          Entrado_Total: entrado,
          Enviado_Total: enviado,
          Em_Estoque: emEstoque,
          Falta_Lancar_Entrada: Math.abs(emEstoque)
        });
      }
    });

    return list;
  }

  // Pool AVULSO pelo saldo FÍSICO (entrado − enviado), agregado por
  // modelo+componente (pacote 4): usar o recebido bruto alocava
  // palete que já tinha saído e linhas duplicadas dobravam o pool.
  function getAvulsoPool() {
    const porChave = new Map();
    const vistos = new Set();
    getSaldos().forEach((s) => {
      if (String(s.Nome_Lote || '').trim().toUpperCase() !== 'AVULSO') return;
      const id = String(s.id || s.ID_Saldo || '');
      if (id) {
        if (vistos.has(id)) return;
        vistos.add(id);
      }
      const chave = window.Util.chaveComponenteLote(s.Modelo_Base, 'AVULSO', s.Componente);
      const atual = porChave.get(chave) || {
        Modelo_Base: window.Util.normalizarModeloBase(s.Modelo_Base),
        Nome_Lote: 'AVULSO',
        Componente: s.Componente,
        Entrado_Bruto: 0,
        Enviado_Total: 0,
        Em_Estoque: 0
      };
      atual.Entrado_Bruto += Number(s.Entrado_Total) || 0;
      atual.Enviado_Total += Number(s.Enviado_Total) || 0;
      atual.Em_Estoque += (s.Em_Estoque === null || s.Em_Estoque === undefined || s.Em_Estoque === '')
        ? (Number(s.Entrado_Total) || 0) - (Number(s.Enviado_Total) || 0)
        : (Number(s.Em_Estoque) || 0);
      porChave.set(chave, atual);
    });
    return [...porChave.values()]
      .map((a) => ({ ...a, Entrado_Total: Math.max(0, a.Em_Estoque) }))
      .filter((a) => a.Entrado_Total > 0);
  }

  function detectLastTurnForLot(lot) {
    const chave = window.Util.chaveLote(lot.Modelo_Base, lot.Nome_Lote);

    const lastFloorRec = getRecords()
      .filter(
        (r) =>
          String(r.Status || '').toUpperCase() !== 'ESTORNADO' &&
          window.Util.chaveLote(r.Modelo_Base, r.Nome_Lote) === chave
      )
      .sort((a, b) => String(b.DataHora || '').localeCompare(String(a.DataHora || '')))[0];

    const lastStockRec = getEntradas()
      .filter(
        (e) =>
          String(e.Status || '').toUpperCase() !== 'ESTORNADO' &&
          window.Util.chaveLote(e.Modelo_Base, e.Nome_Lote) === chave
      )
      .sort((a, b) => String(b.DataHora || '').localeCompare(String(a.DataHora || '')))[0];

    const floorTime = lastFloorRec ? String(lastFloorRec.DataHora || '') : '';
    const stockTime = lastStockRec ? String(lastStockRec.DataHora || '') : '';

    if (floorTime && floorTime >= stockTime && lastFloorRec?.Turno) return normTurn(lastFloorRec.Turno);
    if (stockTime && lastStockRec?.Turno) return normTurn(lastStockRec.Turno);
    const cadTurn = normTurn(lot.Turno_Vinculado);
    return cadTurn !== 'ALL' ? cadTurn : 'Turno Anterior';
  }

  // Passagem de Turno entre os 3 turnos (Turno A, Turno B, Turno C):
  // Exibe TODOS os lotes em aberto com saldo pendente para o piso (saldoConcluir > 0),
  // inclusive lotes recém-cadastrados (0 entradas / 0 saídas).
  // Se o saldo do piso foi zerado (saldoConcluir === 0), o lote não aparece para o turno seguinte.
  function getHandoverSummary() {
    const currentShift = getActiveShift();
    const controls = Array.isArray(state.snapshot?.Controle_Turnos) ? state.snapshot.Controle_Turnos : [];
    const closedTurns = controls.filter((c) => String(c.Status || '').toUpperCase() === 'ENCERRADO');
    const latestClosed = closedTurns
      .slice()
      .sort((a, b) => String(b.Atualizado_Em || b.DataHora || '').localeCompare(String(a.Atualizado_Em || a.DataHora || '')))[0] || null;
    const localHandover = readLocalHandover();

    const lots = getActiveLots();
    const models = getModels();
    const items = [];

    lots.forEach((lot) => {
      // Lote finalizado pela lideranca nao passa pendente para o
      // proximo turno (Eric 14/12 18:47).
      if (window.Util.loteEstaFinalizado(
        state.snapshot?.Config_Frota?.lotes_finalizados || [], lot.Modelo_Base, lot.Nome_Lote)) return;
      const model = models.find((m) => mesmoModelo(m.Modelo_Base, lot.Modelo_Base));
      if (!model) return;
      let entrado = 0;
      let enviado = 0;
      let emEstoque = 0;
      let saldoConcluir = 0;
      let faltaReceber = 0;

      (model.Componentes || []).forEach((c) => {
        const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, c);
        entrado += m.entrado;
        enviado += m.enviado;
        emEstoque += m.emEstoque;
        if (!m.finalizado) {
          saldoConcluir += Math.max(0, m.meta - m.enviado);
          faltaReceber += m.faltaReceber;
        }
      });

      // Se o turno zerou o saldo do piso, nada fica pendente para o próximo turno
      if (saldoConcluir <= 0) return;

      const lotTurn = detectLastTurnForLot(lot);
      const turnoOrigem = lotTurn !== 'ALL'
        ? lotTurn
        : (localHandover?.turno || latestClosed?.Turno || 'Turno Anterior');

      const temDivergencia = (model.Componentes || []).some((c) => {
        const mm = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, c);
        return !mm.finalizado && mm.emEstoque < 0;
      });
      let veredito = 'AINDA RECEBE';
      let badgeClass = 'status-tag';
      if (temDivergencia) {
        veredito = 'DIVERGÊNCIA ENTRADA';
        badgeClass = 'status-tag void';
      } else if (entrado === 0 && enviado === 0) {
        veredito = 'AGUARDANDO INÍCIO';
        badgeClass = 'status-tag';
      } else if (faltaReceber === 0 && emEstoque >= saldoConcluir) {
        veredito = 'SÓ FALTA SAIR';
        badgeClass = 'status-tag ok';
      } else if (faltaReceber === 0 && emEstoque < saldoConcluir) {
        veredito = 'VAI FALTAR';
        badgeClass = 'status-tag void';
      }

      items.push({
        turnoOrigem,
        turnoDestino: currentShift,
        responsavelOrigem: localHandover?.responsavel || latestClosed?.Operador || latestClosed?.Estoquista || '',
        observacaoOrigem: localHandover?.observacao || latestClosed?.Observacao || '',
        lote: lot.Nome_Lote,
        modelo: lot.Modelo_Base,
        entrado,
        enviado,
        emEstoque,
        saldoConcluir,
        faltaReceber,
        veredito,
        badgeClass
      });
    });

    return items;
  }

  // A3 — passagem registrada no banco (passagens_turno).
  // O turno destino vem da escala confirmada (A2): A→B, B→C, C→A —
  // exceto o B de sábado, que entrega para o A de segunda (~31h depois,
  // sem C no domingo). A data operacional é a do turno de origem.
  function nextTurno(origem, dataOperacional) {
    const key = normTurn(origem);
    if (key === 'Turno B' && dataOperacional) {
      const d = new Date(`${dataOperacional}T12:00:00`);
      if (!Number.isNaN(d.getTime()) && d.getDay() === 6) return 'Turno A';
    }
    if (key === 'Turno A') return 'Turno B';
    if (key === 'Turno B') return 'Turno C';
    return 'Turno A';
  }

  function getPassagens() {
    return Array.isArray(state.snapshot?.Passagens_Turno) ? state.snapshot.Passagens_Turno : [];
  }

  // Passagem pendente endereçada ao turno logado (qualquer data
  // operacional — a do B de sábado fica ~31h no banco até o A de segunda).
  function getPendingHandoverForShift(shift) {
    const target = normTurn(shift || getActiveShift());
    return getPassagens()
      .filter((p) => !p.Confirmado_Em && (target === 'ALL' || normTurn(p.Turno_Destino) === target))
      .sort((a, b) => String(b.Gerado_Em || '').localeCompare(String(a.Gerado_Em || '')))[0] || null;
  }

  // Data operacional do FECHAMENTO: o Turno C que sai de manhã fecha o dia
  // em que começou (sexta, no sábado até 08:35). A margem vai até 12:00 para
  // a liderança atrasada não cair na data errada; a regra dos lançamentos
  // (09:00) não muda.
  function closingOperationalDate(shift, now = new Date()) {
    const d = new Date(now.getTime());
    if (normTurn(shift) === 'Turno C' && d.getHours() < 12) {
      d.setDate(d.getDate() - 1);
    }
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // Sábado 06:00–08:35: C e A trabalham juntos. Cada palete conta uma vez,
  // para o turno que movimentou; a janela é só exibição de reconhecimento.
  function saturdayOverlap(now = new Date()) {
    if (now.getDay() !== 6) return null;
    const start = new Date(now); start.setHours(6, 0, 0, 0);
    const end = new Date(now); end.setHours(8, 35, 0, 0);
    let c = 0;
    let a = 0;
    getRecords().forEach((r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return;
      const when = new Date(r.DataHora || '');
      if (Number.isNaN(when.getTime()) || when < start || when > end) return;
      const qtd = Number(r.Qtd_Enviada) || 0;
      if (normTurn(r.Turno) === 'Turno C') c += qtd;
      if (normTurn(r.Turno) === 'Turno A') a += qtd;
    });
    return { turnoC: c, turnoA: a };
  }

  function getPatioTotals() {
    const lots = getActiveLots();
    const models = getModels();
    let totalEmEstoquePatio = 0;
    let totalFaltaReceber = 0;
    lots.forEach((lot) => {
      const model = models.find(
        (m) => mesmoModelo(m.Modelo_Base, lot.Modelo_Base)
      );
      if (!model) return;
      (model.Componentes || []).forEach((comp) => {
        const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, comp);
        totalEmEstoquePatio += m.emEstoque;
        if (!m.finalizado) totalFaltaReceber += m.faltaReceber;
      });
    });
    return { totalEmEstoquePatio, totalFaltaReceber };
  }

  function canWriteEstoque() {
    const role = String(state.session?.Perfil || '').toUpperCase();
    return ['ADMIN_GERAL', 'LIDER_TURNO', 'SUPORTE_TURNO', 'ESTOQUISTA', 'OPERADOR'].includes(role);
  }
  function canConfirmHandover() {
    const role = String(state.session?.Perfil || '').toUpperCase();
    return ['ADMIN_GERAL', 'LIDER_TURNO', 'SUPORTE_TURNO'].includes(role);
  }

  // Texto do WhatsApp gerado A PARTIR DO REGISTRO no banco (não do
  // localStorage): mesmos números da passagem gravada, com o nº dela.
  function buildHandoverTextFromRecord(p) {
    const lotLines = (Array.isArray(p.Lotes) ? p.Lotes : []).map(
      (h) =>
        `• ${h.lote} (${h.modelo}): Estoque ${h.em_estoque} | Falta sair piso: ${h.falta_sair} | Falta receber: ${h.falta_receber} [${h.veredito}]`
    );
    const pendLines = (Array.isArray(p.Pendencias) ? p.Pendencias : [])
      .filter((x) => x.lote)
      .map((x) => `• ${x.lote} (${x.modelo} · ${x.componente}): furo de ${x.furo} palete(s)`);
    const obs = (Array.isArray(p.Pendencias) ? p.Pendencias : []).find((x) => x.observacao);
    const lines = [
      `🔄 PASSAGEM DE TURNO — ESTOQUE (${p.Turno_Origem} → ${p.Turno_Destino})`,
      `📅 Data Operacional: ${formatBrDate(p.Data_Operacional)} | 👷 Responsável: ${p.Gerado_Por}`,
      `🆔 Passagem #${p.id} registrada no banco${p.Confirmado_Em ? ` · ✅ Confirmada por ${p.Confirmado_Por}` : ' · ⏳ Aguardando confirmação do turno destino'}`,
      '',
      ...(lotLines.length
        ? ['📋 Lotes com saldo pendente para o próximo turno:', ...lotLines]
        : ['✅ Saldo do piso zerado em todos os lotes — nada pendente para o próximo turno.']),
      ...(pendLines.length ? ['', '🚨 Divergências (saída > entrada):', ...pendLines] : []),
      ...(obs ? ['', `📝 Observação: ${obs.observacao}`] : [])
    ];
    return lines.join('\n');
  }

  function buildShiftHandoverReportText(note = '', shift = '', dataOperacional = '', forceSummary = false) {
    const currentShift = normTurn(shift || getActiveShift());
    const todayStr = dataOperacional || closingOperationalDate(currentShift);
    // Se a passagem já foi registrada no banco, o texto sai do
    // registro — nunca de uma cópia local divergente.
    const recorded = forceSummary ? null : getPassagens().find(
      (p) => normTurn(p.Turno_Origem) === currentShift && String(p.Data_Operacional || '') === todayStr
    );
    if (recorded) return buildHandoverTextFromRecord(recorded);
    const handoverLots = getHandoverSummary();
    const divergences = getDivergences();
    const avulsoPool = getAvulsoPool();
    const todayEntries = getEntradas().filter(
      (e) =>
        e.Data_Ref === todayStr &&
        String(e.Status || '').toUpperCase() === 'ATIVO' &&
        normTurn(e.Turno) === currentShift
    );
    const totalReceivedShift = todayEntries.reduce((sum, e) => sum + (Number(e.Qtd_Recebida) || 0), 0);

    const lotLines = handoverLots.map(
      (h) =>
        `• ${h.lote} (${h.modelo} · ${h.turnoOrigem}): Estoque ${h.emEstoque} | Falta sair piso: ${h.saldoConcluir} | Falta receber: ${h.faltaReceber} [${h.veredito}]`
    );

    const lines = [
      `🔄 PASSAGEM DE TURNO — ESTOQUE (${currentShift})`,
      `📅 Data Operacional: ${formatBrDate(todayStr)} | 👷 Responsável: ${state.session?.Nome || 'Estoquista'}`,
      `📥 Entradas no ${currentShift}: ${totalReceivedShift} paletes (${todayEntries.length} lançamentos)`,
      '',
      ...(lotLines.length
        ? ['📋 Lotes com saldo pendente para o próximo turno:', ...lotLines]
        : ['✅ Saldo do piso zerado em todos os lotes — nada pendente para o próximo turno.']),
      ...(divergences.length ? ['', `🚨 Divergências (saída > entrada): ${divergences.length} item(ns)`] : []),
      ...(avulsoPool.length ? ['', `📦 Pool Avulso pendente de alocação: ${avulsoPool.reduce((s, a) => s + (Number(a.Entrado_Total) || 0), 0)} paletes`] : []),
      ...(String(note || '').trim() ? ['', `📝 Observação: ${String(note).trim()}`] : [])
    ];

    return lines.join('\n');
  }

  // Dados do fechamento para o painel do Cockpit (botão único da liderança).
  function getClosingData(shift) {
    const currentShift = normTurn(shift || getActiveShift());
    const dataOperacional = closingOperationalDate(currentShift);
    const destino = nextTurno(currentShift, dataOperacional);
    const lotes = getHandoverSummary().map((h) => ({
      lote: h.lote,
      modelo: h.modelo,
      componente: '',
      em_estoque: h.emEstoque,
      falta_sair: h.saldoConcluir,
      falta_receber: h.faltaReceber,
      veredito: h.veredito
    }));
    const divergences = getDivergences();
    const existingPending = getPassagens().find(
      (p) => !p.Confirmado_Em && normTurn(p.Turno_Origem) === currentShift &&
        String(p.Data_Operacional || '') === dataOperacional
    ) || null;
    return {
      shift: currentShift,
      destino,
      dataOperacional,
      lotes,
      divergences,
      totals: getPatioTotals(),
      existingPending,
      overlap: saturdayOverlap()
    };
  }

  // Gera (ou atualiza) a passagem do fechamento. Offline: a fila do DB
  // guarda o envio e devolvemos queued=true com o texto do resumo.
  async function generateHandoverForClosing({ shift, note = '' } = {}) {
    if (!canConfirmHandover()) throw new Error('Apenas Liderança, Suporte ou Admin Geral podem passar o turno.');
    const currentShift = normTurn(shift || getActiveShift());
    const dataOperacional = closingOperationalDate(currentShift);
    const destino = nextTurno(currentShift, dataOperacional);
    const closing = getClosingData(currentShift);
    const pendencias = closing.divergences.map((d) => ({
      lote: d.Nome_Lote,
      modelo: d.Modelo_Base,
      componente: d.Componente,
      furo: Math.abs(d.Em_Estoque)
    }));
    const cleanNote = String(note || '').trim();
    if (cleanNote) pendencias.push({ observacao: cleanNote });

    try {
      const res = await DB.sendOrQueue({
        action: 'gerar_passagem_turno',
        Data_Operacional: dataOperacional,
        Turno_Origem: currentShift,
        Turno_Destino: destino,
        Lotes: closing.lotes,
        Pendencias: pendencias
      });
      const passagem = res?.passagem || null;
      saveLocalHandover({
        turno: currentShift,
        data_ref: dataOperacional,
        data_hora: new Date().toISOString(),
        responsavel: state.session?.Nome || '',
        matricula: state.session?.Matricula || '',
        observacao: cleanNote,
        passagem_id: passagem?.id || null,
        turno_destino: destino
      });
      return {
        queued: false,
        updated: Boolean(res?.updated),
        passagem,
        destino,
        dataOperacional,
        text: passagem
          ? buildHandoverTextFromRecord(passagem)
          : buildShiftHandoverReportText(cleanNote, currentShift, dataOperacional, true)
      };
    } catch (err) {
      if (err && err.code === 'NETWORK_ERROR') {
        saveLocalHandover({
          turno: currentShift,
          data_ref: dataOperacional,
          data_hora: new Date().toISOString(),
          responsavel: state.session?.Nome || '',
          matricula: state.session?.Matricula || '',
          observacao: cleanNote,
          turno_destino: destino
        });
        return {
          queued: true,
          updated: false,
          passagem: null,
          destino,
          dataOperacional,
          text: buildShiftHandoverReportText(cleanNote, currentShift, dataOperacional, true)
        };
      }
      throw err;
    }
  }

  async function confirmReceiptById(passagemId) {
    if (!canConfirmHandover()) throw new Error('Apenas a liderança do turno destino pode confirmar o recebimento.');
    await DB.sendOrQueue({ action: 'confirmar_passagem_turno', ID_Passagem: passagemId });
    await refreshFromBackend();
  }

  // ---- Atualização otimista (11/12/2026) ----
  // A tela reflete a entrada/estorno na hora, sem esperar as idas ao
  // Supabase + snapshot completo. Dedupe por ID_Entrada: quando o
  // refresh direcionado/realtime traz a mesma entrada do banco, ela
  // substitui a otimista (listas são trocadas, nunca somadas).
  function snapshotSlices() {
    if (!state.snapshot) state.snapshot = {};
    if (!Array.isArray(state.snapshot.Entradas_Estoque)) state.snapshot.Entradas_Estoque = [];
    if (!Array.isArray(state.snapshot.Estoque_Saldo)) state.snapshot.Estoque_Saldo = [];
    return state.snapshot;
  }

  function upsertEntradaLocal(entrada) {
    const snap = snapshotSlices();
    const rest = snap.Entradas_Estoque.filter((e) => String(e.ID_Entrada) !== String(entrada.ID_Entrada));
    snap.Entradas_Estoque = [entrada, ...rest].slice(0, 200);
  }

  function patchSaldoLocal(modelo, lote, componente, deltaEntrado, saldoServidor) {
    const snap = snapshotSlices();
    // Grafias diferentes do mesmo lote são uma linha só na tela:
    // o otimista soma sobre o total fundido e colapsa as linhas;
    // o retorno do servidor é total de UMA grafia, então com
    // várias linhas vale o fundido (já inclui o delta).
    const chave = window.Util.chaveComponenteLote(modelo, lote, componente);
    const same = (x) =>
      window.Util.chaveComponenteLote(x.Modelo_Base, x.Nome_Lote, x.Componente) === chave;
    const atual = window.Util.somarSaldoComponente(snap.Estoque_Saldo, modelo, lote, componente);
    const variasLinhas = (atual?._linhasSaldo || 0) > 1;
    const novo = (saldoServidor && !variasLinhas)
      ? { ...saldoServidor }
      : {
          ...(atual || { id: '', Nome_Lote: lote, Modelo_Base: modelo, Componente: componente, Meta: 0, Enviado_Total: 0 }),
          Entrado_Total: (Number(atual?.Entrado_Total) || 0) + (saldoServidor ? 0 : deltaEntrado),
          Em_Estoque: (Number(atual?.Em_Estoque) || 0) + (saldoServidor ? 0 : deltaEntrado)
        };
    snap.Estoque_Saldo = [novo, ...snap.Estoque_Saldo.filter((x) => !same(x))];
  }

  // Fotografa as fatias p/ reverter se a gravação falhar (sem fila).
  function backupSlices() {
    const snap = snapshotSlices();
    return { entradas: snap.Entradas_Estoque, saldo: snap.Estoque_Saldo };
  }

  function restoreSlices(backup) {
    const snap = snapshotSlices();
    snap.Entradas_Estoque = backup.entradas;
    snap.Estoque_Saldo = backup.saldo;
  }

  // Refresh direcionado: 2 consultas (entradas + saldo) via DB; o
  // snapshot resultante entra pelo applySnapshot do app p/ todas as
  // telas verem o mesmo dado (renderAll sozinho revertia p/ o antigo).
  async function refreshEstoqueFromBackend() {
    if (typeof DB === 'undefined' || typeof DB.sincronizarEstoque !== 'function') {
      return refreshFromBackend();
    }
    const snapshot = await DB.sincronizarEstoque();
    // Sequencia de snapshot: leitura velha nao sobrescreve o
    // estoque ja aplicado (o app tambem recusa, mas o estado
    // local daqui precisa da mesma trava).
    if (!window.Util.aceitarSnapshot(
      window.Util.geracaoSnapshot(state.snapshot) ?? -1, snapshot)) return;
    state.snapshot = snapshot;
    if (typeof window.applySnapshot === 'function') {
      window.applySnapshot(snapshot);
    } else {
      render();
    }
  }

  async function refreshFromBackend() {
    if (typeof DB !== 'undefined' && typeof DB.sincronizarLeitura === 'function') {
      const snapshot = await DB.sincronizarLeitura();
      if (!window.Util.aceitarSnapshot(
        window.Util.geracaoSnapshot(state.snapshot) ?? -1, snapshot)) return;
      state.snapshot = snapshot;
      render();
      if (typeof window.renderAll === 'function') {
        try { window.renderAll(); } catch (_) {}
      }
    }
  }

  async function handleSaveEntry() {
    if (state.submitting) return;
    if (!canWriteEstoque()) { notify('Seu perfil não pode registrar entrada no estoque.', true); return; }
    const turno = getActiveShift();
    const isAvulso = state.mode === 'AVULSO';
    const lotObj = isAvulso ? null : getSelectedLotObj();
    const modeloBase = isAvulso ? state.selectedModel : (lotObj?.Modelo_Base || '');
    const nomeLote = isAvulso ? 'AVULSO' : (lotObj?.Nome_Lote || '');
    const componente = state.selectedComponent;
    const qtd = Math.trunc(Number(state.quantity) || 0);

    if (!modeloBase || !nomeLote) {
      notify('Selecione um lote ativo ou modelo válido.', true);
      return;
    }
    if (!componente) {
      notify('Selecione o componente recebido.', true);
      return;
    }
    if (!isAvulso && loteFinalizado(modeloBase, nomeLote)) {
      notify(`Lote finalizado: ${window.Util.rotuloLote(modeloBase, nomeLote)}. Entrada bloqueada até reabrir o lote no Cockpit.`, true);
      return;
    }
    if (!isAvulso && materialFinalizado(modeloBase, nomeLote, componente)) {
      notify(`Material finalizado: ${window.Util.rotuloLote(modeloBase, nomeLote)} · ${componente}. Lançamento bloqueado até reabrir o material.`, true);
      return;
    }
    if (qtd <= 0) {
      notify('Informe uma quantidade maior que zero.', true);
      return;
    }
    // Revalida o teto na gravação (não só clamp da tela): saldo pode
    // ter mudado por outro aparelho desde o render (pacote 4).
    if (!isAvulso) {
      const modelObj = getModels().find((m) => mesmoModelo(m.Modelo_Base, modeloBase));
      const compCatalog = (modelObj?.Componentes || []).find(
        (c) => window.Util.normNomeChave(c.Nome) === window.Util.normNomeChave(componente));
      if (compCatalog) {
        const metrics = getComponentMetrics(modeloBase, nomeLote, compCatalog);
        if (qtd > metrics.tetoEntrada) {
          notify(
            `Entrada bloqueada: ${componente} aceita no máximo ${metrics.tetoEntrada} paletes agora ` +
            `(meta ${metrics.meta}, já entrou ${metrics.entrado}). Atualize a tela e confira.`,
            true
          );
          return;
        }
      }
    }

    const now = new Date();
    const payload = {
      action: 'registrar_entrada',
      ID_Entrada: `EN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      DataHora: now.toISOString(),
      Data_Ref: operationalDateStr(turno, now),
      Hora_Ref: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      Estoquista: state.session?.Nome || '',
      Matricula_Estoquista: state.session?.Matricula || '',
      Turno: turno,
      Nome_Lote: nomeLote,
      Modelo_Base: modeloBase,
      Componente: componente,
      Qtd_Recebida: qtd,
      Origem: state.origin.trim()
    };

    // Otimista: entrada + saldo na tela antes de qualquer ida ao banco.
    const backup = backupSlices();
    const entradaOtimista = {
      ID_Entrada: payload.ID_Entrada,
      DataHora: payload.DataHora,
      Data_Ref: payload.Data_Ref,
      Hora_Ref: payload.Hora_Ref,
      Estoquista: payload.Estoquista,
      Matricula_Estoquista: payload.Matricula_Estoquista,
      Turno: payload.Turno,
      Nome_Lote: nomeLote,
      Modelo_Base: modeloBase,
      Componente: componente,
      Qtd_Recebida: qtd,
      Origem: payload.Origem,
      Status: 'ATIVO',
      Motivo_Estorno: '',
      Observacao_Auditoria: ''
    };
    upsertEntradaLocal(entradaOtimista);
    patchSaldoLocal(modeloBase, nomeLote, componente, qtd);
    state.submitting = true;
    render();

    try {
      const res = await DB.sendOrQueue(payload);
      // Substitui a otimista pela linha do banco + saldo do trigger.
      if (res?.entrada) upsertEntradaLocal(res.entrada);
      if (res?.saldo) patchSaldoLocal(modeloBase, nomeLote, componente, 0, res.saldo);
      const saldoAtual = res?.saldo ? Number(res.saldo.Em_Estoque) : null;
      const msgExtra = saldoAtual !== null ? ` Saldo físico agora: ${saldoAtual}.` : '';
      notify(`Entrada registrada: ${nomeLote} · ${componente} +${qtd} paletes.${msgExtra}`);
      state.quantity = 0;
      state.origin = '';
      render();
      // Confirma com 2 consultas em segundo plano; se falhar, a tela
      // já está certa pelo retorno da gravação — não reverte.
      refreshEstoqueFromBackend().catch(() => {});
    } catch (err) {
      if (err.code === 'NETWORK_ERROR') {
        // Fila offline: mantém otimista marcada como pendente; o sync
        // completo ao reconectar substitui pela linha do banco.
        upsertEntradaLocal({ ...entradaOtimista, _pendente: true });
        notify(err.message || 'Sem internet. Entrada na fila offline.', true);
        state.quantity = 0;
        state.origin = '';
      } else {
        restoreSlices(backup);
        notify(err.message || 'Falha ao gravar entrada.', true);
      }
    } finally {
      state.submitting = false;
      render();
    }
  }

  const voidingEntryIds = new Set();
  async function handleVoidEntry(idEntrada) {
    if (voidingEntryIds.has(String(idEntrada))) return;
    if (!canWriteEstoque()) { notify('Seu perfil não pode estornar entrada de estoque.', true); return; }
    voidingEntryIds.add(String(idEntrada));
    try {
      await handleVoidEntryInner(idEntrada);
    } finally {
      voidingEntryIds.delete(String(idEntrada));
    }
  }

  async function handleVoidEntryInner(idEntrada) {
    const motivo = window.prompt('Informe o motivo obrigatório do estorno desta entrada:');
    if (motivo === null) return;
    if (!String(motivo).trim()) {
      notify('O motivo do estorno é obrigatório.', true);
      return;
    }

    const original = getEntradas().find((e) => String(e.ID_Entrada) === String(idEntrada)) || null;
    const backup = backupSlices();
    if (original && String(original.Status).toUpperCase() !== 'ESTORNADO') {
      upsertEntradaLocal({
        ...original,
        Status: 'ESTORNADO',
        Motivo_Estorno: String(motivo).trim(),
        Observacao_Auditoria: `Estorno: ${String(motivo).trim()}`
      });
      patchSaldoLocal(original.Modelo_Base, original.Nome_Lote, original.Componente,
        -(Number(original.Qtd_Recebida) || 0));
      render();
    }

    try {
      await DB.sendOrQueue({
        action: 'estornar_entrada',
        ID_Entrada: idEntrada,
        Motivo_Estorno: String(motivo).trim()
      });
      notify('Entrada estornada e saldo recalculado.');
      refreshEstoqueFromBackend().catch(() => {});
    } catch (err) {
      if (err.code === 'NETWORK_ERROR' && original) {
        // Fila offline: estorno otimista pendente até reconectar.
        upsertEntradaLocal({
          ...original,
          Status: 'ESTORNADO',
          Motivo_Estorno: String(motivo).trim(),
          Observacao_Auditoria: `Estorno: ${String(motivo).trim()}`,
          _pendente: true
        });
        notify(err.message || 'Sem internet. Estorno na fila offline.', true);
      } else {
        restoreSlices(backup);
        notify(err.message || 'Não foi possível estornar a entrada.', true);
      }
      render();
    }
  }

  async function handleAllocateAvulso(avulsoItem) {
    if (state.allocatingItem) return;
    if (!canWriteEstoque()) { notify('Seu perfil não pode alocar material avulso.', true); return; }

    const lots = getLotsParaEntrada().filter(
      (l) => mesmoModelo(l.Modelo_Base, avulsoItem.Modelo_Base)
    );
    if (!lots.length) {
      notify(`Nenhum lote ativo encontrado para o modelo ${avulsoItem.Modelo_Base}. Crie o lote primeiro.`, true);
      return;
    }

    // Entradas avulsas ATIVAS e já confirmadas no banco, em ordem FIFO.
    // A alocação consome entrada por entrada (pool 30+70 alocando 80
    // estorna as duas e recria a sobra de 20) — nunca só a primeira,
    // senão o total criado passava do pool e nascia palete do nada.
    // Entrada otimista pendente (offline, ainda sem gravar) fica fora:
    // alocar sobre ela criaria palete se o registro original falhasse
    // na sincronização.
    const activeAvulsoEntries = getEntradas()
      .filter(
        (e) =>
          String(e.Status).toUpperCase() === 'ATIVO' &&
          !e._pendente &&
          String(e.Nome_Lote).toUpperCase() === 'AVULSO' &&
          mesmoModelo(e.Modelo_Base, avulsoItem.Modelo_Base) &&
          window.Util.normNomeChave(e.Componente) === window.Util.normNomeChave(avulsoItem.Componente) &&
          (Number(e.Qtd_Recebida) || 0) > 0
      )
      .sort((a, b) =>
        String(a.DataHora || '').localeCompare(String(b.DataHora || '')) ||
        String(a.ID_Entrada).localeCompare(String(b.ID_Entrada))
      );

    const somaEntradas = activeAvulsoEntries.reduce((s, e) => s + (Number(e.Qtd_Recebida) || 0), 0);
    // Nunca alocar acima do que as entradas localizadas sustentam,
    // mesmo se o saldo agregado mostrar mais (divergência de leitura).
    const poolDisponivel = Math.min(Number(avulsoItem.Entrado_Total) || 0, somaEntradas);
    if (poolDisponivel <= 0) {
      notify('Nenhuma entrada avulsa ativa e sincronizada localizada para alocação. Atualize a tela e tente de novo.', true);
      return;
    }

    const lotNames = lots.map((l) => l.Nome_Lote).join(', ');
    const chosenLotName = window.prompt(
      `Alocar ${avulsoItem.Componente} (${avulsoItem.Modelo_Base} · ${poolDisponivel} paletes disponíveis no AVULSO).\n\nDigite o nome exato do lote destino:\n(${lotNames})`,
      lots[0].Nome_Lote
    );
    if (!chosenLotName) return;

    const targetLot = lots.find(
      (l) => window.Util.mesmoLoteCanonico(l.Modelo_Base, l.Nome_Lote, avulsoItem.Modelo_Base, chosenLotName)
    );
    if (!targetLot) {
      notify('Lote não encontrado entre os lotes ativos deste modelo.', true);
      return;
    }
    if (loteFinalizado(targetLot.Modelo_Base, targetLot.Nome_Lote)) {
      notify(`Lote finalizado ${targetLot.Nome_Lote}: alocação bloqueada até reabrir o lote no Cockpit. Nada foi alterado no AVULSO.`, true);
      return;
    }
    if (materialFinalizado(targetLot.Modelo_Base, targetLot.Nome_Lote, avulsoItem.Componente)) {
      notify(`Material finalizado no lote ${targetLot.Nome_Lote}: alocação bloqueada até reabrir o material. Nada foi alterado no AVULSO.`, true);
      return;
    }

    const qtdStr = window.prompt(
      `Quantidade de paletes para alocar no lote ${targetLot.Nome_Lote} (máx: ${poolDisponivel}):`,
      String(poolDisponivel)
    );
    if (!qtdStr) return;
    const qtdAlocar = Math.trunc(Number(qtdStr) || 0);
    if (qtdAlocar <= 0 || qtdAlocar > poolDisponivel) {
      notify('Quantidade inválida para alocação.', true);
      return;
    }

    // Pré-checagem do teto do lote destino com a mesma regra do banco
    // (teto = maior entre meta e total já enviado ao piso, o acerto de
    // divergência): barrar aqui evita enfileirar offline uma alocação
    // que o banco recusaria na sincronização depois dos estornos.
    const modelObj = getModels().find(
      (m) => mesmoModelo(m.Modelo_Base, targetLot.Modelo_Base)
    );
    const compCatalog = (modelObj?.Componentes || []).find(
      (c) => window.Util.normNomeChave(c.Nome) === window.Util.normNomeChave(avulsoItem.Componente)
    );
    if (compCatalog) {
      const metrics = getComponentMetrics(targetLot.Modelo_Base, targetLot.Nome_Lote, compCatalog);
      if (qtdAlocar > metrics.tetoEntrada) {
        notify(
          `Alocação bloqueada: o lote ${targetLot.Nome_Lote} aceita no máximo ${metrics.tetoEntrada} paletes de ${avulsoItem.Componente} agora (meta ${metrics.meta}, já entrou ${metrics.entrado}, enviado ao piso ${metrics.enviado}). Nada foi alterado no AVULSO.`,
          true
        );
        return;
      }
    }

    // Plano de consumo FIFO: quanto sai de cada entrada e a sobra da
    // última entrada parcialmente consumida.
    const consumo = [];
    let restante = qtdAlocar;
    for (const entry of activeAvulsoEntries) {
      if (restante <= 0) break;
      const qtdEntry = Number(entry.Qtd_Recebida) || 0;
      const usado = Math.min(qtdEntry, restante);
      consumo.push({ entry, usado, sobra: qtdEntry - usado });
      restante -= usado;
    }
    if (restante > 0) {
      notify('Quantidade acima das entradas avulsas localizadas. Nada foi alterado.', true);
      return;
    }
    const parcial = consumo.find((c) => c.sobra > 0) || null;

    const now = new Date();
    const turno = getActiveShift();
    const stamp = Date.now();
    const novoId = (sufixo) => `EN-${stamp}-${sufixo}${Math.floor(Math.random() * 900 + 100)}`;
    const baseEntrada = {
      action: 'registrar_entrada',
      DataHora: now.toISOString(),
      Data_Ref: operationalDateStr(turno, now),
      Hora_Ref: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      Estoquista: state.session?.Nome || '',
      Matricula_Estoquista: state.session?.Matricula || '',
      Turno: turno,
      Modelo_Base: targetLot.Modelo_Base,
      Componente: avulsoItem.Componente
    };
    const grupoAlocacaoPre = `avulso-${stamp}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const sobraId = parcial ? novoId('SB') : '';
    const destinoPayload = {
      ...baseEntrada,
      ID_Entrada: novoId('AL'),
      Nome_Lote: targetLot.Nome_Lote,
      Qtd_Recebida: qtdAlocar,
      Origem: `Alocado do AVULSO (${consumo.map((c) => c.entry.ID_Entrada).join(', ')})`,
      // Reserva anti-duplicação entre aparelhos (pacote 6): a camada
      // de dados reserva estas fontes antes de gravar o destino.
      _alocacaoAvulso: {
        grupo: grupoAlocacaoPre,
        entradas: consumo.map((c) => c.entry.ID_Entrada),
        sobra_id: sobraId,
        // Conservacao conferida na camada de dados contra o
        // banco: destino + sobra = soma das fontes (Pacote 1).
        destino_qtd: qtdAlocar,
        sobra_qtd: parcial ? parcial.sobra : 0,
        consumo: consumo.map((c) => ({
          id: c.entry.ID_Entrada,
          qtd: Number(c.entry.Qtd_Recebida) || 0,
          usado: c.usado,
          sobra: c.sobra
        }))
      }
    };

    // Ordem segura: 1) registra no lote destino, 2) estorna as entradas
    // avulsas consumidas, 3) recria a sobra no AVULSO. Se o destino
    // falhar (teto, lote inativo), nada foi tocado e o pool fica
    // inteiro. Offline, sendOrQueue enfileira e lança NETWORK_ERROR:
    // seguimos enfileirando os passos seguintes NA ORDEM, para a fila
    // sincronizar a alocação completa (antes o estorno ia sozinho para
    // a fila e o pool sumia sem chegar ao lote).
    // Grupo com dependências na fila offline (pacote 3 auditoria):
    // estornos só executam se o destino gravou; sobra só se os
    // estornos gravaram. Destino recusado no sync bloqueia os
    // dependentes em vez de estornar o pool e perder palete.
    const grupoAlocacao = grupoAlocacaoPre;
    const uidDestino = `q-${grupoAlocacao}-destino`;
    const uidsEstorno = consumo.map((c, i) => `q-${grupoAlocacao}-estorno-${i}`);
    destinoPayload._queueUid = uidDestino;
    destinoPayload._queueGroup = grupoAlocacao;
    const steps = [
      { kind: 'destino', payload: destinoPayload },
      ...consumo.map((c, i) => ({
        kind: 'estorno',
        consumo: c,
        payload: {
          action: 'estornar_entrada',
          ID_Entrada: c.entry.ID_Entrada,
          Motivo_Estorno: `Alocado para o lote ${targetLot.Nome_Lote} (${c.usado} de ${Number(c.entry.Qtd_Recebida) || 0} paletes)`,
          _alocacaoGrupo: grupoAlocacao,
          _queueUid: uidsEstorno[i],
          _queueGroup: grupoAlocacao,
          _queueDependsOn: [uidDestino]
        }
      })),
      ...(parcial
        ? [{
            kind: 'sobra',
            payload: {
              ...baseEntrada,
              ID_Entrada: sobraId,
              Nome_Lote: 'AVULSO',
              Qtd_Recebida: parcial.sobra,
              Origem: `Saldo remanescente de ${parcial.entry.ID_Entrada} após alocação para ${targetLot.Nome_Lote}`,
              _alocacaoGrupo: grupoAlocacao,
              _alocacaoTipo: 'sobra',
              _queueUid: `q-${grupoAlocacao}-sobra`,
              _queueGroup: grupoAlocacao,
              _queueDependsOn: uidsEstorno
            }
          }]
        : [])
    ];

    state.allocatingItem = avulsoItem;
    let queuedOffline = false;
    let destinoGravado = false;
    const estornados = [];
    try {
      for (const step of steps) {
        try {
          await DB.sendOrQueue(step.payload);
        } catch (err) {
          if (err.code === 'NETWORK_ERROR') {
            // Passo na fila offline: continua para enfileirar o resto
            // na mesma ordem; a sincronização executa FIFO.
            queuedOffline = true;
          } else {
            throw err;
          }
        }
        if (step.kind === 'destino') destinoGravado = true;
        if (step.kind === 'estorno') estornados.push(step.consumo);
      }
    } catch (err) {
      if (!destinoGravado) {
        notify(`${err.message || 'Erro ao alocar entrada avulsa.'} Nada foi alterado no AVULSO.`, true);
        return;
      }
      if (queuedOffline) {
        // Parte já está na fila offline: reverter agora brigaria com a
        // sincronização (estorno de entrada ainda não gravada é no-op).
        notify(`Falha ao alocar (${err.message || 'erro'}) com passos já na fila offline. Confira a fila e o lote ${targetLot.Nome_Lote} após sincronizar, antes de tentar de novo.`, true);
        return;
      }
      // Falha no meio (online): o destino já entrou. Desfaz para não
      // duplicar nem perder palete — recria no AVULSO o que já foi
      // estornado e estorna a entrada do lote destino.
      const falhasRollback = [];
      for (const c of estornados) {
        try {
          await DB.sendOrQueue({
            ...baseEntrada,
            ID_Entrada: novoId('RB'),
            Nome_Lote: 'AVULSO',
            Qtd_Recebida: Number(c.entry.Qtd_Recebida) || 0,
            Origem: `Restauração de ${c.entry.ID_Entrada} (alocação para ${targetLot.Nome_Lote} desfeita)`,
            _alocacaoGrupo: grupoAlocacao,
            _alocacaoTipo: 'restauracao',
            _alocacaoFonteId: c.entry.ID_Entrada
          });
        } catch (rollbackErr) {
          if (rollbackErr.code !== 'NETWORK_ERROR') falhasRollback.push(c.entry.ID_Entrada);
        }
      }
      try {
        await DB.sendOrQueue({
          action: 'estornar_entrada',
          ID_Entrada: destinoPayload.ID_Entrada,
          Motivo_Estorno: `Alocação do AVULSO desfeita por falha no meio: ${err.message || 'erro'}`
        });
      } catch (rollbackErr) {
        if (rollbackErr.code !== 'NETWORK_ERROR') falhasRollback.push(destinoPayload.ID_Entrada);
      }
      notify(
        falhasRollback.length
          ? `Falha ao alocar (${err.message || 'erro'}) e a reversão não completou (${falhasRollback.join(', ')}). Confira o AVULSO e o lote ${targetLot.Nome_Lote} antes de tentar de novo.`
          : `Falha ao alocar (${err.message || 'erro'}). Alocação desfeita: pool AVULSO restaurado e nada entrou no lote ${targetLot.Nome_Lote}.`,
        true
      );
      refreshEstoqueFromBackend().catch(() => {});
      return;
    } finally {
      state.allocatingItem = null;
    }

    if (queuedOffline) {
      notify(`Sem internet: alocação de ${qtdAlocar} paletes para ${targetLot.Nome_Lote} salva na fila offline (destino, estornos do AVULSO e sobra, nesta ordem). Sincroniza ao reconectar.`, true);
      return;
    }
    notify(`Alocado: ${qtdAlocar} paletes transferidos para ${targetLot.Nome_Lote}!`);
    refreshEstoqueFromBackend().catch(() => {});
  }

  function renderProgressBar(label, current, meta, barColor, rightHint = '') {
    const pct = meta > 0 ? Math.min(100, Math.round((current / meta) * 100)) : 0;
    return `
      <div class="u-982f0788">
        <div class="u-8327cc0f">
          <span>${label}: <strong>${current}/${meta}</strong> (${pct}%)</span>
          ${rightHint ? `<span>${rightHint}</span>` : ''}
        </div>
        <div class="pending-track u-d6f74541">
          <span style="width:${pct}%; background:${barColor}; display:block; height:100%; border-radius:6px"></span>
        </div>
      </div>
    `;
  }

  function render() {
    const container = document.getElementById('estoqueContainer');
    if (!container) return;

    const lots = getLotsParaEntrada();
    const models = getModels();
    const isAvulso = state.mode === 'AVULSO';
    const selectedLot = isAvulso ? null : getSelectedLotObj();

    if (isAvulso && !state.selectedModel && models.length) {
      state.selectedModel = models[0].Modelo_Base;
    }

    const activeModelName = isAvulso ? state.selectedModel : (selectedLot?.Modelo_Base || '');
    const activeModelObj = models.find(
      (m) => mesmoModelo(m.Modelo_Base, activeModelName)
    ) || null;

    const compList = (activeModelObj?.Componentes || []).map((c) =>
      isAvulso
        ? { nome: c.Nome, finalizado: false, meta: 0, entrado: 0, enviado: 0, emEstoque: 0, faltaReceber: 9999, faltaEnviar: 0, tetoEntrada: 9999 }
        : getComponentMetrics(activeModelName, selectedLot?.Nome_Lote || '', c)
    );

    const validSelected = compList.find(
      (c) => c.nome === state.selectedComponent && (isAvulso || (!c.finalizado && c.tetoEntrada > 0))
    );
    if (!validSelected) {
      const firstAvailable = compList.find((c) => isAvulso || (!c.finalizado && c.tetoEntrada > 0));
      state.selectedComponent = firstAvailable ? firstAvailable.nome : '';
    }

    const currentCompMetrics = compList.find((c) => c.nome === state.selectedComponent) || null;
    const maxAllowed = isAvulso ? 9999 : (currentCompMetrics ? currentCompMetrics.tetoEntrada : 0);
    if (!isAvulso && state.quantity > maxAllowed) {
      state.quantity = maxAllowed;
    }

    const divergences = getDivergences();
    const avulsoPool = getAvulsoPool();
    const handoverLots = getHandoverSummary();
    const currentShift = getActiveShift();
    const lotesHerdados = lotesHerdadosParaMaterial();
    const materiaisAnterioresFinalizados = materiaisFinalizados().filter((f) => f.turnoOrigem && normTurn(f.turnoOrigem) !== normTurn(currentShift));
    const lock = getLockedShiftInfo();
    const todayStr = operationalDateStr(currentShift);
    const todayEntries = getEntradas().filter(
      (e) => e.Data_Ref === todayStr && normTurn(e.Turno) === currentShift
    );

    const { totalEmEstoquePatio, totalFaltaReceber } = getPatioTotals();

    const lotTotals = !isAvulso && compList.length
      ? compList.reduce((acc, c) => ({
          meta: acc.meta + c.meta,
          entrado: acc.entrado + c.entrado,
          enviado: acc.enviado + c.enviado,
          emEstoque: acc.emEstoque + c.emEstoque
        }), { meta: 0, entrado: 0, enviado: 0, emEstoque: 0 })
      : null;

    container.innerHTML = `
      <!-- BARRA DE TURNO & PASSAGEM DE TURNO -->
      <article class="card u-b2b1904a">
        <div class="u-1b245cd3">
          <div class="u-3f9f96c6">
            <span class="meta-badge">${iconSvg('lock', 12)} ${esc(currentShift)}${lock.isLocked ? ' (Turno Vinculado)' : ''}</span>
            <span class="muted-small u-ecf7fcc9">Data Operacional: <strong>${esc(formatBrDate(todayStr))}</strong></span>
          </div>
        </div>
      </article>

      <!-- RESUMO RÁPIDO DO PÁTIO -->
      <div class="kpi-grid u-d5254e7b">
        <div class="kpi-card u-3f9f96c6">
          <div class="kpi-label">Saldo Físico Pátio</div>
          <div class="kpi-value" style="${totalEmEstoquePatio < 0 ? 'color:var(--danger-text)' : ''}">${totalEmEstoquePatio}</div>
          <div class="kpi-sub">Entrado − Enviado</div>
        </div>
        <div class="kpi-card u-3f9f96c6">
          <div class="kpi-label">Falta Receber</div>
          <div class="kpi-value">${totalFaltaReceber}</div>
          <div class="kpi-sub">Saldo p/ fechar metas</div>
        </div>
      </div>

      ${divergences.length ? `
        <article class="card u-6e48428d">
          <div class="card-header u-642634d5">
            <h3 class="card-title u-2f281116">${iconSvg('siren', 18)} Divergências: Piso sem Entrada (${divergences.length})</h3>
          </div>
          <p class="muted-small u-6ecbc86b">
            O operador já enviou material ao piso acima do registrado no estoque. Registre a entrada faltante:
          </p>
          <div class="stack">
            ${divergences.map((d, idx) => `
              <div class="trip-item u-21f78854">
                <div class="u-3f9f96c6">
                  <p class="trip-item-title">${esc(window.Util.rotuloLote(d.Modelo_Base, d.Nome_Lote))} · ${esc(d.Componente)}</p>
                  <p class="trip-item-meta">Saiu ao piso: <strong>${d.Enviado_Total}</strong> · No estoque: <strong>${d.Entrado_Total}</strong> · <strong class="u-abdc25d3">Furo: ${d.Em_Estoque}</strong></p>
                </div>
                <button type="button" class="button button-cyan u-6d567387" data-est-fix-div="${idx}">＋ Lançar Entrada Faltante (${d.Falta_Lancar_Entrada} paletes)</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      ${handoverLots.length ? `
        <article class="card">
          <div class="card-header u-642634d5">
            <h3 class="card-title">${iconSvg('arrow-right-left', 18)} Passagem de Turno (3 Turnos · Saldo Pendente Piso)</h3>
            <span class="meta-badge">${handoverLots.length} lote(s)</span>
          </div>
          ${handoverLots[0].observacaoOrigem ? `
            <p class="muted-small u-7dee517b">
              ${iconSvg('file-text', 14)} Obs. anterior${handoverLots[0].responsavelOrigem ? ` (${esc(handoverLots[0].responsavelOrigem)} · ${esc(handoverLots[0].turnoOrigem)})` : ''}: ${esc(handoverLots[0].observacaoOrigem)}
            </p>
          ` : ''}
          <div class="stack u-8ced3aad">
            ${handoverLots.map((h) => `
              <div class="trip-item u-642634d5">
                <div class="u-bbf7159c">
                  <p class="trip-item-title">${esc(h.lote)} <small class="u-87ddc0dc">(${esc(h.modelo)} · ${esc(h.turnoOrigem)})</small></p>
                  <p class="trip-item-meta">Estoque: <strong>${h.emEstoque}</strong> · Falta sair piso: <strong>${h.saldoConcluir}</strong> · Falta receber: <strong>${h.faltaReceber}</strong></p>
                </div>
                <span class="${h.badgeClass}">${esc(h.veredito)}</span>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      <!-- PASSO 1: LOTE OU AVULSO -->
      <article class="card" id="estEntryFormCard">
        <div class="card-header u-e3d98ee3">
          <div class="u-1b245cd3">
            <h2 class="card-title u-1386d503">1. Lote de Recebimento</h2>
            <button type="button" class="button button-cyan u-e35f783e" id="estNewBatchBtn">＋ Novo Lote</button>
          </div>
          <div class="u-79e72210">
            <button type="button" class="button ${!isAvulso ? 'button-primary' : 'button-ghost'} u-c04d417c" data-est-mode="LOTE">Por Lote</button>
            <button type="button" class="button ${isAvulso ? 'button-cyan' : 'button-ghost'} u-c04d417c" data-est-mode="AVULSO">Avulso</button>
          </div>
        </div>

        ${!isAvulso ? `
          <div class="u-8ced3aad">
            <select id="estLotSelect" class="control u-6d567387">
              ${lots.length
                ? lots.map((l) => `<option value="${esc(buildLotKey(l))}" ${buildLotKey(l) === state.selectedLotKey ? 'selected' : ''}>${esc(window.Util.rotuloLote(l.Modelo_Base, l.Nome_Lote))}</option>`).join('')
                : '<option value="">Nenhum lote em aberto — clique em + Novo Lote</option>'}
            </select>
            ${selectedLot && lotTotals ? `
              <div class="meta-row u-901210d0">
                <span class="meta-badge">Modelo: <strong>${esc(selectedLot.Modelo_Base)}</strong></span>
                <span class="meta-badge">Saldo Físico: <strong style="color:${lotTotals.emEstoque < 0 ? 'var(--danger-text)' : 'var(--success-text)'}">${lotTotals.emEstoque}</strong></span>
              </div>
              <div class="u-e3cbb7a3">
                ${renderProgressBar(iconSvg('inbox', 14) + ' Entrada no Estoque', lotTotals.entrado, lotTotals.meta, 'var(--byd-cyan)')}
                ${renderProgressBar(iconSvg('send', 14) + ' Saída ao Piso', lotTotals.enviado, lotTotals.meta, lotTotals.emEstoque < 0 ? 'var(--danger)' : 'var(--success)')}
              </div>
            ` : ''}
          </div>
        ` : `
          <div class="u-8ced3aad">
            <p class="muted-small u-a0fcf227">Entrada sem lote cai no pool <strong>AVULSO</strong> para alocação posterior.</p>
            <select id="estAvulsoModelSelect" class="control u-6d567387">
              ${models.map((m) => `<option value="${esc(m.Modelo_Base)}" ${m.Modelo_Base === state.selectedModel ? 'selected' : ''}>Modelo ${esc(m.Modelo_Base)}</option>`).join('')}
            </select>
          </div>
        `}
      </article>

      <!-- PASSO 2: COMPONENTE + PROGRESSO INDIVIDUAL -->
      <article class="card">
        <div class="card-header u-642634d5">
          <h2 class="card-title">2. Material / Componente</h2>
          <span class="meta-badge">${esc(activeModelName || 'SEM MODELO')}</span>
        </div>

        <div class="component-grid u-63651383">
          ${compList.length ? compList.map((c) => {
            const disabled = !isAvulso && (c.finalizado || c.tetoEntrada <= 0);
            const selected = c.nome === state.selectedComponent && !disabled;
            const stockStatus = c.emEstoque < 0
              ? `<span class="u-94d79f07">${iconSvg('triangle-alert', 14)} Estoque: ${c.emEstoque}</span>`
              : `<span class="u-d58db676">Estoque: ${c.emEstoque}</span>`;
            return `
              <button type="button"
                class="component-button ${selected ? 'selected' : ''} u-d811da9f"
               
                data-est-comp="${esc(c.nome)}"
                ${disabled ? 'disabled' : ''}>
                <div class="u-9e9761dc">
                  <span class="component-name">${esc(c.nome)}${c.finalizado ? ' <span class="status-tag ok">Finalizado</span>' : ''}</span>
                  ${!isAvulso ? stockStatus : ''}
                </div>
                ${!isAvulso ? `
                  ${renderProgressBar(iconSvg('inbox', 14) + ' Estoque', c.entrado, c.meta, 'var(--byd-cyan)', `Falta: <strong>${c.faltaReceber}</strong>`)}
                  ${renderProgressBar(iconSvg('send', 14) + ' Saída Piso', c.enviado, c.meta, c.emEstoque < 0 ? 'var(--danger)' : 'var(--success)', `Falta sair: <strong>${c.faltaEnviar}</strong>`)}
                ` : `
                  <span class="component-target">Lançamento Avulso (Sem teto de lote)</span>
                `}
              </button>
            `;
          }).join('') : '<div class="empty-state"><strong class="empty-state-title">Nenhum lote selecionado</strong><p class="empty-state-text">Selecione um lote em aberto para listar os componentes.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="focus-stock-lot">Escolher lote</button></div>'}
        </div>
      </article>

      ${lotesHerdados.length ? `
        <article class="card">
          <div class="card-header u-642634d5">
            <h3 class="card-title">Finalizar material do turno anterior</h3>
            <span class="meta-badge">${lotesHerdados.length} lote(s) herdado(s)</span>
          </div>
          <p class="muted-small u-6ecbc86b">Só material herdado de outro turno: sai de cobrança e divergência e completa a saída até a meta, sem viagem fantasma e sem apagar dado. Reabrir desfaz.</p>
          <div class="stack">
            ${lotesHerdados.map((h) => h.componentes.map((c) => `
              <div class="trip-item u-21f78854">
                <div class="u-3f9f96c6">
                  <p class="trip-item-title">${esc(window.Util.rotuloLote(h.lot.Modelo_Base, h.lot.Nome_Lote))} (${esc(h.origem)}) · ${esc(c.nome)}${c.finalizado ? ' <span class="status-tag ok">Finalizado</span>' : ''}</p>
                  <p class="trip-item-meta">Falta enviar: <strong>${c.faltaEnviar}</strong> · Em estoque: <strong>${c.emEstoque}</strong> · Falta receber: <strong>${c.faltaReceber}</strong></p>
                </div>
                <button type="button" class="button ${c.finalizado ? 'button-ghost' : ''} u-6d567387" data-mat-acao="${c.finalizado ? 'reabrir' : 'finalizar'}" data-mat-model="${esc(h.lot.Modelo_Base)}" data-mat-lot="${esc(h.lot.Nome_Lote)}" data-mat-comp="${esc(c.nome)}" data-mat-origem="${esc(h.origem)}" data-mat-saldo="${c.faltaEnviar}" data-mat-estoque="${c.emEstoque}">${c.finalizado ? 'Reabrir material' : 'Finalizar material do turno anterior'}</button>
              </div>
            `).join('')).join('')}
          </div>
        </article>
      ` : ''}
      ${materiaisAnterioresFinalizados.length && canFinalizarMaterialAnterior() ? `
        <article class="card">
          <div class="card-header u-642634d5">
            <h3 class="card-title">Materiais do turno anterior finalizados</h3>
          </div>
          <div class="stack">
            ${materiaisAnterioresFinalizados.map((f) => `
              <div class="trip-item u-21f78854">
                <div class="u-3f9f96c6">
                  <p class="trip-item-title">${esc(window.Util.rotuloLote(f.modelo, f.nome))} · ${esc(f.componente)} <span class="status-tag ok">Finalizado</span></p>
                  <p class="trip-item-meta">Herdado do ${esc(f.turnoOrigem)} · saldo restante: <strong>${f.saldoRestante}</strong></p>
                </div>
                <button type="button" class="button button-ghost u-6d567387" data-mat-acao="reabrir" data-mat-model="${esc(f.modelo)}" data-mat-lot="${esc(f.nome)}" data-mat-comp="${esc(f.componente)}" data-mat-origem="${esc(f.turnoOrigem)}" data-mat-saldo="${f.saldoRestante}" data-mat-estoque="${f.emEstoque}">Reabrir material</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      <!-- PASSO 3: QUANTIDADE + ORIGEM -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">3. Quantidade Recebida &amp; Origem</h2>
        </div>

        <div class="quantity-bar u-6d567387">
          <button class="button quantity-arrow" type="button" data-est-step="-1">−</button>
          <input id="estQtyInput" class="control quantity-input" type="number" inputmode="numeric" min="0" step="1" value="${state.quantity}">
          <button class="button quantity-arrow" type="button" data-est-step="+1">＋</button>
        </div>

        <div class="u-eb83ec51">
          <button class="button step-btn u-5c658d32" type="button" data-est-step="+1">+1</button>
          <button class="button step-btn u-5c658d32" type="button" data-est-step="+5">+5</button>
          <button class="button step-btn u-5c658d32" type="button" data-est-step="+10">+10</button>
        </div>

        <button id="estCompleteBtn" class="button button-cyan u-5239dd9d" type="button" ${isAvulso || !currentCompMetrics || currentCompMetrics.tetoEntrada <= 0 ? 'disabled' : ''}>
          ${iconSvg('check', 16)} COMPLETAR FALTA (${isAvulso ? '—' : (currentCompMetrics?.tetoEntrada || 0)} paletes)
        </button>

        <label class="u-d11cf8d4">
          <span class="field-label">Origem / Doca / Nota (Opcional)</span>
          <input id="estOriginInput" class="control u-6d567387" type="text" maxlength="80" placeholder="Ex: Doca 02 / Caminhão / NF" value="${esc(state.origin)}">
        </label>

        <button id="estSubmitBtn" class="button button-success u-380cbc98" type="button" ${state.submitting || !state.selectedComponent || state.quantity <= 0 ? 'disabled' : ''}>
          ${state.submitting ? 'Gravando...' : iconSvg('check', 18) + ' Gravar Entrada no Estoque'}
        </button>
      </article>

      ${avulsoPool.length ? `
        <article class="card">
          <div class="card-header">
            <h3 class="card-title">${iconSvg('package', 18)} Pool Avulso — A Alocar (${avulsoPool.length})</h3>
          </div>
          <div class="stack u-8ced3aad">
            ${avulsoPool.map((a, idx) => `
              <div class="trip-item u-1f1bc2f9">
                <div class="u-3f9f96c6">
                  <p class="trip-item-title">${esc(a.Modelo_Base)} · ${esc(a.Componente)}</p>
                  <p class="trip-item-meta">Disponível p/ alocar: <strong>${a.Entrado_Total} paletes</strong></p>
                </div>
                <button type="button" class="button button-cyan u-6d567387" data-est-alloc="${idx}">Alocar em Lote</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      <!-- HISTÓRICO DE ENTRADAS DO DIA -->
      <article class="card">
        <div class="card-header u-642634d5">
          <h3 class="card-title">Histórico de Entradas (${esc(currentShift)} · Hoje)</h3>
          <span class="meta-badge">${todayEntries.filter((e) => e.Status === 'ATIVO').length} ativas</span>
        </div>
        <div class="stack u-8ced3aad">
          ${todayEntries.length ? todayEntries.map((e) => {
            const isVoid = String(e.Status).toUpperCase() === 'ESTORNADO';
            const isPending = Boolean(e._pendente);
            return `
              <div class="history-item">
                <div class="history-top u-642634d5">
                  <div class="u-bbf7159c">
                    <p class="history-name">${esc(e.Nome_Lote)} · ${esc(e.Componente)}</p>
                    <p class="history-sub">${esc(e.Hora_Ref)} · ${esc(e.Estoquista)} (${esc(e.Turno)})${e.Origem ? ` · Origem: ${esc(e.Origem)}` : ''}</p>
                    ${isVoid ? `<p class="history-sub u-abdc25d3">${esc(e.Observacao_Auditoria || e.Motivo_Estorno)}</p>` : ''}
                  </div>
                  <div class="u-f6e3d7fe">
                    <div class="history-qty">+${e.Qtd_Recebida}</div>
                    <span class="status-tag ${isVoid ? 'void' : 'ok'}">${isPending ? 'PENDENTE (OFFLINE)' : (isVoid ? 'ESTORNADO' : 'ATIVO')}</span>
                  </div>
                </div>
                ${!isVoid && !isPending ? `
                  <div class="history-actions">
                    <button type="button" class="button button-danger u-6d567387" data-est-void="${esc(e.ID_Entrada)}">Estornar Entrada</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('') : `<div class="empty-state"><strong class="empty-state-title">Sem entradas hoje</strong><p class="empty-state-text">Nenhuma entrada de estoque registrada hoje para ${esc(currentShift)}.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="focus-stock-lot">Registrar entrada</button></div>`}
        </div>
      </article>
    `;

    // Bind de eventos locais
    container.querySelectorAll('[data-est-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.getAttribute('data-est-mode');
        state.quantity = 0;
        render();
      });
    });

    container.querySelectorAll('[data-est-fix-div]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const div = divergences[Number(btn.getAttribute('data-est-fix-div'))];
        if (!div) return;
        state.mode = 'LOTE';
        state.selectedLotKey = buildLotKey(div);
        state.selectedComponent = div.Componente;
        state.quantity = Number(div.Falta_Lancar_Entrada) || 0;
        state.origin = 'Acerto divergência piso';
        render();
        const formCard = document.getElementById('estEntryFormCard');
        if (formCard) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    const newBatchBtn = document.getElementById('estNewBatchBtn');
    if (newBatchBtn) {
      newBatchBtn.addEventListener('click', () => {
        const legacyBtn = document.getElementById('newBatchButton');
        if (legacyBtn) legacyBtn.click();
      });
    }

    const lotSel = document.getElementById('estLotSelect');
    if (lotSel) {
      lotSel.addEventListener('change', () => {
        state.selectedLotKey = lotSel.value;
        state.quantity = 0;
        render();
      });
    }

    const avulsoModelSel = document.getElementById('estAvulsoModelSelect');
    if (avulsoModelSel) {
      avulsoModelSel.addEventListener('change', () => {
        state.selectedModel = avulsoModelSel.value;
        state.quantity = 0;
        render();
      });
    }

    container.querySelectorAll('[data-est-comp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedComponent = btn.getAttribute('data-est-comp');
        state.quantity = 0;
        render();
      });
    });

    const clampQty = (val) => {
      const n = Math.max(0, Math.trunc(Number(val) || 0));
      return isAvulso ? n : Math.min(n, maxAllowed);
    };

    container.querySelectorAll('[data-est-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.getAttribute('data-est-step')) || 0;
        state.quantity = clampQty(state.quantity + delta);
        render();
      });
    });

    const qtyInput = document.getElementById('estQtyInput');
    if (qtyInput) {
      qtyInput.addEventListener('input', () => {
        state.quantity = clampQty(qtyInput.value);
        const submitBtn = document.getElementById('estSubmitBtn');
        if (submitBtn) submitBtn.disabled = state.submitting || !state.selectedComponent || state.quantity <= 0;
      });
      qtyInput.addEventListener('change', () => render());
    }

    const completeBtn = document.getElementById('estCompleteBtn');
    if (completeBtn && currentCompMetrics) {
      completeBtn.addEventListener('click', () => {
        state.quantity = Math.max(0, currentCompMetrics.tetoEntrada);
        render();
      });
    }

    const originInput = document.getElementById('estOriginInput');
    if (originInput) {
      originInput.addEventListener('input', () => {
        state.origin = originInput.value;
      });
    }

    const submitBtn = document.getElementById('estSubmitBtn');
    if (submitBtn) {
      submitBtn.addEventListener('click', handleSaveEntry);
    }

    container.querySelectorAll('[data-est-void]').forEach((btn) => {
      btn.addEventListener('click', () => handleVoidEntry(btn.getAttribute('data-est-void')));
    });

    container.querySelectorAll('[data-mat-acao]').forEach((btn) => {
      btn.addEventListener('click', () => handleFinalizarMaterialAnterior(btn));
    });

    container.querySelectorAll('[data-est-alloc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-est-alloc'));
        if (avulsoPool[idx]) handleAllocateAvulso(avulsoPool[idx]);
      });
    });
  }

  function init(session, snapshot) {
    state.session = session || (typeof DB !== 'undefined' ? DB.getSession() : null);
    state.snapshot = snapshot || null;
    render();
  }

  return {
    init,
    render,
    // Botão único de passagem (Cockpit, só liderança)
    getClosingData,
    generateHandoverForClosing,
    getPendingHandoverForShift,
    confirmReceiptById,
    canConfirmHandover,
    closingOperationalDate,
    saturdayOverlap,
    buildHandoverTextFromRecord,
    logoutToPin: returnToInitialScreen
  };
})();