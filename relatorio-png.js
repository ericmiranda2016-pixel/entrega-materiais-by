/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
// Relatório do Turno Modelo B híbrido dashboard (Eric 14/12/2026):
// hierarquia em faixa acima dos KPIs, KPIs só rótulo/número (feito
// laranja × meta azul), motoristas/ritmo acumulado/anel, lotes em
// tabela, observações curtas + complemento. Pendências/Cobrança
// compartilham o topo e mantêm o miolo. Bilíngue PT/ZH, claro/escuro.
const RelatorioPng = (() => {
  'use strict';

  const W = 1240;
  const MX = 28;
  const CW = W - 2 * MX;
  const GAP = 14; // respiro único entre cartões/seções do Modelo B
  const PAD = 18; // padding interno único dos cartões
  const SANS = '"IBM Plex Sans", "Microsoft YaHei", "Segoe UI", Arial, sans-serif';
  const MONO = '"IBM Plex Mono", "Microsoft YaHei", Consolas, monospace';

  const PALETTES = {
    dark: {
      isWhite: false, bg: '#05080D', surface: '#0D121A', surface2: '#101620',
      border: '#2A3648', text: '#F0F5FB', muted: '#94A3B8', faint: '#6E7C91',
      blue: '#38BDF8', cyan: '#38BDF8', green: '#34D399', amber: '#F5C574',
      red: '#F87171', track: '#263040', chip: '#16233C',
      orange: '#FF7A1A', orangeText: '#FF7A1A', onOrange: '#0A0A0A',
      metaBlue: '#38BDF8', hierBg: '#20160A', hierBorder: '#FF7A1A',
      doneBg: '#062D22', doingBg: '#3A200C'
    },
    white: {
      isWhite: true, bg: '#EEF2F7', surface: '#FFFFFF', surface2: '#F8FAFC',
      border: '#D7E0EE', text: '#12233B', muted: '#64748B', faint: '#94A3B8',
      blue: '#1677C8', cyan: '#1677C8', green: '#0D9468', amber: '#D97706',
      red: '#DC2626', track: '#E2E8F0', chip: '#E8EEF7',
      orange: '#EA580C', orangeText: '#C2410C', onOrange: '#FFFFFF',
      metaBlue: '#1677C8', hierBg: '#FFFAF3', hierBorder: '#FDBA74',
      doneBg: '#E0F7EE', doingBg: '#FFF4E6'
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

    // Quebra como na barra editável: Enter vira linha nova (parágrafo
    // vazio vira linha em branco) e linha longa quebra na largura da
    // caixa sem cortar palavra. Token maior que a caixa (ZH traduzido
    // sai sem espaços) quebra por caractere, senão estoura numa linha
    // só para fora do relatório (correção do Eric, 14/12/2026).
    wrap(s, font, maxW) {
      const lines = [];
      String(s ?? '').split(/\r\n|\r|\n/).forEach((par) => {
        if (!par.trim()) { lines.push(''); return; }
        let cur = '';
        par.trim().split(/\s+/).forEach((wd) => {
          const t = cur ? `${cur} ${wd}` : wd;
          if (this.tw(t, font) <= maxW) { cur = t; return; }
          if (cur) lines.push(cur);
          if (this.tw(wd, font) <= maxW) { cur = wd; return; }
          let chunk = '';
          for (const ch of wd) {
            if (chunk && this.tw(chunk + ch, font) > maxW) {
              lines.push(chunk);
              chunk = ch;
            } else chunk += ch;
          }
          cur = chunk;
        });
        if (cur) lines.push(cur);
      });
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

    polyline(points, color, width = 3) {
      if (!this.ctx || points.length < 2) return;
      const ctx = this.ctx;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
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

  // Topo Modelo B (Eric 14/12/2026): selo BYD, título bilíngue com
  // selo do turno atual ao lado (Turno B · B班), carimbo em pílula e
  // hierarquia em faixa de destaque acima dos KPIs — nomes só em
  // português, funções PT/ZH. Compartilhado com Pendências/Cobrança;
  // o miolo desses dois não muda.
  function header(c, data) {
    const p = c.p;
    let y = MX;
    c.rrect(MX, y, 74, 40, 11, p.orange);
    c.text(MX + 37, y + 8, 'BYD', fSans(24, 700), p.onOrange, 'ma');
    const x = MX + 88;
    const titulo = data.titulo || 'Relatório do Turno';
    const tituloZh = data.tituloZh || '班次报告';
    const stamp = data.carimbo || ['', ''];
    const stampTxt = stamp[1] ? `${stamp[0]} · ${stamp[1]}` : stamp[0];
    const stampFont = fSans(14, 700);
    const bw = c.tw(stampTxt, stampFont) + 40;
    const sx = W - MX - bw;
    const titleMax = sx - x - 20;
    // Selo do turno ao lado do título: bilíngue se couber; se apertar,
    // o título encolhe um pouco e, em último caso, sai o ZH do selo —
    // nunca corta o turno nem encosta no carimbo.
    const letra = data.turnoLetra && data.turnoLetra !== '—' ? data.turnoLetra : '';
    const turnoTxt = data.turno || (letra ? `Turno ${letra}` : '');
    const turnoZh = data.turnoZh || (letra ? `${letra}班` : '');
    const turnoFont = fSans(15, 700);
    let turnoBadge = turnoTxt ? (turnoZh ? `${turnoTxt} · ${turnoZh}` : turnoTxt) : '';
    let turnoW = turnoBadge ? c.tw(turnoBadge, turnoFont) + 30 : 0;
    let titleSize = 30;
    while (turnoBadge && titleSize > 24
      && c.tw(titulo, fSans(titleSize, 700)) + 14 + turnoW > titleMax) titleSize -= 1;
    if (turnoBadge && turnoZh
      && c.tw(titulo, fSans(titleSize, 700)) + 14 + turnoW > titleMax) {
      turnoBadge = turnoTxt;
      turnoW = c.tw(turnoBadge, turnoFont) + 30;
    }
    const titleFont = fSans(titleSize, 700);
    const titleTxt = c.truncate(titulo, titleFont,
      turnoBadge ? titleMax - 14 - turnoW : titleMax);
    c.text(x, y + 3 + (30 - titleSize) / 2, titleTxt, titleFont);
    if (turnoBadge) {
      const bx = x + c.tw(titleTxt, titleFont) + 14;
      c.rrect(bx, y + 3, turnoW, 34, 17, p.hierBg, p.hierBorder, 1);
      c.text(bx + turnoW / 2, y + 11, turnoBadge, turnoFont, p.orangeText, 'ma');
    }
    const sub = `${tituloZh} · ${data.dataLinha || ''}`;
    c.text(x, y + 42, c.truncate(sub, fSans(15), titleMax), fSans(15), p.muted);
    const stampColor = data.carimboCor || p.orange;
    c.rrect(sx, y + 2, bw, 36, 18, p.hierBg, stampColor, 1);
    c.text(sx + bw / 2, y + 11, stampTxt, stampFont, stampColor, 'ma');
    y += 72;
    const papeis = Array.isArray(data.responsaveis) ? data.responsaveis : [];
    if (papeis.length) {
      const h = 66;
      c.rrect(MX, y, CW, h, 12, p.hierBg, p.hierBorder, 1);
      c.rrect(MX + 8, y + 10, 5, h - 20, 3, p.orange);
      const col = CW / papeis.length;
      papeis.forEach(([papel, papelZh, nome], i) => {
        const cx = MX + i * col + 26;
        if (i) c.vline(MX + i * col, y + 12, y + h - 12, p.hierBorder);
        c.text(cx, y + 10, `${papel} / ${papelZh}`, fSans(13, 700), p.orangeText);
        c.text(cx, y + 30, c.truncate(nome || '—', fSans(24, 700), col - 52), fSans(24, 700));
      });
      y += h + GAP;
    }
    return y;
  }

  // KPIs de Pendências/Cobrança em cartões simétricos (mesma grade).
  function kpiRuler(c, y, items) {
    const p = c.p;
    const gap = 16;
    const colW = (CW - gap * (items.length - 1)) / items.length;
    const h = 118;
    items.forEach((item, i) => {
      const x = MX + i * (colW + gap);
      c.rrect(x, y, colW, h, 14, p.surface, p.border, 2);
      c.text(x + colW / 2, y + 14, item.label, fSans(15, 700), p.muted, 'ma');
      c.text(x + colW / 2, y + 36, item.zh, fSans(15), p.faint, 'ma');
      c.text(x + colW / 2, y + 56, c.truncate(item.value, fSans(36, 700), colW - 24),
        fSans(36, 700), item.color || p.text, 'ma');
      if (item.sub) {
        c.text(x + colW / 2, y + 96, c.truncate(item.sub, fSans(14), colW - 20),
          fSans(14), p.faint, 'ma');
      }
    });
    return y + h + 22;
  }

  function cardTitle(c, x, y, pt, zh, right) {
    const p = c.p;
    c.text(x, y, pt, fSans(17, 700));
    c.text(x + c.tw(pt, fSans(17, 700)) + 10, y + 2, zh, fSans(13), p.muted);
    if (right) return right;
    return null;
  }

  // 4 KPIs do geral: só rótulo e número, sem descrição (Eric 14/12).
  // Feito em laranja, meta/programado em azul.
  function kpiCards(c, y, d) {
    const p = c.p;
    const gap = GAP;
    const colW = (CW - gap * 3) / 4;
    const h = 92;
    const frac = (i, label, feito, meta, pct) => {
      const x = MX + i * (colW + gap);
      c.rrect(x, y, colW, h, 12, p.surface, p.border, 1);
      c.text(x + colW / 2, y + 12, label, fSans(13, 700), p.muted, 'ma');
      const f1 = fSans(36, 700);
      const a = String(feito); const b = String(meta);
      const totalW = c.tw(a, f1) + c.tw(' / ', f1) + c.tw(b, f1);
      let tx = x + (colW - totalW) / 2;
      c.text(tx, y + 32, a, f1, p.orangeText); tx += c.tw(a, f1);
      c.text(tx, y + 32, ' / ', f1, p.faint); tx += c.tw(' / ', f1);
      c.text(tx, y + 32, b, f1, p.metaBlue);
      c.bar(x + PAD, y + h - 18, colW - 2 * PAD, 7, pct, p.orange);
    };
    frac(0, 'VIAGENS / META · 车次/目标', d.viagensFeitas, d.viagensMeta, d.pctViagens);
    frac(1, 'PALETES / PROGRAMADO · 托盘/计划', d.paletesEntregues, d.paletesProgramado, d.pctPaletesEntregues);
    const x2 = MX + 2 * (colW + gap);
    c.rrect(x2, y, colW, h, 12, p.surface, p.border, 1);
    c.text(x2 + colW / 2, y + 12, 'VIAGENS / HORA · 车次/小时', fSans(13, 700), p.muted, 'ma');
    c.text(x2 + colW / 2, y + 32, d.viagensHoraTxt, fSans(36, 700), p.green, 'ma');
    c.bar(x2 + PAD, y + h - 18, colW - 2 * PAD, 7, d.viagensHoraPct, p.green);
    const x3 = MX + 3 * (colW + gap);
    c.rrect(x3, y, colW, h, 12, p.surface, p.border, 1);
    c.text(x3 + colW / 2, y + 12, 'LOTES / 批次', fSans(13, 700), p.muted, 'ma');
    const half = colW / 2;
    c.vline(x3 + half, y + 36, y + h - 14, p.border);
    c.text(x3 + half / 2, y + 32, String(d.lotesConcluidos), fSans(36, 700), p.green, 'ma');
    c.text(x3 + half / 2, y + h - 24, 'CONCLUÍDOS / 已完成', fSans(10.5, 700), p.green, 'ma');
    c.text(x3 + half + half / 2, y + 32, String(d.lotesAFazer), fSans(36, 700), p.orangeText, 'ma');
    c.text(x3 + half + half / 2, y + h - 24, 'A FAZER / 待完成', fSans(10.5, 700), p.orangeText, 'ma');
    return y + h + GAP;
  }

  // Meio em 3 colunas simétricas: motoristas (barra), viagens por
  // hora (barras + acumulado) e anel da meta de viagens.
  function middleSection(c, y, d) {
    const p = c.p;
    const gap = GAP;
    const wDrivers = 388;
    const wRing = 292;
    const wHours = CW - wDrivers - wRing - gap * 2;
    const xD = MX;
    const xH = MX + wDrivers + gap;
    const xR = MX + wDrivers + gap + wHours + gap;
    const drivers = d.drivers || [];
    const rowH = 54;
    const hDrivers = 48 + Math.max(1, drivers.length) * rowH - 8 + PAD;
    const h = Math.max(374, hDrivers);
    [ [xD, wDrivers], [xH, wHours], [xR, wRing] ].forEach(([x, w]) =>
      c.rrect(x, y, w, h, 12, p.surface, p.border, 1));

    cardTitle(c, xD + PAD, y + 16, 'MOTORISTAS', '/ 司机');
    if (!drivers.length) {
      c.text(xD + PAD, y + 52, 'Nenhum motorista assumiu frota.', fSans(15), p.muted);
      c.text(xD + PAD, y + 76, '本班暂无司机接车。', fSans(14), p.faint);
    }
    const maxViagens = Math.max(1, ...drivers.map((r) => r.viagensNum || 0));
    drivers.forEach((r, i) => {
      const ry = y + 48 + i * rowH;
      // Viagens em destaque (Eric 14/12): número laranja à direita +
      // barra mais grossa; paletes por motorista fora (o total segue
      // no KPI). Abaixo do nome, horas no turno discretas e tempo de
      // ciclo um pouco em destaque (negrito; vermelho só no alerta),
      // para a leitura do motorista ficar clara sem competir.
      const rightX = xD + wDrivers - PAD;
      const label = 'viagens';
      const labelW = c.tw(label, fSans(12, 700));
      const num = String(r.viagensNum || 0);
      const numW = c.tw(num, fSans(25, 700));
      const nomeMax = wDrivers - 2 * PAD - numW - labelW - 26;
      const nome = c.truncate(r.nome, fSans(14, 700), nomeMax);
      c.text(xD + PAD, ry, nome, fSans(14, 700));
      let infoX = xD + PAD;
      // Horas: duracao ganha "no turno"; marcador "sem passagem"
      // (data antiga/fechada sem passagem, PT/ZH) entra como esta,
      // no mesmo slot e sem mudar o layout. Vazio/"—" omite.
      const horasTxt = (!r.horas || r.horas === '—') ? ''
        : (String(r.horas).startsWith('sem passagem')
          ? `${r.horas} · ` : `${r.horas} no turno · `);
      if (horasTxt) {
        c.text(infoX, ry + 20, horasTxt, fSans(12.5), p.muted);
        infoX += c.tw(horasTxt, fSans(12.5));
      }
      c.text(infoX, ry + 19, `ciclo ${r.ciclo || '—'}`,
        fSans(13, 700), r.cicloAlerta ? p.red : p.text);
      c.text(rightX - labelW - 8, ry - 2, num, fSans(25, 700), p.orangeText, 'ra');
      c.text(rightX, ry + 12, label, fSans(12, 700), p.muted, 'ra');
      c.bar(xD + PAD, ry + 38, wDrivers - 2 * PAD, 8, (r.viagensNum || 0) / maxViagens, p.orange);
    });

    cardTitle(c, xH + PAD, y + 16, 'VIAGENS POR HORA', '/ 按小时车次');
    const hours = d.hours || [];
    if (hours.length) {
      const last = hours[hours.length - 1];
      c.text(xH + wHours - PAD, y + 18, `últ. hora: ${last.label} · ${last.valor}/h`,
        fSans(12), p.muted, 'ra');
    }
    c.rrect(xH + PAD, y + 46, 14, 14, 4, p.orange);
    c.text(xH + PAD + 22, y + 45, 'quantidade/hora', fSans(13), p.muted);
    const legW = c.tw('quantidade/hora', fSans(13));
    c.dot(xH + PAD + 40 + legW, y + 53, 7, p.amber);
    c.text(xH + PAD + 54 + legW, y + 45, 'acumulado', fSans(13), p.muted);
    const chartX = xH + 34;
    const chartW = wHours - 68;
    const base = y + h - 42;
    const top = y + 84;
    if (!hours.length) {
      c.text(chartX, top + 24, 'Sem viagens registradas.', fSans(15), p.muted);
      c.text(chartX, top + 48, '暂无车次记录。', fSans(14), p.faint);
    } else {
      const maxV = Math.max(1, ...hours.map((hh) => hh.valor));
      const total = hours.reduce((s, hh) => s + hh.valor, 0);
      const slot = chartW / hours.length;
      const bw = Math.min(58, slot - 16);
      let acc = 0;
      const points = [];
      hours.forEach((hh, i) => {
        const cx = chartX + slot * i + slot / 2;
        const bh = Math.max(8, Math.round((base - top) * (hh.valor / (maxV * 1.15))));
        c.rrect(cx - bw / 2, base - bh, bw, bh, 7, p.orange);
        c.text(cx, base - bh - 22, String(hh.valor), fSans(15, 700), p.text, 'ma');
        c.text(cx, base + 8, hh.label, fSans(13), p.muted, 'ma');
        acc += hh.valor;
        const ay = base - Math.round((base - top) * (total ? acc / (total * 1.1) : 0));
        points.push([cx, ay]);
      });
      c.line(chartX, base, chartX + chartW, p.border, 2);
      c.polyline(points, p.amber, 3);
      points.forEach(([px, py]) => {
        c.dot(px, py, 6, p.amber);
        c.dot(px, py, 2.5, p.surface);
      });
    }

    c.text(xR + wRing / 2, y + 16, 'CUMPRIMENTO DA META', fSans(16, 700), p.text, 'ma');
    c.text(xR + wRing / 2, y + 40, '目标完成情况', fSans(13), p.muted, 'ma');
    const cx = xR + wRing / 2;
    const cy = y + 68 + (h - 152) / 2;
    const r = Math.min(100, (h - 184) / 2);
    c.ring(cx, cy, r, d.pctViagens, p.orange, 26);
    c.text(cx, cy - 26, `${Math.round((d.pctViagens || 0) * 100)}%`, fSans(44, 700), p.text, 'ma');
    c.text(cx, y + h - 58, `${d.viagensFeitas} / ${d.viagensMeta} viagens`, fSans(16, 700), p.text, 'ma');
    c.text(cx, y + h - 34, `paletes enviados: ${d.paletesEntregues}`, fSans(13), p.muted, 'ma');
    return y + h + GAP;
  }

  // Lotes em tabela: status por lote, sem repetir a contagem
  // concluídos/a fazer acima da tabela (já está no KPI).
  function lotsTable(c, y, rows) {
    const p = c.p;
    const rowH = 38;
    const h = 78 + Math.max(1, rows.length) * rowH - 5 + PAD;
    c.rrect(MX, y, CW, h, 12, p.surface, p.border, 1);
    cardTitle(c, MX + PAD, y + 16, 'LOTES DO TURNO', '/ 批次明细');
    const cols = [
      ['LOTE', MX + PAD, 'la'], ['MODELO', MX + 248, 'la'],
      ['PISO / META', MX + 392, 'la'], ['FALTA', MX + 532, 'la'],
      ['STATUS', MX + 650, 'ma'], ['PROGRESSO', MX + 828, 'la']
    ];
    cols.forEach(([label, x, anch]) => c.text(x, y + 48, label, fSans(12, 700), p.faint, anch));
    c.line(MX + PAD, y + 70, W - MX - PAD, p.border);
    if (!rows.length) {
      c.text(MX + PAD, y + 86, 'Nenhum lote no filtro selecionado. · 所选条件下暂无批次。',
        fSans(15), p.muted);
    }
    rows.forEach((r, i) => {
      const ry = y + 78 + i * rowH;
      const done = r.isDone || r.finalizado;
      c.text(MX + PAD, ry + 8, c.truncate(r.label, fSans(16, 700), 216), fSans(16, 700));
      c.text(MX + 248, ry + 8, r.model, fSans(15), p.muted);
      c.text(MX + 392, ry + 8, `${r.enviado}/${r.meta}`, fSans(15), p.text);
      c.text(MX + 532, ry + 8, String(r.saldo), fSans(15, 700), r.saldo ? p.orangeText : p.green);
      const status = done ? 'FINALIZADO' : (r.enviado > 0 ? 'ANDAMENTO' : 'PENDENTE');
      c.rrect(MX + 574, ry + 5, 152, 28, 14, done ? p.doneBg : p.doingBg);
      c.text(MX + 650, ry + 12, status, fSans(12, 700), done ? p.green : p.orangeText, 'ma');
      c.text(MX + 828, ry + 8, r.pctTxt, fSans(15, 700), done ? p.green : p.orangeText);
      c.bar(MX + 892, ry + 15, W - MX - PAD - (MX + 892), 8, r.pct, done ? p.green : p.orange);
      if (i < rows.length - 1) c.line(MX + PAD, ry + rowH - 1, W - MX - PAD, p.border);
    });
    return y + h + GAP;
  }

  function avariasCard(c, y, rows) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return y;
    const p = c.p;
    const blocks = list.map((r) => {
      const titulo = `${r.hora || ''} · ${r.nome_lote} · ${r.modelo_base} — ${r.componente} · ${r.quantidade} un.`;
      const lines = c.wrap(r.descricao || '', fSans(17), CW - 44);
      const zhLines = r.descricaoZh ? c.wrap(r.descricaoZh, fSans(15), CW - 44) : [];
      return { titulo, lines, zhLines, h: 30 + lines.length * 24 + zhLines.length * 22 };
    });
    const h = 64 + blocks.reduce((s, b) => s + b.h, 0) + 12;
    c.rrect(MX, y, CW, h, 12, p.surface, p.border, 1);
    cardTitle(c, MX + PAD, y + 16, 'AVARIAS DO TURNO', '/ 本班损坏记录');
    let ty = y + 58;
    blocks.forEach((b) => {
      c.text(MX + 22, ty, c.truncate(b.titulo, fSans(17, 700), CW - 44), fSans(17, 700), p.red);
      ty += 28;
      b.lines.forEach((ln) => { c.text(MX + 22, ty, ln, fSans(17)); ty += 24; });
      b.zhLines.forEach((ln) => { c.text(MX + 22, ty, ln, fSans(15), p.muted); ty += 22; });
      ty += 2;
    });
    return y + h + GAP;
  }

  // Observações curtas + complemento em metades iguais. Atraso cita
  // frota/tempo, nunca o motorista (privacidade, Eric 14/12).
  function bottomCards(c, y, items, editable) {
    const p = c.p;
    const gap = GAP;
    const half = (CW - gap) / 2;
    const innerW = half - 2 * PAD;
    const obsBlocks = (items || []).slice(0, 5).map((it) => ({
      lines: c.wrap(`• ${it.texto}`, fSans(14), innerW),
      zhLines: it.textoZh ? c.wrap(it.textoZh, fSans(12), innerW) : []
    }));
    const obsH = 48 + (obsBlocks.length
      ? obsBlocks.reduce((s, b) => s + b.lines.length * 20 + b.zhLines.length * 17 + 6, 0)
      : 42) + PAD;
    const texto = (editable && editable.texto) || '';
    const compLines = texto ? c.wrap(texto, fSans(14), innerW) : [];
    const compZh = texto && editable.textoZh ? c.wrap(editable.textoZh, fSans(12), innerW) : [];
    const compH = 48 + (texto
      ? compLines.length * 21 + (compZh.length ? 5 + compZh.length * 18 : 0) +
        (editable.autor ? 22 : 0)
      : 42) + PAD;
    const h = Math.max(128, obsH, compH);
    c.rrect(MX, y, half, h, 12, p.surface, p.border, 1);
    c.rrect(MX + half + gap, y, half, h, 12, p.surface, p.border, 1);
    cardTitle(c, MX + PAD, y + 16, 'OBSERVAÇÕES', '/ 备注');
    cardTitle(c, MX + half + gap + PAD, y + 16, 'COMPLEMENTO DA LIDERANÇA', '/ 补充');
    let ty = y + 48;
    if (!obsBlocks.length) {
      c.text(MX + PAD, ty, 'Sem observações automáticas neste turno.', fSans(14), p.muted);
      c.text(MX + PAD, ty + 21, '本班暂无自动记录的备注。', fSans(13), p.faint);
    }
    obsBlocks.forEach((b) => {
      b.lines.forEach((ln) => { c.text(MX + PAD, ty, ln, fSans(14)); ty += 20; });
      b.zhLines.forEach((ln) => { c.text(MX + PAD, ty, ln, fSans(12), p.muted); ty += 17; });
      ty += 6;
    });
    const cx = MX + half + gap + PAD;
    let cy = y + 48;
    if (!texto) {
      c.text(cx, cy, 'Sem complemento registrado neste turno.', fSans(14), p.faint);
      c.text(cx, cy + 21, '本班暂未填写补充备注。', fSans(13), p.faint);
    } else {
      compLines.forEach((ln) => { c.text(cx, cy, ln, fSans(14)); cy += 21; });
      if (compZh.length) {
        cy += 5;
        compZh.forEach((ln) => { c.text(cx, cy, ln, fSans(12), p.muted); cy += 18; });
      }
      if (editable.autor) {
        c.text(cx, y + h - 28, c.truncate(editable.autor, fSans(12), innerW), fSans(12), p.faint);
      }
    }
    return y + h + GAP;
  }

  function footer(c, y, lines) {
    const p = c.p;
    lines.forEach(([pt, zh]) => {
      c.text(MX, y, c.truncate(pt, fSans(13), CW - 320), fSans(13), p.muted);
      c.text(W - MX, y, zh, fSans(12), p.faint, 'ra');
      y += 20;
    });
    return y + 8; // margem inferior = MX, igual à do topo
  }

  function drawGeneral(c, d) {
    if (c.ctx) { c.ctx.fillStyle = c.p.bg; c.ctx.fillRect(0, 0, W, d.altura || 4200); }
    let y = header(c, d);
    y = kpiCards(c, y, d);
    y = middleSection(c, y, d);
    y = lotsTable(c, y, d.lots);
    y = avariasCard(c, y, d.avarias);
    y = bottomCards(c, y, d.observations, d.editable);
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
    if (rotuloComp) { c.text(MX + 22, y, rotuloComp, fSans(16), p.faint); y += 30; }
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
    y = c.section(y, '01 · Lotes em aberto por componente', '待发批次及物料明细',
      '');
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
    y = c.section(y, '01 · Falta receber por lote e componente', '各批次待收货明细',
      '');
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
    y = c.section(y, '02 · Pool avulso', '散件池', '');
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
    const desconhecidas = [];
    // Parágrafo a parágrafo: o Enter da barra editável aparece igual
    // no ZH do relatório, não achatado numa linha só.
    const zh = String(texto || '').split(/\r\n|\r|\n/).map((par) => {
      if (!par.trim()) return '';
      return par.split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((frase) => {
          const r = traduzirFrase(frase);
          r.desconhecidas.forEach((d) => { if (!desconhecidas.includes(d)) desconhecidas.push(d); });
          return r.zh;
        }).join('');
    }).join('\n').trim();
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
