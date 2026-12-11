const Cockpit = (() => {
  'use strict';

  const SINGLE_SHIFT_PROFILES = ['SUPORTE_TURNO', 'LIDER_TURNO', 'OPERADOR', 'ESTOQUISTA', 'MOTORISTA'];

  const DEFAULT_MODELS = {
    EQE: { total: 233, components: [{ name: 'Aramados baixos', meta: 60 }, { name: 'Aramados altos', meta: 38 }, { name: 'Caixarias', meta: 135 }] },
    HA2: { total: 240, components: [{ name: 'Aramados baixos', meta: 60 }, { name: 'Aramados altos', meta: 60 }, { name: 'Escapamentos', meta: 120 }] },
    'SA2/SA6': { total: 120, components: [{ name: 'Barcas', meta: 40 }, { name: 'Motores / Eixos', meta: 40 }, { name: 'Aramados de Caixas', meta: 40 }] },
    SC3: { total: 120, components: [{ name: 'Aramados baixos', meta: 30 }, { name: 'Aramados altos', meta: 30 }, { name: 'Caixarias', meta: 60 }] },
    PBP: { total: 387, components: [{ name: 'Aramados altos e baixos', meta: 60 }, { name: 'Caixarias', meta: 87 }, { name: 'Jantes', meta: 240 }] }
  };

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

  // Fator de multiplicação de resolução (3x = 3720px Ultra-HD para máxima nitidez no WhatsApp)
  const HD_SCALE = 3;

  let latestRecords = [];
  let latestContext = {};
  let eventsBound = false;
  // A1: estado do padrão automático da data do cockpit.
  // lastAutoDateShift = turno usado na última aplicação automática;
  // dateManuallySet = usuário trocou a data na mão (nunca sobrescrever).
  let lastAutoDateShift = null;
  let dateManuallySet = false;
  // A4: trava reentrância do "Finalizar turno" enquanto grava.
  let finalizingReport = false;
  let lastGeneratedPng = {
    dataUrl: '',
    filename: 'cockpit-byd.png',
    shiftDisplay: '',
    mode: 'general', // 'general' | 'pending' | 'recebimento'
    theme: 'dark'
  };

  const el = (id) => document.getElementById(id);
  const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));

  function translateComponentZh(name) {
    const key = String(name || '').trim().toLowerCase();
    return COMPONENT_ZH[key] || '物料组件';
  }

  function todayStr(date = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  }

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
    const effective = effectiveDefaultShift();
    const d = new Date(now.getTime());
    const mins = d.getHours() * 60 + d.getMinutes();
    if (effective === 'Turno C' && mins < 9 * 60) {
      d.setDate(d.getDate() - 1);
    }
    return todayStr(d);
  }

  // Aplica o padrão automático da data, sem sobrescrever a escolha
  // manual do usuário. Reaplica quando o turno em exibição muda
  // (ex.: o bindEvents roda no DOMContentLoaded, antes da sessão
  // chegar; o render() com a sessão real corrige o padrão).
  function applyDefaultDateIfNeeded() {
    const dateInput = el('cockpitDateFilter');
    if (!dateInput) return;
    const effShift = effectiveDefaultShift();
    if (!dateInput.value ||
        (!dateManuallySet && lastAutoDateShift !== null && lastAutoDateShift !== effShift)) {
      dateInput.value = defaultOperationalDate();
      lastAutoDateShift = effShift;
    }
  }

  function formatBrDate(isoDate) {
    const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '--/--/----';
  }

  function formatShortDate(isoDate) {
    const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}` : '--/--';
  }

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

  function normTurn(value) {
    const s = String(value || '').trim();
    if (!s || /^todos/i.test(s) || /^geral$/i.test(s)) return 'ALL';
    const m = s.match(/([ABC])$/i);
    return m ? `Turno ${m[1].toUpperCase()}` : s;
  }

  function getLockedShiftInfo() {
    const dbSession = (typeof DB !== 'undefined' && typeof DB.getSession === 'function') ? DB.getSession() : null;
    const rawProfile = String(latestContext.profile || dbSession?.Perfil || '').trim().toUpperCase();
    const isLocked = Boolean(latestContext.lockShiftFilter) || SINGLE_SHIFT_PROFILES.includes(rawProfile);
    const rawTurn = latestContext.linkedShift || dbSession?.Turno_Vinculado || latestContext.shift || dbSession?.Turno || '';
    const normalizedTurn = normTurn(rawTurn);
    return {
      isLocked,
      profile: rawProfile,
      lockedTurn: (isLocked && normalizedTurn !== 'ALL') ? normalizedTurn : ''
    };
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
    const s = String(model || '').trim().toUpperCase().replace(/\s+/g, '');
    if (s === 'SA2' || s === 'SA6' || s === 'SA2/SA6') return 'SA2/SA6';
    return s;
  }

  function showToast(msg) {
    const toast = el('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('visible');
    setTimeout(() => toast.classList.remove('visible'), 3600);
  }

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
        showToast(`✅ Imagem HD pronta (${shiftLabel || 'PNG'})!`);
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

    showToast(`⬇️ Baixando ${filename} em Alta Definição`);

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
    const mKey = normModel(model);
    const lKey = String(lotName || '').trim().toLocaleLowerCase('pt-BR');
    const cKey = String(compName || '').trim().toLocaleLowerCase('pt-BR');
    return getStockSaldos().find(
      (s) =>
        normModel(s.Modelo_Base) === mKey &&
        String(s.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR') === lKey &&
        String(s.Componente || '').trim().toLocaleLowerCase('pt-BR') === cKey
    ) || null;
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
      darkBtn.textContent = '🌙 Cockpit Dark';
      darkBtn.addEventListener('click', () => generateReportImage('general', 'dark', true, true));

      const whiteBtn = document.createElement('button');
      whiteBtn.id = 'generateCockpitWhiteBtn';
      whiteBtn.type = 'button';
      whiteBtn.className = 'button button-ghost';
      whiteBtn.textContent = '☀️ Cockpit White';
      whiteBtn.addEventListener('click', () => generateReportImage('general', 'white', true, true));

      const pendingBtn = document.createElement('button');
      pendingBtn.id = 'generatePendingBilingualBtn';
      pendingBtn.type = 'button';
      pendingBtn.className = 'button button-danger';
      pendingBtn.textContent = '⚠️ Pendências Piso';
      pendingBtn.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'white' : 'dark';
        generateReportImage('pending', currentTheme, true, true);
      });

      const stockChargeBtn = document.createElement('button');
      stockChargeBtn.id = 'generateStockChargeBtn';
      stockChargeBtn.type = 'button';
      stockChargeBtn.className = 'button button-cyan';
      stockChargeBtn.textContent = '📥 Cobrança PT/ZH';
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
          <div style="min-width:0;width:100%;">
            <h3 id="cockpitPreviewTitle" class="card-title">Imagem do Relatório Gerada (PNG HD)</h3>
            <p class="card-sub" style="margin-top:2px;">Alterne entre Dark/White ou Geral/Pendências/Cobrança e baixe ou compartilhe.</p>
          </div>
          <div class="action-row cockpit-actions-wrap">
            <button id="previewModeGeneralBtn" class="button button-ghost" type="button">📊 Geral</button>
            <button id="previewModePendingBtn" class="button button-ghost" type="button">⚠️ Piso PT/ZH</button>
            <button id="previewModeStockBtn" class="button button-ghost" type="button">📥 Cobrança PT/ZH</button>
            <button id="previewThemeDarkBtn" class="button button-ghost" type="button">🌙 Dark</button>
            <button id="previewThemeWhiteBtn" class="button button-ghost" type="button">☀️ White</button>
            <button id="shareCockpitImageBtn" class="button button-primary" type="button">📤 Compartilhar</button>
            <button id="downloadCockpitImageAgain" class="button button-cyan" type="button">⬇️ Baixar PNG</button>
          </div>
        </div>
        <img id="cockpitGeneratedImg" alt="Relatório Logístico BYD" style="width:100%;max-width:100%;border-radius:12px;margin-top:12px;border:1px solid var(--border);display:block;">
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
      window.setInterval(refreshCockpitAttentionStrip, 60000);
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
    // A4: botão "Finalizar turno" ao lado do copiar — criado aqui para não
    // tocar o index.html (nenhum ID existente muda).
    if (copyBtn && !el('finalizeTurnoBtn')) {
      const finalizeBtn = document.createElement('button');
      finalizeBtn.id = 'finalizeTurnoBtn';
      finalizeBtn.type = 'button';
      finalizeBtn.className = 'button button-success';
      finalizeBtn.textContent = '✅ Finalizar turno';
      finalizeBtn.addEventListener('click', handleFinalizeTurno);
      copyBtn.insertAdjacentElement('afterend', finalizeBtn);
    }
    updateFinalizeButtonState();
  }

  function copyText(text) {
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

  // A4 — relatório final gravado (relatorios_turno). Um dia operacional +
  // um turno = um relatório final; gerar de novo mostra o gravado.
  function readBilingualText() {
    const box = el('cockpitBilingualCard');
    return box ? (box.value !== undefined ? box.value : box.textContent) : '';
  }

  function findSavedReportForFilter() {
    if (typeof DB === 'undefined' || typeof DB.getCachedRelatorios !== 'function') return null;
    const { targetDate, targetShift } = getFilters();
    if (targetShift === 'ALL') return null;
    return (DB.getCachedRelatorios() || []).find((r) =>
      r.Data_Operacional === targetDate && normTurn(r.Turno) === targetShift) || null;
  }

  function formatSavedTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function updateFinalizeButtonState() {
    const btn = el('finalizeTurnoBtn');
    if (!btn) return;
    btn.disabled = finalizingReport;
    if (finalizingReport) {
      btn.textContent = '⏳ Gravando...';
      return;
    }
    const saved = findSavedReportForFilter();
    btn.textContent = saved ? '✅ Final gravado' : '✅ Finalizar turno';
  }

  async function handleFinalizeTurno() {
    if (finalizingReport) return;
    if (typeof DB === 'undefined' || typeof DB.sendOrQueue !== 'function') {
      showToast('⚠️ Banco indisponível no momento. Tente de novo.');
      return;
    }
    const { targetDate, targetShift } = getFilters();
    if (targetShift === 'ALL') {
      showToast('Selecione um turno no filtro antes de finalizar.');
      return;
    }
    const text = readBilingualText();
    if (!text.trim()) {
      showToast('Nada para finalizar: o resumo bilíngue está vazio.');
      return;
    }
    finalizingReport = true;
    updateFinalizeButtonState();
    try {
      const res = await DB.sendOrQueue({
        action: 'gravar_relatorio_turno',
        Data_Operacional: targetDate,
        Turno: targetShift,
        Resumo: text
      });
      if (res && res.existed && res.relatorio) {
        const saved = res.relatorio;
        const box = el('cockpitBilingualCard');
        if (box) {
          if ('value' in box) box.value = saved.Resumo;
          else box.textContent = saved.Resumo;
        }
        const when = formatSavedTime(saved.Gerado_Em);
        showToast(`✅ Relatório final já gravado por ${saved.Gerado_Por || 'alguém da liderança'}${when ? ` às ${when}` : ''} — mostrando o gravado.`);
      } else {
        showToast('✅ Relatório final gravado no banco.');
      }
      try { await DB.sincronizarLeitura(); } catch (_) {}
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      if (msg.includes('NETWORK_ERROR') || msg.includes('sem conexão')) {
        showToast('Sem internet. O relatório final será gravado ao reconectar.');
      } else {
        showToast(`⚠️ Não consegui gravar o relatório final: ${msg || 'erro desconhecido'}`);
      }
    } finally {
      finalizingReport = false;
      updateFinalizeButtonState();
    }
  }

  function copyBilingualReport() {
    const box = el('cockpitBilingualCard');
    const text = box ? (box.value !== undefined ? box.value : box.textContent) : '';
    if (!text.trim()) return;
    copyText(text).then(() => showToast('📋 Resumo Bilíngue (PT/ZH) copiado!'));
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
        .map((r) => `${normModel(r.Modelo_Base)}|${String(r.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}`)
    );

    const map = new Map();

    const ensureLot = (name, model, shift = '') => {
      const mKey = normModel(model);
      const lName = String(name || '').trim();
      const sNorm = normTurn(shift);
      if (!lName || !mKey) return null;
      if (targetShift !== 'ALL' && sNorm !== 'ALL' && sNorm !== targetShift) return null;
      const key = `${mKey}|${lName.toLocaleLowerCase('pt-BR')}`;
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
      progressList.forEach((p) => {
        const entry = ensureLot(p.Nome_Lote, p.Modelo_Base, p.Turno_Vinculado);
        if (!entry) return;
        if (Number(p.Total_Meta) > 0) entry.totalMeta = Number(p.Total_Meta);
        if (Array.isArray(p.Itens) && p.Itens.length) {
          entry.items = p.Itens.map((it) => ({
            name: String(it.Componente || '').trim(),
            meta: Number(it.Meta) || 0,
            sent: Number(it.Enviado) || 0,
            received: 0,
            stock: 0
          }));
        }
      });
    } else {
      validRecords.forEach((r) => {
        const entry = ensureLot(r.Nome_Lote, r.Modelo_Base, r.Turno);
        if (!entry) return;
        const comp = entry.items.find((c) => c.name.toLocaleLowerCase('pt-BR') === String(r.Componente || '').trim().toLocaleLowerCase('pt-BR'));
        if (comp) comp.sent += Number(r.Qtd_Enviada) || 0;
        else entry.items.push({ name: String(r.Componente || '').trim(), meta: 0, sent: Number(r.Qtd_Enviada) || 0, received: 0, stock: 0 });
      });
    }

    // Enriquece cada item com os dados do Estoque (Entrado_Total e Em_Estoque)
    map.forEach((lot) => {
      lot.items.forEach((it) => {
        const st = findStockEntry(lot.model, lot.name, it.name);
        const received = st ? (Number(st.Entrado_Total) || 0) : 0;
        it.received = received;
        it.stock = received - it.sent;
      });
    });

    return [...map.values()].filter((lot) => {
      if (targetShift !== 'ALL') {
        if (lot.shift && lot.shift !== targetShift) return false;
        if (isLocked && lockedTurn && !lot.shift) {
          const key = `${lot.model}|${lot.name.toLocaleLowerCase('pt-BR')}`;
          const hasShiftActivity = validRecords.some(
            (r) => `${normModel(r.Modelo_Base)}|${String(r.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}` === key
          );
          if (!hasShiftActivity) return false;
        }
      }
      const sent = lot.items.reduce((s, c) => s + c.sent, 0);
      const received = lot.items.reduce((s, c) => s + c.received, 0);
      const meta = lot.totalMeta || lot.items.reduce((s, c) => s + c.meta, 0);
      const hasDivergence = lot.items.some((c) => c.stock < 0);
      const isDone = meta > 0 && sent >= meta && received >= meta && !hasDivergence;
      if (!isDone) return true;
      const key = `${lot.model}|${lot.name.toLocaleLowerCase('pt-BR')}`;
      return movedOnTargetDate.has(key);
    });
  }

  // B3 (P2): faixa "Atenção agora" no topo do cockpit.
  // Prioridade: frota crítica → frota em atenção → lote com divergência → tudo no trilho.
  // A divergência do lote é a mesma do cockpit: algum item com stock < 0 (enviado > recebido).
  let cockpitAttentionTimerStarted = false;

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
      lot.items.forEach((it) => {
        if (it.stock < 0 && Math.abs(it.stock) > worstGap) {
          worstGap = Math.abs(it.stock);
          worstLot = lot;
          worstItem = it;
        }
      });
    });
    if (worstLot) {
      return { kind: 'divergence', fleet: null, lot: { name: worstLot.name, model: worstLot.model, item: worstItem.name, sent: worstItem.sent, received: worstItem.received, gap: worstGap } };
    }
    return { kind: 'clear', fleet: fleetAtt, lot: null };
  }

  function cockpitAttentionStripHtml(item, scopeLabel) {
    const label = `Atenção agora · ${scopeLabel}`;
    if (item.kind === 'clear') {
      const n = item.fleet ? item.fleet.trackedCount : 0;
      return `<article class="card card-hero attention-strip attention-clear">
        <div class="attention-strip-inner">
          <div>
            <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;opacity:.8;">${escapeHtml(label)}</div>
            <strong style="font-size:1rem;">✅ Tudo no trilho — nenhuma frota perto do limite e nenhum lote com divergência${n ? ` (${n} em ciclo)` : ''}.</strong>
          </div>
        </div>
      </article>`;
    }
    if (item.kind === 'divergence') {
      const lot = item.lot;
      return `<article class="card card-hero attention-strip attention-divergence">
        <div class="attention-strip-inner">
          <div>
            <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;opacity:.8;">${escapeHtml(label)}</div>
            <strong style="font-size:1rem;">⚠️ Lote ${escapeHtml(lot.name)} · ${escapeHtml(lot.model)} com divergência — ${escapeHtml(lot.item)}: enviado ${lot.sent}, recebido ${lot.received}.</strong>
            <div style="font-size:.82rem;opacity:.85;">Conferir o lançamento antes de fechar o turno.</div>
          </div>
          <button type="button" class="button" data-attention-action="lote">Ver lote</button>
        </div>
      </article>`;
    }
    const att = item.fleet;
    const sub = `Saída ${att.transitoMin}m + Descarga ${att.descargaMin}m + Retorno ${att.retornoMin}m · Maior retenção: ${escapeHtml(att.bottleneckStage)}`;
    if (item.kind === 'critical') {
      return `<article class="card card-hero attention-strip attention-critical">
        <div class="attention-strip-inner">
          <div>
            <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;opacity:.8;">${escapeHtml(label)}</div>
            <strong style="font-size:1rem;">🚨 Frota ${escapeHtml(att.frota)} a ${att.totalMin} min — ${att.overMin} min acima do limite · ${escapeHtml(att.motorista)}</strong>
            <div style="font-size:.82rem;opacity:.85;">${sub}</div>
          </div>
          <button type="button" class="button button-danger" data-attention-action="frota">Ver frota</button>
        </div>
      </article>`;
    }
    return `<article class="card card-hero attention-strip attention-warn">
      <div class="attention-strip-inner">
        <div>
          <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;opacity:.8;">${escapeHtml(label)}</div>
          <strong style="font-size:1rem;">⚠️ Frota ${escapeHtml(att.frota)} a ${att.totalMin} min do limite — faltam ${att.minLeft} min · ${escapeHtml(att.motorista)}</strong>
          <div style="font-size:.82rem;opacity:.85;">${sub}</div>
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
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (btn.dataset.attentionAction === 'frota') {
        const navBtn = document.querySelector('[data-view="frotas"]');
        if (navBtn) navBtn.click();
      } else if (btn.dataset.attentionAction === 'lote') {
        const grid = document.getElementById('cockpitLotsGrid');
        if (grid) grid.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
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
    const key = item.kind === 'clear'
      ? `clear|${item.fleet ? item.fleet.trackedCount : 0}|${scopeLabel}`
      : item.kind === 'divergence'
        ? `divergence|${item.lot.name}|${item.lot.model}|${item.lot.gap}|${scopeLabel}`
        : `${item.kind}|${item.fleet.frota}|${item.fleet.totalMin}|${scopeLabel}`;
    if (host.dataset.attentionKey === key) return;
    host.dataset.attentionKey = key;
    const html = cockpitAttentionStripHtml(item, scopeLabel);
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
    const todayPallets = dayRecords.reduce((s, r) => s + (Number(r.Qtd_Enviada) || 0), 0);
    const totalTrips = new Set(dayRecords.map((r) => r.ID_Viagem || r.ID_Apontamento)).size;

    let totalMeta = 0;
    let totalSent = 0;
    let totalReceived = 0;
    let doneLots = 0;

    const lotRows = lots.map((l, idx) => {
      const sent = l.items.reduce((s, c) => s + c.sent, 0);
      const received = l.items.reduce((s, c) => s + c.received, 0);
      const meta = l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      const balance = Math.max(0, meta - sent);
      const missingReceive = Math.max(0, meta - received);
      const stockPhysical = received - sent;
      const pctNum = meta > 0 ? Math.min(100, (sent / meta) * 100) : 0;
      const recvPctNum = meta > 0 ? Math.min(100, (received / meta) * 100) : 0;
      const isDone = meta > 0 && sent >= meta;
      if (isDone) doneLots += 1;
      totalMeta += meta;
      totalSent += sent;
      totalReceived += received;

      return {
        index: String(idx + 1).padStart(2, '0'),
        name: l.name,
        model: l.model,
        shift: l.shift,
        label: l.name.toUpperCase().includes(l.model) ? l.name : `${l.name} - ${l.model}`,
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
        items: l.items.map((c) => {
          const cMeta = Number(c.meta) || 0;
          const cSent = Number(c.sent) || 0;
          const cRecv = Number(c.received) || 0;
          return {
            name: c.name,
            zh: translateComponentZh(c.name),
            meta: cMeta,
            sent: cSent,
            received: cRecv,
            stock: cRecv - cSent,
            balance: Math.max(0, cMeta - cSent),
            missingReceive: Math.max(0, cMeta - cRecv)
          };
        }),
        status: isDone ? 'CONCLUÍDO / 已完成' : (sent > 0 ? 'EM ANDAMENTO / 进行中' : 'PENDENTE / 待发')
      };
    });

    const openLots = lotRows.filter((r) => !r.isDone);
    const openLotsMeta = openLots.reduce((s, r) => s + r.meta, 0);
    const openLotsSent = openLots.reduce((s, r) => s + r.sent, 0);
    const openLotsBalance = openLots.reduce((s, r) => s + r.balance, 0);

    // Métricas específicas do Estoque / Cobrança de Recebimento
    const chargeLots = lotRows.filter((r) => r.missingReceive > 0 || r.stockPhysical < 0);
    const totalMissingReceive = lotRows.reduce((s, r) => s + r.missingReceive, 0);
    const totalStockPhysical = lotRows.reduce((s, r) => s + r.stockPhysical, 0);

    const divergences = [];
    lotRows.forEach((r) => {
      r.items.forEach((it) => {
        if (it.stock < 0) {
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

    const balance = Math.max(0, totalMeta - totalSent);
    const pendingLots = Math.max(0, lots.length - doneLots);
    const pctNum = totalMeta > 0 ? Math.min(100, (totalSent / totalMeta) * 100) : 0;
    const pctStr = pctNum.toFixed(1).replace('.', ',');

    let activeHours = 1;
    if (dayRecords.length > 1) {
      const times = dayRecords
        .map((r) => new Date(r.DataHora || '').getTime())
        .filter((t) => !Number.isNaN(t))
        .sort((a, b) => a - b);
      if (times.length >= 2) {
        const diffHours = (times[times.length - 1] - times[0]) / 3600000;
        activeHours = Math.min(8, Math.max(1, diffHours));
      }
    }
    const palletsPerHour = todayPallets > 0 ? Math.round(todayPallets / activeHours) : 0;

    return {
      targetDate,
      shiftDisplay: targetShift === 'ALL' ? 'Geral' : targetShift,
      coordinator: latestContext.coordinator || 'Anderson Andrade',
      leadership: latestContext.leadership || 'Daniela Menezes',
      responsible: latestContext.operator || 'Eric Miranda',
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
      totalTrips,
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

  function getPalette(theme = 'dark') {
    if (theme === 'white') {
      return {
        isWhite: true,
        bg: '#F1F5F9',
        title: '#0F172A',
        subtitle: '#475569',
        bannerBg: '#FEF3C7',
        bannerBorder: '#F59E0B',
        bannerText: '#92400E',
        pendingBannerBg: '#FEE2E2',
        pendingBannerBorder: '#EF4444',
        pendingBannerText: '#991B1B',
        stockBannerBg: '#E0F2FE',
        stockBannerBorder: '#0284C7',
        stockBannerText: '#075985',
        metaBg: '#FFFFFF',
        metaBorder: '#CBD5E1',
        metaLabel: '#64748B',
        metaValue: '#0F172A',
        tableBg: '#FFFFFF',
        tableRowAlt: '#F8FAFC',
        tableHeaderBg: '#E2E8F0',
        tableBorder: '#CBD5E1',
        tableHeaderText: '#334155',
        tableText: '#0F172A',
        mutedText: '#475569',
        trackBg: '#E2E8F0',
        obsBg: '#FFFFFF',
        obsBorder: '#CBD5E1',
        obsTitle: '#0F172A',
        obsText: '#1E293B',
        obsLine: '#E2E8F0',
        watermark: '#FEE2E2',
        footerText: '#475569',
        kpis: {
          slate: { bg: '#E2E8F0', border: '#94A3B8', title: '#1E293B', zh: '#475569', val: '#0F172A', sub: '#334155' },
          green: { bg: '#DCFCE7', border: '#22C55E', title: '#14532D', zh: '#166534', val: '#15803D', sub: '#166534' },
          red: { bg: '#FEE2E2', border: '#EF4444', title: '#7F1D1D', zh: '#991B1B', val: '#B91C1C', sub: '#991B1B' },
          purple: { bg: '#F3E8FF', border: '#A855F7', title: '#4C1D95', zh: '#5B21B6', val: '#6D28D9', sub: '#5B21B6' },
          teal: { bg: '#CCFBF1', border: '#14B8A6', title: '#134E4A', zh: '#115E59', val: '#0F766E', sub: '#115E59' },
          blue: { bg: '#DBEAFE', border: '#3B82F6', title: '#1E3A8A', zh: '#1D4ED8', val: '#1D4ED8', sub: '#1E40AF' },
          amber: { bg: '#FEF3C7', border: '#F59E0B', title: '#78350F', zh: '#92400E', val: '#B45309', sub: '#92400E' }
        }
      };
    }

    return {
      isWhite: false,
      bg: '#070C17',
      title: '#FFFFFF',
      subtitle: '#94A3B8',
      bannerBg: '#6C370C',
      bannerBorder: '#C26D1F',
      bannerText: '#FEF3C7',
      pendingBannerBg: '#7F1D1D',
      pendingBannerBorder: '#EF4444',
      pendingBannerText: '#FEE2E2',
      stockBannerBg: '#0C4A6E',
      stockBannerBorder: '#0284C7',
      stockBannerText: '#E0F2FE',
      metaBg: '#FFFFFF',
      metaBorder: '#E2E8F0',
      metaLabel: '#64748B',
      metaValue: '#0F172A',
      tableBg: '#0D1526',
      tableRowAlt: '#111C33',
      tableHeaderBg: '#16223B',
      tableBorder: '#1E293B',
      tableHeaderText: '#CBD5E1',
      tableText: '#F1F5F9',
      mutedText: '#94A3B8',
      trackBg: '#1E293B',
      obsBg: '#FFFFFF',
      obsBorder: '#E2E8F0',
      obsTitle: '#0F172A',
      obsText: '#1E293B',
      obsLine: '#E2E8F0',
      watermark: '#F1D4D6',
      footerText: '#94A3B8',
      kpis: {
        slate: { bg: '#3B4859', border: '#64748B', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        green: { bg: '#165B33', border: '#22C55E', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        red: { bg: '#7F1D1D', border: '#EF4444', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        purple: { bg: '#4C1D95', border: '#A855F7', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        teal: { bg: '#0F5E4E', border: '#14B8A6', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        blue: { bg: '#1E3A8A', border: '#3B82F6', title: '#E2E8F0', zh: '#CBD5E1', val: '#FFFFFF', sub: '#CBD5E1' },
        amber: { bg: '#78350F', border: '#F59E0B', title: '#FEF3C7', zh: '#FDE68A', val: '#FFFFFF', sub: '#FDE68A' }
      }
    };
  }

  function createHdCanvas(logicalW, logicalH) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalW * HD_SCALE);
    canvas.height = Math.round(logicalH * HD_SCALE);
    const ctx = canvas.getContext('2d');
    ctx.scale(HD_SCALE, HD_SCALE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { canvas, ctx };
  }

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawReportHeader(ctx, W, H, pal, font, m, headerMode = 'general') {
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.fillStyle = pal.isWhite ? '#CBD5E1' : '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(90, 62, 60, 33, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#D91A21';
    ctx.beginPath();
    ctx.ellipse(90, 62, 56, 29, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 25px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BYD', 90, 63);
    ctx.restore();

    let mainTitle = 'COCKPIT LOGÍSTICO - ENTREGA DE MATERIAIS';
    let subTitle = '物流驾驶舱 - 物料配送';
    let bannerText = 'RELATÓRIO DIÁRIO DE EXPEDIÇÃO / 每日发运报告';
    let bannerBg = pal.bannerBg;
    let bannerBorder = pal.bannerBorder;
    let bannerColor = pal.bannerText;

    if (headerMode === 'pending') {
      mainTitle = 'RELATÓRIO DE PENDÊNCIAS DE LOTES - ENTREGA DE MATERIAIS';
      subTitle = '物流驾驶舱 · 批次待发物料报告 (中葡双语版)';
      bannerText = 'PENDÊNCIAS EM ABERTO PARA PASSAGEM / COBRANÇA · 待处理未完成批次明细';
      bannerBg = pal.pendingBannerBg;
      bannerBorder = pal.pendingBannerBorder;
      bannerColor = pal.pendingBannerText;
    } else if (headerMode === 'recebimento') {
      mainTitle = 'COBRANÇA DE MATERIAIS & SALDO DE ESTOQUE - BYD';
      subTitle = '仓库收货与待催料中葡双语报告 · 物料配送与库存核对';
      bannerText = 'CONTROLE DE RECEBIMENTO NO PÁTIO E DIVERGÊNCIAS · 仓库收货缺口及账实核对';
      bannerBg = pal.stockBannerBg;
      bannerBorder = pal.stockBannerBorder;
      bannerColor = pal.stockBannerText;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = pal.title;
    ctx.font = `900 28px ${font}`;
    ctx.fillText(mainTitle, W / 2 + 25, 56);

    ctx.fillStyle = pal.subtitle;
    ctx.font = `700 19px ${font}`;
    ctx.fillText(subTitle, W / 2 + 25, 86);

    roundRect(ctx, 28, 114, W - 56, 50, 12);
    ctx.fillStyle = bannerBg;
    ctx.fill();
    ctx.strokeStyle = bannerBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = bannerColor;
    ctx.font = `800 18.5px ${font}`;
    ctx.fillText(bannerText, W / 2, 146);

    const metaCards = [
      { label: 'DATA / 日期', value: formatShortDate(m.targetDate) },
      { label: 'COORDENADOR / 协调员', value: m.coordinator },
      { label: 'LIDERANÇA / 班长', value: m.leadership },
      { label: 'RESPONSÁVEL / 负责人', value: m.responsible },
      { label: 'TURNO / 班次', value: m.shiftDisplay }
    ];
    const gap = 14;
    const metaW = (W - 56 - gap * 4) / 5;
    metaCards.forEach((c, i) => {
      const x = 28 + i * (metaW + gap);
      const y = 180;
      roundRect(ctx, x, y, metaW, 88, 14);
      ctx.fillStyle = pal.metaBg;
      ctx.fill();
      if (pal.isWhite) {
        ctx.strokeStyle = pal.metaBorder;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.metaLabel;
      ctx.font = `800 13px ${font}`;
      ctx.fillText(c.label, x + 16, y + 30);

      ctx.fillStyle = pal.metaValue;
      ctx.font = `800 22px ${font}`;
      ctx.fillText(String(c.value).slice(0, 18), x + 16, y + 66);
    });
  }

  function drawGeneralCockpitCanvas(m, pal, font) {
    const W = 1240;
    const rowH = 60;
    const headerH = 54;
    const rowsCount = Math.max(1, m.lotRows.length);
    const tableBodyH = rowsCount * rowH + 16;
    const tableH = headerH + tableBodyH;
    const H = 665 + tableH + 295;

    const { canvas, ctx } = createHdCanvas(W, H);

    drawReportHeader(ctx, W, H, pal, font, m, 'general');

    const gap = 14;
    const kpis = [
      {
        title: 'TOTAL PALETES PROGRAMADOS',
        zh: '计划总托盘数',
        val: String(m.totalMeta),
        sub: 'Paletes / 托盘',
        style: pal.kpis.slate
      },
      {
        title: 'ENVIADO PARA O PISO',
        zh: '已发运至产线',
        val: String(m.totalSent),
        sub: `Paletes / 托盘 (Hoje: ${m.todayPallets})`,
        style: pal.kpis.green
      },
      {
        title: 'SALDO PENDENTE GERAL',
        zh: '总待发余额',
        val: String(m.balance),
        sub: 'Paletes / 托盘',
        style: pal.kpis.red
      },
      {
        title: 'LOTES CONCLUÍDOS',
        zh: '已完成批次',
        val: `${m.doneLots} de ${m.totalLots}`,
        sub: 'Lotes / 批次',
        style: pal.kpis.purple
      },
      {
        title: 'PROGRESSO GERAL',
        zh: '总体进度',
        val: `${m.pctStr}%`,
        sub: 'Meta consolidada / 综合达成率',
        style: pal.kpis.teal
      },
      {
        title: 'PALETES / HORA',
        zh: '每小时发运',
        val: String(m.palletsPerHour),
        sub: `Paletes / 小时 (${m.totalTrips} viagens / 车次)`,
        style: pal.kpis.blue
      }
    ];

    const kpiW = (W - 56 - gap * 2) / 3;
    const kpiH = 136;
    kpis.forEach((k, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 28 + col * (kpiW + gap);
      const y = 288 + row * (kpiH + gap);

      roundRect(ctx, x, y, kpiW, kpiH, 16);
      ctx.fillStyle = k.style.bg;
      ctx.fill();
      ctx.strokeStyle = k.style.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = k.style.title;
      ctx.font = `800 14.5px ${font}`;
      ctx.fillText(k.title, x + 20, y + 30);

      ctx.fillStyle = k.style.zh;
      ctx.font = `600 14.5px ${font}`;
      ctx.fillText(k.zh, x + 20, y + 52);

      ctx.fillStyle = k.style.val;
      ctx.font = `900 44px ${font}`;
      ctx.fillText(k.val, x + 20, y + 98);

      ctx.fillStyle = k.style.sub;
      ctx.font = `600 14.5px ${font}`;
      ctx.fillText(k.sub, x + 20, y + 122);
    });

    const tableTitleY = 606;
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.title;
    ctx.font = `900 20px ${font}`;
    ctx.fillText('ACOMPANHAMENTO DOS LOTES / 批次跟踪表', 28, tableTitleY);

    const tableY = tableTitleY + 14;
    roundRect(ctx, 28, tableY, W - 56, tableH, 14);
    ctx.fillStyle = pal.tableBg;
    ctx.fill();
    ctx.strokeStyle = pal.tableBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    roundRect(ctx, 28, tableY, W - 56, headerH, 14);
    ctx.fillStyle = pal.tableHeaderBg;
    ctx.fill();

    const cols = [
      { label: 'N° / 序号', x: 68, align: 'center' },
      { label: 'LOTE / 批次号', x: 125, align: 'left' },
      { label: 'META / 目标', x: 515, align: 'center' },
      { label: 'ENVIADO / 已发', x: 645, align: 'center' },
      { label: 'SALDO / 待发', x: 775, align: 'center' },
      { label: '% CONCL.', x: 895, align: 'center' },
      { label: 'STATUS / 运行状态', x: 1085, align: 'center' }
    ];

    ctx.fillStyle = pal.tableHeaderText;
    ctx.font = `800 15px ${font}`;
    cols.forEach((c) => {
      ctx.textAlign = c.align;
      ctx.fillText(c.label, c.x, tableY + 34);
    });

    if (!m.lotRows.length) {
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.mutedText;
      ctx.font = `700 18px ${font}`;
      ctx.fillText('Nenhum lote ativo cadastrado para este turno/filtro.', W / 2, tableY + headerH + tableBodyH / 2 + 6);
    } else {
      m.lotRows.forEach((r, idx) => {
        const ry = tableY + headerH + idx * rowH;

        if (idx % 2 === 1) {
          ctx.fillStyle = pal.tableRowAlt;
          ctx.fillRect(30, ry, W - 60, rowH);
        }

        if (idx > 0) {
          ctx.strokeStyle = pal.tableBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(40, ry);
          ctx.lineTo(W - 40, ry);
          ctx.stroke();
        }

        ctx.fillStyle = pal.tableText;
        ctx.font = `800 19px ${font}`;
        ctx.textAlign = 'center';
        ctx.fillText(r.index, 68, ry + 37);

        ctx.textAlign = 'left';
        ctx.font = `900 20px ${font}`;
        ctx.fillText(r.label.slice(0, 26), 125, ry + 37);

        ctx.textAlign = 'center';
        ctx.font = `800 21px ${font}`;
        ctx.fillText(String(r.meta), 515, ry + 37);
        ctx.fillText(String(r.sent), 645, ry + 37);

        ctx.fillStyle = r.balance > 0 ? (pal.isWhite ? '#B91C1C' : '#FCA5A5') : pal.tableText;
        ctx.fillText(String(r.balance), 775, ry + 37);

        ctx.fillStyle = pal.tableText;
        ctx.fillText(r.pctText, 895, ry + 37);

        const badgeW = 228;
        const badgeH = 36;
        const bx = 1085 - badgeW / 2;
        const by = ry + 12;
        roundRect(ctx, bx, by, badgeW, badgeH, 8);
        ctx.fillStyle = r.isDone ? '#15803D' : (r.sent > 0 ? '#1D4ED8' : '#B45309');
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 15px ${font}`;
        ctx.fillText(r.status, 1085, by + 24);
      });
    }

    const obsY = tableY + tableH + 22;
    const obsH = 235;
    roundRect(ctx, 28, obsY, W - 56, obsH, 16);
    ctx.fillStyle = pal.obsBg;
    ctx.fill();
    if (pal.isWhite) {
      ctx.strokeStyle = pal.obsBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.obsTitle;
    ctx.font = `900 19px ${font}`;
    ctx.fillText('OBSERVAÇÕES OPERACIONAIS / 运行备注', 54, obsY + 36);

    ctx.fillStyle = pal.obsText;
    ctx.font = `700 17.5px ${font}`;
    ctx.fillText(`Atingido: ${m.pctStr}% do programado (${m.totalSent} de ${m.totalMeta} paletes).`, 54, obsY + 70);
    ctx.fillText(`Lotes concluídos: ${m.doneLots} de ${m.totalLots}.`, 54, obsY + 98);
    ctx.fillText(`Lotes com saldo pendente: ${m.pendingLots} (${m.balance} paletes).`, 54, obsY + 126);

    ctx.strokeStyle = pal.obsLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(54, obsY + 142);
    ctx.lineTo(W - 160, obsY + 142);
    ctx.stroke();

    ctx.fillText(`达成率：${m.pctStr}%（已发运 ${m.totalSent} / 计划 ${m.totalMeta} 托盘）。`, 54, obsY + 170);
    ctx.fillText(`已完成批次：${m.doneLots} / ${m.totalLots}。`, 54, obsY + 196);
    ctx.fillText(`待发批次：${m.pendingLots}，总待发余额：${m.balance} 托盘。`, 54, obsY + 222);

    ctx.textAlign = 'right';
    ctx.fillStyle = pal.watermark;
    ctx.font = `900 38px ${font}`;
    ctx.fillText('BYD', W - 54, obsY + 216);

    const footY = obsY + obsH + 26;
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.footerText;
    ctx.font = `800 15px ${font}`;
    ctx.fillText('BYD • LOGÍSTICA INDUSTRIAL', 28, footY);

    ctx.textAlign = 'right';
    ctx.fillText(`Gerado em ${formatNowStamp()}`, W - 28, footY);

    return canvas;
  }

  function drawPendingLotsBilingualCanvas(m, pal, font) {
    const W = 1240;
    const gap = 14;
    const openLots = m.openLots;

    const lotCardsHeights = openLots.map((lot) => {
      const compCount = Math.max(1, lot.items.length);
      return 74 + compCount * 54 + 16;
    });
    const totalCardsAreaH = openLots.length
      ? lotCardsHeights.reduce((sum, h) => sum + h + 18, 0)
      : 120;

    const sectionTitleY = 466;
    const listStartY = sectionTitleY + 18;
    const obsY = listStartY + totalCardsAreaH + 10;
    const obsH = 210;
    const H = obsY + obsH + 48;

    const { canvas, ctx } = createHdCanvas(W, H);

    drawReportHeader(ctx, W, H, pal, font, m, 'pending');

    const pendingKpis = [
      {
        title: 'LOTES EM ABERTO',
        zh: '待完成批次数量',
        val: `${openLots.length} lote(s)`,
        sub: `De ${m.totalLots} lotes ativos / 共 ${m.totalLots} 批次`,
        style: pal.kpis.amber
      },
      {
        title: 'SALDO TOTAL PENDENTE',
        zh: '总待发托盘余额',
        val: `${m.openLotsBalance} paletes`,
        sub: 'Faltam entregar ao piso / 剩余待配送托盘',
        style: pal.kpis.red
      },
      {
        title: 'JÁ ENVIADO (NOS ABERTOS)',
        zh: '未完成批次已发数量',
        val: `${m.openLotsSent} / ${m.openLotsMeta}`,
        sub: 'Paletes atendidos / 已配送比例',
        style: pal.kpis.blue
      }
    ];

    const kpiW = (W - 56 - gap * 2) / 3;
    const kpiH = 132;
    pendingKpis.forEach((k, i) => {
      const x = 28 + i * (kpiW + gap);
      const y = 288;
      roundRect(ctx, x, y, kpiW, kpiH, 16);
      ctx.fillStyle = k.style.bg;
      ctx.fill();
      ctx.strokeStyle = k.style.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = k.style.title;
      ctx.font = `800 14.5px ${font}`;
      ctx.fillText(k.title, x + 20, y + 30);

      ctx.fillStyle = k.style.zh;
      ctx.font = `600 14.5px ${font}`;
      ctx.fillText(k.zh, x + 20, y + 52);

      ctx.fillStyle = k.style.val;
      ctx.font = `900 38px ${font}`;
      ctx.fillText(k.val, x + 20, y + 96);

      ctx.fillStyle = k.style.sub;
      ctx.font = `600 14px ${font}`;
      ctx.fillText(k.sub, x + 20, y + 120);
    });

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.title;
    ctx.font = `900 20px ${font}`;
    ctx.fillText('DETALHAMENTO DOS LOTES EM ABERTO POR COMPONENTE / 待发批次及物料明细', 28, sectionTitleY);

    if (!openLots.length) {
      roundRect(ctx, 28, listStartY, W - 56, 100, 14);
      ctx.fillStyle = pal.kpis.green.bg;
      ctx.fill();
      ctx.strokeStyle = pal.kpis.green.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = pal.kpis.green.val;
      ctx.font = `900 21px ${font}`;
      ctx.fillText(
        '✅ NENHUM LOTE PENDENTE NO PÁTIO · 现场无待发批次 (100% Concluído)',
        W / 2,
        listStartY + 58
      );
    } else {
      let curY = listStartY;
      openLots.forEach((lot, idx) => {
        const cardH = lotCardsHeights[idx];
        roundRect(ctx, 28, curY, W - 56, cardH, 14);
        ctx.fillStyle = pal.tableBg;
        ctx.fill();
        ctx.strokeStyle = pal.tableBorder;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        roundRect(ctx, 28, curY, W - 56, 64, 14);
        ctx.fillStyle = pal.tableHeaderBg;
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.title;
        ctx.font = `900 21px ${font}`;
        const shiftTag = lot.shift ? ` [${lot.shift}]` : '';
        ctx.fillText(`#${String(idx + 1).padStart(2, '0')} ${lot.label}${shiftTag}`.slice(0, 34), 48, curY + 40);

        const barW = 160;
        const barH = 14;
        const barX = 620;
        const barY = curY + 25;
        roundRect(ctx, barX, barY, barW, barH, 7);
        ctx.fillStyle = pal.trackBg;
        ctx.fill();
        if (lot.pctNum > 0) {
          roundRect(ctx, barX, barY, Math.max(12, (barW * lot.pctNum) / 100), barH, 7);
          ctx.fillStyle = '#0EA5E9';
          ctx.fill();
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.tableText;
        ctx.font = `800 17px ${font}`;
        ctx.fillText(`${lot.pctText} (${lot.sent}/${lot.meta})`, barX + barW + 12, curY + 38);

        const badgeW = 228;
        const badgeH = 36;
        const bx = W - 48 - badgeW;
        const by = curY + 14;
        roundRect(ctx, bx, by, badgeW, badgeH, 8);
        ctx.fillStyle = '#DC2626';
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 15px ${font}`;
        ctx.fillText(`FALTA: ${lot.balance} PAL. / 缺 ${lot.balance}`, bx + badgeW / 2, by + 24);

        lot.items.forEach((comp, cIdx) => {
          const cy = curY + 74 + cIdx * 54;
          if (cIdx > 0) {
            ctx.strokeStyle = pal.tableBorder;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(48, cy);
            ctx.lineTo(W - 48, cy);
            ctx.stroke();
          }

          const hasPending = comp.balance > 0;
          ctx.textAlign = 'left';
          ctx.fillStyle = hasPending ? pal.tableText : pal.mutedText;
          ctx.font = `800 19px ${font}`;
          ctx.fillText(`• ${comp.name} (${comp.zh})`, 52, cy + 34);

          ctx.textAlign = 'center';
          ctx.fillStyle = pal.mutedText;
          ctx.font = `700 17.5px ${font}`;
          ctx.fillText(`Meta / 目标: ${comp.meta}`, 625, cy + 34);
          ctx.fillText(`Enviado / 已发: ${comp.sent}`, 825, cy + 34);

          const statusW = 250;
          const statusH = 34;
          const sx = W - 48 - statusW;
          const sy = cy + 10;
          roundRect(ctx, sx, sy, statusW, statusH, 7);
          ctx.fillStyle = hasPending ? (pal.isWhite ? '#FEE2E2' : '#7F1D1D') : (pal.isWhite ? '#DCFCE7' : '#14532D');
          ctx.fill();

          ctx.fillStyle = hasPending ? (pal.isWhite ? '#B91C1C' : '#FCA5A5') : (pal.isWhite ? '#15803D' : '#86EFAC');
          ctx.font = `800 15px ${font}`;
          ctx.fillText(
            hasPending ? `PENDENTE: ${comp.balance} / 待发 ${comp.balance}` : 'OK · CONCLUÍDO / 已完成',
            sx + statusW / 2,
            sy + 23
          );
        });

        curY += cardH + 18;
      });
    }

    roundRect(ctx, 28, obsY, W - 56, obsH, 16);
    ctx.fillStyle = pal.obsBg;
    ctx.fill();
    if (pal.isWhite) {
      ctx.strokeStyle = pal.obsBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.obsTitle;
    ctx.font = `900 19px ${font}`;
    ctx.fillText('RESUMO DE PENDÊNCIAS PARA GESTÃO / 管理层待发物料汇总', 54, obsY + 36);

    ctx.fillStyle = pal.obsText;
    ctx.font = `700 17.5px ${font}`;
    ctx.fillText(
      `Total de lotes em aberto: ${openLots.length} lote(s) | Saldo total a entregar: ${m.openLotsBalance} paletes.`,
      54,
      obsY + 70
    );
    ctx.fillText(
      `Progresso nos lotes abertos: ${m.openLotsSent} de ${m.openLotsMeta} paletes já enviados ao piso.`,
      54,
      obsY + 98
    );

    ctx.strokeStyle = pal.obsLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(54, obsY + 114);
    ctx.lineTo(W - 160, obsY + 114);
    ctx.stroke();

    ctx.fillText(
      `当前未完成批次共 ${openLots.length} 个，总待发物料余额为 ${m.openLotsBalance} 托盘。`,
      54,
      obsY + 144
    );
    ctx.fillText(
      `未完成批次已配送 ${m.openLotsSent} / ${m.openLotsMeta} 托盘，请下一班次优先安排发运。`,
      54,
      obsY + 174
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = pal.watermark;
    ctx.font = `900 38px ${font}`;
    ctx.fillText('BYD', W - 54, obsY + 190);

    const footY = obsY + obsH + 26;
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.footerText;
    ctx.font = `800 15px ${font}`;
    ctx.fillText('BYD • LOGÍSTICA INDUSTRIAL · RELATÓRIO DE PENDÊNCIAS', 28, footY);

    ctx.textAlign = 'right';
    ctx.fillText(`Gerado em ${formatNowStamp()}`, W - 28, footY);

    return canvas;
  }

  function drawStockChargeBilingualCanvas(m, pal, font) {
    const W = 1240;
    const gap = 14;
    const chargeLots = m.chargeLots;
    const divergences = m.divergences;
    const avulsoPool = m.avulsoPool;

    const divBoxH = divergences.length ? (66 + divergences.length * 42 + 14) : 0;
    const avulsoBoxH = avulsoPool.length ? (66 + avulsoPool.length * 40 + 14) : 0;

    const lotCardsHeights = chargeLots.map((lot) => {
      const compCount = Math.max(1, lot.items.length);
      return 74 + compCount * 56 + 16;
    });
    const totalCardsAreaH = chargeLots.length
      ? lotCardsHeights.reduce((sum, h) => sum + h + 18, 0)
      : 110;

    let cursorY = 446;
    if (divBoxH > 0) cursorY += divBoxH + 18;
    const sectionTitleY = cursorY + 20;
    const listStartY = sectionTitleY + 18;
    let afterLotsY = listStartY + totalCardsAreaH + 10;
    if (avulsoBoxH > 0) afterLotsY += avulsoBoxH + 18;

    const obsY = afterLotsY;
    const obsH = 215;
    const H = obsY + obsH + 48;

    const { canvas, ctx } = createHdCanvas(W, H);

    drawReportHeader(ctx, W, H, pal, font, m, 'recebimento');

    const stockKpis = [
      {
        title: 'FALTA RECEBER NO ESTOQUE',
        zh: '仓库待收货缺口 (催料)',
        val: `${m.totalMissingReceive} paletes`,
        sub: `Recebido: ${m.totalReceived} / Meta: ${m.totalMeta}`,
        style: pal.kpis.amber
      },
      {
        title: 'SALDO FÍSICO NO PÁTIO',
        zh: '当前仓库账面库存',
        val: `${m.totalStockPhysical} paletes`,
        sub: 'Entrado − Enviado ao piso / 入库减发运',
        style: m.totalStockPhysical < 0 ? pal.kpis.red : pal.kpis.teal
      },
      {
        title: 'DIVERGÊNCIAS (PISO > ESTOQUE)',
        zh: '账实不符 / 未入库先发运',
        val: `${divergences.length} item(ns)`,
        sub: `Pool Avulso: ${avulsoPool.reduce((s, a) => s + a.qty, 0)} paletes`,
        style: divergences.length > 0 ? pal.kpis.red : pal.kpis.green
      }
    ];

    const kpiW = (W - 56 - gap * 2) / 3;
    const kpiH = 132;
    stockKpis.forEach((k, i) => {
      const x = 28 + i * (kpiW + gap);
      const y = 288;
      roundRect(ctx, x, y, kpiW, kpiH, 16);
      ctx.fillStyle = k.style.bg;
      ctx.fill();
      ctx.strokeStyle = k.style.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = k.style.title;
      ctx.font = `800 14.5px ${font}`;
      ctx.fillText(k.title, x + 20, y + 30);

      ctx.fillStyle = k.style.zh;
      ctx.font = `600 14.5px ${font}`;
      ctx.fillText(k.zh, x + 20, y + 52);

      ctx.fillStyle = k.style.val;
      ctx.font = `900 38px ${font}`;
      ctx.fillText(k.val, x + 20, y + 96);

      ctx.fillStyle = k.style.sub;
      ctx.font = `600 14px ${font}`;
      ctx.fillText(k.sub, x + 20, y + 120);
    });

    // Bloco de divergências críticas se houver
    if (divergences.length) {
      const dy = 446;
      roundRect(ctx, 28, dy, W - 56, divBoxH, 14);
      ctx.fillStyle = pal.isWhite ? '#FEF2F2' : '#450A0A';
      ctx.fill();
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.isWhite ? '#991B1B' : '#FCA5A5';
      ctx.font = `900 18px ${font}`;
      ctx.fillText('🚨 ALERTA DE DIVERGÊNCIA: SAÍDA AO PISO SEM ENTRADA NO ESTOQUE / 账实不符警报', 48, dy + 38);

      divergences.forEach((d, idx) => {
        const ry = dy + 64 + idx * 42;
        ctx.fillStyle = pal.tableText;
        ctx.font = `800 17px ${font}`;
        ctx.fillText(`• ${d.lotLabel} — ${d.component} (${d.zh})`, 52, ry + 18);

        ctx.textAlign = 'right';
        ctx.fillStyle = pal.isWhite ? '#B91C1C' : '#FCA5A5';
        ctx.fillText(
          `Piso / 已发: ${d.sent} | Estoque / 已收: ${d.received} | Furo / 缺口: ${d.diff}`,
          W - 52,
          ry + 18
        );
        ctx.textAlign = 'left';
      });
    }

    // Título da seção de cobrança por lote
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.title;
    ctx.font = `900 20px ${font}`;
    ctx.fillText('COBRANÇA DE RECEBIMENTO POR LOTE E COMPONENTE / 各批次待收货明细表', 28, sectionTitleY);

    if (!chargeLots.length) {
      roundRect(ctx, 28, listStartY, W - 56, 95, 14);
      ctx.fillStyle = pal.kpis.green.bg;
      ctx.fill();
      ctx.strokeStyle = pal.kpis.green.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = pal.kpis.green.val;
      ctx.font = `900 20px ${font}`;
      ctx.fillText(
        '✅ TODOS OS LOTES ATIVOS JÁ FORAM 100% RECEBIDOS NO ESTOQUE · 全部批次物料已收齐',
        W / 2,
        listStartY + 55
      );
    } else {
      let curY = listStartY;
      chargeLots.forEach((lot, idx) => {
        const cardH = lotCardsHeights[idx];
        roundRect(ctx, 28, curY, W - 56, cardH, 14);
        ctx.fillStyle = pal.tableBg;
        ctx.fill();
        ctx.strokeStyle = pal.tableBorder;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        roundRect(ctx, 28, curY, W - 56, 64, 14);
        ctx.fillStyle = pal.tableHeaderBg;
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.title;
        ctx.font = `900 21px ${font}`;
        ctx.fillText(`#${String(idx + 1).padStart(2, '0')} ${lot.label}`.slice(0, 32), 48, curY + 40);

        // Barra de recebimento no estoque
        const barW = 155;
        const barH = 14;
        const barX = 560;
        const barY = curY + 25;
        roundRect(ctx, barX, barY, barW, barH, 7);
        ctx.fillStyle = pal.trackBg;
        ctx.fill();
        if (lot.recvPctNum > 0) {
          roundRect(ctx, barX, barY, Math.max(12, (barW * lot.recvPctNum) / 100), barH, 7);
          ctx.fillStyle = '#06B6D4';
          ctx.fill();
        }

        ctx.fillStyle = pal.tableText;
        ctx.font = `800 16.5px ${font}`;
        ctx.fillText(`Rec: ${lot.recvPctText} (${lot.received}/${lot.meta})`, barX + barW + 12, curY + 38);

        const badgeW = 248;
        const badgeH = 36;
        const bx = W - 48 - badgeW;
        const by = curY + 14;
        roundRect(ctx, bx, by, badgeW, badgeH, 8);
        ctx.fillStyle = lot.missingReceive > 0 ? '#D97706' : '#DC2626';
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 15px ${font}`;
        ctx.fillText(
          lot.missingReceive > 0
            ? `COBRAR: ${lot.missingReceive} PAL. / 缺收 ${lot.missingReceive}`
            : `DIVERGÊNCIA: ${lot.stockPhysical}`,
          bx + badgeW / 2,
          by + 24
        );

        lot.items.forEach((comp, cIdx) => {
          const cy = curY + 74 + cIdx * 56;
          if (cIdx > 0) {
            ctx.strokeStyle = pal.tableBorder;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(48, cy);
            ctx.lineTo(W - 48, cy);
            ctx.stroke();
          }

          const needReceive = comp.missingReceive > 0;
          const hasError = comp.stock < 0;

          ctx.textAlign = 'left';
          ctx.fillStyle = (needReceive || hasError) ? pal.tableText : pal.mutedText;
          ctx.font = `800 18.5px ${font}`;
          ctx.fillText(`• ${comp.name} (${comp.zh})`, 52, cy + 34);

          ctx.textAlign = 'center';
          ctx.fillStyle = pal.mutedText;
          ctx.font = `700 16.5px ${font}`;
          ctx.fillText(`Meta: ${comp.meta}`, 520, cy + 34);
          ctx.fillText(`Receb / 已收: ${comp.received}`, 675, cy + 34);
          ctx.fillText(`Piso / 已发: ${comp.sent}`, 835, cy + 34);

          const statusW = 268;
          const statusH = 34;
          const sx = W - 48 - statusW;
          const sy = cy + 10;
          roundRect(ctx, sx, sy, statusW, statusH, 7);

          let pillBg = pal.isWhite ? '#DCFCE7' : '#14532D';
          let pillFg = pal.isWhite ? '#15803D' : '#86EFAC';
          let pillText = `OK · ESTOQUE: ${comp.stock}`;

          if (hasError) {
            pillBg = pal.isWhite ? '#FEE2E2' : '#7F1D1D';
            pillFg = pal.isWhite ? '#B91C1C' : '#FCA5A5';
            pillText = `FURO: ${comp.stock} · COBRAR ${comp.missingReceive}`;
          } else if (needReceive) {
            pillBg = pal.isWhite ? '#FEF3C7' : '#78350F';
            pillFg = pal.isWhite ? '#B45309' : '#FDE68A';
            pillText = `FALTA RECEBER: ${comp.missingReceive} / 缺 ${comp.missingReceive}`;
          }

          ctx.fillStyle = pillBg;
          ctx.fill();
          ctx.fillStyle = pillFg;
          ctx.font = `800 14.5px ${font}`;
          ctx.fillText(pillText, sx + statusW / 2, sy + 23);
        });

        curY += cardH + 18;
      });
    }

    // Pool Avulso se houver
    if (avulsoPool.length) {
      const ay = listStartY + totalCardsAreaH + 10;
      roundRect(ctx, 28, ay, W - 56, avulsoBoxH, 14);
      ctx.fillStyle = pal.tableBg;
      ctx.fill();
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.isWhite ? '#0369A1' : '#38BDF8';
      ctx.font = `900 18px ${font}`;
      ctx.fillText('📦 MATERIAL AVULSO AGUARDANDO ALOCAÇÃO EM LOTE / 待分配零散物料', 48, ay + 38);

      avulsoPool.forEach((a, idx) => {
        const ry = ay + 64 + idx * 40;
        ctx.fillStyle = pal.tableText;
        ctx.font = `800 17px ${font}`;
        ctx.fillText(`• Modelo ${a.model} — ${a.component} (${a.zh})`, 52, ry + 18);

        ctx.textAlign = 'right';
        ctx.fillStyle = pal.isWhite ? '#0369A1' : '#7DD3FC';
        ctx.fillText(`Disponível p/ alocar / 待分配数量: ${a.qty} paletes`, W - 52, ry + 18);
        ctx.textAlign = 'left';
      });
    }

    // Quadro de observações bilíngue
    roundRect(ctx, 28, obsY, W - 56, obsH, 16);
    ctx.fillStyle = pal.obsBg;
    ctx.fill();
    if (pal.isWhite) {
      ctx.strokeStyle = pal.obsBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.obsTitle;
    ctx.font = `900 19px ${font}`;
    ctx.fillText('RESUMO DE COBRANÇA E ESTOQUE / 催料及库存核对汇总', 54, obsY + 36);

    ctx.fillStyle = pal.obsText;
    ctx.font = `700 17.5px ${font}`;
    ctx.fillText(
      `Total falta receber nos lotes ativos: ${m.totalMissingReceive} paletes | Saldo físico atual: ${m.totalStockPhysical} paletes.`,
      54,
      obsY + 70
    );
    ctx.fillText(
      `Divergências (saída ao piso sem entrada registrada): ${divergences.length} item(ns).`,
      54,
      obsY + 98
    );

    ctx.strokeStyle = pal.obsLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(54, obsY + 114);
    ctx.lineTo(W - 160, obsY + 114);
    ctx.stroke();

    ctx.fillText(
      `当前在途批次待收货缺口共 ${m.totalMissingReceive} 托盘，当前仓库账面库存 ${m.totalStockPhysical} 托盘。`,
      54,
      obsY + 144
    );
    ctx.fillText(
      `未入库先发运异常共 ${divergences.length} 项，请仓库团队核对单据并补充入库/催料。`,
      54,
      obsY + 174
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = pal.watermark;
    ctx.font = `900 38px ${font}`;
    ctx.fillText('BYD', W - 54, obsY + 190);

    const footY = obsY + obsH + 26;
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.footerText;
    ctx.font = `800 15px ${font}`;
    ctx.fillText('BYD • LOGÍSTICA INDUSTRIAL · CONTROLE DE RECEBIMENTO & ESTOQUE', 28, footY);

    ctx.textAlign = 'right';
    ctx.fillText(`Gerado em ${formatNowStamp()}`, W - 28, footY);

    return canvas;
  }

  function generateReportImage(mode = 'general', theme = 'dark', download = false, preferShare = true) {
    syncShiftFilterUi();
    const normalizedMode = mode === 'recebimento' ? 'recebimento' : (mode === 'pending' ? 'pending' : 'general');
    const normalizedTheme = theme === 'white' ? 'white' : 'dark';

    const catalog = catalogMap(latestContext);
    const dayRecords = filterRecordsList(false);
    const lots = buildLotStats(catalog);
    const m = computeMetrics(dayRecords, lots);
    const pal = getPalette(normalizedTheme);
    const font = '"Segoe UI", Roboto, "Microsoft YaHei", Arial, sans-serif';

    let canvas;
    let prefix;
    if (normalizedMode === 'recebimento') {
      canvas = drawStockChargeBilingualCanvas(m, pal, font);
      prefix = 'cobranca-estoque-byd';
    } else if (normalizedMode === 'pending') {
      canvas = drawPendingLotsBilingualCanvas(m, pal, font);
      prefix = 'pendencias-lotes-byd';
    } else {
      canvas = drawGeneralCockpitCanvas(m, pal, font);
      prefix = 'cockpit-byd-geral';
    }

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
    const coord = latestContext.coordinator || 'Anderson Andrade';
    const lead = latestContext.leadership || 'Daniela Menezes';
    const turnText = (isLocked && lockedTurn)
      ? `${lockedTurn} (Turno Vinculado)`
      : (targetShift === 'ALL' ? 'Todos os Turnos' : targetShift);
    metaEl.textContent = `Data: ${formatBrDate(targetDate)} · ${turnText} · Coordenador: ${coord} · Liderança: ${lead} · ${lots.length} lote(s) · ${dayRecords.length} lançamento(s)`;
  }

  // B5 (P4): esqueleto de carregamento — mesmo padrão do app.js (módulos
  // separados não compartilham funções; o CSS é o mesmo, em index.html).
  function skeletonRowsHtml(count = 3) {
    let rows = '';
    for (let i = 0; i < count; i++) {
      rows += `<div class="skeleton-row">
        <div class="skeleton" style="height:14px;width:58%;"></div>
        <div class="skeleton" style="height:11px;width:84%;"></div>
        <div class="skeleton" style="height:8px;width:100%;"></div>
      </div>`;
    }
    return `<div class="skeleton-wrap">${rows}</div>`;
  }

  function skeletonKpisHtml() {
    let cards = '';
    for (let i = 0; i < 4; i++) {
      cards += `<div class="skeleton-kpi">
        <div class="skeleton" style="height:11px;width:55%;"></div>
        <div class="skeleton" style="height:22px;width:42%;margin-top:8px;"></div>
      </div>`;
    }
    return `<div class="skeleton-wrap skeleton-kpis">${cards}</div>`;
  }

  // Mostra o esqueleto após 100 ms, só se o container ainda estiver vazio.
  function maybeShowSkeleton(container, variant = 'rows') {
    if (!container || container.childElementCount > 0 || container._skeletonTimer) return;
    container._skeletonTimer = window.setTimeout(() => {
      container._skeletonTimer = null;
      if (!container || container.childElementCount > 0) return;
      container.dataset.skeletonShownAt = String(Date.now());
      container.innerHTML = variant === 'kpis' ? skeletonKpisHtml() : skeletonRowsHtml(3);
    }, 100);
  }

  // Troca o esqueleto pelo conteúdo real com fade (mínimo visível 300 ms).
  function setContainerHtml(container, html) {
    if (!container) return;
    if (container._skeletonTimer) {
      window.clearTimeout(container._skeletonTimer);
      container._skeletonTimer = null;
    }
    const hasSkeleton = !!container.querySelector('.skeleton-wrap');
    if (!hasSkeleton) { container.innerHTML = html; return; }
    const shownAt = Number(container.dataset.skeletonShownAt || 0);
    const wait = Math.max(0, 300 - (Date.now() - shownAt));
    const swap = () => {
      container.classList.add('content-fading');
      window.setTimeout(() => {
        container.innerHTML = html;
        container.classList.remove('content-fading');
      }, 180);
    };
    if (wait > 0) window.setTimeout(swap, wait);
    else swap();
  }

  // B5 (P4): chamado pelo app.js quando um sync começa.
  function showLoading() {
    maybeShowSkeleton(el('cockpitKpiGrid'), 'kpis');
    maybeShowSkeleton(el('cockpitLotsGrid'), 'rows');
  }

  function renderKpis(dayRecords, lots) {
    const grid = el('cockpitKpiGrid');
    if (!grid) return;

    const totalPallets = dayRecords.reduce((s, r) => s + (Number(r.Qtd_Enviada) || 0), 0);
    const totalTrips = new Set(dayRecords.map((r) => r.ID_Viagem || r.ID_Apontamento)).size;
    const activeDrivers = new Set(dayRecords.map((r) => String(r.Motorista || '').trim().toUpperCase()).filter(Boolean)).size;

    let totalMeta = 0;
    let totalSent = 0;
    let totalReceived = 0;
    lots.forEach((l) => {
      totalMeta += l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      totalSent += l.items.reduce((s, c) => s + c.sent, 0);
      totalReceived += l.items.reduce((s, c) => s + c.received, 0);
    });
    const balance = Math.max(0, totalMeta - totalSent);
    const missingReceive = Math.max(0, totalMeta - totalReceived);
    const stockPhysical = totalReceived - totalSent;

    setContainerHtml(grid, `
      <article class="kpi-card">
        <div class="kpi-label">Paletes no Dia</div>
        <div class="kpi-value">${totalPallets}</div>
        <div class="kpi-sub">${totalTrips} viagem(ns) · ${activeDrivers} motorista(s)</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label">Saldo Restante Piso</div>
        <div class="kpi-value">${balance}</div>
        <div class="kpi-sub">${totalSent} / ${totalMeta} enviados ao piso</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label">Estoque Físico / Cobrar</div>
        <div class="kpi-value" style="${stockPhysical < 0 ? 'color:var(--danger-text)' : ''}">${stockPhysical}</div>
        <div class="kpi-sub">Falta receber: <strong>${missingReceive}</strong> paletes</div>
      </article>`);
  }

  function renderLotProgress(lots) {
    const container = el('cockpitLotsGrid');
    if (!container) return;

    if (!lots.length) {
      setContainerHtml(container, '<div class="empty-state"><strong class="empty-state-title">Nenhum lote no filtro</strong><p class="empty-state-text">Nenhum lote cadastrado ou movimentado para este filtro.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>');
      return;
    }

    setContainerHtml(container, lots.map((lot) => {
      const sentTotal = lot.items.reduce((s, c) => s + c.sent, 0);
      const recvTotal = lot.items.reduce((s, c) => s + c.received, 0);
      const metaTotal = lot.totalMeta || lot.items.reduce((s, c) => s + c.meta, 0);
      const pctSent = metaTotal > 0 ? Math.min(100, Math.round((sentTotal / metaTotal) * 100)) : 0;
      const pctRecv = metaTotal > 0 ? Math.min(100, Math.round((recvTotal / metaTotal) * 100)) : 0;
      const done = metaTotal > 0 && sentTotal >= metaTotal;

      return `
        <article class="pending-lot">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <strong style="font-size:.95rem;">${escapeHtml(lot.name)} · ${escapeHtml(lot.model)}${lot.shift ? ` (${escapeHtml(lot.shift)})` : ''}</strong>
            <span class="status-tag ${done ? 'ok' : ''}">Piso: ${sentTotal}/${metaTotal} (${pctSent}%) · Est: ${recvTotal}/${metaTotal} (${pctRecv}%)</span>
          </div>
          <div class="pending-track" style="margin-bottom:8px;"><span style="width:${pctSent}%"></span></div>
          <div style="display:grid;gap:4px;font-size:.82rem;">
            ${lot.items.map((c) => {
              const saldoPiso = Math.max(0, c.meta - c.sent);
              const faltaRec = Math.max(0, c.meta - c.received);
              const stockVal = c.received - c.sent;
              return `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;opacity:.95;">
                <span>${escapeHtml(c.name)}</span>
                <span>Piso: <strong>${c.sent}/${c.meta}</strong> (Falta ${saldoPiso}) · Est: <strong style="${stockVal < 0 ? 'color:var(--danger-text)' : ''}">${stockVal}</strong> (Cobrar ${faltaRec})</span>
              </div>`;
            }).join('')}
          </div>
        </article>`;
    }).join(''));
  }

  function renderModelVolume(dayRecords) {
    const container = el('cockpitModelsGrid');
    if (!container) return;

    if (!dayRecords.length) {
      container.innerHTML = '<div class="empty-state"><strong class="empty-state-title">Sem movimentação</strong><p class="empty-state-text">Nenhuma movimentação registrada na data selecionada.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }

    const byModel = new Map();
    let grandTotal = 0;
    dayRecords.forEach((r) => {
      const model = normModel(r.Modelo_Base) || 'OUTROS';
      const qty = Number(r.Qtd_Enviada) || 0;
      byModel.set(model, (byModel.get(model) || 0) + qty);
      grandTotal += qty;
    });

    const sorted = [...byModel.entries()].sort((a, b) => b[1] - a[1]);
    container.innerHTML = sorted.map(([model, qty]) => {
      const pct = grandTotal > 0 ? Math.round((qty / grandTotal) * 100) : 0;
      return `
        <div>
          <div style="display:flex;justify-content:space-between;font-size:.88rem;margin-bottom:4px;">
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
      container.innerHTML = '<div class="empty-state"><strong class="empty-state-title">Sem viagens</strong><p class="empty-state-text">Sem viagens registradas para calcular produtividade.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div>';
      return;
    }

    const drivers = new Map();
    dayRecords.forEach((r) => {
      const name = String(r.Motorista || 'NÃO INFORMADO').trim().toUpperCase();
      if (!drivers.has(name)) drivers.set(name, { pallets: 0, trips: new Set() });
      const entry = drivers.get(name);
      entry.pallets += Number(r.Qtd_Enviada) || 0;
      entry.trips.add(r.ID_Viagem || r.ID_Apontamento);
    });

    const sorted = [...drivers.entries()].sort((a, b) => b[1].pallets - a[1].pallets);
    const topPallets = sorted[0][1].pallets || 1;

    container.innerHTML = sorted.map(([driver, info], idx) => {
      const pct = Math.round((info.pallets / topPallets) * 100);
      return `
        <div>
          <div style="display:flex;justify-content:space-between;font-size:.88rem;margin-bottom:4px;">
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
    const coordinator = latestContext.coordinator || 'Anderson Andrade';
    const leadership = latestContext.leadership || 'Daniela Menezes';
    const responsible = latestContext.operator || 'Eric Miranda';

    const totalPallets = dayRecords.reduce((s, r) => s + (Number(r.Qtd_Enviada) || 0), 0);
    const totalTrips = new Set(dayRecords.map((r) => r.ID_Viagem || r.ID_Apontamento)).size;

    const modelLines = [];
    const byModel = new Map();
    dayRecords.forEach((r) => {
      const m = normModel(r.Modelo_Base) || 'OUTROS';
      byModel.set(m, (byModel.get(m) || 0) + (Number(r.Qtd_Enviada) || 0));
    });
    [...byModel.entries()].sort((a, b) => b[1] - a[1]).forEach(([m, q]) => {
      modelLines.push(`• ${m}: ${q} paletes (托盘)`);
    });

    const lotLines = lots.map((l) => {
      const sent = l.items.reduce((s, c) => s + c.sent, 0);
      const recv = l.items.reduce((s, c) => s + c.received, 0);
      const meta = l.totalMeta || l.items.reduce((s, c) => s + c.meta, 0);
      const saldo = Math.max(0, meta - sent);
      const cobrar = Math.max(0, meta - recv);
      return `• ${l.name} [${l.model}]: Piso ${sent}/${meta} (Falta/待发: ${saldo}) | Estoque ${recv}/${meta} (Cobrar/缺收: ${cobrar})`;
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

    if ('value' in box) box.value = text;
    else box.textContent = text;
  }

  function renderAuditTable(allDayRecords) {
    const tbody = el('cockpitTableBody');
    if (!tbody) return;

    if (!allDayRecords.length) {
      tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><strong class="empty-state-title">Nenhum lançamento</strong><p class="empty-state-text">Nenhum lançamento encontrado para os filtros selecionados.</p><button type="button" class="button button-cyan empty-state-action" data-empty-action="sync">Atualizar</button></div></td></tr>';
      return;
    }

    const sorted = allDayRecords.slice().sort((a, b) => String(b.DataHora || '').localeCompare(String(a.DataHora || '')));
    tbody.innerHTML = sorted.map((r) => {
      const isVoid = String(r.Status || '').toUpperCase() === 'ESTORNADO';
      return `<tr>
        <td>${escapeHtml(formatHour(r))}</td>
        <td>${escapeHtml(r.Turno || '')}</td>
        <td><strong>${escapeHtml(r.Nome_Lote || '')}</strong> · ${escapeHtml(r.Componente || '')} (${escapeHtml(normModel(r.Modelo_Base))})</td>
        <td><strong>${Number(r.Qtd_Enviada) || 0}</strong></td>
        <td>${escapeHtml(r.Motorista || '')} / ${escapeHtml(r.Frota || '')}</td>
        <td>${escapeHtml(r.Operador || '')}</td>
        <td><span class="status-tag ${isVoid ? 'void' : 'ok'}">${isVoid ? 'ESTORNADO' : 'ENTREGUE'}</span></td>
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
    // A4: reflete se já existe relatório final gravado para o filtro atual.
    updateFinalizeButtonState();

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