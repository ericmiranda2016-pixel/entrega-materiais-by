/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
/* Utilitários puros compartilhados (Pacote 1 da auditoria de organização,
   14/12/2026): antes cada módulo copiava estas funções. Sem regra de
   negócio aqui. Carregado após icons.js e antes de db.js. */
(function () {
  'use strict';

  // nullText preserva o comportamento histórico do app.js, onde
  // escapeHtml(null) virava o texto "null"; nos demais módulos, ''.
  function escapeHtml(value, nullText) {
    var text = (value === null || value === undefined)
      ? (nullText ? String(value) : '')
      : String(value);
    return text.replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char];
    });
  }

  function fallbackCopy(text) {
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    var copied = false;
    try { copied = document.execCommand('copy'); } catch (_) {}
    textarea.remove();
    return copied;
  }

  // Retorna Promise<boolean>: o app.js usa o booleano; os demais
  // módulos ignoram o retorno, como antes.
  function copyText(text) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      return Promise.resolve(fallbackCopy(text));
    }
    try {
      return navigator.clipboard.writeText(text)
        .then(function () { return true; })
        .catch(function () { return fallbackCopy(text); });
    } catch (_) {
      return Promise.resolve(fallbackCopy(text));
    }
  }

  // opts: duration (ms), isError (borda vermelha, padrão do Estoque),
  // clearTimer (cancela o timer anterior, padrão app/Estoque; Cockpit
  // e Frotas historicamente não cancelavam — preservado por módulo).
  function toast(message, opts) {
    var options = opts || {};
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    if (options.isError !== undefined) {
      el.style.borderColor = options.isError ? 'var(--danger)' : 'var(--byd-cyan)';
    }
    el.classList.add('visible');
    if (options.clearTimer) clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.classList.remove('visible'); },
      options.duration || 3600);
  }

  // fallback preserva a diferença histórica: Cockpit mostra
  // '--/--/----' para data inválida; Estoque mostra o valor cru.
  function formatBrDate(isoDate, fallback) {
    var m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : fallback;
  }

  function todayStr(date) {
    var d = date || new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function turnKey(value) {
    return String(value || '').replace(/^Turno\s+/i, '').trim().toUpperCase();
  }

  window.Util = {
    escapeHtml: escapeHtml,
    copyText: copyText,
    fallbackCopy: fallbackCopy,
    toast: toast,
    formatBrDate: formatBrDate,
    todayStr: todayStr,
    turnKey: turnKey
  };
})();
