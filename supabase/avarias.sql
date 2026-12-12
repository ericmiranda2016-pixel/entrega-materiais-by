-- =====================================================================
-- avarias — registro de material com avaria (descrição no relatório)
-- =====================================================================
-- PENDENTE DE APROVAÇÃO DO ERIC (11/12/2026). NÃO executado.
-- Rodar manualmente no SQL Editor do Supabase, projeto byd-logistica,
-- e depois o mesmo no standby (byd-logistica-standby).
--
-- Decisão do Eric: a FOTO da avaria só serve para compartilhar no
-- WhatsApp — não grava no Supabase nem no celular do operador.
-- Nesta tabela grava só o texto leve (lote, componente, quantidade,
-- descrição, operador), que entra na seção de avarias do Relatório
-- do Turno. Sem coluna de foto, de propósito.
--
-- Proteções iguais às tabelas atuais + GRANTs explícitos (lição de
-- 11/12: tabela criada via SQL sem GRANT nega acesso à chave do app
-- e a gravação falha em silêncio).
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

create policy "avarias_acesso_total"
  on public.avarias
  for all
  to anon, authenticated
  using (true)
  with check (true);

grant select, insert, update, delete
  on public.avarias to anon, authenticated;

-- Realtime: avaria nova aparece no Cockpit dos outros aparelhos.
-- (Se já estiver na publicação, o comando abaixo avisa e pode ignorar.)
alter publication supabase_realtime add table public.avarias;

-- Conferência rápida depois de criar (opcional):
-- select data_ref, turno, count(*) from public.avarias group by 1, 2;
