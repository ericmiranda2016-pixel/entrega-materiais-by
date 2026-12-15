-- =====================================================================
-- standby-schema.sql — estrutura completa do banco STANDBY
-- Entrega de Materiais BYD · rodar UMA vez, num projeto Supabase NOVO
-- e vazio (nunca no projeto de produção byd-logistica).
-- =====================================================================
-- Gerado a partir de schema.sql (reconstrução marcada
-- [confirmado]/[código]/[inferido] — as marcações valem aqui) +
-- motorista_turno_eventos.sql + lições de 11/12/2026:
--   * GRANTs para anon/authenticated nas 16 tabelas (sem eles, tabela
--     criada via SQL nega acesso à chave do app — foi o bug achado
--     pelo primeiro backup: passagens/relatorios/eventos zerados).
--   * RLS + 1 policy permissiva ALL por tabela, igual à produção.
--   * Realtime nas mesmas 12 tabelas (fora: passagens, relatorios,
--     escala, log_limpeza — escolha do Eric).
--   * Seed da escala_turnos (6 linhas [confirmado]).
--   * Colunas extras vistas no backup de 11/12/2026: created_at em
--     usuarios/recursos_turno, sheets_synced em lotes/apontamentos/
--     entradas_estoque [confirmado pelo export; tipo inferido].
--
-- PENDENTE [inferido/não versionado]: triggers de saldo
-- (entradas/apontamentos → estoque_saldo) e trg_bloquear_frota_ocupada
-- existem só no painel de produção. Sem eles o standby grava, mas o
-- saldo não recalcula sozinho e frota ocupada não trava no banco.
-- Copiar o DDL real do painel (consulta no README-backup.md) e colar
-- no fim deste arquivo ANTES de considerar o standby pronto para
-- virar principal. Job pg_cron da limpeza: trecho comentado no fim.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. usuarios — login por matrícula + PIN [código]
--    on_conflict=matricula. PIN em texto claro (problema conhecido,
--    fora do escopo deste arquivo). Perfis: ADMIN_GERAL, COORDENADOR,
--    LIDER_TURNO, SUPORTE_TURNO, OPERADOR, MOTORISTA, ESTOQUISTA.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios (
  matricula text primary key,              -- [código]
  nome text,                               -- [código]
  pin text,                                -- [código] texto claro
  perfil text,                             -- [código]
  turno_vinculado text,                    -- [código] 'Turno A/B/C' | 'TODOS'
  ativo text                               -- [código] 'SIM' | 'NAO'
);

-- ---------------------------------------------------------------------
-- 2. recursos_turno — motoristas e frotas cadastrados por turno
--    Insert sem id (id gerado no banco) [código]; tipo do id
--    [inferido] bigint identity — VERIFICAR NO PAINEL.
-- ---------------------------------------------------------------------
create table if not exists public.recursos_turno (
  id bigint generated always as identity primary key,  -- [inferido]
  tipo text,                               -- [código] 'MOTORISTA' | 'FROTA'
  nome text,                               -- [código]
  turno_vinculado text,                    -- [código]
  ativo text,                              -- [código] 'SIM' | 'NAO'
  criado_por text                          -- [código] matrícula de quem criou
);

-- ---------------------------------------------------------------------
-- 3. modelos — catálogo de modelos e metas por componente [código]
--    on_conflict=modelo_base. Até 4 componentes (colunas fixas).
-- ---------------------------------------------------------------------
create table if not exists public.modelos (
  modelo_base text primary key,            -- [código]
  componente1 text, meta1 numeric,         -- [código]
  componente2 text, meta2 numeric,         -- [código]
  componente3 text, meta3 numeric,         -- [código]
  componente4 text, meta4 numeric,         -- [código]
  total_meta numeric,                      -- [código]
  updated_at text                          -- [código] ISO enviado pelo app;
                                           -- tipo real [inferido]
);

-- ---------------------------------------------------------------------
-- 4. lotes — lotes ativos por turno [código]
--    on_conflict=id_lote.
-- ---------------------------------------------------------------------
create table if not exists public.lotes (
  id_lote text primary key,                -- [código]
  nome_lote text,                          -- [código]
  modelo_base text,                        -- [código]
  turno_vinculado text,                    -- [código]
  ativo text,                              -- [código] 'SIM' | 'NAO'
  data_criacao text                        -- [código] ISO; tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 5. apontamentos — viagens/paletes enviados ao piso [código]
--    on_conflict=id_apontamento. Retenção: limpeza apaga > 14 dias.
--    data_ref text 'AAAA-MM-DD' [confirmado pela função de limpeza];
--    hora_ref text 'HH:MM:SS' local; data_hora ISO UTC — tipo real
--    (text x timestamptz) [inferido] VERIFICAR NO PAINEL.
--    Sem criado_em: a criação é data_hora + hora_ref.
-- ---------------------------------------------------------------------
create table if not exists public.apontamentos (
  id_apontamento text primary key,         -- [código]
  id_viagem text,                          -- [código]
  data_hora text,                          -- [código] ISO UTC; tipo [inferido]
  data_ref text,                           -- [confirmado] 'AAAA-MM-DD'
  hora_ref text,                           -- [código] 'HH:MM:SS' local
  operador text,                           -- [código]
  matricula_operador text,                 -- [código]
  turno text,                              -- [código] 'Turno A/B/C'
  nome_lote text,                          -- [código]
  modelo_base text,                        -- [código]
  componente text,                         -- [código]
  qtd_enviada numeric,                     -- [código]
  motorista text,                          -- [código]
  frota text,                              -- [código]
  status text,                             -- [código] 'ENTREGUE' | 'ESTORNADO'
  motivo_estorno text,                     -- [código]
  observacao_auditoria text                -- [código]
);

-- ---------------------------------------------------------------------
-- 6. entradas_estoque — recebimentos do estoquista [código]
--    on_conflict=id_entrada. NUNCA apagada pela limpeza (decisão
--    10/12/2026; não existe fluxo de fechar lote).
-- ---------------------------------------------------------------------
create table if not exists public.entradas_estoque (
  id_entrada text primary key,             -- [código]
  data_hora text,                          -- [código] ISO UTC; tipo [inferido]
  data_ref text,                           -- [código] 'AAAA-MM-DD'
  hora_ref text,                           -- [código] 'HH:MM:SS' local
  estoquista text,                         -- [código]
  matricula_estoquista text,               -- [código]
  turno text,                              -- [código]
  nome_lote text,                          -- [código] ou 'AVULSO'
  modelo_base text,                        -- [código]
  componente text,                         -- [código]
  qtd_recebida numeric,                    -- [código]
  origem text,                             -- [código]
  status text,                             -- [código] 'ATIVO' | 'ESTORNADO'
  motivo_estorno text,                     -- [código]
  observacao_auditoria text                -- [código]
);

-- ---------------------------------------------------------------------
-- 7. estoque_saldo — saldo por modelo|lote|componente [código]
--    id = 'MODELO|lote|componente' montado no app (buildStockKeyId).
--    entrado_total/enviado_total/em_estoque são mantidos por TRIGGER
--    no banco (recalcula do zero — verificado 10/12/2026), não pelo
--    app. Corpo da função e triggers: NÃO versionados — VERIFICAR
--    NO PAINEL e colar aqui (consulta pronta no README-backup.md).
--    em_estoque pode ser coluna gerada [inferido].
-- ---------------------------------------------------------------------
create table if not exists public.estoque_saldo (
  id text primary key,                     -- [código]
  nome_lote text,                          -- [código]
  modelo_base text,                        -- [código]
  componente text,                         -- [código]
  meta numeric,                            -- [código]
  entrado_total numeric,                   -- [código] via trigger
  enviado_total numeric,                   -- [código] via trigger
  em_estoque numeric,                      -- [código] via trigger/gerada?
  atualizado_em text                       -- [código] tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 8. frotas_patio — estado atual de cada frota no pátio [código]
--    on_conflict=frota. Trigger trg_bloquear_frota_ocupada existe
--    (erro FROTA_OCUPADA tratado no app) — corpo NÃO versionado,
--    VERIFICAR NO PAINEL.
-- ---------------------------------------------------------------------
create table if not exists public.frotas_patio (
  frota text primary key,                  -- [código]
  local_atual text,                        -- [código]
  ponto_referencia text,                   -- [código]
  status text,                             -- [código] AGUARDANDO_TURNO etc.
  motorista_atual text,                    -- [código]
  matricula_atual text,                    -- [código]
  turno_atual text,                        -- [código]
  ultimo_motorista text,                   -- [código]
  ultimo_turno text,                       -- [código]
  destino text,                            -- [código]
  viagem_atual_id text,                    -- [código]
  etapa_inicio text,                       -- [código] ISO; tipo [inferido]
  observacao text,                         -- [código]
  atualizado_em text                       -- [código] ISO; tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 9. ciclos_viagens — ciclo/SLA da frota (portal do motorista)
--    on_conflict=id_viagem [código]. Retenção: limpeza apaga > 14
--    dias, preservando EM_CURSO [confirmado]. Marcos em ISO UTC;
--    minutos calculados no app.
-- ---------------------------------------------------------------------
create table if not exists public.ciclos_viagens (
  id_viagem text primary key,              -- [código]
  data_ref text,                           -- [confirmado] 'AAAA-MM-DD'
  turno text,                              -- [código]
  matricula text,                          -- [código]
  motorista text,                          -- [código]
  frota text,                              -- [código]
  origem text,                             -- [código]
  destino text,                            -- [código]
  retorno_para text,                       -- [código]
  inicio_carregamento text,                -- [código] ISO; tipo [inferido]
  saida_rota text,                         -- [código]
  chegada_descarga text,                   -- [código]
  fim_entrega text,                        -- [código]
  fim_retorno text,                        -- [código]
  min_carregamento numeric,                -- [código]
  min_transito numeric,                    -- [código]
  min_descarga numeric,                    -- [código]
  min_retorno numeric,                     -- [código]
  min_total numeric,                       -- [código]
  houve_ocorrencia text,                   -- [código] 'Sim' | 'Não'
  ocorrencia text,                         -- [código]
  status text,                             -- [código] 'EM_CURSO' | ...
  atualizado_em text                       -- [código] ISO; tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 10. config_frota — chave/valor (metas de viagens) [código]
--     on_conflict=chave. valor gravado como texto (String(valor)).
--     Chaves: meta_viagens_turno[_a|_b|_c], meta_viagens_dia[_a|_b|_c].
-- ---------------------------------------------------------------------
create table if not exists public.config_frota (
  chave text primary key,                  -- [código]
  valor text,                              -- [código]
  atualizado_em timestamptz                -- [confirmado produção] token CAS: timestamp ISO c/ microssegundos, sem sufixo
);

-- ---------------------------------------------------------------------
-- 11. controle_turnos — abre/fecha de turno [código]
--     on_conflict=turno. Uma linha por turno.
-- ---------------------------------------------------------------------
create table if not exists public.controle_turnos (
  turno text primary key,                  -- [código] 'Turno A/B/C'
  status text,                             -- [código] 'ABERTO' | 'ENCERRADO'
  atualizado_por text,                     -- [código] 'Nome (matrícula)'
  atualizado_em text                       -- [código] ISO; tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 12. escala_turnos — horários oficiais dos turnos [confirmado]
--     DDL executado e verificado em 10/12/2026 (teste A2), com seed
--     de 6 linhas. App ainda não lê (leitura adiada de propósito).
-- ---------------------------------------------------------------------
create table if not exists public.escala_turnos (
  id bigint generated always as identity primary key,
  turno text not null check (turno in ('Turno A', 'Turno B', 'Turno C')),
  tipo_dia text not null check (tipo_dia in ('util', 'sabado', 'sexta')),
  inicio time not null,
  fim time not null,
  unique (turno, tipo_dia)
);
-- Seed [confirmado]: A util 06:00-14:40 / sabado 06:00-15:00;
-- B util 14:35-23:15 / sabado 15:00-23:00; C util 23:15-06:00 /
-- sexta 23:15-08:35. (Insert omitido: só faz sentido em banco vazio.)

-- ---------------------------------------------------------------------
-- 13. passagens_turno — passagem de turno registrada [código]
--     Criada e verificada em 10/12/2026 (teste A3): colunas e policy
--     [confirmado]; tipos [inferido]. id numérico (app usa Number(id)).
--     confirmado_em nulo = pendente.
-- ---------------------------------------------------------------------
create table if not exists public.passagens_turno (
  id bigint generated always as identity primary key,  -- [inferido]
  data_operacional date,                   -- [código] 'AAAA-MM-DD'; tipo [inferido]
  turno_origem text,                       -- [código]
  turno_destino text,                      -- [código]
  lotes jsonb,                             -- [confirmado] JSONB
  pendencias jsonb,                        -- [confirmado] JSONB
  gerado_por text,                         -- [código] 'Nome (matrícula)'
  gerado_em timestamptz default now(),     -- [código] app não envia; [inferido]
  confirmado_por text,                     -- [código]
  confirmado_em timestamptz                -- [código] ISO enviado; tipo [inferido]
);

-- ---------------------------------------------------------------------
-- 14. relatorios_turno — relatório final por dia/turno [código]
--     Criada e verificada em 11/12/2026 (teste A4). Unique
--     (data_operacional, turno) [confirmado], nome da constraint
--     relatorios_turno_data_operacional_turno_key.
-- ---------------------------------------------------------------------
create table if not exists public.relatorios_turno (
  id bigint generated always as identity primary key,  -- [inferido]
  data_operacional date,                   -- [código]; tipo [inferido]
  turno text,                              -- [código]
  resumo text,                             -- [código] texto bilíngue PT/ZH
  gerado_por text,                         -- [código]
  gerado_em timestamptz default now(),     -- [inferido]
  constraint relatorios_turno_data_operacional_turno_key
    unique (data_operacional, turno)       -- [confirmado]
);

-- ---------------------------------------------------------------------
-- 15. log_limpeza — log permanente da limpeza de 14 dias [confirmado]
--     Criada em 11/12/2026 (teste A7). Não entra no sync do app.
-- ---------------------------------------------------------------------
create table if not exists public.log_limpeza (
  id bigint generated always as identity primary key,
  executado_em timestamptz default now(),
  data_corte date,
  dias_mantidos int,
  apontamentos_removidos int,
  ciclos_removidos int,
  ok boolean
);

-- ---------------------------------------------------------------------
-- 16. motorista_turno_eventos — marcos INICIO/PASSAGEM do motorista
--     DDL canônico em supabase/motorista_turno_eventos.sql (não
--     duplicar aqui para não divergir). Resumo [confirmado]:
--     id uuid PK, id_evento text unique, data_operacional date,
--     turno/motorista/matricula/frota text, tipo check INICIO|
--     PASSAGEM, registrado_em/criado_em timestamptz.
-- ---------------------------------------------------------------------




-- ---------------------------------------------------------------------
-- motorista_turno_eventos (DDL canônico, confirmado 11/12/2026)
-- ---------------------------------------------------------------------
create table if not exists public.motorista_turno_eventos (
  id uuid primary key default gen_random_uuid(),
  id_evento text unique,
  data_operacional date not null,
  turno text not null,
  motorista text not null,
  matricula text default '',
  frota text default '',
  tipo text not null check (tipo in ('INICIO', 'PASSAGEM')),
  registrado_em timestamptz not null,
  criado_em timestamptz not null default now()
);
create index if not exists idx_motorista_eventos_data_turno
  on public.motorista_turno_eventos (data_operacional, turno);
create index if not exists idx_motorista_eventos_motorista
  on public.motorista_turno_eventos (motorista, registrado_em);

-- Colunas extras confirmadas pelo backup de 11/12/2026 [tipo inferido]
alter table public.usuarios add column if not exists created_at timestamptz default now();
alter table public.recursos_turno add column if not exists created_at timestamptz default now();
alter table public.lotes add column if not exists sheets_synced boolean default false;
alter table public.apontamentos add column if not exists sheets_synced boolean default false;
alter table public.entradas_estoque add column if not exists sheets_synced boolean default false;

-- Seed da escala [confirmado 10/12/2026]
insert into public.escala_turnos (turno, tipo_dia, inicio, fim) values
  ('Turno A','util','06:00','14:40'), ('Turno A','sabado','06:00','15:00'),
  ('Turno B','util','14:35','23:15'), ('Turno B','sabado','15:00','23:00'),
  ('Turno C','util','23:15','06:00'), ('Turno C','sexta','23:15','08:35')
on conflict (turno, tipo_dia) do nothing;

-- GRANTs nas 16 tabelas (lição de 11/12/2026 — sem isto a chave anon
-- do app recebe "permission denied" mesmo com policy permissiva)
do $$
declare t text;
begin
  foreach t in array array[
    'usuarios','recursos_turno','modelos','lotes','apontamentos',
    'entradas_estoque','estoque_saldo','frotas_patio','ciclos_viagens',
    'config_frota','controle_turnos','escala_turnos','passagens_turno',
    'relatorios_turno','log_limpeza','motorista_turno_eventos'
  ] loop
    execute format(
      'grant select, insert, update, delete on public.%I to anon, authenticated', t);
  end loop;
end $$;

-- =====================================================================
-- RLS + policies — padrão atual [confirmado na revisão 11/12/2026]
-- RLS ligado nas 16 tabelas, exatamente 1 policy permissiva por
-- tabela: ALL para anon + authenticated, using(true) with check(true).
-- Nomes conhecidos: acesso_app_escala_turnos, acesso_app_passagens_
-- turno, acesso_app_relatorios_turno, acesso_app_log_limpeza,
-- motorista_turno_eventos_acesso_total. Nas 11 originais os nomes
-- variam (acesso_app_*, "Acesso total *", allow_all_*) — VERIFICAR
-- NO PAINEL. Abaixo, o padrão com nome acesso_app_<tabela> para
-- recriação em banco vazio. (É o padrão atual, não uma recomendação
-- de segurança: com ele, quem tem a chave anon lê/escreve tudo.)
-- GRANTs reais para anon/authenticated: VERIFICAR NO PAINEL.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'usuarios','recursos_turno','modelos','lotes','apontamentos',
    'entradas_estoque','estoque_saldo','frotas_patio','ciclos_viagens',
    'config_frota','controle_turnos','escala_turnos','passagens_turno',
    'relatorios_turno','log_limpeza','motorista_turno_eventos'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I',
                   'acesso_app_' || t, t);
    -- nome real da policy de motorista_turno_eventos (arquivo próprio):
    execute format('drop policy if exists %I on public.%I',
                   'motorista_turno_eventos_acesso_total', t);
    execute format(
      'create policy %I on public.%I for all to anon, authenticated '
      || 'using (true) with check (true)',
      'acesso_app_' || t, t);
  end loop;
end $$;


-- =====================================================================
-- Realtime — publication supabase_realtime com 12 tabelas
-- [confirmado 11/12/2026]: as 11 originais + motorista_turno_eventos.
-- Fora por escolha do Eric: passagens_turno, relatorios_turno,
-- escala_turnos, log_limpeza (o app até assina passagens/relatorios,
-- mas sem publication não chega evento — polling cobre).
-- Só descomentar em banco vazio/recriação:
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'usuarios','recursos_turno','modelos','lotes','apontamentos',
    'entradas_estoque','estoque_saldo','frotas_patio','ciclos_viagens',
    'config_frota','controle_turnos','motorista_turno_eventos'
  ] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- =====================================================================
-- Função de retenção — limpar_historico_operacional(14)
-- Corpo lido do banco em 11/12/2026 (teste A7) [confirmado], acrescido
-- do INSERT em log_limpeza aprovado na mesma data [reconstruído — o
-- texto exato atual é VERIFICAR NO PAINEL]. SECURITY DEFINER.
-- Job pg_cron: id 4, 'byd-limpeza-diaria-14d', '0 3 * * *' (03:00 UTC
-- = 00:00 America/Bahia), comando SELECT public.
-- limpar_historico_operacional(14); — ativo, sucesso 07–11/12/2026.
-- Quem pode EXECUTE (anon?): VERIFICAR NO PAINEL.
-- =====================================================================
create or replace function public.limpar_historico_operacional(
  p_dias_manter integer default 14
)
returns jsonb
language plpgsql
security definer
as $function$
declare
  v_data_corte date;
  v_apontamentos_removidos integer := 0;
  v_ciclos_removidos integer := 0;
begin
  if p_dias_manter < 3 then
    raise exception 'p_dias_manter deve ser no mínimo 3 dias para segurança operacional.';
  end if;
  v_data_corte := (current_date - p_dias_manter);
  -- Só apontamentos e ciclos; entradas_estoque NUNCA é apagada.
  delete from public.apontamentos
  where data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    and data_ref::date < v_data_corte;
  get diagnostics v_apontamentos_removidos = row_count;
  delete from public.ciclos_viagens
  where coalesce(upper(status), '') <> 'EM_CURSO'
    and data_ref ~ '^\d{4}-\d{2}-\d{2}$'
    and data_ref::date < v_data_corte;
  get diagnostics v_ciclos_removidos = row_count;
  -- [reconstruído] log permanente aprovado em 11/12/2026:
  insert into public.log_limpeza
    (data_corte, dias_mantidos, apontamentos_removidos, ciclos_removidos, ok)
  values
    (v_data_corte, p_dias_manter, v_apontamentos_removidos, v_ciclos_removidos, true);
  return jsonb_build_object(
    'ok', true,
    'data_corte', v_data_corte,
    'dias_mantidos', p_dias_manter,
    'apontamentos_removidos', v_apontamentos_removidos,
    'ciclos_removidos', v_ciclos_removidos,
    'executado_em', now()
  );
end;
$function$;

-- Agendamento (só em recriação, com pg_cron habilitado):
-- select cron.schedule('byd-limpeza-diaria-14d', '0 3 * * *',
--   'SELECT public.limpar_historico_operacional(14);');


-- =====================================================================
-- TRIGGERS — existência conhecida, corpo NÃO versionado
-- VERIFICAR NO PAINEL e colar o DDL real aqui (README-backup.md traz
-- a consulta). Sem eles, banco recriado NÃO se comporta igual:
--   * trg_after_entradas_estoque_sync (entradas_estoque -> saldo)
--     [nome confirmado nos docs; recalcula entrado_total do zero]
--   * trigger de apontamentos -> estoque_saldo.enviado_total
--     [existência inferida do comportamento; nome/corpo a verificar]
--   * trg_bloquear_frota_ocupada (frotas_patio; erro FROTA_OCUPADA)
--     [nome confirmado nos docs]
-- Índices além de PK/unique: desconhecidos — VERIFICAR NO PAINEL.
-- =====================================================================

-- =====================================================================
-- 17. avarias — registro de avaria (11/12/2026, nos dois projetos)
-- DDL canônico em supabase/avarias.sql. Foto NÃO grava (só WhatsApp);
-- aqui só a descrição que entra no relatório do turno.
-- =====================================================================
create table if not exists public.avarias (
  id text primary key,
  data_ref date not null,
  turno text not null,
  nome_lote text not null,
  modelo_base text not null default '',
  componente text not null,
  quantidade integer not null check (quantidade > 0),
  descricao text not null check (char_length(descricao) <= 300),
  operador text not null default '',
  matricula text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists idx_avarias_data_turno
  on public.avarias (data_ref, turno);
alter table public.avarias enable row level security;
drop policy if exists "avarias_acesso_total" on public.avarias;
create policy "avarias_acesso_total" on public.avarias
  for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on public.avarias to anon, authenticated;
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime'
                   and schemaname = 'public' and tablename = 'avarias') then
    execute 'alter publication supabase_realtime add table public.avarias';
  end if;
end $$;
