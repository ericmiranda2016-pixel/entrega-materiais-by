# DESIGN.md — decisões de design do Entrega de Materiais BYD

Congelado em 11/12/2026 (Eric aprovou a direção completa, P0–P6).
Nenhuma mudança visual futura pode quebrar estas decisões sem o Eric decidir.
O tema BYD **não muda**: fundo `#060A13`, superfícies `#0D1424`/`#141E33`,
azul `#1D4ED8`, ciano `#00A8E8`, raio de card 14 px, português, mobile-first.

## As 5 decisões

1. **Tipo** — IBM Plex Sans (texto e títulos) + IBM Plex Mono (dados, timers,
   códigos, IDs, rótulos). Nada de Inter/fonte do sistema como identidade.
   Escala: título de tela 20/600 · seção 16/600 · KPI-herói 28–32/700 ·
   KPI 20–28/700 · corpo 14 · dados 12–13 mono · rótulo 11 maiúsculo mono
   com tracking 0.06em. `font-variant-numeric: tabular-nums` em todo KPI,
   timer, tabela e ID.
2. **Cor** — 60% fundo, 30% superfícies/texto, 10% acento com função fixa:
   **azul `#1D4ED8` = só ação** (um botão primário por tela, aba ativa,
   seleção, foco); **ciano `#00A8E8` = só "ao vivo"** (timer do ciclo rodando,
   EM ROTA). Status (vermelho/âmbar/verde/roxo-divergência) sempre com
   ícone + texto, nunca só por cor.
3. **Layout** — alinhado à esquerda; listas com régua (divisória fina), não
   grade de cards; 1 número-herói por tela; exceção primeiro (crítico no
   topo). Três tratamentos de superfície: aberto/com régua (Cockpit,
   auditoria, listas), card 14 px (1–2 módulos de ação por tela), faixa com
   barra lateral 3 px (linha de exceção).
4. **Densidade** — escala de 4 px (`4, 8, 12, 16, 24, 32`); tela 16 px, card
   16 px, grupos 8–12 px, seções 16–24 px. Toque: ação primária 52 px,
   linhas ≥ 56 px, chips ≥ 44 px, ≥ 12 px entre botões de ação.
5. **Tom** — português de operação, curto e específico (`Lotes`, `Viagens`,
   `SLA`, `Auditoria`, `Em rota`, `Atrasado`). Nada de texto genérico.

## Regras derivadas

- **Elevação no escuro = claridade, não sombra.** Card sem sombra; sombra só
  em overlay (sheet, toast, login). Escada: `#060A13` → `#0D1424` → `#141E33`.
- **Raios:** card 14 px · controles/botões/inputs 10 px · selos 8 px ·
  linhas com régua 0 · pill só para status e chips seletores.
- **Ícones:** Lucide outline, stroke 2 px, um ícone por conceito, via
  `iconSvg()` (`icons.js`). Zero emoji na interface. Emoji só no texto de
  mensagem (WhatsApp, relatório bilíngue, PNG) — lá ele ajuda a varrer.
- **Movimento:** 150 ms (pressão/hover) · 200 ms (seleção) · 300 ms (painel/
  tela) · 400 ms máx. Só `transform`/`opacity`, easing
  `cubic-bezier(0.2, 0, 0, 1)`. Sem bounce/elástico, sem fade ao rolar.
  `prefers-reduced-motion` sempre respeitado.
- **Fontes auto-hospedadas** em `fonts.css` (woff2 embutido em base64, subconjunto latino,
  `font-display: swap`, cache no service worker) — o PWA segue rápido e
  offline.

## Banidos

Emoji como ícone · gradiente decorativo · vidro/brilho (`backdrop-filter`) ·
mesmo raio em tudo · fade-e-slide ao rolar · sombra como elevação no escuro ·
azul/ciano como decoração · fonte da moda (Space Grotesk/Geist já são o
segundo padrão de IA).

## Aceitação (celular de 360 px)

1. Número crítico identificável em 3 s a um braço de distância.
2. Azul/ciano < 10% dos pixels, só em ação/ao vivo.
3. Três tratamentos de superfície, não um.
4. Ação primária acerta com polegar/luva.
5. Timer muda sem nada tremer.
6. Busca por emoji/`gradient` nas strings de UI: zero (exceções: shimmer do
   skeleton, máscara da tabela, texto de mensagem).
