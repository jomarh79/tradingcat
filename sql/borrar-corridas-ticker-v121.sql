-- v0.121: borrar las corridas de un ticker de la Oficina al quitarlo de la watchlist.
-- Contexto: oficina_corridas_historial es inmutable a propósito (trigger oficina_corridas_historial_no_update_delete y sin política de DELETE).
-- Esta función es la ÚNICA vía de borrado: solo borra filas del usuario que la llama (auth.uid()), no borra nada si el ticker tiene una posición abierta
-- (oficina_v_posiciones) y apaga el trigger solo dentro de su propia transacción (DDL transaccional: si algo falla, todo se revierte y el trigger queda activo).
-- También borra los análisis (oficina_analisis) que esas corridas citan. NO toca expedientes (ficha y tesis aprobadas) ni oficina_ejecuciones_agentes.
-- Ejecutar una vez en el SQL Editor de Supabase.

create or replace function public.oficina_borrar_corridas_ticker(p_ticker text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ticker text := upper(btrim(coalesce(p_ticker, '')));
  v_ids uuid[];
  v_corridas integer := 0;
  v_analisis integer := 0;
begin
  if v_uid is null then raise exception 'sin sesión'; end if;
  if v_ticker !~ '^[A-Z0-9.-]{1,12}$' then raise exception 'ticker inválido'; end if;

  if exists (select 1 from oficina_v_posiciones where upper(ticker) = v_ticker) then
    return jsonb_build_object('borrado', false, 'motivo', 'posicion_abierta');
  end if;

  if not exists (select 1 from oficina_corridas_historial where user_id = v_uid and upper(ticker) = v_ticker) then
    return jsonb_build_object('borrado', false, 'motivo', 'sin_corridas');
  end if;

  -- análisis que esas corridas citan (auditoría, director y los de cada agente)
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from (
    select auditoria_analisis_id as x from oficina_corridas_historial where user_id = v_uid and upper(ticker) = v_ticker
    union
    select director_analisis_id from oficina_corridas_historial where user_id = v_uid and upper(ticker) = v_ticker
    union
    select case when (r ->> 'analisis_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (r ->> 'analisis_id')::uuid end
    from oficina_corridas_historial h,
         jsonb_array_elements(case when jsonb_typeof(h.resultados_agentes) = 'array' then h.resultados_agentes else '[]'::jsonb end) r
    where h.user_id = v_uid and upper(h.ticker) = v_ticker
  ) s where x is not null;

  alter table oficina_corridas_historial disable trigger oficina_corridas_historial_no_update_delete;
  delete from oficina_corridas_historial where user_id = v_uid and upper(ticker) = v_ticker;
  get diagnostics v_corridas = row_count;
  alter table oficina_corridas_historial enable trigger oficina_corridas_historial_no_update_delete;

  delete from oficina_analisis where user_id = v_uid and id = any(v_ids);
  get diagnostics v_analisis = row_count;

  return jsonb_build_object('borrado', true, 'corridas', v_corridas, 'analisis', v_analisis);
end;
$$;

revoke all on function public.oficina_borrar_corridas_ticker(text) from public, anon;
grant execute on function public.oficina_borrar_corridas_ticker(text) to authenticated;
