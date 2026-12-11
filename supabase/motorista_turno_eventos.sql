-- =====================================================================
-- motorista_turno_eventos — marcos do motorista no Relatório do Turno
-- =====================================================================
-- PENDENTE DE APROVAÇÃO DO ERIC (11/12/2026). NÃO executado.
--
-- Para que serve: preservar os dois horários que o processo já gera —
-- INICIO = motorista ficou DISPONÍVEL com a frota (assumiu);
-- PASSAGEM = motorista lançou a passagem de turno nas Frotas.
-- Hoje esses horários são sobrescritos em frotas_patio.etapa_inicio a
-- cada etapa da viagem; com esta tabela, "horas trabalhadas =
-- passagem − início" sai real no Relatório do Turno.
--
-- O app já grava de forma tolerante a falha (best-effort): enquanto a
-- tabela não existir, assumir/passagem funcionam normalmente e o
-- relatório usa cache local do aparelho + frotas_patio + ciclos_viagens,
-- mostrando "sem registro" onde não houver marco. Nada quebra.
--
-- Proteções iguais às tabelas atuais (decisão do Eric na fase 1):
-- RLS ligado + uma policy permissiva ALL para anon/authenticated.
-- =====================================================================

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

alter table public.motorista_turno_eventos enable row level security;

drop policy if exists "motorista_turno_eventos_acesso_total"
  on public.motorista_turno_eventos;

create policy "motorista_turno_eventos_acesso_total"
  on public.motorista_turno_eventos
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- Conferência rápida depois de criar (opcional):
-- select tipo, count(*) from public.motorista_turno_eventos group by tipo;
