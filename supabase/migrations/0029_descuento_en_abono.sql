-- =====================================================================
-- CRM VIP TECHNOLOGY - Descuento al registrar un abono
--
-- Si a una venta a crédito o por separado se le rebaja algo al pagar,
-- ese valor se registra como descuento y no queda como saldo pendiente.
-- El descuento se reparte entre los productos según su precio y se
-- recalculan IVA, subtotal, total y saldo de la venta.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

create or replace function abonar_con_descuento(
  p_venta uuid, p_valor numeric, p_forma forma_pago, p_nota text, p_descuento numeric
) returns numeric language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_rol rol_usuario;
  v_item record;
  v_resto numeric := round(coalesce(p_descuento, 0));
  v_base numeric;
  v_parte numeric;
begin
  select id, empresa_id, estado, saldo, total into v from ventas where id = p_venta for update;
  if v.id is null then
    raise exception 'La venta no existe';
  end if;
  v_rol := rol_en(v.empresa_id);
  if v_rol is null or v_rol not in ('admin', 'vendedor') then
    raise exception 'Solo administradores o vendedores pueden registrar abonos';
  end if;
  if v.estado = 'anulada' then
    raise exception 'La venta está anulada';
  end if;
  if coalesce(p_valor, 0) < 0 or v_resto < 0 or coalesce(p_valor, 0) + v_resto <= 0 then
    raise exception 'Escriba el valor del abono o del descuento';
  end if;
  if coalesce(p_valor, 0) + v_resto > v.saldo then
    raise exception 'El abono más el descuento (%) supera el saldo pendiente (%)', coalesce(p_valor, 0) + v_resto, v.saldo;
  end if;

  if v_resto > 0 then
    -- Se reparte en pesos completos; la última línea recibe lo que falte
    select sum(total) into v_base from venta_items where venta_id = p_venta;
    for v_item in select id, total, iva_porcentaje from venta_items where venta_id = p_venta and total > 0 order by total, id loop
      v_parte := least(v_item.total, round(v_resto * v_item.total / v_base));
      update venta_items set descuento = descuento + v_parte, total = total - v_parte where id = v_item.id;
      v_resto := v_resto - v_parte;
      v_base := v_base - v_item.total;
    end loop;
    if v_resto <> 0 then
      raise exception 'No se pudo repartir el descuento entre los productos';
    end if;

    update ventas set
      descuento = x.descuento, total = x.total, iva = x.iva, subtotal = x.total - x.iva,
      saldo = x.total - abonado
    from (
      select sum(descuento) as descuento, sum(total) as total,
             sum(round(total - total / (1 + iva_porcentaje / 100), 2)) as iva
        from venta_items where venta_id = p_venta
    ) x
    where id = p_venta;
  end if;

  if coalesce(p_valor, 0) > 0 then
    return registrar_abono(p_venta, p_valor, p_forma, p_nota);
  end if;
  return (select saldo from ventas where id = p_venta);
end;
$$;

revoke execute on function abonar_con_descuento(uuid, numeric, forma_pago, text, numeric) from anon, public;
grant execute on function abonar_con_descuento(uuid, numeric, forma_pago, text, numeric) to authenticated;
