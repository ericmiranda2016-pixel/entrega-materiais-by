window.Estoque = (() => {
  'use strict';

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

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function operationalDateStr(date = new Date()) {
    const d = new Date(date.getTime());
    if (d.getHours() < 9) {
      d.setDate(d.getDate() - 1);
    }
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function notify(msg, isError = false) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.borderColor = isError ? 'var(--danger)' : 'var(--byd-cyan)';
    toast.classList.add('visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('visible'), 3600);
  }

  function getActiveShift() {
    if (!state.session) return 'Turno B';
    const sel = document.getElementById('generalShiftSelect');
    if (state.session.Perfil === 'ADMIN_GERAL' && sel && sel.value && sel.value !== 'Geral') {
      return sel.value;
    }
    if (state.session.Turno && state.session.Turno !== 'Geral' && state.session.Turno !== 'TODOS') {
      return state.session.Turno;
    }
    return state.session.Turno_Vinculado && state.session.Turno_Vinculado !== 'TODOS'
      ? state.session.Turno_Vinculado
      : 'Turno B';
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

  function buildLotKey(lot) {
    return `${String(lot.Modelo_Base || '').trim().toUpperCase()}||${String(lot.Nome_Lote || '').trim()}`;
  }

  function findSaldo(modelo, lote, componente) {
    const m = String(modelo || '').trim().toUpperCase();
    const l = String(lote || '').trim().toLocaleLowerCase('pt-BR');
    const c = String(componente || '').trim().toLocaleLowerCase('pt-BR');
    return getSaldos().find(
      (s) =>
        String(s.Modelo_Base || '').trim().toUpperCase() === m &&
        String(s.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR') === l &&
        String(s.Componente || '').trim().toLocaleLowerCase('pt-BR') === c
    ) || null;
  }

  function findSentToFloor(modelo, lote, componente) {
    const m = String(modelo || '').trim().toUpperCase();
    const l = String(lote || '').trim().toLocaleLowerCase('pt-BR');
    const c = String(componente || '').trim().toLocaleLowerCase('pt-BR');

    const saldo = findSaldo(modelo, lote, componente);
    const fromSaldo = saldo ? (Number(saldo.Enviado_Total) || 0) : 0;

    const prog = getProgressLots().find(
      (p) =>
        String(p.Modelo_Base || '').trim().toUpperCase() === m &&
        String(p.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR') === l
    );
    const progItem = prog && Array.isArray(prog.Itens)
      ? prog.Itens.find((it) => String(it.Componente || '').trim().toLocaleLowerCase('pt-BR') === c)
      : null;
    const fromProg = progItem ? (Number(progItem.Enviado) || 0) : 0;

    const fromRecords = getRecords().reduce((sum, r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return sum;
      if (String(r.Modelo_Base || '').trim().toUpperCase() !== m) return sum;
      if (String(r.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR') !== l) return sum;
      if (String(r.Componente || '').trim().toLocaleLowerCase('pt-BR') !== c) return sum;
      return sum + (Number(r.Qtd_Enviada) || 0);
    }, 0);

    return Math.max(fromSaldo, fromProg, fromRecords);
  }

  function getComponentMetrics(modelo, lote, compCatalog) {
    const saldo = findSaldo(modelo, lote, compCatalog.Nome);
    const meta = Number(compCatalog.Meta) || 0;
    const entrado = Number(saldo?.Entrado_Total) || 0;
    const enviado = findSentToFloor(modelo, lote, compCatalog.Nome);
    const emEstoque = entrado - enviado;
    const faltaReceber = Math.max(0, meta - entrado);
    const faltaEnviar = Math.max(0, meta - enviado);
    return {
      nome: compCatalog.Nome,
      meta,
      entrado,
      enviado,
      emEstoque,
      faltaReceber,
      faltaEnviar
    };
  }

  function isLotFinished(lot) {
    const models = getModels();
    const modelObj = models.find(
      (m) => String(m.Modelo_Base || '').trim().toUpperCase() === String(lot.Modelo_Base || '').trim().toUpperCase()
    );
    if (!modelObj || !Array.isArray(modelObj.Componentes) || !modelObj.Componentes.length) {
      const prog = getProgressLots().find(
        (p) =>
          String(p.Modelo_Base || '').trim().toUpperCase() === String(lot.Modelo_Base || '').trim().toUpperCase() &&
          String(p.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR') === String(lot.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')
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
      totalEntrado += m.entrado;
      totalEnviado += m.enviado;
      if (m.emEstoque < 0) hasNegativeStock = true;
    });

    if (totalMeta <= 0) return false;
    // Só sai da lista quando toda a meta já saiu ao piso E toda a entrada foi registrada (sem furo negativo)
    return totalEnviado >= totalMeta && totalEntrado >= totalMeta && !hasNegativeStock;
  }

  function getActiveLots() {
    const all = Array.isArray(state.snapshot?.Cadastro_Lista_Lotes) ? state.snapshot.Cadastro_Lista_Lotes : [];
    return all.filter(
      (l) => String(l.Ativo || 'SIM').toUpperCase() === 'SIM' && !isLotFinished(l)
    );
  }

  function getSelectedLotObj() {
    const lots = getActiveLots();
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
      const model = models.find(
        (m) => String(m.Modelo_Base || '').toUpperCase() === String(lot.Modelo_Base || '').toUpperCase()
      );
      if (!model) return;
      (model.Componentes || []).forEach((comp) => {
        const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, comp);
        const key = `${String(lot.Modelo_Base).toUpperCase()}|${String(lot.Nome_Lote).toLocaleLowerCase('pt-BR')}|${String(comp.Nome).toLocaleLowerCase('pt-BR')}`;
        seen.add(key);
        if (m.emEstoque < 0) {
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

    getSaldos().forEach((s) => {
      if (String(s.Nome_Lote || '').toUpperCase() === 'AVULSO') return;
      const key = `${String(s.Modelo_Base || '').toUpperCase()}|${String(s.Nome_Lote || '').toLocaleLowerCase('pt-BR')}|${String(s.Componente || '').toLocaleLowerCase('pt-BR')}`;
      if (seen.has(key)) return;
      const entrado = Number(s.Entrado_Total) || 0;
      const enviado = Number(s.Enviado_Total) || 0;
      const emEstoque = entrado - enviado;
      if (emEstoque < 0) {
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

  function getAvulsoPool() {
    return getSaldos().filter(
      (s) => String(s.Nome_Lote || '').toUpperCase() === 'AVULSO' && Number(s.Entrado_Total) > 0
    );
  }

  function getHandoverSummary() {
    const controls = Array.isArray(state.snapshot?.Controle_Turnos) ? state.snapshot.Controle_Turnos : [];
    const closedTurns = controls.filter((c) => String(c.Status || '').toUpperCase() === 'ENCERRADO');
    if (!closedTurns.length) return [];

    const latestClosed = closedTurns
      .slice()
      .sort((a, b) => String(b.Atualizado_Em || '').localeCompare(String(a.Atualizado_Em || '')))[0];

    const lots = getActiveLots();
    const models = getModels();
    const items = [];

    lots.forEach((lot) => {
      const model = models.find((m) => String(m.Modelo_Base).toUpperCase() === String(lot.Modelo_Base).toUpperCase());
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
        saldoConcluir += Math.max(0, m.meta - m.enviado);
        faltaReceber += m.faltaReceber;
      });

      if (enviado > 0 && saldoConcluir > 0) {
        let veredito = 'AINDA RECEBE';
        let badgeClass = 'status-tag';
        if (emEstoque < 0) {
          veredito = 'DIVERGÊNCIA ENTRADA';
          badgeClass = 'status-tag void';
        } else if (faltaReceber === 0 && emEstoque >= saldoConcluir) {
          veredito = 'SÓ FALTA SAIR';
          badgeClass = 'status-tag ok';
        } else if (faltaReceber === 0 && emEstoque < saldoConcluir) {
          veredito = 'VAI FALTAR';
          badgeClass = 'status-tag void';
        }
        items.push({
          turnoOrigem: latestClosed.Turno,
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
      }
    });

    return items;
  }

  async function refreshFromBackend() {
    if (typeof DB !== 'undefined' && typeof DB.sincronizarLeitura === 'function') {
      state.snapshot = await DB.sincronizarLeitura();
      render();
      if (typeof window.renderAll === 'function') {
        try { window.renderAll(); } catch (_) {}
      }
    }
  }

  async function handleSaveEntry() {
    if (state.submitting) return;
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
    if (qtd <= 0) {
      notify('Informe uma quantidade maior que zero.', true);
      return;
    }

    const now = new Date();
    const payload = {
      action: 'registrar_entrada',
      ID_Entrada: `EN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      DataHora: now.toISOString(),
      Data_Ref: operationalDateStr(now),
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

    state.submitting = true;
    render();

    try {
      const res = await DB.sendOrQueue(payload);
      const saldoAtual = res?.saldo ? Number(res.saldo.Em_Estoque) : null;
      const msgExtra = saldoAtual !== null ? ` Saldo físico agora: ${saldoAtual}.` : '';
      notify(`Entrada registrada: ${nomeLote} · ${componente} +${qtd} paletes.${msgExtra}`);
      state.quantity = 0;
      state.origin = '';
      await refreshFromBackend();
    } catch (err) {
      notify(err.message || 'Falha ao gravar entrada.', true);
      if (err.code === 'NETWORK_ERROR') {
        state.quantity = 0;
        state.origin = '';
      }
    } finally {
      state.submitting = false;
      render();
    }
  }

  async function handleVoidEntry(idEntrada) {
    const motivo = window.prompt('Informe o motivo obrigatório do estorno desta entrada:');
    if (motivo === null) return;
    if (!String(motivo).trim()) {
      notify('O motivo do estorno é obrigatório.', true);
      return;
    }

    try {
      await DB.sendOrQueue({
        action: 'estornar_entrada',
        ID_Entrada: idEntrada,
        Motivo_Estorno: String(motivo).trim()
      });
      notify('Entrada estornada e saldo recalculado.');
      await refreshFromBackend();
    } catch (err) {
      notify(err.message || 'Não foi possível estornar a entrada.', true);
    }
  }

  async function handleAllocateAvulso(avulsoItem) {
    const lots = getActiveLots().filter(
      (l) => String(l.Modelo_Base || '').toUpperCase() === String(avulsoItem.Modelo_Base || '').toUpperCase()
    );
    if (!lots.length) {
      notify(`Nenhum lote ativo encontrado para o modelo ${avulsoItem.Modelo_Base}. Crie o lote primeiro.`, true);
      return;
    }

    const lotNames = lots.map((l) => l.Nome_Lote).join(', ');
    const chosenLotName = window.prompt(
      `Alocar ${avulsoItem.Componente} (${avulsoItem.Modelo_Base} · ${avulsoItem.Entrado_Total} paletes disponíveis no AVULSO).\n\nDigite o nome exato do lote destino:\n(${lotNames})`,
      lots[0].Nome_Lote
    );
    if (!chosenLotName) return;

    const targetLot = lots.find(
      (l) => l.Nome_Lote.toLocaleLowerCase('pt-BR') === chosenLotName.trim().toLocaleLowerCase('pt-BR')
    );
    if (!targetLot) {
      notify('Lote não encontrado entre os lotes ativos deste modelo.', true);
      return;
    }

    const qtdStr = window.prompt(
      `Quantidade de paletes para alocar no lote ${targetLot.Nome_Lote} (máx: ${avulsoItem.Entrado_Total}):`,
      String(avulsoItem.Entrado_Total)
    );
    if (!qtdStr) return;
    const qtdAlocar = Math.trunc(Number(qtdStr) || 0);
    if (qtdAlocar <= 0 || qtdAlocar > Number(avulsoItem.Entrado_Total)) {
      notify('Quantidade inválida para alocação.', true);
      return;
    }

    const activeAvulsoEntries = getEntradas().filter(
      (e) =>
        String(e.Status).toUpperCase() === 'ATIVO' &&
        String(e.Nome_Lote).toUpperCase() === 'AVULSO' &&
        String(e.Modelo_Base).toUpperCase() === String(avulsoItem.Modelo_Base).toUpperCase() &&
        String(e.Componente).toLocaleLowerCase('pt-BR') === String(avulsoItem.Componente).toLocaleLowerCase('pt-BR')
    );

    if (!activeAvulsoEntries.length) {
      notify('Nenhuma entrada avulsa ativa localizada para estorno.', true);
      return;
    }

    try {
      const targetEntry = activeAvulsoEntries[0];
      const now = new Date();

      await DB.sendOrQueue({
        action: 'estornar_entrada',
        ID_Entrada: targetEntry.ID_Entrada,
        Motivo_Estorno: `Alocado para o lote ${targetLot.Nome_Lote} (${qtdAlocar} paletes)`
      });

      await DB.sendOrQueue({
        action: 'registrar_entrada',
        ID_Entrada: `EN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        DataHora: now.toISOString(),
        Data_Ref: operationalDateStr(now),
        Hora_Ref: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
        Estoquista: state.session?.Nome || '',
        Matricula_Estoquista: state.session?.Matricula || '',
        Turno: getActiveShift(),
        Nome_Lote: targetLot.Nome_Lote,
        Modelo_Base: targetLot.Modelo_Base,
        Componente: avulsoItem.Componente,
        Qtd_Recebida: qtdAlocar,
        Origem: `Alocado do AVULSO (${targetEntry.ID_Entrada})`
      });

      const sobra = Number(targetEntry.Qtd_Recebida) - qtdAlocar;
      if (sobra > 0) {
        await DB.sendOrQueue({
          action: 'registrar_entrada',
          ID_Entrada: `EN-${Date.now() + 1}-${Math.floor(Math.random() * 900 + 100)}`,
          DataHora: now.toISOString(),
          Data_Ref: operationalDateStr(now),
          Hora_Ref: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
          Estoquista: state.session?.Nome || '',
          Matricula_Estoquista: state.session?.Matricula || '',
          Turno: getActiveShift(),
          Nome_Lote: 'AVULSO',
          Modelo_Base: targetLot.Modelo_Base,
          Componente: avulsoItem.Componente,
          Qtd_Recebida: sobra,
          Origem: `Saldo remanescente de ${targetEntry.ID_Entrada}`
        });
      }

      notify(`Alocado: ${qtdAlocar} paletes transferidos para ${targetLot.Nome_Lote}!`);
      await refreshFromBackend();
    } catch (err) {
      notify(err.message || 'Erro ao alocar entrada avulsa.', true);
    }
  }

  function renderProgressBar(label, current, meta, barColor, rightHint = '') {
    const pct = meta > 0 ? Math.min(100, Math.round((current / meta) * 100)) : 0;
    return `
      <div style="margin-top: 6px; width: 100%; min-width: 0;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:0.76rem; color:var(--text-secondary); flex-wrap:wrap;">
          <span>${label}: <strong>${current}/${meta}</strong> (${pct}%)</span>
          ${rightHint ? `<span>${rightHint}</span>` : ''}
        </div>
        <div class="pending-track" style="margin-top:4px; height:7px;">
          <span style="width:${pct}%; background:${barColor}; display:block; height:100%; border-radius:999px;"></span>
        </div>
      </div>
    `;
  }

  function render() {
    const container = document.getElementById('estoqueContainer');
    if (!container) return;

    const lots = getActiveLots();
    const models = getModels();
    const isAvulso = state.mode === 'AVULSO';
    const selectedLot = isAvulso ? null : getSelectedLotObj();

    if (isAvulso && !state.selectedModel && models.length) {
      state.selectedModel = models[0].Modelo_Base;
    }

    const activeModelName = isAvulso ? state.selectedModel : (selectedLot?.Modelo_Base || '');
    const activeModelObj = models.find(
      (m) => String(m.Modelo_Base || '').toUpperCase() === String(activeModelName).toUpperCase()
    ) || null;

    const compList = (activeModelObj?.Componentes || []).map((c) =>
      isAvulso
        ? { nome: c.Nome, meta: 0, entrado: 0, enviado: 0, emEstoque: 0, faltaReceber: 9999, faltaEnviar: 0 }
        : getComponentMetrics(activeModelName, selectedLot?.Nome_Lote || '', c)
    );

    const validSelected = compList.find(
      (c) => c.nome === state.selectedComponent && (isAvulso || c.faltaReceber > 0)
    );
    if (!validSelected) {
      const firstAvailable = compList.find((c) => isAvulso || c.faltaReceber > 0);
      state.selectedComponent = firstAvailable ? firstAvailable.nome : '';
    }

    const currentCompMetrics = compList.find((c) => c.nome === state.selectedComponent) || null;
    const maxAllowed = isAvulso ? 9999 : (currentCompMetrics ? currentCompMetrics.faltaReceber : 0);
    if (!isAvulso && state.quantity > maxAllowed) {
      state.quantity = maxAllowed;
    }

    const divergences = getDivergences();
    const avulsoPool = getAvulsoPool();
    const handoverLots = getHandoverSummary();
    const todayStr = operationalDateStr();
    const currentShift = getActiveShift();
    const todayEntries = getEntradas().filter((e) => e.Data_Ref === todayStr);

    let totalEmEstoquePatio = 0;
    let totalFaltaReceber = 0;
    lots.forEach((lot) => {
      const model = models.find(
        (m) => String(m.Modelo_Base || '').toUpperCase() === String(lot.Modelo_Base || '').toUpperCase()
      );
      if (!model) return;
      (model.Componentes || []).forEach((comp) => {
        const m = getComponentMetrics(lot.Modelo_Base, lot.Nome_Lote, comp);
        totalEmEstoquePatio += m.emEstoque;
        totalFaltaReceber += m.faltaReceber;
      });
    });

    // Totais consolidados do lote selecionado para barra geral do lote
    const lotTotals = !isAvulso && compList.length
      ? compList.reduce((acc, c) => ({
          meta: acc.meta + c.meta,
          entrado: acc.entrado + c.entrado,
          enviado: acc.enviado + c.enviado,
          emEstoque: acc.emEstoque + c.emEstoque
        }), { meta: 0, entrado: 0, enviado: 0, emEstoque: 0 })
      : null;

    container.innerHTML = `
      <!-- RESUMO RÁPIDO DO PÁTIO -->
      <div class="kpi-grid" style="grid-template-columns: repeat(2, minmax(0, 1fr));">
        <div class="kpi-card" style="min-width:0;">
          <div class="kpi-label">Saldo Físico Pátio</div>
          <div class="kpi-value" style="${totalEmEstoquePatio < 0 ? 'color:var(--danger-text)' : ''}">${totalEmEstoquePatio}</div>
          <div class="kpi-sub">Entrado − Enviado</div>
        </div>
        <div class="kpi-card" style="min-width:0;">
          <div class="kpi-label">Falta Receber</div>
          <div class="kpi-value">${totalFaltaReceber}</div>
          <div class="kpi-sub">Saldo p/ fechar metas</div>
        </div>
      </div>

      ${divergences.length ? `
        <article class="card" style="border-color: var(--danger); background: var(--danger-soft);">
          <div class="card-header" style="flex-wrap:wrap; gap:8px;">
            <h3 class="card-title" style="color: var(--danger-text);">🚨 Divergências: Piso sem Entrada (${divergences.length})</h3>
          </div>
          <p class="muted-small" style="color: var(--text-secondary); margin-bottom: 8px;">
            O operador já enviou material ao piso acima do registrado no estoque. Registre a entrada faltante:
          </p>
          <div class="stack">
            ${divergences.map((d, idx) => `
              <div class="trip-item" style="border-color: rgba(220,38,38,0.45); flex-direction: column; align-items: stretch; gap: 8px;">
                <div style="min-width:0;">
                  <p class="trip-item-title">${esc(d.Nome_Lote)} (${esc(d.Modelo_Base)}) · ${esc(d.Componente)}</p>
                  <p class="trip-item-meta">Saiu ao piso: <strong>${d.Enviado_Total}</strong> · No estoque: <strong>${d.Entrado_Total}</strong> · <strong style="color:var(--danger-text)">Furo: ${d.Em_Estoque}</strong></p>
                </div>
                <button type="button" class="button button-cyan" style="width:100%;" data-est-fix-div="${idx}">＋ Lançar Entrada Faltante (${d.Falta_Lancar_Entrada} paletes)</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      ${handoverLots.length ? `
        <article class="card">
          <div class="card-header" style="flex-wrap:wrap; gap:8px;">
            <h3 class="card-title">🔄 Passagem de Turno</h3>
            <span class="meta-badge">${esc(handoverLots[0].turnoOrigem)}</span>
          </div>
          <div class="stack" style="margin-top: 10px;">
            ${handoverLots.map((h) => `
              <div class="trip-item" style="flex-wrap:wrap; gap:8px;">
                <div style="flex:1; min-width:0;">
                  <p class="trip-item-title">${esc(h.lote)} <small style="color:var(--muted)">(${esc(h.modelo)})</small></p>
                  <p class="trip-item-meta">Estoque: <strong>${h.emEstoque}</strong> · Falta sair: <strong>${h.saldoConcluir}</strong> · Falta receber: <strong>${h.faltaReceber}</strong></p>
                </div>
                <span class="${h.badgeClass}">${esc(h.veredito)}</span>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      <!-- PASSO 1: LOTE OU AVULSO -->
      <article class="card" id="estEntryFormCard">
        <div class="card-header" style="flex-direction: column; align-items: stretch; gap: 10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <h2 class="card-title" style="margin:0;">1. Lote de Recebimento</h2>
            <button type="button" class="button button-cyan" id="estNewBatchBtn" style="padding: 8px 12px; min-height: 38px;">＋ Novo Lote</button>
          </div>
          <div style="display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; width: 100%;">
            <button type="button" class="button ${!isAvulso ? 'button-primary' : 'button-ghost'}" style="width:100%; min-width:0; padding:10px 8px;" data-est-mode="LOTE">Por Lote</button>
            <button type="button" class="button ${isAvulso ? 'button-cyan' : 'button-ghost'}" style="width:100%; min-width:0; padding:10px 8px;" data-est-mode="AVULSO">Avulso</button>
          </div>
        </div>

        ${!isAvulso ? `
          <div style="margin-top: 10px;">
            <select id="estLotSelect" class="control" style="width:100%;">
              ${lots.length
                ? lots.map((l) => `<option value="${esc(buildLotKey(l))}" ${buildLotKey(l) === state.selectedLotKey ? 'selected' : ''}>${esc(l.Nome_Lote)} (${esc(l.Modelo_Base)})</option>`).join('')
                : '<option value="">Nenhum lote em aberto — clique em + Novo Lote</option>'}
            </select>
            ${selectedLot && lotTotals ? `
              <div class="meta-row" style="flex-wrap:wrap;">
                <span class="meta-badge">Modelo: <strong>${esc(selectedLot.Modelo_Base)}</strong></span>
                <span class="meta-badge">Saldo Físico: <strong style="color:${lotTotals.emEstoque < 0 ? 'var(--danger-text)' : 'var(--success-text)'}">${lotTotals.emEstoque}</strong></span>
              </div>
              <div style="margin-top:8px; padding:10px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid var(--border);">
                ${renderProgressBar('📥 Entrada no Estoque', lotTotals.entrado, lotTotals.meta, 'var(--byd-cyan)')}
                ${renderProgressBar('📤 Saída ao Piso', lotTotals.enviado, lotTotals.meta, lotTotals.emEstoque < 0 ? 'var(--danger)' : 'var(--success)')}
              </div>
            ` : ''}
          </div>
        ` : `
          <div style="margin-top: 10px;">
            <p class="muted-small" style="margin-bottom: 8px;">Entrada sem lote cai no pool <strong>AVULSO</strong> para alocação posterior.</p>
            <select id="estAvulsoModelSelect" class="control" style="width:100%;">
              ${models.map((m) => `<option value="${esc(m.Modelo_Base)}" ${m.Modelo_Base === state.selectedModel ? 'selected' : ''}>Modelo ${esc(m.Modelo_Base)}</option>`).join('')}
            </select>
          </div>
        `}
      </article>

      <!-- PASSO 2: COMPONENTE + PROGRESSO INDIVIDUAL -->
      <article class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:8px;">
          <h2 class="card-title">2. Material / Componente</h2>
          <span class="meta-badge">${esc(activeModelName || 'SEM MODELO')}</span>
        </div>

        <div class="component-grid" style="grid-template-columns: 1fr;">
          ${compList.length ? compList.map((c) => {
            const disabled = !isAvulso && c.faltaReceber <= 0;
            const selected = c.nome === state.selectedComponent && !disabled;
            const stockStatus = c.emEstoque < 0
              ? `<span style="color:var(--danger-text); font-weight:700;">⚠️ Estoque: ${c.emEstoque}</span>`
              : `<span style="color:var(--success-text); font-weight:700;">Estoque: ${c.emEstoque}</span>`;
            return `
              <button type="button"
                class="component-button ${selected ? 'selected' : ''}"
                style="text-align:left; width:100%; min-width:0;"
                data-est-comp="${esc(c.nome)}"
                ${disabled ? 'disabled' : ''}>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; width:100%; flex-wrap:wrap;">
                  <span class="component-name">${esc(c.nome)}</span>
                  ${!isAvulso ? stockStatus : ''}
                </div>
                ${!isAvulso ? `
                  ${renderProgressBar('📥 Estoque', c.entrado, c.meta, 'var(--byd-cyan)', `Falta: <strong>${c.faltaReceber}</strong>`)}
                  ${renderProgressBar('📤 Saída Piso', c.enviado, c.meta, c.emEstoque < 0 ? 'var(--danger)' : 'var(--success)', `Falta sair: <strong>${c.faltaEnviar}</strong>`)}
                ` : `
                  <span class="component-target">Lançamento Avulso (Sem teto de lote)</span>
                `}
              </button>
            `;
          }).join('') : '<div class="empty-state">Selecione um lote em aberto para listar os componentes.</div>'}
        </div>
      </article>

      <!-- PASSO 3: QUANTIDADE + ORIGEM -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">3. Quantidade Recebida &amp; Origem</h2>
        </div>

        <div class="quantity-bar" style="width:100%;">
          <button class="button quantity-arrow" type="button" data-est-step="-1">−</button>
          <input id="estQtyInput" class="control quantity-input" type="number" inputmode="numeric" min="0" step="1" value="${state.quantity}">
          <button class="button quantity-arrow" type="button" data-est-step="+1">＋</button>
        </div>

        <div style="display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 10px; width: 100%;">
          <button class="button step-btn" type="button" style="width:100%; min-width:0;" data-est-step="+1">+1</button>
          <button class="button step-btn" type="button" style="width:100%; min-width:0;" data-est-step="+5">+5</button>
          <button class="button step-btn" type="button" style="width:100%; min-width:0;" data-est-step="+10">+10</button>
        </div>

        <button id="estCompleteBtn" class="button button-cyan" type="button" style="width:100%; margin-top: 8px;" ${isAvulso || !currentCompMetrics || currentCompMetrics.faltaReceber <= 0 ? 'disabled' : ''}>
          ✓ COMPLETAR FALTA (${isAvulso ? '—' : (currentCompMetrics?.faltaReceber || 0)} paletes)
        </button>

        <label style="margin-top: 12px; display: block;">
          <span class="field-label">Origem / Doca / Nota (Opcional)</span>
          <input id="estOriginInput" class="control" style="width:100%;" type="text" maxlength="80" placeholder="Ex: Doca 02 / Caminhão / NF" value="${esc(state.origin)}">
        </label>

        <button id="estSubmitBtn" class="button button-success" type="button" style="width: 100%; margin-top: 14px;" ${state.submitting || !state.selectedComponent || state.quantity <= 0 ? 'disabled' : ''}>
          ${state.submitting ? 'Gravando...' : '✓ Gravar Entrada no Estoque'}
        </button>
      </article>

      ${avulsoPool.length ? `
        <article class="card">
          <div class="card-header">
            <h3 class="card-title">📦 Pool Avulso — A Alocar (${avulsoPool.length})</h3>
          </div>
          <div class="stack" style="margin-top: 10px;">
            ${avulsoPool.map((a, idx) => `
              <div class="trip-item" style="flex-direction: column; align-items: stretch; gap: 8px;">
                <div style="min-width:0;">
                  <p class="trip-item-title">${esc(a.Modelo_Base)} · ${esc(a.Componente)}</p>
                  <p class="trip-item-meta">Disponível p/ alocar: <strong>${a.Entrado_Total} paletes</strong></p>
                </div>
                <button type="button" class="button button-cyan" style="width:100%;" data-est-alloc="${idx}">Alocar em Lote</button>
              </div>
            `).join('')}
          </div>
        </article>
      ` : ''}

      <!-- HISTÓRICO DE ENTRADAS DO DIA -->
      <article class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:8px;">
          <h3 class="card-title">Histórico de Entradas (${esc(currentShift)} · Hoje)</h3>
          <span class="meta-badge">${todayEntries.filter((e) => e.Status === 'ATIVO').length} ativas</span>
        </div>
        <div class="stack" style="margin-top: 10px;">
          ${todayEntries.length ? todayEntries.map((e) => {
            const isVoid = String(e.Status).toUpperCase() === 'ESTORNADO';
            return `
              <div class="history-item">
                <div class="history-top" style="flex-wrap:wrap; gap:8px;">
                  <div style="flex:1; min-width:0;">
                    <p class="history-name">${esc(e.Nome_Lote)} · ${esc(e.Componente)}</p>
                    <p class="history-sub">${esc(e.Hora_Ref)} · ${esc(e.Estoquista)} (${esc(e.Turno)})${e.Origem ? ` · Origem: ${esc(e.Origem)}` : ''}</p>
                    ${isVoid ? `<p class="history-sub" style="color:var(--danger-text)">${esc(e.Observacao_Auditoria || e.Motivo_Estorno)}</p>` : ''}
                  </div>
                  <div style="text-align:right">
                    <div class="history-qty">+${e.Qtd_Recebida}</div>
                    <span class="status-tag ${isVoid ? 'void' : 'ok'}">${isVoid ? 'ESTORNADO' : 'ATIVO'}</span>
                  </div>
                </div>
                ${!isVoid ? `
                  <div class="history-actions">
                    <button type="button" class="button button-danger" style="width:100%;" data-est-void="${esc(e.ID_Entrada)}">Estornar Entrada</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('') : '<div class="empty-state">Nenhuma entrada de estoque registrada hoje.</div>'}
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
        state.selectedLotKey = `${String(div.Modelo_Base || '').trim().toUpperCase()}||${String(div.Nome_Lote || '').trim()}`;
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
        state.quantity = Math.max(0, currentCompMetrics.faltaReceber);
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

  return { init, render };
})();