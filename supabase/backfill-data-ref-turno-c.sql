-- =====================================================================
-- backfill-data-ref-turno-c.sql — Item 2 do pacote de correções rápidas
-- Entrega de Materiais BYD · projeto Supabase byd-logistica
-- =====================================================================
-- PENDENTE DE APROVAÇÃO DO ERIC (11/12/2026). NÃO executado.
-- Rodar manualmente no SQL Editor do painel, passo a passo, na ordem.
-- Antes de rodar: fazer o backup (supabase/export-backup.mjs).
--
-- PROBLEMA
-- Apontamentos do Turno C lançados de madrugada (antes das 09:00)
-- foram gravados com data_ref = data do calendário, sem a regra
-- operacional "Turno C antes das 09:00 pertence ao dia anterior".
-- Resultado: o lançamento some do filtro do turno que o produziu.
-- O app já foi corrigido para os lançamentos novos; este script
-- corrige só os registros antigos que ainda existem no banco.
-- (A retenção de 14 dias já apagou os mais velhos — o backfill só
-- alcança o que sobreviveu, e isso é esperado.)
--
-- COLUNAS CONFERIDAS NO CÓDIGO (db.js / app.js, head 6caa536)
--   apontamentos.id_apontamento  text  (chave do upsert on_conflict)
--   apontamentos.turno           text  ('Turno A' | 'Turno B' | 'Turno C',
--                                       via normalizeShiftForSql)
--   apontamentos.data_ref        text  'AAAA-MM-DD'
--                                       (confirmado: a função
--                                       limpar_historico_operacional usa
--                                       regex + data_ref::date)
--   apontamentos.hora_ref        text  'HH:MM:SS' no horário LOCAL do
--                                       aparelho (America/Bahia)
--   apontamentos.data_hora       ISO 8601 em UTC (new Date().toISOString())
-- Não existe coluna criado_em em apontamentos — a hora de criação é
-- data_hora (UTC) + hora_ref (local). É por isso que o critério cruza
-- as duas: só corrige quando hora_ref e data_hora convertido para
-- America/Bahia concordam na hora e no minuto.
--
-- VERIFICAR NO PAINEL ANTES DE RODAR (passo 0 abaixo mostra):
--   1. Tipo real de data_hora: text ou timestamptz?
--      O script funciona nos dois casos (cast ::timestamptz), desde
--      que o valor guarde o instante em UTC (com 'Z' ou offset).
--      Se data_hora for "timestamp without time zone" gravado com a
--      hora UTC sem offset, o cast usa o fuso da sessão do SQL
--      Editor — confira se o passo 1 lista exatamente as linhas
--      esperadas; se listar zero ou linhas estranhas, PARE e avise.
--   2. Tipo real de hora_ref e data_ref (esperado: text).
--      Se o passo 1 der erro de cast (invalid input syntax), existe
--      data_hora fora do formato ISO na tabela: PARE, nada foi
--      alterado, e trate essas linhas antes de continuar.
--   3. Se existe trigger em apontamentos que recalcula o saldo
--      (estoque_saldo.enviado_total) em UPDATE: o UPDATE abaixo muda
--      só data_ref, então um recálculo de soma não muda total nenhum,
--      mas confirme no painel (Database > Triggers) antes.
--
-- CRITÉRIO DE CORREÇÃO (todas as condições juntas)
--   turno = 'Turno C'
--   hora_ref válida e < 09:00 (horário local)
--   data_ref = data do calendário local de data_hora  <-- ainda NÃO
--       corrigido (já corrigido teria data_ref = calendário - 1)
--   hora_ref concorda com data_hora em America/Bahia (hora e minuto)
-- Correção: data_ref := data_ref - 1 dia. Idempotente: rodar de novo
-- encontra 0 candidatos, porque o corrigido não satisfaz mais o
-- critério. Status ESTORNADO também é corrigido (consistência do
-- histórico; não afeta soma nenhuma).
--
-- REVERSÍVEL: o passo 2 grava os valores antigos em
-- public.backfill_data_ref_turno_c_backup antes do UPDATE, na mesma
-- transação. A reversão pronta está no fim do arquivo (comentada).
-- =====================================================================


-- ---------------------------------------------------------------------
-- PASSO 0 — Conferência dos tipos reais (só leitura)
-- Esperado: data_ref text, hora_ref text, turno text,
-- data_hora text ou timestamp with time zone.
-- ---------------------------------------------------------------------
select column_name, data_type, udt_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'apontamentos'
order by ordinal_position;


-- ---------------------------------------------------------------------
-- PASSO 1 — SELECT de conferência: quem SERÁ corrigido (só leitura)
-- Confira linha a linha: turno C, madrugada, data_ref_nova = véspera.
-- Se aparecer qualquer linha que não deveria mudar, PARE aqui.
-- ---------------------------------------------------------------------
with candidatos as (
  select
    a.id_apontamento,
    a.turno,
    a.status,
    a.data_hora,
    a.hora_ref,
    a.data_ref as data_ref_atual,
    ((a.data_hora::timestamptz at time zone 'America/Bahia')::date - 1)::text
      as data_ref_nova,
    a.nome_lote,
    a.componente,
    a.qtd_enviada,
    a.operador
  from public.apontamentos a
  where a.turno = 'Turno C'
    and a.hora_ref ~ '^\d{2}:\d{2}(:\d{2})?$'
    and a.hora_ref::time < time '09:00'
    and a.data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    and a.data_hora::text ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
    -- data_ref ainda é o dia do calendário local (não corrigido):
    and a.data_ref::date
        = (a.data_hora::timestamptz at time zone 'America/Bahia')::date
    -- hora_ref (local) concorda com data_hora convertido:
    and extract(hour from a.hora_ref::time)
        = extract(hour from (a.data_hora::timestamptz at time zone 'America/Bahia'))
    and extract(minute from a.hora_ref::time)
        = extract(minute from (a.data_hora::timestamptz at time zone 'America/Bahia'))
)
select * from candidatos order by data_ref_atual, hora_ref;

-- Contagem resumida dos candidatos (só leitura):
-- select count(*) as total_a_corrigir from ( ... mesmo CTE acima ... ) c;


-- ---------------------------------------------------------------------
-- PASSO 1B — Suspeitos que NÃO serão corrigidos automaticamente
-- Turno C de madrugada fora do critério seguro: data_ref que não é
-- nem o calendário nem a véspera, hora_ref divergente de data_hora,
-- ou formato inválido. Só leitura — decidir caso a caso, se houver.
-- (data_ref = véspera é o já-corrigido: aparece aqui como
--  'ja_corrigido' apenas para conferência, não é problema.)
-- ---------------------------------------------------------------------
select
  a.id_apontamento,
  a.turno,
  a.status,
  a.data_hora,
  a.hora_ref,
  a.data_ref,
  case
    when a.hora_ref !~ '^\d{2}:\d{2}(:\d{2})?$'
      or a.data_ref !~ '^\d{4}-\d{2}-\d{2}$'
      or a.data_hora::text !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
      then 'formato_invalido'
    when a.data_ref::date
         = (a.data_hora::timestamptz at time zone 'America/Bahia')::date - 1
      then 'ja_corrigido'
    else 'divergente_conferir_manualmente'
  end as situacao,
  a.nome_lote,
  a.componente,
  a.qtd_enviada,
  a.operador
from public.apontamentos a
where a.turno = 'Turno C'
  and (
    a.hora_ref !~ '^\d{2}:\d{2}(:\d{2})?$'
    or a.hora_ref::time < time '09:00'
  )
  and not (
    -- exclui quem já é candidato seguro do passo 1
    a.hora_ref ~ '^\d{2}:\d{2}(:\d{2})?$'
    and a.data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    and a.data_hora::text ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
    and a.data_ref::date
        = (a.data_hora::timestamptz at time zone 'America/Bahia')::date
    and extract(hour from a.hora_ref::time)
        = extract(hour from (a.data_hora::timestamptz at time zone 'America/Bahia'))
    and extract(minute from a.hora_ref::time)
        = extract(minute from (a.data_hora::timestamptz at time zone 'America/Bahia'))
  )
order by a.data_ref, a.hora_ref;


-- ---------------------------------------------------------------------
-- PASSO 2 — Correção (transação única: backup + UPDATE)
-- Só rode depois de conferir os passos 1 e 1B.
-- A tabela de backup nasce fechada: RLS ligado sem policy e sem
-- GRANT para anon/authenticated — só o painel (postgres) lê.
-- Ela vira a 17ª tabela do schema; apagar depois da conferência
-- final (comando no fim do arquivo).
-- ---------------------------------------------------------------------
begin;

create table if not exists public.backfill_data_ref_turno_c_backup (
  id_apontamento text primary key,
  data_ref_antigo text not null,
  data_ref_novo text not null,
  turno text,
  data_hora text,
  hora_ref text,
  corrigido_em timestamptz not null default now()
);

alter table public.backfill_data_ref_turno_c_backup
  enable row level security;
revoke all on public.backfill_data_ref_turno_c_backup
  from anon, authenticated;

with candidatos as (
  select
    a.id_apontamento,
    a.turno,
    a.data_hora::text as data_hora_txt,
    a.hora_ref,
    a.data_ref as data_ref_antigo,
    ((a.data_hora::timestamptz at time zone 'America/Bahia')::date - 1)::text
      as data_ref_novo
  from public.apontamentos a
  where a.turno = 'Turno C'
    and a.hora_ref ~ '^\d{2}:\d{2}(:\d{2})?$'
    and a.hora_ref::time < time '09:00'
    and a.data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    and a.data_hora::text ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}'
    and a.data_ref::date
        = (a.data_hora::timestamptz at time zone 'America/Bahia')::date
    and extract(hour from a.hora_ref::time)
        = extract(hour from (a.data_hora::timestamptz at time zone 'America/Bahia'))
    and extract(minute from a.hora_ref::time)
        = extract(minute from (a.data_hora::timestamptz at time zone 'America/Bahia'))
),
backup as (
  insert into public.backfill_data_ref_turno_c_backup
    (id_apontamento, data_ref_antigo, data_ref_novo, turno, data_hora, hora_ref)
  select id_apontamento, data_ref_antigo, data_ref_novo,
         turno, data_hora_txt, hora_ref
  from candidatos
  on conflict (id_apontamento) do nothing
  returning id_apontamento
)
update public.apontamentos a
set data_ref = c.data_ref_novo
from candidatos c
where a.id_apontamento = c.id_apontamento
  -- trava final: só muda se ainda estiver no valor antigo esperado
  and a.data_ref = c.data_ref_antigo
returning a.id_apontamento, c.data_ref_antigo, a.data_ref as data_ref_novo,
          a.turno, a.hora_ref;

commit;
-- Se o RETURNING mostrar algo inesperado ANTES do commit, troque o
-- commit por rollback e rode de novo depois de entender.


-- ---------------------------------------------------------------------
-- PASSO 3 — Conferência depois (só leitura)
-- 3a. Rodar o PASSO 1 de novo: tem que voltar 0 linhas.
-- 3b. O que foi corrigido:
-- ---------------------------------------------------------------------
select * from public.backfill_data_ref_turno_c_backup
order by data_ref_antigo, hora_ref;


-- =====================================================================
-- REVERSÃO (pronta, comentada — só descomentar se precisar desfazer)
-- Restaura data_ref_antigo apenas onde o valor atual ainda é o
-- data_ref_novo gravado pelo backfill (não pisa em edição posterior).
-- =====================================================================
-- begin;
--
-- update public.apontamentos a
-- set data_ref = b.data_ref_antigo
-- from public.backfill_data_ref_turno_c_backup b
-- where a.id_apontamento = b.id_apontamento
--   and a.data_ref = b.data_ref_novo
-- returning a.id_apontamento, b.data_ref_novo as revertido_de,
--           a.data_ref as restaurado_para;
--
-- commit;

-- Depois de conferir no app que o Turno C enxerga os lançamentos da
-- madrugada no dia certo (e guardar um backup novo), a tabela de
-- backup pode ser apagada para voltar às 16 tabelas:
-- drop table public.backfill_data_ref_turno_c_backup;

-- NOTA fora do escopo deste item: ciclos_viagens.data_ref e
-- entradas_estoque.data_ref seguem a mesma regra operacional e podem
-- ter o mesmo defeito histórico. Não corrigir por este script sem
-- decisão separada — primeiro conferir com SELECT equivalente
-- (ciclos: inicio_carregamento; entradas: data_hora + hora_ref).
