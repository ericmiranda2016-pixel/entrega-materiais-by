# supabase/ — índice

Nada aqui roda sozinho: SQL só é executado no painel com aprovação do
Eric, por mudança. Backup contém PINs — arquivo secreto, nunca
commitar, enviar ou anexar.

| Arquivo | O que é |
|---|---|
| `schema.sql` | Estrutura reconstruída (inferida) do banco — não é DDL real exportado; conferir no painel antes de recriar algo |
| `triggers-funcoes.sql` | Funções/triggers copiados da produção (saldo de estoque, frota ocupada) |
| `standby-schema.sql` | Estrutura do projeto standby — rodar uma vez, só num projeto novo e vazio |
| `avarias.sql` | Tabela de avarias (executado em 11/12/2026 nos dois projetos) |
| `motorista_turno_eventos.sql` | Marcos do motorista no relatório |
| `grants-tabelas-novas.sql` | Grants das tabelas criadas via SQL para a chave pública |
| `backfill-data-ref-turno-c.sql` | Backfill de `data_ref` do Turno C |
| `export-backup.mjs` / `restaurar-backup.mjs` | Backup semanal e restauração no standby |
| `README-backup.md` | Procedimento de backup (Free não tem PITR) |
| `README-standby.md` | Standby: sincroniza semanal, **nunca ativa sozinho** — virada é manual, decisão do Eric |

Estado conhecido (14/12/2026): 17 tabelas, banco ~27 MB de 500 MB,
egress ~0,2 GB de 5 GB no ciclo. Gatilhos: alerta em projeção acima
de 3,5 GB; reserva antecipada em 4,5 GB.
