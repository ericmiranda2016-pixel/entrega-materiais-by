# Backup do banco — Entrega de Materiais BYD (Supabase)

> **Pendente de aprovação do Eric (11/12/2026).** Nada aqui foi executado
> contra produção na criação. O plano **Free não tem backup nem PITR**:
> se uma tabela for apagada ou corrompida, não existe "voltar atrás"
> pelo painel. Este kit é o seguro: exportação semanal das 17 tabelas
> + estrutura versionada.

## Arquivos desta pasta

| Arquivo | O que é |
|---|---|
| `export-backup.mjs` | Exporta as 17 tabelas (JSON + CSV) via REST com a chave anon |
| `schema.sql` | Estrutura reconstruída (tabelas, RLS, realtime, função de limpeza) com marcação confirmado/inferido |
| `backfill-data-ref-turno-c.sql` | Correção pontual da `data_ref` do Turno C (item 2) — **rodar backup antes** |
| `motorista_turno_eventos.sql` | DDL já existente da tabela de marcos do motorista (não alterado) |
| `README-backup.md` | Este guia |

As 17 tabelas: `usuarios`, `recursos_turno`, `modelos`, `lotes`,
`apontamentos`, `entradas_estoque`, `estoque_saldo`, `frotas_patio`,
`ciclos_viagens`, `config_frota`, `controle_turnos`, `escala_turnos`,
`passagens_turno`, `relatorios_turno`, `log_limpeza`,
`motorista_turno_eventos`, `avarias`.

## Como rodar o backup

Precisa de Node ≥ 18 no PC (o mesmo do VS Code serve). **Nenhum segredo
fica no script** — URL e chave vêm do ambiente. A chave é a **anon /
publishable**, a mesma que já está pública no app (`db.js`); **nunca**
use a `service_role` aqui.

**PowerShell (Windows):**

```powershell
cd <pasta do repositório>
$env:SUPABASE_URL = "https://<projeto>.supabase.co"
$env:SUPABASE_ANON_KEY = "<chave anon/publishable>"
node supabase/export-backup.mjs
```

**bash:**

```bash
SUPABASE_URL="https://<projeto>.supabase.co" \
SUPABASE_ANON_KEY="<chave anon/publishable>" \
node supabase/export-backup.mjs
```

Onde pegar os valores: painel do Supabase → projeto **byd-logistica** →
**Settings → API** (Project URL + chave `anon`/`publishable`). São os
mesmos valores que estão no topo do `db.js`.

O script cria `backup-AAAA-MM-DD-HHMM/` com um `.json` e um `.csv` por
tabela + `manifest.json` (linhas exportadas × total no banco, hash
SHA-256 de cada arquivo, erros se houver). Opções: `--out <pasta>`,
`--format json|csv|both`, `--tabelas a,b,c`, `--sem-pin`, `--help`.

> ⚠️ **O backup contém `usuarios.pin` em texto claro.** Trate a pasta
> como segredo: nunca commitar no GitHub, nunca enviar por WhatsApp ou
> e-mail sem criptografia. `--sem-pin` mascara o PIN, mas aí o backup
> não restaura os logins — serve só para consulta.

## Frequência e onde guardar

- **Semanal** (sugestão: segunda de manhã, antes do Turno B) **e sempre
  antes** de rodar SQL no painel (backfill, DDL, limpeza manual).
- Guardar **fora do Supabase e fora do GitHub**: pasta privada no Google
  Drive/OneDrive pessoal + cópia no PC. Manter pelo menos as **últimas
  4 semanas**; apagar as mais velhas (elas têm PIN dentro).
- Custo de egress: o banco tem ~27 MB; exportar tudo uma vez por semana
  é desprezível perto dos 5 GB/mês (uso atual ~0,18 GB).

## Por que REST + chave anon (e não pg_dump)

| | REST + anon (este script) | `pg_dump` com connection string |
|---|---|---|
| Credencial | Chave anon, já pública no app | Senha do banco (Settings → Database) — segredo de verdade |
| O que traz | Dados das 17 tabelas (JSON/CSV) | Dados + schema + funções + triggers, fiel |
| Pré-requisito | Node no PC | Instalar PostgreSQL client; liberar acesso direto |
| Limite | Só enxerga o que a policy deixa (hoje: tudo, policy permissiva) | Nenhum — é o dono do banco |
| Risco | Baixo; leitura apenas | Connection string vazada = banco inteiro |

Decisão: **REST + anon para a rotina semanal** (simples, sem segredo
novo). `pg_dump` fica como plano B para um retrato fiel ocasional
(ex.: antes de uma migração grande) — e é também o caminho se um dia
as policies apertarem e a anon parar de ler tudo. A `service_role`
**não** entra em nenhum dos dois: ela ignora RLS e não precisa existir
fora do painel.

## Como restaurar (se um dia precisar)

Ordem importa por causa dos triggers de saldo (ver aviso abaixo):

1. **Estrutura primeiro**: num projeto vazio, rodar `schema.sql` +
   `motorista_turno_eventos.sql` no SQL Editor. Recriar os triggers
   reais (hoje só existem no painel — ver checklist) e o job de
   limpeza, e religar o realtime (trecho comentado no `schema.sql`).
2. **Cadastros e config**: `usuarios`, `recursos_turno`, `modelos`,
   `config_frota`, `controle_turnos`, `escala_turnos`, `lotes`.
3. **Movimento**: `entradas_estoque`, depois `apontamentos`, depois
   `ciclos_viagens` e `frotas_patio`.
4. **Histórico de turno**: `passagens_turno`, `relatorios_turno`,
   `motorista_turno_eventos`, `log_limpeza`.
5. **`estoque_saldo` por último** — e conferir os totais contra a soma
   de entradas/apontamentos antes de liberar o app.

Carga dos dados: importar cada JSON via REST com upsert
(`POST /rest/v1/<tabela>?on_conflict=<pk>` + `Prefer:
resolution=merge-duplicates`) ou pelo Table Editor → Insert → Import
data from CSV. Tabelas com `id` identity (`escala_turnos`,
`passagens_turno`, `relatorios_turno`, `log_limpeza` e talvez
`recursos_turno`): restaurar preservando o `id` exige SQL no painel
(`overriding system value`) e depois reajustar a sequence
(`select setval(pg_get_serial_sequence('<tabela>','id'), max(id)) from
<tabela>;`) — ou deixar o banco gerar ids novos, se ninguém referencia
o número antigo (a passagem é citada pelo número no app: preferir
preservar).

> ⚠️ **Triggers de saldo**: inserir `entradas_estoque`/`apontamentos`
> dispara o trigger que recalcula `estoque_saldo`. Se o saldo também
> for restaurado por cima, o próximo lançamento recalcula do zero a
> partir das tabelas de movimento — ou seja, **quem manda é a soma das
> entradas/apontamentos restaurados**. Se o backup foi tirado com o
> app rodando, pode haver diferença de segundos entre as tabelas;
> confira `entrado_total`/`enviado_total` contra as somas e corrija o
> saldo por último, com o app parado. Nunca desative trigger em
> produção sem registrar o porquê.

## O que só o painel confirma (checklist)

O `schema.sql` marca cada item como confirmado/código/inferido. Estes
pontos **não dá para saber pelo código** — verificação curta no painel
do projeto **byd-logistica**, na ordem:

1. **Tipos reais das colunas** (fecha os `[inferido]` do schema e o
   passo 0 do backfill): **SQL Editor** → rodar a consulta 1 abaixo.
2. **Policies e GRANTs reais**: **Authentication → Policies** (ou
   consulta 2). Confirmar 1 policy ALL anon+authenticated por tabela
   e quais GRANTs `anon` tem em cada tabela.
3. **Função de saldo e triggers**: **Database → Triggers** e
   **Database → Functions** (ou consulta 3). Copiar o corpo de
   `trg_after_entradas_estoque_sync`, do trigger de `apontamentos`
   (se existir) e de `trg_bloquear_frota_ocupada` para o `schema.sql`.
4. **EXECUTE de `limpar_historico_operacional` para anon**: consulta 4.
   Se `anon` puder executar, qualquer pessoa com a chave pública pode
   disparar a limpeza (ela é SECURITY DEFINER) — decidir se revoga.
5. **Constraints/unique e índices**: **Database → Tables → (tabela) →
   Constraints/Indexes** (ou consulta 5).
6. **Cron da limpeza e últimos runs**: **Database → Cron** (job
   `byd-limpeza-diaria-14d`, `0 3 * * *`) + consulta 6 para o
   histórico; conferir também as últimas linhas de `log_limpeza`.
7. **Signup do Auth aberto?**: **Authentication → Providers → Email**
   → "Allow new users to sign up". O app não usa Supabase Auth (login
   é matrícula+PIN na tabela `usuarios`); se o cadastro estiver
   aberto, qualquer pessoa cria usuário `authenticated` — fechar.
8. **Logs de acesso anômalo**: **Logs → Postgres / API** — procurar
   picos de leitura/escrita fora do horário dos turnos e IPs
   desconhecidos. (Free retém poucos dias de log: olhar toda semana,
   junto com o backup.)

### Consultas prontas (só leitura — colar no SQL Editor)

```sql
-- 1. Tipos reais de todas as colunas
select table_name, column_name, data_type, udt_name, is_nullable,
       column_default
from information_schema.columns
where table_schema = 'public'
order by table_name, ordinal_position;

-- 2. Policies + GRANTs de anon/authenticated
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public' order by tablename;
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon','authenticated')
order by table_name, grantee, privilege_type;

-- 3. Triggers e corpo das funções (saldo, frota ocupada, limpeza)
select event_object_table as tabela, trigger_name, action_timing,
       event_manipulation
from information_schema.triggers
where trigger_schema = 'public' order by 1, 2;
select pg_get_functiondef(oid) from pg_proc
where pronamespace = 'public'::regnamespace;

-- 4. Quem pode executar a limpeza
select has_function_privilege('anon',
  'public.limpar_historico_operacional(integer)', 'EXECUTE') as anon_executa,
       has_function_privilege('authenticated',
  'public.limpar_historico_operacional(integer)', 'EXECUTE') as auth_executa;

-- 5. Constraints e índices
select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid)
from pg_constraint where connamespace = 'public'::regnamespace
order by 1, 2;
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public' order by 1, 2;

-- 6. Job de limpeza e últimas execuções
select jobid, jobname, schedule, command, active from cron.job;
select jobid, status, return_message, start_time, end_time
from cron.job_run_details order by start_time desc limit 10;
select * from public.log_limpeza order by executado_em desc limit 10;
```

## Relação com o backfill do Turno C

Ordem segura: **backup → conferir passos 0/1/1B do
`backfill-data-ref-turno-c.sql` → passo 2 (transação com tabela de
backup dos valores antigos) → conferir no app → backup novo**. A
reversão está pronta e comentada no fim daquele arquivo.
