# Banco standby — Entrega de Materiais BYD

Segundo projeto Supabase **reserva**: recebe cópia do backup semanal e
só vira principal se o projeto atual (`byd-logistica`) morrer, estourar
de vez ou ficar inacessível. **Só um banco grava por vez** — standby
não é banco gêmeo ativo (dois ativos divergem saldo/viagem e exigem
reconciliação manual). Montado a pedido do Eric em 11/12/2026; nada
aqui toca a operação atual.

## Peças do kit

| Arquivo | O que é |
|---|---|
| `standby-schema.sql` | Estrutura completa (17 tabelas, RLS/policies, GRANTs, realtime 13 tabelas, seed da escala, função de limpeza) para projeto novo |
| `restaurar-backup.mjs` | Carrega uma pasta de backup no standby via REST, ordem segura, upsert idempotente, conferência de contagem, `--dry-run` |
| `export-backup.mjs` + `README-backup.md` | Backup semanal da produção (já agendado, segundas ~08:32) |

## Montagem (uma vez, ~15 min, com OK do Eric)

1. Painel Supabase → **New project** (ex.: `byd-entrega-standby`),
   mesma organização, plano Free, região próxima da atual.
2. **SQL Editor** do projeto novo → colar `standby-schema.sql` inteiro
   → Run. Conferir: 17 tabelas, realtime com 13, escala com 6 linhas.
3. **Pendente conhecido:** triggers de saldo e de frota ocupada só
   existem no painel de produção (corpo não versionado). Copiar o DDL
   real (consulta 3 do `README-backup.md`) e rodar no standby; colar
   também no fim do `standby-schema.sql`. Sem eles o standby grava,
   mas o saldo não recalcula sozinho.
4. Carga inicial a partir do backup mais recente (comando abaixo).
5. Guardar URL + chave anon do standby **fora do GitHub** (a chave é
   pública por natureza, mas não há por que espalhar; nunca a
   `service_role`).

## Sincronizar a partir do backup semanal

Depois de cada backup (segunda de manhã), apontar o restaurar para o
**standby** — nunca para a produção:

```bash
SUPABASE_URL="https://<standby>.supabase.co" \
SUPABASE_ANON_KEY="<chave anon do standby>" \
node supabase/restaurar-backup.mjs ~/workspace/backups-entrega/backup-AAAA-MM-DD
```

- Idempotente: rodar de novo com o mesmo backup não duplica
  (upsert por PK/unique; tabelas de histórico sem chave natural só
  completam o que falta).
- Conferência automática no fim: linhas no standby × backup.
- Antes de confiar: `node supabase/restaurar-backup.mjs <pasta> --dry-run`
  valida manifest, hashes e contagens sem rede.
- **Não apaga** no standby o que foi apagado na produção (ex.: limpeza
  de 14 dias): o standby acumula histórico velho. Aceitável para
  reserva; numa virada, a retenção volta a limpar.

## Virar a chave em emergência (standby vira principal)

1. Confirmar que é mesmo o banco (não a rede do pátio): painel do
   Supabase fora do ar / projeto pausado / limite estourado sem saída
   rápida. Queda curta se resolve com a fila offline, sem virar.
2. Sincronizar o standby com o backup mais recente (acima). O que
   entrou na produção **depois da última cópia se perde** — avisar a
   liderança e relançar do papel/fila dos aparelhos o que der.
3. No `db.js`, trocar `SUPABASE_URL` e `SUPABASE_ANON_KEY` pelos do
   standby, subir o cache do `sw.js` e publicar (GitHub Pages).
4. Aparelhos: fechar e reabrir o app para pegar a versão nova;
   conferir login, um lançamento de teste e o selo de sincronizado.
5. Registrar a virada (data, motivo, último backup usado) e avisar os
   três turnos. A partir daí o standby **é** a produção: backup semanal
   passa a sair dele.

## Voltar para o projeto original

Só com calma, nunca no meio do turno: backup do standby atual →
restaurar no projeto original (mesmo script, variáveis trocadas) →
conferir contagens e saldo → trocar URL/chave de volta no `db.js` →
publicar → aparelhos fecham/reabrem. Se o original voltou porque o
ciclo de egress resetou, avaliar se vale voltar ou ficar.

## Riscos e limites (honesto)

- **Perda desde a última cópia:** sincronização é semanal; emergência
  na sexta perde até ~5 dias de lançamento que não esteja na fila dos
  aparelhos. Apertar para diário é possível (custo de egress
  desprezível), decisão do Eric.
- **PIN no backup:** a pasta de backup e o standby contêm
  `usuarios.pin` em texto claro, igual à produção. Tratar como
  segredo: fora do GitHub, sem WhatsApp/e-mail sem criptografia.
- **Policy permissiva igual à produção:** quem tem a chave anon do
  standby lê/escreve tudo nele. É o padrão atual, não recomendação;
  a raiz (identidade no banco) continua decisão separada.
- **Triggers não versionados** (item 3 da montagem): sem copiar do
  painel, saldo e trava de frota não se comportam igual.
- **Pausa por inatividade:** projeto Free sem uso pode pausar em
  recesso; a sincronização semanal conta como atividade. Se pausar,
  reativar pelo painel antes de sincronizar/virar.
- Standby **não** resolve estouro de egress do app em uso normal —
  quem cuida disso é a otimização + monitor semanal (gatilho 3,5 GB).

## Standby montado em 11/12/2026

- Projeto: `byd-logistica-standby` (ref `yrlbsihuoprtejvihvig`), us-west-2, Free.
- URL: https://yrlbsihuoprtejvihvig.supabase.co
- Chave publishable (pública, mesmo papel da chave do app): `sb_publishable_d-iDwZqjSGgAqrvh_4BgQw_JerKWAEs`
- Schema aplicado (16 tabelas, escala com 6 linhas) e cópia de 11/12 restaurada e conferida tabela a tabela.
- Sincronização: toda segunda, junto com o backup semanal (cron `backup-semanal-entrega`).
- Pendente antes de virar principal: copiar do painel de produção o DDL dos triggers de saldo e de frota ocupada (corpo não versionado).
