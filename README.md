# Entrega de Materiais BYD

PWA de operação do pátio (viagens por lote/componente/paletes, ciclo de
frota com SLA, cockpit bilíngue PT/ZH, relatório PNG do turno).
Publicado via GitHub Pages a partir deste repo; backend Supabase
(Postgres + REST + Realtime), sem build: HTML/CSS/JS direto.

© 2026 Eric Miranda — Implementação, desenvolvido para a operação de
Transferência de Materiais - BYD Auto Brasil. Responsável: Eric Miranda ·
Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B.

## Arquivos

| Arquivo | Papel |
|---|---|
| `index.html` | Estrutura + sistema visual único (CSS) + ordem dos scripts |
| `icons.js` | Ícones SVG inline |
| `util.js` | Regras puras compartilhadas (turno, contagem, conferência) |
| `db.js` | Camada de dados: Supabase, fila offline, sync, permissões |
| `dicionario-zh.js` | Dicionário PT→ZH offline do relatório/complemento |
| `relatorio-png.js` | Pintor do relatório PNG (Modelo B) |
| `cockpit.js` | Cockpit, fechamento e relatórios |
| `frota.js` | Frotas, tela do motorista, passagem automática |
| `estoque.js` | Estoque, entradas, alocação AVULSO |
| `app.js` | Operação, login, cadastros, sheets, boot |
| `sw.js` | Service worker (network-first com timeout, fallback offline) |
| `fonts.css` | IBM Plex auto-hospedada (offline) |
| `supabase/` | Schema, triggers, backup e standby — ver `supabase/README.md` |
| `legado/` | Era Apps Script/Sheets, só referência — nada é carregado |

## Regras que não se mexem sem o Eric

- **Ordem dos scripts no fim do `index.html` é contrato**: os módulos
  são IIFEs que leem globais dos anteriores, e os scripts inline do fim
  dependem dos externos já executados. Nada de `defer`/`async` sem
  refazer o boot com prova.
- Tema BYD, variáveis CSS, `byd_theme_mode`, IDs do `index.html` e a
  lógica do `cockpit.js` não mudam sem aprovação prévia.
- Nada sobe sem o "pode subir" dele; antes de subir, informar o que
  muda, por que muda e se o teste deu certo. Depois do commit, revisar
  o app publicado antes de ele abrir.
- CSS duplicado divergente no `index.html`: merge só com prova visual
  separada (decisão dele, futuro).
- Segurança estrutural (identidade no banco, PIN protegido, RLS
  restritiva) é projeto futuro já decidido — as permissões de hoje são
  da camada de dados no cliente.

## Contagem (regra vigente)

Viagens = lançamentos dos operadores + correções diretas + apoio
concluído, sem exigir conferência com o ciclo do motorista. Duas
entregas na mesma saída contam 2 quando os dois lados marcam a dupla.
Paletes vêm só dos lançamentos. Correção da fila de pendências só
Liderança/Suporte/Admin Geral.
