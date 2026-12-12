-- Tabelas criadas via SQL ficaram sem privilegio para a chave publica (anon):
-- o app nao consegue ler/gravar nelas. Rodar no SQL Editor do Supabase.
grant select, insert, update, delete on public.escala_turnos to anon, authenticated;
grant select, insert, update, delete on public.passagens_turno to anon, authenticated;
grant select, insert, update, delete on public.relatorios_turno to anon, authenticated;
grant select, insert, update, delete on public.log_limpeza to anon, authenticated;
grant select, insert, update, delete on public.motorista_turno_eventos to anon, authenticated;
