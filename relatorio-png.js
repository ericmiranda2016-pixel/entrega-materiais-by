/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — responsável pela criação do sistema, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
// Relatório do Turno / Pendências / Cobrança — PNG do Cockpit (11/12/2026).
// Reproduz os templates aprovados pelo Eric (1240px lógicos, HD 3x no
// cockpit.js): bilíngue PT/ZH em tudo, placa do turno, carimbo, rota
// Tenda 10 → Fábrica, rosca de dois anéis no geral e régua aberta de KPIs.
// Sem emoji na imagem; cor só com função (azul = paletes/ação, ciano =
// viagens/ao vivo, âmbar/vermelho = exceção).
const RelatorioPng = (() => {
  'use strict';

  const W = 1240;
  const MX = 44;
  const CW = W - 2 * MX;
  const SANS = '"IBM Plex Sans", "Microsoft YaHei", "Segoe UI", Arial, sans-serif';
  const MONO = '"IBM Plex Mono", "Microsoft YaHei", Consolas, monospace';

  const PALETTES = {
    dark: {
      isWhite: false, bg: '#060A13', surface: '#0D1424', surface2: '#111B30',
      border: '#1E2A44', text: '#E6EDF7', muted: '#94A3B8', faint: '#64748B',
      blue: '#3B82F6', cyan: '#00A8E8', green: '#22C55E', amber: '#F59E0B',
      red: '#F87171', track: '#1E2A44', chip: '#16233C'
    },
    white: {
      isWhite: true, bg: '#EEF2F7', surface: '#FFFFFF', surface2: '#F8FAFC',
      border: '#CBD5E1', text: '#0F172A', muted: '#64748B', faint: '#94A3B8',
      blue: '#1D4ED8', cyan: '#0284C7', green: '#15803D', amber: '#B45309',
      red: '#DC2626', track: '#E2E8F0', chip: '#E8EEF7'
    }
  };

  function getPalette(theme) {
    return theme === 'white' ? PALETTES.white : PALETTES.dark;
  }

  const fSans = (size, weight = 400) => `${weight} ${size}px ${SANS}`;
  const fMono = (size, weight = 400) => `${weight} ${size}px ${MONO}`;

  // Pintor com modo seco (ctx null): mede e calcula a altura sem desenhar,
  // para o canvas nascer no tamanho exato (sem recorte nem memória à toa).
  class Painter {
    constructor(ctx, measureCtx, pal) {
      this.ctx = ctx || null;
      this.mctx = measureCtx || ctx;
      this.p = pal;
    }

    tw(text, font) {
      if (!this.mctx) return String(text || '').length * 10;
      this.mctx.font = font;
      return this.mctx.measureText(String(text ?? '')).width;
    }

    text(x, y, s, font, color, anchor = 'la') {
      if (!this.ctx) return;
      const ctx = this.ctx;
      ctx.font = font;
      ctx.fillStyle = color || this.p.text;
      ctx.textAlign = anchor === 'ma' ? 'center' : (anchor === 'ra' ? 'right' : 'left');
      ctx.textBaseline = 'top';
      ctx.fillText(String(s ?? ''), x, y);
    }

    truncate(s, font, maxW) {
      let out = String(s ?? '');
      if (this.tw(out, font) <= maxW) return out;
      while (out.length > 1 && this.tw(`${out}…`, font) > maxW) out = out.slice(0, -1);
      return `${out}…`;
    }

    wrap(s, font, maxW) {
      const words = String(s || '').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      words.forEach((wd) => {
        const t = cur ? `${cur} ${wd}` : wd;
        if (this.tw(t, font) <= maxW || !cur) cur = t;
        else { lines.push(cur); cur = wd; }
      });
      if (cur) lines.push(cur);
      return lines.length ? lines : [''];
    }

    line(x1, y, x2, color, width = 1) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      ctx.strokeStyle = color || this.p.border;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.stroke();
    }

    vline(x, y1, y2, color, width = 1) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      ctx.strokeStyle = color || this.p.border;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y1);
      ctx.lineTo(x, y2);
      ctx.stroke();
    }

    rrect(x, y, w, h, r, fill, outline, width = 1) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const rad = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = width; ctx.stroke(); }
    }

    bar(x, y, w, h, pct, color) {
      this.rrect(x, y, w, h, h / 2, this.p.track);
      const fw = Math.round(w * Math.max(0, Math.min(1, pct || 0)));
      if (fw > 0) this.rrect(x, y, Math.max(fw, h), h, h / 2, color);
    }

    dot(cx, cy, r, color) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ring(cx, cy, r, pct, color, width) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = this.p.track;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      const frac = Math.max(0, Math.min(1, pct || 0));
      if (frac > 0) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();
      }
    }

    section(y, titlePt, titleZh, right = '') {
      const p = this.p;
      this.text(MX, y, titlePt, fSans(25, 700));
      const wpt = this.tw(titlePt, fSans(25, 700));
      this.text(MX + wpt + 14, y + 3, titleZh, fSans(21), p.muted);
      if (right) {
        const rightFont = fSans(18);
        const titleW = wpt + 14 + this.tw(titleZh, fSans(21));
        if (titleW + 24 + this.tw(right, rightFont) <= CW) {
          this.text(W - MX, y + 4, right, rightFont, p.muted, 'ra');
          return y + 44;
        }
        this.text(MX, y + 36, right, rightFont, p.faint);
        return y + 72;
      }
      return y + 44;
    }
  }

  function header(c, data) {
    const p = c.p;
    let y = 36;
    // Placa do turno destacada (identidade de pátio).
    c.rrect(MX, y, 116, 116, 12, p.chip, p.cyan, 3);
    c.text(MX + 58, y + 12, data.turnoLetra || '—', fSans(66, 700), p.cyan, 'ma');
    c.text(MX + 58, y + 86, '班次', fSans(19, 700), p.text, 'ma');
    const x = MX + 140;
    c.text(x, y + 2, 'BYD · ENTREGA DE MATERIAIS', fMono(18, 600), p.muted);
    c.text(x + c.tw('BYD · ENTREGA DE MATERIAIS ', fMono(18, 600)), y, '物料配送', fSans(18), p.muted);
    const titulo = data.titulo || 'Relatório do Turno';
    const tituloZh = data.tituloZh || '班次报告';
    c.text(x, y + 30, titulo, fSans(46, 700));
    c.text(x + c.tw(titulo, fSans(46, 700)) + 16, y + 44, tituloZh, fSans(28, 700), p.muted);
    c.text(x, y + 88, data.dataLinha || '', fSans(19), p.muted);
    // Carimbo de estado.
    const stamp = data.carimbo || ['', ''];
    const stampColor = data.carimboCor || p.cyan;
    const bw = Math.max(c.tw(stamp[0], fSans(21, 700)), c.tw(stamp[1], fSans(19, 700))) + 36;
    const sx = W - MX - bw;
    c.rrect(sx, y + 6, bw, 62, 8, null, stampColor, 3);
    c.text(sx + bw / 2, y + 13, stamp[0], fSans(21, 700), stampColor, 'ma');
    c.text(sx + bw / 2, y + 40, stamp[1], fSans(18, 700), stampColor, 'ma');
    y += 134;
    // Faixa de responsáveis: quem responde pelo turno, em destaque
    // (aprovado pelo Eric em 11/12/2026, template v7).
    const papeis = Array.isArray(data.responsaveis) ? data.responsaveis : [];
    if (papeis.length) {
      c.rrect(MX, y, CW, 92, 12, p.surface, p.border, 2);
      c.rrect(MX, y, 6, 92, 3, p.cyan);
      const col = CW / papeis.length;
      papeis.forEach(([papel, papelZh, nome], i) => {
        const cx = MX + 28 + i * col;
        if (i && c.ctx) {
          c.ctx.strokeStyle = p.border;
          c.ctx.lineWidth = 1;
          c.ctx.beginPath();
          c.ctx.moveTo(cx - 20, y + 16);
          c.ctx.lineTo(cx - 20, y + 76);
          c.ctx.stroke();
        }
        c.text(cx, y + 14, papel, fMono(16, 600), p.cyan);
        c.text(cx + c.tw(papel + ' ', fMono(16, 600)), y + 12, papelZh, fSans(16), p.muted);
        c.text(cx, y + 40, c.truncate(nome || '—', fSans(27, 700), col - 48), fSans(27, 700));
      });
      y += 92 + 22;
    }
    // Rota da operação + selo de preenchimento automático.
    c.text(MX, y, 'TENDA 10', fMono(16, 600), p.muted);
    const rx = MX + c.tw('TENDA 10 ', fMono(16, 600));
    if (c.ctx) {
      c.ctx.strokeStyle = p.cyan;
      c.ctx.lineWidth = 3;
      c.ctx.beginPath();
      c.ctx.moveTo(rx, y + 10);
      c.ctx.lineTo(rx + 120, y + 10);
      c.ctx.stroke();
    }
    c.dot(rx + 123, y + 10, 5, p.cyan);
    c.text(rx + 138, y, 'FÁBRICA', fMono(16, 600), p.muted);
    c.text(W - MX, y, data.selo || 'PREENCHIMENTO AUTOMÁTICO · FONTE: DASHBOARD (APONTAMENTOS · CICLOS · ESTOQUE)',
      fMono(15, 600), p.green, 'ra');
    c.text(W - MX, y + 22, data.seloZh || '自动填写 · 数据来源：看板（记录 · 周期 · 库存）',
      fSans(16), p.muted, 'ra');
    y += 52;
    c.line(MX, y, W - MX, null, 2);
    return y + 26;
  }

  function faixaExcecao(c, y, texto, textoZh, cor) {
    const p = c.p;
    const lines = c.wrap(texto, fSans(21, 700), CW - 52);
    const zhLines = c.wrap(textoZh, fSans(19), CW - 52);
    const h = Math.max(86, 18 + lines.length * 27 + zhLines.length * 25 + 12);
    c.rrect(MX, y, CW, h, 12, p.surface, p.border);
    c.rrect(MX, y, 6, h, 3, cor);
    let ty = y + 12;
    lines.forEach((ln) => { c.text(MX + 26, ty, ln, fSans(21, 700), cor); ty += 27; });
    zhLines.forEach((ln) => { c.text(MX + 26, ty, ln, fSans(19), p.muted); ty += 25; });
    return y + h + 30;
  }

  function kpiRuler(c, y, items) {
    const p = c.p;
    const colW = CW / items.length;
    items.forEach((item, i) => {
      const x = MX + i * colW;
      if (i) c.vline(x - 18, y + 6, y + 118);
      c.text(x, y, item.label, fMono(15, 600), p.muted);
      c.text(x, y + 20, item.zh, fSans(16), p.faint);
      c.text(x, y + 44, c.truncate(item.value, fSans(40, 700), colW - 24),
        fSans(40, 700), item.color || p.text);
      c.text(x, y + 92, c.truncate(item.sub || '', fSans(16), colW - 24), fSans(16), p.muted);
      c.text(x, y + 112, c.truncate(item.subZh || '', fSans(15), colW - 24), fSans(15), p.faint);
    });
    y += 140;
    c.line(MX, y, W - MX);
    return y + 28;
  }

  function heroRosca(c, y, d) {
    const p = c.p;
    c.text(MX, y, 'PROGRESSO GERAL DA PRODUÇÃO ·', fMono(17, 600), p.muted);
    c.text(MX + c.tw('PROGRESSO GERAL DA PRODUÇÃO · ', fMono(17, 600)), y - 2,
      '生产总体进度', fSans(18), p.muted);
    y += 34;
    // Rosca de dois anéis finos com respiro: fora paletes, dentro viagens,
    // centro = média simples. O % nunca encosta nos anéis (correção do Eric).
    const cx = MX + 112;
    const cy = y + 112;
    c.ring(cx, cy, 104, d.pctPaletes, p.blue, 18);
    c.ring(cx, cy, 76, d.pctViagens, p.cyan, 16);
    c.text(cx, cy - 24, d.pctGeralTxt, fSans(40, 700), p.text, 'ma');
    // Legenda compacta ao lado.
    const lx = MX + 262;
    const rows = [
      { color: p.blue, label: 'PALETES · 托盘', frac: d.paletesFrac, pct: d.pctPaletesTxt, pctColor: p.text },
      {
        color: p.cyan, label: 'VIAGENS · 车次', frac: d.viagensFrac, pct: d.pctViagensTxt,
        pctColor: d.pctViagens < d.pctPaletes - 0.15 ? p.amber : p.text
      }
    ];
    let ly = y + 14;
    rows.forEach((r) => {
      c.dot(lx + 9, ly + 17, 9, r.color);
      c.text(lx + 30, ly, r.label, fSans(21, 700));
      c.text(lx + 30, ly + 32, r.frac, fMono(22), p.muted);
      c.text(lx + 330, ly + 6, r.pct, fSans(40, 700), r.pctColor, 'ra');
      ly += 80;
    });
    c.text(lx + 30, ly + 2, `média = ${d.formula}`, fSans(19), p.faint);
    // Saldo à direita.
    c.text(W - MX, y + 26, 'SALDO P/ PISO', fMono(17, 600), p.muted, 'ra');
    c.text(W - MX, y + 48, '待发至产线', fSans(17), p.muted, 'ra');
    c.text(W - MX, y + 74, String(d.saldo), fSans(72, 700), d.saldoAlerta ? p.red : p.text, 'ra');
    c.text(W - MX, y + 150, 'paletes faltando', fSans(19), p.muted, 'ra');
    c.text(W - MX, y + 176, '待发托盘', fSans(17), p.faint, 'ra');
    y += 242;
    return faixaExcecao(c, y, d.excecao, d.excecaoZh, d.excecaoCor || p.amber);
  }

  function modelsAndHours(c, y, models, hours, liveIdx) {
    const p = c.p;
    const half = (CW - 56) / 2;
    c.text(MX, y, '01 · VOLUME POR MODELO', fMono(16, 600), p.muted);
    c.text(MX, y + 22, '各车型配送量', fSans(16), p.faint);
    c.text(MX + half + 56, y, 'VIAGENS POR HORA', fMono(16, 600), p.muted);
    c.text(MX + half + 56, y + 22, '每小时车次', fSans(16), p.faint);
    y += 56;
    const total = models.reduce((s, m) => s + m.valor, 0);
    const maxModel = Math.max(1, ...models.map((m) => m.valor));
    let my = y;
    if (!models.length) {
      c.text(MX, my, 'Sem movimentação registrada.', fSans(19), p.muted);
      c.text(MX, my + 26, '暂无配送记录。', fSans(17), p.faint);
      my += 52;
    }
    models.forEach((m) => {
      c.text(MX, my, m.nome, fSans(20, 700));
      c.text(MX + half, my, `${m.valor}  ·  ${total ? Math.round((m.valor / total) * 100) : 0}%`,
        fMono(19), p.muted, 'ra');
      c.bar(MX, my + 30, half, 8, m.valor / maxModel, p.blue);
      my += 52;
    });
    const hx = MX + half + 56;
    const base = y + Math.max(52 * Math.max(models.length, 1), 190) - 34;
    if (!hours.length) {
      c.text(hx, y, 'Sem viagens registradas.', fSans(19), p.muted);
      c.text(hx, y + 26, '暂无车次记录。', fSans(17), p.faint);
    } else {
      const maxV = Math.max(1, ...hours.map((h) => h.valor));
      const bw = half / hours.length;
      hours.forEach((h, i) => {
        const bh = Math.max(6, Math.round(150 * (h.valor / maxV)));
        const x = hx + i * bw + 6;
        const col = i === liveIdx ? p.cyan : p.blue;
        c.rrect(x, base - bh, Math.max(8, bw - 12), bh, 5, col);
        c.text(x + (bw - 12) / 2, base - bh - 28, String(h.valor), fMono(19, 600),
          i === liveIdx ? p.cyan : p.text, 'ma');
        c.text(x + (bw - 12) / 2, base + 8, h.label, fMono(16), p.muted, 'ma');
      });
    }
    y = Math.max(my, base + 44);
    c.line(MX, y, W - MX);
    return y + 28;
  }

  function driversSection(c, y, rows, parcial) {
    const p = c.p;
    y = c.section(y, '02 · Motoristas', '司机',
      'início (disponível) → passagem · 开始（可用）→ 交接' + (parcial ? ' · até agora 截至目前' : ''));
    if (!rows.length) {
      c.rrect(MX, y, CW, 76, 12, p.surface, p.border);
      c.text(MX + 26, y + 14, 'Nenhum motorista assumiu frota neste turno/data.', fSans(20), p.muted);
      c.text(MX + 26, y + 44, '本班暂无司机接车。', fSans(18), p.faint);
      return y + 76 + 30;
    }
    const cols = [
      ['MOTORISTA / FROTA', '司机 / 车辆', MX, 'la'], ['INÍCIO', '开始', 400, 'ma'],
      ['PASSAGEM', '交接', 520, 'ma'], ['HORAS TRAB.', '工作时长', 660, 'ma'],
      ['VIAGENS', '车次', 800, 'ma'], ['PALETES', '托盘', 900, 'ma'],
      ['MÉD/VIAGEM', '单车次平均', 1010, 'ma'], ['CICLO MÉD.', '平均周期', W - MX, 'ra']
    ];
    cols.forEach(([label, zh, x, anch]) => {
      c.text(x, y, label, fMono(14, 600), p.faint, anch);
      c.text(x, y + 19, zh, fSans(15), p.faint, anch);
    });
    y += 46;
    c.line(MX, y, W - MX);
    const rowH = rows.length > 8 ? 64 : 76;
    rows.forEach((r) => {
      y += 12;
      c.text(MX, y, c.truncate(r.nome, fSans(21, 700), 330), fSans(21, 700));
      c.text(MX, y + 28, c.truncate(r.frota, fSans(17), 330), fSans(17), p.muted);
      const marco = (v, x) => {
        if (v === '—') c.text(x, y + 8, v, fMono(21, 600), p.cyan, 'ma');
        else if (v === 'sem registro') c.text(x, y + 11, v, fSans(15), p.faint, 'ma');
        else c.text(x, y + 8, v, fMono(21, 600), p.text, 'ma');
      };
      marco(r.inicio, 400);
      marco(r.passagem, 520);
      c.text(660, y + 8, r.horas, fMono(21, 600), p.text, 'ma');
      c.text(800, y + 8, r.viagens, fMono(21, 600), p.text, 'ma');
      c.text(900, y + 8, String(r.paletes), fMono(21, 600), p.text, 'ma');
      c.text(1010, y + 8, r.mediaViagem, fMono(21, 600), p.text, 'ma');
      c.text(W - MX, y + 8, r.ciclo, fMono(20, 600), r.cicloAlerta ? p.red : p.text, 'ra');
      if (r.obs) {
        c.text(400, y + 36, c.truncate(`${r.obs} · ${r.obsZh || ''}`, fSans(17), CW - 360),
          fSans(17), p.amber);
      }
      y += rowH;
      c.line(MX, y, W - MX);
    });
    y += 16;
    const nota = parcial
      ? 'Sem passagem ainda: horas contam do início até o momento da geração (passagem em ciano). Méd/viagem parcial = horas até agora ÷ viagens concluídas. "Sem registro" = marco não gravado, nunca estimado.'
      : 'Horas trabalhadas = passagem − início (quando ficou disponível com a frota) · Méd/viagem = horas trabalhadas ÷ viagens concluídas · Ciclo médio = etapas reais da viagem (SLA 50 min). "Sem registro" = marco não gravado, nunca estimado.';
    const notaZh = parcial
      ? '尚未交接：时长计算至报告生成时刻（交接列为青色）。单车次平均为阶段值。"sem registro"表示未记录，绝不估算。'
      : '工作时长 = 交接 − 开始（接车可用时）· 单车次平均 = 工作时长 ÷ 已完成车次 · 平均周期 = 实际各阶段时长（标准50分钟）。"sem registro"表示未记录，绝不估算。';
    c.wrap(nota, fSans(17), CW).forEach((ln) => { c.text(MX, y, ln, fSans(17), p.muted); y += 24; });
    c.wrap(notaZh, fSans(16), CW).forEach((ln) => { c.text(MX, y, ln, fSans(16), p.faint); y += 23; });
    return y + 18;
  }

  function lotsSection(c, y, rows) {
    const p = c.p;
    y = c.section(y, '03 · Lotes', '批次',
      'meta · enviado · saldo · falta receber / 目标 · 已发 · 待发 · 待收货');
    if (!rows.length) {
      c.rrect(MX, y, CW, 76, 12, p.surface, p.border);
      c.text(MX + 26, y + 14, 'Nenhum lote no filtro selecionado.', fSans(20), p.muted);
      c.text(MX + 26, y + 44, '所选条件下暂无批次。', fSans(18), p.faint);
      return y + 76 + 30;
    }
    const cols = [
      ['LOTE / MODELO', '批次 / 车型', MX, 'la'], ['META', '目标', 470, 'ma'],
      ['ENVIADO', '已发', 580, 'ma'], ['SALDO', '待发', 690, 'ma'],
      ['FALTA RECEBER', '待收货', 850, 'ma'], ['PROGRESSO', '进度', W - MX, 'ra']
    ];
    cols.forEach(([label, zh, x, anch]) => {
      c.text(x, y, label, fMono(14, 600), p.faint, anch);
      c.text(x, y + 19, zh, fSans(15), p.faint, anch);
    });
    y += 44;
    c.line(MX, y, W - MX);
    rows.forEach((r) => {
      y += 12;
      const alerta = r.pct < 0.5 && r.saldo > 0;
      if (alerta) c.rrect(MX - 14, y - 4, 6, 48, 3, p.red);
      c.text(MX, y + 4, c.truncate(r.lote, fSans(20, 700), 400), fSans(20, 700),
        alerta ? p.red : p.text);
      c.text(470, y + 5, String(r.meta), fMono(20), p.text, 'ma');
      c.text(580, y + 5, String(r.enviado), fMono(20, 600), p.text, 'ma');
      c.text(690, y + 5, String(r.saldo), fMono(20, 600), r.saldo ? p.red : p.muted, 'ma');
      c.text(850, y + 5, String(r.faltaReceber), fMono(20),
        r.faltaReceber ? p.amber : p.muted, 'ma');
      c.bar(940, y + 12, 170, 9, r.pct, alerta ? p.red : p.blue);
      c.text(W - MX, y + 3, r.pctTxt, fMono(20, 600), p.text, 'ra');
      y += 48;
      c.line(MX, y, W - MX);
    });
    return y + 30;
  }

  // Avarias do turno: só descrição gravada (foto foi só para o
  // WhatsApp). Sem avaria, a seção some — relatório limpo não ganha
  // bloco vazio; com avaria, ela aparece antes das observações.
  function avariasSection(c, y, rows) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return y;
    const p = c.p;
    const totalQtd = list.reduce((s, r) => s + (Number(r.quantidade) || 0), 0);
    y = c.section(y, '04 · Avarias do turno', '本班损坏记录',
      `${list.length} registro(s) · ${totalQtd} unidade(s) avariada(s) · ${list.length}条记录 · 损坏${totalQtd}件`);
    list.forEach((r) => {
      const titulo = `${r.nome_lote} · ${r.modelo_base} — ${r.componente} · ${r.quantidade} un.`;
      const tituloZh = `${r.nome_lote}批次 · ${r.modelo_base} — ${r.componenteZh || ''} · ${r.quantidade}件`;
      const descLines = c.wrap(r.descricao || '', fSans(20), CW - 250);
      const descZhLines = r.descricaoZh ? c.wrap(r.descricaoZh, fSans(18), CW - 250) : [];
      const h = Math.max(76, 40 + descLines.length * 27 + descZhLines.length * 25);
      c.rrect(MX, y, 6, h - 14, 3, p.red);
      c.text(MX + 22, y + 2, r.hora || '', fMono(19, 600), p.muted);
      c.text(MX + 110, y, c.truncate(titulo, fSans(21, 700), CW - 110), fSans(21, 700));
      let ty = y + 34;
      descLines.forEach((ln) => { c.text(MX + 110, ty, ln, fSans(20)); ty += 27; });
      descZhLines.forEach((ln) => { c.text(MX + 110, ty, ln, fSans(18), p.muted); ty += 25; });
      if (r.operador) c.text(W - MX, y + 2, c.truncate(r.operador, fSans(17), 300), fSans(17), p.faint, 'ra');
      y += h;
      c.line(MX, y, W - MX);
      y += 14;
    });
    return y + 16;
  }

  function observationsSection(c, y, items, editable) {
    const p = c.p;
    y = c.section(y, '05 · Observações automáticas da operação', '自动运行备注',
      items.length ? `${items.length} registro(s) automático(s) · ${items.length}条自动记录` : 'automáticas · 自动');
    if (!items.length) {
      c.rrect(MX, y, CW, 76, 12, p.surface, p.border);
      c.text(MX + 26, y + 14, 'Sem observações automáticas neste turno — ocorrências e atrasos entram aqui sozinhos.',
        fSans(20), p.muted);
      c.text(MX + 26, y + 44, '本班暂无自动记录的备注。', fSans(18), p.faint);
      y += 76 + 22;
    } else {
      const tagColor = {
        'OCORRÊNCIA': p.amber, 'ATRASO': p.red, 'ESTOQUE': p.amber,
        'FROTA': p.cyan, 'LOTE': p.amber, 'RITMO': p.cyan
      };
      items.forEach((it) => {
        const lines = c.wrap(it.texto, fSans(20), CW - 250);
        const zhLines = c.wrap(it.textoZh || '', fSans(18), CW - 250);
        const h = Math.max(64, 14 + lines.length * 27 + zhLines.length * 25);
        c.text(MX, y + 4, it.hora || 'auto', fMono(19, 600), p.muted);
        const bw = c.tw(it.tag, fMono(13, 600)) + 20;
        c.rrect(MX + 78, y + 2, bw, 28, 14, p.chip);
        c.text(MX + 78 + bw / 2, y + 8, it.tag, fMono(13, 600), tagColor[it.tag] || p.muted, 'ma');
        c.text(MX + 78, y + 36, it.tagZh || '', fSans(16), p.faint);
        let ty = y + 2;
        lines.forEach((ln) => { c.text(MX + 250, ty, ln, fSans(20)); ty += 27; });
        zhLines.forEach((ln) => { c.text(MX + 250, ty, ln, fSans(18), p.muted); ty += 25; });
        y += h;
        c.line(MX, y, W - MX);
        y += 14;
      });
      y += 6;
    }
    // 06 · complemento editável (liderança/suporte escreve antes de gerar).
    c.text(MX, y, '06 · Observações da operação — complemento', fSans(23, 700));
    const wt = c.tw('06 · Observações da operação — complemento', fSans(23, 700));
    c.text(MX + wt + 14, y + 3, '运行备注补充', fSans(20), p.muted);
    c.text(W - MX, y + 4, 'EDITÁVEL ANTES DE GERAR · 生成前可编辑', fSans(16, 700), p.blue, 'ra');
    y += 42;
    const texto = (editable && editable.texto) || '';
    let lines = [];
    let zhLines = [];
    let h = 150;
    if (texto) {
      lines = c.wrap(texto, fSans(21), CW - 52);
      zhLines = c.wrap(editable.textoZh || '', fSans(19), CW - 52);
      h = 34 + lines.length * 29 + (zhLines.length ? 6 + zhLines.length * 27 : 0) + 40;
    }
    if (c.ctx) {
      c.ctx.strokeStyle = p.blue;
      c.ctx.lineWidth = 2;
      c.ctx.setLineDash([12, 8]);
      c.ctx.strokeRect(MX, y, CW, h);
      c.ctx.setLineDash([]);
    }
    if (texto) {
      let ty = y + 20;
      lines.forEach((ln) => { c.text(MX + 26, ty, ln, fSans(21)); ty += 29; });
      if (zhLines.length) {
        ty += 6;
        zhLines.forEach((ln) => { c.text(MX + 26, ty, ln, fSans(19), p.muted); ty += 27; });
      }
      if (editable.autor) c.text(MX + 26, y + h - 36, editable.autor, fSans(17), p.faint);
    } else {
      c.text(MX + 26, y + 22, 'Sem complemento registrado pela liderança/suporte neste turno.',
        fSans(20), p.faint);
      c.text(MX + 26, y + 54, '本班领导/支持暂未填写补充备注。', fSans(18), p.faint);
      c.line(MX + 26, y + 102, W - MX - 26);
      c.line(MX + 26, y + 136, W - MX - 26);
    }
    return y + h + 30;
  }

  function footer(c, y, lines) {
    const p = c.p;
    c.line(MX, y, W - MX, null, 2);
    y += 22;
    lines.forEach(([pt, zh]) => {
      c.text(MX, y, c.truncate(pt, fSans(19), CW), fSans(19), p.muted);
      y += 27;
      c.text(MX, y, c.truncate(zh, fSans(17), CW - 340), fSans(17), p.faint);
      y += 32;
    });
    c.text(W - MX, y - 32, 'BYD · LOGÍSTICA INDUSTRIAL · 工业物流', fSans(15, 700), p.faint, 'ra');
    return y + 30;
  }

  function drawGeneral(c, d) {
    if (c.ctx) { c.ctx.fillStyle = c.p.bg; c.ctx.fillRect(0, 0, W, d.altura || 4200); }
    let y = header(c, d);
    y = heroRosca(c, y, d);
    y = kpiRuler(c, y, d.kpis);
    y = modelsAndHours(c, y, d.models, d.hours, d.liveIdx);
    y = driversSection(c, y, d.drivers, d.parcial);
    y = lotsSection(c, y, d.lots);
    y = avariasSection(c, y, d.avarias);
    y = observationsSection(c, y, d.observations, d.editable);
    y = footer(c, y, d.footer);
    return y;
  }

  // ---- Pendências / Cobrança: mesma linguagem, conteúdo de hoje ----
  function loteComponentes(c, y, lote, rotuloComp) {
    const p = c.p;
    c.text(MX, y, c.truncate(lote.nome, fSans(24, 700), 640), fSans(24, 700));
    c.text(MX + c.tw(`${lote.nome}  `, fSans(24, 700)), y + 4, lote.detalheZh || '',
      fSans(18), p.muted);
    c.text(W - MX, y, lote.pctTxt, fMono(22, 600), lote.cor, 'ra');
    c.text(W - MX - 150, y, lote.frac, fMono(20), p.muted, 'ra');
    y += 38;
    c.bar(MX, y, CW, 10, lote.pct, lote.cor);
    y += 26;
    lote.componentes.forEach((comp) => {
      c.text(MX + 22, y, comp.nome, fSans(20), comp.alerta ? p.red : p.text);
      c.text(MX + 22 + c.tw(`${comp.nome}  `, fSans(20)), y + 2, comp.zh || '',
        fSans(17), p.faint);
      c.text(W - MX, y, comp.vals, fMono(19), comp.alerta ? p.red : p.muted, 'ra');
      y += 34;
    });
    c.text(MX + 22, y, rotuloComp, fSans(16), p.faint);
    y += 30;
    c.line(MX, y, W - MX);
    return y + 22;
  }

  function rodapeSimples(c, y, linhas) {
    const p = c.p;
    y += 6;
    linhas.forEach(([pt, zh]) => {
      c.text(MX, y, c.truncate(pt, fSans(18), CW - 430), fSans(18), p.muted);
      c.text(W - MX, y, zh, fSans(18), p.faint, 'ra');
      y += 30;
    });
    return y + 16;
  }

  function drawPending(c, d) {
    const p = c.p;
    if (c.ctx) { c.ctx.fillStyle = p.bg; c.ctx.fillRect(0, 0, W, d.altura || 2400); }
    let y = header(c, d);
    y = kpiRuler(c, y, d.kpis);
    y = faixaExcecao(c, y, d.excecao, d.excecaoZh, d.excecaoCor || p.amber);
    y = c.section(y, '01 · Lotes em aberto por componente', '待发批次及物料明细',
      'ordenado pelo maior saldo · 按待发量排序');
    if (!d.lotes.length) {
      c.rrect(MX, y, CW, 86, 12, p.surface, p.border);
      c.rrect(MX, y, 6, 86, 3, p.green);
      c.text(MX + 26, y + 14, 'Nenhum lote pendente no pátio — 100% concluído.', fSans(21, 700), p.green);
      c.text(MX + 26, y + 48, '现场无待发批次（100%完成）。', fSans(19), p.muted);
      y += 86 + 30;
    } else {
      d.lotes.forEach((lote) => {
        y = loteComponentes(c, y, lote,
          'enviado / meta · saldo = falta enviar ao piso — 已发/目标 · 待发');
      });
    }
    y = rodapeSimples(c, y, d.footer);
    return y;
  }

  function drawCobranca(c, d) {
    const p = c.p;
    if (c.ctx) { c.ctx.fillStyle = p.bg; c.ctx.fillRect(0, 0, W, d.altura || 2600); }
    let y = header(c, d);
    y = kpiRuler(c, y, d.kpis);
    y = faixaExcecao(c, y, d.excecao, d.excecaoZh, d.excecaoCor || p.amber);
    y = c.section(y, '01 · Falta receber por lote e componente', '各批次待收货明细',
      'ordenado pela maior falta · 按缺口排序');
    if (!d.lotes.length) {
      c.rrect(MX, y, CW, 86, 12, p.surface, p.border);
      c.rrect(MX, y, 6, 86, 3, p.green);
      c.text(MX + 26, y + 14, 'Todos os lotes ativos já foram 100% recebidos no estoque.',
        fSans(21, 700), p.green);
      c.text(MX + 26, y + 48, '全部批次物料已收齐。', fSans(19), p.muted);
      y += 86 + 30;
    } else {
      d.lotes.forEach((lote) => {
        y = loteComponentes(c, y, lote,
          'recebido / meta · falta = cobrar do recebimento — 已收/目标 · 待收');
      });
    }
    y = c.section(y, '02 · Pool avulso', '散件池', 'sem lote definido · 未分配批次');
    if (d.avulsoTotal > 0) {
      c.text(MX, y, `${d.avulsoTotal} paletes avulsos aguardando alocação em lote.`, fSans(21));
      c.text(MX, y + 32, `${d.avulsoTotal}托盘散件等待分配到批次。`, fSans(19), p.muted);
      y += 70;
      (d.avulsoItens || []).forEach((item) => {
        c.text(MX + 22, y, `${item.modelo} · ${item.componente}`, fSans(19), p.muted);
        c.text(MX + 22 + c.tw(`${item.modelo} · ${item.componente}  `, fSans(19)), y + 2,
          item.zh || '', fSans(16), p.faint);
        c.text(W - MX, y, `${item.qty} paletes`, fMono(19), p.muted, 'ra');
        y += 32;
      });
      y += 14;
    } else {
      c.text(MX, y, 'Nenhum palete avulso aguardando alocação.', fSans(21), p.muted);
      c.text(MX, y + 32, '暂无等待分配的散件托盘。', fSans(19), p.faint);
      y += 84;
    }
    c.line(MX, y, W - MX);
    y += 22;
    y = rodapeSimples(c, y, d.footer);
    return y;
  }

  // =====================================================================
  // Glossário operacional PT→ZH (dentro do app, offline).
  // Frases prontas com slots {lote} {frota} {n} + termos da operação.
  // Palavra fora do glossário fica marcada [em PT] — nunca traduz errado
  // em silêncio; a liderança vê o que falta e ajusta.
  // =====================================================================
  // Dicionário expandido offline (dicionario-zh.js, carregado antes):
  // glossário operacional ampliado + frases + dicionário geral PT→ZH.
  // Sem ele, o glossário embutido abaixo continua funcionando sozinho.
  const DICIONARIO_ZH = (typeof window !== 'undefined' && window.DicionarioZh)
    || (typeof DicionarioZh !== 'undefined' ? DicionarioZh : null)
    || { FRASES: [], OPERACIONAL: {}, GERAL: {} };
  const GERAL_ZH = DICIONARIO_ZH.GERAL || {};

  const FRASES_PRONTAS = [
    { pt: 'Priorizar o lote {lote} no próximo turno.', zh: '下一班优先处理{lote}批次。' },
    { pt: 'Cobrar {n} paletes do lote {lote}.', zh: '催收{lote}批次的{n}托盘。' },
    { pt: 'Frota {frota} entregue em carga na Tenda 10.', zh: '{frota}号车已在10号棚交接充电。' },
    { pt: 'Frota {frota} em manutenção, aguardando liberação.', zh: '{frota}号车维修中，等待放行。' },
    { pt: 'Lote {lote} aguardando conferência do estoque.', zh: '{lote}批次等待库存核对。' },
    { pt: 'Falta empilhadeira na descarga.', zh: '卸货区缺叉车。' },
    { pt: 'Fila de espera para descarregar na fábrica.', zh: '在工厂排队等待卸货。' },
    { pt: 'Saldo do piso zerado, nada pendente para o próximo turno.', zh: '产线待发已清零，下一班无待处理事项。' },
    { pt: 'Atenção ao lote {lote}: maior atraso do turno.', zh: '注意{lote}批次：本班最大延误。' },
    { pt: 'Divergência no lote {lote}, verificar lançamento.', zh: '{lote}批次账实不符，请检查记录。' },
    { pt: 'Operação normal, sem ocorrências no turno.', zh: '运行正常，本班无异常。' },
    { pt: 'Ritmo abaixo da meta, reforçar o próximo turno.', zh: '节奏低于目标，下一班需加强。' }
  ];

  const TERMOS = {
    'próximo turno': '下一班', 'proximo turno': '下一班',
    'falta receber': '待收货', 'falta empilhadeira': '缺叉车',
    'em manutenção': '维修中', 'em andamento': '进行中',
    'aguardando': '等待', 'priorizar': '优先处理', 'cobrar': '催收',
    'divergência': '账实不符', 'divergencia': '账实不符',
    'ocorrência': '异常', 'ocorrencia': '异常', 'ocorrências': '异常',
    'empilhadeira': '叉车', 'descarga': '卸货', 'descarregar': '卸货',
    'carregamento': '装载', 'conferência': '核对', 'conferencia': '核对',
    'manutenção': '维修', 'manutencao': '维修', 'liberação': '放行',
    'estoque': '库存', 'piso': '产线', 'fábrica': '工厂', 'fabrica': '工厂',
    'tenda': '棚', 'lote': '批次', 'lotes': '批次', 'frota': '车辆',
    'frotas': '车辆', 'palete': '托盘', 'paletes': '托盘',
    'viagem': '车次', 'viagens': '车次', 'turno': '班次',
    'motorista': '司机', 'motoristas': '司机', 'liderança': '班长',
    'suporte': '支持', 'operação': '运行', 'produção': '生产',
    'meta': '目标', 'saldo': '待发余额', 'receber': '收货',
    'enviar': '发运', 'enviado': '已发', 'recebido': '已收',
    'concluir': '完成', 'concluído': '已完成', 'concluido': '已完成',
    'iniciar': '开始', 'finalizar': '结束', 'atenção': '注意',
    'verificar': '检查', 'confirmar': '确认', 'registrar': '记录',
    'lançamento': '记录', 'atraso': '延误', 'atrasado': '延误',
    'fila': '排队', 'espera': '等待', 'doca': '码头',
    'material': '物料', 'componente': '组件', 'modelo': '车型',
    'quantidade': '数量', 'total': '总计', 'pendente': '待处理',
    'pendentes': '待处理', 'passagem': '交接', 'relatório': '报告',
    'observação': '备注', 'complemento': '补充', 'automático': '自动',
    'ritmo': '节奏', 'gargalo': '瓶颈', 'prioridade': '优先',
    'urgente': '紧急', 'normal': '正常', 'crítico': '严重',
    'problema': '问题', 'falha': '故障', 'risco': '风险',
    'segurança': '安全', 'qualidade': '质量', 'avulso': '散件',
    'avulsos': '散件', 'alocação': '分配', 'carga': '充电',
    'entregue': '已交付', 'zerado': '已清零', 'nada': '无',
    'falta': '缺少', 'faltam': '缺少', 'faltando': '缺少',
    'hoje': '今天', 'amanhã': '明天', 'agora': '现在',
    'ainda': '仍然', 'já': '已经', 'sem': '无', 'com': '有',
    'para': '至', 'no': '在', 'na': '在', 'do': '的', 'da': '的',
    'dos': '的', 'das': '的', 'de': '的', 'e': '和', 'ou': '或',
    'porque': '因为', 'devido': '由于', 'maior': '最大',
    'menor': '最小', 'abaixo': '低于', 'acima': '高于',
    'reforçar': '加强', 'liberar': '放行', 'bloquear': '阻止',
    'trocar': '更换', 'substituir': '更换', 'quebrado': '损坏',
    'danificado': '损坏', 'organizado': '已整理', 'separado': '已分拣',
    'conferido': '已核对', 'excesso': '过量', 'redução': '减少',
    'aumento': '增加', 'parcial': '部分', 'completo': '全部',
    'fechamento': '交接', 'sistema': '系统', 'internet': '网络',
    'sincronizar': '同步', 'atualizar': '更新', 'retrabalho': '返工',
    'devolução': '退回', 'sobrando': '多余', 'limpo': '清洁', 'pátio': '堆场', 'patio': '堆场',
    'quebrada': '损坏', 'quebrado': '损坏', 'o': '', 'a': '', 'os': '',
    'as': '', 'um': '', 'uma': '', 'ao': '至', 'à': '至', 'em': '在',
    'por': '由', 'pelo': '由', 'pela': '由', 'que': '', 'se': '如果'
  };

  // Camadas: frases prontas (embutidas + expandidas) → expressões e
  // termos operacionais (embutidos têm prioridade) → dicionário geral.
  (DICIONARIO_ZH.FRASES || []).forEach((frase) => {
    if (frase && frase.pt && frase.zh
      && !FRASES_PRONTAS.some((f) => f.pt.toLowerCase() === String(frase.pt).toLowerCase())) {
      FRASES_PRONTAS.push(frase);
    }
  });
  Object.keys(DICIONARIO_ZH.OPERACIONAL || {}).forEach((termo) => {
    if (!(termo in TERMOS)) TERMOS[termo] = DICIONARIO_ZH.OPERACIONAL[termo];
  });

  // Busca com flexões simples: plural e terminações comuns caem para a
  // forma base do dicionário (operacional primeiro, geral depois).
  function buscarTermo(chave) {
    if (chave in TERMOS) return TERMOS[chave];
    if (chave in GERAL_ZH) return GERAL_ZH[chave];
    const variantes = [];
    if (chave.endsWith('ões')) variantes.push(chave.slice(0, -3) + 'ão');
    if (chave.endsWith('ães')) variantes.push(chave.slice(0, -3) + 'ão');
    if (chave.endsWith('es') && chave.length > 4) variantes.push(chave.slice(0, -2));
    if (chave.endsWith('s') && chave.length > 3) variantes.push(chave.slice(0, -1));
    if (chave.endsWith('mente') && chave.length > 7) variantes.push(chave.slice(0, -5));
    if (chave.endsWith('ando')) variantes.push(chave.slice(0, -4) + 'ar');
    if (chave.endsWith('endo')) variantes.push(chave.slice(0, -4) + 'er');
    if (chave.endsWith('indo')) variantes.push(chave.slice(0, -4) + 'ir');
    if (chave.endsWith('ado') || chave.endsWith('ada')) variantes.push(chave.slice(0, -3) + 'ar');
    if (chave.endsWith('ido') || chave.endsWith('ida')) variantes.push(chave.slice(0, -3) + 'er', chave.slice(0, -3) + 'ir');
    if (chave.endsWith('ou')) variantes.push(chave.slice(0, -2) + 'ar');
    if (chave.endsWith('eu')) variantes.push(chave.slice(0, -2) + 'er');
    if (chave.endsWith('iu')) variantes.push(chave.slice(0, -2) + 'ir');
    for (const v of variantes) {
      if (v in TERMOS) return TERMOS[v];
      if (v in GERAL_ZH) return GERAL_ZH[v];
    }
    return undefined;
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // Traduz uma frase: primeiro tenta as frases prontas (com slots),
  // depois termo a termo (expressões longas primeiro). Códigos e números
  // passam intactos; palavra desconhecida volta marcada [assim] e listada.
  function traduzirFrase(frase) {
    const original = String(frase || '').trim();
    if (!original) return { zh: '', desconhecidas: [] };
    const frasesOrdenadas = [...FRASES_PRONTAS].sort((a, b) => b.pt.length - a.pt.length);
    for (const pronta of frasesOrdenadas) {
      const slots = [];
      const pattern = escapeRegExp(pronta.pt).replace(/\\\{(\w+)\\\}/g, (_, nome) => {
        slots.push(nome);
        return '(.+?)';
      });
      const match = original.match(new RegExp(`^${pattern}$`, 'i'));
      if (match) {
        let zh = pronta.zh;
        slots.forEach((nome, i) => {
          zh = zh.replace(`{${nome}}`, String(match[i + 1] || '').trim());
        });
        return { zh, desconhecidas: [] };
      }
    }
    const desconhecidas = [];
    let resto = ` ${original} `;
    const expressoes = Object.keys(TERMOS).filter((t) => t.includes(' '))
      .sort((a, b) => b.length - a.length);
    expressoes.forEach((exp) => {
      const re = new RegExp(`(^|[^\\p{L}])${escapeRegExp(exp)}(?=$|[^\\p{L}])`, 'giu');
      resto = resto.replace(re, (_, antes) => `${antes}\u0001${TERMOS[exp]}\u0002`);
    });
    const tokens = resto.split(/(\s+)/);
    const traduzidos = tokens.map((token) => {
      if (!token.trim()) return '';
      if (token.includes('\u0001')) return token.replace(/[\u0001\u0002]/g, '');
      const m = token.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}/-]*)([^\p{L}\p{N}]*)$/u);
      if (!m) return token;
      const [, antes, palavra, depois] = m;
      const chave = palavra.toLocaleLowerCase('pt-BR');
      if (/^\d/.test(palavra) || /^[A-Z]{2,}\d/.test(palavra) || palavra === palavra.toUpperCase() && palavra.length <= 6 && /\d/.test(palavra)) {
        return token;
      }
      const traduzida = buscarTermo(chave);
      if (traduzida !== undefined) return `${antes}${traduzida}${depois === '.' ? '。' : depois}`;
      if (palavra.length <= 2) return token;
      desconhecidas.push(palavra);
      return `${antes}[${palavra}]${depois === '.' ? '。' : depois}`;
    });
    const zh = traduzidos.filter(Boolean).join('')
      .replace(/,/g, '，').replace(/;/g, '；').replace(/:/g, '：')
      .replace(/([，。；：、])\s+/g, '$1')
      .replace(/\s+([，。；：、])/g, '$1')
      .trim();
    return { zh, desconhecidas };
  }

  function traduzirComplemento(texto) {
    const frases = String(texto || '')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const desconhecidas = [];
    const zh = frases.map((frase) => {
      const r = traduzirFrase(frase);
      r.desconhecidas.forEach((d) => { if (!desconhecidas.includes(d)) desconhecidas.push(d); });
      return r.zh;
    }).join('');
    return { zh, desconhecidas };
  }

  return {
    W, MX, CW, getPalette, Painter,
    drawGeneral, drawPending, drawCobranca,
    FRASES_PRONTAS, TERMOS, GERAL_ZH, traduzirComplemento, traduzirFrase
  };
})();

if (typeof window !== 'undefined') window.RelatorioPng = RelatorioPng;
if (typeof module !== 'undefined' && module.exports) module.exports = RelatorioPng;
