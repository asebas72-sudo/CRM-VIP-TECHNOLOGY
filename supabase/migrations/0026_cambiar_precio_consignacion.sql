-- =====================================================================
-- CRM VIP TECHNOLOGY - Cambiar el precio acordado de una consignación
--
-- Solo superadmin. El precio nuevo vale para toda la línea: lo ya vendido
-- (cambia lo que se debe) y lo que sigue en vitrina. También corrige el
-- costo del producto en la empresa que lo tiene.
-- Las ventas ya hechas conservan el costo con el que se registraron.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

create or replace function cambiar_precio_consignacion(p_item uuid, p_precio numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item record;
  v_vitrina numeric;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede cambiar el precio de una consignación';
  end if;
  if p_precio is null or p_precio < 0 then
    raise exception 'El precio acordado no es válido';
  end if;

  select ci.*, c.empresa_origen, c.empresa_destino into v_item
    from consignacion_items ci join consignaciones c on c.id = ci.consignacion_id
   where ci.id = p_item for update of ci;
  if not found then
    raise exception 'La línea de consignación no existe';
  end if;
  if p_precio = v_item.precio_acordado then
    return;
  end if;

  -- Unidades de esta línea que el destino aún no ha vendido
  select e.en_vitrina into v_vitrina
    from consignacion_estado(v_item.empresa_origen, v_item.empresa_destino) e where e.item_id = p_item;

  update consignacion_items set precio_acordado = p_precio where id = p_item;

  -- Kardex del destino: la entrada queda con el precio nuevo
  update movimientos_inventario set costo_unitario = p_precio
   where consignacion_id = v_item.consignacion_id
     and empresa_id = v_item.empresa_destino
     and producto_id = v_item.producto_destino_id
     and tipo = 'consignacion_entrada'
     and costo_unitario = v_item.precio_acordado;

  -- Costo del producto en el destino: solo cambia por las unidades sin vender
  update productos set
    costo_promedio = case when stock > 0
      then greatest(0, round(costo_promedio + (p_precio - v_item.precio_acordado) * least(greatest(v_vitrina, 0), stock) / stock, 2))
      else costo_promedio end,
    ultimo_costo = case when ultimo_costo = v_item.precio_acordado then p_precio else ultimo_costo end,
    actualizado_en = now()
  where id = v_item.producto_destino_id;
end;
$$;

revoke execute on function cambiar_precio_consignacion(uuid, numeric) from anon, public;
grant execute on function cambiar_precio_consignacion(uuid, numeric) to authenticated;
