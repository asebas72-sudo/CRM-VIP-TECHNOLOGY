-- =====================================================================
-- CRM VIP TECHNOLOGY - Fecha de una venta (solo superadmin)
--
-- Permite registrar una venta con otra fecha (por ejemplo, una venta de
-- un día anterior que no se alcanzó a registrar). Mueve a esa fecha la
-- venta, su pago inicial y sus salidas de inventario, para que informes,
-- cuadre y kardex queden en el día correcto. No acepta fechas futuras.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

create or replace function cambiar_fecha_venta(p_venta uuid, p_fecha timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_anterior timestamptz;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede cambiar la fecha de una venta';
  end if;
  if p_fecha is null or p_fecha > now() + interval '5 minutes' then
    raise exception 'La fecha de la venta no puede ser futura';
  end if;

  select fecha into v_anterior from ventas where id = p_venta for update;
  if v_anterior is null then
    raise exception 'La venta no existe';
  end if;

  update ventas set fecha = p_fecha where id = p_venta;
  -- El pago inicial (contado o abono inicial) se hizo junto con la venta
  update pagos set fecha = p_fecha
   where venta_id = p_venta and fecha between v_anterior - interval '1 minute' and v_anterior + interval '1 minute';
  update movimientos_inventario set fecha = p_fecha
   where venta_id = p_venta and tipo = 'salida_venta';
end;
$$;

revoke execute on function cambiar_fecha_venta(uuid, timestamptz) from anon, public;
grant execute on function cambiar_fecha_venta(uuid, timestamptz) to authenticated;
