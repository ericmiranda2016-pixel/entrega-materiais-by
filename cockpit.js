/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
const Cockpit = (() => {
  'use strict';
  const iconSvg = window.iconSvg;

  const SINGLE_SHIFT_PROFILES = window.Util.SINGLE_SHIFT_PROFILES;

  const DEFAULT_MODELS = window.Util.DEFAULT_CATALOG;

  const COMPONENT_ZH = {
    'aramados baixos': '低矮网箱',
    'aramados altos': '高款网箱',
    'aramados altos e baixos': '高低网箱',
    'aramados de caixas': '箱式网架',
    'caixarias': '木箱/纸箱料',
    'escapamentos': '排气管',
    'barcas': '料架/船型架',
    'motores / eixos': '发动机/车桥',
    'jantes': '轮毂'
  };

  // Relatório em HD 2x (Eric 14/12/2026): largura lógica de 1240px
  // vira 2480px no PNG compartilhado, com o mesmo layout. 2x é o
  // ponto certo no celular: nítido no WhatsApp e no zoom, sem o peso
  // de memória/arquivo de escalas maiores.
  const HD_SCALE = 2;

  let latestRecords = [];
  let latestContext = {};
  let eventsBound = false;
  // A1: estado do padrão automático da data do cockpit.
  // lastAutoDateShift = turno usado na última aplicação automática;
  // dateManuallySet = usuário trocou a data na mão (nunca sobrescrever).
  let lastAutoDateShift = null;
  let lastAutoDateValue = '';
  let dateManuallySet = false;
  // Botão único de passagem (11/12/2026): estado do painel de fechamento.
  const closingState = { open: false, busy: false, note: '', done: null };
  let conferenciaCardAberta = false;
  const pendenciasViagensMap = new Map();
  let confirmarSemCicloBusy = false;
  let lastGeneratedPng = {
    dataUrl: '',
    filename: 'cockpit-byd.png',
    shiftDisplay: '',
    mode: 'general', // 'general' | 'pending' | 'recebimento'
    theme: 'dark'
  };

  const el = (id) => document.getElementById(id);
  const escapeHtml = window.Util.escapeHtml;

  function translateComponentZh(name) {
    const key = String(name || '').trim().toLowerCase();
    return COMPONENT_ZH[key] || '物料组件';
  }

  const todayStr = window.Util.todayStr;

  // A1 (plano-mestre): data padrão do cockpit = data operacional do
  // turno em exibição, não a data do calendário. Mesma regra de
  // operationalDateStr() em frota.js:153 / estoque.js:55 — Turno C
  // antes das 09:00 pertence ao dia operacional anterior.
  // Usuário de turno único: turno vinculado (travado). Admin geral:
  // turno escolhido no seletor; em "todos os turnos", vale hoje.
  // Não dá para reusar operationalDateStr() nem currentShift() aqui:
  // frota.js só exporta { init, updateFromSnapshot, render } e
  // currentShift() vive dentro da IIFE anônima de app.js.
  function effectiveDefaultShift() {
    const { isLocked, lockedTurn } = getLockedShiftInfo();
    if (isLocked && lockedTurn) return lockedTurn;
    const shiftSelect = el('cockpitShiftFilter');
    return shiftSelect ? normTurn(shiftSelect.value) : 'ALL';
  }

  function defaultOperationalDate(now = new Date()) {
    return window.Util.operationalDate(effectiveDefaultShift(), now, 9);
  }

  // Aplica o padrão automático da data, sem sobrescrever a escolha
  // manual do usuário. Reaplica quando o turno em exibição muda
  // (ex.: o bindEvents roda no DOMContentLoaded, antes da sessão
  // chegar; o render() com a sessão real corrige o padrão).
  function applyDefaultDateIfNeeded() {
    const dateInput = el('cockpitDateFilter');
    if (!dateInput) return;
    const effShift = effectiveDefaultShift();
    const autoDate = defaultOperationalDate();
    // Reaplica se o turno mudou OU se o dia virou com o app aberto e o
    // campo ainda mostra a data automática anterior (nunca sobrescreve
    // escolha manual).
    if (!dateInput.value ||
        (!dateManuallySet && lastAutoDateShift !== null &&
          (lastAutoDateShift !== effShift || dateInput.value === lastAutoDateValue)) &&
        dateInput.value !== autoDate) {
      dateInput.value = autoDate;
      lastAutoDateShift = effShift;
      lastAutoDateValue = autoDate;
    }
  }

  const formatBrDate = (isoDate) => window.Util.formatBrDate(isoDate, '--/--/----');

  function formatNowStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function formatHour(record) {
    const t = String(record.Hora_Ref || '');
    if (/^\d{2}:\d{2}(:\d{2})?$/.test(t)) return t.slice(0, 5);
    const d = new Date(record.DataHora || '');
    if (Number.isNaN(d.getTime())) return '--:--';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function normDate(record) {
    const m = String(record.Data_Ref || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = new Date(record.DataHora || '');
    return Number.isNaN(d.getTime()) ? '' : todayStr(d);
  }

  const normTurn = window.Util.normTurn;

  function getLockedShiftInfo() {
    const dbSession = (typeof DB !== 'undefined' && typeof DB.getSession === 'function') ? DB.getSession() : null;
    // Divergência histórica preservada: o Cockpit também lê o
    // contexto da tela (lockShiftFilter/linkedShift/shift), não só
    // a sessão como Estoque/Frotas. Igualar é decisão do Eric.
    return window.Util.lockedShiftInfo({
      profile: latestContext.profile || dbSession?.Perfil || '',
      turn: latestContext.linkedShift || dbSession?.Turno_Vinculado || latestContext.shift || dbSession?.Turno || '',
      forceLock: latestContext.lockShiftFilter
    });
  }

  function syncShiftFilterUi() {
    const shiftSelect = el('cockpitShiftFilter');
    if (!shiftSelect) return;
    const { isLocked, lockedTurn } = getLockedShiftInfo();

    if (isLocked && lockedTurn) {
      let hasMatchingOpt = false;
      [...shiftSelect.options].forEach((opt) => {
        const match = normTurn(opt.value) === lockedTurn;
        opt.hidden = !match;
        opt.disabled = !match;
        if (match) hasMatchingOpt = true;
      });
      if (!hasMatchingOpt) {
        const opt = new Option(lockedTurn, lockedTurn, true, true);
        shiftSelect.add(opt);
      }
      shiftSelect.value = lockedTurn;
      shiftSelect.disabled = true;
      shiftSelect.title = `Acesso restrito ao turno vinculado (${lockedTurn})`;
    } else {
      [...shiftSelect.options].forEach((opt) => {
        opt.hidden = false;
        opt.disabled = false;
      });
      shiftSelect.disabled = false;
      shiftSelect.title = '';
    }
  }

  function normModel(model) {
    // Variação colada (SC3HBL) volta ao modelo base (SC3).
    return window.Util.normalizarModeloBase(model);
  }

  // Offline de verdade é err.code === 'NETWORK_ERROR' (padrão do db.js:
  // sendOrQueue enfileira e lança apiError(..., 'NETWORK_ERROR'); a
  // mensagem é "Sem internet. Salvo na fila offline..." e NÃO contém o
  // código). Procurar o código no texto da mensagem nunca casa.
  function isNetworkError(err) {
    return Boolean(err && err.code === 'NETWORK_ERROR');
  }

  // Falta/saldo SEMPRE por componente (11/12/2026): excesso num
  // componente/lote não esconde falta em outro. max(0, meta − total)
  // no agregado fazia a tela divergir do PNG/Cobrança, que somam por
  // lote/componente. Progresso % continua agregado (decisão do Eric).
  function shortfallsByComponent(items) {
    let balance = 0;
    let missingReceive = 0;
    let metaByComponent = 0;
    (items || []).forEach((c) => {
      const meta = Number(c.meta) || 0;
      metaByComponent += meta;
      // Material finalizado (Eric 14/12 18:56) nao cobra nem fica
      // pendente: saldo/falta dele zeram aqui, em todo lugar que
      // usa esta soma (KPI, cobranca, PNG, lote concluido).
      if (c.finalizado) return;
      balance += Math.max(0, meta - (Number(c.sent) || 0));
      missingReceive += Math.max(0, meta - (Number(c.received) || 0));
    });
    return { balance, missingReceive, metaByComponent };
  }

  // Lote concluído (piso) só quando NENHUM componente deve palete —
  // enviado total >= meta total com excesso num componente e falta em
  // outro não é lote pronto.
  function lotSentComplete(items) {
    const s = shortfallsByComponent(items);
    return s.metaByComponent > 0 && s.balance === 0;
  }

  // Reconciliação de viagens (decisão do Eric 11/12/2026): os três
  // números seguem existindo sem amarrar registros — apontamentos
  // (lançadas), ciclos concluídos das Frotas e o max() por motorista
  // no PNG. Aqui só expõe lançadas × ciclos no filtro atual.
  // diferença = lançadas − ciclos (com sinal: negativo = ciclo sem
  // lançamento correspondente no filtro).
  function cachedCiclos() {
    return (typeof DB !== 'undefined' && typeof DB.getCachedCiclosViagens === 'function')
      ? (DB.getCachedCiclosViagens() || []) : [];
  }

  // Regra final (Eric 14/12 18:00): viagens = lancamentos dos
  // operadores + correcoes diretas + apoio concluido, sem exigir
  // ciclo. Mesma base do KPI, da linha do motorista e dos totais
  // do PNG. Paletes = itens dos lancamentos; correcao/apoio = 0.
  function resumoConferido(dayRecords) {
    const { targetDate, targetShift } = getFilters();
    const patio = (typeof DB !== 'undefined' && DB.getCachedFrotasPatio) ? (DB.getCachedFrotasPatio() || []) : [];
    const eventos = (typeof DB !== 'undefined' && DB.getCachedMotoristaEventos) ? (DB.getCachedMotoristaEventos() || []) : [];
    return window.Util.resumoViagensOperador(dayRecords, cachedCiclos(), { targetDate, targetShift, patio, eventos, confirmacoesSemCiclo: confirmacoesSemCiclo(), confirmacoesDuplaSemCiclo: confirmacoesDuplaSemCiclo(), vinculosCicloLancamento: vinculosCicloLancamento() });
  }

  function viagensReconciliacao(dayRecords, resumo) {
    const { targetDate, targetShift } = getFilters();
    const base = resumo || resumoConferido(dayRecords);
    const contagem = { total: base.totalViagens, apoio: base.totalApoio || 0 };
    const concluidos = cachedCiclos().filter((c) =>
      c.data_ref === targetDate &&
      (targetShift === 'ALL' || normTurn(c.turno) === targetShift) &&
      c.status === 'CONCLUIDA').length;
    return { lancadas: contagem.total, apoio: contagem.apoio, concluidos, diferenca: contagem.total - concluidos };
  }

  function viagensReconciliacaoTexto(rec) {
    return `Viagens lançadas ${rec.lancadas}${rec.apoio ? ` (inclui ${rec.apoio} de apoio)` : ''} · ciclos concluídos ${rec.concluidos} · diferença ${rec.diferenca}`;
  }

  // Cartão de conferência de viagens (14/12/2026): evolução da linha
  // de reconciliação de totais. Apoio nasce conferido e nunca aparece
  // como divergência. Só alerta (decisão Eric 14/12 18:46): botões de
  // corrigir viagem/frota retirados; correções já gravadas seguem
  // contando nas viagens.
  function confirmacoesSemCiclo() {
    try {
      const cfg = (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
        ? DB.getCachedConfigFrota() : null;
      return window.Util.normalizarConfirmacoesSemCiclo(cfg?.confirmacoes_sem_ciclo || []);
    } catch (_) { return []; }
  }
  function confirmacoesDuplaSemCiclo() {
    try {
      const cfg = (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
        ? DB.getCachedConfigFrota() : null;
      return window.Util.normalizarConfirmacoesDuplaSemCiclo(cfg?.confirmacoes_dupla_sem_ciclo || []);
    } catch (_) { return []; }
  }
  function vinculosCicloLancamento() {
    try {
      const cfg = (typeof DB !== 'undefined' && DB.getCachedConfigFrota)
        ? DB.getCachedConfigFrota() : null;
      return window.Util.normalizarVinculosCicloLancamento(cfg?.vinculos_ciclo_lancamento || []);
    } catch (_) { return []; }
  }
  function conferenciaViagens(dayRecords, targetDate, targetShift) {
    const filters = getFilters();
    return window.Util.conferirViagens(dayRecords, cachedCiclos(), {
      targetDate: targetDate || filters.targetDate,
      targetShift: targetShift || filters.targetShift,
      confirmacoesSemCiclo: confirmacoesSemCiclo(),
      confirmacoesDuplaSemCiclo: confirmacoesDuplaSemCiclo(),
      vinculosCicloLancamento: vinculosCicloLancamento()
    });
  }
  function pendenciasViagens(dayRecords, targetDate, targetShift) {
    // Contagem simplificada nao gera pendencia/correcao/casar.
    return [];
  }
  async function handleConfirmarSemCiclo(pendencia) {
    if (!pendencia || confirmarSemCicloBusy || !canCloseShift()) return;
    const pergunta = `Confirmar que a viagem da frota ${pendencia.frota} foi executada sem ciclo registrado?\n\n` +
      'Ela já conta pelo lançamento do operador. Nenhum horário de carregamento/saída/entrega será inventado; fica a auditoria de quem confirmou.';
    if (!window.confirm(pergunta)) return;
    confirmarSemCicloBusy = true;
    try {
      const res = await DB.sendOrQueue({
        action: 'confirmar_viagem_sem_ciclo',
        ID_Viagem: pendencia.viagemId,
        Frota: pendencia.frota,
        Motorista: pendencia.motorista,
        Turno: pendencia.turno,
        Data_Ref: pendencia.dataRef
      });
      showToast(res?.mensagem || 'Execução confirmada sem ciclo registrado.');
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: confirmação ficou na fila do aparelho e será enviada ao reconectar.'
        : `Não consegui confirmar: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      confirmarSemCicloBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }
  async function handleVincularAntecipado(pendencia, viagemId, cicloId) {
    if (!pendencia || confirmarSemCicloBusy || !canCloseShift()) return;
    const cand = (pendencia.candidatosAntecipados || []).find((c) => c.id === viagemId);
    const ciclo = (pendencia.candidatosCiclos || []).find((c) => c.id === cicloId);
    const paletes = cand ? cand.paletes : pendencia.paletes;
    const horarioMs = cand ? cand.horarioMs : pendencia.horarioMs;
    const horaTxt = horarioMs
      ? window.Util.formatarDataHora(new Date(horarioMs), { hour: '2-digit', minute: '2-digit' }) : '';
    if (!window.confirm(`Casar o ciclo da frota ${pendencia.frota} com o lançamento antecipado${horaTxt ? ' das ' + horaTxt : ''} (${paletes} paletes)?\n\nNenhum material novo será lançado: viagem e paletes contam uma vez só, pelo lançamento antecipado.`)) return;
    confirmarSemCicloBusy = true;
    try {
      const res = await DB.sendOrQueue({
        action: 'vincular_ciclo_lancamento',
        Ciclo_Id: cicloId || pendencia.cicloId,
        ID_Viagem: viagemId || pendencia.viagemId,
        Frota: pendencia.frota,
        Motorista: (ciclo && ciclo.motorista) || pendencia.motorista,
        Turno: pendencia.turno,
        Data_Ref: pendencia.dataRef
      });
      showToast(res?.mensagem || 'Ciclo casado com o lançamento antecipado.');
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: o vínculo ficou na fila do aparelho e será enviado ao reconectar.'
        : `Não consegui casar: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      confirmarSemCicloBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }
  async function handleCorrigirSemMaterial(pendencia) {
    if (!pendencia || confirmarSemCicloBusy || !canCloseShift()) return;
    if (!window.confirm(pendencia.duplaSemMaterialDisponivel ? `Corrigir a dupla da frota ${pendencia.frota} (${pendencia.motorista || 'motorista'}) sem material?\n\nConta 2 viagens na meta/ranking do motorista, 0 paletes, sem mexer no estoque.` : `Corrigir a viagem da frota ${pendencia.frota} (${pendencia.motorista || 'motorista'}) sem material?\n\nConta 1 viagem na meta/ranking do motorista, 0 paletes, sem mexer no estoque.`)) return;
    confirmarSemCicloBusy = true;
    try {
      const res = await DB.sendOrQueue({
        action: 'corrigir_viagem_conferencia', Ciclo_Id: pendencia.cicloId,
        Dupla_Sem_Material: Boolean(pendencia.duplaSemMaterialDisponivel),
        Frota: pendencia.frota, Motorista: pendencia.motorista,
        Turno: pendencia.turno, Data_Ref: pendencia.dataRef
      });
      showToast(res?.mensagem || (pendencia.duplaSemMaterialDisponivel ? 'Dupla corrigida sem material — conta 2 viagens.' : 'Viagem corrigida sem material.'));
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: a correção ficou na fila do aparelho.'
        : `Não consegui corrigir: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      confirmarSemCicloBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }
  async function handleConfirmarDuplaSemCiclo(pendencia) {
    if (!pendencia || confirmarSemCicloBusy || !canCloseShift()) return;
    if (!window.confirm(`Confirmar a dupla da frota ${pendencia.frota} sem ciclo E2 do motorista?\n\nAs 2 viagens já contam pelo lançamento do operador. Nenhum horário será inventado; fica a auditoria de quem confirmou.`)) return;
    confirmarSemCicloBusy = true;
    try {
      const res = await DB.sendOrQueue({
        action: 'confirmar_dupla_sem_ciclo', Grupo_Dupla: pendencia.grupoDupla,
        Frota: pendencia.frota, Motorista: pendencia.motorista,
        Turno: pendencia.turno, Data_Ref: pendencia.dataRef
      });
      showToast(res?.mensagem || 'Dupla confirmada sem ciclo E2.');
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: confirmação da dupla ficou na fila do aparelho.'
        : `Não consegui confirmar a dupla: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      confirmarSemCicloBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }
  function conferenciaCardHtml(dayRecords, reconciliacao, resumo) {
    const conf = conferenciaViagens(dayRecords);
    const ambiguidades = (resumo || resumoConferido(dayRecords)).ambiguidades || [];
    const pendencias = [];
    pendenciasViagensMap.clear();
    pendencias.forEach((pend) => pendenciasViagensMap.set(pend.chave, pend));
    const n = pendencias.length + ambiguidades.length;
    const cls = n ? 'warn' : 'ok';
    const titulo = n
      ? `${n} viagem(ns) pendente(s) — fila para não perder viagem`
      : 'Viagens conferidas';
    const extras = [
      conf.resumo.aguardando ? `${conf.resumo.aguardando} aguardando conclusão` : '',
      conf.resumo.confirmadasSemCiclo ? `${conf.resumo.confirmadasSemCiclo} confirmada(s) sem ciclo` : '',
      conf.resumo.semDados ? `${conf.resumo.semDados} sem dados para conferir` : ''
    ].filter(Boolean).join(' · ');
    const detalhe = `${viagensReconciliacaoTexto(reconciliacao)} · ${conf.resumo.conferidos} conferida(s)${extras ? ` · ${extras}` : ''}`;
    const cabecalho = `
        <span class="semaforo-dot" aria-hidden="true"></span>
        <span class="semaforo-text"><strong>${titulo}</strong><small>${escapeHtml(detalhe)}</small></span>`;
    if (!n) {
      return `<div class="conferencia-card ${cls}" role="status">${cabecalho}</div>`;
    }
    const podeAgir = canCloseShift();
    const itens = pendencias.map((pend) => {
      const vinculos = !podeAgir ? ''
        : (pend.candidatosAntecipados || []).map((cand) =>
            ` <button type="button" class="button button-primary" data-pendencia-acao="vincular-antecipado" data-pendencia-chave="${escapeHtml(pend.chave)}" data-pendencia-viagem="${escapeHtml(cand.id)}">Casar com lançamento antecipado ${escapeHtml(window.Util.formatarDataHora(new Date(cand.horarioMs), { hour: '2-digit', minute: '2-digit' }))} · ${cand.paletes} paletes</button>`).join('')
          + (pend.candidatosCiclos || []).map((ciclo) =>
            ` <button type="button" class="button button-primary" data-pendencia-acao="vincular-antecipado" data-pendencia-chave="${escapeHtml(pend.chave)}" data-pendencia-ciclo="${escapeHtml(ciclo.id)}">Casar com ciclo de ${escapeHtml(ciclo.motorista || 'motorista')}</button>`).join('');
      const acao = !podeAgir ? ''
        : pend.tipo === 'ciclo_sem_lancamento'
          ? `${vinculos}${pend.duplaSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-pendencia-acao="corrigir-sem-material" data-pendencia-chave="${escapeHtml(pend.chave)}">Corrigir dupla sem material</button>` : pend.correcaoSemMaterialDisponivel ? ` <button type="button" class="button button-primary" data-pendencia-acao="corrigir-sem-material" data-pendencia-chave="${escapeHtml(pend.chave)}">Corrigir viagem sem material</button>` : pend.aguardandoDuplaConcluir ? ' <strong>Aguardando a entrega 2 concluir para corrigir a dupla sem material.</strong>' : ' <strong>Aguardando o ciclo concluir para corrigir sem material.</strong>'}`
          : pend.tipo === 'ambiguo'
            ? vinculos
            : pend.tipo === 'dupla_sem_ciclo'
              ? ` <button type="button" class="button button-primary" data-pendencia-acao="confirmar-dupla-sem-ciclo" data-pendencia-chave="${escapeHtml(pend.chave)}">Confirmar dupla sem ciclo E2</button>`
              : pend.tipo === 'lancamento_sem_ciclo'
                ? `${vinculos}${pend.correcaoDuplaParaCasar ? '' : ` <button type="button" class="button button-ghost" data-pendencia-acao="confirmar-sem-ciclo" data-pendencia-chave="${escapeHtml(pend.chave)}">Confirmar execução sem ciclo</button>`}`
                : '';
      return `<li>${escapeHtml(pend.motivo)}${acao}</li>`;
    }).join('')
      + ambiguidades.map((a) => `<li>${escapeHtml(a.motivo)}</li>`).join('');
    return `<details class="conferencia-card ${cls}" open>
      <summary>${cabecalho}<span class="conferencia-chevron" aria-hidden="true">▾</span></summary>
      <ul class="conferencia-lista">${itens}</ul>
    </details>`;
  }

  const showToast = (msg) => window.Util.toast(msg, { duration: 3600 });

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl || '').split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(parts[1] || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }

  async function saveOrSharePng(dataUrl, filename, shiftLabel = '', preferShare = true) {
    const blob = dataUrlToBlob(dataUrl);
    const file = new File([blob], filename, { type: 'image/png' });

    if (preferShare && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Cockpit Logístico BYD${shiftLabel ? ` - ${shiftLabel}` : ''}`
        });
        showToast(`Imagem HD pronta (${shiftLabel || 'PNG'})!`);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();

    showToast(`Baixando ${filename} em Alta Definição`);

    setTimeout(() => {
      if (link.parentNode) link.parentNode.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    }, 15000);
  }

  function catalogMap(context) {
    const map = {};
    Object.entries(DEFAULT_MODELS).forEach(([k, v]) => {
      map[k] = { total: v.total, components: v.components.map((c) => ({ ...c })) };
    });
    if (Array.isArray(context.models)) {
      context.models.forEach((m) => {
        const key = normModel(m.Modelo_Base);
        if (!key || !Array.isArray(m.Componentes)) return;
        map[key] = {
          total: Number(m.Total_Meta) || m.Componentes.reduce((s, c) => s + (Number(c.Meta) || 0), 0),
          components: m.Componentes.map((c) => ({ name: String(c.Nome || '').trim(), meta: Number(c.Meta) || 0 }))
        };
      });
    }
    return map;
  }

  function getStockSaldos() {
    if (Array.isArray(latestContext.stockSaldos)) return latestContext.stockSaldos;
    if (typeof DB !== 'undefined' && typeof DB.getSnapshot === 'function') {
      const snap = DB.getSnapshot();
      if (Array.isArray(snap?.Estoque_Saldo)) return snap.Estoque_Saldo;
    }
    return [];
  }

  function findStockEntry(model, lotName, compName) {
    // Funde TODAS as grafias do lote ("560" + "EQE 560") somando
    // recebido/enviado: find() pegava só a primeira linha e o
    // Cockpit divergia do Estoque (EQE 560 altos, 14/12/2026).
    return window.Util.somarSaldoComponente(getStockSaldos(), model, lotName, compName);
  }

  function ensureResponsiveStyles() {
    if (el('cockpitResponsiveStyles')) return;
    const style = document.createElement('style');
    style.id = 'cockpitResponsiveStyles';
    style.textContent = `
      #cockpitView .card-header {
        flex-wrap: wrap;
        gap: 10px;
        max-width: 100%;
      }
      #cockpitView .cockpit-actions-wrap {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        width: 100%;
        box-sizing: border-box;
      }
      #cockpitView .cockpit-actions-wrap .button {
        flex: 1 1 auto;
        min-width: 0;
        max-width: 100%;
        white-space: normal;
        text-align: center;
        line-height: 1.25;
        padding: 10px 10px;
        box-sizing: border-box;
      }
      @media (max-width: 640px) {
        #cockpitView .cockpit-actions-wrap {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          width: 100%;
        }
        #cockpitView .cockpit-actions-wrap .button {
          width: 100%;
          font-size: 0.82rem;
          padding: 10px 8px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureImageControls() {
    ensureResponsiveStyles();

    const copyBtn = el('copyChineseReportButton');
    if (copyBtn && !el('generateCockpitDarkBtn')) {
      const header = copyBtn.parentElement;
      const wrapper = document.createElement('div');
      wrapper.className = 'action-row cockpit-actions-wrap';
      header.replaceChild(wrapper, copyBtn);

      const darkBtn = document.createElement('button');
      darkBtn.id = 'generateCockpitDarkBtn';
      darkBtn.type = 'button';
      darkBtn.className = 'button button-primary';
      darkBtn.innerHTML = iconSvg('moon', 16) + ' Relatório PNG escuro';
      darkBtn.addEventListener('click', () => generateReportImage('general', 'dark', true, true));

      const whiteBtn = document.createElement('button');
      whiteBtn.id = 'generateCockpitWhiteBtn';
      whiteBtn.type = 'button';
      whiteBtn.className = 'button button-ghost';
      whiteBtn.innerHTML = iconSvg('sun', 16) + ' Relatório PNG claro';
      whiteBtn.addEventListener('click', () => generateReportImage('general', 'white', true, true));

      const pendingBtn = document.createElement('button');
      pendingBtn.id = 'generatePendingBilingualBtn';
      pendingBtn.type = 'button';
      pendingBtn.className = 'button button-danger';
      pendingBtn.innerHTML = iconSvg('triangle-alert', 16) + ' Pendências Piso';
      pendingBtn.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'white' : 'dark';
        generateReportImage('pending', currentTheme, true, true);
      });

      const stockChargeBtn = document.createElement('button');
      stockChargeBtn.id = 'generateStockChargeBtn';
      stockChargeBtn.type = 'button';
      stockChargeBtn.className = 'button button-cyan';
      stockChargeBtn.innerHTML = iconSvg('inbox', 16) + ' Cobrança PT/ZH';
      stockChargeBtn.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'white' : 'dark';
        generateReportImage('recebimento', currentTheme, true, true);
      });

      wrapper.appendChild(darkBtn);
      wrapper.appendChild(whiteBtn);
      wrapper.appendChild(pendingBtn);
      wrapper.appendChild(stockChargeBtn);
      wrapper.appendChild(copyBtn);
    }

    const cockpitView = el('cockpitView');
    if (cockpitView && !el('cockpitImagePreviewCard')) {
      const card = document.createElement('article');
      card.id = 'cockpitImagePreviewCard';
      card.className = 'card';
      card.hidden = true;
      card.innerHTML = `
        <div class="card-header">
          <div class="u-726fceee">
            <h3 id="cockpitPreviewTitle" class="card-title">Imagem do Relatório Gerada (PNG HD)</h3>
            <p class="card-sub u-f005b881">Alterne entre Dark/White ou Geral/Pendências/Cobrança e baixe ou compartilhe.</p>
          </div>
          <div class="action-row cockpit-actions-wrap">
            <button id="previewModeGeneralBtn" class="button button-ghost" type="button">${iconSvg('chart-column', 16)} Geral</button>
            <button id="previewModePendingBtn" class="button button-ghost" type="button">${iconSvg('triangle-alert', 16)} Piso PT/ZH</button>
            <button id="previewModeStockBtn" class="button button-ghost" type="button">${iconSvg('inbox', 16)} Cobrança PT/ZH</button>
            <button id="previewThemeDarkBtn" class="button button-ghost" type="button">${iconSvg('moon', 16)} Dark</button>
            <button id="previewThemeWhiteBtn" class="button button-ghost" type="button">${iconSvg('sun', 16)} White</button>
            <button id="shareCockpitImageBtn" class="button button-primary" type="button">${iconSvg('share-2', 16)} Compartilhar</button>
            <button id="downloadCockpitImageAgain" class="button button-cyan" type="button">${iconSvg('download', 16)} Baixar PNG</button>
          </div>
        </div>
        <img class="u-bc2a76b9" id="cockpitGeneratedImg" alt="Relatório Logístico BYD">
      `;
      const bilingualCard = el('cockpitBilingualCard')?.closest('.card');
      if (bilingualCard && bilingualCard.parentNode) {
        bilingualCard.parentNode.insertBefore(card, bilingualCard.nextSibling);
      } else {
        cockpitView.appendChild(card);
      }

      el('previewModeGeneralBtn')?.addEventListener('click', () => {
        generateReportImage('general', lastGeneratedPng.theme, false, false);
      });
      el('previewModePendingBtn')?.addEventListener('click', () => {
        generateReportImage('pending', lastGeneratedPng.theme, false, false);
      });
      el('previewModeStockBtn')?.addEventListener('click', () => {
        generateReportImage('recebimento', lastGeneratedPng.theme, false, false);
      });
      el('previewThemeDarkBtn')?.addEventListener('click', () => {
        generateReportImage(lastGeneratedPng.mode, 'dark', false, false);
      });
      el('previewThemeWhiteBtn')?.addEventListener('click', () => {
        generateReportImage(lastGeneratedPng.mode, 'white', false, false);
      });
      el('shareCockpitImageBtn')?.addEventListener('click', () => {
        if (lastGeneratedPng.dataUrl) {
          saveOrSharePng(lastGeneratedPng.dataUrl, lastGeneratedPng.filename, lastGeneratedPng.shiftDisplay, true);
        } else {
          generateReportImage('general', 'dark', true, true);
        }
      });
      el('downloadCockpitImageAgain')?.addEventListener('click', () => {
        if (lastGeneratedPng.dataUrl) {
          saveOrSharePng(lastGeneratedPng.dataUrl, lastGeneratedPng.filename, lastGeneratedPng.shiftDisplay, false);
        } else {
          generateReportImage('general', 'dark', true, false);
        }
      });
    }
  }

  function updatePreviewToolbarState() {
    const mode = lastGeneratedPng.mode;
    const isDark = lastGeneratedPng.theme === 'dark';

    const titleEl = el('cockpitPreviewTitle');
    if (titleEl) {
      const modeName = mode === 'recebimento'
        ? 'Cobrança de Materiais ao Estoque (PT/ZH)'
        : (mode === 'pending' ? 'Pendências de Envio ao Piso (PT/ZH)' : 'Cockpit Geral');
      const themeName = isDark ? 'Dark' : 'White';
      titleEl.textContent = `${modeName} · Versão ${themeName} (PNG HD)`;
    }

    el('previewModeGeneralBtn')?.classList.toggle('button-cyan', mode === 'general');
    el('previewModePendingBtn')?.classList.toggle('button-cyan', mode === 'pending');
    el('previewModeStockBtn')?.classList.toggle('button-cyan', mode === 'recebimento');
    el('previewThemeDarkBtn')?.classList.toggle('button-cyan', isDark);
    el('previewThemeWhiteBtn')?.classList.toggle('button-cyan', !isDark);
  }

  function bindEvents() {
    ensureImageControls();
    syncShiftFilterUi();
    if (eventsBound) return;
    eventsBound = true;

    // B3 (P2): a faixa "Atenção agora" também envelhece com o tempo.
    if (!cockpitAttentionTimerStarted) {
      cockpitAttentionTimerStarted = true;
      window.setInterval(() => {
        if (!document.hidden) refreshCockpitAttentionStrip();
      }, 60000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshCockpitAttentionStrip();
      });
    }

    const dateInput = el('cockpitDateFilter');
    const shiftSelect = el('cockpitShiftFilter');
    const copyBtn = el('copyChineseReportButton');

    if (dateInput) {
      applyDefaultDateIfNeeded();
      dateInput.addEventListener('change', () => { dateManuallySet = true; render(); });
    }
    if (shiftSelect) {
      shiftSelect.addEventListener('change', () => {
        syncShiftFilterUi();
        render();
      });
    }
    if (copyBtn) {
      copyBtn.addEventListener('click', copyBilingualReport);
    }
    ensureClosingCard();
    renderClosingCard();
  }

  const copyText = window.Util.copyText;

  // ---------------------------------------------------------------------
  // Botão único de passagem de turno (11/12/2026, decisão do Eric):
  // só a liderança (suporte, líderes, admin geral), um botão no Cockpit —
  // "Encerrar e passar o turno" grava o relatório final + a passagem para
  // o próximo turno + texto do WhatsApp. A trava Abrir/Encerrar continua
  // separada; a passagem do motorista nas Frotas não muda.
  // ---------------------------------------------------------------------
  function closingRole() {
    const session = (typeof DB !== 'undefined' && typeof DB.getSession === 'function') ? DB.getSession() : null;
    return String(session?.Perfil || '').toUpperCase();
  }

  function canCloseShift() {
    return ['ADMIN_GERAL', 'LIDER_TURNO', 'SUPORTE_TURNO'].includes(closingRole());
  }
  function canFinalizarMaterial() {
    return ['ADMIN_GERAL', 'LIDER_TURNO', 'SUPORTE_TURNO', 'ESTOQUISTA'].includes(closingRole());
  }

  // Finalizar lote (Eric 14/12 18:47): mesma permissao da passagem
  // (Lideranca/Suporte/Admin). Lista mora em config_frota
  // (lotes_finalizados); finalizar nao cria viagem/palete, so tira
  // o lote de pendentes/cobranca/gargalo. Reabrir desfaz.
  function lotesFinalizados() {
    try {
      const cfg = (typeof DB !== 'undefined' && typeof DB.getCachedConfigFrota === 'function')
        ? DB.getCachedConfigFrota() : null;
      return window.Util.normalizarLotesFinalizados(cfg?.lotes_finalizados || []);
    } catch (_) { return []; }
  }
  // Lote unico do estoque (Eric 16/12) nao entra em Cockpit/KPI/
  // relatorio: so material no piso (expedicao).
  function ehLoteEstoque(modelo, nome) {
    try {
      const cfg = (typeof DB !== 'undefined' && typeof DB.getCachedConfigFrota === 'function')
        ? DB.getCachedConfigFrota() : null;
      return Boolean(window.Util.loteEhEstoque &&
        window.Util.loteEhEstoque(cfg?.lotes_estoque || [], modelo, nome));
    } catch (_) { return false; }
  }
  function materiaisFinalizados() {
    try {
      const cfg = (typeof DB !== 'undefined' && typeof DB.getCachedConfigFrota === 'function')
        ? DB.getCachedConfigFrota() : null;
      return window.Util.normalizarMateriaisFinalizados(cfg?.materiais_finalizados || []);
    } catch (_) { return []; }
  }
  let finalizarLoteBusy = false;
  async function handleFinalizarLote(btn) {
    if (finalizarLoteBusy || !canCloseShift()) return;
    const nome = btn.dataset.lotName || '';
    const modelo = btn.dataset.lotModel || '';
    const saldo = Math.max(0, Number(btn.dataset.saldo) || 0);
    const reabrir = btn.dataset.finalizarAcao === 'reabrir';
    const rotulo = window.Util.rotuloLote(modelo, nome);
    const pergunta = reabrir
      ? `Reabrir o lote ${rotulo}? Ele volta para pendentes e cobrança.`
      : `Finalizar o lote ${rotulo}?\n\nSaldo restante: ${saldo} palete(s).\nEle sai de pendentes e da cobrança e o saldo NÃO vira viagem nem palete enviado. Viagens já lançadas não mudam.`;
    if (!window.confirm(pergunta)) return;
    finalizarLoteBusy = true;
    btn.disabled = true;
    try {
      const res = await DB.sendOrQueue({
        action: reabrir ? 'reabrir_lote' : 'finalizar_lote',
        Nome_Lote: nome,
        Modelo_Base: modelo,
        Turno: getFilters().targetShift,
        Saldo_Restante: saldo
      });
      showToast(res?.mensagem || (reabrir ? 'Lote reaberto.' : 'Lote finalizado.'));
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: ficou na fila do aparelho e será enviado ao reconectar.'
        : `Não consegui ${reabrir ? 'reabrir' : 'finalizar'}: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      finalizarLoteBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }

  let finalizarMaterialBusy = false;
  async function handleFinalizarMaterial(btn) {
    if (finalizarMaterialBusy || !canFinalizarMaterial()) return;
    const nome = btn.dataset.matLot || '';
    const modelo = btn.dataset.matModel || '';
    const componente = btn.dataset.matComp || '';
    const saldo = Math.max(0, Number(btn.dataset.matSaldo) || 0);
    const emEstoque = Number(btn.dataset.matEstoque) || 0;
    const reabrir = btn.dataset.matAcao === 'reabrir';
    const rotulo = window.Util.rotuloLote(modelo, nome);
    const pergunta = reabrir
      ? `Reabrir o material ${componente} do lote ${rotulo}? Ele volta para cobrança e pendentes.`
      : `Finalizar só o material ${componente} do lote ${rotulo}, sem finalizar o lote?\n\nFalta enviar: ${saldo} palete(s) · Em estoque: ${emEstoque}.\nSó esse componente vai a 100% e sai de cobrança/divergência, sem viagem, palete no KPI ou estoque inventado. Outros componentes seguem intactos. Reabrir desfaz.`;
    if (!window.confirm(pergunta)) return;
    finalizarMaterialBusy = true;
    btn.disabled = true;
    try {
      const res = await DB.sendOrQueue({
        action: reabrir ? 'reabrir_material' : 'finalizar_material',
        Nome_Lote: nome,
        Modelo_Base: modelo,
        Componente: componente,
        Turno: getFilters().targetShift,
        Turno_Origem: btn.dataset.matOrigem || getFilters().targetShift,
        Saldo_Restante: saldo,
        Em_Estoque: emEstoque
      });
      showToast(res?.mensagem || (reabrir ? 'Material reaberto.' : 'Material finalizado. Lote segue aberto.'));
    } catch (err) {
      showToast(isNetworkError(err)
        ? 'Sem internet: ficou na fila do aparelho e será enviado ao reconectar.'
        : `Não consegui ${reabrir ? 'reabrir' : 'finalizar'}: ${String((err && err.message) || err || 'erro desconhecido')}`);
    } finally {
      finalizarMaterialBusy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }

  function closingShift() {
    const { isLocked, lockedTurn } = getLockedShiftInfo();
    if (isLocked && lockedTurn) return lockedTurn;
    const shiftSelect = el('cockpitShiftFilter');
    return shiftSelect ? normTurn(shiftSelect.value) : 'ALL';
  }

  function findSavedReport(date, shift) {
    if (typeof DB === 'undefined' || typeof DB.getCachedRelatorios !== 'function') return null;
    if (!date || !shift || shift === 'ALL') return null;
    return (DB.getCachedRelatorios() || []).find((r) =>
      r.Data_Operacional === date && normTurn(r.Turno) === shift) || null;
  }

  function readBilingualText() {
    const box = el('cockpitBilingualCard');
    return box ? (box.value !== undefined ? box.value : box.textContent) : '';
  }

  function formatSavedTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function ensureClosingCard() {
    if (el('cockpitClosingCard')) return;
    const anchor = el('cockpitKpiGrid');
    if (!anchor) return;
    const card = document.createElement('article');
    card.id = 'cockpitClosingCard';
    card.className = 'card';
    anchor.insertAdjacentElement('beforebegin', card);
    card.addEventListener('click', onClosingCardClick);
    card.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'closingNoteInput') closingState.note = e.target.value;
    });
  }

  function overlapLine(overlap) {
    if (!overlap) return '';
    return `<p class="muted-small u-d4316970">Sobreposição de sábado 06:00–08:35: Turno C movimentou <strong>${overlap.turnoC}</strong> paletes · Turno A movimentou <strong>${overlap.turnoA}</strong> paletes. Cada palete conta para o turno que movimentou.</p>`;
  }

  function renderClosingCard() {
    const card = el('cockpitClosingCard');
    if (!card) return;
    if (!canCloseShift() || typeof Estoque === 'undefined') {
      card.hidden = true;
      return;
    }
    // Não reconstruir enquanto a liderança digita a observação.
    if (document.activeElement && document.activeElement.id === 'closingNoteInput') return;
    card.hidden = false;

    const shift = closingShift();
    const pending = Estoque.getPendingHandoverForShift(shift === 'ALL' ? 'ALL' : shift);
    const done = closingState.done;

    let html = '';

    if (pending && !done) {
      const overlap = normTurn(pending.Turno_Origem) === 'Turno C' ? Estoque.saturdayOverlap() : null;
      html += `
        <div class="u-b8f67dfc">
          <div class="u-0ac045cc">
            <strong class="u-8db14728">${iconSvg('arrow-right-left', 18)} Passagem recebida — ${escapeHtml(pending.Turno_Origem)} → ${escapeHtml(pending.Turno_Destino)}</strong>
            <span class="meta-badge">Passagem #${pending.id}</span>
          </div>
          <p class="muted-small u-9e3c4ccb">${escapeHtml(formatBrDate(pending.Data_Operacional))} · por ${escapeHtml(pending.Gerado_Por)} · ${(pending.Lotes || []).length} lote(s) pendente(s) para o seu turno.</p>
          ${overlapLine(overlap)}
          <button type="button" class="button button-success u-baf38bd0" data-closing-action="confirm-receipt" data-passagem-id="${pending.id}" ${closingState.busy ? 'disabled' : ''}>
            ${iconSvg('circle-check', 18)} Confirmar recebimento e iniciar o turno
          </button>
        </div>`;
    }

    if (done) {
      html += `
        <strong class="u-8db14728">${iconSvg('circle-check', 18)} Turno encerrado e passado para o ${escapeHtml(done.destino)}</strong>
        <p class="muted-small u-9e3c4ccb">${done.queued
          ? 'Sem internet: relatório e passagem ficaram na fila do aparelho e serão enviados ao reconectar.'
          : `Relatório final ${done.reportExisted ? 'já estava gravado' : 'gravado'} · Passagem ${done.passagemId ? `#${done.passagemId}` : ''} ${done.updated ? 'atualizada' : 'registrada'} no banco. O próximo turno confirma o recebimento aqui no Cockpit.`}</p>
        <div class="u-6e71d686">
          <button type="button" class="button button-cyan" data-closing-action="copy-whatsapp">${iconSvg('copy', 16)} Copiar WhatsApp</button>
          <button type="button" class="button button-primary" data-closing-action="logout">${iconSvg('log-out', 16)} Sair para o PIN</button>
        </div>`;
      card.innerHTML = html;
      return;
    }

    if (shift === 'ALL') {
      html += `
        <strong class="u-8db14728">${iconSvg('arrow-right-left', 18)} Encerrar e passar o turno</strong>
        <p class="muted-small u-9e3c4ccb">Selecione um turno no filtro acima para encerrar e passar para o próximo.</p>`;
      card.innerHTML = html;
      return;
    }

    const closing = Estoque.getClosingData(shift);
    const savedReport = findSavedReport(closing.dataOperacional, shift);

    html += `
      <div class="u-0ac045cc">
        <strong class="u-8db14728">${iconSvg('arrow-right-left', 18)} Fechamento do ${escapeHtml(shift)}</strong>
        <span class="meta-badge">${escapeHtml(formatBrDate(closing.dataOperacional))} → ${escapeHtml(closing.destino)}</span>
      </div>`;

    if (!closingState.open) {
      html += `
        <p class="muted-small u-9e3c4ccb">Um botão só: grava o relatório final, passa os lotes pendentes para o ${escapeHtml(closing.destino)} e gera o resumo do WhatsApp.</p>
        <button type="button" class="button button-primary u-baf38bd0" data-closing-action="open">
          ${iconSvg('arrow-right-left', 18)} Encerrar e passar o turno
        </button>`;
      card.innerHTML = html;
      return;
    }

    html += `
      <div class="u-d067ad81">
        <div class="u-95b12aca">Lotes p/ próximo turno: <strong>${closing.lotes.length}</strong></div>
        <div class="u-95b12aca">Saldo físico pátio: <strong>${closing.totals.totalEmEstoquePatio}</strong> paletes</div>
        <div class="u-95b12aca">Divergências: <strong>${closing.divergences.length}</strong></div>
      </div>
      ${overlapLine(closing.overlap)}
      ${(() => {
        const pend = pendenciasViagens(latestRecords, closing.dataOperacional, shift);
        if (!pend.length) return '<p class="muted-small u-d4316970">Viagens pendentes: nenhuma — ciclo e lançamento conferem.</p>';
        return `<div class="u-d4316970"><strong>Viagens pendentes antes de fechar (${pend.length}):</strong><ul class="conferencia-lista">${pend.map((x) => `<li>${escapeHtml(x.motivo)}</li>`).join('')}</ul><p class="muted-small">Resolva na fila do Cockpit ou confirme o fechamento ciente das pendências.</p></div>`;
      })()}
      ${closing.existingPending ? `<p class="muted-small u-d4316970">Já existe a passagem #${closing.existingPending.id} aguardando confirmação — confirmar de novo atualiza a foto dela, sem duplicar.</p>` : ''}
      ${savedReport ? `<p class="muted-small u-d4316970">Relatório final já gravado por ${escapeHtml(savedReport.Gerado_Por || 'liderança')}${formatSavedTime(savedReport.Gerado_Em) ? ` às ${formatSavedTime(savedReport.Gerado_Em)}` : ''} — ele não será duplicado.</p>` : ''}
      <label class="u-c87b406f">
        <span class="field-label">Observação para o próximo turno (opcional)</span>
        <input id="closingNoteInput" class="control u-6d567387" type="text" maxlength="160" placeholder="Ex.: Lotes novos abertos / Doca 02 aguardando descarga" value="${escapeHtml(closingState.note)}">
      </label>
      <div class="u-6e71d686">
        <button type="button" class="button button-ghost" data-closing-action="cancel" ${closingState.busy ? 'disabled' : ''}>Cancelar</button>
        <button type="button" class="button button-success" data-closing-action="confirm" ${closingState.busy ? 'disabled' : ''}>
          ${closingState.busy ? 'Gravando...' : `${iconSvg('check', 18)} Confirmar encerramento`}
        </button>
      </div>`;
    card.innerHTML = html;
  }

  async function onClosingCardClick(e) {
    const btn = e.target.closest('[data-closing-action]');
    if (!btn || closingState.busy) return;
    const action = btn.getAttribute('data-closing-action');
    if (action === 'open') {
      closingState.open = true;
      renderClosingCard();
    } else if (action === 'cancel') {
      closingState.open = false;
      renderClosingCard();
    } else if (action === 'confirm') {
      await handleCloseShift();
    } else if (action === 'confirm-receipt') {
      await handleConfirmReceipt(Number(btn.getAttribute('data-passagem-id')));
    } else if (action === 'copy-whatsapp') {
      if (closingState.done?.text) {
        copyText(closingState.done.text).then(() => showToast('Resumo da passagem copiado para o WhatsApp!'));
      }
    } else if (action === 'logout') {
      const destino = closingState.done?.destino || 'próximo turno';
      closingState.done = null;
      closingState.open = false;
      closingState.note = '';
      Estoque.logoutToPin(`Turno encerrado e passado para o ${destino}. Informe o PIN para iniciar.`);
    }
  }

  async function handleConfirmReceipt(passagemId) {
    if (!passagemId || closingState.busy || !canCloseShift()) return;
    closingState.busy = true;
    renderClosingCard();
    try {
      await Estoque.confirmReceiptById(passagemId);
      showToast(`Recebimento da passagem #${passagemId} confirmado. Bom turno!`);
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      showToast(isNetworkError(err)
        ? 'Sem internet: a confirmação ficou na fila do aparelho e será enviada ao reconectar.'
        : `Não consegui confirmar: ${msg || 'erro desconhecido'}`);
    } finally {
      closingState.busy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }

  async function handleCloseShift() {
    if (closingState.busy || !canCloseShift()) return;
    if (typeof DB === 'undefined' || typeof DB.sendOrQueue !== 'function' || typeof Estoque === 'undefined') {
      showToast('Banco indisponível no momento. Tente de novo.');
      return;
    }
    const shift = closingShift();
    if (shift === 'ALL') {
      showToast('Selecione um turno no filtro antes de encerrar.');
      return;
    }
    const dataOperacional = Estoque.closingOperationalDate(shift);
    const pendenciasFechamento = pendenciasViagens(latestRecords, dataOperacional, shift);
    if (pendenciasFechamento.length && !window.confirm(
      `Ainda há ${pendenciasFechamento.length} viagem(ns) pendente(s) sem conferência completa:\n\n` +
      pendenciasFechamento.map((x) => '- ' + x.motivo).join('\n') +
      '\n\nFechar mesmo assim? As pendências entram nas observações do relatório final.')) {
      return;
    }

    // O relatório final precisa ser do turno/data do fechamento: alinha o
    // filtro e regenera o resumo bilíngue antes de gravar.
    const dateInput = el('cockpitDateFilter');
    const shiftSelect = el('cockpitShiftFilter');
    if (dateInput) dateInput.value = dataOperacional;
    if (shiftSelect && !getLockedShiftInfo().isLocked) shiftSelect.value = shift;
    lastAutoDateShift = shift;
    render();

    const text = readBilingualText();
    if (!text.trim()) {
      showToast('Nada para encerrar: o resumo bilíngue está vazio.');
      return;
    }

    closingState.busy = true;
    renderClosingCard();
    let reportExisted = false;
    let reportQueued = false;
    try {
      const res = await DB.sendOrQueue({
        action: 'gravar_relatorio_turno',
        Data_Operacional: dataOperacional,
        Turno: shift,
        Resumo: text
      });
      reportExisted = Boolean(res && res.existed);
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      if (isNetworkError(err)) {
        // Offline: o relatório já entrou na fila do db.js. NÃO abortar:
        // a passagem precisa ser tentada também, para enfileirar junto
        // (generateHandoverForClosing trata NETWORK_ERROR e devolve
        // queued=true). Abortar aqui era o bug: relatório na fila,
        // passagem nunca tentada e a tela dizendo "nada foi passado".
        reportQueued = true;
      } else {
        closingState.busy = false;
        renderClosingCard();
        showToast(`Não consegui gravar o relatório final: ${msg || 'erro desconhecido'}. Nada foi passado ainda.`);
        return;
      }
    }

    try {
      const handover = await Estoque.generateHandoverForClosing({ shift, note: closingState.note });
      closingState.done = {
        destino: handover.destino,
        passagemId: handover.passagem?.id || null,
        updated: handover.updated,
        queued: reportQueued || handover.queued,
        reportExisted,
        text: handover.text
      };
      closingState.open = false;
      showToast(handover.queued || reportQueued
        ? 'Sem internet: relatório e passagem ficaram na fila do aparelho e serão enviados ao reconectar.'
        : `Turno encerrado e passado para o ${handover.destino}.`);
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      if (isNetworkError(err)) {
        // Defensivo: generateHandoverForClosing já converte offline em
        // queued=true; se um NETWORK_ERROR escapar, a passagem também
        // entrou na fila do db.js — a tela diz isso, não "falhou".
        let destino = 'próximo turno';
        try { destino = Estoque.getClosingData(shift)?.destino || destino; } catch (_) {}
        closingState.done = {
          destino,
          passagemId: null,
          updated: false,
          queued: true,
          reportExisted,
          text
        };
        closingState.open = false;
        showToast('Sem internet: relatório e passagem ficaram na fila do aparelho e serão enviados ao reconectar.');
      } else {
        showToast(`Relatório final ${reportQueued ? 'na fila offline' : 'gravado'}, mas a passagem falhou: ${msg || 'erro desconhecido'}. Toque em confirmar de novo — nada duplica.`);
      }
    } finally {
      closingState.busy = false;
      try { await DB.sincronizarLeitura(); } catch (_) {}
      render();
    }
  }

  function copyBilingualReport() {
    const box = el('cockpitBilingualCard');
    const text = box ? (box.value !== undefined ? box.value : box.textContent) : '';
    if (!text.trim()) return;
    copyText(text).then(() => showToast('Resumo Bilíngue (PT/ZH) copiado!'));
  }

  function getFilters() {
    const dateInput = el('cockpitDateFilter');
    const shiftSelect = el('cockpitShiftFilter');
    const { isLocked, lockedTurn } = getLockedShiftInfo();
    const targetShift = (isLocked && lockedTurn)
      ? lockedTurn
      : (shiftSelect ? normTurn(shiftSelect.value) : 'ALL');

    return {
      targetDate: (dateInput && dateInput.value) ? dateInput.value : defaultOperationalDate(),
      targetShift
    };
  }

  function filterRecordsList(includeVoided = false) {
    const { targetDate, targetShift } = getFilters();
    return latestRecords.filter((r) => {
      const isVoid = String(r.Status || '').toUpperCase() === 'ESTORNADO';
      if (!includeVoided && isVoid) return false;
      if (targetDate && normDate(r) !== targetDate) return false;
      if (targetShift !== 'ALL' && normTurn(r.Turno) !== targetShift) return false;
      return true;
    });
  }

  function buildLotStats(catalog) {
    const { targetDate, targetShift } = getFilters();
    const { isLocked, lockedTurn } = getLockedShiftInfo();
    const progressList = Array.isArray(latestContext.progressLots) ? latestContext.progressLots : [];
    const activeLots = Array.isArray(latestContext.activeLots) ? latestContext.activeLots : [];
    const validRecords = latestRecords.filter((r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return false;
      if (targetShift !== 'ALL' && normTurn(r.Turno) !== targetShift) return false;
      return true;
    });

    const movedOnTargetDate = new Set(
      validRecords
        .filter((r) => !targetDate || normDate(r) === targetDate)
        .map((r) => window.Util.chaveLote(r.Modelo_Base, r.Nome_Lote))
    );

    const map = new Map();

    // Lote herdado pendente (pacote 4): criado em outro turno mas
    // com saldo/componente devendo palete, ou movimentado na data
    // alvo pelo turno alvo, aparece neste Cockpit.
    // Passagem de turno (Eric 21/12/2026): lote herdado que o
    // turno alvo FINALIZOU na data operacional alvo (lote ou
    // material) também aparece, mesmo sem lançamento dele —
    // conta para quem finalizou, não para o turno dono.
    const matsFinalizadosHerdado = materiaisFinalizados();
    const lotesFinalizadosHerdado = lotesFinalizados();
    const herdadoVisivel = new Set(movedOnTargetDate);
    lotesFinalizadosHerdado.concat(matsFinalizadosHerdado).forEach((f) => {
      if (window.Util.finalizadoNoTurnoData(
        lotesFinalizadosHerdado, matsFinalizadosHerdado,
        f.modelo, f.nome, targetShift, targetDate)) {
        herdadoVisivel.add(window.Util.chaveLote(f.modelo, f.nome));
      }
    });
    progressList.forEach((p) => {
      if (window.Util.loteEstaFinalizado(lotesFinalizadosHerdado, p.Modelo_Base, p.Nome_Lote)) return;
      const pendente = (Array.isArray(p.Itens) ? p.Itens : []).some((it) =>
        Number(it.Saldo) > 0
        && !window.Util.materialEstaFinalizado(
          matsFinalizadosHerdado, p.Modelo_Base, p.Nome_Lote, it.Componente));
      if (pendente) herdadoVisivel.add(window.Util.chaveLote(p.Modelo_Base, p.Nome_Lote));
    });

    const ensureLot = (name, model, shift = '') => {
      const mKey = normModel(model);
      // Identidade canônica MODELO+CÓDIGO: duplicado antigo com
      // grafia diferente funde num cartão só, rótulo obrigatório.
      const lName = window.Util.rotuloLote(mKey, name);
      const sNorm = normTurn(shift);
      if (!lName || !mKey) return null;
      if (ehLoteEstoque(mKey, lName)) return null;
      const key = window.Util.chaveLote(mKey, lName);
      if (targetShift !== 'ALL' && sNorm !== 'ALL' && sNorm !== targetShift
        && !herdadoVisivel.has(key)) return null;
      if (!map.has(key)) {
        const def = catalog[mKey] || { total: 0, components: [] };
        map.set(key, {
          name: lName,
          model: mKey,
          shift: sNorm === 'ALL' ? '' : sNorm,
          totalMeta: def.total,
          items: def.components.map((c) => ({ name: c.name, meta: c.meta, sent: 0, received: 0, stock: 0 }))
        });
      }
      return map.get(key);
    };

    activeLots.forEach((l) => ensureLot(l.name || l.Nome_Lote, l.model || l.Modelo_Base, l.shift || l.Turno_Vinculado));

    if (progressList.length) {
      const progressVistos = new Set();
      progressList.forEach((p) => {
        // Mesmo progresso repetido no snapshot não soma duas vezes;
        // grafia diferente (outra linha) funde no mesmo cartão.
        const pKey = `${p.ID_Lote || ''}|${window.Util.chaveLote(p.Modelo_Base, p.Nome_Lote)}|` +
          String(p.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR');
        if (progressVistos.has(pKey)) return;
        progressVistos.add(pKey);
        const entry = ensureLot(p.Nome_Lote, p.Modelo_Base, p.Turno_Vinculado);
        if (!entry) return;
        if (Number(p.Total_Meta) > 0) entry.totalMeta = Number(p.Total_Meta);
        if (Array.isArray(p.Itens) && p.Itens.length) {
          // Grafias diferentes do mesmo lote podem vir como dois
          // progressos: funde somando enviado (meta é teto: max),
          // nunca sobrescreve o item já acumulado.
          p.Itens.forEach((it) => {
            const nome = String(it.Componente || '').trim();
            const atual = entry.items.find(
              (c) => window.Util.normNomeChave(c.name) === window.Util.normNomeChave(nome));
            if (atual) {
              atual.sent += Number(it.Enviado) || 0;
              atual.meta = Math.max(atual.meta, Number(it.Meta) || 0);
            } else {
              entry.items.push({
                name: nome,
                meta: Number(it.Meta) || 0,
                sent: Number(it.Enviado) || 0,
                received: 0,
                stock: 0
              });
            }
          });
        }
      });
    } else {
      // Progresso acumulado do lote (fallback sem snapshot):
      // item repetido em replay nao dobra o enviado acumulado.
      const itensVistosLote = new Set();
      validRecords.forEach((r) => {
        const itemId = String(r.ID_Apontamento || '');
        if (itemId && itensVistosLote.has(itemId)) return;
        if (itemId) itensVistosLote.add(itemId);
        const entry = ensureLot(r.Nome_Lote, r.Modelo_Base, r.Turno);
        if (!entry) return;
        const comp = entry.items.find((c) => window.Util.normNomeChave(c.name) === window.Util.normNomeChave(r.Componente));
        if (comp) comp.sent += Number(r.Qtd_Enviada) || 0;
        else entry.items.push({ name: String(r.Componente || '').trim(), meta: 0, sent: Number(r.Qtd_Enviada) || 0, received: 0, stock: 0 });
      });
    }

    const finalizados = lotesFinalizados();
    const matsFinalizados = materiaisFinalizados();
    map.forEach((lot) => {
      lot.finalizado = window.Util.loteEstaFinalizado(finalizados, lot.model, lot.name);
      // Quem fechou o lote (finalizar lote ou último material):
      // é esse turno que conta o concluído (Eric 21/12/2026).
      const fechamento = window.Util.fechamentoLote(
        finalizados, matsFinalizados, lot.model, lot.name);
      lot.fechadoPorTurno = fechamento ? normTurn(fechamento.turno) : '';
      lot.fechadoEm = fechamento ? fechamento.em : '';
      lot.items.forEach((it) => {
        it.materialFinalizado = window.Util.materialEstaFinalizado(matsFinalizados, lot.model, lot.name, it.name);
        // Finalizar o LOTE completa o progresso de todos os
        // componentes ate a meta (100% no cartao/relatorio, Eric
        // 15/12 18:21), sem viagem/palete novo no KPI.
        it.finalizado = it.materialFinalizado || lot.finalizado;
      });
    });

    // Enriquece cada item com os dados do Estoque (Entrado_Total e Em_Estoque).
    // Material finalizado completa o saldo de saida ate a meta na
    // leitura (Eric 14/12 19:18), sem viagem/lancamento: Piso,
    // progresso, KPI e relatorio contam meta/meta; recebido
    // acompanha para estoque nao negativar. Reabrir volta ao real
    // (sentReal/receivedReal guardam o lancado).
    map.forEach((lot) => {
      lot.items.forEach((it) => {
        const st = findStockEntry(lot.model, lot.name, it.name);
        const received = st ? (Number(st.Entrado_Total) || 0) : 0;
        const saldo = window.Util.saldoSaidaComponente({
          meta: it.meta, sent: it.sent, received, finalizado: it.finalizado
        });
        it.sentReal = saldo.sentReal;
        it.receivedReal = saldo.receivedReal;
        it.complementoSaida = saldo.complemento;
        it.sent = saldo.sent;
        it.received = saldo.received;
        it.stock = saldo.stock;
      });
    });

    return [...map.values()].filter((lot) => {
      if (targetShift !== 'ALL') {
        if (lot.shift && lot.shift !== targetShift
          && !herdadoVisivel.has(window.Util.chaveLote(lot.model, lot.name))) return false;
        if (isLocked && lockedTurn && !lot.shift) {
          const key = window.Util.chaveLote(lot.model, lot.name);
          const hasShiftActivity = validRecords.some(
            (r) => window.Util.chaveLote(r.Modelo_Base, r.Nome_Lote) === key
          );
          if (!hasShiftActivity) return false;
        }
      }
      if (lot.finalizado) return true;
      const hasDivergence = lot.items.some((c) => !c.finalizado && c.stock < 0);
      // Concluído por componente: excesso num item não quita falta em
      // outro (antes o agregado escondia o lote da lista).
      const shortfalls = shortfallsByComponent(lot.items);
      const isDone = shortfalls.metaByComponent > 0 &&
        shortfalls.balance === 0 && shortfalls.missingReceive === 0 && !hasDivergence;
      if (!isDone) return true;
      const key = window.Util.chaveLote(lot.model, lot.name);
      // Concluído por finalização de material do turno alvo na
      // data alvo aparece mesmo sem lançamento (caso EQE 573).
      return movedOnTargetDate.has(key) || herdadoVisivel.has(key);
    });
  }

  // B3 (P2): faixa "Atenção agora" no topo do cockpit.
  // Prioridade: frota crítica → frota em atenção → lote com divergência → tudo no trilho.
  // A divergência do lote é a mesma do cockpit: algum item com stock < 0 (enviado > recebido).
  let cockpitAttentionTimerStarted = false;
  // Destaque de divergência (11/12/2026): identidade do lote divergente
  // exibido na faixa (nome|modelo) — pulso só quando ela MUDA, nunca a
  // cada render nem quando só o tamanho do furo muda.
  let lastAttentionDivergenceId = '';
  // Cartão do lote mirado pelo "Ver lote": chave + até quando pisca.
  // Guardado fora do DOM para o flash sobreviver a um re-render do
  // realtime no meio da rolagem.
  const lotFlash = { key: '', until: 0 };

  function lotKeyOf(name, model) {
    return window.Util.chaveLote(model, name);
  }

  // "Ver lote": abre o bloco recolhível Progresso dos Lotes, desce até
  // o cartão exato do lote e pisca o destaque por ~2,4 s (o selo
  // "Divergência" e a barra vermelha ficam permanentes). Sem cartão
  // renderizado, cai para rolar até o bloco aberto.
  function revealLotCard(name, model) {
    const grid = document.getElementById('cockpitLotsGrid');
    if (!grid) return;
    const fold = grid.closest ? grid.closest('details.cockpit-fold') : null;
    if (fold && !fold.open) fold.open = true;
    const key = lotKeyOf(name, model);
    let card = null;
    grid.querySelectorAll('[data-lot-key]').forEach((node) => {
      if (!card && node.dataset.lotKey === key) card = node;
    });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = card || fold || grid;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: card ? 'center' : 'start' });
    if (!card) return;
    lotFlash.key = key;
    lotFlash.until = Date.now() + 2600;
    card.classList.remove('lot-highlight-flash');
    void card.offsetWidth; // reinicia a animação em clique repetido
    card.classList.add('lot-highlight-flash');
    if (card._lotFlashTimer) window.clearTimeout(card._lotFlashTimer);
    card._lotFlashTimer = window.setTimeout(() => {
      card.classList.remove('lot-highlight-flash');
      if (lotFlash.key === key) { lotFlash.key = ''; lotFlash.until = 0; }
    }, 2600);
  }

  // Avarias do filtro atual (data/turno do Cockpit). Só descrição
  // gravada; foto foi só para o WhatsApp. Coordenador vê, não registra.
  function avariasDoFiltro() {
    const { targetDate, targetShift } = getFilters();
    const rows = Array.isArray(latestContext.avarias) ? latestContext.avarias : [];
    return rows
      .filter((r) => String(r.data_ref || '').slice(0, 10) === targetDate)
      .filter((r) => targetShift === 'ALL' || normTurn(r.turno) === targetShift)
      .slice()
      .sort((a, b) => String(a.criado_em || '').localeCompare(String(b.criado_em || '')));
  }

  function cockpitAttentionItem(lots) {
    const { targetShift } = getFilters();
    let fleetAtt = null;
    try {
      if (window.Frota && typeof window.Frota.getFleetAttention === 'function') {
        fleetAtt = window.Frota.getFleetAttention(targetShift);
      }
    } catch (err) { fleetAtt = null; }
    if (fleetAtt && fleetAtt.kind !== 'clear') return { kind: fleetAtt.kind, fleet: fleetAtt, lot: null };
    let worstLot = null;
    let worstItem = null;
    let worstGap = 0;
    lots.forEach((lot) => {
      if (lot.finalizado) return;
      // material finalizado nao dispara faixa de divergencia
      lot.items.forEach((it) => {
        if (!it.finalizado && it.stock < 0 && Math.abs(it.stock) > worstGap) {
          worstGap = Math.abs(it.stock);
          worstLot = lot;
          worstItem = it;
        }
      });
    });
    if (worstLot) {
      return { kind: 'divergence', fleet: fleetAtt, lot: { name: worstLot.name, model: worstLot.model, item: worstItem.name, sent: worstItem.sent, received: worstItem.received, gap: worstGap } };
    }
    return { kind: 'clear', fleet: fleetAtt, lot: null };
  }

  function cockpitAttentionStripHtml(item, scopeLabel, pulseDivergence) {
    const avarias = avariasDoFiltro();
    const avariaLine = avarias.length
      ? `<div class="u-1211f5fd">${iconSvg('triangle-alert', 14)} ${avarias.length} avaria(s) registrada(s) neste turno — descrição no relatório do turno.</div>`
      : '';
    // Ciclo orfao (fonte unica em viagem x parada): fora da
    // contagem, alerta de saneamento para a lideranca.
    const orfaos = (item.fleet && item.fleet.orfaos) || [];
    const orfaoLine = orfaos.length
      ? `<div class="u-1211f5fd">${iconSvg('triangle-alert', 14)} Saneamento: ${orfaos.length} ciclo(s) órfão(s) fora da contagem (${orfaos.slice(0, 4).map((o) => `Frota ${escapeHtml(o.frota || '?')}${o.motorista ? ` · ${escapeHtml(o.motorista)}` : ''}`).join('; ')}${orfaos.length > 4 ? ` e mais ${orfaos.length - 4}` : ''}) — liderança conferir e fechar o ciclo antigo.</div>`
      : '';
    const label = `Atenção agora · ${scopeLabel}`;
    if (item.kind === 'clear') {
      const n = item.fleet ? item.fleet.emViagemCount : 0;
      const e2 = item.fleet && item.fleet.entregas2Aguardando
        ? ` · ${item.fleet.entregas2Aguardando} entrega 2 aguardando` : '';
      return `<article class="card card-hero attention-strip attention-clear">
        <div class="attention-strip-inner">
          <div>
            <div class="u-97a34db3">${escapeHtml(label)}</div>
            <strong class="u-fd91441e">${iconSvg('circle-check', 18)} Tudo no trilho — nenhuma frota perto do limite e nenhum lote com divergência${n ? ` (${n} em viagem${e2})` : ''}.</strong>
            ${avariaLine}
            ${orfaoLine}
          </div>
        </div>
      </article>`;
    }
    if (item.kind === 'divergence') {
      const lot = item.lot;
      return `<article class="card card-hero attention-strip attention-divergence${pulseDivergence ? ' attention-pulse-once' : ''}">
        <div class="attention-strip-inner">
          <div>
            <div class="u-97a34db3">${escapeHtml(label)}</div>
            <strong class="u-fd91441e">${iconSvg('triangle-alert', 18)} Lote ${escapeHtml(lot.name)} · ${escapeHtml(lot.model)} com divergência — ${escapeHtml(lot.item)}: enviado ${lot.sent}, recebido ${lot.received}.</strong>
            <div class="u-00ac3a03">Conferir o lançamento antes de fechar o turno.</div>
            ${avariaLine}
            ${orfaoLine}
          </div>
          <button type="button" class="button" data-attention-action="lote" data-lot-name="${escapeHtml(lot.name)}" data-lot-model="${escapeHtml(lot.model)}">Ver lote</button>
        </div>
      </article>`;
    }
    const att = item.fleet;
    const sub = `Saída ${att.transitoMin}m + Descarga ${att.descargaMin}m + Retorno ${att.retornoMin}m · Maior retenção: ${escapeHtml(att.bottleneckStage)}`;
    if (item.kind === 'critical') {
      return `<article class="card card-hero attention-strip attention-critical">
        <div class="attention-strip-inner">
          <div>
            <div class="u-97a34db3">${escapeHtml(label)}</div>
            <strong class="u-fd91441e">${iconSvg('siren', 18)} Frota ${escapeHtml(att.frota)} a ${att.totalMin} min — atraso a partir de 50 min (+${att.overMin} min) · ${escapeHtml(att.motorista)}</strong>
            <div class="u-00ac3a03">${sub}</div>
            ${avariaLine}
            ${orfaoLine}
          </div>
          <button type="button" class="button button-danger" data-attention-action="frota">Ver frota</button>
        </div>
      </article>`;
    }
    return `<article class="card card-hero attention-strip attention-warn">
      <div class="attention-strip-inner">
        <div>
          <div class="u-97a34db3">${escapeHtml(label)}</div>
          <strong class="u-fd91441e">${iconSvg('triangle-alert', 18)} Frota ${escapeHtml(att.frota)} a ${att.totalMin} min de ciclo — faltam ${att.minLeft} min para 50 · ${escapeHtml(att.motorista)}</strong>
          <div class="u-00ac3a03">${sub}</div>
          ${orfaoLine}
        </div>
        <button type="button" class="button" data-attention-action="frota">Ver frota</button>
      </div>
    </article>`;
  }

  function ensureCockpitAttentionStripHost() {
    let host = document.getElementById('cockpitAttentionStrip');
    if (host) return host;
    const view = el('cockpitView');
    if (!view) return null;
    host = document.createElement('div');
    host.id = 'cockpitAttentionStrip';
    host.className = 'attention-strip-host';
    host.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-attention-action]') : null;
      if (!btn) return;
      if (btn.dataset.attentionAction === 'frota') {
        const navBtn = document.querySelector('[data-view="frotas"]');
        if (navBtn) navBtn.click();
      } else if (btn.dataset.attentionAction === 'lote') {
        revealLotCard(btn.dataset.lotName, btn.dataset.lotModel);
      }
    });
    view.insertAdjacentElement('afterbegin', host);
    return host;
  }

  // B3 (P2): atualiza a faixa só quando o conteúdo muda (nunca "pisca").
  function updateCockpitAttentionStrip(lots) {
    const host = ensureCockpitAttentionStripHost();
    if (!host) return;
    const { targetShift } = getFilters();
    const scopeLabel = targetShift === 'ALL' ? 'Todos os Turnos' : targetShift;
    const item = cockpitAttentionItem(lots);
    const avariaCount = avariasDoFiltro().length;
    const orfaoCount = (item.fleet && item.fleet.orfaos) ? item.fleet.orfaos.length : 0;
    const emViagemCount = item.fleet ? (item.fleet.emViagemCount || 0) : 0;
    const key = item.kind === 'clear'
      ? `clear|${emViagemCount}|orf${orfaoCount}|${scopeLabel}|av${avariaCount}`
      : item.kind === 'divergence'
        ? `divergence|${item.lot.name}|${item.lot.model}|${item.lot.gap}|orf${orfaoCount}|${scopeLabel}|av${avariaCount}`
        : `${item.kind}|${item.fleet.frota}|${item.fleet.totalMin}|${emViagemCount}|orf${orfaoCount}|${scopeLabel}|av${avariaCount}`;
    if (host.dataset.attentionKey === key) return;
    host.dataset.attentionKey = key;
    // Pulso único só quando um lote divergente NOVO entra na faixa
    // (identidade nome|modelo). Mesmo lote com furo maior re-renderiza
    // sem pulsar; divergência que some e volta pulsa de novo.
    const divergenceId = item.kind === 'divergence' ? lotKeyOf(item.lot.name, item.lot.model) : '';
    const pulseDivergence = !!divergenceId && divergenceId !== lastAttentionDivergenceId;
    lastAttentionDivergenceId = divergenceId;
    const html = cockpitAttentionStripHtml(item, scopeLabel, pulseDivergence);
    if (!host.innerHTML.trim()) { host.innerHTML = html; return; }
    host.classList.add('attention-swapping');
    if (host._attentionTimer) window.clearTimeout(host._attentionTimer);
    host._attentionTimer = window.setTimeout(() => {
      host.innerHTML = html;
      host.classList.remove('attention-swapping');
    }, 100);
  }

  // B3 (P2): recalcula a faixa a cada minuto — o número e a banda mudam com o tempo.
  function refreshCockpitAttentionStrip() {
    const view = el('cockpitView');
    if (!view || view.hidden) return;
    const catalog = catalogMap(latestContext);
    updateCockpitAttentionStrip(buildLotStats(catalog));
  }

  function computeMetrics(dayRecords, lots) {
    const { targetDate, targetShift } = getFilters();
    // Totais do relatório = operador + correcoes + apoio (Eric
    // 14/12 18:00), mesma base do KPI do Cockpit.
    const conferido = resumoConferido(dayRecords);
    const todayPallets = conferido.totalPaletes;
    const totalTrips = conferido.totalViagens;

    let totalMeta = 0;
    let totalSent = 0;
    let totalReceived = 0;
    let doneLots = 0;

    const lotRows = lots.map((l, idx) => {
      // Saldo efetivo: material finalizado conta saida completa
      // ate a meta (sem viagem/lancamento); reabrir volta ao real.
      const efetivos = l.items.map((c) => window.Util.saldoSaidaComponente(c));
      const sent = efetivos.reduce((s, c) => s + c.sent, 0);
      const received = efetivos.reduce((s, c) => s + c.received, 0);
      const meta = l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      // Saldo/falta do lote = soma por componente (igual PNG/Cobrança).
      const { balance, missingReceive } = shortfallsByComponent(l.items);
      const stockPhysical = received - sent;
      const pctNum = meta > 0 ? Math.min(100, (sent / meta) * 100) : 0;
      const recvPctNum = meta > 0 ? Math.min(100, (received / meta) * 100) : 0;
      const isDone = lotSentComplete(l.items) || Boolean(l.finalizado);
      // Exclusividade da passagem (Eric 21/12/2026): lote que só
      // fechou porque OUTRO turno finalizou (lote ou último
      // material) não conta como concluído neste relatório — a
      // linha continua visível com o progresso real, só o
      // doneLots migra para quem finalizou. Lote completo pelo
      // envio real (sem depender de finalização) conta para
      // quem movimentou, como antes.
      const completoPeloEnvioReal = l.items.some((c) => (Number(c.meta) || 0) > 0)
        && l.items.every((c) => (Number(c.meta) || 0) <= 0
          || (Number(c.sentReal !== undefined ? c.sentReal : c.sent) || 0) >= Number(c.meta));
      const fechadoPorOutroTurno = !completoPeloEnvioReal
        && Boolean(l.fechadoPorTurno)
        && targetShift !== 'ALL' && l.fechadoPorTurno !== targetShift;
      const contaConcluido = isDone && !fechadoPorOutroTurno;
      if (contaConcluido) doneLots += 1;
      totalMeta += meta;
      totalSent += sent;
      totalReceived += received;

      return {
        index: String(idx + 1).padStart(2, '0'),
        name: l.name,
        model: l.model,
        shift: l.shift,
        label: window.Util.rotuloLote(l.model, l.name),
        meta,
        sent,
        received,
        stockPhysical,
        balance,
        missingReceive,
        pctNum,
        pctText: `${pctNum % 1 === 0 ? pctNum.toFixed(0) : pctNum.toFixed(1).replace('.', ',')}%`,
        recvPctNum,
        recvPctText: `${recvPctNum % 1 === 0 ? recvPctNum.toFixed(0) : recvPctNum.toFixed(1).replace('.', ',')}%`,
        isDone,
        contaConcluido,
        fechadoPorTurno: l.fechadoPorTurno || '',
        items: l.items.map((c) => {
          const saldo = window.Util.saldoSaidaComponente(c);
          return {
            name: c.name,
            zh: translateComponentZh(c.name),
            meta: saldo.meta,
            sent: saldo.sent,
            received: saldo.received,
            stock: saldo.stock,
            finalizado: Boolean(c.finalizado),
            balance: saldo.balance,
            missingReceive: saldo.missingReceive
          };
        }),
        finalizado: Boolean(l.finalizado),
        status: l.finalizado ? 'FINALIZADO / 已结束' : (isDone ? 'CONCLUÍDO / 已完成' : (sent > 0 ? 'EM ANDAMENTO / 进行中' : 'PENDENTE / 待发'))
      };
    });

    const openLots = lotRows.filter((r) => !r.isDone);
    const openLotsMeta = openLots.reduce((s, r) => s + r.meta, 0);
    const openLotsSent = openLots.reduce((s, r) => s + r.sent, 0);
    const openLotsBalance = openLots.reduce((s, r) => s + r.balance, 0);

    // Métricas específicas do Estoque / Cobrança de Recebimento
    const chargeLots = lotRows.filter((r) => !r.finalizado && (r.missingReceive > 0 || r.items.some((it) => !it.finalizado && it.stock < 0)));
    const totalMissingReceive = lotRows.filter((r) => !r.finalizado).reduce((s, r) => s + r.missingReceive, 0);
    const totalStockPhysical = lotRows.reduce((s, r) => s + r.stockPhysical, 0);

    const divergences = [];
    lotRows.forEach((r) => {
      if (r.finalizado) return;
      r.items.forEach((it) => {
        if (!it.finalizado && it.stock < 0) {
          divergences.push({
            lotLabel: r.label,
            component: it.name,
            zh: it.zh,
            sent: it.sent,
            received: it.received,
            diff: it.stock
          });
        }
      });
    });

    const avulsoPool = getStockSaldos()
      .filter((s) => {
        if (String(s.Nome_Lote || '').toUpperCase() !== 'AVULSO' || Number(s.Entrado_Total) <= 0) return false;
        if (targetShift !== 'ALL' && s.Turno_Vinculado && normTurn(s.Turno_Vinculado) !== 'ALL') {
          return normTurn(s.Turno_Vinculado) === targetShift;
        }
        return true;
      })
      .map((s) => ({
        model: normModel(s.Modelo_Base),
        component: String(s.Componente || '').trim(),
        zh: translateComponentZh(s.Componente),
        qty: Number(s.Entrado_Total) || 0
      }));

    // Total = soma dos saldos por lote/componente, nunca
    // max(0, metaTotal − enviadoTotal): excesso num lote não paga a
    // falta de outro. (totalMissingReceive acima já soma por lote.)
    const balance = lotRows.filter((r) => !r.finalizado).reduce((s, r) => s + r.balance, 0);
    const reconciliacaoViagens = viagensReconciliacao(dayRecords);
    // Em aberto = linha não concluída. Lote fechado por outro
    // turno não é concluído daqui nem pendência daqui: sai das
    // duas contas (exclusividade, Eric 21/12/2026).
    const pendingLots = lotRows.filter((r) => !r.isDone).length;
    const pctNum = totalMeta > 0 ? Math.min(100, (totalSent / totalMeta) * 100) : 0;
    const pctStr = pctNum.toFixed(1).replace('.', ',');

    let activeHours = 1;
    const viagensBase = conferido.viagens || [];
    if (viagensBase.length > 1) {
      const times = viagensBase
        .map((v) => v.horarioMs)
        .filter((t) => t !== null && t !== undefined && !Number.isNaN(t))
        .sort((a, b) => a - b);
      if (times.length >= 2) {
        const diffHours = (times[times.length - 1] - times[0]) / 3600000;
        activeHours = Math.min(8, Math.max(1, diffHours));
      }
    }
    const palletsPerHour = todayPallets > 0 ? Math.round(todayPallets / activeHours) : 0;
    const tripsPerHour = totalTrips > 0 ? totalTrips / activeHours : 0;

    return {
      targetDate,
      shiftDisplay: targetShift === 'ALL' ? 'Geral' : targetShift,
      coordinator: latestContext.coordinator || '—',
      leadership: latestContext.leadership || '—',
      responsible: latestContext.operator || '—',
      totalMeta,
      totalSent,
      totalReceived,
      totalStockPhysical,
      totalMissingReceive,
      todayPallets,
      balance,
      doneLots,
      pendingLots,
      totalLots: lots.length,
      pctStr,
      palletsPerHour,
      tripsPerHour,
      totalTrips,
      conferido,
      reconciliacaoViagens,
      lotRows,
      openLots,
      openLotsMeta,
      openLotsSent,
      openLotsBalance,
      chargeLots,
      divergences,
      avulsoPool
    };
  }

  // =====================================================================
  // Relatórios PNG (11/12/2026): Relatório do Turno (geral), Pendências
  // do Piso e Cobrança de Estoque na mesma linguagem bilíngue PT/ZH.
  // O desenho mora em relatorio-png.js (templates aprovados pelo Eric);
  // aqui ficam os dados reais do dashboard, o complemento editável da
  // liderança/suporte e a prova (passagem/relatório final gravados).
  // =====================================================================
  const COMPLEMENTO_STORAGE_KEY = 'byd_relatorio_complemento_v1';
  const complementoState = { key: '', texto: '', autor: '', atualizadoEm: '' };
  let reportGenerating = false;

  function pctTxt(frac) {
    const v = Math.max(0, Math.min(1, frac || 0)) * 100;
    return `${v.toFixed(1).replace('.', ',')}%`;
  }

  function timeHM(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function durationTxt(minutes) {
    if (!minutes || minutes <= 0) return '—';
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
  }

  function shiftLetter(shiftDisplay) {
    const m = String(shiftDisplay || '').match(/([ABC])\s*$/i);
    return m ? m[1].toUpperCase() : '—';
  }

  function shiftHoursLabel(shiftDisplay) {
    const letter = shiftLetter(shiftDisplay);
    if (letter === 'A') return '06:00–14:40';
    if (letter === 'B') return '14:35–23:15';
    if (letter === 'C') return '23:15–06:00';
    return 'todos os turnos';
  }

  function reportConfig() {
    if (typeof DB !== 'undefined' && typeof DB.getCachedConfigFrota === 'function') {
      return DB.getCachedConfigFrota() || {};
    }
    return {};
  }

  // Faixas ja declaradas nos inputs de Frotas (max=30/motorista,
  // max=300/dia; padroes 6 e 56). Valor gravado fora da faixa
  // (ex.: 999, negativo, fracionario) nao entra no relatorio:
  // cai para o fallback valido, nunca propaga o numero absurdo.
  function metaValida(valor, maximo, padrao) {
    const n = Number(valor);
    return Number.isInteger(n) && n >= 1 && n <= maximo ? n : padrao;
  }

  function metaIndividualForShift(shiftDisplay) {
    if (window.Frota && typeof window.Frota.getMetaForShift === 'function') {
      return metaValida(window.Frota.getMetaForShift(shiftDisplay), 30, 6);
    }
    const cfg = reportConfig();
    return metaValida(cfg[shiftDisplay], 30, metaValida(cfg.meta_viagens_turno, 30, 6));
  }

  function metaDiaForShift(shiftDisplay) {
    const cfg = reportConfig();
    if (shiftDisplay === 'Geral' || shiftDisplay === 'ALL') {
      // Geral soma A+B+C, cada parcela validada (invalida = 56).
      return ['Dia Turno A', 'Dia Turno B', 'Dia Turno C']
        .reduce((s, k) => s + metaValida(cfg[k], 300, 56), 0);
    }
    if (window.Frota && typeof window.Frota.getMetaDiaForShift === 'function') {
      return metaValida(window.Frota.getMetaDiaForShift(shiftDisplay), 300, 56);
    }
    return metaValida(cfg[`Dia ${shiftDisplay}`], 300, metaValida(cfg.meta_viagens_dia, 300, 56));
  }

  // Relatorio "presente" = data alvo e a data operacional corrente
  // do turno (Turno C antes das 09:00 pertence a ontem). No Geral,
  // quem define o dia operacional corrente e o Turno C (madrugada
  // ainda e o dia anterior). Data passada/futura nao recebe dado
  // do presente (atencao de frota atual, horas ate agora).
  function reportIsPresent(m, now = new Date()) {
    if (!m || !m.targetDate) return false;
    const shift = (m.shiftDisplay === 'Geral' || m.shiftDisplay === 'ALL')
      ? 'Turno C' : m.shiftDisplay;
    return m.targetDate === window.Util.operationalDate(shift, now, 9);
  }

  function findPassagemOrigem(date, shiftDisplay) {
    if (typeof DB === 'undefined' || typeof DB.getCachedPassagens !== 'function') return null;
    return (DB.getCachedPassagens() || [])
      .filter((p) => p.Data_Operacional === date &&
        (shiftDisplay === 'Geral' || normTurn(p.Turno_Origem) === shiftDisplay))
      .sort((a, b) => String(b.Gerado_Em || '').localeCompare(String(a.Gerado_Em || '')))[0] || null;
  }

  function reportProof(m) {
    const shift = m.shiftDisplay;
    const passagem = findPassagemOrigem(m.targetDate, shift);
    const relatorio = shift === 'Geral' ? null : findSavedReport(m.targetDate, shift);
    return { passagem, relatorio, fechado: Boolean(passagem || relatorio) };
  }

  function reportHeaderData(m, titulo, tituloZh, carimbo, carimboZh, carimboCor, seloCurto) {
    const letra = shiftLetter(m.shiftDisplay);
    return {
      turnoLetra: letra,
      // Selo ao lado do título no topo (Eric 14/12): turno atual
      // bilíngue; no Geral, selo "Geral · 全班次".
      turno: letra !== '—' ? `Turno ${letra}` : 'Geral',
      turnoZh: letra !== '—' ? `${letra}班` : '全班次',
      titulo,
      tituloZh,
      responsaveis: [
        ['COORDENADOR', '协调员', m.coordinator],
        ['LIDERANÇA', '班长', m.leadership],
        ['SUPORTE', '支持', m.responsible]
      ],
      carimbo: [carimbo, carimboZh],
      carimboCor,
      // Turno já vai no selo ao lado do título; aqui ficam data e
      // horário do turno, sem repetir o nome do turno.
      dataLinha: `${(() => { const p = String(m.targetDate || '').split('-').map(Number); const d = p.length === 3 ? window.Util.instanteHoraBahia(p[0], p[1], p[2], 12, 0) : new Date(NaN); return Number.isNaN(d.getTime()) ? formatBrDate(m.targetDate) : window.Util.formatarDataHora(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); })()}${letra !== '—' ? ` · ${shiftHoursLabel(m.shiftDisplay)}` : ''}`,
      ...(seloCurto ? {
        selo: 'PREENCHIMENTO AUTOMÁTICO · FONTE: DASHBOARD',
        seloZh: '自动填写 · 数据来源：看板'
      } : {})
    };
  }

  function worstOpenLot(m) {
    const open = (m.openLots || []).filter((l) => l.balance > 0);
    if (!open.length) return null;
    return open.slice().sort((a, b) => (a.pctNum - b.pctNum) || (b.balance - a.balance))[0];
  }

  function fleetAttentionForReport(m) {
    // Atencao de frota e do presente: PNG de ontem/futuro nao
    // herda o ciclo que esta rodando agora.
    if (!reportIsPresent(m)) return null;
    try {
      if (window.Frota && typeof window.Frota.getFleetAttention === 'function') {
        const shift = m.shiftDisplay === 'Geral' ? 'ALL' : m.shiftDisplay;
        const att = window.Frota.getFleetAttention(shift);
        if (att && att.kind !== 'clear') return att;
      }
    } catch (_) {}
    return null;
  }

  function generalException(m, pal) {
    const att = fleetAttentionForReport(m);
    if (att && att.kind === 'critical') {
      return {
        texto: `Atenção: frota ${att.frota} a ${att.totalMin} min de ciclo — atraso a partir de 50 min (+${att.overMin} min).`,
        textoZh: `注意：${att.frota}号车周期${att.totalMin}分钟 — 50分钟起计延误（+${att.overMin}分钟）。`,
        cor: pal.red
      };
    }
    if (m.divergences && m.divergences.length) {
      const d = m.divergences[0];
      return {
        texto: `Atenção: divergência no lote ${d.lotLabel} · ${d.component} — enviado ${d.sent}, recebido ${d.received} (furo de ${Math.abs(d.diff)}).`,
        textoZh: `注意：${d.lotLabel}批次·${d.zh}账实不符 — 已发${d.sent}，已收${d.received}（缺口${Math.abs(d.diff)}）。`,
        cor: pal.red
      };
    }
    const worst = worstOpenLot(m);
    if (worst) {
      return {
        texto: `Atenção: lote ${worst.name} · ${worst.model} a ${pctTxt(worst.pctNum / 100)} — ${worst.balance} paletes de saldo, maior atraso do turno.`,
        textoZh: `注意：${worst.name}批次·${worst.model}仅完成${pctTxt(worst.pctNum / 100)} — 待发${worst.balance}托盘，为本班最大延误。`,
        cor: pal.amber
      };
    }
    return {
      texto: 'Tudo no trilho — sem divergência, sem gargalo de frota.',
      textoZh: '一切正常 — 无库存差异，无车辆瓶颈。',
      cor: pal.green
    };
  }

  // Motoristas do relatório (correção 14/12/2026): a linha NASCE só
  // das Frotas — do ciclo ou do motorista DISPONÍVEL em
  // frotas_patio (assumiu a frota, ainda sem ciclo: entra com
  // viagens/paletes zerados e horas do início). Nome/frota nunca
  // vêm do apontamento do operador (nome divergente duplicava a
  // mesma pessoa no PNG). Eventos INICIO/PASSAGEM só enriquecem
  // horas de quem já tem linha. Viagens/paletes por motorista =
  // base conferida (pares + apoio, sem paletes no apoio): o
  // lançamento do operador só contabiliza quando casa, na janela
  // de tempo, com o ciclo do motorista da frota selecionada, e o
  // crédito vai ao motorista do ciclo. Apontamento sem ciclo não
  // entra na tabela.
  // Marco que não existe vira "sem registro" — horário nunca é inventado.
  function buildReportDrivers(m, dayRecords, fechado) {
    const { targetDate, targetShift } = getFilters();
    const eventos = (typeof DB !== 'undefined' && typeof DB.getCachedMotoristaEventos === 'function')
      ? (DB.getCachedMotoristaEventos() || []) : [];
    const patio = (typeof DB !== 'undefined' && typeof DB.getCachedFrotasPatio === 'function')
      ? (DB.getCachedFrotasPatio() || []) : [];
    const ciclos = (typeof DB !== 'undefined' && typeof DB.getCachedCiclosViagens === 'function')
      ? (DB.getCachedCiclosViagens() || []) : [];

    const inShift = (turno) => targetShift === 'ALL' || normTurn(turno) === targetShift;
    // Identidade unica (Eric 14/12, duplicidade do Jucie): ciclo/
    // disponivel/evento com nome curto linka ao nome completo
    // unico do mesmo primeiro nome, igual ao Cockpit/Frotas.
    const conferido = (m && m.conferido) || resumoConferido(dayRecords);
    const disponiveis = window.Util.motoristasDisponiveisRelatorio(patio, { targetDate, targetShift });
    const registroNomes = [];
    ciclos.filter((c) => c.data_ref === targetDate && inShift(c.turno))
      .forEach((c) => registroNomes.push({ nome: c.motorista, frota: c.frota }));
    Object.values(conferido.porMotorista).forEach((r) => registroNomes.push({ nome: r.nome, frota: r.frota }));
    disponiveis.forEach((d) => registroNomes.push({ nome: d.nome, frota: d.frota }));
    eventos.filter((e) => e.data_operacional === targetDate && inShift(e.turno))
      .forEach((e) => registroNomes.push({ nome: e.motorista, frota: e.frota }));
    patio.forEach((f) => {
      if (f.motorista_atual) registroNomes.push({ nome: f.motorista_atual, frota: f.frota });
      if (f.ultimo_motorista) registroNomes.push({ nome: f.ultimo_motorista, frota: f.frota });
    });
    const resolverNome = (nome, frota) => {
      const bruto = String(nome || '').trim().toUpperCase();
      if (!bruto || !window.Util.resolverNomeMotorista) return bruto;
      return window.Util.resolverNomeMotorista(bruto, frota, registroNomes).nome || bruto;
    };
    // Tempos fonte unica (Eric 16/12): lead SAIR->CONCLUIR,
    // cobertura, atrasos e horas por intervalos vem do Util.
    let tempos = null;
    try {
      tempos = window.Util.resumoTemposMotoristas(ciclos, eventos, {
        targetDate, targetShift, fechado,
        presente: reportIsPresent(m, new Date()),
        resolverNome: (nome, frota) => resolverNome(nome, frota)
      });
    } catch (_) { tempos = null; }
    // Chave de exibicao por matricula (Eric 16/12): homonimo de
    // nome completo identico nao funde linha/tempos/viagens.
    // Legado sem matricula funde na matricula conhecida so quando
    // o nome resolvido tem UMA matricula no recorte; com duas ou
    // mais, fica linha propria pelo nome (nao credita errado).
    const matriculasPorNome = new Map();
    const registrarMatricula = (nome, frota, matricula) => {
      const mat = String(matricula || '').trim();
      if (!mat) return;
      const resolvido = resolverNome(nome, frota);
      if (!resolvido) return;
      if (!matriculasPorNome.has(resolvido)) matriculasPorNome.set(resolvido, new Set());
      matriculasPorNome.get(resolvido).add(mat);
    };
    ciclos.filter((c) => c.data_ref === targetDate && inShift(c.turno))
      .forEach((c) => registrarMatricula(c.motorista, c.frota, c.matricula));
    Object.values(conferido.porMotorista)
      .forEach((r) => registrarMatricula(r.nome, r.frota, r.matricula));
    if (tempos) tempos.lista.forEach((t) => registrarMatricula(t.nome, t.frota, t.matricula));
    disponiveis.forEach((d) => registrarMatricula(d.nome, d.frota, d.matricula));
    eventos.filter((e) => e.data_operacional === targetDate && inShift(e.turno))
      .forEach((e) => registrarMatricula(e.motorista, e.frota, e.matricula));
    patio.forEach((f) => registrarMatricula(f.motorista_atual, f.frota, f.matricula_atual));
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
    const temposDaChave = (chave) => {
      const linhas = temposPorChave.get(chave) || [];
      if (!linhas.length) return null;
      const soma = (campo) => linhas.reduce((acc, t) => acc + (Number(t[campo]) || 0), 0);
      const comHoras = linhas.filter((t) => t.horasMin !== null);
      return {
        ciclosConcluidos: soma('ciclosConcluidos'),
        leadMedioMin: soma('leadMedidos') > 0
          ? Math.round(soma('leadSomaMin') / soma('leadMedidos')) : null,
        coberturaLead: soma('ciclosConcluidos') > 0
          ? { medidos: soma('leadMedidos'), total: soma('ciclosConcluidos') } : null,
        atrasos50: soma('atrasos50'),
        horasMin: comHoras.length
          ? comHoras.reduce((acc, t) => acc + t.horasMin, 0) : null,
        inicioIso: linhas.map((t) => t.inicioIso).filter(Boolean).sort()[0] || '',
        passagemIso: linhas.map((t) => t.passagemIso).filter(Boolean).sort().pop() || '',
        semPassagem: linhas.some((t) => t.semPassagem)
      };
    };
    const byDriver = new Map();
    const ensure = (nome, frota, matricula) => {
      const identidade = chaveMotorista(nome, frota, matricula);
      const key = identidade.chave;
      if (!key) return null;
      if (!byDriver.has(key)) {
        byDriver.set(key, {
          nome: identidade.nome, matricula: identidade.matricula, chave: key,
          frota: '', inicioIso: '', passagemIso: '',
          viagens: 0, paletes: 0,
          ciclosConcluidos: 0, cicloMinTotal: 0, ocorrencias: 0, atrasos: 0,
          primeiraAtividadeIso: ''
        });
      }
      return byDriver.get(key);
    };

    ciclos
      .filter((c) => c.data_ref === targetDate && inShift(c.turno) && c.status !== 'ESTORNADA')
      .forEach((c) => {
        const d = ensure(c.motorista, c.frota, c.matricula);
        if (!d) return;
        if (c.frota) d.frota = c.frota;
        if (c.inicio_carregamento && (!d.primeiraAtividadeIso || c.inicio_carregamento < d.primeiraAtividadeIso)) {
          d.primeiraAtividadeIso = c.inicio_carregamento;
        }
        const entries = String(c.ocorrencia || '').split(/\s*\|\s*/).map((s) => s.trim())
          .filter((e) => e && !/^\[(PASSAGEM AUTOMÁTICA|DESCARGA HERDADA|ENTREGA 2 HERDADA)/.test(e));
        d.ocorrencias += entries.length || (entries.length === 0 && !String(c.ocorrencia || '').includes('[PASSAGEM AUTOMÁTICA') && c.houve_ocorrencia === 'Sim' ? 1 : 0);
      });

    // Contagem do operador + correcoes + apoio credita viagem e
    // paletes ao motorista do lancamento/correcao; apoio so viagem.
    // Garante a linha mesmo sem ciclo nas Frotas.
    Object.values(conferido.porMotorista).forEach((resumo) => {
      const d = ensure(resumo.nome, resumo.frota, resumo.matricula);
      if (d && !d.frota && resumo.frota) d.frota = resumo.frota;
    });
    conferido.apoioCiclos.forEach((ciclo) => {
      const d = ensure(ciclo.motorista, ciclo.frota, ciclo.matricula);
      if (d && !d.frota && ciclo.frota) d.frota = ciclo.frota;
    });
    Object.values(conferido.porMotorista).forEach((resumo) => {
      const d = byDriver.get(chaveMotorista(resumo.nome, resumo.frota, resumo.matricula).chave);
      if (!d) return;
      // Soma, nao sobrescreve: nome curto + completo resolvendo
      // para a mesma linha nao podem apagar viagens/paletes.
      d.viagens += resumo.viagens;
      d.paletes += resumo.paletes;
    });

    // Disponível nas Frotas conta no relatório mesmo sem ciclo:
    // cria a linha (0 viagens / 0 paletes, horas do etapa_inicio)
    // antes dos eventos, para o INICIO poder enriquecer o início.
    // Quem já tem ciclo não ganha início novo de retorno: o
    // etapa_inicio só vira início se não for posterior à primeira
    // atividade (mesma regra do fallback abaixo).
    disponiveis
      .forEach((disp) => {
        const existed = byDriver.has(chaveMotorista(disp.nome, disp.frota, disp.matricula).chave);
        const d = ensure(disp.nome, disp.frota, disp.matricula);
        if (!d) return;
        if (!d.frota && disp.frota) d.frota = disp.frota;
        if (!d.inicioIso && disp.inicioIso &&
            (!existed || !d.primeiraAtividadeIso || disp.inicioIso <= d.primeiraAtividadeIso)) {
          d.inicioIso = disp.inicioIso;
        }
      });

    eventos
      .filter((e) => e.data_operacional === targetDate && inShift(e.turno))
      .forEach((e) => {
        const d = byDriver.get(chaveMotorista(e.motorista, e.frota, e.matricula).chave);
        if (!d) return;
        if (e.frota && !d.frota) d.frota = e.frota;
        if (e.tipo === 'INICIO' && (!d.inicioIso || e.registrado_em < d.inicioIso)) {
          d.inicioIso = e.registrado_em;
        }
        if (e.tipo === 'PASSAGEM' && (!d.passagemIso || e.registrado_em > d.passagemIso)) {
          d.passagemIso = e.registrado_em;
        }
      });

    // Fallback frotas_patio: passagem preservada em ultimo_motorista +
    // etapa_inicio; início só se DISPONÍVEL e etapa_inicio não for
    // posterior à primeira atividade (senão é retorno, não início).
    patio.forEach((f) => {
      const status = String(f.status || '').toUpperCase();
      if (status === 'AGUARDANDO_TURNO' && f.ultimo_motorista && inShift(f.ultimo_turno)) {
        const etapaDate = f.etapa_inicio ? todayStr(new Date(f.etapa_inicio)) : '';
        const d = byDriver.get(chaveMotorista(f.ultimo_motorista, f.frota, f.ultima_matricula || f.matricula_atual).chave);
        if (d && !d.passagemIso && etapaDate === targetDate) {
          d.passagemIso = f.etapa_inicio;
          if (!d.frota) d.frota = f.frota;
        }
      }
      if (status === 'DISPONIVEL' && f.motorista_atual && inShift(f.turno_atual)) {
        const d = byDriver.get(chaveMotorista(f.motorista_atual, f.frota, f.matricula_atual).chave);
        if (d && !d.inicioIso && f.etapa_inicio &&
            (!d.primeiraAtividadeIso || f.etapa_inicio <= d.primeiraAtividadeIso)) {
          d.inicioIso = f.etapa_inicio;
          if (!d.frota) d.frota = f.frota;
        }
      }
    });

    const now = new Date();
    const presente = reportIsPresent(m, now);
    const metaIndividual = metaIndividualForShift(m.shiftDisplay);
    return [...byDriver.values()]
      .map((d) => {
        const viagens = d.viagens;
        const t = temposDaChave(d.chave);
        // Inicio/passagem exibidos: intervalos reais do Util;
        // fallback patio/disponivel so quando nao ha evento.
        const inicioIso = (t && t.inicioIso) || d.inicioIso;
        const passagemIso = (t && t.passagemIso) || d.passagemIso;
        const inicio = inicioIso ? new Date(inicioIso) : null;
        const passagem = passagemIso ? new Date(passagemIso) : null;
        let horasMin = t ? t.horasMin : null;
        if (horasMin === null && inicio && passagem && passagem > inicio) {
          horasMin = Math.round((passagem - inicio) / 60000);
        } else if (horasMin === null && inicio && !passagem && !fechado && presente && now > inicio) {
          horasMin = Math.round((now - inicio) / 60000);
        }
        const semPassagem = (t && t.semPassagem) || (!passagem && (fechado || !presente));
        const cicloMedio = t ? t.leadMedioMin : null;
        const cobertura = t ? t.coberturaLead : null;
        const atrasos = t ? t.atrasos50 : 0;
        const obsParts = [];
        const obsZhParts = [];
        if (d.ocorrencias > 0) {
          obsParts.push(`${d.ocorrencias} ocorrência(s) registrada(s)`);
          obsZhParts.push(`${d.ocorrencias}条异常记录`);
        }
        // Atraso nao vira texto sob o nome do motorista (decisao
        // Eric 14/12/2026, preservar integridade): o unico sinal
        // no relatorio e o numero do ciclo medio em vermelho.
        return {
          nome: d.nome,
          frota: d.frota ? `${d.frota} · TENDA 10` : 'FROTA SEM REGISTRO · 车辆无记录',
          inicio: inicio ? timeHM(inicioIso) : 'sem registro · 无记录',
          passagem: passagem ? timeHM(passagemIso) : (semPassagem ? 'sem passagem · 未交接' : '—'),
          horas: horasMin ? durationTxt(horasMin) : (inicio && semPassagem ? 'sem passagem · 未交接' : ''),
          viagens: `${viagens}/${metaIndividual}`,
          viagensNum: viagens,
          paletes: d.paletes,
          mediaViagem: horasMin && viagens > 0 ? `${Math.round(horasMin / viagens)} min` : '—',
          ciclo: cicloMedio ? `${cicloMedio} min${cobertura && cobertura.medidos < cobertura.total ? ` · ${cobertura.medidos}/${cobertura.total}` : ''}` : '—',
          cicloAlerta: Boolean(atrasos > 0 || (cicloMedio && cicloMedio >= 50)),
          obs: obsParts.join(' · '),
          obsZh: obsZhParts.join(' · ')
        };
      })
      .sort((a, b) => (b.viagensNum - a.viagensNum) || (b.paletes - a.paletes) ||
        a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  // Relatorio sem exposicao nominal por atraso (Eric 14/12/2026):
  // observacoes automaticas citam frota/tempo, nunca o motorista;
  // nome digitado dentro de justificativa/ocorrencia tambem sai.
  function semNomeMotorista(texto, nome) {
    const n = String(nome || '').trim();
    let out = String(texto || '');
    if (n) {
      const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '').replace(/\s{2,}/g, ' ')
        .replace(/^\s*[:\-—]\s*/, '').trim();
    }
    return out;
  }

  function buildAutoObservations(m, dayRecords) {
    const { targetDate, targetShift } = getFilters();
    const ciclos = (typeof DB !== 'undefined' && typeof DB.getCachedCiclosViagens === 'function')
      ? (DB.getCachedCiclosViagens() || []) : [];
    const inShift = (turno) => targetShift === 'ALL' || normTurn(turno) === targetShift;
    const items = [];

    // Fila de viagens pendentes entra no relatorio (inclusive final):
    // ciclo sem lancamento / lancamento aguardando inicio nao somem
    // no fechamento. Sem nome do motorista (privacidade do relatorio).
    pendenciasViagens(dayRecords, targetDate, targetShift).slice(0, 4).forEach((pend) => {
      const hora = pend.horarioMs ? timeHM(new Date(pend.horarioMs).toISOString()) : 'auto';
      const texto = pend.tipo === 'ciclo_sem_lancamento'
        ? `Viagem pendente: frota ${pend.frota} com ciclo ${pend.statusCiclo === 'CONCLUIDA' ? 'finalizado' : 'em curso'} sem lançamento do operador${pend.destino ? ` (destino ${pend.destino})` : ''}.`
        : pend.tipo === 'dupla_sem_ciclo'
          ? `Viagem pendente: dupla da frota ${pend.frota} sem ciclo E2 do motorista (${pend.paletes} paletes).`
          : pend.tipo === 'lancamento_sem_ciclo'
          ? `Viagem pendente: lançamento da frota ${pend.frota} aguardando início do ciclo pelo motorista (${pend.paletes} paletes).`
          : `Viagem pendente: frota ${pend.frota} com conferência ambígua — verificar o par ciclo/lançamento.`;
      const textoZh = pend.tipo === 'ciclo_sem_lancamento'
        ? `待处理车次：${pend.frota}号车已有周期但无操作员登记。`
        : pend.tipo === 'dupla_sem_ciclo'
          ? `待处理车次：${pend.frota}号车双趟登记无第二趟周期。`
          : pend.tipo === 'lancamento_sem_ciclo'
            ? `待处理车次：${pend.frota}号车已登记，等待司机开始周期。`
          : `待处理车次：${pend.frota}号车核对不明确，需确认配对。`;
      items.push({ hora, tag: 'VIAGEM', tagZh: '车次', texto, textoZh });
    });

    const att = fleetAttentionForReport(m);
    if (att) {
      items.push({
        hora: 'auto', tag: 'FROTA', tagZh: '车辆',
        texto: `Frota ${att.frota} a ${att.totalMin} min de ciclo — maior retenção: ${att.bottleneckStage}.`,
        textoZh: `${att.frota}号车周期${att.totalMin}分钟 — 最大停滞阶段：${att.bottleneckStage}。`
      });
    }

    (m.divergences || []).slice(0, 3).forEach((d) => {
      items.push({
        hora: 'auto', tag: 'ESTOQUE', tagZh: '库存',
        texto: `Divergência no lote ${d.lotLabel} · ${d.component}: enviado ${d.sent}, recebido ${d.received} (furo de ${Math.abs(d.diff)}).`,
        textoZh: `${d.lotLabel}批次·${d.zh}账实不符：已发${d.sent}，已收${d.received}（缺口${Math.abs(d.diff)}）。`
      });
    });

    const ciclosTurno = ciclos.filter((c) =>
      c.data_ref === targetDate && inShift(c.turno) && c.status !== 'ESTORNADA');

    // Atraso = lead SAIR->CONCLUIR >= 50 medido (fonte unica);
    // ciclo instantaneo/sem marco nao vira atraso nem some da
    // cobertura, so nao entra nesta lista.
    let atrasadasTempos = [];
    try {
      atrasadasTempos = window.Util.resumoTemposMotoristas(ciclos, [], {
        targetDate, targetShift
      }).atrasadas;
    } catch (_) { atrasadasTempos = []; }
    atrasadasTempos
      .sort((a, b) => b.leadMin - a.leadMin)
      .slice(0, 3)
      .forEach((a) => {
        const ciclo = ciclosTurno.find((c) => String(c.id_viagem || '') === a.id_viagem) || {};
        const justificativa = semNomeMotorista(String(ciclo.ocorrencia || '').split(/\s*\|\s*/).map((e) => e.trim())
          .filter((e) => e && !/^\[(PASSAGEM AUTOMÁTICA|DESCARGA HERDADA|ENTREGA 2 HERDADA)/.test(e)).pop() || '', ciclo.motorista);
        items.push({
          hora: timeHM(a.fimEntrega) || 'auto',
          tag: 'ATRASO', tagZh: '延误',
          texto: `Viagem da frota ${a.frota} fechou lead em ${a.leadMin} min (atraso a partir de 50 min)${justificativa ? ` — ${justificativa}` : ' (sem justificativa registrada)'}.`,
          textoZh: `${a.frota}号车单次周期${a.leadMin}分钟（50分钟起计延误）。`
        });
      });

    ciclosTurno.forEach((c) => {
      String(c.ocorrencia || '').split(/\s*\|\s*/).map((s) => s.trim())
        .filter((e) => e && !/^\[(PASSAGEM AUTOMÁTICA|DESCARGA HERDADA|ENTREGA 2 HERDADA)/.test(e))
        .forEach((entry) => {
          const horaMatch = entry.match(/\[(\d{2}:\d{2})/);
          items.push({
            hora: horaMatch ? horaMatch[1] : (timeHM(c.inicio_carregamento) || 'auto'),
            tag: 'OCORRÊNCIA', tagZh: '异常',
            texto: `Frota ${c.frota}: ${semNomeMotorista(entry.replace(/^\[[^\]]+\]\s*/, ''), c.motorista)}`,
            textoZh: `${c.frota}号车异常记录，详见葡语原文。`
          });
        });
    });

    return items.slice(0, 6);
  }

  function buildModelsAndHours(dayRecords, conferido) {
    const conf = conferido || resumoConferido(dayRecords);
    // Modelos/horas da MESMA base deduplicada: item repetido em
    // replay nao dobra paletes do modelo nem viagem da hora.
    const byModel = new Map();
    (conf.viagens || []).forEach((v) => {
      (v.itens || []).forEach((item) => {
        if (!String(item.modelo || '').trim()) return;
        const model = normModel(item.modelo) || 'OUTROS';
        byModel.set(model, (byModel.get(model) || 0) + (Number(item.paletes) || 0));
      });
    });
    const models = [...byModel.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([nome, valor]) => ({ nome, valor }));

    const tripHour = new Map();
    // Apoio ja entra como viagem do resumo (hora do fechamento).
    (conf.viagens || []).forEach((v, idx) => {
      if (v.horarioMs === null || v.horarioMs === undefined) return;
      tripHour.set(v.id || `viagem:${idx}`, new Date(v.horarioMs));
    });
    const byHour = new Map();
    tripHour.forEach((d) => {
      const h = d.getHours();
      byHour.set(h, (byHour.get(h) || 0) + 1);
    });
    const hourKeys = [...byHour.keys()].sort((a, b) => {
      // Turno C atravessa a meia-noite: 23h vem antes de 00h.
      const ka = a < 12 ? a + 24 : a;
      const kb = b < 12 ? b + 24 : b;
      return ka - kb;
    });
    const hours = hourKeys.map((h) => ({
      label: `${String(h).padStart(2, '0')}h`,
      valor: byHour.get(h)
    }));
    return { models, hours };
  }

  function complementoForReport() {
    const texto = String(complementoState.texto || '').trim();
    if (!texto) return { texto: '', textoZh: '', autor: '' };
    const traducao = window.RelatorioPng.traduzirComplemento(texto);
    return {
      texto,
      textoZh: traducao.zh,
      autor: complementoState.autor
        ? `Escrito por ${complementoState.autor}${complementoState.atualizadoEm ? ` às ${timeHM(complementoState.atualizadoEm)}` : ''} · 补充备注作者：${complementoState.autor}`
        : ''
    };
  }

  function buildGeneralData(m, dayRecords, pal) {
    const proof = reportProof(m);
    const presente = reportIsPresent(m);
    const metaDia = metaDiaForShift(m.shiftDisplay);
    // Paletes do TURNO deduplicados sobre o programado; o
    // acumulado dos lotes fica so na tabela de lotes (rotulada).
    const pctPaletes = m.totalMeta > 0 ? Math.min(1, m.todayPallets / m.totalMeta) : 0;
    const pctViagens = metaDia > 0 ? Math.min(1, m.totalTrips / metaDia) : 0;
    const pctGeral = (pctPaletes + pctViagens) / 2;
    const excecao = generalException(m, pal);
    const { models, hours } = buildModelsAndHours(dayRecords, m.conferido);
    const drivers = buildReportDrivers(m, dayRecords, proof.fechado);

    const footer = [];
    if (proof.passagem) {
      footer.push([
        `Passagem #${proof.passagem.id} registrada${proof.passagem.Gerado_Por ? ` por ${proof.passagem.Gerado_Por}` : ''}${proof.passagem.Gerado_Em ? ` às ${timeHM(proof.passagem.Gerado_Em)}` : ''}${proof.relatorio ? ` · relatório final gravado${proof.relatorio.Gerado_Por ? ` por ${proof.relatorio.Gerado_Por}` : ''}${proof.relatorio.Gerado_Em ? ` às ${timeHM(proof.relatorio.Gerado_Em)}` : ''}` : ''}`,
        `交接单#${proof.passagem.id}已记录${proof.relatorio ? ' · 最终报告已保存' : ''}`
      ]);
    } else if (proof.relatorio) {
      footer.push([
        `Relatório final gravado${proof.relatorio.Gerado_Por ? ` por ${proof.relatorio.Gerado_Por}` : ''}${proof.relatorio.Gerado_Em ? ` às ${timeHM(proof.relatorio.Gerado_Em)}` : ''} · passagem ainda não registrada`,
        '最终报告已保存 · 尚未记录交接'
      ]);
    } else {
      footer.push(presente ? [
        'Relatório parcial · passagem e relatório final ainda não registrados',
        '阶段报告 · 尚未记录交接和最终报告'
      ] : [
        'Relatório sem fechamento · passagem e relatório final não registrados',
        '报告未关闭 · 未记录交接和最终报告'
      ]);
    }
    return {
      ...reportHeaderData(
        m, 'Relatório do Turno · Entrega de Materiais', '班次报告 · 物料交付',
        proof.fechado ? 'FECHADO' : (presente ? 'EM ANDAMENTO' : 'SEM FECHAMENTO'),
        proof.fechado ? '已关闭' : (presente ? '进行中' : '未关闭'),
        proof.fechado ? pal.green : pal.cyan,
        false
      ),
      pctPaletes,
      pctViagens,
      viagensFeitas: m.totalTrips,
      viagensMeta: metaDia,
      paletesEntregues: m.todayPallets,
      paletesProgramado: m.totalMeta,
      pctPaletesEntregues: m.totalMeta > 0 ? Math.min(1, m.todayPallets / m.totalMeta) : 0,
      viagensHoraTxt: (m.tripsPerHour || 0).toFixed(1).replace('.', ','),
      viagensHoraPct: Math.min(1, (m.tripsPerHour || 0) / 8),
      lotesConcluidos: m.doneLots,
      lotesAFazer: m.pendingLots,
      pctGeralTxt: pctTxt(pctGeral),
      pctPaletesTxt: pctTxt(pctPaletes),
      pctViagensTxt: pctTxt(pctViagens),
      paletesFrac: `${m.todayPallets} / ${m.totalMeta}`,
      viagensFrac: `${m.totalTrips} / ${metaDia}`,
      formula: `(${pctTxt(pctPaletes)} + ${pctTxt(pctViagens)}) ÷ 2`,
      saldo: m.balance,
      saldoAlerta: m.balance > 0 && proof.fechado,
      excecao: excecao.texto,
      excecaoZh: excecao.textoZh,
      excecaoCor: excecao.cor,
      kpis: [
        {
          label: 'VIAGENS / META', zh: '车次 / 目标',
          value: `${m.totalTrips}/${metaDia}`,
          sub: `${pctTxt(pctViagens)} da meta do dia`, subZh: `日目标的${pctTxt(pctViagens)}`
        },
        {
          label: 'PALETES / HORA', zh: '每小时托盘',
          value: String(m.palletsPerHour),
          sub: 'ritmo real do turno', subZh: '本班实际节奏'
        },
        {
          label: 'LOTES CONCLUÍDOS', zh: '已完成批次',
          value: `${m.doneLots} de ${m.totalLots}`,
          sub: `${m.pendingLots} em aberto`, subZh: `${m.pendingLots}个未完成`
        },
        {
          label: 'ESTOQUE FÍSICO', zh: '实际库存',
          value: String(m.totalStockPhysical),
          sub: 'paletes no pátio', subZh: '堆场托盘',
          color: m.totalStockPhysical < 0 ? pal.red : undefined
        },
        {
          label: 'FALTA RECEBER', zh: '待收货',
          value: String(m.totalMissingReceive),
          sub: 'cobrar recebimento', subZh: '催收货',
          color: m.totalMissingReceive > 0 ? pal.amber : undefined
        }
      ],
      models,
      hours,
      drivers,
      lots: m.lotRows.map((r) => ({
        lote: `${r.name} · ${r.model}`,
        label: r.label,
        model: r.model,
        meta: r.meta,
        enviado: r.sent,
        saldo: r.balance,
        faltaReceber: r.missingReceive,
        pct: r.pctNum / 100,
        pctTxt: r.pctText,
        isDone: r.isDone,
        finalizado: r.finalizado
      })),
      avarias: avariasDoFiltro().map((r) => ({
        ...r,
        componenteZh: translateComponentZh(r.componente),
        descricaoZh: window.RelatorioPng && typeof window.RelatorioPng.traduzirComplemento === 'function'
          ? window.RelatorioPng.traduzirComplemento(r.descricao || '').zh
          : '',
        hora: r.criado_em ? timeHM(r.criado_em) : ''
      })),
      observations: buildAutoObservations(m, dayRecords),
      editable: complementoForReport(),
      footer
    };
  }

  function lotComponentRows(lot, mode) {
    return lot.items
      .slice()
      .sort((a, b) => (mode === 'pending' ? b.balance - a.balance : b.missingReceive - a.missingReceive))
      .map((it) => mode === 'pending'
        ? {
          nome: it.name, zh: it.zh,
          vals: `enviado ${it.sent}/${it.meta} · saldo ${it.balance}`,
          alerta: !it.finalizado && it.stock < 0
        }
        : {
          nome: it.name, zh: it.zh,
          vals: `recebido ${it.received}/${it.meta} · falta ${it.missingReceive}`,
          alerta: !it.finalizado && it.stock < 0
        });
  }

  function buildPendingData(m, pal) {
    const proof = reportProof(m);
    const worst = worstOpenLot(m);
    const lotes = (m.openLots || [])
      .slice()
      .sort((a, b) => b.balance - a.balance)
      .map((lot) => ({
        nome: `Lote ${window.Util.rotuloLote(lot.model, lot.name)}`,
        detalheZh: `批次${window.Util.rotuloLote(lot.model, lot.name)}`,
        frac: `${lot.sent} / ${lot.meta}`,
        pct: lot.pctNum / 100,
        pctTxt: pctTxt(lot.pctNum / 100),
        cor: lot.pctNum < 50 ? pal.red : (lot.pctNum < 90 ? pal.amber : pal.blue),
        componentes: lotComponentRows(lot, 'pending')
      }));
    return {
      ...reportHeaderData(m, 'Pendências do Piso', '待发至产线',
        lotes.length ? 'EM ABERTO' : 'CONCLUÍDO',
        lotes.length ? '待完成' : '已完成',
        lotes.length ? pal.amber : pal.green, true),
      kpis: [
        {
          label: 'SALDO PENDENTE', zh: '待发余额',
          value: String(m.openLotsBalance),
          sub: 'paletes p/ o piso · 待发托盘', subZh: '',
          color: m.openLotsBalance > 0 ? pal.red : pal.green
        },
        {
          label: 'LOTES EM ABERTO', zh: '待完成批次',
          value: `${m.openLots.length} de ${m.totalLots}`,
          sub: `${m.doneLots} concluídos · 已完成${m.doneLots}批`, subZh: ''
        },
        {
          label: 'JÁ ENVIADO', zh: '已发',
          value: `${m.totalSent}/${m.totalMeta}`,
          sub: `${m.pctStr}% da meta · 目标的${m.pctStr}%`, subZh: ''
        }
      ],
      excecao: worst
        ? `Lote mais atrasado: ${worst.name} (${worst.model}) — só ${pctTxt(worst.pctNum / 100)} enviado, ${worst.balance} paletes parados.`
        : 'Nenhum lote pendente — saldo do piso zerado.',
      excecaoZh: worst
        ? `最滞后批次：${worst.name}（${worst.model}）— 仅发${pctTxt(worst.pctNum / 100)}，${worst.balance}托盘待发。`
        : '无待发批次 — 产线待发已清零。',
      excecaoCor: worst ? pal.amber : pal.green,
      lotes,
      footer: [
        proof.passagem
          ? [`Passagem de turno #${proof.passagem.id} registrada · próximo turno confirma no Cockpit`,
            `交接记录 #${proof.passagem.id} · 下一班在看板确认`]
          : ['Passagem de turno ainda não registrada · próximo turno confirma no Cockpit',
            '尚未记录交接 · 下一班在看板确认'],
        [`Gerado em ${formatNowStamp()} · Cockpit Entrega de Materiais`,
          '生成于看板 · 物料配送驾驶舱']
      ]
    };
  }

  function buildCobrancaData(m, pal) {
    const lotes = (m.chargeLots || [])
      .slice()
      .sort((a, b) => b.missingReceive - a.missingReceive)
      .map((lot) => ({
        nome: `Lote ${window.Util.rotuloLote(lot.model, lot.name)}`,
        detalheZh: `批次${window.Util.rotuloLote(lot.model, lot.name)}`,
        frac: `${lot.received} / ${lot.meta}`,
        pct: lot.recvPctNum / 100,
        pctTxt: pctTxt(lot.recvPctNum / 100),
        cor: lot.recvPctNum < 50 ? pal.amber : pal.blue,
        componentes: lotComponentRows(lot, 'cobranca')
      }));
    const div = (m.divergences || [])[0];
    const maiorFalta = lotes[0];
    return {
      ...reportHeaderData(m, 'Cobrança de Estoque', '仓库催料',
        m.totalMissingReceive > 0 ? 'FALTA RECEBER' : 'RECEBIDO',
        m.totalMissingReceive > 0 ? '待收货' : '已收齐',
        m.totalMissingReceive > 0 ? pal.amber : pal.green, true),
      kpis: [
        {
          label: 'FALTA RECEBER', zh: '待收货缺口',
          value: String(m.totalMissingReceive),
          sub: 'paletes · 托盘', subZh: '',
          color: m.totalMissingReceive > 0 ? pal.amber : pal.green
        },
        {
          label: 'ESTOQUE FÍSICO', zh: '账面库存',
          value: String(m.totalStockPhysical),
          sub: 'entrado − enviado · 入库−发运', subZh: '',
          color: m.totalStockPhysical < 0 ? pal.red : undefined
        },
        {
          label: 'DIVERGÊNCIAS', zh: '账实不符',
          value: `${(m.divergences || []).length} item(ns)`,
          sub: 'piso > estoque · 已发>已收', subZh: '',
          color: (m.divergences || []).length ? pal.red : pal.green
        }
      ],
      excecao: div
        ? `Divergência: lote ${div.lotLabel} · ${div.component} — piso recebeu ${div.sent}, estoque só registrou ${div.received} (furo de ${Math.abs(div.diff)}).`
        : maiorFalta
          ? `Maior falta: ${maiorFalta.nome} — ${maiorFalta.frac} recebido (${maiorFalta.pctTxt}).`
          : 'Todos os lotes ativos já foram 100% recebidos no estoque.',
      excecaoZh: div
        ? `账实不符：${div.lotLabel}批次·${div.zh} — 产线已收${div.sent}，仓库仅登记${div.received}（缺口${Math.abs(div.diff)}）。`
        : maiorFalta
          ? `最大缺口：${maiorFalta.nome} — 已收${maiorFalta.frac}（${maiorFalta.pctTxt}）。`
          : '全部批次物料已收齐。',
      excecaoCor: div ? pal.red : (maiorFalta ? pal.amber : pal.green),
      lotes,
      avulsoTotal: (m.avulsoPool || []).reduce((s, a) => s + (Number(a.qty) || 0), 0),
      avulsoItens: (m.avulsoPool || []).map((a) => ({
        modelo: a.model, componente: a.component, zh: a.zh, qty: a.qty
      })),
      footer: [
        ['Cobrança gerada do dashboard · recebimento confirma no Estoque',
          '催料由看板生成 · 收货在库存确认'],
        [`Gerado em ${formatNowStamp()} · Cockpit Entrega de Materiais`,
          '生成于看板 · 物料配送驾驶舱']
      ]
    };
  }

  // Canvas HD do relatório (geral, Pendências e Cobrança passam por
  // aqui): desenha nas coordenadas lógicas de sempre e só multiplica
  // a resolução final por HD_SCALE, então o layout não muda. O teto
  // de área/dimensão do Safari iOS (~16,7 Mpx) continua como trava:
  // num relatório excepcionalmente alto a escala cai um pouco em vez
  // de estourar a memória e sair PNG em branco no iPhone.
  function createHdCanvas(logicalW, logicalH) {
    const MAX_AREA = 16_700_000;
    const MAX_DIM = 8192;
    let scale = HD_SCALE;
    scale = Math.min(scale, Math.sqrt(MAX_AREA / Math.max(1, logicalW * logicalH)));
    scale = Math.min(scale, MAX_DIM / Math.max(logicalW, logicalH));
    scale = Math.max(1, scale);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalW * scale);
    canvas.height = Math.round(logicalH * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  }

  function drawReportCanvas(mode, theme, m, dayRecords) {
    const pal = window.RelatorioPng.getPalette(theme);
    const data = mode === 'pending'
      ? buildPendingData(m, pal)
      : mode === 'recebimento'
        ? buildCobrancaData(m, pal)
        : buildGeneralData(m, dayRecords, pal);
    const draw = mode === 'pending'
      ? window.RelatorioPng.drawPending
      : mode === 'recebimento'
        ? window.RelatorioPng.drawCobranca
        : window.RelatorioPng.drawGeneral;
    // Passe seco para medir a altura exata, depois desenha em HD 2x.
    const measureCanvas = document.createElement('canvas');
    const measureCtx = measureCanvas.getContext('2d');
    const dry = new window.RelatorioPng.Painter(null, measureCtx, pal);
    const height = Math.ceil(draw(dry, data));
    data.altura = height;
    const { canvas, ctx } = createHdCanvas(window.RelatorioPng.W, height);
    const painter = new window.RelatorioPng.Painter(ctx, ctx, pal);
    draw(painter, data);
    return canvas;
  }

  // ---- Complemento editável (seção 05) na tela do Cockpit ----
  // Persistência: rascunho local por data+turno (localStorage). Se não
  // houver rascunho e a passagem já tiver observação gravada
  // (passagens_turno.pendencias.observacao), ela pré-preenche o campo.
  function complementoKey() {
    const { targetDate, targetShift } = getFilters();
    return `${targetDate}|${targetShift}`;
  }

  function loadComplemento() {
    const key = complementoKey();
    if (complementoState.key === key) return;
    complementoState.key = key;
    complementoState.texto = '';
    complementoState.autor = '';
    complementoState.atualizadoEm = '';
    try {
      const saved = JSON.parse(localStorage.getItem(COMPLEMENTO_STORAGE_KEY) || '{}');
      let entry = saved && saved[key];
      if ((!entry || !entry.texto) && saved) {
        // Filtro de turno pode voltar diferente ao reabrir o app
        // (ex.: escreveu em Turno B, reabriu em Geral): recupera o
        // rascunho mais recente da mesma data em vez de mostrar vazio.
        const data = key.split('|')[0];
        entry = Object.keys(saved)
          .filter((k) => k.split('|')[0] === data && saved[k] && saved[k].texto)
          .sort((a, b) => String(saved[b].atualizadoEm || '').localeCompare(String(saved[a].atualizadoEm || '')))
          .map((k) => saved[k])[0];
      }
      if (entry && entry.texto) {
        complementoState.texto = String(entry.texto);
        complementoState.autor = String(entry.autor || '');
        complementoState.atualizadoEm = String(entry.atualizadoEm || '');
        return;
      }
    } catch (_) {}
    const { targetDate, targetShift } = getFilters();
    const passagem = findPassagemOrigem(targetDate, targetShift === 'ALL' ? 'Geral' : targetShift);
    const obs = passagem && (passagem.Pendencias || []).find((x) => x.observacao);
    if (obs) {
      complementoState.texto = String(obs.observacao);
      complementoState.autor = passagem.Gerado_Por || '';
      complementoState.atualizadoEm = passagem.Gerado_Em || '';
    }
  }

  function saveComplemento() {
    try {
      const saved = JSON.parse(localStorage.getItem(COMPLEMENTO_STORAGE_KEY) || '{}');
      saved[complementoState.key] = {
        texto: complementoState.texto,
        autor: complementoState.autor,
        atualizadoEm: complementoState.atualizadoEm
      };
      localStorage.setItem(COMPLEMENTO_STORAGE_KEY, JSON.stringify(saved));
    } catch (_) {}
  }

  // Grava o que esta no campo agora, mesmo se o evento input nao
  // tiver disparado (trocar de app, fechar a tela, iOS matando a
  // pagina). Ligado uma vez: visibilitychange/pagehide/blur.
  let complementoFlushBound = false;
  function flushComplemento() {
    const input = el('cockpitComplementoInput');
    if (input && complementoState.key && input.value !== complementoState.texto) {
      complementoState.texto = input.value;
      complementoState.atualizadoEm = new Date().toISOString();
    }
    if (complementoState.key) saveComplemento();
  }
  function bindComplementoFlush() {
    if (complementoFlushBound) return;
    complementoFlushBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushComplemento();
    });
    window.addEventListener('pagehide', flushComplemento);
  }

  function ensureComplementoCard() {
    if (el('cockpitComplementoCard')) return;
    const anchor = el('cockpitBilingualCard')?.closest('.card') || el('cockpitKpiGrid');
    if (!anchor || !anchor.parentNode) return;
    const card = document.createElement('article');
    card.id = 'cockpitComplementoCard';
    card.className = 'card';
    card.innerHTML = `
      <div class="card-header">
        <div class="u-3f9f96c6">
          <h3 class="card-title">${iconSvg('file-text', 18)} Observações da operação — complemento</h3>
          <p class="card-sub u-f005b881">Só liderança/suporte/admin. Entra na seção 05 do Relatório do Turno, com tradução automática PT→ZH pelo glossário do app.</p>
        </div>
      </div>
      <div id="cockpitComplementoFrases">
        <label class="u-c87b406f">
          <span class="field-label">Frase pronta (opcional)</span>
        </label>
        <div class="frases-prontas-row">
          <select id="cockpitComplementoFraseSelect" class="control" aria-label="Escolher frase pronta">
            <option value="">Escolher frase pronta…</option>
          </select>
          <button id="cockpitComplementoFraseInsert" class="button button-cyan" type="button" disabled>Inserir frase</button>
        </div>
      </div>
      <label class="u-c87b406f">
        <span class="field-label">Complemento do turno (editável antes de gerar o PNG)</span>
        <textarea id="cockpitComplementoInput" class="control u-acb11131" rows="3" maxlength="600"
         
          placeholder="Ex.: Priorizar o lote 78 no próximo turno. Cobrar 15 paletes do lote 91."></textarea>
      </label>
      <p id="cockpitComplementoZh" class="muted-small u-d4316970"></p>
      <p id="cockpitComplementoAviso" class="muted-small u-6e6f1792"></p>`;
    anchor.parentNode.insertBefore(card, anchor);

    // Lista suspensa agrupada por tema (Cockpit enxuto, 11/12/2026):
    // substitui a grade de 69 botões; inserir usa o mesmo
    // insertFrasePronta, com os slots {lote}/{n}/{frota} de sempre.
    const fraseSelect = card.querySelector('#cockpitComplementoFraseSelect');
    const fraseInsertBtn = card.querySelector('#cockpitComplementoFraseInsert');
    const TEMAS_FRASES = [
      ['Prioridade e meta', /prioriz|prioridade|meta|ritmo|urgente|aguardando material/i],
      ['Passagem e encerramento', /passagem|pendência|encerrado|próximo turno/i],
      ['Falta de material e equipe', /falta|faltou|faltaram|reforço|equipe|incompleto/i],
      ['Atrasos, fila e doca', /atras|fila|doca|espera|chuva|pista molhada/i],
      ['Frota, bateria e manutenção', /frota|rebocador|manuten|bateria|pneu|óleo|motorista/i],
      ['Estoque e saldo', /estoque|saldo|inventário|cobrar|paletes/i],
      ['Lote, etiqueta e qualidade', /lote|etiqueta|diverg|qualidade|danificad|conferência|separad/i],
      ['Segurança e operação', /segurança|proteção|pedestres|velocidade|ocorrência|normal|limpa|organizada/i],
      ['Sistema e sincronização', /sistema|internet|sincroniza|apontamentos/i]
    ];
    const grupos = new Map(TEMAS_FRASES.map(([nome]) => [nome, []]));
    grupos.set('Outras', []);
    (window.RelatorioPng.FRASES_PRONTAS || []).forEach((frase, idx) => {
      const tema = TEMAS_FRASES.find(([, re]) => re.test(frase.pt));
      grupos.get(tema ? tema[0] : 'Outras').push({ frase, idx });
    });
    grupos.forEach((itens, nome) => {
      if (!itens.length) return;
      const group = document.createElement('optgroup');
      group.label = nome;
      itens.forEach(({ frase, idx }) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = frase.pt;
        group.appendChild(opt);
      });
      fraseSelect.appendChild(group);
    });
    fraseSelect.addEventListener('change', () => {
      fraseInsertBtn.disabled = fraseSelect.value === '';
    });
    fraseInsertBtn.addEventListener('click', () => {
      if (fraseSelect.value === '') return;
      insertFrasePronta(Number(fraseSelect.value));
    });

    bindComplementoFlush();
    card.querySelector('#cockpitComplementoInput')?.addEventListener('blur', flushComplemento);
    card.querySelector('#cockpitComplementoInput')?.addEventListener('input', (e) => {
      const session = (typeof DB !== 'undefined' && typeof DB.getSession === 'function')
        ? DB.getSession() : null;
      complementoState.texto = e.target.value;
      complementoState.autor = session?.Nome || complementoState.autor;
      complementoState.atualizadoEm = new Date().toISOString();
      saveComplemento();
      renderComplementoPreview();
    });
  }

  function insertFrasePronta(idx) {
    const frase = window.RelatorioPng.FRASES_PRONTAS[idx];
    if (!frase) return;
    const catalog = catalogMap(latestContext);
    const m = computeMetrics(filterRecordsList(false), buildLotStats(catalog));
    const worst = worstOpenLot(m);
    const att = fleetAttentionForReport(m);
    const texto = frase.pt
      .replace('{lote}', worst ? worst.name : '{lote}')
      .replace('{n}', worst ? String(worst.missingReceive || worst.balance) : '{n}')
      .replace('{frota}', att ? att.frota : '{frota}');
    const input = el('cockpitComplementoInput');
    const atual = String(complementoState.texto || '').trim();
    complementoState.texto = atual ? `${atual} ${texto}` : texto;
    const session = (typeof DB !== 'undefined' && typeof DB.getSession === 'function')
      ? DB.getSession() : null;
    complementoState.autor = session?.Nome || complementoState.autor;
    complementoState.atualizadoEm = new Date().toISOString();
    saveComplemento();
    if (input) input.value = complementoState.texto;
    renderComplementoPreview();
    if (input) input.focus();
  }

  function renderComplementoPreview() {
    const zhEl = el('cockpitComplementoZh');
    const avisoEl = el('cockpitComplementoAviso');
    if (!zhEl || !avisoEl) return;
    const texto = String(complementoState.texto || '').trim();
    if (!texto) {
      zhEl.textContent = 'Tradução ZH aparecerá aqui ao escrever. 中文翻译将显示在此处。';
      avisoEl.textContent = '';
      return;
    }
    const traducao = window.RelatorioPng.traduzirComplemento(texto);
    zhEl.textContent = `ZH: ${traducao.zh}`;
    avisoEl.textContent = traducao.desconhecidas.length
      ? `Fora do glossário (fica marcado em PT no relatório): ${traducao.desconhecidas.join(', ')}. Ajuste a frase ou aceite a marcação.`
      : '';
  }

  function renderComplementoCard() {
    ensureComplementoCard();
    const card = el('cockpitComplementoCard');
    if (!card) return;
    if (!canCloseShift()) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    loadComplemento();
    const input = el('cockpitComplementoInput');
    if (input && document.activeElement !== input && input.value !== complementoState.texto) {
      input.value = complementoState.texto;
    }
    renderComplementoPreview();
  }

  async function generateReportImage(mode = 'general', theme = 'dark', download = false, preferShare = true) {
    if (reportGenerating) return;
    reportGenerating = true;
    try {
      await generateReportImageInner(mode, theme, download, preferShare);
    } catch (err) {
      // Nunca falhar em silêncio: o operador precisa saber que não gerou.
      console.error('[Cockpit] Falha ao gerar relatório PNG', err);
      showToast('Não foi possível gerar a imagem do relatório. Tente de novo; se persistir, avise o suporte.');
    } finally {
      reportGenerating = false;
    }
  }

  async function generateReportImageInner(mode = 'general', theme = 'dark', download = false, preferShare = true) {
    syncShiftFilterUi();
    loadComplemento();
    const normalizedMode = mode === 'recebimento' ? 'recebimento' : (mode === 'pending' ? 'pending' : 'general');
    const normalizedTheme = theme === 'white' ? 'white' : 'dark';

    // IBM Plex no canvas (fallback YaHei p/ ZH): espera a fonte com teto
    // curto para o PNG não sair na fonte do sistema na primeira geração.
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.race([
          Promise.all([
            document.fonts.load('700 40px "IBM Plex Sans"'),
            document.fonts.load('400 20px "IBM Plex Sans"'),
            document.fonts.load('600 20px "IBM Plex Mono"')
          ]),
          new Promise((resolve) => setTimeout(resolve, 800))
        ]);
      }
    } catch (_) {}

    const catalog = catalogMap(latestContext);
    const dayRecords = filterRecordsList(false);
    const lots = buildLotStats(catalog);
    const m = computeMetrics(dayRecords, lots);

    const canvas = drawReportCanvas(normalizedMode, normalizedTheme, m, dayRecords);
    const prefix = normalizedMode === 'recebimento'
      ? 'cobranca-estoque-byd'
      : normalizedMode === 'pending'
        ? 'pendencias-piso-byd'
        : 'relatorio-turno-byd';

    const dataUrl = canvas.toDataURL('image/png');
    const slugShift = m.shiftDisplay.toLowerCase().replace(/\s+/g, '-');
    const filename = `${prefix}-${normalizedTheme}-${m.targetDate.replace(/-/g, '')}-${slugShift}.png`;

    lastGeneratedPng = {
      dataUrl,
      filename,
      shiftDisplay: m.shiftDisplay,
      mode: normalizedMode,
      theme: normalizedTheme
    };

    const previewCard = el('cockpitImagePreviewCard');
    const previewImg = el('cockpitGeneratedImg');
    if (previewCard && previewImg) {
      previewImg.src = dataUrl;
      previewCard.hidden = false;
      updatePreviewToolbarState();
    }

    if (download) {
      saveOrSharePng(dataUrl, filename, m.shiftDisplay, preferShare);
    }
  }

  function generateCockpitImage(download = false, preferShare = true) {
    generateReportImage(lastGeneratedPng.mode || 'general', lastGeneratedPng.theme || 'dark', download, preferShare);
  }

  function renderHeaderMeta(dayRecords, lots) {
    const metaEl = el('cockpitHeaderMeta');
    if (!metaEl) return;
    const { targetDate, targetShift } = getFilters();
    const { isLocked, lockedTurn } = getLockedShiftInfo();
    const coord = latestContext.coordinator || '—';
    const lead = latestContext.leadership || '—';
    const turnText = (isLocked && lockedTurn)
      ? `${lockedTurn} (Turno Vinculado)`
      : (targetShift === 'ALL' ? 'Todos os Turnos' : targetShift);
    metaEl.textContent = `Data: ${formatBrDate(targetDate)} · ${turnText} · Coordenador: ${coord} · Liderança: ${lead} · ${lots.length} lote(s) · ${dayRecords.length} lançamento(s)`;
  }

  // Skeleton compartilhado (util.js, Pacote 3); Cockpit mantém troca
  // de HTML inteiro (sem atualização no lugar), como historicamente.
  const maybeShowSkeleton = (container, variant) => window.Util.maybeShowSkeleton(container, variant);
  const setContainerHtml = (container, html) => window.Util.setContainerHtml(container, html);

  // B5 (P4): chamado pelo app.js quando um sync começa.
  function showLoading() {
    maybeShowSkeleton(el('cockpitKpiGrid'), 'kpis');
    maybeShowSkeleton(el('cockpitLotsGrid'), 'rows');
  }

  // Resumo curto visível no bloco recolhível fechado (Cockpit enxuto).
  // tone: 'danger' | 'warn' pinta o resumo (classes já existentes).
  function setFoldSummary(id, text, tone) {
    const elx = el(id);
    if (!elx) return;
    elx.textContent = text || '';
    elx.classList.toggle('fold-summary-danger', tone === 'danger');
    elx.classList.toggle('fold-summary-warn', tone === 'warn');
  }

  function renderKpis(dayRecords, lots) {
    const grid = el('cockpitKpiGrid');
    if (!grid) return;

    const resumo = resumoConferido(dayRecords);
    const totalPallets = resumo.totalPaletes;
    const totalTrips = resumo.totalViagens;
    const activeDrivers = Object.keys(resumo.porMotorista).length;

    let totalMeta = 0;
    let totalSent = 0;
    let totalReceived = 0;
    // KPI igual ao PNG: saldo/falta somados por componente de cada
    // lote — excesso num lote/componente não esconde falta em outro.
    let balance = 0;
    let missingReceive = 0;
    lots.forEach((l) => {
      totalMeta += l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      totalSent += l.items.reduce((s, c) => s + c.sent, 0);
      totalReceived += l.items.reduce((s, c) => s + c.received, 0);
      if (l.finalizado) return;
      const shortfalls = shortfallsByComponent(l.items);
      balance += shortfalls.balance;
      missingReceive += shortfalls.missingReceive;
    });
    const stockPhysical = totalReceived - totalSent;
    if (!grid.dataset.conferenciaBound) {
      grid.dataset.conferenciaBound = '1';
      grid.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-pendencia-acao]');
        if (btn) {
          const pend = pendenciasViagensMap.get(btn.dataset.pendenciaChave);
          if (!pend) return;
          if (btn.dataset.pendenciaAcao === 'corrigir-sem-material') {
            handleCorrigirSemMaterial(pend);
          } else if (btn.dataset.pendenciaAcao === 'confirmar-sem-ciclo') {
            handleConfirmarSemCiclo(pend);
          } else if (btn.dataset.pendenciaAcao === 'confirmar-dupla-sem-ciclo') {
            handleConfirmarDuplaSemCiclo(pend);
          } else if (btn.dataset.pendenciaAcao === 'vincular-antecipado') {
            handleVincularAntecipado(pend, btn.dataset.pendenciaViagem, btn.dataset.pendenciaCiclo);
          }
          return;
        }
        const summary = event.target.closest('.conferencia-card summary');
        if (summary) conferenciaCardAberta = !summary.parentElement.open;
      });
    }
    const reconciliacao = viagensReconciliacao(dayRecords, resumo);
    const shiftSel = el('cockpitShiftFilter');
    const metaViagensDia = metaDiaForShift(shiftSel && shiftSel.value ? shiftSel.value : 'Geral');

    // Semaforo: paletes do turno (deduplicados) x programado,
    // igual ao KPI/PNG. totalSent e acumulado dos lotes e fica
    // no cartao Saldo/tabela, rotulado como acumulado.
    const pctPaletes = totalMeta > 0 ? (totalPallets / totalMeta) * 100 : 0;
    const pctViagens = metaViagensDia > 0 ? (totalTrips / metaViagensDia) * 100 : 0;
    const progressoGeral = Math.round((Math.min(100, pctPaletes) + Math.min(100, pctViagens)) / 2);
    const semaforo = stockPhysical < 0
      ? { cls: 'danger', titulo: 'Divergência de estoque', detalhe: 'Estoque físico negativo — conferir recebimento antes de enviar' }
      : progressoGeral >= 100
        ? { cls: 'ok', titulo: 'Meta do turno batida', detalhe: 'Paletes e viagens no objetivo' }
        : progressoGeral >= 50
          ? { cls: 'ok', titulo: 'Turno no ritmo', detalhe: `${progressoGeral}% do progresso geral` }
          : progressoGeral >= 25
            ? { cls: 'warn', titulo: 'Atenção ao ritmo', detalhe: `${progressoGeral}% do progresso geral — acelerar envios` }
            : { cls: 'danger', titulo: 'Turno atrasado', detalhe: `${progressoGeral}% do progresso geral — priorizar lotes pendentes` };
    setContainerHtml(grid, `
      <div class="semaforo-turno ${semaforo.cls}" role="status">
        <span class="semaforo-dot" aria-hidden="true"></span>
        <span class="semaforo-text"><strong>${semaforo.titulo}</strong><small>${semaforo.detalhe}</small></span>
        <span class="semaforo-pct">${progressoGeral}%</span>
      </div>
      ${conferenciaCardHtml(dayRecords, reconciliacao, resumo)}
      <article class="kpi-card kpi-hero">
        <div class="kpi-head"><div class="kpi-label">Paletes no Dia</div><span class="kpi-tile">${iconSvg('package', 16)}</span></div>
        <div class="kpi-value">${totalPallets}</div>
        <div class="kpi-sub">${totalTrips} viagem(ns) · ${activeDrivers} motorista(s)</div>
        <span class="kpi-chip ${totalMeta > 0 && totalPallets >= totalMeta ? 'ok' : 'warn'}">${totalMeta > 0 ? Math.round((totalPallets / totalMeta) * 100) : 0}% da meta de paletes</span>
      </article>
      <article class="kpi-card">
        <div class="kpi-head"><div class="kpi-label">Saldo Restante Piso</div><span class="kpi-tile">${iconSvg('boxes', 16)}</span></div>
        <div class="kpi-value">${balance}</div>
        <div class="kpi-sub">${totalSent} / ${totalMeta} enviados ao piso (acumulado dos lotes)</div>
        <span class="kpi-chip ${balance <= 0 ? 'ok' : 'warn'}">${balance <= 0 ? 'Piso completo' : 'Falta enviar'}</span>
      </article>
      <article class="kpi-card">
        <div class="kpi-head"><div class="kpi-label">Estoque Físico</div><span class="kpi-tile">${iconSvg('inbox', 16)}</span></div>
        <div class="kpi-value"${stockPhysical < 0 ? ' style="color:var(--danger-text)"' : ''}>${stockPhysical}</div>
        <div class="kpi-sub">Falta receber: <strong>${missingReceive}</strong></div>
        <span class="kpi-chip ${stockPhysical < 0 ? 'danger' : missingReceive > 0 ? 'warn' : 'ok'}">${stockPhysical < 0 ? 'Divergência' : missingReceive > 0 ? 'Cobrar recebimento' : 'Estoque em dia'}</span>
      </article>
      <article class="kpi-card kpi-wide">
        <div class="kpi-head"><div class="kpi-label">Viagens / Meta do Dia</div><span class="kpi-tile">${iconSvg('truck', 16)}</span></div>
        <div class="kpi-value">${totalTrips}<span class="kpi-sub"> / ${metaViagensDia}</span></div>
        <div class="kpi-track"><span style="width:${metaViagensDia > 0 ? Math.min(100, Math.round((totalTrips / metaViagensDia) * 100)) : 0}%"></span></div>
        <div class="kpi-sub">${metaViagensDia > 0 ? Math.round((totalTrips / metaViagensDia) * 100) : 0}% da meta · ${activeDrivers} motorista(s)</div>
        <span class="kpi-chip ${metaViagensDia > 0 && totalTrips >= metaViagensDia ? 'ok' : 'warn'}">${metaViagensDia > 0 && totalTrips >= metaViagensDia ? 'Meta batida' : 'Em andamento'}</span>
      </article>
      <div class="ritmo-card">
        <div class="ritmo-title">Ritmo por hora · paletes enviados · viagens no topo</div>
        <div class="ritmo-bars">${(() => {
          const { targetDate, targetShift } = getFilters();
          const horas = window.Util.ritmoPorHora(dayRecords, cachedCiclos(), targetDate, targetShift);
          if (!horas.length) return '<small class="muted-small">Sem envios ainda neste filtro</small>';
          const max = Math.max(...horas.map((h) => h.paletes), 1);
          return horas.map((h) => `<span class="ritmo-col" title="${h.hora}h · ${h.paletes} paletes · ${h.viagens} viagem(ns)"><span class="ritmo-viagens">${h.viagens}</span><span class="ritmo-bar" style="height:${Math.max(6, Math.round((h.paletes / max) * 48))}px"></span><small>${h.hora}h</small></span>`).join('');
        })()}</div>
      </div>
      `);
  }

  function renderLotProgress(lots) {
    const container = el('cockpitLotsGrid');
    if (!container) return;
    if (!container.dataset.finalizarBound) {
      container.dataset.finalizarBound = '1';
      container.addEventListener('click', (event) => {
        const btnMat = event.target.closest('[data-mat-acao]');
        if (btnMat) { handleFinalizarMaterial(btnMat); return; }
        const btn = event.target.closest('[data-finalizar-acao]');
        if (btn) handleFinalizarLote(btn);
      });
    }

    if (!lots.length) {
      setFoldSummary('cockpitLotsSummary', 'nenhum lote');
      setContainerHtml(container, '<div class="empty-state"><strong class="empty-state-title">Nenhum lote no filtro</strong><p class="empty-state-text">Nenhum lote cadastrado ou movimentado para este filtro.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>');
      return;
    }

    const doneCount = lots.filter((lot) => lotSentComplete(lot.items) || lot.finalizado).length;
    const divergentCount = lots.filter((lot) => !lot.finalizado && lot.items.some((c) => !c.finalizado && c.stock < 0)).length;
    if (divergentCount) {
      setFoldSummary('cockpitLotsSummary', `${lots.length} lote(s) · ${divergentCount} com divergência`, 'danger');
    } else {
      setFoldSummary('cockpitLotsSummary', `${lots.length} lote(s) · ${doneCount} concluído(s)`);
    }
    const lotsOrdenados = [...lots].sort((a, b) => {
      const score = (lot) => {
        const meta = lot.totalMeta || lot.items.reduce((s, c) => s + c.meta, 0);
        const sent = lot.items.reduce((s, c) => s + c.sent, 0);
        const divergent = (!lot.finalizado && lot.items.some((c) => !c.finalizado && c.stock < 0)) ? 1000 : 0;
        if (lot.finalizado) return -1000;
        const falta = meta > 0 ? (meta - sent) / meta : 0;
        return divergent + falta * 100;
      };
      return score(b) - score(a);
    });
    let gargalo = null;
    lots.forEach((lot) => { if (lot.finalizado) return; lot.items.forEach((c) => {
      if (c.finalizado) return;
      const falta = Math.max(0, c.meta - c.sent);
      if (falta > 0 && (!gargalo || falta > gargalo.falta)) {
        gargalo = { lote: lot.name, modelo: lot.model, componente: c.name || c.component || '', falta, meta: c.meta, sent: c.sent };
      }
    }); });
    const gargaloHtml = gargalo ? `
      <article class="gargalo-card">
        <span class="gargalo-tag">Gargalo agora</span>
        <strong>${escapeHtml(gargalo.componente)} · ${escapeHtml(window.Util.rotuloLote(gargalo.modelo, gargalo.lote))}</strong>
        <small>Faltam ${gargalo.falta} paletes (${gargalo.sent}/${gargalo.meta} enviados) — priorizar este material</small>
      </article>` : '';
    setContainerHtml(container, gargaloHtml + lotsOrdenados.map((lot) => {
      const progLote = window.Util.progressoEfetivoLote(lot.items, lot.finalizado);
      const sentTotal = progLote.sent;
      const recvTotal = progLote.received;
      const metaTotal = lot.totalMeta || progLote.meta;
      const pctSent = metaTotal > 0 ? Math.min(100, Math.round((sentTotal / metaTotal) * 100)) : 0;
      const pctRecv = metaTotal > 0 ? Math.min(100, Math.round((recvTotal / metaTotal) * 100)) : 0;
      const done = lotSentComplete(lot.items) || lot.finalizado;
      const divergent = !lot.finalizado && lot.items.some((c) => !c.finalizado && c.stock < 0);
      const saldoRestante = shortfallsByComponent(lot.items).balance;
      const lotKey = lotKeyOf(lot.name, lot.model);
      const flashing = lotFlash.key === lotKey && Date.now() < lotFlash.until;

      return `
        <article class="pending-lot${divergent ? ' row-exception lot-divergent' : ''}${flashing ? ' lot-highlight-flash' : ''}" data-lot-key="${escapeHtml(lotKey)}" data-lot-name="${escapeHtml(lot.name)}" data-lot-model="${escapeHtml(lot.model)}">
          <div class="u-89e8b48d">
            <strong class="u-8db14728">${escapeHtml(window.Util.rotuloLote(lot.model, lot.name))}${lot.shift ? ` (${escapeHtml(lot.shift)})` : ''}${divergent ? ` <span class="status-tag lot-divergence-badge">${iconSvg('triangle-alert', 12)} Divergência</span>` : ''}${lot.finalizado ? ' <span class="status-tag ok">Finalizado</span>' : ''}</strong>
            <span class="status-tag ${done && !divergent ? 'ok' : ''}">Piso: ${sentTotal}/${metaTotal} (${pctSent}%) · Est: ${recvTotal}/${metaTotal} (${pctRecv}%)</span>
          </div>
          <div class="pending-track u-d51702bf"><span style="width:${pctSent}%"></span></div>
          <div class="u-229b3053">
            ${lot.items.map((c) => {
              const saldoPiso = c.finalizado ? 0 : Math.max(0, c.meta - c.sent);
              const faltaRec = c.finalizado ? 0 : Math.max(0, c.meta - c.received);
              const stockVal = c.received - c.sent;
              return `<div>
                <div class="u-e2589263">
                  <span>${escapeHtml(c.name)}${c.finalizado ? ' <span class="status-tag ok">Finalizado</span>' : ''}</span>
                  <span>Piso: <strong>${c.sent}/${c.meta}</strong> (Falta ${saldoPiso}) · Est: <strong style="${stockVal < 0 ? 'color:var(--danger-text)' : ''}">${stockVal}</strong> (Cobrar ${faltaRec})</span>
                </div>
                <div class="item-track"><span style="width:${c.meta > 0 ? Math.min(100, Math.round((c.sent / c.meta) * 100)) : 0}%"></span></div>
                ${canFinalizarMaterial() && !lot.finalizado ? `<button type="button" class="button ${c.materialFinalizado ? 'button-ghost' : ''}" data-mat-acao="${c.materialFinalizado ? 'reabrir' : 'finalizar'}" data-mat-model="${escapeHtml(lot.model)}" data-mat-lot="${escapeHtml(lot.name)}" data-mat-comp="${escapeHtml(c.name)}" data-mat-origem="${escapeHtml(lot.shift || '')}" data-mat-saldo="${saldoPiso}" data-mat-estoque="${stockVal}">${c.materialFinalizado ? 'Reabrir material' : 'Finalizar material'}</button>` : ''}
              </div>`;
            }).join('')}
          </div>
          ${canCloseShift() ? `<button type="button" class="button ${lot.finalizado ? 'button-ghost' : ''}" data-finalizar-acao="${lot.finalizado ? 'reabrir' : 'finalizar'}" data-lot-name="${escapeHtml(lot.name)}" data-lot-model="${escapeHtml(lot.model)}" data-saldo="${saldoRestante}">${lot.finalizado ? 'Reabrir lote' : 'Finalizar lote'}</button>` : ''}
        </article>`;
    }).join(''));
  }

  function renderModelVolume(dayRecords) {
    const container = el('cockpitModelsGrid');
    if (!container) return;

    if (!dayRecords.length) {
      setFoldSummary('cockpitModelsSummary', 'sem movimentação');
      container.innerHTML = '<div class="empty-state"><strong class="empty-state-title">Sem movimentação</strong><p class="empty-state-text">Nenhuma movimentação registrada na data selecionada.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }

    const byModel = new Map();
    let grandTotal = 0;
    (resumoConferido(dayRecords).viagens || []).forEach((v) => {
      (v.itens || []).forEach((item) => {
        if (!String(item.modelo || '').trim()) return;
        const model = normModel(item.modelo) || 'OUTROS';
        const qty = Number(item.paletes) || 0;
        byModel.set(model, (byModel.get(model) || 0) + qty);
        grandTotal += qty;
      });
    });

    const sorted = [...byModel.entries()].sort((a, b) => b[1] - a[1]);
    setFoldSummary('cockpitModelsSummary', `${sorted.length} modelo(s) · ${grandTotal} paletes`);
    container.innerHTML = sorted.map(([model, qty]) => {
      const pct = grandTotal > 0 ? Math.round((qty / grandTotal) * 100) : 0;
      return `
        <div>
          <div class="u-1e956e21">
            <strong>${escapeHtml(model)}</strong>
            <span>${qty} paletes (${pct}%)</span>
          </div>
          <div class="pending-track"><span style="width:${pct}%"></span></div>
        </div>`;
    }).join('');
  }

  function renderDriverProductivity(dayRecords) {
    const container = el('cockpitDriversList');
    if (!container) return;

    if (!dayRecords.length) {
      setFoldSummary('cockpitDriversSummary', 'sem viagens');
      container.innerHTML = '<div class="empty-state"><strong class="empty-state-title">Sem viagens</strong><p class="empty-state-text">Sem viagens registradas para calcular produtividade.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }

    // Mesma base fundida do KPI/relatorio (resumoViagensOperador):
    // primeiro nome do lancamento linka ao nome completo das
    // Frotas/correcoes — agrupar pelo nome cru duplicava a linha
    // (EDVALDO + EDVALDO DA CONCEICAO) na Produtividade.
    const drivers = new Map();
    Object.values(resumoConferido(dayRecords).porMotorista).forEach((resumo) => {
      // Chave por matricula: homonimo nao sobrescreve a linha do
      // outro (antes drivers.set(nome) apagava a primeira).
      const chave = window.Util.chaveExibicaoMotorista(resumo.nome, resumo.matricula);
      const atual = drivers.get(chave) || { nome: resumo.nome, pallets: 0, trips: { size: 0 } };
      atual.pallets += Number(resumo.paletes) || 0;
      atual.trips.size += Number(resumo.viagens) || 0;
      drivers.set(chave, atual);
    });

    const sorted = [...drivers.values()]
      .map((info) => [info.nome, info])
      .sort((a, b) => b[1].pallets - a[1].pallets);
    setFoldSummary('cockpitDriversSummary', `${sorted.length} motorista(s)`);
    const topPallets = sorted[0][1].pallets || 1;

    container.innerHTML = sorted.map(([driver, info], idx) => {
      const pct = Math.round((info.pallets / topPallets) * 100);
      return `
        <div>
          <div class="u-1e956e21">
            <span><strong>#${idx + 1} ${escapeHtml(driver)}</strong></span>
            <span>${info.pallets} paletes · ${info.trips.size} viagem(ns)</span>
          </div>
          <div class="pending-track"><span style="width:${pct}%"></span></div>
        </div>`;
    }).join('');
  }

  function renderBilingualSummary(dayRecords, lots) {
    const box = el('cockpitBilingualCard');
    if (!box) return;

    const { targetDate, targetShift } = getFilters();
    const shiftLabel = targetShift !== 'ALL' ? targetShift : 'Todos os Turnos (全班次)';
    const coordinator = latestContext.coordinator || '—';
    const leadership = latestContext.leadership || '—';
    const responsible = latestContext.operator || '—';

    const resumo = resumoConferido(dayRecords);
    const totalPallets = resumo.totalPaletes;
    const totalTrips = resumo.totalViagens;

    const modelLines = [];
    const byModel = new Map();
    (resumo.viagens || []).forEach((v) => {
      (v.itens || []).forEach((item) => {
        if (!String(item.modelo || '').trim()) return;
        const m = normModel(item.modelo) || 'OUTROS';
        byModel.set(m, (byModel.get(m) || 0) + (Number(item.paletes) || 0));
      });
    });
    [...byModel.entries()].sort((a, b) => b[1] - a[1]).forEach(([m, q]) => {
      modelLines.push(`• ${m}: ${q} paletes (托盘)`);
    });

    const lotLines = lots.map((l) => {
      const sent = l.items.reduce((s, c) => s + c.sent, 0);
      const recv = l.items.reduce((s, c) => s + c.received, 0);
      const meta = l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      const { balance: saldo, missingReceive: cobrar } = shortfallsByComponent(l.items);
      return l.finalizado
        ? `• ${window.Util.rotuloLote(l.model, l.name)}: FINALIZADO (已结束) · Piso ${sent}/${meta} | Estoque ${recv}/${meta}`
        : `• ${window.Util.rotuloLote(l.model, l.name)}: Piso acumulado ${sent}/${meta} (Falta/待发: ${saldo}) | Estoque ${recv}/${meta} (Cobrar/缺收: ${cobrar})`;
    });

    const text = [
      '📊 COCKPIT LOGÍSTICO · ENTREGA DE MATERIAIS (物料配送看板)',
      `📅 Data (日期): ${formatBrDate(targetDate)} | 🕒 Turno (班次): ${shiftLabel}`,
      `👔 Coordenador (协调员): ${coordinator} | Liderança (班长): ${leadership}`,
      `👷 Responsável (负责人): ${responsible}`,
      '',
      `📦 Movimentação do Dia (当日配送总量): ${totalPallets} paletes (托盘) | ${totalTrips} viagens (车次)`,
      ...(modelLines.length ? ['🚗 Volume por Modelo (各车型配送量):', ...modelLines] : ['🚗 Volume por Modelo (各车型配送量): Sem registros (无记录)']),
      '',
      ...(lotLines.length ? ['📋 Status dos Lotes & Cobrança (批次进度及催料):', ...lotLines] : ['📋 Status dos Lotes & Cobrança (批次进度及催料): Nenhum lote ativo (无进行中批次)'])
    ].join('\n');

    setFoldSummary('cockpitBilingualSummary', `${totalPallets} paletes · ${totalTrips} viagem(ns)`);
    if ('value' in box) box.value = text;
    else box.textContent = text;
  }

  function renderAuditTable(allDayRecords) {
    const tbody = el('cockpitTableBody');
    if (!tbody) return;

    if (!allDayRecords.length) {
      setFoldSummary('cockpitAuditSummary', 'nenhum lançamento');
      tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><strong class="empty-state-title">Nenhum lançamento</strong><p class="empty-state-text">Nenhum lançamento encontrado para os filtros selecionados.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div></td></tr>';
      return;
    }

    const sorted = allDayRecords.slice().sort((a, b) => String(b.DataHora || '').localeCompare(String(a.DataHora || '')));
    setFoldSummary('cockpitAuditSummary', `${sorted.length} lançamento(s)`);
    tbody.innerHTML = sorted.map((r) => {
      const isVoid = String(r.Status || '').toUpperCase() === 'ESTORNADO';
      const correcao = window.Util.isCorrecaoConferencia(r);
      return `<tr>
        <td>${escapeHtml(formatHour(r))}</td>
        <td>${escapeHtml(r.Turno || '')}</td>
        <td>${correcao ? '<strong>Correção de viagem</strong> · sem material' : `<strong>${escapeHtml(window.Util.rotuloLote(r.Modelo_Base, r.Nome_Lote))}</strong> · ${escapeHtml(r.Componente || '')}`}</td>
        <td><strong>${Number(r.Qtd_Enviada) || 0}</strong></td>
        <td>${escapeHtml(r.Motorista || '')} / ${escapeHtml(r.Frota || '')}</td>
        <td>${escapeHtml(r.Operador || '')}</td>
        <td><span class="status-tag ${isVoid ? 'void' : 'ok'}">${isVoid ? 'ESTORNADO' : (correcao ? 'CORRIGIDO' : 'ENTREGUE')}</span></td>
      </tr>`;
    }).join('');
  }

  function render() {
    bindEvents();
    syncShiftFilterUi();
    applyDefaultDateIfNeeded();

    const catalog = catalogMap(latestContext);
    const dayRecords = filterRecordsList(false);
    const allDayRecords = filterRecordsList(true);
    const lots = buildLotStats(catalog);

    // B3 (P2): faixa "Atenção agora" no topo do cockpit.
    updateCockpitAttentionStrip(lots);

    renderHeaderMeta(dayRecords, lots);
    renderKpis(dayRecords, lots);
    renderLotProgress(lots);
    renderModelVolume(dayRecords);
    renderDriverProductivity(dayRecords);
    renderBilingualSummary(dayRecords, lots);
    renderAuditTable(allDayRecords);
    ensureClosingCard();
    renderClosingCard();
    renderComplementoCard();

    if (el('cockpitImagePreviewCard') && !el('cockpitImagePreviewCard').hidden) {
      generateReportImage(lastGeneratedPng.mode, lastGeneratedPng.theme, false, false);
    }
  }

  function update(records = [], context = {}) {
    latestRecords = Array.isArray(records) ? records : [];
    latestContext = context || {};
    syncShiftFilterUi();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }

  return {
    update,
    render,
    showLoading,
    generateImage: () => generateCockpitImage(true, true),
    generateReportImage
  };
})();

window.Cockpit = Cockpit;