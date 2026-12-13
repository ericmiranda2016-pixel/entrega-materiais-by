# DESIGN.md — decisões de design do Entrega de Materiais BYD

Atualizado em 12/12/2026 (reconstrução completa autorizada pelo Eric, a partir
dos pacotes do Figma duplicados na conta dele: Operator-Grade, DataCanvas
Lite, Design System Free e Modern Industrial Login Screen, traduzidos para a
identidade BYD). Substitui a direção P0–P6 de 11/12 e a camada de tema da
tarde de 12/12. **Uma geração só**: nada de camada empilhada nem style inline
novo em template — componente novo nasce com classe neste sistema.

## O sistema

1. **Tipo** — IBM Plex Sans (texto/títulos) + IBM Plex Mono (dados, timers,
   rótulos). KPI-herói 36/700 · KPI 30/700 · título de tela 22/700 · seção
   16/700 · corpo 14 · dados 12–13 mono · rótulo 11 maiúsculo mono tracking
   0.06em. `tabular-nums` em KPI, timer, tabela e ID.
2. **Cor** — tokens nomeados claro/escuro (superfície, painel, borda, texto,
   muted, acento, status). Escuro: fundo `#05080F`, superfícies
   `#0A101D`/`#101A2C`, bordas `#1E2C47`/`#2E4470`. **Azul `#1D4ED8` = só
   ação** (um primário por tela, aba ativa, seleção, foco); **ciano
   `#00A8E8` = só ao vivo/SLA**. Status sempre forma + cor + texto, nunca só
   cor, nunca cartão inteiro tingido.
3. **Layout** — painel reto de borda fina (Operator-Grade), fileira de KPI e
   grade de painéis abertos (DataCanvas), login como tela própria com marca
   no topo e cartão central (Modern Industrial), escala de botão/campo com
   estados completos (Design System). Exceção primeiro, com barra lateral
   3 px. Listas com régua, números à direita em tabela.
4. **Densidade e simetria** — espaçamento 4-8-12-16-24; raios painel 8 ·
   controle 8 · selo 6 · navegação 12; toque mínimo 44 px, primário 52 px,
   linhas ≥ 56 px; grade simétrica 2 colunas no celular, KPI herói ocupando
   a fileira, 4 KPI em telas largas.
5. **Tom** — português de operação, curto e específico. Nada genérico.

## Regras derivadas

- **Elevação no escuro = claridade, não sombra.** Sombra só em overlay
  (sheet, toast, login).
- **Ícones:** Lucide outline via `iconSvg()`. Zero emoji na interface; emoji
  só em texto de mensagem (WhatsApp, relatório bilíngue, PNG).
- **Movimento:** 150 ms pressão · 200 ms seleção · 300 ms painel/tela ·
  400 ms máx, `cubic-bezier(.2,0,0,1)`, só transform/opacity.
  `prefers-reduced-motion` sempre respeitado. Splash curta em proporção
  real, saída suave para o login.
- **Botões de operação:** funções, ordem e nomes não mudam sem decisão do
  Eric. Inventário antes/depois conferido em toda reconstrução.
- **Fontes auto-hospedadas** em `fonts.css`, PWA rápido e offline.

## Banidos

Emoji como ícone · gradiente decorativo · vidro/brilho (`backdrop-filter`) ·
camada de CSS empilhada · style inline novo em template · cor dura fora dos
tokens · azul/ciano como decoração · filtro/controle falso.

## Aceitação (celular de 360–390 px)

1. Número crítico identificável em 3 s a um braço de distância.
2. Azul/ciano < 10% dos pixels, só em ação/ao vivo.
3. Grade simétrica, sem overflow, sem botão cortado ou coberto.
4. Ação primária acerta com polegar/luva; timer muda sem nada tremer.
5. Claro e escuro com a mesma estrutura e alinhamento.

## Matriz de estados de botão (curso Figma, aula 11)

Todo botão do app é conferido contra esta matriz; estado faltando é defeito:

| Estado | Como aparece |
|---|---|
| Default | Profundidade tátil: brilho superior, borda inferior grossa, sombra |
| Pressed (toque) | Afunda 2 px, sombra encolhe — resposta imediata, sem hover no celular |
| Foco (teclado) | Contorno azul 2 px visível |
| Desativado | 45% de opacidade, sem movimento, cursor bloqueado |
| Carregando | Spinner no lugar do ícone, toque bloqueado |
| Selecionado (chip/componente) | Borda azul + fundo suave + profundidade mantida |
