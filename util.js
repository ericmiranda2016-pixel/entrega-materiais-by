/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
/* Utilitários puros compartilhados (Pacote 1 da auditoria de organização,
   14/12/2026): antes cada módulo copiava estas funções. Sem regra de
   negócio aqui (Pacote 1). O Pacote 2 acrescentou as regras de
   negócio compartilhadas ao final. Carregado após icons.js e
   antes de db.js. */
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

  /* Fuso da operação: Camaçari/BA. Todo Intl/toLocale de data e
     hora passa por aqui — timezone inválido (aparelho, cache ou
     valor legado) nunca pode estourar RangeError nem travar uma
     etapa; cai para America/Bahia. O erro de 15/12
     (time zone "apj2er2vmxp2auug" not recognized) era do Postgres:
     token CAS antigo ISO#aleatório em coluna timestamptz, gravado
     por versão velha em cache — validação de timestamp na camada
     de dados (db.js) impede o sufixo de voltar ao banco. */
  var TIME_ZONE_OPERACAO = 'America/Bahia';
  function validarTimeZone(value, fallback) {
    var candidato = String(value || '').trim();
    var reserva = String(fallback || TIME_ZONE_OPERACAO).trim() || TIME_ZONE_OPERACAO;
    if (!candidato) return reserva;
    try {
      new Intl.DateTimeFormat('pt-BR', { timeZone: candidato });
      return candidato;
    } catch (_) {
      try {
        new Intl.DateTimeFormat('pt-BR', { timeZone: reserva });
        return reserva;
      } catch (_) {
        return TIME_ZONE_OPERACAO;
      }
    }
  }
  function partesDataHora(date, timeZone) {
    var d = date instanceof Date ? date : new Date(date || Date.now());
    if (Number.isNaN(d.getTime())) d = new Date();
    var tz = validarTimeZone(timeZone);
    try {
      var partes = {};
      new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      }).formatToParts(d).forEach(function (parte) {
        if (parte.type !== 'literal') partes[parte.type] = Number(parte.value);
      });
      if (partes.year && partes.month && partes.day) {
        partes.hour = partes.hour % 24;
        partes.weekday = new Date(Date.UTC(partes.year, partes.month - 1, partes.day)).getUTCDay();
        return partes;
      }
    } catch (_) {}
    // Sem Intl utilizável: Bahia é UTC-3 sem horário de verão.
    var bahia = new Date(d.getTime() - 3 * 3600000);
    return {
      year: bahia.getUTCFullYear(), month: bahia.getUTCMonth() + 1,
      day: bahia.getUTCDate(), hour: bahia.getUTCHours(),
      minute: bahia.getUTCMinutes(), second: bahia.getUTCSeconds(),
      weekday: bahia.getUTCDay()
    };
  }
  function formatarDataHora(date, options, timeZone) {
    var d = date instanceof Date ? date : new Date(date || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    var opts = Object.assign({}, options || {}, {
      timeZone: validarTimeZone(timeZone || (options && options.timeZone))
    });
    try {
      return new Intl.DateTimeFormat('pt-BR', opts).format(d);
    } catch (_) {
      try {
        return new Intl.DateTimeFormat('pt-BR',
          Object.assign({}, opts, { timeZone: TIME_ZONE_OPERACAO })).format(d);
      } catch (_) {
        var p = partesDataHora(d, TIME_ZONE_OPERACAO);
        var pad = function (n) { return String(n).padStart(2, '0'); };
        return pad(p.day) + '/' + pad(p.month) + '/' + p.year + ' ' +
          pad(p.hour) + ':' + pad(p.minute) + ':' + pad(p.second);
      }
    }
  }
  // Instante (Date) de uma hora de parede em America/Bahia, sem
  // depender do fuso do aparelho: tenta o offset real via Intl e
  // cai para UTC-3 fixo se o Intl falhar.
  function instanteHoraBahia(year, month, day, hour, minute) {
    var alvoUtc = Date.UTC(year, month - 1, day, hour || 0, minute || 0, 0);
    try {
      var p = partesDataHora(new Date(alvoUtc), TIME_ZONE_OPERACAO);
      var paredeComoUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      return new Date(alvoUtc + (alvoUtc - paredeComoUtc));
    } catch (_) {
      return new Date(alvoUtc + 3 * 3600000);
    }
  }
  function dataStrDePartes(p) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return p.year + '-' + pad(p.month) + '-' + pad(p.day);
  }
  function somarDiasDataStr(dataStr, dias) {
    var m = String(dataStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dataStr;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (dias || 0)));
    return dataStrDePartes({
      year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate()
    });
  }

  function todayStr(date) {
    return dataStrDePartes(partesDataHora(date || new Date(), TIME_ZONE_OPERACAO));
  }

  // Chave de turno estrita: só 'A'/'B'/'C', 'Turno A' (com ou sem
  // hífen/espaço) e os rótulos de visão geral. Texto qualquer
  // terminado em A/B/C ('Equipe C', 'Setor B') NÃO vira turno: a
  // chave devolve o texto normalizado, que não casa com turno
  // nenhum — leitura legada não é reatribuída ao turno errado.
  function turnKey(value) {
    var s = String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (s === 'ALL' || s === 'TODOS' || s === 'GERAL') return s;
    var geral = s.match(/^TURNO\s+(ALL|TODOS|GERAL)$/);
    if (geral) return geral[1];
    var m = s.match(/^(?:TURNO\s*-?\s*)?([ABC])$/);
    return m ? m[1] : s;
  }

  // Data ISO de calendário real: '2026-02-31' e '2026-04-31' têm
  // formato certo mas não existem (o Date do JS rola para março/
  // maio em silêncio). Validação de escrita usa esta; leitura
  // legada continua mostrando o que está gravado.
  function isDataIsoValida(value) {
    var m = String(value || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var ano = Number(m[1]);
    var mes = Number(m[2]);
    var dia = Number(m[3]);
    if (ano < 1 || mes < 1 || mes > 12 || dia < 1) return false;
    var bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
    var diasNoMes = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return dia <= diasNoMes[mes - 1];
  }

  /* ---- Regras de negócio compartilhadas (Pacote 2, 14/12/2026) ----
     Antes cada módulo copiava estas regras e algumas já divergiam.
     Onde há divergência histórica, o parâmetro preserva o
     comportamento de cada tela — igualar é decisão do Eric. */

  // Perfis presos a um único turno. A ordem diferia no app.js;
  // o conjunto é o mesmo e só é usado com includes().
  var SINGLE_SHIFT_PROFILES = ['SUPORTE_TURNO', 'LIDER_TURNO', 'OPERADOR', 'ESTOQUISTA', 'MOTORISTA'];

  // Catálogo padrão (fallback): as metas oficiais vêm do banco.
  // Valores preservados como estavam em app.js/cockpit.js.
  var DEFAULT_CATALOG = {
    EQE: { total: 233, components: [{ name: 'Aramados baixos', meta: 60 }, { name: 'Aramados altos', meta: 38 }, { name: 'Caixarias', meta: 135 }] },
    HA2: { total: 240, components: [{ name: 'Aramados baixos', meta: 60 }, { name: 'Aramados altos', meta: 60 }, { name: 'Escapamentos', meta: 120 }] },
    // SA2 e SA6 são modelos distintos (Eric 14/12 17:10). Componentes/
    // metas provisórios = os do SA2/SA6 atual no banco (60), aguardando
    // confirmação do Eric; legado SA2/SA6 fica só para registros antigos.
    SA2: { total: 60, components: [{ name: 'Barcas', meta: 20 }, { name: 'Aramados Caixarias', meta: 20 }, { name: 'Aramados Altos', meta: 20 }] },
    SA6: { total: 60, components: [{ name: 'Barcas', meta: 20 }, { name: 'Aramados Caixarias', meta: 20 }, { name: 'Aramados Altos', meta: 20 }] },
    'SA2/SA6': { total: 60, components: [{ name: 'Barcas', meta: 20 }, { name: 'Aramados Caixarias', meta: 20 }, { name: 'Aramados Altos', meta: 20 }] },
    SC3: { total: 120, components: [{ name: 'Aramados baixos', meta: 30 }, { name: 'Aramados altos', meta: 30 }, { name: 'Caixarias', meta: 60 }] },
    PBP: { total: 387, components: [{ name: 'Aramados altos e baixos', meta: 60 }, { name: 'Caixarias', meta: 87 }, { name: 'Jantes', meta: 240 }] }
  };

  function normTurn(value) {
    var s = String(value || '').trim().replace(/\s+/g, ' ');
    if (!s || /^todos os turnos$/i.test(s)) return 'ALL';
    var key = turnKey(s);
    if (key === 'ALL' || key === 'TODOS' || key === 'GERAL') return 'ALL';
    if (key === 'A' || key === 'B' || key === 'C') return 'Turno ' + key;
    return s;
  }

  // Trava de turno. opts: profile, turn, forceLock.
  // Divergência preservada: o Cockpit passa forceLock e turno/perfil
  // vindos do contexto da tela; Estoque/Frotas passam só a sessão.
  function lockedShiftInfo(opts) {
    var options = opts || {};
    var rawProfile = String(options.profile || '').trim().toUpperCase();
    var isLocked = Boolean(options.forceLock) || SINGLE_SHIFT_PROFILES.indexOf(rawProfile) !== -1;
    var normalizedTurn = normTurn(options.turn || '');
    return {
      isLocked: isLocked,
      profile: rawProfile,
      lockedTurn: (isLocked && normalizedTurn !== 'ALL') ? normalizedTurn : ''
    };
  }

  // Data operacional: Turno C antes do corte pertence ao dia
  // anterior. cutoffHour 9 = regra geral; 12 = passagem do
  // motorista (margem intencional, sábado sai 08:35).
  function operationalDate(shiftValue, date, cutoffHour) {
    var p = partesDataHora(date || new Date(), TIME_ZONE_OPERACAO);
    var mins = p.hour * 60 + p.minute;
    var data = dataStrDePartes(p);
    if (normTurn(shiftValue) === 'Turno C' && mins < (cutoffHour || 9) * 60) {
      data = somarDiasDataStr(data, -1);
    }
    return data;
  }

  /* ---- Escala e passagem automática do motorista (Eric 15/12) ----
     Semana: A 06:00-14:40, B 14:35-23:15, C 23:15-06:00.
     Sábado: A 06:00-15:00, B 15:00-23:00 e o C de sexta
     23:15 até sábado 08:35. Domingo sem operação (nem C
     começando no domingo). O alerta sai 10 min antes do fim;
     a passagem forçada só no fim do turno, nunca antes. */
  function janelaTurnoMotorista(shiftValue, dataInicio) {
    var key = turnKey(shiftValue);
    if (key !== 'A' && key !== 'B' && key !== 'C') return null;
    var base = dataInicio instanceof Date ? new Date(dataInicio.getTime()) : new Date(dataInicio || Date.now());
    if (Number.isNaN(base.getTime())) return null;
    // Escala é hora de parede de Camaçari: partes e instantes em
    // America/Bahia, nunca no fuso (certo ou errado) do aparelho.
    var bp = partesDataHora(base, TIME_ZONE_OPERACAO);
    var diaSemana = bp.weekday; // 0 domingo ... 6 sábado
    var dataBase = dataStrDePartes(bp);
    var instante = function (dataStr, hora, minuto) {
      var m = dataStr.split('-').map(Number);
      return instanteHoraBahia(m[0], m[1], m[2], hora, minuto);
    };
    var inicio = null;
    var fim = null;
    if (key === 'A') {
      if (diaSemana === 0) return null;
      inicio = instante(dataBase, 6, 0);
      fim = diaSemana === 6 ? instante(dataBase, 15, 0) : instante(dataBase, 14, 40);
    } else if (key === 'B') {
      if (diaSemana === 0) return null;
      if (diaSemana === 6) {
        inicio = instante(dataBase, 15, 0);
        fim = instante(dataBase, 23, 0);
      } else {
        inicio = instante(dataBase, 14, 35);
        fim = instante(dataBase, 23, 15);
      }
    } else {
      // C começa seg-sex 23:15. Seg-qui termina 06:00 do dia
      // seguinte; sexta termina sábado 08:35.
      if (diaSemana === 0 || diaSemana === 6) return null;
      inicio = instante(dataBase, 23, 15);
      var diaSeguinte = somarDiasDataStr(dataBase, 1);
      fim = diaSemana === 5 ? instante(diaSeguinte, 8, 35) : instante(diaSeguinte, 6, 0);
    }
    return {
      turno: 'Turno ' + key,
      chave: key,
      dataOperacional: todayStr(inicio),
      inicio: inicio,
      alerta: new Date(fim.getTime() - 10 * 60000),
      fim: fim
    };
  }

  // Próxima ocorrência do MESMO turno depois desta janela. A
  // passagem vencida nunca atravessa esse início: a partir dele,
  // quem está na frota já pode ser o motorista da nova ocorrência
  // (ex.: B de ontem vencido às 23:15 não pode expulsar o B de
  // hoje que assumiu às 14:35).
  function proximoInicioTurnoMotorista(janela) {
    if (!janela) return null;
    for (var offset = 1; offset <= 8; offset++) {
      var base = new Date(janela.inicio.getTime() + offset * 24 * 3600000);
      var proxima = janelaTurnoMotorista(janela.chave, base);
      if (proxima && proxima.inicio > janela.inicio) return proxima.inicio;
    }
    return null;
  }

  // Janela relevante agora: em alerta (alerta <= agora < fim) ou
  // vencida há no máximo 18 h (aparelho abriu depois / replay),
  // mas sempre encerrando no início da próxima ocorrência do
  // mesmo turno — o que vier primeiro. Fora disso devolve null:
  // passagem antiga é da liderança, não força retroativa.
  function janelaPassagemMotorista(shiftValue, agora) {
    var now = agora instanceof Date ? new Date(agora.getTime()) : new Date(agora || Date.now());
    if (Number.isNaN(now.getTime())) return null;
    var melhor = null;
    for (var offset = -2; offset <= 1; offset++) {
      var base = new Date(now.getTime() + offset * 24 * 3600000);
      var janela = janelaTurnoMotorista(shiftValue, base);
      if (!janela) continue;
      janela.proximoInicio = proximoInicioTurnoMotorista(janela);
      var teto18h = janela.fim.getTime() + 18 * 3600000;
      janela.limitePassagem = new Date(
        janela.proximoInicio ? Math.min(teto18h, janela.proximoInicio.getTime()) : teto18h
      );
      var dentroDoLimite = janela.proximoInicio && janela.limitePassagem.getTime() === janela.proximoInicio.getTime()
        ? now < janela.limitePassagem
        : now <= janela.limitePassagem;
      if (now >= janela.alerta && dentroDoLimite) {
        if (!melhor || janela.fim > melhor.fim) melhor = janela;
      }
    }
    if (!melhor) return null;
    melhor.estado = now < melhor.fim ? 'ALERTA' : 'VENCIDA';
    melhor.minutosParaFim = Math.ceil((melhor.fim.getTime() - now.getTime()) / 60000);
    return melhor;
  }


  /* ---- Skeleton de carregamento (Pacote 3, 14/12/2026) ----
     Antes duplicado em app.js/cockpit.js. A versão do app tinha
     atualização no lugar (DOM diff); a do Cockpit trocava o HTML
     inteiro. opts.inPlace preserva o comportamento de cada tela. */
  function skeletonRowsHtml(count) {
    var rows = '';
    for (var i = 0; i < (count || 3); i++) {
      rows += '<div class="skeleton-row">' +
        '<div class="skeleton u-d844ba94"></div>' +
        '<div class="skeleton u-539cb5b9"></div>' +
        '<div class="skeleton u-ca3f6533"></div></div>';
    }
    return '<div class="skeleton-wrap">' + rows + '</div>';
  }

  function skeletonKpisHtml() {
    var cards = '';
    for (var i = 0; i < 4; i++) {
      cards += '<div class="skeleton-kpi">' +
        '<div class="skeleton u-40dc8069"></div>' +
        '<div class="skeleton u-b9e8349d"></div></div>';
    }
    return '<div class="skeleton-wrap skeleton-kpis">' + cards + '</div>';
  }

  // Mostra o esqueleto após 100 ms, só se o container estiver vazio.
  function maybeShowSkeleton(container, variant) {
    if (!container || container.childElementCount > 0 || container._skeletonTimer) return;
    container._skeletonTimer = window.setTimeout(function () {
      container._skeletonTimer = null;
      if (!container || container.childElementCount > 0) return;
      container.dataset.skeletonShownAt = String(Date.now());
      container.innerHTML = variant === 'kpis' ? skeletonKpisHtml() : skeletonRowsHtml(3);
    }, 100);
  }

  // Troca o esqueleto pelo conteúdo real com fade (mínimo 300 ms).
  // opts.inPlace: mesma estrutura = preserva o DOM e só muda
  // textos/larguras (padrão histórico do app.js; Cockpit não usava).
  function setContainerHtml(container, html, opts) {
    if (!container) return;
    if (container._skeletonTimer) {
      window.clearTimeout(container._skeletonTimer);
      container._skeletonTimer = null;
    }
    var hasSkeleton = !!container.querySelector('.skeleton-wrap');
    if (!hasSkeleton) {
      if (opts && opts.inPlace) {
        var tpl = document.createElement('template');
        tpl.innerHTML = html;
        var oldEls = container.querySelectorAll('*');
        var newEls = tpl.content.querySelectorAll('*');
        var sameShape = oldEls.length > 0 && oldEls.length === newEls.length &&
          Array.from(oldEls).every(function (elm, i) {
            return elm.tagName === newEls[i].tagName && elm.className === newEls[i].className;
          });
        if (sameShape) {
          oldEls.forEach(function (elm, i) {
            var next = newEls[i];
            if (!elm.children.length && elm.textContent !== next.textContent) elm.textContent = next.textContent;
            var w = next.style && next.style.width;
            if (w && elm.style.width !== w) elm.style.width = w;
            // data-id: sem atualizar, o Histórico reusava o botão
            // com o ID do registro anterior (editar/estornar/
            // compartilhar agiam no lançamento errado).
            ['data-progress-index', 'data-component', 'data-id', 'disabled'].forEach(function (attr) {
              var v = next.getAttribute(attr);
              if (v === null) elm.removeAttribute(attr); else elm.setAttribute(attr, v);
            });
          });
          return;
        }
      }
      container.innerHTML = html;
      return;
    }
    var shownAt = Number(container.dataset.skeletonShownAt || 0);
    var wait = Math.max(0, 300 - (Date.now() - shownAt));
    var swap = function () {
      container.classList.add('content-fading');
      window.setTimeout(function () {
        container.innerHTML = html;
        container.classList.remove('content-fading');
      }, 180);
    };
    if (wait > 0) window.setTimeout(swap, wait);
    else swap();
  }

  // Modo Apoio (14/12/2026): viagem de apoio a outro setor, lançada
  // pelo próprio motorista, sem operador. Marcada no ciclo existente
  // com destino 'APOIO' (coluna de texto livre, sem coluna nova).
  // Conta na meta de viagens; não mexe em lote/paletes.
  var APOIO_DESTINO = 'APOIO';
  function isCicloApoio(ciclo) {
    return String((ciclo && ciclo.destino) || '').trim().toUpperCase() === APOIO_DESTINO;
  }
  /* Dedupe pelo registro mais recente/terminal (Pacote 1 graves,
     15/12): cache + realtime podem trazer a MESMA linha em dois
     estados — ciclo EM_CURSO velho seguido de CONCLUIDA, ou
     apontamento ativo seguido de ESTORNADO. "Primeiro vence"
     mantinha o estado velho contando viagem/palete e escondia a
     conclusao. Terminal vence nao-terminal; depois manda
     atualizado_em, o avanco dos horarios da etapa, a linha mais
     completa e, no empate, a ocorrencia mais nova da lista
     (merge de realtime/cache anexa a versao nova no fim). */
  function timestampRegistroMs(r) {
    if (!r) return null;
    var campos = [r.atualizado_em, r.Atualizado_Em, r.atualizadoEm,
      r.corrigidoEm, r.confirmadoEm, r.registrado_em, r.criado_em];
    for (var i = 0; i < campos.length; i++) {
      var t = parseTimeMs(campos[i]);
      if (t !== null) return t;
    }
    return null;
  }
  function rankStatusRegistro(r, tipo) {
    var status = String((r && (r.status || r.Status)) || '').trim().toUpperCase();
    if (tipo === 'ciclo') {
      if (status === 'ESTORNADA') return 5;
      if (status === 'CONCLUIDA') return 4;
      if (status === 'AGUARDANDO_ENTREGA2') return 3;
      if (status === 'EM_CURSO') return 2;
      return 1;
    }
    if (status === 'ESTORNADO' || status === 'ESTORNADA') return 3;
    if (status) return 2;
    return 1;
  }
  function avancoRegistroMs(r) {
    if (!r) return null;
    var campos = [r.fim_retorno, r.fim_entrega, r.chegada_descarga,
      r.saida_rota, r.inicio_carregamento, r.DataHora, r.data_hora];
    var maior = null;
    campos.forEach(function (campo) {
      var t = parseTimeMs(campo);
      if (t !== null && (maior === null || t > maior)) maior = t;
    });
    return maior;
  }
  function completudeRegistro(r) {
    if (!r || typeof r !== 'object') return 0;
    return Object.keys(r).filter(function (k) {
      var v = r[k];
      return v !== null && v !== undefined && String(v).trim() !== '';
    }).length;
  }
  // true se `candidato` deve substituir `atual`.
  function registroMaisRecente(candidato, atual, tipo) {
    var rankC = rankStatusRegistro(candidato, tipo);
    var rankA = rankStatusRegistro(atual, tipo);
    if (rankC !== rankA) return rankC > rankA;
    var tsC = timestampRegistroMs(candidato);
    var tsA = timestampRegistroMs(atual);
    if (tsC !== null && tsA !== null && tsC !== tsA) return tsC > tsA;
    if (tsC !== null && tsA === null) return true;
    if (tsC === null && tsA !== null) return false;
    var avC = avancoRegistroMs(candidato);
    var avA = avancoRegistroMs(atual);
    if (avC !== null && avA !== null && avC !== avA) return avC > avA;
    var compC = completudeRegistro(candidato);
    var compA = completudeRegistro(atual);
    if (compC !== compA) return compC > compA;
    return true; // empate: ocorrencia mais nova da lista vence
  }
  function dedupePorChave(lista, chaveFn, tipo) {
    var ordem = [];
    var porChave = new Map();
    (Array.isArray(lista) ? lista : []).forEach(function (item, idx) {
      var chave = chaveFn(item);
      if (!chave) { ordem.push({ chave: null, idx: idx, item: item }); return; }
      var atual = porChave.get(chave);
      if (!atual) {
        var entrada = { chave: chave, idx: idx, item: item };
        porChave.set(chave, entrada);
        ordem.push(entrada);
      } else if (registroMaisRecente(item, atual.item, tipo)) {
        atual.item = item;
      }
    });
    return ordem.map(function (e) { return e.item; });
  }
  function dedupeApontamentos(lista) {
    return dedupePorChave(lista, function (r) {
      var id = String((r && (r.ID_Apontamento || r.id_apontamento)) || '').trim();
      return id ? 'apontamento:' + id : '';
    }, 'apontamento');
  }
  function chaveSemanticaCiclo(c) {
    var inicio = String((c && c.inicio_carregamento) || '').trim();
    if (!inicio) return '';
    return ['ciclo-semantico', normFrota(c && c.frota),
      // Matricula na chave: homonimo mesma frota/hora nao funde.
      String((c && c.matricula) || '').trim(),
      normNomeChave(c && c.motorista), normTurn(c && c.turno),
      String((c && c.data_ref) || ''), inicio,
      normNomeChave(c && c.origem), normNomeChave(c && c.destino),
      isCicloApoio(c) ? 'APOIO' : ''].join('|');
  }
  function dedupeCiclos(lista) {
    var porId = dedupePorChave(lista, function (c) {
      var id = String((c && (c.id_viagem || c.id_ciclo || c.id)) || '').trim();
      return id ? 'ciclo:' + id : '';
    }, 'ciclo');
    // Mesmo ciclo com IDs diferentes (replay/cache): identidade
    // semantica completa funde sem juntar viagens reais em
    // horarios diferentes; o estado terminal/recente vence.
    return dedupePorChave(porId, chaveSemanticaCiclo, 'ciclo');
  }
  // Sequencia de snapshot (Pacote 1 graves): geracao monotonica do
  // db.js. Snapshot velho (geracao <= ja aplicada) nao sobrescreve
  // o novo na tela; snapshot sem geracao so entra antes do
  // primeiro snapshot gerado (cache inicial).
  function geracaoSnapshot(snapshot) {
    var g = Number(snapshot && snapshot._syncGeneration);
    return Number.isFinite(g) ? g : null;
  }
  function aceitarSnapshot(geracaoAplicada, snapshot) {
    var aplicada = Number(geracaoAplicada);
    if (!Number.isFinite(aplicada) || aplicada < 0) return true;
    var g = geracaoSnapshot(snapshot);
    return g !== null && g > aplicada;
  }
  // Mesmo ciclo de apoio pode chegar 2x (sync + realtime/cache):
  // conta uma vez, pelo id do ciclo ou pela identidade completa,
  // sempre no estado mais recente/terminal.
  function ciclosApoioUnicos(ciclos) {
    return dedupeCiclos(ciclos);
  }
  // Contagem unica (revisao completa 14/12, pacote 1): KPI,
  // semaforo, ritmo, PNG e motoristas derivam TODOS do mesmo
  // resumo deduplicado (resumoViagensOperador): lancamento do
  // operador + correcao direta + apoio concluido, sem dobrar
  // correcao/apoio com lancamento posterior da mesma viagem e
  // sem dobrar item repetido em replay.

  // Ritmo por hora do Cockpit: paletes do turno (itens
  // deduplicados do resumo, na hora de cada item) + viagens na
  // hora da viagem (primeiro item; apoio na hora em que o ciclo
  // fechou; correcao na hora do registro sintetico). Mesma base
  // do KPI/PNG/motoristas. Ordem operacional: 23h antes de 00h.
  function ritmoPorHora(dayRecords, ciclos, targetDate, targetShift) {
    var resumo = resumoViagensOperador(dayRecords, ciclos, {
      targetDate: targetDate || '', targetShift: targetShift || 'ALL'
    });
    var porHora = new Map();
    var ensure = function (h) {
      if (!porHora.has(h)) porHora.set(h, { hora: h, paletes: 0, viagens: 0 });
      return porHora.get(h);
    };
    (resumo.viagens || []).forEach(function (v) {
      (v.itens || []).forEach(function (item) {
        if (item.horarioMs !== null && item.horarioMs !== undefined) {
          ensure(partesDataHora(new Date(item.horarioMs), TIME_ZONE_OPERACAO).hour).paletes += Number(item.paletes) || 0;
        }
      });
      if (v.horarioMs !== null && v.horarioMs !== undefined) {
        ensure(partesDataHora(new Date(v.horarioMs), TIME_ZONE_OPERACAO).hour).viagens += 1;
      }
    });
    return [...porHora.values()].sort(function (a, b) {
      var ka = a.hora < 12 ? a.hora + 24 : a.hora;
      var kb = b.hora < 12 ? b.hora + 24 : b.hora;
      return ka - kb;
    });
  }

  /* ---- Conferência de viagens (14/12/2026) ----
     Amarração ciclo do motorista x viagem do operador, só leitura.
     Viagem de apoio nasce conferida (lançada pelo motorista).
     Preferimos "ambíguo" a amarrar errado em silêncio. */
  function parseTimeMs(value) {
    var t = new Date(value || '').getTime();
    return Number.isNaN(t) ? null : t;
  }
  function horaHM(ms) {
    if (ms === null || ms === undefined) return '--:--';
    var p = partesDataHora(new Date(ms), TIME_ZONE_OPERACAO);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return pad(p.hour) + ':' + pad(p.minute);
  }
  function normFrota(value) {
    return String(value || '').trim().toUpperCase();
  }
  function normNome(value) {
    return String(value || '').normalize('NFC').trim().toUpperCase().replace(/\s+/g, ' ');
  }
  // Data operacional do registro: Data_Ref/data_ref manda; sem ela,
  // deriva do horário com a regra do Turno C (corte 09:00).
  function dataOperacionalRegistro(dataRef, turno, horarioMs) {
    var m = String(dataRef || '').match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    if (horarioMs === null) return '';
    return operationalDate(turno, new Date(horarioMs), 9);
  }

  /* 2 entregas na mesma saida (Eric 15/12/2026, revisado no mesmo
     dia): o operador lanca UMA viagem normal com material/paletes
     totais, sem toggle nem marcador. Quem confirma a dupla e o
     motorista, gerando ciclo base + <base>-E2. Contagem e
     conferencia derivam a segunda viagem desse par atrelado ao
     lancamento unico. O marcador [2ENTREGAS:...] abaixo e legado:
     lancamentos antigos divididos em E1/E2 continuam compativeis. */
  function parseMarcador2Entregas(recordOrObs) {
    var obs = (recordOrObs && typeof recordOrObs === 'object')
      ? String(recordOrObs.Observacao_Auditoria || recordOrObs.observacao_auditoria || '')
      : String(recordOrObs || '');
    var m = obs.match(/\[2ENTREGAS:([^\]]+):([12])\/2\]/i);
    if (!m) return null;
    var grupo = m[1].trim();
    if (!grupo || /[\s\[\]]/.test(grupo)) return null;
    return { grupo: grupo, ordem: Number(m[2]), total: 2 };
  }
  function montarMarcador2Entregas(grupo, ordem) {
    var g = String(grupo || '').trim();
    var o = Number(ordem);
    if (!g || /[\s\[\]:]/.test(g) || (o !== 1 && o !== 2)) return '';
    return '[2ENTREGAS:' + g + ':' + o + '/2]';
  }
  // Amarra um lancamento normal unico ao par base+E2 do motorista.
  // Regra Eric 15/12: a viagem normal ja conta no relatorio/Cockpit
  // pelo lancamento do operador; a dupla e excecao gerada pelo
  // botao do motorista e, ao existir o par base+E2, conta 2 sobre
  // esse mesmo lancamento (paletes uma vez). Lancamento antecipado
  // espera a saida mesmo lancado horas antes, desde que mesmo
  // turno/data/frota e motorista compativel; lancamento depois do
  // fim do par +60 min nao amarra. Empate real nao amarra (fila
  // sinaliza em vez de chutar/creditar errado).
  // Retorna Map viagemId -> { viagem, par, distanciaMs }.
  function amarrarDuplasMotorista(viagens, paresCiclos, ciclosTodos) {
    var JANELA_DEPOIS = 60 * 60000;
    var EMPATE = 10 * 60000;
    var candidatos = [];
    (viagens || []).forEach(function (v) {
      if (!v || v.correcao || v.cicloIdentidade || v.cicloMarcador ||
          v.duasEntregas || v.duasEntregasConflito ||
          !v.frota || v.horarioMs === null || v.horarioMs === undefined) return;
      (paresCiclos || []).forEach(function (par) {
        if (!par || !par.base || !par.entrega2) return;
        var base = par.base;
        var e2 = par.entrega2;
        if (normFrota(v.frota) !== normFrota(base.frota) ||
            normFrota(v.frota) !== normFrota(e2.frota)) return;
        if (v.turno && base.turno && normTurn(v.turno) !== normTurn(base.turno)) return;
        if (v.dataRef && base.dataRef && v.dataRef !== base.dataRef) return;
        var motoristaCiclo = base.motorista || e2.motorista;
        if (v.motorista && motoristaCiclo &&
            !motoristaCompativelVinculo(motoristaCiclo, v.motorista)) return;
        var inicioMs = base.inicioMs !== null && base.inicioMs !== undefined
          ? base.inicioMs : e2.inicioMs;
        var fimMs = Math.max(
          base.fimMs !== null && base.fimMs !== undefined ? base.fimMs : -Infinity,
          e2.fimMs !== null && e2.fimMs !== undefined ? e2.fimMs : -Infinity);
        if (inicioMs === null || inicioMs === undefined) inicioMs = fimMs;
        if (fimMs === -Infinity) fimMs = inicioMs;
        if (inicioMs === null || inicioMs === undefined || fimMs === null || fimMs === undefined) return;
        if (v.horarioMs > fimMs + JANELA_DEPOIS) return;
        // Lancamento antecipado nao pula ciclo interveniente
        // (Eric 15/12, Frota 17): o lancamento normal das 15:01
        // pertencia ao ciclo concluido as 15:53, mas a dupla
        // futura (base+E2 das 17:25) roubava esse lancamento por
        // nao haver limite inferior no antecipado, deixando o
        // ciclo das 15:53 pendente e contando a dupla sobre o
        // material errado. Se houve ciclo da mesma frota/
        // motorista/turno/data entre o lancamento e o par, para
        // o qual o lancamento tambem e candidato, ele casa com
        // esse ciclo primeiro — a dupla espera lancamento proprio
        // ou correcao manual, sem duplicar viagem/material.
        var temCicloInterveniente = (ciclosTodos || []).some(function (c) {
          if (!c || c.apoio || c.id === base.id || c.id === e2.id) return false;
          if (normFrota(c.frota) !== normFrota(v.frota)) return false;
          if (v.turno && c.turno && normTurn(v.turno) !== normTurn(c.turno)) return false;
          if (v.dataRef && c.dataRef && v.dataRef !== c.dataRef) return false;
          if (v.motorista && c.motorista &&
              !motoristaCompativelVinculo(c.motorista, v.motorista)) return false;
          var cInicio = c.inicioMs !== null && c.inicioMs !== undefined ? c.inicioMs : c.fimMs;
          var cFim = c.fimMs !== null && c.fimMs !== undefined ? c.fimMs : c.inicioMs;
          if (cInicio === null || cInicio === undefined ||
              cFim === null || cFim === undefined) return false;
          return cInicio < inicioMs && v.horarioMs <= cFim + JANELA_DEPOIS;
        });
        if (temCicloInterveniente) return;
        candidatos.push({
          viagem: v, par: par,
          distanciaMs: v.horarioMs < inicioMs
            ? inicioMs - v.horarioMs : Math.abs(v.horarioMs - inicioMs)
        });
      });
    });
    var viagensBloqueadas = new Set();
    var paresBloqueados = new Set();
    [['viagem', viagensBloqueadas], ['par', paresBloqueados]].forEach(function (cfg) {
      var porChave = new Map();
      candidatos.forEach(function (c) {
        var chave = cfg[0] === 'viagem' ? c.viagem.id : c.par.baseId;
        if (!porChave.has(chave)) porChave.set(chave, []);
        porChave.get(chave).push(c);
      });
      porChave.forEach(function (lista, chave) {
        lista.sort(function (a, b) { return a.distanciaMs - b.distanciaMs; });
        if (lista.length >= 2 && lista[1].distanciaMs - lista[0].distanciaMs < EMPATE) {
          cfg[1].add(chave);
        }
      });
    });
    candidatos.sort(function (a, b) { return a.distanciaMs - b.distanciaMs; });
    var resultado = new Map();
    var paresUsados = new Set();
    candidatos.forEach(function (c) {
      if (resultado.has(c.viagem.id) || paresUsados.has(c.par.baseId) ||
          viagensBloqueadas.has(c.viagem.id) || paresBloqueados.has(c.par.baseId)) return;
      resultado.set(c.viagem.id, c);
      paresUsados.add(c.par.baseId);
    });
    return resultado;
  }

  function parseMarcadorCiclo(recordOrObs) {
    var obs = (recordOrObs && typeof recordOrObs === 'object')
      ? String(recordOrObs.Observacao_Auditoria || recordOrObs.observacao_auditoria || '')
      : String(recordOrObs || '');
    var m = obs.match(/^\[CICLO:([A-Za-z0-9_-]+)\]/);
    return m ? m[1] : '';
  }

  /* Identidade do motorista no lançamento do operador: o recurso
     pode trazer só o primeiro nome, mas a viagem grava nome
     completo + [MOTORISTA_ID:matricula|Turno X]. O marcador é a
     chave de crédito no resumo; nome parecido/homônimo não troca
     a pessoa. Sem migração: mora em Observacao_Auditoria, junto
     do [CICLO:id] quando a liderança lança a partir do ciclo. */
  function turnoChaveMotorista(value) {
    var chave = turnKey(value);
    return (chave === 'A' || chave === 'B' || chave === 'C') ? chave : '';
  }
  function turnoRotuloMotorista(value) {
    var chave = turnoChaveMotorista(value);
    return chave ? 'Turno ' + chave : '';
  }
  function matriculaMotoristaValida(value) {
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/.test(String(value || '').trim());
  }
  function montarMarcadorMotoristaId(matricula, turno) {
    var mat = String(matricula || '').trim();
    var rotulo = turnoRotuloMotorista(turno);
    if (!matriculaMotoristaValida(mat) || !rotulo) return '';
    return '[MOTORISTA_ID:' + mat + '|' + rotulo + ']';
  }
  function observacaoAuditoriaTexto(recordOrObs) {
    return (recordOrObs && typeof recordOrObs === 'object')
      ? String(recordOrObs.Observacao_Auditoria || recordOrObs.observacao_auditoria || '')
      : String(recordOrObs || '');
  }
  function validarMarcadorMotoristaId(recordOrObs, turnoEsperado) {
    var obs = observacaoAuditoriaTexto(recordOrObs);
    var ocorrencias = obs.match(/\[MOTORISTA_ID:/gi) || [];
    if (!ocorrencias.length) {
      return { presente: false, valido: true, matricula: '', turno: '', turnoChave: '', marcador: '' };
    }
    var regex = /\[MOTORISTA_ID:([A-Za-z0-9][A-Za-z0-9._-]{0,29})\|Turno\s+([ABC])\]/gi;
    var encontrados = [];
    var match;
    while ((match = regex.exec(obs)) !== null) {
      encontrados.push({
        matricula: match[1],
        turnoChave: match[2].toUpperCase(),
        turno: 'Turno ' + match[2].toUpperCase()
      });
    }
    var unicos = [];
    encontrados.forEach(function (item) {
      if (!unicos.some(function (u) {
        return u.matricula === item.matricula && u.turnoChave === item.turnoChave;
      })) unicos.push(item);
    });
    if (encontrados.length !== ocorrencias.length || unicos.length !== 1) {
      return {
        presente: true, valido: false, matricula: '', turno: '', turnoChave: '', marcador: '',
        erro: 'Marcador de identidade do motorista inválido ou conflitante. Confira o cadastro antes de gravar.'
      };
    }
    var parsed = unicos[0];
    parsed.presente = true;
    parsed.valido = true;
    parsed.marcador = montarMarcadorMotoristaId(parsed.matricula, parsed.turno);
    var esperado = turnoChaveMotorista(turnoEsperado);
    if (esperado && parsed.turnoChave !== esperado) {
      parsed.valido = false;
      parsed.erro = 'Identidade do motorista é do ' + parsed.turno +
        ', mas o lançamento é do Turno ' + esperado + '. Confira o cadastro antes de gravar.';
    }
    return parsed;
  }
  function parseMarcadorMotoristaId(recordOrObs) {
    var validado = validarMarcadorMotoristaId(recordOrObs);
    if (!validado.presente || !validado.valido) return null;
    return {
      matricula: validado.matricula,
      turno: validado.turno,
      turnoChave: validado.turnoChave,
      marcador: validado.marcador
    };
  }
  // Forma gravável da auditoria de um lançamento novo: só os
  // marcadores conhecidos (nesta ordem, [CICLO] primeiro para o
  // parse histórico) + o texto que já acompanhava. Marcador nunca
  // é cortado pelo teto de 160; quem encolhe é o texto livre.
  function normalizarObservacaoAuditoriaLancamento(obsBruta) {
    var obs = String(obsBruta || '').trim();
    // [CICLO] em qualquer posição canonicaliza para o início:
    // marcador de identidade antes dele não pode esconder a
    // correção da conferência/idempotência.
    var cicloMatch = obs.match(/\[CICLO:([A-Za-z0-9_-]+)\]/);
    var cicloId = cicloMatch ? cicloMatch[1] : '';
    var motorista = parseMarcadorMotoristaId(obs);
    var dupla = parseMarcador2Entregas(obs);
    var marcadores = [];
    if (cicloId) marcadores.push('[CICLO:' + cicloId + ']');
    if (motorista) marcadores.push(motorista.marcador);
    if (dupla) marcadores.push(montarMarcador2Entregas(dupla.grupo, dupla.ordem));
    if (!marcadores.length) return '';
    var texto = obs
      .replace(/\[CICLO:[A-Za-z0-9_-]+\]\s*/, '')
      .replace(/\[MOTORISTA_ID:[^\]]+\]\s*/i, '')
      .replace(/\[2ENTREGAS:[^\]]+\]\s*/i, '')
      .trim();
    var prefixo = marcadores.join(' ');
    if (!texto) return prefixo;
    var espacoTexto = 160 - prefixo.length - 1;
    return espacoTexto > 0 ? prefixo + ' ' + texto.slice(0, espacoTexto) : prefixo;
  }
  // Correcao da dupla sem material (Eric 15/12, caso Sidnei):
  // base+E2 concluidos sem lancamento do operador. UMA correcao
  // deterministica no ciclo base (CORR-<base>, config_frota)
  // marcada duplaSemMaterial conta as 2 viagens, 0 paletes, sem
  // estoque. Se o operador lancar/casar depois, a correcao e
  // suprimida e vale o lancamento (2 viagens + paletes uma vez).
  var CORRECAO_DUPLA_MARCADOR = '[CORRECAO_DUPLA_SEM_MATERIAL]';
  function isCorrecaoDuplaSemMaterial(record) {
    if (!record || typeof record !== 'object') return false;
    if (record.Correcao_Dupla_Sem_Material || record.duplaSemMaterial) return true;
    var obs = String(record.Observacao_Auditoria || record.observacao_auditoria || '');
    return obs.indexOf(CORRECAO_DUPLA_MARCADOR) !== -1;
  }
  // Identidade explicita da correcao ja gravada (Eric 15/12,
  // Frota 17): config sintetico, apontamento com marcador
  // [CICLO:id] e formatos legados (CORR-<ciclo> / "· ciclo <id>")
  // apontam para o MESMO ciclo. Conferencia/resumo reconhecem
  // essa identidade antes de janela/horario/frota, para a
  // pendencia fechar sem criar segunda viagem.
  function cicloIdIdentidadeRegistro(record) {
    if (!record || typeof record !== 'object') return parseMarcadorCiclo(record);
    var explicito = String(record.Ciclo_Id || record.cicloId || record.ciclo_id || '').trim();
    if (explicito) return explicito;
    var marcador = parseMarcadorCiclo(record);
    if (marcador) return marcador;
    var obs = String(record.Observacao_Auditoria || record.observacao_auditoria || '');
    var legado = obs.match(/(?:^|·\s*)ciclo\s+([A-Za-z0-9_-]+)/i);
    if (legado && (record.Correcao_Config || isCorrecaoConferencia(record))) return legado[1];
    var id = String(record.ID_Apontamento || record.id_apontamento ||
      record.ID_Viagem || record.id_viagem || '').trim();
    if (id.indexOf('CORR-') === 0 && (record.Correcao_Config || isCorrecaoConferencia(record))) {
      return id.slice(5);
    }
    return '';
  }
  // Editar/estornar nao apaga a amarracao da conferencia: marcador
  // conhecido continua no inicio e a auditoria nova entra depois.
  function preservarMarcadoresAuditoria(obsAnterior, auditoriaNova) {
    var anterior = String(obsAnterior || '').trim();
    var marcadores = [];
    // [CICLO] primeiro: o parse histórico é ancorado no início.
    // Aceita o marcador em qualquer posição na auditoria anterior
    // para não perder a amarração se a ordem gravada divergir.
    var cicloMatch = anterior.match(/\[CICLO:([A-Za-z0-9_-]+)\]/);
    var cicloId = cicloMatch ? cicloMatch[1] : '';
    if (cicloId) marcadores.push('[CICLO:' + cicloId + ']');
    var motorista = parseMarcadorMotoristaId(anterior);
    if (motorista) marcadores.push(motorista.marcador);
    var dupla = parseMarcador2Entregas(anterior);
    if (dupla) marcadores.push(montarMarcador2Entregas(dupla.grupo, dupla.ordem));
    if (anterior.indexOf('[CORRECAO_CONFERENCIA]') !== -1) {
      marcadores.push('[CORRECAO_CONFERENCIA]');
    }
    return marcadores.concat(String(auditoriaNova || '').trim()).filter(Boolean).join(' ');
  }

  function conferirViagens(apontamentos, ciclos, opts) {
    var options = opts || {};
    var targetDate = options.targetDate || '';
    var targetShift = options.targetShift ? normTurn(options.targetShift) : 'ALL';
    var JANELA_ANTES = 30 * 60000;
    var JANELA_DEPOIS = 60 * 60000;
    var EMPATE = 10 * 60000;
    // Ciclo em curso recem-iniciado ainda pode receber o lancamento
    // normal do operador: alerta/botao de correcao so depois da
    // tolerancia (15 min), para nao induzir lancamento duplicado.
    var agoraMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    var toleranciaEmCursoMs = Number.isFinite(Number(options.toleranciaCicloEmCursoMs))
      ? Math.max(0, Number(options.toleranciaCicloEmCursoMs)) : 15 * 60000;
    function noFiltro(dataRef, turno) {
      if (targetDate && dataRef !== targetDate) return false;
      if (targetShift !== 'ALL' && normTurn(turno) !== targetShift) return false;
      return true;
    }

    // Viagens do operador: itens agrupados por ID_Viagem.
    // Item repetido em replay nao dobra paletes (mesma base do
    // resumo deduplicado).
    var viagensMap = new Map();
    var itensVistosConf = new Set();
    dedupeApontamentos(apontamentos).forEach(function (r) {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return;
      var ms = parseTimeMs(r.DataHora);
      var dataRef = dataOperacionalRegistro(r.Data_Ref, r.Turno, ms);
      var identidadeConf = cicloIdIdentidadeRegistro(r);
      var foraFiltroConf = !noFiltro(dataRef, r.Turno);
      // Correcao/marcador ja gravado entra mesmo se data/turno do
      // registro divergirem do ciclo: a identidade fecha a
      // pendencia do ciclo no filtro, sem depender da janela.
      if (foraFiltroConf && !identidadeConf) return;
      var id = String(r.ID_Viagem || r.ID_Apontamento || '');
      if (!id) return;
      var itemIdConf = String(r.ID_Apontamento || '');
      if (itemIdConf && itensVistosConf.has(itemIdConf)) return;
      if (itemIdConf) itensVistosConf.add(itemIdConf);
      var v = viagensMap.get(id);
      if (!v) {
        v = {
          id: id, frota: normFrota(r.Frota), motorista: normNome(r.Motorista),
          turno: normTurn(r.Turno), dataRef: dataRef, horarioMs: ms,
          paletes: 0, itens: [], correcao: isCorrecaoConferencia(r),
          correcaoDupla: isCorrecaoDuplaSemMaterial(r),
          duasEntregas: null, duasEntregasConflito: false,
          cicloMarcador: '', cicloMarcadorConflito: false,
          cicloIdentidade: '', cicloIdentidadeConflito: false,
          foraFiltro: foraFiltroConf
        };
        viagensMap.set(id, v);
      }
      if (isCorrecaoConferencia(r)) v.correcao = true;
      if (isCorrecaoDuplaSemMaterial(r)) v.correcaoDupla = true;
      if (!foraFiltroConf) v.foraFiltro = false;
      if (identidadeConf && !v.cicloIdentidadeConflito) {
        if (!v.cicloIdentidade) v.cicloIdentidade = identidadeConf;
        else if (v.cicloIdentidade !== identidadeConf) {
          v.cicloIdentidade = '';
          v.cicloIdentidadeConflito = true;
        }
      }
      // Marcador de dupla por item: todos os itens da viagem
      // carregam o mesmo grupo/ordem; divergencia entre itens
      // cancela a pre-amarracao (volta para a conferencia normal).
      var marcadorDupla = parseMarcador2Entregas(r);
      if (marcadorDupla && !v.duasEntregasConflito) {
        if (!v.duasEntregas) v.duasEntregas = marcadorDupla;
        else if (v.duasEntregas.grupo !== marcadorDupla.grupo ||
                 v.duasEntregas.ordem !== marcadorDupla.ordem) {
          v.duasEntregas = null;
          v.duasEntregasConflito = true;
        }
      }
      var marcadorCiclo = parseMarcadorCiclo(r);
      if (marcadorCiclo && !v.cicloMarcadorConflito) {
        if (!v.cicloMarcador) v.cicloMarcador = marcadorCiclo;
        else if (v.cicloMarcador !== marcadorCiclo) {
          v.cicloMarcador = '';
          v.cicloMarcadorConflito = true;
        }
      }
      if (!v.frota) v.frota = normFrota(r.Frota);
      if (!v.motorista) v.motorista = normNome(r.Motorista);
      if (ms !== null && (v.horarioMs === null || ms < v.horarioMs)) v.horarioMs = ms;
      v.paletes += Number(r.Qtd_Enviada) || 0;
      v.itens.push({
        idApontamento: String(r.ID_Apontamento || ''),
        lote: String(r.Nome_Lote || ''), modelo: String(r.Modelo_Base || ''),
        componente: String(r.Componente || ''), paletes: Number(r.Qtd_Enviada) || 0
      });
    });
    var viagens = Array.from(viagensMap.values());

    var ciclosFiltro = dedupeCiclos(ciclos).filter(function (c) {
      var status = String(c.status || '').toUpperCase();
      // AGUARDANDO_ENTREGA2: ciclo da entrega 2 ja criado (id
      // <base>-E2), esperando a entrega 1 finalizar. Entra so
      // para a pre-amarracao da dupla; nao e divergencia.
      if (status !== 'CONCLUIDA' && status !== 'EM_CURSO' &&
          status !== 'AGUARDANDO_ENTREGA2') return false;
      var inicioMs = parseTimeMs(c.inicio_carregamento);
      var dataRef = dataOperacionalRegistro(c.data_ref, c.turno, inicioMs);
      return noFiltro(dataRef, c.turno);
    }).map(function (c) {
      var inicioMs = parseTimeMs(c.inicio_carregamento) || parseTimeMs(c.saida_rota);
      var fimMs = parseTimeMs(c.fim_entrega) || parseTimeMs(c.fim_retorno) ||
        parseTimeMs(c.chegada_descarga) || parseTimeMs(c.saida_rota) || inicioMs;
      return {
        id: String(c.id_viagem || c.id_ciclo || c.id || '').trim(),
        frota: normFrota(c.frota),
        motorista: normNome(c.motorista), turno: normTurn(c.turno),
        dataRef: dataOperacionalRegistro(c.data_ref, c.turno, inicioMs),
        status: String(c.status || '').toUpperCase(), apoio: isCicloApoio(c),
        origem: String(c.origem || '').trim(), destino: String(c.destino || '').trim(),
        inicioMs: inicioMs, fimMs: fimMs, bruto: c
      };
    });
    var pares = [];
    var divergencias = [];
    var pendencias = [];
    var confirmadasSemCiclo = [];
    var confirmacoesSemCiclo = normalizarConfirmacoesSemCiclo(options.confirmacoesSemCiclo || []);
    var confirmacoesDuplaSemCiclo = normalizarConfirmacoesDuplaSemCiclo(options.confirmacoesDuplaSemCiclo || []);
    var vinculosCicloLancamento = normalizarVinculosCicloLancamento(options.vinculosCicloLancamento || []);
    var aguardando = [];
    var semDados = [];
    var apoioConferidos = 0;
    var apoioCiclos = [];

    var ciclosConcluidos = [];
    var ciclosEmCurso = [];
    var ciclosAguardandoEntrega2 = [];
    ciclosFiltro.forEach(function (c) {
      if (c.apoio) {
        if (c.status === 'CONCLUIDA') { apoioConferidos++; apoioCiclos.push(c); }
        else aguardando.push({ tipo: 'apoio_em_curso', ciclo: c });
        return;
      }
      // Entrega 2 aguardando: sem fim ainda por definicao — nao
      // e ciclo_sem_dados nem divergencia; so pre-amarra com a
      // viagem ordem 2 do grupo (ou segura lancamento da mesma
      // frota em aguardando, abaixo).
      if (c.status === 'AGUARDANDO_ENTREGA2') { ciclosAguardandoEntrega2.push(c); return; }
      if (!c.frota || c.fimMs === null) { semDados.push({ tipo: 'ciclo_sem_dados', ciclo: c }); return; }
      if (c.status === 'CONCLUIDA') ciclosConcluidos.push(c);
      else ciclosEmCurso.push(c);
    });

    var viagensConferiveis = [];
    viagens.forEach(function (v) {
      // Identidade de correcao/marcador confere mesmo sem
      // frota/horario no registro: o ciclo amarrado fornece os
      // dados. Sem identidade, continua semDados como antes.
      if ((!v.frota || v.horarioMs === null) && !v.cicloIdentidade) {
        if (!v.foraFiltro) semDados.push({ tipo: 'viagem_sem_dados', viagem: v });
      } else viagensConferiveis.push(v);
    });

    function pendenciaCiclo(c, estado) {
      var horarioMs = c.status === 'CONCLUIDA' ? c.fimMs : c.inicioMs;
      return {
        chave: 'ciclo:' + (c.id || [c.frota, c.motorista, c.inicioMs].join('|')),
        tipo: 'ciclo_sem_lancamento', estado: estado || 'AGUARDANDO_LANCAMENTO',
        cicloId: c.id, viagemId: '', frota: c.frota, motorista: c.motorista,
        turno: c.turno, dataRef: c.dataRef, horarioMs: horarioMs,
        inicioMs: c.inicioMs, fimMs: c.fimMs, origem: c.origem, destino: c.destino,
        statusCiclo: c.status, paletes: 0, itens: [], ciclo: c,
        correcaoSemMaterialDisponivel: c.status === 'CONCLUIDA' && !/-E2$/.test(c.id || ''),
        motivo: 'Frota ' + c.frota + ' · motorista ' + (c.motorista || '—') +
          (c.status === 'CONCLUIDA'
            ? ' finalizou o ciclo às ' + horaHM(c.fimMs)
            : c.status === 'AGUARDANDO_ENTREGA2'
              ? ' aguarda a entrega 2' + (c.destino ? ' para ' + c.destino : '')
              : ' iniciou o ciclo às ' + horaHM(c.inicioMs) + (c.destino ? ' para ' + c.destino : '')) +
          ' sem lançamento do operador correspondente — casar com lançamento antecipado ou corrigir sem material para não perder a viagem.'
      };
    }
    function pendenciaViagem(v) {
      return {
        chave: 'viagem:' + v.id, tipo: 'lancamento_sem_ciclo',
        estado: 'AGUARDANDO_INICIO', cicloId: '', viagemId: v.id,
        frota: v.frota, motorista: v.motorista, turno: v.turno,
        dataRef: v.dataRef, horarioMs: v.horarioMs, inicioMs: null, fimMs: null,
        origem: '', destino: '', paletes: v.paletes, itens: v.itens, viagem: v,
        motivo: 'Frota ' + v.frota + ' · lançamento do operador às ' + horaHM(v.horarioMs) +
          ' para ' + (v.motorista || '—') + ' (' + v.paletes + ' paletes) aguardando início do ciclo pelo motorista.'
      };
    }
    function confirmacaoDaViagem(v) {
      return confirmacoesSemCiclo.find(function (c) {
        return String(c.viagemId) === String(v.id) &&
          (!c.frota || normFrota(c.frota) === v.frota) &&
          (!c.dataRef || c.dataRef === v.dataRef) &&
          (!c.turno || normTurn(c.turno) === v.turno);
      }) || null;
    }

    /* Pre-amarracao da dupla (2 entregas mesma saida): grupo do
       operador (ordem 1/2 no marcador) x par de ciclos do
       motorista (base + base-E2). Roda ANTES da deteccao de
       ambiguo: as duas viagens tem o mesmo horario, entao sem
       isto cada ciclo enxergaria dois lancamentos empatados.
       Identificacao do par: mesma frota, horario do lancamento
       dentro da janela do par e proximidade do inicio do ciclo
       base (primeiro nome do motorista desempata). Empate real
       entre dois pares/grupos NAO pre-amarra — cai na conferencia
       normal, que sinaliza ambiguo em vez de amarrar errado.
       Ciclo concluido vira par conferido; EM_CURSO/
       AGUARDANDO_ENTREGA2 vira aguardando com a viagem ja
       amarrada (nunca divergencia lancamento_sem_ciclo). */
    var ciclosPreAmarrados = new Set();
    var viagensPreAmarradas = new Set();
    var gruposDupla = new Map();
    viagensConferiveis.forEach(function (v) {
      if (!v.duasEntregas || v.duasEntregasConflito || v.correcao || v.cicloIdentidade) return;
      var g = gruposDupla.get(v.duasEntregas.grupo);
      if (!g) {
        g = { grupo: v.duasEntregas.grupo, porOrdem: {}, conflito: false };
        gruposDupla.set(g.grupo, g);
      }
      var ordem = v.duasEntregas.ordem;
      if (g.porOrdem[ordem] && g.porOrdem[ordem].id !== v.id) g.conflito = true;
      else g.porOrdem[ordem] = v;
    });
    var ciclosPorId = new Map();
    ciclosConcluidos.concat(ciclosEmCurso, ciclosAguardandoEntrega2)
      .forEach(function (c) {
        if (c.id && !ciclosPorId.has(c.id)) ciclosPorId.set(c.id, c);
      });
    var paresCiclosDupla = [];
    ciclosPorId.forEach(function (c) {
      if (/-E2$/.test(c.id)) {
        // E2 orfao (base fora do filtro): ainda amarra a ordem 2.
        var baseId = c.id.slice(0, -3);
        if (!ciclosPorId.has(baseId)) {
          paresCiclosDupla.push({ baseId: baseId, base: null, entrega2: c });
        }
        return;
      }
      var entrega2 = ciclosPorId.get(c.id + '-E2');
      if (entrega2) paresCiclosDupla.push({ baseId: c.id, base: c, entrega2: entrega2 });
    });
    // Correcao existente manda na conferencia (Eric 15/12,
    // Frota 17): config sintetico e apontamento [CICLO:id] ja
    // gravados amarram direto no ciclo, antes de vinculo/dupla/
    // janela. Sem isto, registro divergente/sem horario ou
    // consumido por outra regra mantinha a pendencia e o toque
    // em corrigir caia em "ja tem correcao gravada" sem fechar.
    // Material com marcador vence a sintetica do mesmo ciclo;
    // sintetica com lancamento normal casavel e suprimida para
    // o normal contar com paletes, sem dobrar viagem.
    var ciclosIdentidadePorId = new Map();
    ciclosFiltro.forEach(function (c) {
      if (c.id && !ciclosIdentidadePorId.has(c.id)) ciclosIdentidadePorId.set(c.id, c);
    });
    function resolverCicloIdentidade(v) {
      var exato = ciclosIdentidadePorId.get(v.cicloIdentidade);
      if (exato) return exato;
      // Alias semantico: mesmo fato com ID trocado por
      // replay/cache. So resolve se for unico e compativel;
      // correcao sintetica ainda respeita a janela do ciclo,
      // marcador de material ignora horario tardio.
      var candidatos = ciclosFiltro.filter(function (c) {
        if (c.apoio) return false;
        if (v.frota && c.frota !== v.frota) return false;
        if (v.motorista && c.motorista &&
            !motoristaCompativelVinculo(c.motorista, v.motorista)) return false;
        if (!v.foraFiltro) {
          if (v.turno && v.turno !== 'ALL' && c.turno !== v.turno) return false;
          if (v.dataRef && c.dataRef !== v.dataRef) return false;
        }
        if (v.correcao && v.horarioMs !== null) {
          var inicioAlias = c.inicioMs !== null ? c.inicioMs : c.fimMs;
          var fimAlias = c.fimMs !== null ? c.fimMs : c.inicioMs;
          if (inicioAlias === null || fimAlias === null) return false;
          if (v.horarioMs < inicioAlias - JANELA_ANTES ||
              v.horarioMs > fimAlias + JANELA_DEPOIS) return false;
        }
        return true;
      });
      return candidatos.length === 1 ? candidatos[0] : null;
    }
    function temLancamentoNormalParaCiclo(cicloIdent, excetoId) {
      return viagensConferiveis.some(function (v) {
        return v.id !== excetoId && !v.correcao && !v.cicloIdentidade &&
          !v.foraFiltro && v.frota === cicloIdent.frota &&
          v.turno === cicloIdent.turno && v.dataRef === cicloIdent.dataRef &&
          v.horarioMs !== null &&
          (!v.motorista || !cicloIdent.motorista ||
            motoristaCompativelVinculo(cicloIdent.motorista, v.motorista)) &&
          (cicloIdent.fimMs === null || v.horarioMs <= cicloIdent.fimMs + JANELA_DEPOIS);
      });
    }
    var identidadePorCiclo = new Map();
    viagensConferiveis.forEach(function (v) {
      if (!v.cicloIdentidade || v.cicloIdentidadeConflito) return;
      var cicloIdent = resolverCicloIdentidade(v);
      if (!cicloIdent || cicloIdent.apoio) {
        // Sintetica sem ciclo no filtro nao vira pendencia nova;
        // marcador fora do filtro pertence a outro recorte.
        if (v.correcao || v.foraFiltro) viagensPreAmarradas.add(v.id);
        return;
      }
      if (!identidadePorCiclo.has(cicloIdent.id)) {
        identidadePorCiclo.set(cicloIdent.id, { ciclo: cicloIdent, viagens: [] });
      }
      identidadePorCiclo.get(cicloIdent.id).viagens.push(v);
    });
    identidadePorCiclo.forEach(function (grupoIdent) {
      var cicloIdent = grupoIdent.ciclo;
      var ordenadas = grupoIdent.viagens.slice().sort(function (a, b) {
        return (a.correcao ? 1 : 0) - (b.correcao ? 1 : 0);
      });
      var escolhida = ordenadas[0];
      ordenadas.slice(1).forEach(function (v) {
        if (v.correcao) viagensPreAmarradas.add(v.id);
      });
      // Vinculo manual (casar antecipado) vence a correcao: a
      // lideranca escolheu o lancamento real, entao a sintetica
      // some e o vinculo amarra base (+E2 na dupla) sem dobrar.
      var vinculoDoCiclo = vinculosCicloLancamento.find(function (vin) {
        return vin.cicloId === cicloIdent.id;
      });
      var lancamentoVinculado = vinculoDoCiclo && viagensConferiveis.find(function (v) {
        return v.id === vinculoDoCiclo.viagemId && !v.correcao;
      });
      if (escolhida.correcao && lancamentoVinculado) {
        viagensPreAmarradas.add(escolhida.id);
        return;
      }
      if (escolhida.correcao && escolhida.correcaoDupla) {
        // Dupla corrigida x lancamento posterior: so suprime se o
        // lancamento amarra de verdade no par base+E2 (mesma
        // regua da dupla do motorista, com guarda de ciclo
        // interveniente). Lancamento bloqueado/ambiguo nao apaga
        // a correcao nem reabre a pendencia.
        var parDuplaCorr = paresCiclosDupla.find(function (par) {
          return par.baseId === cicloIdent.id;
        });
        var lancamentoAmarraDupla = parDuplaCorr && viagensConferiveis.some(function (v) {
          return v.id !== escolhida.id && !v.correcao && !v.cicloIdentidade &&
            amarrarDuplasMotorista([v], [parDuplaCorr], ciclosFiltro).has(v.id);
        });
        if (lancamentoAmarraDupla) {
          viagensPreAmarradas.add(escolhida.id);
          return;
        }
      } else if (escolhida.correcao && temLancamentoNormalParaCiclo(cicloIdent, escolhida.id)) {
        viagensPreAmarradas.add(escolhida.id);
        return;
      }
      if (!escolhida.frota) escolhida.frota = cicloIdent.frota;
      if (!escolhida.motorista) escolhida.motorista = cicloIdent.motorista;
      if (escolhida.horarioMs === null) {
        escolhida.horarioMs = cicloIdent.fimMs !== null ? cicloIdent.fimMs : cicloIdent.inicioMs;
      }
      viagensPreAmarradas.add(escolhida.id);
      // Correcao da dupla amarra base E entrega 2 na mesma
      // sintetica: as duas pendencias fecham e contam 2.
      var ciclosIdentidade = [cicloIdent];
      if (escolhida.correcaoDupla && !/-E2$/.test(cicloIdent.id)) {
        var entrega2Ident = ciclosPorId.get(cicloIdent.id + '-E2');
        if (entrega2Ident && !ciclosPreAmarrados.has(entrega2Ident.id)) {
          ciclosIdentidade.push(entrega2Ident);
        }
      }
      ciclosIdentidade.forEach(function (cicloAmarrado, idx) {
        ciclosPreAmarrados.add(cicloAmarrado.id);
        var duplaIdent = escolhida.correcaoDupla
          ? { grupo: cicloIdent.id, ordem: idx + 1, total: 2, semMaterial: true }
          : undefined;
        if (cicloAmarrado.status === 'CONCLUIDA') {
          pares.push({
            ciclo: cicloAmarrado, viagem: escolhida,
            distanciaMs: (escolhida.horarioMs !== null && cicloAmarrado.fimMs !== null)
              ? Math.abs(escolhida.horarioMs - cicloAmarrado.fimMs) : 0,
            confianca: 'alta', correcaoExistente: true, dupla: duplaIdent
          });
        } else {
          aguardando.push({
            tipo: cicloAmarrado.status === 'AGUARDANDO_ENTREGA2'
              ? 'viagem_ciclo_aguardando_entrega2' : 'viagem_ciclo_em_curso',
            viagem: escolhida, ciclo: cicloAmarrado,
            correcaoExistente: true, dupla: duplaIdent
          });
        }
      });
    });
    // Vinculo manual ciclo x lancamento antecipado (Eric 15/12):
    // a lideranca casa a correcao com o lancamento que o operador
    // ja fez. Nao cria apontamento: viagem/paletes/material ja
    // contam uma vez pelo lancamento; aqui so fecha a conferencia.
    // Vinculo invalido/divergente e ignorado (volta a pendencia),
    // nunca amarra por chute.
    vinculosCicloLancamento.forEach(function (vinculo) {
      var cicloVinculo = ciclosPorId.get(vinculo.cicloId);
      var viagemVinculo = viagensConferiveis.find(function (v) { return v.id === vinculo.viagemId; });
      if (!cicloVinculo || !viagemVinculo || cicloVinculo.apoio ||
          /-E2$/.test(cicloVinculo.id) ||
          viagemVinculo.correcao || viagemVinculo.duasEntregas ||
          viagemVinculo.cicloMarcador || viagemVinculo.cicloIdentidade ||
          ciclosPreAmarrados.has(cicloVinculo.id) ||
          viagensPreAmarradas.has(viagemVinculo.id) ||
          cicloVinculo.frota !== viagemVinculo.frota ||
          cicloVinculo.turno !== viagemVinculo.turno ||
          cicloVinculo.dataRef !== viagemVinculo.dataRef ||
          !motoristaCompativelVinculo(cicloVinculo.motorista, viagemVinculo.motorista) ||
          (vinculo.frota && normFrota(vinculo.frota) !== cicloVinculo.frota) ||
          (vinculo.turno && normTurn(vinculo.turno) !== cicloVinculo.turno) ||
          (vinculo.dataRef && vinculo.dataRef !== cicloVinculo.dataRef)) return;
      viagensPreAmarradas.add(viagemVinculo.id);
      // Casar antecipado na dupla amarra base+E2 no mesmo
      // lancamento: conta 2 com paletes uma vez, sem correcao.
      var ciclosVinculo = [cicloVinculo];
      var entrega2Vinculo = ciclosPorId.get(cicloVinculo.id + '-E2');
      if (entrega2Vinculo && !ciclosPreAmarrados.has(entrega2Vinculo.id)) {
        ciclosVinculo.push(entrega2Vinculo);
      }
      ciclosVinculo.forEach(function (cicloAmarrado, idx) {
        ciclosPreAmarrados.add(cicloAmarrado.id);
        var duplaVinculo = ciclosVinculo.length > 1
          ? { grupo: cicloVinculo.id, ordem: idx + 1, total: 2, motorista: true }
          : undefined;
        if (cicloAmarrado.status === 'CONCLUIDA') {
          pares.push({
            ciclo: cicloAmarrado, viagem: viagemVinculo,
            distanciaMs: Math.abs(viagemVinculo.horarioMs - cicloAmarrado.fimMs),
            confianca: 'alta', vinculoAntecipado: vinculo, dupla: duplaVinculo
          });
        } else {
          aguardando.push({
            tipo: cicloAmarrado.status === 'AGUARDANDO_ENTREGA2'
              ? 'viagem_ciclo_aguardando_entrega2' : 'viagem_ciclo_em_curso',
            viagem: viagemVinculo, ciclo: cicloAmarrado,
            vinculoAntecipado: vinculo, dupla: duplaVinculo
          });
        }
      });
    });
    // Dupla confirmada pelo motorista: um lancamento normal unico
    // amarra no par base+E2. As duas entregas conferem/aguardam
    // sobre a mesma viagem do operador, sem marcador nem etapa do
    // operador e sem falso pendente do ciclo E2.
    var duplasMotorista = amarrarDuplasMotorista(
      viagensConferiveis.filter(function (v) { return !viagensPreAmarradas.has(v.id); }),
      paresCiclosDupla, ciclosFiltro);
    duplasMotorista.forEach(function (lig) {
      viagensPreAmarradas.add(lig.viagem.id);
      [lig.par.base, lig.par.entrega2].forEach(function (ciclo, idx) {
        ciclosPreAmarrados.add(ciclo.id);
        var dupla = { grupo: lig.par.baseId, ordem: idx + 1, total: 2, motorista: true };
        if (ciclo.status === 'CONCLUIDA') {
          pares.push({
            ciclo: ciclo, viagem: lig.viagem,
            distanciaMs: Math.abs(lig.viagem.horarioMs - ciclo.fimMs),
            confianca: (ciclo.motorista && lig.viagem.motorista &&
              normNomeChave(ciclo.motorista) === normNomeChave(lig.viagem.motorista))
              ? 'alta' : 'media',
            dupla: dupla
          });
        } else {
          aguardando.push({
            tipo: ciclo.status === 'AGUARDANDO_ENTREGA2'
              ? 'viagem_ciclo_aguardando_entrega2' : 'viagem_ciclo_em_curso',
            viagem: lig.viagem, ciclo: ciclo, dupla: dupla
          });
        }
      });
    });
    function confirmacaoDuplaDoGrupo(g) {
      var ref = g.porOrdem[1] || g.porOrdem[2];
      return confirmacoesDuplaSemCiclo.find(function (c) {
        return c.grupo === g.grupo &&
          (!c.frota || normFrota(c.frota) === ref.frota) &&
          (!c.dataRef || c.dataRef === ref.dataRef) &&
          (!c.turno || normTurn(c.turno) === ref.turno);
      }) || null;
    }
    // Dupla so do operador (motorista nao marcou 2 entregas): nao
    // existe ciclo E2. Sem tratamento, os dois lancamentos no mesmo
    // horario caiam em ambiguo sem acao. A fila gera pendencia
    // propria para Lideranca/Suporte/Admin confirmar a dupla sem
    // ciclo E2; confirmada, ordem 1 amarra no ciclo base e ordem 2
    // fecha como confirmada sem ciclo (contagem segue 2 pelo
    // lancamento do operador, sem inventar ciclo/tempos).
    gruposDupla.forEach(function (g) {
      if (g.conflito || !g.porOrdem[1] || !g.porOrdem[2]) return;
      var temE2 = paresCiclosDupla.some(function (par) {
        return [g.porOrdem[1], g.porOrdem[2]].some(function (v) {
          return v.frota === par.entrega2.frota &&
            v.horarioMs >= (par.base ? par.base.inicioMs : par.entrega2.inicioMs) - JANELA_ANTES &&
            v.horarioMs <= Math.max(par.base ? par.base.fimMs : -Infinity, par.entrega2.fimMs) + JANELA_DEPOIS;
        });
      });
      if (temE2) return;
      var ref = g.porOrdem[1];
      var candidatosBase = ciclosConcluidos.concat(ciclosEmCurso).filter(function (c) {
        if (c.frota !== ref.frota || c.inicioMs === null) return false;
        if (ref.horarioMs < c.inicioMs - JANELA_ANTES ||
            ref.horarioMs > c.fimMs + JANELA_DEPOIS) return false;
        return !ref.motorista || !c.motorista ||
          primeiroNome(ref.motorista) === primeiroNome(c.motorista);
      });
      var confirmacaoDupla = confirmacaoDuplaDoGrupo(g);
      if (confirmacaoDupla) {
        viagensPreAmarradas.add(g.porOrdem[2].id);
        confirmadasSemCiclo.push({
          viagem: g.porOrdem[2], confirmacao: confirmacaoDupla,
          dupla: { grupo: g.grupo, ordem: 2, total: 2 }
        });
        if (candidatosBase.length === 1) {
          var cicloBase = candidatosBase[0];
          viagensPreAmarradas.add(g.porOrdem[1].id);
          ciclosPreAmarrados.add(cicloBase.id);
          if (cicloBase.status === 'CONCLUIDA') {
            pares.push({
              ciclo: cicloBase, viagem: g.porOrdem[1],
              distanciaMs: Math.abs(ref.horarioMs - cicloBase.fimMs),
              confianca: 'media', dupla: { grupo: g.grupo, ordem: 1, total: 2 }
            });
          } else {
            aguardando.push({
              tipo: 'viagem_ciclo_em_curso', viagem: g.porOrdem[1], ciclo: cicloBase,
              dupla: { grupo: g.grupo, ordem: 1, total: 2 }
            });
          }
        } else if (!candidatosBase.length) {
          viagensPreAmarradas.add(g.porOrdem[1].id);
          confirmadasSemCiclo.push({
            viagem: g.porOrdem[1], confirmacao: confirmacaoDupla,
            dupla: { grupo: g.grupo, ordem: 1, total: 2 }
          });
        }
        return;
      }
      if (candidatosBase.length > 1) return; // empate real: conferencia normal sinaliza
      var base = candidatosBase[0] || null;
      viagensPreAmarradas.add(g.porOrdem[1].id);
      viagensPreAmarradas.add(g.porOrdem[2].id);
      if (base) ciclosPreAmarrados.add(base.id);
      if (base && base.status === 'EM_CURSO' &&
          agoraMs < base.inicioMs + toleranciaEmCursoMs) {
        aguardando.push({
          tipo: 'dupla_aguardando_confirmacao', viagem: g.porOrdem[2], ciclo: base,
          dupla: { grupo: g.grupo, ordem: 2, total: 2 }
        });
        return;
      }
      pendencias.push({
        chave: 'dupla:' + g.grupo, tipo: 'dupla_sem_ciclo',
        estado: 'AGUARDANDO_CONFIRMACAO_DUPLA',
        cicloId: base ? base.id : '', viagemId: g.porOrdem[2].id,
        viagemIds: [g.porOrdem[1].id, g.porOrdem[2].id], grupoDupla: g.grupo,
        frota: ref.frota, motorista: ref.motorista, turno: ref.turno,
        dataRef: ref.dataRef, horarioMs: ref.horarioMs,
        inicioMs: base ? base.inicioMs : null, fimMs: base ? base.fimMs : null,
        origem: base ? base.origem : '', destino: base ? base.destino : '',
        statusCiclo: base ? base.status : '', paletes: g.porOrdem[1].paletes + g.porOrdem[2].paletes,
        itens: g.porOrdem[1].itens.concat(g.porOrdem[2].itens),
        viagem: g.porOrdem[2], ciclo: base,
        motivo: 'Frota ' + ref.frota + ' · operador lançou 2 entregas às ' + horaHM(ref.horarioMs) +
          ' para ' + (ref.motorista || '—') + ', mas o motorista não marcou a entrega 2' +
          (base ? ' (só existe o ciclo da entrega 1)' : ' (sem ciclo correspondente)') +
          ' — Liderança, Suporte ou Admin Geral confirma a dupla sem ciclo E2 para fechar a fila.'
      });
    });

    var ligacoesDupla = [];
    gruposDupla.forEach(function (g) {
      if (g.conflito) return;
      paresCiclosDupla.forEach(function (par) {
        var refInicio = par.base ? par.base.inicioMs : par.entrega2.inicioMs;
        var refFim = Math.max(
          par.base && par.base.fimMs !== null ? par.base.fimMs : -Infinity,
          par.entrega2.fimMs !== null ? par.entrega2.fimMs : -Infinity);
        if (refFim === -Infinity) refFim = refInicio;
        if (refInicio === null) refInicio = refFim;
        if (refInicio === null || refFim === null) return;
        var ligacoes = [];
        var distancia = 0;
        var motoristaDivergente = false;
        var incompativel = false;
        [1, 2].forEach(function (ordem) {
          var v = g.porOrdem[ordem];
          if (!v) return;
          var c = ordem === 1 ? par.base : par.entrega2;
          if (!c) return; // ordem sem ciclo neste par (E2 orfao)
          if (v.frota !== c.frota ||
              v.horarioMs < refInicio - JANELA_ANTES ||
              v.horarioMs > refFim + JANELA_DEPOIS) {
            incompativel = true;
            return;
          }
          distancia += Math.abs(v.horarioMs - refInicio);
          if (v.motorista && c.motorista &&
              primeiroNome(v.motorista) !== primeiroNome(c.motorista)) {
            motoristaDivergente = true;
          }
          ligacoes.push({ viagem: v, ciclo: c, ordem: ordem });
        });
        if (incompativel || !ligacoes.length) return;
        ligacoesDupla.push({
          grupo: g.grupo, par: par, ligacoes: ligacoes,
          distanciaMs: distancia, divergente: motoristaDivergente ? 1 : 0
        });
      });
    });
    // Empate de verdade (mesmo tier de motorista, distancia a
    // menos de EMPATE) bloqueia o grupo/par inteiro: sem chute.
    var gruposDuplaBloqueados = new Set();
    var paresDuplaBloqueados = new Set();
    [['grupo', gruposDuplaBloqueados], ['par', paresDuplaBloqueados]]
      .forEach(function (cfg) {
        var porChave = new Map();
        ligacoesDupla.forEach(function (l) {
          var chave = cfg[0] === 'grupo' ? l.grupo : l.par.baseId;
          if (!porChave.has(chave)) porChave.set(chave, []);
          porChave.get(chave).push(l);
        });
        porChave.forEach(function (lista, chave) {
          lista.sort(function (a, b) {
            return a.divergente - b.divergente || a.distanciaMs - b.distanciaMs;
          });
          if (lista.length >= 2 && lista[0].divergente === lista[1].divergente &&
              lista[1].distanciaMs - lista[0].distanciaMs < EMPATE) {
            cfg[1].add(chave);
          }
        });
      });
    ligacoesDupla.sort(function (a, b) {
      return a.divergente - b.divergente || a.distanciaMs - b.distanciaMs;
    });
    var gruposDuplaUsados = new Set();
    var paresDuplaUsados = new Set();
    ligacoesDupla.forEach(function (l) {
      if (gruposDuplaBloqueados.has(l.grupo) || gruposDuplaUsados.has(l.grupo) ||
          paresDuplaBloqueados.has(l.par.baseId) || paresDuplaUsados.has(l.par.baseId)) return;
      gruposDuplaUsados.add(l.grupo);
      paresDuplaUsados.add(l.par.baseId);
      l.ligacoes.forEach(function (lig) {
        viagensPreAmarradas.add(lig.viagem.id);
        ciclosPreAmarrados.add(lig.ciclo.id);
        var dupla = { grupo: l.grupo, ordem: lig.ordem, total: 2 };
        if (lig.ciclo.status === 'CONCLUIDA') {
          pares.push({
            ciclo: lig.ciclo, viagem: lig.viagem,
            distanciaMs: Math.abs(lig.viagem.horarioMs - lig.ciclo.fimMs),
            confianca: (lig.ciclo.motorista && lig.viagem.motorista &&
              normNomeChave(lig.ciclo.motorista) === normNomeChave(lig.viagem.motorista))
              ? 'alta' : 'media',
            dupla: dupla
          });
        } else {
          aguardando.push({
            tipo: lig.ciclo.status === 'AGUARDANDO_ENTREGA2'
              ? 'viagem_ciclo_aguardando_entrega2' : 'viagem_ciclo_em_curso',
            viagem: lig.viagem, ciclo: lig.ciclo, dupla: dupla
          });
        }
      });
    });

    // Marcador [CICLO:id] amarra direto no ciclo corrigido, mesmo
    // se edicao posterior mexeu em horario/frota: e a identidade da
    // correcao, nao chute por janela.
    viagensConferiveis.forEach(function (v) {
      if (!v.cicloMarcador || viagensPreAmarradas.has(v.id)) return;
      var cicloMarcado = ciclosPorId.get(v.cicloMarcador);
      if (!cicloMarcado || ciclosPreAmarrados.has(cicloMarcado.id)) return;
      viagensPreAmarradas.add(v.id);
      ciclosPreAmarrados.add(cicloMarcado.id);
      if (cicloMarcado.status === 'CONCLUIDA') {
        pares.push({
          ciclo: cicloMarcado, viagem: v,
          distanciaMs: Math.abs(v.horarioMs - cicloMarcado.fimMs), confianca: 'alta'
        });
      } else {
        aguardando.push({ tipo: 'viagem_ciclo_em_curso', viagem: v, ciclo: cicloMarcado });
      }
    });

    // Candidatos por ciclo + detecção de empate ambíguo.
    var viagensReservadas = new Set();
    var ciclosAmarrar = [];
    ciclosConcluidos.forEach(function (c) {
      if (ciclosPreAmarrados.has(c.id)) return;
      // Lancamento antecipado espera a saida do motorista (Eric
      // 15/12): mesmo turno/data/frota e motorista compativel casa
      // mesmo lancado bem antes do inicio do ciclo. Lancamento
      // depois do fim +60 min nao casa; homonimo divergente nunca
      // casa sozinho (pendencia + escolha manual, sem credito errado).
      var candidatos = viagensConferiveis.filter(function (v) {
        return !viagensPreAmarradas.has(v.id) && !v.cicloIdentidade &&
          v.frota === c.frota &&
          v.turno === c.turno && v.dataRef === c.dataRef &&
          (!v.motorista || !c.motorista || motoristaCompativelVinculo(c.motorista, v.motorista)) &&
          v.horarioMs <= c.fimMs + JANELA_DEPOIS;
      }).map(function (v) {
        var refInicio = c.inicioMs !== null ? c.inicioMs : c.fimMs;
        return { viagem: v, distanciaMs: v.horarioMs < refInicio
          ? refInicio - v.horarioMs : Math.abs(v.horarioMs - c.fimMs) };
      }).sort(function (a, b) { return a.distanciaMs - b.distanciaMs; });
      if (candidatos.length >= 2 &&
          candidatos[1].distanciaMs - candidatos[0].distanciaMs < EMPATE) {
        candidatos.slice(0, 2).forEach(function (cand) { viagensReservadas.add(cand.viagem.id); });
        pendencias.push(Object.assign(pendenciaCiclo(c, 'AMBIGUO'), {
          tipo: 'ambiguo',
          candidatos: candidatos.slice(0, 2).map(function (cand) { return cand.viagem; })
        }));
        divergencias.push({
          tipo: 'ambiguo', ciclo: c,
          candidatos: candidatos.slice(0, 2).map(function (cand) { return cand.viagem; }),
          motivo: 'Frota ' + c.frota + ' · ciclo do motorista ' + (c.motorista || '—') +
            ' finalizado às ' + horaHM(c.fimMs) + ' tem dois lançamentos do operador ' +
            'quase no mesmo horário (' + horaHM(candidatos[0].viagem.horarioMs) + ' e ' +
            horaHM(candidatos[1].viagem.horarioMs) + ') — conferir qual é o par.'
        });
        return;
      }
      ciclosAmarrar.push({ ciclo: c, candidatos: candidatos });
    });

    // Amarração 1x1 gulosa global, menor distância primeiro.
    var paresCandidatos = [];
    ciclosAmarrar.forEach(function (item) {
      item.candidatos.forEach(function (cand) {
        if (!viagensReservadas.has(cand.viagem.id)) {
          paresCandidatos.push({ ciclo: item.ciclo, viagem: cand.viagem, distanciaMs: cand.distanciaMs });
        }
      });
    });
    paresCandidatos.sort(function (a, b) { return a.distanciaMs - b.distanciaMs; });
    var ciclosUsados = new Set();
    var viagensUsadas = new Set(viagensReservadas);
    paresCandidatos.forEach(function (p) {
      if (ciclosUsados.has(p.ciclo.id) || viagensUsadas.has(p.viagem.id)) return;
      ciclosUsados.add(p.ciclo.id);
      viagensUsadas.add(p.viagem.id);
      pares.push({
        ciclo: p.ciclo, viagem: p.viagem, distanciaMs: p.distanciaMs,
        confianca: (p.ciclo.motorista && p.viagem.motorista &&
          normNomeChave(p.ciclo.motorista) === normNomeChave(p.viagem.motorista)) ? 'alta' : 'media'
      });
    });

    ciclosAmarrar.forEach(function (item) {
      var c = item.ciclo;
      if (ciclosUsados.has(c.id)) return;
      pendencias.push(pendenciaCiclo(c));
      divergencias.push({
        tipo: 'ciclo_sem_lancamento', ciclo: c,
        motivo: 'Frota ' + c.frota + ' · motorista ' + (c.motorista || '—') +
          ' finalizou o ciclo às ' + horaHM(c.fimMs) +
          ' sem lançamento do operador correspondente — viagem pode estar faltando.'
      });
    });

    // Um ciclo em curso segura NO MAXIMO um lancamento (o mais
    // proximo do inicio, motorista compativel): sem isso, um ciclo
    // qualquer da mesma frota escondia lancamento sem ciclo e o
    // motorista nunca era alertado para iniciar.
    var viagensSeguradasEmCurso = new Map();
    var ciclosSegurando = new Set();
    var candidatosEmCurso = [];
    viagensConferiveis.forEach(function (v) {
      if (viagensUsadas.has(v.id) || viagensPreAmarradas.has(v.id) ||
          v.correcao || v.cicloIdentidade) return;
      ciclosEmCurso.concat(ciclosAguardandoEntrega2).forEach(function (c) {
        if (ciclosPreAmarrados.has(c.id) || c.frota !== v.frota || c.inicioMs === null) return;
        if (v.turno !== c.turno || v.dataRef !== c.dataRef) return;
        // Antecipado: lancamento anterior ao inicio fica aguardando
        // e casa quando o motorista inicia/sai, sem tirar a viagem.
        if (v.motorista && c.motorista && !motoristaCompativelVinculo(c.motorista, v.motorista)) return;
        candidatosEmCurso.push({ viagem: v, ciclo: c, distanciaMs: Math.abs(v.horarioMs - c.inicioMs) });
      });
    });
    candidatosEmCurso.sort(function (a, b) { return a.distanciaMs - b.distanciaMs; });
    candidatosEmCurso.forEach(function (cand) {
      if (viagensSeguradasEmCurso.has(cand.viagem.id) || ciclosSegurando.has(cand.ciclo.id)) return;
      viagensSeguradasEmCurso.set(cand.viagem.id, cand.ciclo);
      ciclosSegurando.add(cand.ciclo.id);
    });

    viagensConferiveis.forEach(function (v) {
      if (viagensUsadas.has(v.id) || viagensPreAmarradas.has(v.id)) return;
      if (v.correcao) return;
      var confirmacao = confirmacaoDaViagem(v);
      if (confirmacao) {
        confirmadasSemCiclo.push({ viagem: v, confirmacao: confirmacao });
        return;
      }
      var cicloSegurando = viagensSeguradasEmCurso.get(v.id);
      if (cicloSegurando) {
        aguardando.push({ tipo: 'viagem_ciclo_em_curso', viagem: v, ciclo: cicloSegurando });
        return;
      }
      pendencias.push(pendenciaViagem(v));
      var resumoItens = v.itens.map(function (i) {
        return [rotuloLote(i.modelo, i.lote), i.componente].filter(Boolean).join(' ');
      }).filter(Boolean).join('; ');
      divergencias.push({
        tipo: 'lancamento_sem_ciclo', viagem: v,
        motivo: 'Frota ' + v.frota + ' · lançamento do operador às ' + horaHM(v.horarioMs) +
          ' (' + v.paletes + ' paletes' + (resumoItens ? ' · ' + resumoItens : '') +
          ') sem ciclo do motorista correspondente — conferir duplicidade ou frota.'
      });
    });

    // Ciclo em curso/entrega 2 aguardando sem lancamento que o
    // segure: alerta em tempo real para o operador lancar (antes
    // so aparecia depois de concluir, quando ja podia ter perdido).
    // Apoio nao entra (nasce conferido); dupla pre-amarrada nao
    // entra; carga herdada da passagem automatica nao cria ciclo
    // novo para o proximo motorista, entao nao gera falso alerta.
    ciclosEmCurso.concat(ciclosAguardandoEntrega2).forEach(function (c) {
      if (ciclosPreAmarrados.has(c.id) || ciclosSegurando.has(c.id)) return;
      if (c.status === 'EM_CURSO' && c.inicioMs !== null &&
          agoraMs < c.inicioMs + toleranciaEmCursoMs) {
        aguardando.push({ tipo: 'ciclo_em_curso_aguardando_lancamento', ciclo: c });
        return;
      }
      pendencias.push(pendenciaCiclo(c));
    });
    // Dupla sem lancamento (Eric 15/12, Sidnei): base+E2
    // concluidos sem lancamento viram UMA pendencia com botao
    // "Corrigir dupla sem material" (conta 2, 0 paletes). Antes
    // eram 2 pendencias e corrigir a base contava so +1, com a
    // E2 sem correcao disponivel. Base concluida com E2 ainda em
    // curso nao corrige parcial: aguarda a entrega 2 concluir.
    // Correcao simples ja gravada na base + E2 pendente vira a
    // mesma pendencia de dupla (upgrade da correcao existente).
    var pendPorCiclo = new Map();
    pendencias.forEach(function (pend) {
      if (pend.tipo === 'ciclo_sem_lancamento' && pend.cicloId) {
        pendPorCiclo.set(pend.cicloId, pend);
      }
    });
    var pendenciasRemoverDupla = new Set();
    pendencias.forEach(function (pend) {
      if (pend.tipo !== 'ciclo_sem_lancamento' || !pend.cicloId) return;
      if (/-E2$/.test(pend.cicloId)) {
        var baseIdE2 = pend.cicloId.slice(0, -3);
        var parBaseCorr = pares.find(function (par) {
          return par.ciclo && par.ciclo.id === baseIdE2 &&
            par.viagem && par.viagem.correcao && !par.viagem.correcaoDupla;
        });
        if (parBaseCorr && pend.statusCiclo === 'CONCLUIDA' &&
            !pendPorCiclo.has(baseIdE2) &&
            parBaseCorr.ciclo.frota === pend.frota &&
            motoristaCompativelVinculo(parBaseCorr.ciclo.motorista, pend.motorista)) {
          pend.ciclo2Id = pend.cicloId;
          pend.cicloId = baseIdE2;
          pend.duplaSemMaterialDisponivel = true;
          pend.correcaoSemMaterialDisponivel = false;
          pend.motivo = 'Frota ' + pend.frota + ' · motorista ' + (pend.motorista || '—') +
            ' fez 2 entregas na mesma saída sem lançamento do operador — a entrega 1 já foi corrigida sem material; corrigir a dupla sem material conta as 2 viagens, 0 paletes, sem mexer no estoque.';
        }
        return;
      }
      var pendE2 = pendPorCiclo.get(pend.cicloId + '-E2');
      var cicloE2 = ciclosPorId.get(pend.cicloId + '-E2');
      if (pendE2 && pend.statusCiclo === 'CONCLUIDA' &&
          pendE2.statusCiclo === 'CONCLUIDA' &&
          pendE2.frota === pend.frota &&
          motoristaCompativelVinculo(pend.motorista, pendE2.motorista)) {
        pend.ciclo2Id = pendE2.cicloId;
        pend.duplaSemMaterialDisponivel = true;
        pend.correcaoSemMaterialDisponivel = false;
        pend.fimMs = pendE2.fimMs;
        pend.motivo = 'Frota ' + pend.frota + ' · motorista ' + (pend.motorista || '—') +
          ' fez 2 entregas na mesma saída (entrega 1 às ' + horaHM(pend.ciclo.fimMs) +
          ', entrega 2 às ' + horaHM(pendE2.fimMs) + ') sem lançamento do operador' +
          ' — casar com lançamento antecipado ou corrigir a dupla sem material' +
          ' (conta 2 viagens, 0 paletes, sem mexer no estoque) para não perder as viagens.';
        pendenciasRemoverDupla.add(pendE2);
      } else if (cicloE2 && cicloE2.status !== 'CONCLUIDA' &&
                 !ciclosPreAmarrados.has(cicloE2.id)) {
        pend.correcaoSemMaterialDisponivel = false;
        pend.aguardandoDuplaConcluir = true;
      }
    });
    if (pendenciasRemoverDupla.size) {
      pendencias = pendencias.filter(function (pend) {
        return !pendenciasRemoverDupla.has(pend);
      });
      divergencias = divergencias.filter(function (div) {
        return !(div.tipo === 'ciclo_sem_lancamento' && div.ciclo &&
          pendenciasRemoverDupla.has(pendPorCiclo.get(div.ciclo.id)));
      });
    }
    // Candidatos a casar com lancamento antecipado: os dois lados
    // ja estao pendentes (nao conferiram na janela normal, ex.:
    // operador lancou bem antes e o motorista demorou a iniciar).
    // Mesmo turno/data/frota e motorista compativel; lancamento
    // depois do fim do ciclo (+60 min) nao e antecipado. A escolha
    // e manual da lideranca com horario/material na tela — com
    // mais de um candidato, nenhum e escolhido automaticamente.
    function candidatoVinculo(cicloPend, viagemPend) {
      if (!cicloPend || !viagemPend || cicloPend.apoio ||
          /-E2$/.test(cicloPend.id || '')) return false;
      var v = viagemPend.viagem || viagemPend;
      if (!v || v.correcao || v.duasEntregas || v.cicloMarcador || v.cicloIdentidade) return false;
      // Dupla: o limite e o fim da entrega 2; casar amarra o par.
      var cicloE2Cand = ciclosPorId.get((cicloPend.id || '') + '-E2');
      var limiteMs = Math.max(
        cicloPend.fimMs !== null && cicloPend.fimMs !== undefined
          ? cicloPend.fimMs : (cicloPend.inicioMs || -Infinity),
        cicloE2Cand && cicloE2Cand.fimMs !== null && cicloE2Cand.fimMs !== undefined
          ? cicloE2Cand.fimMs : -Infinity);
      if (limiteMs === -Infinity) limiteMs = cicloPend.inicioMs;
      return cicloPend.frota === v.frota && cicloPend.turno === v.turno &&
        cicloPend.dataRef === v.dataRef &&
        motoristaCompativelVinculo(cicloPend.motorista, v.motorista) &&
        limiteMs !== null && limiteMs !== undefined &&
        v.horarioMs <= limiteMs + JANELA_DEPOIS;
    }
    var lancamentosPendentes = pendencias.filter(function (p) {
      return p.tipo === 'lancamento_sem_ciclo';
    });
    pendencias.forEach(function (pend) {
      if ((pend.tipo === 'ciclo_sem_lancamento' || pend.tipo === 'ambiguo') && pend.ciclo) {
        var candidatos = lancamentosPendentes
          .filter(function (lp) { return candidatoVinculo(pend.ciclo, lp); })
          .map(function (lp) { return lp.viagem; });
        (pend.candidatos || []).forEach(function (v) {
          if (candidatoVinculo(pend.ciclo, v) &&
              !candidatos.some(function (c) { return c.id === v.id; })) candidatos.push(v);
        });
        candidatos.sort(function (a, b) {
          return Math.abs(a.horarioMs - (pend.inicioMs || pend.horarioMs || 0)) -
            Math.abs(b.horarioMs - (pend.inicioMs || pend.horarioMs || 0));
        });
        pend.candidatosAntecipados = candidatos;
        if (candidatos.length) {
          pend.motivo += ' Há lançamento antecipado compatível do operador — casar com ele sem lançar material de novo.';
        }
      }
      if (pend.tipo === 'lancamento_sem_ciclo') {
        pend.candidatosCiclos = pendencias
          .filter(function (cp) {
            return (cp.tipo === 'ciclo_sem_lancamento' || cp.tipo === 'ambiguo') &&
              cp.ciclo && candidatoVinculo(cp.ciclo, pend);
          })
          .map(function (cp) { return cp.ciclo; });
        // Lancamento tardio apos correcao da dupla: a lideranca
        // pode casar manualmente (vinculo vence a correcao, sem
        // dobrar). Sem isto, confirmar execucao sem ciclo do
        // lancamento somaria +1 sobre as 2 ja corrigidas.
        pares.forEach(function (par) {
          if (!par.ciclo || !par.viagem || !par.viagem.correcaoDupla ||
              /-E2$/.test(par.ciclo.id)) return;
          var vPend = pend.viagem;
          if (!vPend || vPend.correcao || vPend.duasEntregas ||
              vPend.cicloMarcador || vPend.cicloIdentidade) return;
          if (par.ciclo.frota !== vPend.frota ||
              par.ciclo.turno !== vPend.turno ||
              par.ciclo.dataRef !== vPend.dataRef ||
              !motoristaCompativelVinculo(par.ciclo.motorista, vPend.motorista) ||
              par.ciclo.inicioMs === null ||
              vPend.horarioMs < par.ciclo.inicioMs - JANELA_ANTES) return;
          if (!pend.candidatosCiclos.some(function (c) { return c.id === par.ciclo.id; })) {
            pend.candidatosCiclos.push(par.ciclo);
          }
          // Confirmar execucao sem ciclo deste lancamento somaria
          // +1 sobre as 2 da correcao: UI esconde esse botao e
          // deixa so o casar (vinculo vence a correcao).
          pend.correcaoDuplaParaCasar = true;
        });
      }
    });
    var pendenciasVistas = new Set();
    pendencias = pendencias.filter(function (pend) {
      var chave = pend.tipo === 'ciclo_sem_lancamento'
        ? [pend.tipo, pend.frota, normNomeChave(pend.motorista), pend.turno,
           pend.dataRef, pend.statusCiclo, pend.inicioMs, pend.fimMs,
           normNomeChave(pend.origem), normNomeChave(pend.destino)].join('|')
        : pend.chave;
      if (pendenciasVistas.has(chave)) return false;
      pendenciasVistas.add(chave);
      return true;
    });
    pendencias.sort(function (a, b) { return (a.horarioMs || 0) - (b.horarioMs || 0); });

    divergencias.sort(function (a, b) {
      var ta = a.ciclo ? a.ciclo.fimMs : a.viagem.horarioMs;
      var tb = b.ciclo ? b.ciclo.fimMs : b.viagem.horarioMs;
      return (ta || 0) - (tb || 0);
    });

    return {
      pares: pares,
      divergencias: divergencias,
      pendencias: pendencias,
      confirmadasSemCiclo: confirmadasSemCiclo,
      aguardando: aguardando,
      semDados: semDados,
      apoioConferidos: apoioConferidos,
      apoioCiclos: apoioCiclos,
      resumo: {
        viagensOperador: viagens.filter(function (v) {
          return !v.foraFiltro || viagensPreAmarradas.has(v.id);
        }).length,
        ciclosConcluidos: ciclosConcluidos.length,
        conferidos: pares.length,
        apoioConferidos: apoioConferidos,
        divergencias: divergencias.length,
        pendencias: pendencias.length,
        confirmadasSemCiclo: confirmadasSemCiclo.length,
        aguardando: aguardando.length,
        semDados: semDados.length
      }
    };
  }

  /* Regra final simplificada (Eric 15/12 18:39): viagem normal
     conta somente pelo lancamento do operador, no total e para o
     motorista nomeado, sem esperar ciclo/conferencia/correcao.
     Motorista normal fornece apenas tempos/lead time do ciclo.
     Apoio concluido conta 1 pelo motorista. Dupla do motorista
     (base+E2) conta 2 pelo motorista: com lancamento-base do
     operador, paletes uma vez; sem lancamento, 0 paletes.
     Correcoes historicas sao preservadas sem dobrar. Mesma base:
     KPI/semaforo do Cockpit, ritmo, motorista e PNG. */
  /* Link de identidade do motorista (Eric 14/12 18:07): o nome
     exibido vem da disponibilidade/registro nas Frotas, nao do
     lancamento do operador. O operador lanca o primeiro nome
     (cadastro); esse primeiro nome, normalizado sem acento/caixa,
     casa com o primeiro nome do motorista registrado/disponivel
     nas Frotas no turno, e viagens/paletes sao creditados ao nome
     completo do registro. O universo de nomes completos inclui
     tambem os presentes nos proprios registros (correcoes/apoio/
     ciclos), para nao duplicar linha quando o motorista nao veio
     no registro filtrado das Frotas. Homonimos (mesmo primeiro nome no
     turno): desempate pela frota do lancamento; se ainda ambiguo,
     mantem o nome lancado e sinaliza — nunca credita errado.
     Sem match: mantem o nome lancado. */
  function normNomeChave(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().toUpperCase().replace(/\s+/g, ' ');
  }
  function primeiroNome(value) {
    var chave = normNomeChave(value);
    return chave ? chave.split(' ')[0] : '';
  }
  // Mesma pessoa grafada com/sem acento ('JOÃO SILVA' x
  // 'JOAO SILVA') é UM candidato, não homônimo: a identidade é a
  // chave sem acento/espaço duplo; a exibição prefere a grafia
  // acentuada quando ela aparece.
  function nomePreferido(atual, novo) {
    var a = normNome(atual);
    var b = normNome(novo);
    if (!a) return b;
    if (!b || normNomeChave(a) !== normNomeChave(b)) return a;
    return (a === normNomeChave(a) && b !== normNomeChave(b)) ? b : a;
  }
  function resolverNomeMotorista(nomeLancado, frotaLancada, registro) {
    var lancado = normNome(nomeLancado);
    if (!lancado) return { nome: '', linkado: false, ambiguo: false, candidatos: [] };
    var chaveLancada = normNomeChave(lancado);
    var primeiro = primeiroNome(lancado);
    var candidatos = [];
    var vistos = {};
    (registro || []).forEach(function (r) {
      var nome = normNome(r && r.nome);
      if (!nome) return;
      var chave = normNomeChave(nome);
      if (!vistos[chave]) { vistos[chave] = { nome: nome, frotas: [] }; candidatos.push(vistos[chave]); }
      else vistos[chave].nome = nomePreferido(vistos[chave].nome, nome);
      var frota = normFrota(r.frota);
      if (frota && vistos[chave].frotas.indexOf(frota) === -1) vistos[chave].frotas.push(frota);
    });
    var porPrimeiro = candidatos.filter(function (c) { return primeiroNome(c.nome) === primeiro; });
    // Nome curto lancado/cadastrado (ex.: JUCIE no cadastro de
    // recursos) nao pode vencer o nome completo unico do mesmo
    // primeiro nome (JUCIE FERREIRA nos ciclos/resumo): era a
    // duplicidade restante no Desempenho Individual das Frotas
    // (14/12). Completo unico linka; homonimos completos seguem
    // com desempate por frota e ambiguidade sinalizada.
    if (chaveLancada.split(' ').length === 1) {
      var completos = porPrimeiro.filter(function (c) { return normNomeChave(c.nome).split(' ').length > 1; });
      if (completos.length === 1) {
        return { nome: completos[0].nome, linkado: true, ambiguo: false, candidatos: [completos[0].nome] };
      }
      if (completos.length > 1) {
        var frotaCurta = normFrota(frotaLancada);
        var completosFrota = frotaCurta ? completos.filter(function (c) { return c.frotas.indexOf(frotaCurta) !== -1; }) : [];
        if (completosFrota.length === 1) {
          return { nome: completosFrota[0].nome, linkado: true, ambiguo: false, candidatos: completos.map(function (c) { return c.nome; }) };
        }
        return { nome: lancado, linkado: false, ambiguo: true, candidatos: completos.map(function (c) { return c.nome; }) };
      }
    }
    var exato = candidatos.filter(function (c) { return normNomeChave(c.nome) === chaveLancada; });
    if (exato.length === 1) return { nome: exato[0].nome, linkado: true, ambiguo: false, candidatos: [exato[0].nome] };
    if (porPrimeiro.length === 1) {
      return { nome: porPrimeiro[0].nome, linkado: true, ambiguo: false, candidatos: [porPrimeiro[0].nome] };
    }
    if (porPrimeiro.length > 1) {
      var frota = normFrota(frotaLancada);
      var porFrota = frota ? porPrimeiro.filter(function (c) { return c.frotas.indexOf(frota) !== -1; }) : [];
      if (porFrota.length === 1) {
        return { nome: porFrota[0].nome, linkado: true, ambiguo: false, candidatos: porPrimeiro.map(function (c) { return c.nome; }) };
      }
      return {
        nome: lancado, linkado: false, ambiguo: true,
        candidatos: porPrimeiro.map(function (c) { return c.nome; })
      };
    }
    return { nome: lancado, linkado: false, ambiguo: false, candidatos: [] };
  }

  /* Identidade do motorista para LANÇAR (recurso + usuários +
     turno): só resolve quando existe UM usuário MOTORISTA ativo,
     do turno do lançamento (ou TODOS), com nome completo e
     matrícula, compatível com o nome do recurso. Nome do recurso
     pode ser o primeiro nome ou prefixo do completo ("ANDRE",
     "ANDRE S"); nome completo exato vence prefixo mais longo
     ("ANDRE SANTOS" não vira ambíguo por existir "ANDRE SANTOS
     FILHO"). Qualquer outra situação é divergência de cadastro:
     quem chama bloqueia e NÃO troca o motorista selecionado. */
  function nomeCompletoMotoristaValido(nome) {
    var tokens = normNomeChave(nome).split(' ').filter(Boolean);
    return tokens.length >= 2 && tokens[tokens.length - 1].length > 1;
  }
  function nomeRecursoCompativelUsuario(nomeRecurso, nomeUsuario) {
    var recurso = normNomeChave(nomeRecurso).split(' ').filter(Boolean);
    var usuario = normNomeChave(nomeUsuario).split(' ').filter(Boolean);
    if (!recurso.length || recurso.length > usuario.length) return false;
    return recurso.every(function (token, idx) {
      return token === usuario[idx] ||
        (token.length === 1 && usuario[idx].indexOf(token) === 0);
    });
  }
  function normalizarUsuarioMotorista(usuario) {
    var u = usuario || {};
    var turnoBruto = String(u.Turno_Vinculado || u.turno_vinculado || u.Turno || u.turno || '').trim();
    return {
      matricula: String(u.Matricula || u.matricula || '').trim(),
      nome: String(u.Nome || u.nome || '').trim().replace(/\s+/g, ' '),
      perfil: String(u.Perfil || u.perfil || '').trim().toUpperCase(),
      turno: turnoBruto,
      turnoChave: turnoChaveMotorista(turnoBruto),
      turnoTodos: turnKey(turnoBruto) === 'TODOS' || turnKey(turnoBruto) === 'ALL',
      ativo: String(u.Ativo || u.ativo || 'SIM').trim().toUpperCase() === 'SIM'
    };
  }
  function normalizarRecursoMotorista(recurso) {
    if (typeof recurso === 'string') {
      return {
        id: '', nome: recurso.trim().replace(/\s+/g, ' '), tipo: 'MOTORISTA',
        turno: '', turnoChave: '', turnoTodos: false, ativo: true
      };
    }
    var r = recurso || {};
    var turnoBruto = String(r.Turno_Vinculado || r.turno_vinculado || r.Turno || r.turno || '').trim();
    return {
      id: String(r.ID_Recurso || r.id || r.Id || '').trim(),
      nome: String(r.Nome || r.nome || '').trim().replace(/\s+/g, ' '),
      tipo: String(r.Tipo || r.tipo || 'MOTORISTA').trim().toUpperCase(),
      turno: turnoBruto,
      turnoChave: turnoChaveMotorista(turnoBruto),
      turnoTodos: turnKey(turnoBruto) === 'TODOS' || turnKey(turnoBruto) === 'ALL',
      ativo: String(r.Ativo || r.ativo || 'SIM').trim().toUpperCase() === 'SIM'
    };
  }
  function candidatoMotoristaPublico(usuario) {
    return {
      nome: usuario.nome,
      matricula: usuario.matricula,
      turno: usuario.turnoTodos ? 'TODOS' : (turnoRotuloMotorista(usuario.turno) || usuario.turno),
      perfil: usuario.perfil,
      ativo: usuario.ativo
    };
  }
  function resolverIdentidadeMotoristaLancamento(recurso, usuarios, turnoLancamento) {
    var rec = normalizarRecursoMotorista(recurso);
    var turnoChave = turnoChaveMotorista(turnoLancamento) || rec.turnoChave;
    var turno = turnoChave ? 'Turno ' + turnoChave : '';
    function divergencia(tipo, motivo, candidatos) {
      return {
        ok: false, divergencia: true, tipo: tipo, codigo: tipo,
        motivo: motivo, mensagem: motivo,
        recursoNome: rec.nome, recursoId: rec.id,
        turno: turno, turnoChave: turnoChave,
        nomeCompleto: '', matricula: '', marcador: '',
        candidatos: (candidatos || []).map(candidatoMotoristaPublico)
      };
    }
    if (!rec.nome) {
      return divergencia('recurso_sem_nome', 'Motorista selecionado sem nome no cadastro de recursos.');
    }
    if (rec.tipo !== 'MOTORISTA') {
      return divergencia('recurso_nao_motorista',
        'Recurso "' + rec.nome + '" não é do tipo MOTORISTA no cadastro.');
    }
    if (!rec.ativo) {
      return divergencia('recurso_inativo',
        'Motorista "' + rec.nome + '" está inativo no cadastro de recursos.');
    }
    if (!turnoChave) {
      return divergencia('turno_indefinido',
        'Turno do lançamento indefinido para identificar "' + rec.nome + '". Selecione um turno específico.');
    }
    if (rec.turnoChave && rec.turnoChave !== turnoChave) {
      return divergencia('recurso_turno_divergente',
        'Motorista "' + rec.nome + '" está cadastrado no ' + turnoRotuloMotorista(rec.turno) +
        ', mas o lançamento é do ' + turno + '.');
    }
    var todos = (Array.isArray(usuarios) ? usuarios : []).map(normalizarUsuarioMotorista);
    var motoristas = todos.filter(function (u) { return u.perfil === 'MOTORISTA'; });
    var compativeis = motoristas.filter(function (u) {
      return nomeRecursoCompativelUsuario(rec.nome, u.nome);
    });
    var exatos = compativeis.filter(function (u) {
      return normNomeChave(u.nome) === normNomeChave(rec.nome);
    });
    var pool = exatos.length ? exatos : compativeis;
    if (!pool.length) {
      var outroPerfil = todos.filter(function (u) {
        return u.perfil !== 'MOTORISTA' && nomeRecursoCompativelUsuario(rec.nome, u.nome);
      });
      if (outroPerfil.length) {
        return divergencia('usuario_sem_perfil_motorista',
          'Motorista "' + rec.nome + '" (' + turno + ') existe como usuário, mas sem perfil MOTORISTA.',
          outroPerfil);
      }
      return divergencia('sem_usuario',
        'Motorista "' + rec.nome + '" (' + turno + ') sem usuário MOTORISTA correspondente no cadastro.');
    }
    var ativos = pool.filter(function (u) { return u.ativo; });
    if (!ativos.length) {
      return divergencia('usuario_inativo',
        'Usuário do motorista "' + rec.nome + '" (' + turno + ') está inativo/bloqueado no cadastro.',
        pool);
    }
    var doTurno = ativos.filter(function (u) {
      return u.turnoTodos || u.turnoChave === turnoChave;
    });
    if (!doTurno.length) {
      return divergencia('usuario_turno_divergente',
        'Usuário do motorista "' + rec.nome + '" está em outro turno (' +
        ativos.map(function (u) { return turnoRotuloMotorista(u.turno) || u.turno || 'sem turno'; }).join(', ') +
        '), mas o lançamento é do ' + turno + '.',
        ativos);
    }
    var completos = doTurno.filter(function (u) {
      return nomeCompletoMotoristaValido(u.nome) && matriculaMotoristaValida(u.matricula);
    });
    if (!completos.length) {
      return divergencia('usuario_cadastro_incompleto',
        'Usuário do motorista "' + rec.nome + '" (' + turno +
        ') está sem nome completo ou sem matrícula válida no cadastro.',
        doTurno);
    }
    var porMatricula = {};
    var unicos = [];
    completos.forEach(function (u) {
      var atual = porMatricula[u.matricula];
      if (!atual) {
        porMatricula[u.matricula] = u;
        unicos.push(u);
      } else if (normNomeChave(atual.nome) !== normNomeChave(u.nome) ||
          atual.turnoChave !== u.turnoChave || atual.turnoTodos !== u.turnoTodos) {
        atual._duplicadoConflitante = true;
      }
    });
    var conflitantes = unicos.filter(function (u) { return u._duplicadoConflitante; });
    if (conflitantes.length) {
      return divergencia('usuario_duplicado',
        'Matrícula do motorista "' + rec.nome + '" (' + turno +
        ') está duplicada com dados conflitantes no cadastro de usuários.',
        completos);
    }
    if (unicos.length > 1) {
      unicos.sort(function (a, b) {
        return a.nome.localeCompare(b.nome, 'pt-BR') || a.matricula.localeCompare(b.matricula);
      });
      return divergencia('motorista_ambiguo',
        'Motorista "' + rec.nome + '" (' + turno + ') é ambíguo: ' +
        unicos.map(function (u) { return u.nome + ' (matrícula ' + u.matricula + ')'; }).join(' × ') +
        '. Corrija o cadastro para identificar um único motorista.',
        unicos);
    }
    var usuario = unicos[0];
    return {
      ok: true, divergencia: false, tipo: '', codigo: '',
      motivo: '', mensagem: '',
      recursoNome: rec.nome, recursoId: rec.id,
      nomeCompleto: usuario.nome,
      matricula: usuario.matricula,
      turno: turno, turnoChave: turnoChave,
      marcador: montarMarcadorMotoristaId(usuario.matricula, turno),
      usuario: candidatoMotoristaPublico(usuario),
      candidatos: [candidatoMotoristaPublico(usuario)]
    };
  }

  /* Divergências recurso MOTORISTA × usuário MOTORISTA para a
     gestão sinalizar em Cadastros — só leitura, nada é apagado
     nem corrigido sozinho. Recurso/usuário TODOS é conferido nos
     3 turnos; inativo só sinaliza quando o outro lado está ativo
     (cadastro desligado dos dois lados não é pendência). */
  function divergenciasCadastroMotoristas(recursos, usuarios) {
    var listaRecursos = (Array.isArray(recursos) ? recursos : [])
      .map(normalizarRecursoMotorista)
      .filter(function (r) { return r.tipo === 'MOTORISTA' && r.nome; });
    var listaUsuarios = (Array.isArray(usuarios) ? usuarios : [])
      .map(normalizarUsuarioMotorista)
      .filter(function (u) { return u.perfil === 'MOTORISTA' && u.nome; });
    var divergencias = [];
    var vistas = {};
    function adicionar(item) {
      var chave = [item.tipo, item.recursoId || normNomeChave(item.recursoNome || ''),
        item.matricula || '', item.turno || '',
        (item.candidatos || []).map(function (c) { return c.matricula; }).join(',')].join('|');
      if (vistas[chave]) return;
      vistas[chave] = true;
      divergencias.push(item);
    }
    // Recurso ativo duplicado (mesmo nome/turno) e matrícula de
    // usuário duplicada: o select não distingue, a gestão decide.
    var recursosPorChave = {};
    listaRecursos.filter(function (r) { return r.ativo; }).forEach(function (r) {
      var chave = normNomeChave(r.nome) + '|' + (r.turnoTodos ? 'TODOS' : r.turnoChave);
      (recursosPorChave[chave] = recursosPorChave[chave] || []).push(r);
    });
    Object.values(recursosPorChave).forEach(function (grupo) {
      if (grupo.length < 2) return;
      var primeiro = grupo[0];
      adicionar({
        tipo: 'recurso_duplicado',
        recursoId: primeiro.id, recursoIds: grupo.map(function (r) { return r.id; }),
        recursoNome: primeiro.nome, matricula: '',
        turno: primeiro.turnoTodos ? 'TODOS' : turnoRotuloMotorista(primeiro.turno),
        candidatos: [],
        mensagem: 'Recurso MOTORISTA "' + primeiro.nome + '" duplicado (' + grupo.length +
          ' cadastros ativos no mesmo turno). Confira em Cadastros; nada foi apagado.'
      });
    });
    var usuariosPorMatricula = {};
    listaUsuarios.filter(function (u) { return u.ativo && u.matricula; }).forEach(function (u) {
      (usuariosPorMatricula[u.matricula] = usuariosPorMatricula[u.matricula] || []).push(u);
    });
    Object.values(usuariosPorMatricula).forEach(function (grupo) {
      if (grupo.length < 2) return;
      adicionar({
        tipo: 'usuario_duplicado',
        recursoId: '', recursoNome: '', matricula: grupo[0].matricula,
        turno: grupo[0].turnoTodos ? 'TODOS' : turnoRotuloMotorista(grupo[0].turno),
        candidatos: grupo.map(candidatoMotoristaPublico),
        mensagem: 'Usuário MOTORISTA com matrícula ' + grupo[0].matricula +
          ' duplicada (' + grupo.length + ' cadastros ativos). Confira em Cadastros; nada foi apagado.'
      });
    });

    var cobertos = {};
    listaRecursos.filter(function (r) { return r.ativo; }).forEach(function (r) {
      var turnos = r.turnoTodos ? ['A', 'B', 'C'] : (r.turnoChave ? [r.turnoChave] : []);
      if (!turnos.length) {
        adicionar({
          tipo: 'recurso_turno_indefinido',
          recursoId: r.id, recursoNome: r.nome, matricula: '',
          turno: r.turno || 'sem turno', candidatos: [],
          mensagem: 'Recurso MOTORISTA "' + r.nome + '" sem turno válido no cadastro.'
        });
        return;
      }
      turnos.forEach(function (chave) {
        var identidade = resolverIdentidadeMotoristaLancamento(
          { ID_Recurso: r.id, Tipo: 'MOTORISTA', Nome: r.nome, Turno_Vinculado: r.turno, Ativo: 'SIM' },
          usuarios, 'Turno ' + chave);
        if (identidade.ok) {
          cobertos[identidade.matricula + '|' + chave] = true;
          return;
        }
        (identidade.candidatos || []).forEach(function (c) {
          if (identidade.tipo === 'motorista_ambiguo' ||
              identidade.tipo === 'usuario_cadastro_incompleto' ||
              identidade.tipo === 'usuario_duplicado') {
            cobertos[c.matricula + '|' + chave] = true;
          }
        });
        adicionar({
          tipo: identidade.tipo,
          recursoId: r.id, recursoNome: r.nome,
          matricula: identidade.candidatos && identidade.candidatos.length === 1
            ? identidade.candidatos[0].matricula : '',
          turno: identidade.turno,
          candidatos: identidade.candidatos || [],
          mensagem: identidade.motivo
        });
      });
    });

    listaUsuarios.filter(function (u) { return u.ativo; }).forEach(function (u) {
      var turnos = u.turnoTodos ? ['A', 'B', 'C'] : (u.turnoChave ? [u.turnoChave] : []);
      if (!turnos.length) {
        adicionar({
          tipo: 'usuario_turno_indefinido',
          recursoId: '', recursoNome: '', matricula: u.matricula,
          turno: u.turno || 'sem turno',
          candidatos: [candidatoMotoristaPublico(u)],
          mensagem: 'Usuário MOTORISTA "' + u.nome + '" (matrícula ' + u.matricula +
            ') sem turno válido no cadastro.'
        });
        return;
      }
      var incompleto = !nomeCompletoMotoristaValido(u.nome) ||
        !matriculaMotoristaValida(u.matricula);
      turnos.forEach(function (chave) {
        if (incompleto) {
          adicionar({
            tipo: 'usuario_cadastro_incompleto',
            recursoId: '', recursoNome: '', matricula: u.matricula,
            turno: 'Turno ' + chave,
            candidatos: [candidatoMotoristaPublico(u)],
            mensagem: 'Usuário MOTORISTA "' + u.nome + '" (matrícula ' + (u.matricula || 'sem matrícula') +
              ', Turno ' + chave + ') está sem nome completo ou sem matrícula válida no cadastro.'
          });
          return;
        }
        if (!cobertos[u.matricula + '|' + chave]) {
          adicionar({
            tipo: 'usuario_sem_recurso',
            recursoId: '', recursoNome: '', matricula: u.matricula,
            turno: 'Turno ' + chave,
            candidatos: [candidatoMotoristaPublico(u)],
            mensagem: 'Usuário MOTORISTA "' + u.nome + '" (matrícula ' + u.matricula +
              ', Turno ' + chave + ') sem recurso MOTORISTA correspondente no cadastro.'
          });
        }
      });
    });

    divergencias.sort(function (a, b) {
      return String(a.turno).localeCompare(String(b.turno)) ||
        String(a.recursoNome || a.matricula).localeCompare(String(b.recursoNome || b.matricula), 'pt-BR') ||
        String(a.tipo).localeCompare(String(b.tipo));
    });
    return divergencias;
  }

  /* Alerta de lançamento dividido: mesma frota + mesmo motorista
     (matrícula do marcador manda; sem marcador, nome compatível)
     + mesma data operacional/turno em até 10 min. Só alerta —
     quem chama confirma explicitamente antes de gravar; cancelar
     não grava nada. Correção sintética e estornado não contam
     como lançamento anterior. */
  function detectarLancamentoDividido(registros, candidato, opts) {
    var opcoes = opts || {};
    var janelaMinutos = Number.isFinite(Number(opcoes.janelaMinutos))
      ? Math.max(0, Number(opcoes.janelaMinutos)) : 10;
    var cand = candidato || {};
    var frota = normFrota(cand.Frota || cand.frota);
    var nome = normNome(cand.Motorista || cand.motorista || cand.nomeCompleto || cand.nome);
    var marcadorCand = parseMarcadorMotoristaId(cand);
    var matriculaCand = String(cand.matriculaMotorista || cand.Matricula_Motorista ||
      cand.matricula || (marcadorCand && marcadorCand.matricula) || '').trim();
    var turnoCand = normTurn(cand.Turno || cand.turno);
    var horarioCand = Number.isFinite(Number(cand.horarioMs))
      ? Number(cand.horarioMs)
      : parseTimeMs(cand.DataHora || cand.dataHora || cand.data_hora || cand.criadoEm);
    var dataCand = dataOperacionalRegistro(
      cand.Data_Ref || cand.dataRef || cand.data_ref, turnoCand, horarioCand);
    if (!frota || (!nome && !matriculaCand) || !dataCand ||
        !turnoChaveMotorista(turnoCand) || horarioCand === null) return null;
    var idViagemCand = String(cand.ID_Viagem || cand.idViagem || cand.id_viagem || '').trim();

    var porViagem = {};
    dedupeApontamentos(registros || []).forEach(function (r) {
      if (!r || String(r.Status || r.status || '').toUpperCase() === 'ESTORNADO') return;
      if (isCorrecaoConferencia(r) || isCorrecaoDuplaSemMaterial(r)) return;
      var idViagem = String(r.ID_Viagem || r.id_viagem || r.ID_Apontamento || r.id_apontamento || '').trim();
      if (!idViagem || (idViagemCand && idViagem === idViagemCand)) return;
      var ms = parseTimeMs(r.DataHora || r.data_hora);
      if (ms === null) return;
      var atual = porViagem[idViagem];
      if (!atual || ms < atual.horarioMs) {
        porViagem[idViagem] = { registro: r, horarioMs: ms };
      }
    });

    var melhor = null;
    Object.values(porViagem).forEach(function (entrada) {
      var r = entrada.registro;
      if (normFrota(r.Frota || r.frota) !== frota) return;
      var turno = normTurn(r.Turno || r.turno);
      if (turno !== turnoCand) return;
      var dataRef = dataOperacionalRegistro(
        r.Data_Ref || r.data_ref, turno, entrada.horarioMs);
      if (dataRef !== dataCand) return;
      var diferencaMs = Math.abs(horarioCand - entrada.horarioMs);
      if (diferencaMs > janelaMinutos * 60000) return;
      var marcador = parseMarcadorMotoristaId(r);
      var matricula = marcador ? marcador.matricula : '';
      var nomeRegistro = normNome(r.Motorista || r.motorista);
      var mesmoMotorista = (matriculaCand && matricula)
        ? matriculaCand === matricula
        : Boolean(nome && nomeRegistro && motoristaCompativelVinculo(nome, nomeRegistro));
      if (!mesmoMotorista) return;
      if (!melhor || diferencaMs < melhor.diferencaMs) {
        melhor = {
          diferencaMs: diferencaMs,
          anterior: {
            idViagem: String(r.ID_Viagem || r.id_viagem || ''),
            frota: frota,
            motorista: nomeRegistro || nome,
            matricula: matricula || matriculaCand,
            turno: turno,
            dataRef: dataRef,
            horarioMs: entrada.horarioMs,
            horaTxt: horaHM(entrada.horarioMs)
          }
        };
      }
    });
    if (!melhor) return null;
    var diferencaMinutos = Math.round((melhor.diferencaMs / 60000) * 10) / 10;
    return {
      alerta: true,
      tipo: 'lancamento_dividido',
      janelaMinutos: janelaMinutos,
      diferencaMs: melhor.diferencaMs,
      diferencaMinutos: diferencaMinutos,
      anterior: melhor.anterior,
      mensagem: 'Já existe lançamento às ' + melhor.anterior.horaTxt +
        ' (' + String(diferencaMinutos).replace('.', ',') + ' min de diferença) para ' +
        melhor.anterior.motorista + ' · ' + frota + ' · ' + turnoCand +
        '. Pode ser a mesma carga dividida em duas viagens.'
    };
  }

  function resumoViagensOperador(apontamentos, ciclos, opts) {
    ciclos = dedupeCiclos(ciclos);
    var options = opts || {};
    var targetDate = options.targetDate || '';
    var targetShift = options.targetShift ? normTurn(options.targetShift) : 'ALL';
    function noFiltro(dataRef, turno) {
      if (targetDate && dataRef !== targetDate) return false;
      if (targetShift !== 'ALL' && normTurn(turno) !== targetShift) return false;
      return true;
    }
    // Registro de motoristas das Frotas no turno: disponibilidade
    // atual (frotas_patio), ciclos e eventos INICIO/PASSAGEM.
    var registroMotoristas = [];
    (options.motoristasRegistro || []).forEach(function (r) {
      if (r && r.nome && (targetShift === 'ALL' || !r.turno || normTurn(r.turno) === targetShift)) {
        registroMotoristas.push({ nome: r.nome, frota: r.frota });
      }
    });
    (options.patio || []).forEach(function (f) {
      var turno = normTurn(f.turno_atual);
      if (targetShift !== 'ALL' && turno !== targetShift) return;
      var inicioMs = parseTimeMs(f.etapa_inicio);
      if (targetDate && inicioMs !== null &&
          operationalDate(turno, new Date(inicioMs), 9) !== targetDate) return;
      if (f.motorista_atual) registroMotoristas.push({ nome: f.motorista_atual, frota: f.frota });
    });
    (ciclos || []).forEach(function (c) {
      var dataCiclo = dataOperacionalRegistro(c.data_ref, c.turno, parseTimeMs(c.inicio_carregamento));
      if (c.motorista && noFiltro(dataCiclo, c.turno)) {
        registroMotoristas.push({ nome: c.motorista, frota: c.frota });
      }
    });
    (options.eventos || []).forEach(function (e) {
      if (e.motorista && noFiltro(e.data_operacional, e.turno)) {
        registroMotoristas.push({ nome: e.motorista, frota: e.frota });
      }
    });
    var ambiguidades = [];
    var ambiguidadesVistas = {};
    function resolver(nomeLancado, frotaLancada) {
      var r = resolverNomeMotorista(nomeLancado, frotaLancada, registroMotoristas);
      if (r.ambiguo) {
        var chave = normNomeChave(nomeLancado) + '|' + normFrota(frotaLancada) + '|' + r.candidatos.join(',');
        if (!ambiguidadesVistas[chave]) {
          ambiguidadesVistas[chave] = true;
          ambiguidades.push({
            tipo: 'motorista_ambiguo',
            nomeLancado: normNome(nomeLancado),
            frota: normFrota(frotaLancada),
            candidatos: r.candidatos,
            motivo: 'Motorista "' + normNome(nomeLancado) + '"' +
              (normFrota(frotaLancada) ? ' · Frota ' + normFrota(frotaLancada) : '') +
              ' tem homônimos nas Frotas (' + r.candidatos.join(' × ') +
              ') — viagens mantidas no nome lançado, conferir qual motorista é.'
          });
        }
      }
      return r.nome;
    }
    var porMotorista = {};
    function ensure(nome, frota, identidade) {
      // Com identidade confiável (marcador do lançamento ou
      // matrícula do ciclo de apoio/dupla), a chave é a matrícula:
      // homônimo de nome completo idêntico não funde nem rouba
      // crédito. Sem identidade, chave histórica sem acento:
      // 'JOÃO SILVA' e 'JOAO SILVA' somam na mesma linha.
      var matricula = identidade && matriculaMotoristaValida(identidade.matricula)
        ? String(identidade.matricula).trim() : '';
      var key = matricula ? 'MOTORISTA_ID:' + matricula : normNomeChave(nome);
      if (!key || (!matricula && !normNomeChave(nome))) return null;
      if (!porMotorista[key]) {
        porMotorista[key] = {
          nome: normNome(nome), frota: normFrota(frota),
          matricula: matricula,
          turnoMotorista: identidade ? turnoRotuloMotorista(identidade.turno) : '',
          chaveIdentidade: matricula ? key : '',
          viagens: 0, paletes: 0, apoio: 0, correcoes: 0,
          viagensAguardando: 0, paletesAguardando: 0
        };
      } else {
        var atual = porMotorista[key];
        var nomeNovo = normNome(nome);
        // Mesma matrícula grafada curta e completa: exibe a completa.
        if (matricula && normNomeChave(nomeNovo).split(' ').length >
            normNomeChave(atual.nome).split(' ').length) {
          atual.nome = nomeNovo;
        } else {
          atual.nome = nomePreferido(atual.nome, nome);
        }
        if (!atual.turnoMotorista && identidade) {
          atual.turnoMotorista = turnoRotuloMotorista(identidade.turno);
        }
      }
      if (frota && !porMotorista[key].frota) porMotorista[key].frota = normFrota(frota);
      return porMotorista[key];
    }
    var viagensMap = new Map();
    // Item repetido em replay (mesmo ID_Apontamento, mesmo sob
    // outro ID_Viagem) nao dobra paletes nem cria viagem nova:
    // a deduplicacao e global, nao so dentro da viagem.
    var itensVistosGlobal = new Set();
    dedupeApontamentos(apontamentos).forEach(function (r) {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return;
      var ms = parseTimeMs(r.DataHora);
      var dataRef = dataOperacionalRegistro(r.Data_Ref, r.Turno, ms);
      var identidadeResumo = cicloIdIdentidadeRegistro(r);
      var foraFiltroResumo = !noFiltro(dataRef, r.Turno);
      if (foraFiltroResumo && !identidadeResumo) return;
      var id = String(r.ID_Viagem || r.ID_Apontamento || '');
      if (!id) return;
      var itemId = String(r.ID_Apontamento || '');
      if (itemId && itensVistosGlobal.has(itemId)) return;
      if (itemId) itensVistosGlobal.add(itemId);
      if (!viagensMap.has(id)) viagensMap.set(id, { id: id, motorista: r.Motorista, frota: r.Frota, turno: normTurn(r.Turno), dataRef: dataRef, paletes: 0, correcao: false, correcaoDupla: false, horarioMs: ms, itens: [], duasEntregas: null, duasEntregasConflito: false, cicloIdentidade: '', cicloIdentidadeConflito: false, motoristaId: null, motoristaIdConflito: false, motoristaIdSemMarcador: false, foraFiltro: foraFiltroResumo });
      var v = viagensMap.get(id);
      if (!foraFiltroResumo) v.foraFiltro = false;
      // Marcador de identidade: válido só no turno da viagem e
      // igual em todos os itens; conflito/malformado não credita
      // por matrícula (volta à leitura histórica por nome).
      var validacaoMotoristaId = validarMarcadorMotoristaId(r, r.Turno);
      if (!validacaoMotoristaId.presente) {
        if (v.motoristaId) {
          v.motoristaId = null;
          v.motoristaIdConflito = true;
        }
        v.motoristaIdSemMarcador = true;
      } else if (v.motoristaIdSemMarcador && v.itens.length) {
        v.motoristaId = null;
        v.motoristaIdConflito = true;
      }
      if (validacaoMotoristaId.presente && !v.motoristaIdConflito) {
        if (!validacaoMotoristaId.valido) {
          v.motoristaId = null;
          v.motoristaIdConflito = true;
        } else if (!v.motoristaId) {
          v.motoristaId = {
            matricula: validacaoMotoristaId.matricula,
            turno: validacaoMotoristaId.turno,
            turnoChave: validacaoMotoristaId.turnoChave,
            marcador: validacaoMotoristaId.marcador
          };
        } else if (v.motoristaId.matricula !== validacaoMotoristaId.matricula ||
            v.motoristaId.turnoChave !== validacaoMotoristaId.turnoChave) {
          v.motoristaId = null;
          v.motoristaIdConflito = true;
        }
      }
      if (identidadeResumo && !v.cicloIdentidadeConflito) {
        if (!v.cicloIdentidade) v.cicloIdentidade = identidadeResumo;
        else if (v.cicloIdentidade !== identidadeResumo) {
          v.cicloIdentidade = '';
          v.cicloIdentidadeConflito = true;
        }
      }
      v.itens.push({
        idApontamento: itemId,
        modelo: String(r.Modelo_Base || ''),
        lote: String(r.Nome_Lote || ''),
        componente: String(r.Componente || ''),
        paletes: Number(r.Qtd_Enviada) || 0,
        horarioMs: ms
      });
      v.paletes += Number(r.Qtd_Enviada) || 0;
      if (r.Correcao_Config || isCorrecaoConferencia(r)) v.correcao = true;
      if (isCorrecaoDuplaSemMaterial(r)) v.correcaoDupla = true;
      var marcadorDuplaResumo = parseMarcador2Entregas(r);
      if (marcadorDuplaResumo && !v.duasEntregasConflito) {
        if (!v.duasEntregas) v.duasEntregas = marcadorDuplaResumo;
        else if (v.duasEntregas.grupo !== marcadorDuplaResumo.grupo ||
                 v.duasEntregas.ordem !== marcadorDuplaResumo.ordem) {
          v.duasEntregas = null;
          v.duasEntregasConflito = true;
        }
      }
      if (!v.motorista && r.Motorista) v.motorista = r.Motorista;
      if (!v.frota && r.Frota) v.frota = r.Frota;
      if (ms !== null && (v.horarioMs === null || ms < v.horarioMs)) v.horarioMs = ms;
    });
    var apoioCiclos = ciclosApoioUnicos((ciclos || []).filter(function (c) {
      // Apoio sem data_ref nao some da contagem: a data
      // operacional deriva do inicio (regra Turno C), igual ao
      // apontamento sem Data_Ref.
      var dataApoio = dataOperacionalRegistro(c.data_ref, c.turno, parseTimeMs(c.inicio_carregamento));
      return isCicloApoio(c)
        && String(c.status || '').toUpperCase() === 'CONCLUIDA'
        && noFiltro(dataApoio, c.turno);
    })).map(function (c) {
      return Object.assign({}, c, { fimMs: parseTimeMs(c.fim_entrega || c.fim_retorno), inicioMs: parseTimeMs(c.inicio_carregamento) });
    });
    // Universo de nomes completos (Eric 14/12 18:14, duplicidade
    // no Cockpit): alem do registro das Frotas, entram os nomes
    // completos presentes nos proprios registros do filtro —
    // correcoes diretas e apoio trazem o nome completo do
    // motorista mesmo quando ele nao veio no patio/ciclos/eventos
    // do filtro (data/turno/etapa). Primeiro nome unico nesse
    // universo linka o lancamento curto ao nome completo, sem
    // exigir frota igual; homonimo real continua com desempate
    // por frota e ambiguidade sinalizada no resolver.
    function registrarNomeCompleto(nome, frota) {
      var completo = normNome(nome);
      if (completo && normNomeChave(completo).split(' ').length > 1) {
        registroMotoristas.push({ nome: completo, frota: frota });
      }
    }
    viagensMap.forEach(function (v) { registrarNomeCompleto(v.motorista, v.frota); });
    apoioCiclos.forEach(function (c) { registrarNomeCompleto(c.motorista, c.frota); });
    // Correcao/apoio nao dobram com lancamento posterior da mesma
    // viagem: correcao aponta para o ciclo (CORR-<id do ciclo>);
    // se o operador lancou essa viagem (mesma frota/motorista na
    // janela do ciclo), vale o lancamento com paletes. Apoio com
    // lancamento do operador dentro do ciclo de apoio idem.
    var viagensNormais = Array.from(viagensMap.values()).filter(function (v) { return !v.correcao; });
    function mesmaViagemLancada(ciclo, inicioMs, fimMs) {
      return viagensNormais.some(function (v) {
        return normFrota(v.frota) === normFrota(ciclo.frota)
          && primeiroNome(v.motorista) === primeiroNome(ciclo.motorista)
          && v.horarioMs !== null && inicioMs !== null && fimMs !== null
          && v.horarioMs >= inicioMs && v.horarioMs <= fimMs;
      });
    }
    // Identidade manda no resumo tambem: sintetica config +
    // apontamento [CICLO:id] do mesmo ciclo sao UMA viagem
    // (material vence, paletes uma vez); duas sinteticas do
    // mesmo ciclo contam uma so.
    var identidadesMaterial = new Set(viagensNormais
      .map(function (v) { return v.cicloIdentidade; }).filter(Boolean));
    var correcoesVistas = new Set();
    Array.from(viagensMap.values()).forEach(function (v) {
      if (!v.correcao || !v.cicloIdentidade) return;
      if (identidadesMaterial.has(v.cicloIdentidade) ||
          correcoesVistas.has(v.cicloIdentidade)) {
        viagensMap.delete(v.id);
        return;
      }
      correcoesVistas.add(v.cicloIdentidade);
    });
    Array.from(viagensMap.values()).forEach(function (v) {
      if (!v.correcao) return;
      var ciclo = (ciclos || []).find(function (c) {
        var idCicloCorr = String(c.id_viagem || c.id_ciclo || c.id || '').trim();
        var base = idCicloCorr.replace(/[^A-Za-z0-9_-]/g, '-');
        return (v.cicloIdentidade && v.cicloIdentidade === idCicloCorr) ||
          (base && v.id === 'CORR-' + base);
      });
      if (!ciclo) return;
      var inicioMs = parseTimeMs(ciclo.inicio_carregamento);
      var fimMs = parseTimeMs(ciclo.fim_entrega || ciclo.fim_retorno);
      if (mesmaViagemLancada(ciclo,
        inicioMs !== null ? inicioMs - 30 * 60000 : null,
        fimMs !== null ? fimMs + 60 * 60000 : null)) {
        viagensMap.delete(v.id);
      }
    });
    // Mesma janela da correcao (-30/+60 min): lancamento do
    // operador logo apos o fim do apoio e a mesma viagem
    // lancada com atraso, nao uma segunda viagem.
    apoioCiclos = apoioCiclos.filter(function (c) {
      return !mesmaViagemLancada(c,
        c.inicioMs !== null ? c.inicioMs - 30 * 60000 : null,
        c.fimMs !== null ? c.fimMs + 60 * 60000 : null);
    });
    // Dupla do motorista sobre lancamento unico: o par base+E2
    // atrelado conta +1 viagem (total 2), paletes uma vez so pelo
    // lancamento. Legado com marcador ja tem 2 ID_Viagem e nao
    // ganha extra. Sem lancamento, E2 nao conta sozinho.
    var ciclosResumoPorId = new Map();
    (ciclos || []).forEach(function (c) {
      var statusCiclo = String(c.status || '').toUpperCase();
      if (isCicloApoio(c) || (statusCiclo !== 'CONCLUIDA' &&
          statusCiclo !== 'EM_CURSO' && statusCiclo !== 'AGUARDANDO_ENTREGA2')) return;
      var inicioCicloMs = parseTimeMs(c.inicio_carregamento) || parseTimeMs(c.saida_rota);
      var dataCicloResumo = dataOperacionalRegistro(c.data_ref, c.turno, inicioCicloMs);
      if (!noFiltro(dataCicloResumo, c.turno)) return;
      var idCicloResumo = String(c.id_viagem || c.id_ciclo || c.id || '').trim();
      if (!idCicloResumo || ciclosResumoPorId.has(idCicloResumo)) return;
      ciclosResumoPorId.set(idCicloResumo, {
        id: idCicloResumo, frota: normFrota(c.frota),
        motorista: normNome(c.motorista),
        matricula: String(c.matricula || '').trim(),
        status: statusCiclo,
        turno: normTurn(c.turno), dataRef: dataCicloResumo,
        inicioMs: inicioCicloMs,
        fimMs: parseTimeMs(c.fim_entrega) || parseTimeMs(c.fim_retorno) ||
          parseTimeMs(c.chegada_descarga) || parseTimeMs(c.saida_rota) || inicioCicloMs
      });
    });
    var paresResumoDupla = [];
    ciclosResumoPorId.forEach(function (c) {
      if (/-E2$/.test(c.id)) return;
      var entrega2Resumo = ciclosResumoPorId.get(c.id + '-E2');
      if (entrega2Resumo) {
        paresResumoDupla.push({ baseId: c.id, base: c, entrega2: entrega2Resumo });
      }
    });
    var viagensResumoAmarraveis = Array.from(viagensMap.values()).map(function (v) {
      return {
        id: v.id, frota: normFrota(v.frota), motorista: normNome(v.motorista),
        turno: v.turno, dataRef: v.dataRef,
        horarioMs: v.horarioMs, correcao: v.correcao,
        cicloIdentidade: v.cicloIdentidade,
        duasEntregas: v.duasEntregas, duasEntregasConflito: v.duasEntregasConflito
      };
    });
    var duplasMotoristaResumo = amarrarDuplasMotorista(
      viagensResumoAmarraveis, paresResumoDupla,
      Array.from(ciclosResumoPorId.values()));
    // Lancamento com identidade do ciclo base/E2 e a base material
    // da dupla: conta 2 no total, paletes uma vez, sem correcao.
    viagensMap.forEach(function (v) {
      if (v.correcao || !v.cicloIdentidade || duplasMotoristaResumo.has(v.id)) return;
      var parIdentidade = paresResumoDupla.find(function (par) {
        return par.baseId === v.cicloIdentidade ||
          par.entrega2.id === v.cicloIdentidade;
      });
      if (parIdentidade && !Array.from(duplasMotoristaResumo.values())
          .some(function (lig) { return lig.par.baseId === parIdentidade.baseId; })) {
        duplasMotoristaResumo.set(v.id, {
          viagem: v, par: parIdentidade, distanciaMs: 0, viaIdentidade: true
        });
      }
    });
    // Empate entre lancamentos compativeis nao trava a dupla nem
    // pede casar/correcao: escolhe deterministicamente o mais
    // proximo do inicio da base (desempate pelo lancamento mais
    // antigo/id), respeitando a guarda de ciclo interveniente do
    // amarrarDuplasMotorista ao testar cada candidato isolado.
    paresResumoDupla.forEach(function (par) {
      if (Array.from(duplasMotoristaResumo.values())
          .some(function (lig) { return lig.par.baseId === par.baseId; })) return;
      var candidatosFallback = viagensResumoAmarraveis.filter(function (v) {
        return !duplasMotoristaResumo.has(v.id) &&
          amarrarDuplasMotorista([v], [par],
            Array.from(ciclosResumoPorId.values())).has(v.id);
      }).sort(function (a, b) {
        var inicioPar = par.base.inicioMs !== null && par.base.inicioMs !== undefined
          ? par.base.inicioMs : par.entrega2.inicioMs;
        var da = Math.abs(a.horarioMs - inicioPar);
        var db = Math.abs(b.horarioMs - inicioPar);
        return da - db || a.horarioMs - b.horarioMs ||
          String(a.id).localeCompare(String(b.id));
      });
      if (candidatosFallback.length) {
        var escolhido = viagensMap.get(candidatosFallback[0].id);
        if (escolhido) duplasMotoristaResumo.set(escolhido.id, {
          viagem: escolhido, par: par, distanciaMs: 0, viaFallback: true
        });
      }
    });
    // Correcao da dupla sem material nao dobra com lancamento
    // posterior: se o lancamento amarra no par base+E2 ou a
    // lideranca casou manualmente (vinculo), vale o lancamento
    // (2 viagens + paletes uma vez) e a sintetica sai da conta.
    var vinculosResumo = normalizarVinculosCicloLancamento(
      options.vinculosCicloLancamento || []);
    vinculosResumo.forEach(function (vin) {
      var parVin = paresResumoDupla.find(function (par) {
        return par.baseId === vin.cicloId;
      });
      var viagemVin = viagensMap.get(vin.viagemId);
      if (parVin && viagemVin && !viagemVin.correcao &&
          !duplasMotoristaResumo.has(vin.viagemId)) {
        duplasMotoristaResumo.set(vin.viagemId, {
          viagem: viagemVin, par: parVin, distanciaMs: 0, viaVinculo: true
        });
      }
    });
    Array.from(viagensMap.values()).forEach(function (v) {
      if (!v.correcao || !v.cicloIdentidade) return;
      var parCorrecao = paresResumoDupla.find(function (par) {
        return par.baseId === v.cicloIdentidade;
      });
      var lancamentoVale = Array.from(duplasMotoristaResumo.values())
        .some(function (lig) { return lig.par.baseId === v.cicloIdentidade; }) ||
        vinculosResumo.some(function (vin) {
          return vin.cicloId === v.cicloIdentidade &&
            viagensMap.has(vin.viagemId) &&
            !viagensMap.get(vin.viagemId).correcao;
        });
      // Correcao simples historica na base de uma dupla: a dupla
      // automatica do motorista conta as 2; manter a correcao
      // somaria uma terceira viagem.
      if (lancamentoVale || (!v.correcaoDupla && parCorrecao)) {
        viagensMap.delete(v.id);
      }
    });
    // Duplas automaticas do motorista sem lancamento-base: o par
    // base+E2 ja e a fonte da contagem (2 viagens, 0 paletes),
    // sem pendencia/correcao/casar. Nao entra se ja houver
    // lancamento amarrado, correcao dupla historica ou lancamentos
    // legados de 2 entregas do operador para o mesmo par.
    function parDuplaValido(par) {
      return par && par.base && par.entrega2 &&
        normFrota(par.base.frota) === normFrota(par.entrega2.frota) &&
        par.base.turno === par.entrega2.turno &&
        par.base.dataRef === par.entrega2.dataRef &&
        (!par.base.motorista || !par.entrega2.motorista ||
          motoristaCompativelVinculo(par.base.motorista, par.entrega2.motorista));
    }
    var duplasAutomaticas = paresResumoDupla.filter(function (par) {
      if (!parDuplaValido(par)) return false;
      if (Array.from(duplasMotoristaResumo.values())
          .some(function (lig) { return lig.par.baseId === par.baseId; })) return false;
      if (Array.from(viagensMap.values()).some(function (v) {
        return v.correcao && v.correcaoDupla &&
          v.cicloIdentidade === par.baseId;
      })) return false;
      var inicioPar = par.base.inicioMs !== null && par.base.inicioMs !== undefined
        ? par.base.inicioMs : par.entrega2.inicioMs;
      var fimPar = Math.max(
        par.base.fimMs !== null && par.base.fimMs !== undefined ? par.base.fimMs : -Infinity,
        par.entrega2.fimMs !== null && par.entrega2.fimMs !== undefined ? par.entrega2.fimMs : -Infinity);
      if (fimPar === -Infinity) fimPar = inicioPar;
      return !Array.from(viagensMap.values()).some(function (v) {
        return !v.correcao && v.duasEntregas &&
          normFrota(v.frota) === normFrota(par.base.frota) &&
          v.turno === par.base.turno && v.dataRef === par.base.dataRef &&
          v.horarioMs !== null && inicioPar !== null &&
          v.horarioMs >= inicioPar - 30 * 60000 &&
          v.horarioMs <= fimPar + 60 * 60000;
      });
    });
    // Normal conta e credita na hora pelo nome do lancamento do
    // operador. Ciclo normal nao segura credito nem gera correcao;
    // ele continua servindo aos tempos/lead time nas telas.
    // Registro com identidade fora do filtro so entra neste recorte
    // se o ciclo/vinculo pertence ao recorte, sem vazar turno/data.
    Array.from(viagensMap.values()).forEach(function (v) {
      if (!v.foraFiltro) return;
      var identidadeNoFiltro = v.cicloIdentidade &&
        ciclosResumoPorId.has(v.cicloIdentidade);
      var vinculoNoFiltro = vinculosResumo.some(function (vin) {
        return vin.viagemId === v.id && ciclosResumoPorId.has(vin.cicloId);
      });
      if (!identidadeNoFiltro && !vinculoNoFiltro) viagensMap.delete(v.id);
    });
    // Identidade conhecida por nome completo (marcador do
    // lançamento, matrícula do ciclo de dupla/correção e do
    // apoio): lançamento legado sem marcador, com o mesmo nome
    // completo único, credita na mesma matrícula em vez de abrir
    // linha paralela. Nome completo com 2+ matrículas (homônimo
    // idêntico) não recebe identidade por nome — só marcador/
    // ciclo credita cada um na sua matrícula.
    var identidadesPorNome = {};
    function registrarIdentidadeNome(nome, matricula, turno) {
      var chaveNome = normNomeChave(nome);
      var mat = String(matricula || '').trim();
      if (!chaveNome || chaveNome.split(' ').length < 2 ||
          !matriculaMotoristaValida(mat)) return;
      if (!identidadesPorNome[chaveNome]) identidadesPorNome[chaveNome] = {};
      identidadesPorNome[chaveNome][mat] = {
        matricula: mat, turno: turnoRotuloMotorista(turno) || normTurn(turno)
      };
    }
    viagensMap.forEach(function (v) {
      if (v.motoristaId) {
        registrarIdentidadeNome(v.motorista, v.motoristaId.matricula, v.motoristaId.turno);
      }
    });
    ciclosResumoPorId.forEach(function (c) {
      registrarIdentidadeNome(c.motorista, c.matricula, c.turno);
    });
    apoioCiclos.forEach(function (c) {
      registrarIdentidadeNome(c.motorista, c.matricula, c.turno);
    });
    function identidadeUnicaParaNome(nome) {
      var porMatricula = identidadesPorNome[normNomeChave(nome)];
      if (!porMatricula) return null;
      var lista = Object.values(porMatricula);
      return lista.length === 1 ? lista[0] : null;
    }
    function identidadeDoCiclo(ciclo) {
      if (!ciclo || !matriculaMotoristaValida(ciclo.matricula)) return null;
      return { matricula: String(ciclo.matricula).trim(), turno: ciclo.turno };
    }
    var totalPaletes = 0;
    var totalLancadas = 0;
    var totalCorrecoes = 0;
    var totalDuplasMotorista = 0;
    var totalCreditoMotorista = 0;
    var totalAguardandoMotorista = 0;
    var paletesAguardandoMotorista = 0;
    var paletesPorModelo = {};
    var viagensDetalhe = [];
    viagensMap.forEach(function (v) {
      totalPaletes += v.paletes;
      if (v.correcao) totalCorrecoes += v.correcaoDupla ? 2 : 1;
      else totalLancadas += 1;
      (v.itens || []).forEach(function (item) {
        var modelo = String(item.modelo || '').trim().toUpperCase();
        if (modelo) paletesPorModelo[modelo] = (paletesPorModelo[modelo] || 0) + (Number(item.paletes) || 0);
      });
      var duplaMotorista = duplasMotoristaResumo.get(v.id) || null;
      // Correcao da dupla sem material: 1 registro sintetico,
      // 2 viagens na meta/ranking/total, 0 paletes.
      var viagensDaCarga = (duplaMotorista || v.correcaoDupla) ? 2 : 1;
      if (duplaMotorista || v.correcaoDupla) totalDuplasMotorista += 1;
      // Dupla credita o motorista do par (fonte confiável do
      // ciclo, com a matrícula dele quando houver); normal credita
      // pela matrícula do marcador; correção, pela matrícula do
      // ciclo corrigido. Sem identidade, leitura histórica por
      // nome resolvido — nunca troca homônimo em silêncio.
      var motoristaCredito = duplaMotorista
        ? (duplaMotorista.par.base.motorista ||
           duplaMotorista.par.entrega2.motorista || v.motorista)
        : v.motorista;
      var identidadeCredito = null;
      if (duplaMotorista) {
        identidadeCredito = identidadeDoCiclo(duplaMotorista.par.base) ||
          identidadeDoCiclo(duplaMotorista.par.entrega2) || v.motoristaId;
      } else if (v.correcao && v.cicloIdentidade) {
        identidadeCredito = identidadeDoCiclo(ciclosResumoPorId.get(v.cicloIdentidade)) ||
          v.motoristaId;
      } else {
        identidadeCredito = v.motoristaId;
      }
      var creditada = true;
      var nomeResolvido = identidadeCredito
        ? normNome(motoristaCredito)
        : resolver(motoristaCredito, v.frota);
      if (!identidadeCredito) {
        identidadeCredito = identidadeUnicaParaNome(nomeResolvido);
      }
      var d = ensure(nomeResolvido, v.frota, identidadeCredito);
      if (d) {
        d.viagens += viagensDaCarga; d.paletes += v.paletes;
        if (v.correcao) d.correcoes += viagensDaCarga;
      }
      totalCreditoMotorista += viagensDaCarga;
      viagensDetalhe.push({
        id: v.id, motorista: nomeResolvido, frota: normFrota(v.frota),
        matriculaMotorista: identidadeCredito ? identidadeCredito.matricula : '',
        turnoMotorista: identidadeCredito ? turnoRotuloMotorista(identidadeCredito.turno) : '',
        paletes: v.paletes, correcao: Boolean(v.correcao), apoio: false,
        correcaoDupla: Boolean(v.correcaoDupla),
        duplaMotorista: Boolean(duplaMotorista),
        ordemEntrega: (duplaMotorista || v.correcaoDupla) ? 1 : 0,
        creditoMotorista: creditada, aguardandoMotorista: !creditada,
        horarioMs: v.horarioMs, itens: v.itens || []
      });
      if (duplaMotorista || v.correcaoDupla) {
        var parDetalhe = duplaMotorista ? duplaMotorista.par
          : paresResumoDupla.find(function (par) {
              return par.baseId === v.cicloIdentidade;
            });
        viagensDetalhe.push({
          id: v.id + ':entrega2-motorista', viagemOperadorId: v.id,
          cicloId: parDetalhe ? parDetalhe.entrega2.id
            : (v.cicloIdentidade ? v.cicloIdentidade + '-E2' : ''),
          motorista: nomeResolvido, frota: normFrota(v.frota),
          matriculaMotorista: identidadeCredito ? identidadeCredito.matricula : '',
          turnoMotorista: identidadeCredito ? turnoRotuloMotorista(identidadeCredito.turno) : '',
          paletes: 0, correcao: Boolean(v.correcaoDupla), apoio: false,
          correcaoDupla: Boolean(v.correcaoDupla),
          duplaMotorista: Boolean(duplaMotorista), ordemEntrega: 2,
          creditoMotorista: creditada, aguardandoMotorista: !creditada,
          horarioMs: parDetalhe && parDetalhe.entrega2.inicioMs !== null &&
            parDetalhe.entrega2.inicioMs !== undefined
            ? parDetalhe.entrega2.inicioMs : v.horarioMs,
          itens: []
        });
      }
    });
    duplasAutomaticas.forEach(function (par) {
      totalDuplasMotorista += 1;
      totalCreditoMotorista += 2;
      var motoristaDupla = par.base.motorista || par.entrega2.motorista || '';
      var identidadeDupla = identidadeDoCiclo(par.base) || identidadeDoCiclo(par.entrega2);
      var nomeDupla = identidadeDupla
        ? normNome(motoristaDupla)
        : resolver(motoristaDupla, par.base.frota);
      if (!identidadeDupla) identidadeDupla = identidadeUnicaParaNome(nomeDupla);
      var dDupla = ensure(nomeDupla, par.base.frota, identidadeDupla);
      if (dDupla) dDupla.viagens += 2;
      [par.base, par.entrega2].forEach(function (cicloDupla, idx) {
        viagensDetalhe.push({
          id: 'dupla-motorista:' + cicloDupla.id,
          cicloId: cicloDupla.id,
          motorista: nomeDupla, frota: normFrota(par.base.frota),
          matriculaMotorista: identidadeDupla ? identidadeDupla.matricula : '',
          turnoMotorista: identidadeDupla ? turnoRotuloMotorista(identidadeDupla.turno) : '',
          paletes: 0, correcao: false, apoio: false,
          correcaoDupla: false, duplaMotorista: true,
          duplaSemLancamento: true, ordemEntrega: idx + 1,
          creditoMotorista: true, aguardandoMotorista: false,
          horarioMs: cicloDupla.inicioMs !== null &&
            cicloDupla.inicioMs !== undefined
            ? cicloDupla.inicioMs : cicloDupla.fimMs,
          itens: []
        });
      });
    });
    apoioCiclos.forEach(function (c) {
      var identidadeApoio = identidadeDoCiclo(c);
      var nomeResolvido = identidadeApoio
        ? normNome(c.motorista)
        : resolver(c.motorista, c.frota);
      if (!identidadeApoio) identidadeApoio = identidadeUnicaParaNome(nomeResolvido);
      var d = ensure(nomeResolvido, c.frota, identidadeApoio);
      if (d) { d.viagens += 1; d.apoio += 1; }
      totalCreditoMotorista += 1;
      viagensDetalhe.push({
        id: 'apoio:' + String(c.id_viagem || c.id_ciclo || c.id || ''),
        motorista: nomeResolvido, frota: normFrota(c.frota),
        matriculaMotorista: identidadeApoio ? identidadeApoio.matricula : '',
        turnoMotorista: identidadeApoio ? turnoRotuloMotorista(identidadeApoio.turno) : '',
        paletes: 0, correcao: false, apoio: true,
        horarioMs: c.fimMs !== null && c.fimMs !== undefined ? c.fimMs : c.inicioMs,
        itens: []
      });
    });
    return {
      totalViagens: viagensDetalhe.length,
      totalLancadas: totalLancadas,
      totalCorrecoes: totalCorrecoes,
      totalApoio: apoioCiclos.length,
      totalDuplasMotorista: totalDuplasMotorista,
      totalCreditoMotorista: totalCreditoMotorista,
      totalAguardandoMotorista: totalAguardandoMotorista,
      paletesAguardandoMotorista: paletesAguardandoMotorista,
      totalPaletes: totalPaletes,
      paletesPorModelo: paletesPorModelo,
      viagens: viagensDetalhe,
      porMotorista: porMotorista,
      // Ambiguidade real (revisao 16/12): antes retornava [] e o
      // cartao dizia "conferidas" mesmo com homonimo sem resolver.
      ambiguidades: ambiguidades,
      viagemIds: [...viagensMap.keys()],
      viagemIdsConferidas: [...viagensMap.keys()],
      pares: [],
      apoioCiclos: apoioCiclos
    };
  }

  /* Motorista DISPONÍVEL nas Frotas (frotas_patio) entra na tabela
     do relatório mesmo sem ciclo ainda — decisão do Eric
     14/12/2026: "se a frota estiver disponível ela deve contar no
     relatório". Linha nasce das Frotas (nome/frota/início), nunca
     do apontamento do operador; viagens/paletes começam zerados e
     só sobem pelo resumoViagensOperador (lançamento do operador
     + correção + apoio, creditados pelo link de identidade).
     Filtro: status DISPONIVEL, turno atual no filtro e data
     operacional do etapa_inicio (regra Turno C, corte 09:00)
     igual à data do relatório — disponível de outro dia/turno
     não vaza para o PNG. */
  function motoristasDisponiveisRelatorio(patio, opts) {
    var options = opts || {};
    var targetDate = options.targetDate || '';
    var targetShift = options.targetShift ? normTurn(options.targetShift) : 'ALL';
    var porNome = {};
    (patio || []).forEach(function (f) {
      if (String(f.status || '').toUpperCase() !== 'DISPONIVEL') return;
      var nome = normNome(f.motorista_atual);
      if (!nome) return;
      var turno = normTurn(f.turno_atual);
      if (targetShift !== 'ALL' && turno !== targetShift) return;
      var inicioMs = parseTimeMs(f.etapa_inicio);
      if (inicioMs === null) return;
      if (targetDate && operationalDate(turno, new Date(inicioMs), 9) !== targetDate) return;
      // Chave por matricula: homonimo disponivel nao funde.
      var matricula = String(f.matricula_atual || '').trim();
      var chaveNome = chaveExibicaoMotorista(nome, matricula);
      var atual = porNome[chaveNome];
      if (!atual || f.etapa_inicio < atual.inicioIso) {
        porNome[chaveNome] = {
          nome: atual ? nomePreferido(atual.nome, nome) : nome,
          matricula: matricula,
          frota: normFrota(f.frota),
          inicioIso: f.etapa_inicio, turno: turno
        };
      } else {
        atual.nome = nomePreferido(atual.nome, nome);
      }
    });
    return Object.values(porNome);
  }

  /* ---- Lote canônico: MODELO + CÓDIGO (Eric 14/12 16:37) ----
     Operador lança primeiro o modelo, depois o código do lote.
     Formato obrigatório de exibição/relatório: "EQE 540",
     "SC3HBL 30" (SC3HBL é variação do modelo base SC3: código
     "HBL 30", modelo colado no código alfabético). Nome_Lote novo
     grava já canônico; lote antigo ("562", "LOTE 01 - HA2") é
     reconhecido pela mesma chave, sem migração e sem duplicar. */
  var MODELOS_BASE = ['EQE', 'HA2', 'SA2', 'SA6', 'SC3', 'PBP'];
  function normalizarModeloBase(value) {
    var v = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!v) return '';
    if (v === 'SA2/SA6' || v === 'SA2SA6') return 'SA2/SA6'; // legado, distinto de SA2 e de SA6 até migrar
    for (var i = 0; i < MODELOS_BASE.length; i++) {
      if (v === MODELOS_BASE[i]) return MODELOS_BASE[i];
    }
    // Variação colada no modelo base (SC3HBL, EQE...): base é o
    // prefixo conhecido mais longo; o resto é código do lote.
    var bases = MODELOS_BASE.filter(function (m) { return m.indexOf('/') === -1; })
      .sort(function (a, b) { return b.length - a.length; });
    for (var j = 0; j < bases.length; j++) {
      if (v.indexOf(bases[j]) === 0 && v.length > bases[j].length) return bases[j];
    }
    return v;
  }
  function varianteModelo(value) {
    var v = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
    var base = normalizarModeloBase(v);
    if (!base || base.indexOf('/') !== -1) return '';
    return v.indexOf(base) === 0 ? v.slice(base.length) : '';
  }
  // Código limpo: maiúsculas, sem "LOTE", sem repetir o modelo
  // (com ou sem variação), separadores viram espaço, letra+número
  // colados ganham espaço ("HBL30" -> "HBL 30"). Zeros à esquerda
  // da parte numérica são removidos ("036" -> "36", "HBL 030" ->
  // "HBL 30"): mesmo modelo + mesma numeração é o mesmo lote,
  // com ou sem zero digitado (Eric 18/12/2026).
  function normalizarCodigoLote(modelo, nome) {
    var base = normalizarModeloBase(modelo);
    var variante = varianteModelo(modelo);
    var texto = String(nome || '').trim().toUpperCase()
      .replace(/[_\-\/]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!texto || texto === 'AVULSO') return texto;
    var modelos = [];
    if (base && base.indexOf('/') === -1) {
      if (variante) modelos.push(base + variante);
      modelos.push(base);
    } else if (base) modelos.push('SA2SA6');
    // Modelo repetido no fim: "01 HA2", "LOTE 01 - HA2".
    mudou = true;
    while (mudou && texto) {
      mudou = false;
      var tokens = texto.split(' ');
      var ultimo = tokens[tokens.length - 1];
      if (tokens.length > 1 && (ultimo === 'LOTE' || modelos.indexOf(ultimo) !== -1)) {
        texto = tokens.slice(0, -1).join(' '); mudou = true;
      }
    }
    // Prefixos repetidos no início (LOTE / modelo / modelo+variação),
    // colados ou separados: "EQE562", "EQE 562", "SC3HBL 30".
    var mudou = true;
    while (mudou && texto) {
      mudou = false;
      var compacto = texto.replace(/\s+/g, '');
      var prefixos = ['LOTE'].concat(modelos);
      for (var i = 0; i < prefixos.length; i++) {
        var pre = prefixos[i];
        if (compacto === pre) { texto = ''; mudou = true; break; }
        if (compacto.indexOf(pre) === 0) {
          texto = compacto.slice(pre.length); mudou = true; break;
        }
      }
    }
    texto = texto.replace(/\s+/g, '').trim();
    if (variante && texto.indexOf(variante) !== 0) texto = variante + texto;
    // Remove zeros à esquerda de cada trecho numérico, mantendo
    // ao menos um dígito: "036" -> "36", "01" -> "1", "00" -> "0",
    // "HBL030" -> "HBL30". Sem isso, "SA6 36" e "SA6 036" geravam
    // chaves diferentes e o mesmo lote nascia duplicado.
    texto = texto.replace(/(^|[A-Z])0+(\d)/g, '$1$2');
    // "HBL30" -> "HBL 30"; "540" fica como está.
    return texto.replace(/([A-Z])(\d)/g, '$1 $2').replace(/\s+/g, ' ').trim();
  }
  function normalizarLote(modelo, nome) {
    var base = normalizarModeloBase(modelo);
    var bruto = String(nome || '').trim();
    if (bruto.toUpperCase() === 'AVULSO') {
      return { modeloBase: base, codigo: 'AVULSO', nome: 'AVULSO', rotulo: 'AVULSO', chave: base + '|AVULSO' };
    }
    var codigo = normalizarCodigoLote(modelo, nome);
    if (!base || !codigo) return null;
    var nomeCanonico = /^\d/.test(codigo) ? base + ' ' + codigo : base + codigo;
    return {
      modeloBase: base, codigo: codigo, nome: nomeCanonico,
      rotulo: nomeCanonico, chave: base + '|' + nomeCanonico.toLocaleLowerCase('pt-BR')
    };
  }
  function chaveLote(modelo, nome) {
    var n = normalizarLote(modelo, nome);
    return n ? n.chave : normalizarModeloBase(modelo) + '|' + String(nome || '').trim().toLocaleLowerCase('pt-BR');
  }
  function rotuloLote(modelo, nome) {
    var n = normalizarLote(modelo, nome);
    return n ? n.rotulo : String(nome || '').trim();
  }
  function mesmoLoteCanonico(modeloA, nomeA, modeloB, nomeB) {
    return chaveLote(modeloA, nomeA) === chaveLote(modeloB, nomeB);
  }

  /* Saldo por componente com identidade canônica (14/12/2026):
     o mesmo lote pode ter linhas de saldo gravadas em grafias
     diferentes ("560" e "EQE 560") — ex.: EQE 560 Aramados altos
     com 60 recebidos numa grafia e 2 na outra. Quem fazia find()
     pegava só a primeira linha e o Cockpit mostrava Est -2
     enquanto o Estoque (nome exato do cadastro) mostrava 56.
     Aqui TODAS as linhas da chave canônica modelo+código+
     componente são fundidas somando recebido/enviado, cada
     registro uma vez (dedupe por id quando a mesma linha vem
     repetida no snapshot). Meta é teto do componente: max,
     nunca soma. */
  function chaveComponenteLote(modelo, nome, componente) {
    // Componente também é identidade canônica: 'Aramados  altos',
    // 'Aramados altos' e 'Caixárias'/'Caixarias' são o mesmo
    // material — sem isso o saldo partia em duas linhas.
    return chaveLote(modelo, nome) + '|' + normNomeChave(componente);
  }
  function agregarLinhasSaldo(linhas) {
    var vistos = {};
    var agg = null;
    (linhas || []).forEach(function (s) {
      if (!s) return;
      var id = String(s.id ?? s.ID_Saldo ?? s.id_saldo ?? '');
      if (id) {
        if (vistos[id]) return;
        vistos[id] = true;
      }
      var entrado = Number(s.Entrado_Total) || 0;
      var enviado = Number(s.Enviado_Total) || 0;
      var emEstoque = (s.Em_Estoque === null || s.Em_Estoque === undefined || s.Em_Estoque === '')
        ? entrado - enviado
        : (Number(s.Em_Estoque) || 0);
      if (!agg) {
        agg = Object.assign({}, s, {
          Nome_Lote: rotuloLote(s.Modelo_Base, s.Nome_Lote),
          Entrado_Total: 0, Enviado_Total: 0, Em_Estoque: 0,
          Meta: 0, _linhasSaldo: 0
        });
      }
      agg.Entrado_Total += entrado;
      agg.Enviado_Total += enviado;
      agg.Em_Estoque += emEstoque;
      agg.Meta = Math.max(agg.Meta, Number(s.Meta) || 0);
      agg._linhasSaldo += 1;
    });
    return agg;
  }
  function somarSaldoComponente(saldos, modelo, nome, componente) {
    var chave = chaveComponenteLote(modelo, nome, componente);
    return agregarLinhasSaldo((Array.isArray(saldos) ? saldos : []).filter(function (s) {
      return chaveComponenteLote(s.Modelo_Base, s.Nome_Lote, s.Componente) === chave;
    }));
  }
  function agruparSaldosPorComponente(saldos) {
    var grupos = {};
    (Array.isArray(saldos) ? saldos : []).forEach(function (s) {
      if (!s) return;
      var chave = chaveComponenteLote(s.Modelo_Base, s.Nome_Lote, s.Componente);
      if (!grupos[chave]) grupos[chave] = [];
      grupos[chave].push(s);
    });
    var mapa = {};
    Object.keys(grupos).forEach(function (chave) {
      mapa[chave] = agregarLinhasSaldo(grupos[chave]);
    });
    return mapa;
  }

  /* ---- Correção da conferência (14/12/2026, ajuste do Eric) ----
     Correção fica SÓ com Suporte, Liderança e Admin. Ciclo sem
     lançamento: um toque + confirmação adiciona a viagem na conta
     do motorista, SEM formulário de lote/componente/paletes e SEM
     contabilizar material. Registro guardado em config_frota
     (o banco rejeita apontamento qtd 0) e injetado na leitura
     como registro sintético (sem migração): casa com o ciclo na
     conferência (mesma frota, horário do fim do ciclo), conta 1
     viagem conferida e 0 paletes, não mexe em lote/estoque/saldo.
     ID determinístico por ciclo: toque duplo/replay não duplica.
     Lançamento sem ciclo -> corrigir a frota de TODOS os itens da
     viagem reutilizando editar_apontamento. Operador, estoquista,
     motorista e Coordenador NÃO corrigem. */
  var CORRECAO_MARCADOR = '[CORRECAO_CONFERENCIA]';
  function isCorrecaoConferencia(record) {
    if (!record) return false;
    var obs = String(record.Observacao_Auditoria || record.observacao_auditoria || '');
    if (obs.indexOf(CORRECAO_MARCADOR) !== -1) return true;
    var qtd = Number(record.Qtd_Enviada ?? record.qtd_enviada) || 0;
    return qtd === 0 &&
      !String(record.Nome_Lote || record.nome_lote || '').trim() &&
      !String(record.Modelo_Base || record.modelo_base || '').trim() &&
      String(record.ID_Apontamento || record.id_apontamento || '').indexOf('CORR-') === 0;
  }
  function podeCorrigirConferencia(perfil) {
    return ['LIDER_TURNO', 'SUPORTE_TURNO', 'ADMIN_GERAL']
      .includes(String(perfil || '').toUpperCase());
  }
  function correcaoFrotaPayloads(viagem, novaFrota) {
    var frota = normFrota(novaFrota);
    if (!viagem || !frota || frota === normFrota(viagem.frota)) return [];
    return (viagem.itens || [])
      .filter(function (i) { return i.idApontamento; })
      .map(function (i) {
        return {
          action: 'editar_apontamento',
          ID_Apontamento: i.idApontamento,
          Nome_Lote: i.lote,
          Modelo_Base: i.modelo,
          Componente: i.componente,
          Qtd_Enviada: i.paletes,
          Motorista: viagem.motorista,
          Frota: frota
        };
      });
  }

  /* Correções guardadas em config_frota (chave
     correcoes_conferencia, JSON) — o banco rejeita apontamento
     qtd 0 (apontamentos_qtd_enviada_check, screenshot 14/12
     16:37), então NENHUMA correção grava em apontamentos. Na
     leitura, cada correção vira registro sintético em memória
     (isCorrecaoConferencia) para conferência/relatório/meta/
     gráfico enxergarem igual, sem migração de banco. */
  function idCorrecaoDeterministico(cicloId) {
    var base = String(cicloId || '').trim().replace(/[^A-Za-z0-9_-]/g, '-');
    return base ? 'CORR-' + base : '';
  }
  function normalizarCorrecoes(lista) {
    // Unicidade por CICLO (Pacote 1 graves): duas correcoes com
    // IDs diferentes para o mesmo ciclo contavam 2 viagens
    // fantasmas. A correcao do ciclo ganha o ID deterministico
    // CORR-<ciclo>; ESTORNADO vence ativo (estorno nao ressuscita
    // por replay de correcao antiga com outro ID).
    var porChave = new Map();
    var ordem = [];
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      if (!c || (!c.id && !c.cicloId)) return;
      var cicloId = String(c.cicloId || '').trim();
      if (!cicloId && String(c.id || '').indexOf('CORR-') === 0) {
        cicloId = String(c.id).slice(5).trim();
      }
      var item = cicloId
        ? Object.assign({}, c, { id: idCorrecaoDeterministico(cicloId), cicloId: cicloId })
        : c;
      var chave = cicloId ? 'ciclo:' + cicloId : 'id:' + String(item.id);
      var atual = porChave.get(chave);
      if (!atual) {
        var entrada = { item: item, dupla: Boolean(c.duplaSemMaterial),
          ciclo2Id: String(c.ciclo2Id || '') };
        porChave.set(chave, entrada);
        ordem.push(entrada);
      } else {
        if (c.duplaSemMaterial) {
          atual.dupla = true;
          if (c.ciclo2Id) atual.ciclo2Id = String(c.ciclo2Id);
        }
        if (registroMaisRecente(item, atual.item, 'apontamento')) {
          atual.item = item;
        }
      }
    });
    return ordem.map(function (e) {
      // Upgrade simples -> dupla nao se perde em replay/cache:
      // se alguma copia marcou dupla, a correcao do ciclo e dupla
      // (estornado continua estornado, so nao ressuscita).
      if (e.dupla && !e.item.duplaSemMaterial) {
        return Object.assign({}, e.item, {
          duplaSemMaterial: true,
          ciclo2Id: e.ciclo2Id || e.item.ciclo2Id || ''
        });
      }
      return e.item;
    });
  }
  function mesclarCorrecao(lista, correcao) {
    var atual = normalizarCorrecoes(lista);
    var nova = normalizarCorrecoes([correcao])[0] || correcao;
    var existente = atual.find(function (c) {
      return String(c.id) === String(nova.id) ||
        (nova.cicloId && String(c.cicloId || '') === String(nova.cicloId));
    });
    if (existente) {
      // Correcao simples existente + pedido de dupla: upgrade da
      // MESMA correcao (id deterministico), sem segunda viagem.
      if (nova.duplaSemMaterial && !existente.duplaSemMaterial &&
          String(existente.status || '').toUpperCase() !== 'ESTORNADO') {
        var atualizada = Object.assign({}, existente, {
          duplaSemMaterial: true,
          ciclo2Id: String(nova.ciclo2Id || existente.ciclo2Id || ''),
          dataHora: nova.dataHora || existente.dataHora,
          horaRef: nova.horaRef || existente.horaRef
        });
        return {
          lista: atual.map(function (c) {
            return String(c.id) === String(existente.id) ? atualizada : c;
          }),
          existente: atualizada, adicionada: false, atualizada: true
        };
      }
      return { lista: atual, existente: existente, adicionada: false, atualizada: false };
    }
    atual.push(nova);
    return { lista: atual, existente: null, adicionada: true, atualizada: false };
  }
  function correcoesParaRegistros(lista) {
    return normalizarCorrecoes(lista).map(function (c) {
      return {
        ID_Apontamento: String(c.id),
        ID_Viagem: String(c.id),
        DataHora: String(c.dataHora || ''),
        Data_Ref: String(c.dataRef || ''),
        Hora_Ref: String(c.horaRef || ''),
        Operador: String(c.corrigidoPor || ''),
        Matricula_Operador: String(c.matriculaCorrigidoPor || ''),
        Turno: String(c.turno || ''),
        Nome_Lote: '', Modelo_Base: '', Componente: '', Qtd_Enviada: 0,
        Motorista: String(c.motorista || ''), Frota: String(c.frota || ''),
        Status: String(c.status || 'ENTREGUE').toUpperCase(),
        Motivo_Estorno: String(c.motivoEstorno || ''),
        Ciclo_Id: String(c.cicloId || ''),
        Ciclo2_Id: String(c.ciclo2Id || ''),
        Correcao_Dupla_Sem_Material: Boolean(c.duplaSemMaterial),
        Observacao_Auditoria: (c.cicloId ? '[CICLO:' + c.cicloId + '] ' : '') +
          CORRECAO_MARCADOR + ' ' +
          (c.duplaSemMaterial ? CORRECAO_DUPLA_MARCADOR + ' ' : '') +
          (c.duplaSemMaterial
            ? 'Dupla (2 entregas) adicionada ao motorista sem material por '
            : 'Viagem adicionada ao motorista sem material por ') +
          String(c.corrigidoPor || '') + (c.matriculaCorrigidoPor ? ' (' + c.matriculaCorrigidoPor + ')' : '') +
          (c.corrigidoEm ? ' em ' + c.corrigidoEm : '') + (c.cicloId ? ' · ciclo ' + c.cicloId : ''),
        Correcao_Config: true
      };
    });
  }
  /* Confirmacao de execucao sem ciclo (Eric 15/12): lancamento do
     operador conta, motorista esqueceu de iniciar o ciclo e a
     lideranca confirma que executou — SEM inventar horarios de
     carregamento/saida/entrega (lead time fica sem registro).
     Mora em config_frota (chave confirmacoes_sem_ciclo), auditoria
     de quem confirmou; id deterministico por viagem. */
  function normalizarConfirmacoesSemCiclo(lista) {
    var porViagem = {};
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      if (!c || !(c.viagemId || c.ID_Viagem)) return;
      var viagemId = String(c.viagemId || c.ID_Viagem);
      porViagem[viagemId] = {
        id: String(c.id || ('CONF-SEMCICLO-' + viagemId)),
        viagemId: viagemId,
        frota: normFrota(c.frota || c.Frota),
        motorista: normNome(c.motorista || c.Motorista),
        turno: String(c.turno || c.Turno || ''),
        dataRef: String(c.dataRef || c.Data_Ref || ''),
        confirmadoPor: String(c.confirmadoPor || ''),
        matriculaConfirmadoPor: String(c.matriculaConfirmadoPor || ''),
        confirmadoEm: String(c.confirmadoEm || ''),
        motivo: String(c.motivo || '')
      };
    });
    return Object.values(porViagem);
  }
  function mesclarConfirmacaoSemCiclo(lista, confirmacao) {
    var atual = normalizarConfirmacoesSemCiclo(lista);
    var novo = normalizarConfirmacoesSemCiclo([confirmacao])[0];
    if (!novo) return { lista: atual, existente: null, adicionada: false };
    var existente = atual.find(function (c) { return c.viagemId === novo.viagemId; });
    if (existente) return { lista: atual, existente: existente, adicionada: false };
    atual.push(novo);
    return { lista: atual, existente: null, adicionada: true };
  }
  // Motorista compativel para vinculo manual: primeiro nome igual
  // e sobrenome nao divergente. Nome curto do operador ('ANDRE')
  // casa com o completo do ciclo ('ANDRE SANTOS'); homonimo com
  // sobrenome diferente ('ANDRE SILVA') NAO casa.
  function motoristaCompativelVinculo(a, b) {
    var ta = normNomeChave(a).split(' ').filter(Boolean);
    var tb = normNomeChave(b).split(' ').filter(Boolean);
    if (!ta.length || !tb.length || ta[0] !== tb[0]) return false;
    var menor = Math.min(ta.length, tb.length);
    for (var i = 1; i < menor; i += 1) {
      if (ta[i] !== tb[i]) return false;
    }
    return true;
  }
  /* Vinculo ciclo x lancamento antecipado (Eric 15/12): correcao
     da viagem do motorista casando com o lancamento que o operador
     ja fez, sem duplicar material/paletes/viagem. Mora em
     config_frota (vinculos_ciclo_lancamento), auditoria de quem
     casou; unico por ciclo E por viagem. */
  function normalizarVinculosCicloLancamento(lista) {
    var porCiclo = {};
    var viagensVistas = {};
    (Array.isArray(lista) ? lista : []).forEach(function (v) {
      if (!v || !(v.cicloId || v.Ciclo_Id) || !(v.viagemId || v.ID_Viagem)) return;
      var cicloId = String(v.cicloId || v.Ciclo_Id).trim();
      var viagemId = String(v.viagemId || v.ID_Viagem).trim();
      if (!cicloId || !viagemId || /[\s\[\]:]/.test(cicloId) ||
          porCiclo[cicloId] || viagensVistas[viagemId]) return;
      viagensVistas[viagemId] = true;
      porCiclo[cicloId] = {
        id: String(v.id || ('VINC-' + cicloId)),
        cicloId: cicloId,
        viagemId: viagemId,
        frota: normFrota(v.frota || v.Frota),
        motorista: normNome(v.motorista || v.Motorista),
        turno: String(v.turno || v.Turno || ''),
        dataRef: String(v.dataRef || v.Data_Ref || ''),
        vinculadoPor: String(v.vinculadoPor || ''),
        matriculaVinculadoPor: String(v.matriculaVinculadoPor || ''),
        vinculadoEm: String(v.vinculadoEm || ''),
        motivo: String(v.motivo || '')
      };
    });
    return Object.values(porCiclo);
  }
  function mesclarVinculoCicloLancamento(lista, vinculo) {
    var atual = normalizarVinculosCicloLancamento(lista);
    var novo = normalizarVinculosCicloLancamento([vinculo])[0];
    if (!novo) return { lista: atual, existente: null, adicionada: false, conflito: null };
    var existente = atual.find(function (v) { return v.cicloId === novo.cicloId; });
    if (existente) {
      return existente.viagemId === novo.viagemId
        ? { lista: atual, existente: existente, adicionada: false, conflito: null }
        : { lista: atual, existente: null, adicionada: false, conflito: existente };
    }
    var conflitoViagem = atual.find(function (v) { return v.viagemId === novo.viagemId; });
    if (conflitoViagem) {
      return { lista: atual, existente: null, adicionada: false, conflito: conflitoViagem };
    }
    atual.push(novo);
    return { lista: atual, existente: null, adicionada: true, conflito: null };
  }
  function normalizarConfirmacoesDuplaSemCiclo(lista) {
    var porGrupo = {};
    (Array.isArray(lista) ? lista : []).forEach(function (c) {
      if (!c || !(c.grupo || c.Grupo_Dupla)) return;
      var grupo = String(c.grupo || c.Grupo_Dupla).trim();
      if (!grupo || /[\s\[\]:]/.test(grupo)) return;
      porGrupo[grupo] = {
        id: String(c.id || ('CONF-DUPLA-' + grupo)),
        grupo: grupo,
        viagemIds: Array.isArray(c.viagemIds) ? c.viagemIds.map(String) : [],
        frota: normFrota(c.frota || c.Frota),
        motorista: normNome(c.motorista || c.Motorista),
        turno: String(c.turno || c.Turno || ''),
        dataRef: String(c.dataRef || c.Data_Ref || ''),
        confirmadoPor: String(c.confirmadoPor || ''),
        matriculaConfirmadoPor: String(c.matriculaConfirmadoPor || ''),
        confirmadoEm: String(c.confirmadoEm || ''),
        motivo: String(c.motivo || '')
      };
    });
    return Object.values(porGrupo);
  }
  function mesclarConfirmacaoDuplaSemCiclo(lista, confirmacao) {
    var atual = normalizarConfirmacoesDuplaSemCiclo(lista);
    var novo = normalizarConfirmacoesDuplaSemCiclo([confirmacao])[0];
    if (!novo) return { lista: atual, existente: null, adicionada: false };
    var existente = atual.find(function (c) { return c.grupo === novo.grupo; });
    if (existente) return { lista: atual, existente: existente, adicionada: false };
    atual.push(novo);
    return { lista: atual, existente: null, adicionada: true };
  }
  function registrosComCorrecoes(records, lista) {
    var base = (Array.isArray(records) ? records : [])
      .filter(function (r) { return !(r && r.Correcao_Config); });
    var ids = new Set(base.map(function (r) { return String(r.ID_Apontamento || ''); }));
    // Apontamento de material com [CICLO:id] ja representa a
    // viagem corrigida: a sintetica config do mesmo ciclo nao
    // entra de novo na leitura (sem dobrar viagem/paletes).
    var identidadesMaterial = new Set(base
      .filter(function (r) {
        return String(r.Status || '').toUpperCase() !== 'ESTORNADO' &&
          !isCorrecaoConferencia(r);
      })
      .map(function (r) { return cicloIdIdentidadeRegistro(r); })
      .filter(Boolean));
    correcoesParaRegistros(lista).forEach(function (r) {
      if (!ids.has(r.ID_Apontamento) &&
          !(r.Ciclo_Id && identidadesMaterial.has(r.Ciclo_Id))) base.push(r);
    });
    return base;
  }


  /* Finalizar lote (Eric 14/12 18:47): sem passagem de turno com
     opcao de finalizar sem contabilizar viagens, a lideranca fecha
     o lote pelo cartao. Mora em config_frota (chave
     lotes_finalizados, JSON) — tabela lotes nao tem status alem de
     ativo SIM/NAO, e inativar apagaria o lote do snapshot/historico.
     Finalizar NAO cria viagem nem palete: saldo restante so sai de
     pendentes/cobranca/gargalo. Reabrir remove da lista. */
  function normalizarLotesFinalizados(lista) {
    var porChave = {};
    (Array.isArray(lista) ? lista : []).forEach(function (f) {
      if (!f) return;
      var canonico = normalizarLote(f.modelo || f.Modelo_Base, f.nome || f.Nome_Lote);
      if (!canonico) return;
      porChave[chaveLote(canonico.modeloBase, canonico.nome)] = {
        modelo: canonico.modeloBase,
        nome: canonico.nome,
        turno: String(f.turno || ''),
        finalizadoPor: String(f.finalizadoPor || ''),
        matriculaFinalizadoPor: String(f.matriculaFinalizadoPor || ''),
        finalizadoEm: String(f.finalizadoEm || ''),
        saldoRestante: Math.max(0, Number(f.saldoRestante) || 0)
      };
    });
    return Object.values(porChave);
  }
  function loteEstaFinalizado(lista, modelo, nome) {
    var chave = chaveLote(modelo, nome);
    return normalizarLotesFinalizados(lista).some(function (f) {
      return chaveLote(f.modelo, f.nome) === chave;
    });
  }
  function mesclarLoteFinalizado(lista, item) {
    var atual = normalizarLotesFinalizados(lista);
    var novo = normalizarLotesFinalizados([item])[0];
    if (!novo) return { lista: atual, adicionado: false };
    var chave = chaveLote(novo.modelo, novo.nome);
    if (atual.some(function (f) { return chaveLote(f.modelo, f.nome) === chave; })) {
      return { lista: atual, adicionado: false };
    }
    atual.push(novo);
    return { lista: atual, adicionado: true };
  }
  function removerLoteFinalizado(lista, modelo, nome) {
    var chave = chaveLote(modelo, nome);
    var atual = normalizarLotesFinalizados(lista);
    var filtrada = atual.filter(function (f) { return chaveLote(f.modelo, f.nome) !== chave; });
    return { lista: filtrada, removido: filtrada.length !== atual.length };
  }

  /* Separacao estoque x expedicao (Eric 16/12): lote unico do
     ESTOQUE e controle interno — nao entra em Operacao, Cockpit,
     KPI nem relatorio (geral/Pendencias/Cobranca), que mostram so
     material no piso (lote de expedicao da operacao). A operacao
     alimenta o estoque por entrada/saldo nos lotes de expedicao,
     sem criar/alterar lote unico do estoque; e lote gerado pelo
     estoque nao afeta operacao/relatorio. Sem migracao: a marca
     mora em config_frota (chave lotes_estoque, JSON, CAS igual
     lotes_finalizados). Legado sem marca = expedicao/piso (nada
     some do relatorio). Codigo modelo+numero e unico entre os
     dois tipos: apontamento/entrada/saldo nao tem coluna de tipo,
     entao o mesmo codigo nos dois lados misturaria os saldos —
     criar um tipo com codigo do outro e bloqueado no db.js. */
  function normalizarLotesEstoque(lista) {
    var porChave = {};
    (Array.isArray(lista) ? lista : []).forEach(function (f) {
      if (!f) return;
      var canonico = normalizarLote(f.modelo || f.Modelo_Base, f.nome || f.Nome_Lote);
      if (!canonico) return;
      porChave[chaveLote(canonico.modeloBase, canonico.nome)] = {
        modelo: canonico.modeloBase,
        nome: canonico.nome,
        idLote: String(f.idLote || f.ID_Lote || ''),
        turno: String(f.turno || ''),
        criadoPor: String(f.criadoPor || ''),
        matriculaCriadoPor: String(f.matriculaCriadoPor || ''),
        criadoEm: String(f.criadoEm || '')
      };
    });
    return Object.values(porChave);
  }
  function loteEhEstoque(lista, modelo, nome) {
    var chave = chaveLote(modelo, nome);
    if (!chave) return false;
    return normalizarLotesEstoque(lista).some(function (f) {
      return chaveLote(f.modelo, f.nome) === chave;
    });
  }
  function mesclarLoteEstoque(lista, item) {
    var atual = normalizarLotesEstoque(lista);
    var novo = normalizarLotesEstoque([item])[0];
    if (!novo) return { lista: atual, adicionado: false };
    var chave = chaveLote(novo.modelo, novo.nome);
    if (atual.some(function (f) { return chaveLote(f.modelo, f.nome) === chave; })) {
      return { lista: atual, adicionado: false };
    }
    atual.push(novo);
    return { lista: atual, adicionado: true };
  }
  function removerLoteEstoque(lista, modelo, nome) {
    var chave = chaveLote(modelo, nome);
    var atual = normalizarLotesEstoque(lista);
    var filtrada = atual.filter(function (f) { return chaveLote(f.modelo, f.nome) !== chave; });
    return { lista: filtrada, removido: filtrada.length !== atual.length };
  }

  /* Chave de EXIBICAO do motorista (Eric 16/12): ranking, Frotas,
     relatorio/PNG e produtividade agrupam por matricula quando ela
     existe — homonimo de nome completo identico vira duas linhas,
     sem mudar o visual (nome exibido igual, matricula nao aparece
     na tela do operador nem no relatorio). Sem matricula (legado),
     chave historica pelo nome resolvido. */
  function chaveExibicaoMotorista(nome, matricula) {
    var mat = String(matricula || '').trim();
    if (matriculaMotoristaValida(mat)) return 'MAT:' + mat;
    var chaveNome = normNomeChave(nome);
    return chaveNome ? 'NOME:' + chaveNome : '';
  }

  /* Material finalizado por componente (Eric 15/12 18:43; sem finalizar lote):
     igual finalizar lote, mas por lote+componente. Material que
     acabou de verdade nao fica cobrando recebimento, nao aparece
     como pendente/divergencia e nao aceita lancamento novo — e
     isso que evita a viagem fantasma (operador lancando material
     que ja nao existe so para fechar a meta). Mora em config_frota
     (chave materiais_finalizados, JSON), sem migracao, com
     auditoria de quem/quando/saldo. Finalizar NAO cria viagem nem
     lancamento, mas COMPLETA o saldo de saida ate a meta na
     leitura (Eric 14/12 19:18): Piso/progresso/KPI/relatorio
     contam meta/meta; recebido acompanha a saida completada para
     em estoque/falta receber nao negativarem. Reabrir remove da
     lista, libera lancamento e volta ao saldo real lancado. */
  function normalizarMateriaisFinalizados(lista) {
    var porChave = {};
    (Array.isArray(lista) ? lista : []).forEach(function (f) {
      if (!f) return;
      var canonico = normalizarLote(f.modelo || f.Modelo_Base, f.nome || f.Nome_Lote);
      var componente = String(f.componente || f.Componente || '').trim().replace(/\s+/g, ' ');
      if (!canonico || !componente) return;
      porChave[chaveComponenteLote(canonico.modeloBase, canonico.nome, componente)] = {
        modelo: canonico.modeloBase,
        nome: canonico.nome,
        componente: componente,
        turno: String(f.turno || ''),
        turnoOrigem: String(f.turnoOrigem || f.Turno_Origem || ''),
        finalizadoPor: String(f.finalizadoPor || ''),
        matriculaFinalizadoPor: String(f.matriculaFinalizadoPor || ''),
        finalizadoEm: String(f.finalizadoEm || ''),
        saldoRestante: Math.max(0, Number(f.saldoRestante) || 0),
        emEstoque: Number(f.emEstoque) || 0
      };
    });
    return Object.values(porChave);
  }

  /* Saldo efetivo do componente: finalizado completa a saida ate
     a meta (sem viagem fantasma/lancamento); recebido sobe junto
     so ate cobrir a saida completada, em estoque nunca negativo
     por causa da finalizacao (excesso real acima da meta fica).
     Nao finalizado devolve os numeros reais intactos. */
  function saldoSaidaComponente(item) {
    var meta = Math.max(0, Number(item && item.meta) || 0);
    var sentReal = Number(item && (item.sent !== undefined ? item.sent : item.enviado)) || 0;
    var receivedReal = Number(item && (item.received !== undefined ? item.received : item.entrado)) || 0;
    if (!item || !item.finalizado) {
      return {
        meta: meta, sent: sentReal, received: receivedReal,
        sentReal: sentReal, receivedReal: receivedReal, complemento: 0,
        stock: receivedReal - sentReal,
        balance: Math.max(0, meta - sentReal),
        missingReceive: Math.max(0, meta - receivedReal)
      };
    }
    var sent = Math.max(sentReal, meta);
    var received = Math.max(receivedReal, sent);
    return {
      meta: meta, sent: sent, received: received,
      sentReal: sentReal, receivedReal: receivedReal,
      complemento: Math.max(0, sent - sentReal),
      stock: received - sent, balance: 0, missingReceive: 0
    };
  }
  function materialEstaFinalizado(lista, modelo, nome, componente) {
    var chave = chaveComponenteLote(modelo, nome, componente);
    return normalizarMateriaisFinalizados(lista).some(function (f) {
      return chaveComponenteLote(f.modelo, f.nome, f.componente) === chave;
    });
  }
  function mesclarMaterialFinalizado(lista, item) {
    var atual = normalizarMateriaisFinalizados(lista);
    var novo = normalizarMateriaisFinalizados([item])[0];
    if (!novo) return { lista: atual, adicionado: false };
    var chave = chaveComponenteLote(novo.modelo, novo.nome, novo.componente);
    if (atual.some(function (f) {
      return chaveComponenteLote(f.modelo, f.nome, f.componente) === chave;
    })) {
      return { lista: atual, adicionado: false };
    }
    atual.push(novo);
    return { lista: atual, adicionado: true };
  }
  function removerMaterialFinalizado(lista, modelo, nome, componente) {
    var chave = chaveComponenteLote(modelo, nome, componente);
    var atual = normalizarMateriaisFinalizados(lista);
    var filtrada = atual.filter(function (f) {
      return chaveComponenteLote(f.modelo, f.nome, f.componente) !== chave;
    });
    return { lista: filtrada, removido: filtrada.length !== atual.length };
  }

  /* Passagem de turno (Eric 21/12/2026): lote comecado num turno
     e finalizado pelo proximo conta para quem finalizou. O
     fechamento do lote e o registro de finalizar lote; sem ele,
     vale a ULTIMA finalizacao de material (quem fechou o ultimo
     componente). finalizadoNoTurnoData responde se houve alguma
     finalizacao (lote ou material) daquele turno naquela data
     operacional — e o que faz o lote herdado aparecer no
     Cockpit/PNG de quem finalizou mesmo sem lancamento dele. */
  function fechamentoLote(lotesFinalizados, materiaisFinalizados, modelo, nome) {
    var chave = chaveLote(modelo, nome);
    if (!chave) return null;
    var lote = normalizarLotesFinalizados(lotesFinalizados).find(function (f) {
      return chaveLote(f.modelo, f.nome) === chave;
    });
    if (lote) return { turno: lote.turno, em: lote.finalizadoEm, tipo: 'lote' };
    var mats = normalizarMateriaisFinalizados(materiaisFinalizados).filter(function (f) {
      return chaveLote(f.modelo, f.nome) === chave;
    });
    if (!mats.length) return null;
    var ultimo = mats.reduce(function (a, b) {
      return String(b.finalizadoEm || '') > String(a.finalizadoEm || '') ? b : a;
    });
    return { turno: ultimo.turno, em: ultimo.finalizadoEm, tipo: 'material' };
  }
  function finalizadoNoTurnoData(lotesFinalizados, materiaisFinalizados, modelo, nome, turno, data) {
    var chave = chaveLote(modelo, nome);
    var turnoAlvo = normTurn(turno);
    if (!chave || !turnoAlvo || turnoAlvo === 'ALL') return false;
    var registros = normalizarLotesFinalizados(lotesFinalizados)
      .concat(normalizarMateriaisFinalizados(materiaisFinalizados))
      .filter(function (f) { return chaveLote(f.modelo, f.nome) === chave; });
    return registros.some(function (f) {
      if (normTurn(f.turno) !== turnoAlvo) return false;
      if (!data) return true;
      var quando = new Date(f.finalizadoEm || '');
      if (Number.isNaN(quando.getTime())) return false;
      return operationalDate(f.turno, quando, 9) === data;
    });
  }

  /* Origem herdada do lote (Eric 15/12 18:21): vale a ORIGEM, nao
     a ultima movimentacao. Lote do turno anterior que o turno
     atual ja movimentou continua herdado — olhar so a ultima
     movimentacao fazia o botao "Finalizar material do turno
     anterior" sumir assim que o turno atual lancava algo nele.
     Origem = turno vinculado diferente do atual ou turno da
     PRIMEIRA movimentacao (entrada/lancamento) diferente. */
  function turnoOrigemHerdadoLote(lot, movimentos, turnoAtual) {
    var atual = normTurn(turnoAtual);
    if (!lot || atual === 'ALL') return '';
    var vinculado = normTurn(lot.Turno_Vinculado || lot.turno_vinculado || lot.shift);
    if (vinculado !== 'ALL' && vinculado !== atual) return vinculado;
    var ordenados = (Array.isArray(movimentos) ? movimentos : [])
      .filter(function (m) { return m && normTurn(m.turno || m.Turno) !== 'ALL'; })
      .slice()
      .sort(function (a, b) {
        return String(a.dataHora || a.DataHora || '').localeCompare(String(b.dataHora || b.DataHora || ''));
      });
    if (!ordenados.length) return '';
    var primeiro = normTurn(ordenados[0].turno || ordenados[0].Turno);
    return primeiro !== atual ? primeiro : '';
  }

  /* Progresso efetivo do lote (Eric 15/12 18:21): finalizar o
     LOTE completa o progresso de todos os componentes ate a meta
     na leitura — igual material finalizado — para o cartao e o
     relatorio mostrarem 100%. Nao cria viagem nem palete no KPI
     (paletes seguem vindo dos lancamentos do operador); sentReal
     guarda o lancado de verdade e reabrir volta ao real. */
  function progressoEfetivoLote(items, loteFinalizado) {
    var meta = 0, sent = 0, received = 0, sentReal = 0, balance = 0, missingReceive = 0;
    (Array.isArray(items) ? items : []).forEach(function (c) {
      var saldo = saldoSaidaComponente({
        meta: c.meta, sent: c.sent, received: c.received,
        finalizado: Boolean(c.finalizado || loteFinalizado)
      });
      meta += saldo.meta;
      sent += saldo.sent;
      received += saldo.received;
      sentReal += saldo.sentReal;
      balance += saldo.balance;
      missingReceive += saldo.missingReceive;
    });
    return {
      meta: meta, sent: sent, received: received, sentReal: sentReal,
      balance: balance, missingReceive: missingReceive,
      pctSent: meta > 0 ? Math.min(100, Math.round((sent / meta) * 100)) : 0,
      pctReceived: meta > 0 ? Math.min(100, Math.round((received / meta) * 100)) : 0
    };
  }

  /* Cadastro de modelos aberto (Eric 14/12 17:12): criar modelo novo
     e editar componentes/metas. Validação única tela + camada de
     dados. Nome normalizado maiúsculo sem espaços; modelo que começa
     com base conhecida + resto (EQE2) é variação da base, não modelo
     novo — recusado para não casar com o modelo errado. Componentes
     1 a 4, meta inteira positiva, sem componente repetido. */
  function chaveTextoCadastro(value) {
    return String(value || '').trim().toLocaleLowerCase('pt-BR')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  }
  function validarCadastroModelo(nome, componentes, existentes, novo) {
    var modelo = String(nome || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9][A-Z0-9\/-]{1,19}$/.test(modelo)) {
      return { ok: false, erro: 'Nome do modelo inválido: use letras e números, sem espaços (ex.: SA6, EQE, PBP).' };
    }
    if (modelo === 'AVULSO' || modelo === 'SA2/SA6') {
      return { ok: false, erro: 'Este nome é reservado/legado e não pode ser cadastrado como modelo novo.' };
    }
    if (normalizarModeloBase(modelo) !== modelo) {
      return { ok: false, erro: modelo + ' seria lido como variação de ' + normalizarModeloBase(modelo) + '. Escolha um nome que não comece com modelo existente.' };
    }
    var lista = Array.isArray(existentes) ? existentes : [];
    var jaExiste = lista.some(function (m) {
      return normalizarModeloBase(m && (m.Modelo_Base || m.modelo_base || m)) === modelo;
    });
    if (novo && jaExiste) {
      return { ok: false, erro: 'Modelo ' + modelo + ' já existe. Selecione ele na lista para editar componentes e metas.' };
    }
    var brutos = Array.isArray(componentes) ? componentes : [];
    var limpos = [];
    var vistos = {};
    for (var i = 0; i < brutos.length; i++) {
      var nomeComp = String((brutos[i] && (brutos[i].Nome || brutos[i].name)) || '').trim().replace(/\s+/g, ' ');
      var metaBruta = brutos[i] ? (brutos[i].Meta !== undefined ? brutos[i].Meta : brutos[i].meta) : '';
      var meta = metaBruta === '' || metaBruta === null || metaBruta === undefined ? 0 : Number(metaBruta);
      if (!nomeComp && meta === 0) continue;
      if (!nomeComp) return { ok: false, erro: 'Componente ' + (i + 1) + ': informe o nome do material.' };
      if (!Number.isInteger(meta) || meta <= 0) {
        return { ok: false, erro: 'Componente "' + nomeComp + '": meta deve ser número inteiro maior que zero.' };
      }
      var chave = chaveTextoCadastro(nomeComp);
      if (vistos[chave]) return { ok: false, erro: 'Componente repetido: "' + nomeComp + '". Cada material entra uma vez.' };
      vistos[chave] = true;
      limpos.push({ Nome: nomeComp, Meta: meta });
    }
    if (limpos.length < 1 || limpos.length > 4) {
      return { ok: false, erro: 'Informe de 1 a 4 componentes com nome e meta.' };
    }
    return {
      ok: true,
      Modelo_Base: modelo,
      Componentes: limpos,
      Total_Meta: limpos.reduce(function (sum, c) { return sum + c.Meta; }, 0),
      jaExiste: jaExiste
    };
  }


  /* CARREGANDO inferido (Eric 16/12): operador lancou a viagem e
     o motorista ainda nao tocou SAIR -> painel/motorista mostram
     CARREGANDO com relogio desde o lancamento, SEM gravar status
     nem ciclo (esquecimento nao trava; SAIR fecha o carregamento
     com esse horario). Lancamento consumido nao ressuscita:
     ciclo do mesmo motorista/frota que saiu depois do lancamento,
     ou lancamento feito durante/depois de um ciclo ja concluido,
     nao vira carregando da proxima viagem. Identidade: marcador
     de matricula manda; legado sem marcador exige nome compativel
     na mesma frota/turno. So leitura: contagem/lead intactos. */
  function carregandoInferidoPorFrota(frotas, apontamentos, ciclos, opts) {
    var opcoes = opts || {};
    var agoraMs = Number.isFinite(Number(opcoes.nowMs)) ? Number(opcoes.nowMs) : Date.now();
    var dataRefFiltro = String(opcoes.dataRef || '');
    var resultado = {};
    var ciclosLimpos = dedupeCiclos(ciclos || []);
    // Agrupa itens do lancamento por ID_Viagem (mais cedo manda).
    var porViagem = {};
    dedupeApontamentos(apontamentos || []).forEach(function (r) {
      if (!r || String(r.Status || r.status || '').toUpperCase() === 'ESTORNADO') return;
      if (isCorrecaoConferencia(r) || isCorrecaoDuplaSemMaterial(r)) return;
      var idViagem = String(r.ID_Viagem || r.id_viagem || r.ID_Apontamento || r.id_apontamento || '').trim();
      var ms = parseTimeMs(r.DataHora || r.data_hora);
      if (!idViagem || ms === null) return;
      var atual = porViagem[idViagem];
      if (!atual) {
        atual = porViagem[idViagem] = {
          idViagem: idViagem, desdeMs: ms, registro: r, paletes: 0, lotes: []
        };
      }
      if (ms < atual.desdeMs) { atual.desdeMs = ms; atual.registro = r; }
      atual.paletes += Number(r.Qtd_Enviada ?? r.qtd_enviada) || 0;
      var lote = String(r.Nome_Lote || r.nome_lote || '').trim();
      if (lote && atual.lotes.indexOf(lote) < 0) atual.lotes.push(lote);
    });
    var lancamentos = Object.values(porViagem);

    (Array.isArray(frotas) ? frotas : []).forEach(function (f) {
      var codigo = normFrota(f && f.frota);
      var status = String((f && f.status) || '').trim().toUpperCase();
      if (!codigo || resultado[codigo]) return;
      if (status !== 'DISPONIVEL' && status !== 'RETORNANDO') return;
      var matriculaFrota = String((f && f.matricula_atual) || '').trim();
      var nomeFrota = String((f && f.motorista_atual) || '').trim();
      var turnoFrota = normTurn(f && f.turno_atual);
      if ((!matriculaFrota && !nomeFrota) || turnoFrota === 'ALL') return;

      var candidatos = lancamentos.filter(function (l) {
        var r = l.registro;
        if (normFrota(r.Frota || r.frota) !== codigo) return false;
        if (normTurn(r.Turno || r.turno) !== turnoFrota) return false;
        var dataRef = dataOperacionalRegistro(r.Data_Ref || r.data_ref, r.Turno || r.turno, l.desdeMs);
        if (dataRefFiltro && dataRef !== dataRefFiltro) return false;
        if (l.desdeMs > agoraMs + 5 * 60000) return false;
        if (agoraMs - l.desdeMs > 12 * 3600000) return false;
        var marcador = parseMarcadorMotoristaId(r);
        if (marcador && matriculaFrota) {
          if (marcador.matricula !== matriculaFrota) return false;
        } else if (!motoristaCompativelVinculo(r.Motorista || r.motorista, nomeFrota)) {
          return false;
        }
        // Consumido por ciclo do mesmo motorista/frota/turno:
        // saiu depois do lancamento, ou lancamento caiu dentro
        // de um ciclo (inicio..fim+60min) ja existente.
        var consumido = ciclosLimpos.some(function (c) {
          if (normFrota(c.frota) !== codigo) return false;
          if (normTurn(c.turno) !== turnoFrota) return false;
          var matCiclo = String(c.matricula || '').trim();
          var mesmoMotorista = (matCiclo && matriculaFrota)
            ? matCiclo === matriculaFrota
            : motoristaCompativelVinculo(c.motorista, nomeFrota);
          if (!mesmoMotorista) return false;
          var inicioMs = parseTimeMs(c.inicio_carregamento);
          var saidaMs = parseTimeMs(c.saida_rota);
          var fimMs = parseTimeMs(c.fim_entrega);
          if (saidaMs !== null && saidaMs >= l.desdeMs - 60000) return true;
          if (inicioMs !== null && fimMs !== null
              && l.desdeMs >= inicioMs - 60000 && l.desdeMs <= fimMs + 3600000) return true;
          return false;
        });
        return !consumido;
      }).sort(function (a, b) { return a.desdeMs - b.desdeMs; });

      if (!candidatos.length) return;
      var primeiro = candidatos[0];
      resultado[codigo] = {
        frota: codigo,
        statusInferido: 'CARREGANDO',
        desdeMs: primeiro.desdeMs,
        desdeIso: new Date(primeiro.desdeMs).toISOString(),
        idViagemLancamento: primeiro.idViagem,
        lancamentosPendentes: candidatos.length,
        paletes: candidatos.reduce(function (soma, l) { return soma + l.paletes; }, 0),
        lotes: candidatos.reduce(function (acc, l) {
          l.lotes.forEach(function (lote) { if (acc.indexOf(lote) < 0) acc.push(lote); });
          return acc;
        }, []),
        motorista: nomeFrota,
        matricula: matriculaFrota,
        turno: turnoFrota
      };
    });
    return resultado;
  }

  /* Fonte unica "em viagem x parada" (Eric 15/12 22:10): quem
     esta em processo e a FROTA, nao o ciclo solto. Em viagem =
     viagem_atual_id preenchida + status CARREGANDO, EM_ROTA,
     DESCARREGANDO ou RETORNANDO. Ciclo EM_CURSO que nao e a
     viagem atual de uma frota em viagem e orfao (caso Frota 12:
     ciclo das 15:48 aberto com a frota ja em outra viagem) —
     fica fora de toda contagem e vira alerta de saneamento para
     a lideranca, sem fechar nada sozinho. Entrega 2 aguardando
     e subitem da dupla: nao vira segunda frota em processo.
     Categorias fecham no total: emViagem + disponiveis +
     aguardando + manutencao (+ outros, so status fora do
     catalogo ou etapa ativa sem viagem_atual_id). */
  var STATUS_EM_VIAGEM = ['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'];
  function resumoEstadoFrotas(frotas, ciclos, opts) {
    var opcoes = opts || {};
    var turnoFiltro = normTurn(opcoes.turno || 'ALL');
    var porCodigo = {};
    var itens = [];
    (Array.isArray(frotas) ? frotas : []).forEach(function (f) {
      var codigo = String((f && f.frota) || '').trim().toUpperCase();
      if (!codigo || porCodigo[codigo]) return;
      var status = String((f && f.status) || '').trim().toUpperCase();
      var viagemAtualId = String((f && f.viagem_atual_id) || '').trim();
      var emViagem = Boolean(viagemAtualId && STATUS_EM_VIAGEM.indexOf(status) >= 0);
      var categoria = emViagem ? 'emViagem'
        : status === 'DISPONIVEL' ? 'disponiveis'
        : status === 'AGUARDANDO_TURNO' ? 'aguardando'
        : status === 'MANUTENCAO' ? 'manutencao'
        : 'outros';
      var item = {
        frota: codigo,
        status: status,
        categoria: categoria,
        emViagem: emViagem,
        viagemAtualId: viagemAtualId,
        motorista: String((f && f.motorista_atual) || '').trim(),
        matricula: String((f && f.matricula_atual) || '').trim(),
        turnoAtual: normTurn(f && f.turno_atual),
        entrega2Aguardando: false,
        entrega2Atual: Boolean(emViagem && /-E2$/.test(viagemAtualId))
      };
      porCodigo[codigo] = item;
      itens.push(item);
    });

    var resumo = {
      total: itens.length,
      emViagem: 0,
      disponiveis: 0,
      aguardando: 0,
      manutencao: 0,
      outros: 0,
      entregas2Aguardando: 0,
      entregas2EmViagem: 0,
      orfaos: [],
      itens: itens,
      porMotoristaEmViagem: {}
    };
    itens.forEach(function (item) {
      resumo[item.categoria] += 1;
      if (item.entrega2Atual) resumo.entregas2EmViagem += 1;
      if (item.emViagem && item.motorista) {
        var chaveNome = chaveExibicaoMotorista(item.motorista, item.matricula);
        resumo.porMotoristaEmViagem[chaveNome] =
          (resumo.porMotoristaEmViagem[chaveNome] || 0) + 1;
      }
    });

    var vistosCiclo = {};
    (Array.isArray(ciclos) ? ciclos : []).forEach(function (c) {
      if (!c) return;
      var statusCiclo = String(c.status || '').trim().toUpperCase();
      if (statusCiclo !== 'EM_CURSO' && statusCiclo !== 'AGUARDANDO_ENTREGA2') return;
      var id = String(c.id_viagem || '').trim();
      if (!id || vistosCiclo[id]) return;
      vistosCiclo[id] = true;
      var codigo = String(c.frota || '').trim().toUpperCase();
      var item = codigo ? porCodigo[codigo] : null;
      // Fora do recorte de turno da tela nao alerta aqui; o
      // orfao aparece no turno dele e em Todos os Turnos.
      var turnoCiclo = normTurn(c.turno);
      if (turnoFiltro !== 'ALL' && turnoCiclo !== 'ALL' && turnoCiclo !== turnoFiltro) return;
      if (turnoFiltro !== 'ALL' && codigo && !item) return;

      // Ligado = e a viagem atual da frota em viagem, ou esta
      // parada aguardando turno com a carga (passagem): nao e
      // orfao, so nao conta em viagem. Disponivel/manutencao
      // com ciclo aberto antigo e inconsistencia: orfao.
      var frotaLigada = Boolean(item && (item.emViagem || item.status === 'AGUARDANDO_TURNO'));
      var ligado = false;
      if (statusCiclo === 'EM_CURSO') {
        ligado = Boolean(frotaLigada && item.viagemAtualId === id);
      } else if (frotaLigada && item.viagemAtualId === id) {
        ligado = true;
      } else if (frotaLigada && item.viagemAtualId + '-E2' === id) {
        ligado = true;
        if (item.emViagem && !item.entrega2Aguardando) {
          item.entrega2Aguardando = true;
          resumo.entregas2Aguardando += 1;
        }
      }
      if (!ligado) {
        resumo.orfaos.push({
          id_viagem: id,
          frota: codigo,
          motorista: String(c.motorista || '').trim(),
          turno: turnoCiclo,
          status: statusCiclo,
          data_ref: String(c.data_ref || ''),
          hora_inicio: String(c.hora_inicio || c.hora_saida || '')
        });
      }
    });
    return resumo;
  }

  /* ---- Tempos fonte unica (Eric 16/12/2026) ----
     Lead principal = SAIR (saida_rota) -> CONCLUIR (fim_entrega),
     recalculado dos timestamps, nunca dos min_* gravados (que
     misturavam carregamento/retorno). Marco faltante, zero ou
     fora de ordem = "nao medido": fora da media, nunca zero
     diluindo. Ciclo instantaneo (<5 min) = conferir tempos,
     fora da media. Cobertura = medidos/concluidos, para a tela
     mostrar sobre quantas viagens a media foi calculada.
     Horas do motorista: pareia INICIO->PASSAGEM e soma so os
     intervalos reais cortados pela janela do turno (caso Angelo
     Frota 19: 08:53-08:56 + 14:44-23:02 no Turno B = 8h18, nao
     14h09 do primeiro INICIO a ultima PASSAGEM).
     Identidade: matricula separa homonimos; linha legada sem
     matricula funde na matricula conhecida quando o nome
     resolvido e unico entre as linhas com matricula. */
  var LEAD_MINIMO_MEDIDO_MIN = 5;
  function minutosEntre(inicioMs, fimMs) {
    if (inicioMs === null || fimMs === null || fimMs <= inicioMs) return null;
    return (fimMs - inicioMs) / 60000;
  }
  function mediaOuNull(soma, qtd) {
    return qtd > 0 ? Math.round(soma / qtd) : null;
  }
  function novoResumoTempos(nome, matricula, frota) {
    return {
      nome: nome || '', matricula: matricula || '', frota: frota || '',
      ciclosConcluidos: 0, leadMedidos: 0, leadSomaMin: 0, leadMedioMin: null,
      coberturaLead: null, atrasos50: 0, conferirTempos: 0,
      carregamentoMedidos: 0, carregamentoSomaMin: 0, carregamentoMedioMin: null,
      transitoMedidos: 0, transitoSomaMin: 0, transitoMedioMin: null,
      descargaMedidos: 0, descargaSomaMin: 0, descargaMedioMin: null,
      retornoMedidos: 0, retornoSomaMin: 0, retornoMedioMin: null,
      horasMin: null, inicioIso: '', passagemIso: '', semPassagem: false,
      intervalos: []
    };
  }
  function fecharMediasTempos(r) {
    r.leadMedioMin = mediaOuNull(r.leadSomaMin, r.leadMedidos);
    r.coberturaLead = r.ciclosConcluidos > 0
      ? { medidos: r.leadMedidos, total: r.ciclosConcluidos } : null;
    r.carregamentoMedioMin = mediaOuNull(r.carregamentoSomaMin, r.carregamentoMedidos);
    r.transitoMedioMin = mediaOuNull(r.transitoSomaMin, r.transitoMedidos);
    r.descargaMedioMin = mediaOuNull(r.descargaSomaMin, r.descargaMedidos);
    r.retornoMedioMin = mediaOuNull(r.retornoSomaMin, r.retornoMedidos);
    return r;
  }
  function resumoTemposMotoristas(ciclos, eventos, opts) {
    var opcoes = opts || {};
    var targetDate = String(opcoes.targetDate || '');
    var targetShift = normTurn(opcoes.targetShift || 'ALL');
    var agoraMs = opcoes.agora ? parseTimeMs(opcoes.agora) : Date.now();
    if (agoraMs === null) agoraMs = Date.now();
    var presente = opcoes.presente !== false;
    var fechado = Boolean(opcoes.fechado);
    var resolver = typeof opcoes.resolverNome === 'function'
      ? opcoes.resolverNome : function (nome) { return String(nome || '').trim().toUpperCase(); };
    var noRecorte = function (dataRef, turno) {
      if (targetDate && String(dataRef || '') !== targetDate) return false;
      return targetShift === 'ALL' || normTurn(turno) === targetShift;
    };
    var porChave = {};
    var ordem = [];
    var ensure = function (nome, matricula, frota) {
      var mat = String(matricula || '').trim();
      var nomeResolvido = resolver(nome, frota, mat) || String(nome || '').trim().toUpperCase();
      if (!nomeResolvido && !mat) return null;
      var chave = mat ? 'MAT:' + mat : 'NOME:' + normNomeChave(nomeResolvido);
      if (!porChave[chave]) {
        porChave[chave] = novoResumoTempos(nomeResolvido, mat, frota);
        ordem.push(chave);
      }
      var r = porChave[chave];
      if (!r.nome && nomeResolvido) r.nome = nomeResolvido;
      if (!r.frota && frota) r.frota = frota;
      return r;
    };

    var conferir = [];
    var atrasadas = [];
    dedupeCiclos(ciclos).forEach(function (c) {
      if (!c || String(c.status || '').trim().toUpperCase() !== 'CONCLUIDA') return;
      if (!noRecorte(c.data_ref, c.turno)) return;
      var apoio = isCicloApoio(c);
      var apoioAutomatico = apoio && (c.min_total === null || c.min_total === undefined
        || String(c.ocorrencia || '').includes('[PASSAGEM AUTOMÁTICA'));
      if (apoioAutomatico) return;
      var r = ensure(c.motorista, c.matricula, c.frota);
      if (!r) return;
      if (c.frota) r.frota = c.frota;
      r.ciclosConcluidos += 1;
      var inicioMs = parseTimeMs(c.inicio_carregamento);
      var saidaMs = parseTimeMs(c.saida_rota);
      var chegadaMs = parseTimeMs(c.chegada_descarga);
      var fimMs = parseTimeMs(c.fim_entrega);
      var retornoMs = parseTimeMs(c.fim_retorno);
      // Apoio legado gravava saida=chegada=fim: o lead real e
      // inicio->fim e transito/descarga nao foram medidos.
      var apoioLegado = apoio && saidaMs !== null && fimMs !== null
        && saidaMs === fimMs && inicioMs !== null && inicioMs < fimMs;
      var leadMin = apoioLegado ? minutosEntre(inicioMs, fimMs)
        : minutosEntre(saidaMs, fimMs);
      var foraDeOrdem = (inicioMs !== null && saidaMs !== null && saidaMs < inicioMs)
        || (saidaMs !== null && chegadaMs !== null && chegadaMs < saidaMs)
        || (chegadaMs !== null && fimMs !== null && fimMs < chegadaMs)
        || (fimMs !== null && retornoMs !== null && retornoMs < fimMs);
      if (leadMin === null || leadMin < LEAD_MINIMO_MEDIDO_MIN || foraDeOrdem) {
        r.conferirTempos += 1;
        conferir.push({
          id_viagem: String(c.id_viagem || ''), frota: String(c.frota || ''),
          motorista: r.nome, matricula: r.matricula,
          motivo: leadMin === null ? 'sem marco de saida/conclusao'
            : foraDeOrdem ? 'marcos fora de ordem' : 'ciclo instantaneo'
        });
      } else {
        r.leadMedidos += 1;
        r.leadSomaMin += leadMin;
        if (leadMin >= 50) {
          r.atrasos50 += 1;
          atrasadas.push({
            id_viagem: String(c.id_viagem || ''), frota: String(c.frota || ''),
            motorista: r.nome, matricula: r.matricula, turno: normTurn(c.turno),
            rota: String(c.origem || '?') + ' → ' + String(c.destino || '?'),
            leadMin: Math.round(leadMin),
            transitoMin: minutosEntre(saidaMs, chegadaMs),
            descargaMin: minutosEntre(chegadaMs, fimMs),
            retornoMin: minutosEntre(fimMs, retornoMs),
            ocorrencia: String(c.ocorrencia || c.descricao_ocorrencia || ''),
            fimEntrega: String(c.fim_entrega || '')
          });
        }
        var carregMin = apoio ? null : minutosEntre(inicioMs, saidaMs);
        if (carregMin !== null) { r.carregamentoMedidos += 1; r.carregamentoSomaMin += carregMin; }
        var transitoMin = apoioLegado ? null : minutosEntre(saidaMs, chegadaMs);
        if (transitoMin !== null) { r.transitoMedidos += 1; r.transitoSomaMin += transitoMin; }
        var descargaMin = apoioLegado ? null : minutosEntre(chegadaMs, fimMs);
        if (descargaMin !== null) { r.descargaMedidos += 1; r.descargaSomaMin += descargaMin; }
        var retornoMin = minutosEntre(fimMs, retornoMs);
        if (retornoMin !== null) { r.retornoMedidos += 1; r.retornoSomaMin += retornoMin; }
      }
    });

    // Horas: intervalos INICIO->PASSAGEM cortados na janela.
    var eventosPorChave = {};
    (Array.isArray(eventos) ? eventos : []).forEach(function (e) {
      if (!e || !noRecorte(e.data_operacional, e.turno)) return;
      var tipo = String(e.tipo || '').trim().toUpperCase();
      if (tipo !== 'INICIO' && tipo !== 'PASSAGEM') return;
      var ms = parseTimeMs(e.registrado_em);
      if (ms === null) return;
      var r = ensure(e.motorista, e.matricula, e.frota);
      if (!r) return;
      var chave = r.matricula ? 'MAT:' + r.matricula : 'NOME:' + normNomeChave(r.nome);
      if (!eventosPorChave[chave]) eventosPorChave[chave] = [];
      eventosPorChave[chave].push({ tipo: tipo, ms: ms, turno: e.turno, frota: e.frota });
    });
    Object.keys(eventosPorChave).forEach(function (chave) {
      var r = porChave[chave];
      if (!r) return;
      var lista = eventosPorChave[chave].sort(function (a, b) { return a.ms - b.ms; });
      var aberto = null;
      var intervalos = [];
      lista.forEach(function (ev) {
        if (ev.tipo === 'INICIO') {
          if (!aberto) aberto = ev;
        } else if (aberto) {
          intervalos.push({ inicioMs: aberto.ms, fimMs: ev.ms, turno: aberto.turno || ev.turno, fechado: true });
          aberto = null;
        }
      });
      var abertoSemPassagem = Boolean(aberto);
      if (aberto) {
        intervalos.push({
          inicioMs: aberto.ms,
          fimMs: (!fechado && presente) ? agoraMs : null,
          turno: aberto.turno, fechado: false
        });
      }
      var totalMin = 0;
      var contou = false;
      intervalos.forEach(function (iv) {
        if (iv.fimMs === null || iv.fimMs <= iv.inicioMs) return;
        var janela = null;
        if (targetDate) {
          var partes = targetDate.split('-').map(Number);
          janela = janelaTurnoMotorista(iv.turno || targetShift,
            instanteHoraBahia(partes[0], partes[1], partes[2], 12, 0));
        }
        var ini = iv.inicioMs;
        var fim = iv.fimMs;
        if (janela) {
          ini = Math.max(ini, janela.inicio.getTime());
          fim = Math.min(fim, janela.fim.getTime());
        }
        if (fim <= ini) return;
        totalMin += (fim - ini) / 60000;
        contou = true;
        r.intervalos.push({
          inicioIso: new Date(ini).toISOString(),
          fimIso: new Date(fim).toISOString(), fechado: iv.fechado
        });
        if (!r.inicioIso || ini < parseTimeMs(r.inicioIso)) r.inicioIso = new Date(ini).toISOString();
        if (iv.fechado && (!r.passagemIso || fim > parseTimeMs(r.passagemIso))) {
          r.passagemIso = new Date(fim).toISOString();
        }
      });
      if (contou) r.horasMin = Math.round(totalMin);
      r.semPassagem = abertoSemPassagem && (fechado || !presente);
    });

    // Legado sem matricula funde na linha com matricula quando o
    // nome resolvido e unico entre elas; homonimo nao funde.
    var chavesMatPorNome = {};
    ordem.forEach(function (chave) {
      var r = porChave[chave];
      if (!r || !r.matricula) return;
      var nomeChave = normNomeChave(r.nome);
      if (!chavesMatPorNome[nomeChave]) chavesMatPorNome[nomeChave] = [];
      chavesMatPorNome[nomeChave].push(chave);
    });
    var listaFinal = [];
    ordem.forEach(function (chave) {
      var r = porChave[chave];
      if (!r) return;
      if (!r.matricula) {
        var candidatas = chavesMatPorNome[normNomeChave(r.nome)] || [];
        if (candidatas.length === 1) {
          var alvo = porChave[candidatas[0]];
          ['ciclosConcluidos', 'leadMedidos', 'leadSomaMin', 'atrasos50', 'conferirTempos',
            'carregamentoMedidos', 'carregamentoSomaMin', 'transitoMedidos', 'transitoSomaMin',
            'descargaMedidos', 'descargaSomaMin', 'retornoMedidos', 'retornoSomaMin']
            .forEach(function (campo) { alvo[campo] += r[campo]; });
          if (r.horasMin !== null) alvo.horasMin = (alvo.horasMin || 0) + r.horasMin;
          if (!alvo.inicioIso || (r.inicioIso && r.inicioIso < alvo.inicioIso)) alvo.inicioIso = r.inicioIso;
          if (!alvo.passagemIso || (r.passagemIso && r.passagemIso > alvo.passagemIso)) alvo.passagemIso = r.passagemIso;
          alvo.semPassagem = alvo.semPassagem || r.semPassagem;
          alvo.intervalos = alvo.intervalos.concat(r.intervalos);
          return;
        }
      }
      listaFinal.push(r);
    });
    listaFinal.forEach(fecharMediasTempos);
    var geral = novoResumoTempos('', '', '');
    listaFinal.forEach(function (r) {
      ['ciclosConcluidos', 'leadMedidos', 'leadSomaMin', 'atrasos50', 'conferirTempos',
        'carregamentoMedidos', 'carregamentoSomaMin', 'transitoMedidos', 'transitoSomaMin',
        'descargaMedidos', 'descargaSomaMin', 'retornoMedidos', 'retornoSomaMin']
        .forEach(function (campo) { geral[campo] += r[campo]; });
    });
    fecharMediasTempos(geral);
    var porMotorista = {};
    listaFinal.forEach(function (r) {
      porMotorista[r.matricula ? 'MAT:' + r.matricula : 'NOME:' + normNomeChave(r.nome)] = r;
    });
    return {
      porMotorista: porMotorista, lista: listaFinal, geral: geral,
      conferir: conferir, atrasadas: atrasadas
    };
  }


  window.Util = {
    escapeHtml: escapeHtml,
    copyText: copyText,
    fallbackCopy: fallbackCopy,
    toast: toast,
    formatBrDate: formatBrDate,
    TIME_ZONE_OPERACAO: TIME_ZONE_OPERACAO,
    validarTimeZone: validarTimeZone,
    partesDataHora: partesDataHora,
    formatarDataHora: formatarDataHora,
    instanteHoraBahia: instanteHoraBahia,
    todayStr: todayStr,
    turnKey: turnKey,
    isDataIsoValida: isDataIsoValida,
    SINGLE_SHIFT_PROFILES: SINGLE_SHIFT_PROFILES,
    DEFAULT_CATALOG: DEFAULT_CATALOG,
    normTurn: normTurn,
    lockedShiftInfo: lockedShiftInfo,
    operationalDate: operationalDate,
    janelaTurnoMotorista: janelaTurnoMotorista,
    janelaPassagemMotorista: janelaPassagemMotorista,
    skeletonRowsHtml: skeletonRowsHtml,
    skeletonKpisHtml: skeletonKpisHtml,
    maybeShowSkeleton: maybeShowSkeleton,
    setContainerHtml: setContainerHtml,
    APOIO_DESTINO: APOIO_DESTINO,
    isCicloApoio: isCicloApoio,
    ritmoPorHora: ritmoPorHora,
    parseMarcador2Entregas: parseMarcador2Entregas,
    montarMarcador2Entregas: montarMarcador2Entregas,
    conferirViagens: conferirViagens,
    resumoViagensOperador: resumoViagensOperador,
    resolverNomeMotorista: resolverNomeMotorista,
    montarMarcadorMotoristaId: montarMarcadorMotoristaId,
    parseMarcadorMotoristaId: parseMarcadorMotoristaId,
    validarMarcadorMotoristaId: validarMarcadorMotoristaId,
    normalizarObservacaoAuditoriaLancamento: normalizarObservacaoAuditoriaLancamento,
    resolverIdentidadeMotoristaLancamento: resolverIdentidadeMotoristaLancamento,
    divergenciasCadastroMotoristas: divergenciasCadastroMotoristas,
    detectarLancamentoDividido: detectarLancamentoDividido,
    normNomeChave: normNomeChave,
    motoristasDisponiveisRelatorio: motoristasDisponiveisRelatorio,
    CORRECAO_MARCADOR: CORRECAO_MARCADOR,
    dedupeApontamentos: dedupeApontamentos,
    dedupeCiclos: dedupeCiclos,
    geracaoSnapshot: geracaoSnapshot,
    aceitarSnapshot: aceitarSnapshot,
    idCorrecaoDeterministico: idCorrecaoDeterministico,
    isCorrecaoConferencia: isCorrecaoConferencia,
    isCorrecaoDuplaSemMaterial: isCorrecaoDuplaSemMaterial,
    CORRECAO_DUPLA_MARCADOR: CORRECAO_DUPLA_MARCADOR,
    podeCorrigirConferencia: podeCorrigirConferencia,
    correcaoFrotaPayloads: correcaoFrotaPayloads,
    normalizarModeloBase: normalizarModeloBase,
    normalizarCodigoLote: normalizarCodigoLote,
    normalizarLote: normalizarLote,
    chaveLote: chaveLote,
    rotuloLote: rotuloLote,
    mesmoLoteCanonico: mesmoLoteCanonico,
    chaveComponenteLote: chaveComponenteLote,
    somarSaldoComponente: somarSaldoComponente,
    agruparSaldosPorComponente: agruparSaldosPorComponente,
    normalizarCorrecoes: normalizarCorrecoes,
    normalizarConfirmacoesSemCiclo: normalizarConfirmacoesSemCiclo,
    mesclarConfirmacaoSemCiclo: mesclarConfirmacaoSemCiclo,
    motoristaCompativelVinculo: motoristaCompativelVinculo,
    normalizarVinculosCicloLancamento: normalizarVinculosCicloLancamento,
    mesclarVinculoCicloLancamento: mesclarVinculoCicloLancamento,
    normalizarConfirmacoesDuplaSemCiclo: normalizarConfirmacoesDuplaSemCiclo,
    mesclarConfirmacaoDuplaSemCiclo: mesclarConfirmacaoDuplaSemCiclo,
    parseMarcadorCiclo: parseMarcadorCiclo,
    cicloIdIdentidadeRegistro: cicloIdIdentidadeRegistro,
    preservarMarcadoresAuditoria: preservarMarcadoresAuditoria,
    mesclarCorrecao: mesclarCorrecao,
    correcoesParaRegistros: correcoesParaRegistros,
    registrosComCorrecoes: registrosComCorrecoes,
    validarCadastroModelo: validarCadastroModelo,
    normalizarLotesFinalizados: normalizarLotesFinalizados,
    loteEstaFinalizado: loteEstaFinalizado,
    mesclarLoteFinalizado: mesclarLoteFinalizado,
    removerLoteFinalizado: removerLoteFinalizado,
    normalizarLotesEstoque: normalizarLotesEstoque,
    loteEhEstoque: loteEhEstoque,
    mesclarLoteEstoque: mesclarLoteEstoque,
    removerLoteEstoque: removerLoteEstoque,
    chaveExibicaoMotorista: chaveExibicaoMotorista,
    normalizarMateriaisFinalizados: normalizarMateriaisFinalizados,
    materialEstaFinalizado: materialEstaFinalizado,
    mesclarMaterialFinalizado: mesclarMaterialFinalizado,
    removerMaterialFinalizado: removerMaterialFinalizado,
    fechamentoLote: fechamentoLote,
    finalizadoNoTurnoData: finalizadoNoTurnoData,
    saldoSaidaComponente: saldoSaidaComponente,
    turnoOrigemHerdadoLote: turnoOrigemHerdadoLote,
    progressoEfetivoLote: progressoEfetivoLote,
    carregandoInferidoPorFrota: carregandoInferidoPorFrota,
    resumoEstadoFrotas: resumoEstadoFrotas,
    resumoTemposMotoristas: resumoTemposMotoristas
  };
})();
