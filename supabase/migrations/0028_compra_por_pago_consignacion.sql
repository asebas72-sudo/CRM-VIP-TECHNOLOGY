-- =====================================================================
-- CRM VIP TECHNOLOGY - El pago de una consignación crea la compra
--
-- Cuando una empresa (destino) le paga a otra (origen) lo vendido en
-- consignación, se crea sola la compra en el destino:
--   * Proveedor: la empresa de origen.
--   * Productos: las unidades vendidas que aún no estaban en una compra,
--     al precio acordado y de la más antigua a la más reciente.
--   * Solo unidades completas: si sobra dinero, queda a favor y se usa
--     con el siguiente pago.
--   * No mueve inventario: las unidades ya entraron con la consignación.
-- Esa compra no se edita ni se elimina a mano; al borrar el pago se
-- borra también la compra.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

alter table compras
  add column if not exists consignacion_pago_id uuid unique references consignacion_pagos(id) on delete cascade;

-- Compra ya creada por el pago del 14 de diciembre de 2026
update compras set consignacion_pago_id = '1b6a6db7-6745-4010-b32e-c6b443e9ba07'
where id = 'f17c28fc-ed60-40b7-93ef-39993994aa71'
  and exists (select 1 from consignacion_pagos where id = '1b6a6db7-6745-4010-b32e-c6b443e9ba07');

-- Protección: editar o eliminar restaría un stock que esta compra nunca sumó.
-- Al borrar el pago, la compra se borra en cascada (el pago ya no existe y se permite).
create or replace function proteger_compra_consignacion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.consignacion_pago_id is not null
     and exists (select 1 from consignacion_pagos where id = old.consignacion_pago_id) then
    raise exception 'Esta compra se creó con un pago de consignación. Para cambiarla, borre el pago en Consignaciones y regístrelo de nuevo';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_proteger_compra_consignacion on compras;
create trigger trg_proteger_compra_consignacion
  before delete or update of proveedor_id, numero_factura, fecha, subtotal, iva, total on compras
  for each row execute function proteger_compra_consignacion();

-- Ahora devuelve la compra creada y el dinero que quedó a favor
drop function if exists registrar_pago_consignacion(uuid, uuid, date, numeric, text, text);
create function registrar_pago_consignacion(
  p_origen uuid, p_destino uuid, p_fecha date, p_valor numeric, p_forma text, p_nota text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Bogota')::date);
  v_pago uuid;
  v_fondo numeric;
  v_origen record;
  v_nit text;
  v_proveedor uuid;
  v_base text;
  v_numero text;
  v_n int := 1;
  v_linea record;
  v_cant numeric;
  v_lineas jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_compra uuid;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede registrar pagos de consignación';
  end if;
  if p_valor is null or p_valor <= 0 then
    raise exception 'El valor debe ser mayor que cero';
  end if;

  -- Dos pagos a la vez no deben facturar las mismas unidades
  perform pg_advisory_xact_lock(hashtext('consignacion-' || p_origen || p_destino));

  insert into consignacion_pagos (empresa_origen, empresa_destino, fecha, valor, forma_pago, nota)
  values (p_origen, p_destino, v_fecha, p_valor, p_forma, nullif(trim(p_nota), ''))
  returning id into v_pago;

  -- Dinero disponible: todo lo pagado menos lo que ya está en compras
  select coalesce(sum(pg.valor), 0) - coalesce(sum(c.total), 0) into v_fondo
    from consignacion_pagos pg left join compras c on c.consignacion_pago_id = pg.id
   where pg.empresa_origen = p_origen and pg.empresa_destino = p_destino;

  for v_linea in
    with facturado as (
      select ci.producto_id, sum(ci.cantidad) as unidades
        from compra_items ci
        join compras c on c.id = ci.compra_id
        join consignacion_pagos pg on pg.id = c.consignacion_pago_id
       where pg.empresa_origen = p_origen and pg.empresa_destino = p_destino
       group by ci.producto_id
    ), estado as (
      select e.*, coalesce(sum(e.vendidas) over (
               partition by e.producto_destino_id order by e.fecha, e.item_id
               rows between unbounded preceding and 1 preceding), 0) as previas
        from consignacion_estado(p_origen, p_destino) e
    )
    select x.producto_destino_id as producto_id, x.codigo, x.nombre, x.precio_acordado as precio,
           x.vendidas - least(x.vendidas, greatest(coalesce(f.unidades, 0) - x.previas, 0)) as pendientes
      from estado x left join facturado f on f.producto_id = x.producto_destino_id
     order by x.fecha, x.item_id
  loop
    continue when v_linea.pendientes <= 0;
    v_cant := case when v_linea.precio > 0
      then least(v_linea.pendientes, floor(greatest(v_fondo, 0) / v_linea.precio))
      else v_linea.pendientes end;
    continue when v_cant <= 0;
    v_fondo := v_fondo - v_cant * v_linea.precio;
    v_total := v_total + v_cant * v_linea.precio;
    v_lineas := v_lineas || jsonb_build_object(
      'producto_id', v_linea.producto_id, 'codigo', v_linea.codigo, 'nombre', v_linea.nombre,
      'cantidad', v_cant, 'precio', v_linea.precio);
  end loop;

  if v_total > 0 then
    -- Proveedor: la empresa que entregó los productos
    select nombre, nullif(trim(nit), '') as nit into v_origen from empresas where id = p_origen;
    v_nit := coalesce(v_origen.nit, 'SN-' || regexp_replace(upper(v_origen.nombre), '[^A-Z0-9]+', '-', 'g'));
    insert into proveedores (empresa_id, nit, nombre) values (p_destino, v_nit, v_origen.nombre)
    on conflict (empresa_id, nit) do update set nombre = proveedores.nombre
    returning id into v_proveedor;

    v_base := 'CONSIG-' || to_char(v_fecha, 'YYYYMMDD');
    v_numero := v_base;
    while exists (select 1 from compras where empresa_id = p_destino and proveedor_id = v_proveedor and numero_factura = v_numero) loop
      v_n := v_n + 1;
      v_numero := v_base || '-' || v_n;
    end loop;

    insert into compras (empresa_id, proveedor_id, numero_factura, fecha, subtotal, iva, total, origen, tipo_documento, usuario_id, consignacion_pago_id)
    values (p_destino, v_proveedor, v_numero, v_fecha, v_total, 0, v_total, 'manual', 'otro', auth.uid(), v_pago)
    returning id into v_compra;

    -- Sin movimiento de inventario a propósito: ya entraron con la consignación
    insert into compra_items (empresa_id, compra_id, producto_id, codigo_proveedor, descripcion, cantidad, costo_unitario, iva_porcentaje, iva_valor, total)
    select p_destino, v_compra, x.producto_id, x.codigo, x.nombre, sum(x.cantidad), x.precio, 0, 0, sum(x.cantidad) * x.precio
      from jsonb_to_recordset(v_lineas) as x(producto_id uuid, codigo text, nombre text, cantidad numeric, precio numeric)
     group by x.producto_id, x.codigo, x.nombre, x.precio;
  end if;

  return jsonb_build_object('compra', v_numero, 'total', v_total, 'a_favor', v_fondo);
end;
$$;

revoke execute on function registrar_pago_consignacion(uuid, uuid, date, numeric, text, text) from anon, public;
grant execute on function registrar_pago_consignacion(uuid, uuid, date, numeric, text, text) to authenticated;
