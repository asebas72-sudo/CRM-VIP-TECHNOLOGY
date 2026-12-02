-- =====================================================================
-- CRM VIP TECHNOLOGY - Consignación entre empresas (solo superadmin)
--
-- Una empresa (origen) entrega productos a otra (destino) para que los
-- venda, a un precio acordado. El producto sale del inventario del
-- origen y entra al del destino, que lo vende normalmente en Vender.
--   * Vendidas: se calculan solas con las ventas del producto en el
--     destino desde el envío (primero se descuenta la consignación).
--   * Por pagar: vendidas x precio acordado, menos los pagos registrados.
--   * Lo que no se venda se devuelve al origen.
-- No aplica a productos con serial.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

alter type tipo_movimiento add value if not exists 'consignacion_entrada';
alter type tipo_movimiento add value if not exists 'consignacion_salida';

create table if not exists consignaciones (
  id uuid primary key default gen_random_uuid(),
  empresa_origen uuid not null references empresas(id) on delete cascade,
  empresa_destino uuid not null references empresas(id) on delete cascade,
  fecha timestamptz not null default now(),
  nota text,
  creado_por uuid references auth.users(id) default auth.uid(),
  check (empresa_origen <> empresa_destino)
);

create table if not exists consignacion_items (
  id uuid primary key default gen_random_uuid(),
  consignacion_id uuid not null references consignaciones(id) on delete cascade,
  producto_origen_id uuid not null references productos(id),
  producto_destino_id uuid not null references productos(id),
  cantidad numeric(14,2) not null check (cantidad > 0),
  precio_acordado numeric(14,2) not null check (precio_acordado >= 0),
  costo_origen numeric(14,2) not null default 0,
  devueltas numeric(14,2) not null default 0 check (devueltas >= 0)
);
create index if not exists consignacion_items_destino_idx on consignacion_items (producto_destino_id);

create table if not exists consignacion_pagos (
  id uuid primary key default gen_random_uuid(),
  empresa_origen uuid not null references empresas(id) on delete cascade,
  empresa_destino uuid not null references empresas(id) on delete cascade,
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  valor numeric(14,2) not null check (valor > 0),
  forma_pago text not null default 'transferencia' check (forma_pago in ('efectivo', 'tarjeta', 'transferencia')),
  nota text,
  creado_por uuid references auth.users(id) default auth.uid(),
  creado_en timestamptz not null default now()
);

-- Kardex: de qué consignación viene cada movimiento
alter table movimientos_inventario
  add column if not exists consignacion_id uuid references consignaciones(id) on delete set null;

alter table consignaciones enable row level security;
alter table consignacion_items enable row level security;
alter table consignacion_pagos enable row level security;
drop policy if exists "superadmin ve consignaciones" on consignaciones;
create policy "superadmin ve consignaciones" on consignaciones for select using (tiene_acceso_total());
drop policy if exists "superadmin ve items consignacion" on consignacion_items;
create policy "superadmin ve items consignacion" on consignacion_items for select using (tiene_acceso_total());
drop policy if exists "superadmin ve pagos consignacion" on consignacion_pagos;
create policy "superadmin ve pagos consignacion" on consignacion_pagos for select using (tiene_acceso_total());
drop policy if exists "superadmin borra pagos consignacion" on consignacion_pagos;
create policy "superadmin borra pagos consignacion" on consignacion_pagos for delete using (tiene_acceso_total());

-- La entrada por consignación suma stock y promedia el costo con el precio acordado
-- (así la utilidad del destino es precio de venta - precio acordado)
create or replace function aplicar_movimiento()
returns trigger language plpgsql as $$
declare
  v_stock numeric;
  v_costo numeric;
begin
  if new.tipo::text in ('entrada_compra', 'ajuste_entrada', 'anulacion_venta', 'consignacion_entrada') then
    select stock, costo_promedio into v_stock, v_costo from productos where id = new.producto_id for update;
    update productos set
      stock = stock + new.cantidad,
      costo_promedio = case
        when new.tipo::text in ('entrada_compra', 'consignacion_entrada') and v_stock + new.cantidad > 0
          then round(((greatest(v_stock, 0) * v_costo) + (new.cantidad * new.costo_unitario)) / (greatest(v_stock, 0) + new.cantidad), 2)
        else costo_promedio end,
      ultimo_costo = case when new.tipo::text in ('entrada_compra', 'consignacion_entrada') then new.costo_unitario else ultimo_costo end,
      actualizado_en = now()
    where id = new.producto_id;
  else
    update productos set stock = stock - new.cantidad, actualizado_en = now()
    where id = new.producto_id;
  end if;
  return new;
end;
$$;

-- Estado de cada línea consignada de origen a destino: enviadas, vendidas, devueltas y en vitrina
create or replace function consignacion_estado(p_origen uuid, p_destino uuid)
returns table (
  item_id uuid, consignacion_id uuid, fecha timestamptz, producto_destino_id uuid, codigo text, nombre text,
  enviadas numeric, devueltas numeric, vendidas numeric, en_vitrina numeric, precio_acordado numeric, stock_destino numeric
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  r record;
  v_prod uuid;
  v_restante numeric := 0;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede ver las consignaciones';
  end if;

  for r in
    select ci.*, c.fecha as fecha_envio, p.codigo as cod, p.nombre as nom, p.stock as stock_dest
    from consignacion_items ci
    join consignaciones c on c.id = ci.consignacion_id
    join productos p on p.id = ci.producto_destino_id
    where c.empresa_origen = p_origen and c.empresa_destino = p_destino
    order by ci.producto_destino_id, c.fecha, ci.id
  loop
    -- Unidades vendidas del producto en el destino desde su primera consignación (sin anuladas)
    if v_prod is distinct from r.producto_destino_id then
      v_prod := r.producto_destino_id;
      select coalesce(sum(vi.cantidad), 0) into v_restante
      from venta_items vi
      join ventas v on v.id = vi.venta_id
      where vi.producto_id = v_prod
        and v.estado = 'pagada'
        and v.fecha >= (
          select min(c2.fecha) from consignaciones c2
          join consignacion_items ci2 on ci2.consignacion_id = c2.id
          where ci2.producto_destino_id = v_prod and c2.empresa_origen = p_origen
        );
    end if;

    item_id := r.id;
    consignacion_id := r.consignacion_id;
    fecha := r.fecha_envio;
    producto_destino_id := r.producto_destino_id;
    codigo := r.cod;
    nombre := r.nom;
    enviadas := r.cantidad;
    devueltas := r.devueltas;
    vendidas := least(greatest(r.cantidad - r.devueltas, 0), v_restante);
    v_restante := v_restante - vendidas;
    en_vitrina := r.cantidad - r.devueltas - vendidas;
    precio_acordado := r.precio_acordado;
    stock_destino := r.stock_dest;
    return next;
  end loop;
end;
$$;

-- Enviar productos en consignación. p_items: [{producto_id, cantidad, precio_acordado}]
create or replace function enviar_consignacion(p_origen uuid, p_destino uuid, p_items jsonb, p_nota text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_consignacion uuid;
  v_linea jsonb;
  v_prod record;
  v_dest uuid;
  v_cant numeric;
  v_precio numeric;
  v_nombre_origen text;
  v_nombre_destino text;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede enviar consignaciones';
  end if;
  if p_origen = p_destino then
    raise exception 'La empresa que envía y la que recibe deben ser distintas';
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Agregue al menos un producto';
  end if;
  select nombre into v_nombre_origen from empresas where id = p_origen;
  select nombre into v_nombre_destino from empresas where id = p_destino;
  if v_nombre_origen is null or v_nombre_destino is null then
    raise exception 'Empresa no encontrada';
  end if;

  insert into consignaciones (empresa_origen, empresa_destino, nota)
  values (p_origen, p_destino, nullif(trim(p_nota), ''))
  returning id into v_consignacion;

  for v_linea in select * from jsonb_array_elements(p_items) loop
    v_cant := (v_linea ->> 'cantidad')::numeric;
    v_precio := (v_linea ->> 'precio_acordado')::numeric;
    select * into v_prod from productos
     where id = (v_linea ->> 'producto_id')::uuid and empresa_id = p_origen for update;
    if not found then
      raise exception 'Uno de los productos no pertenece a %', v_nombre_origen;
    end if;
    if v_prod.maneja_serial or v_prod.es_servicio then
      raise exception '"%" maneja serial o es un servicio: no se puede enviar en consignación', v_prod.nombre;
    end if;
    if v_cant is null or v_cant <= 0 or v_precio is null or v_precio < 0 then
      raise exception 'Revise cantidad y precio acordado de "%"', v_prod.nombre;
    end if;
    if v_prod.stock < v_cant then
      raise exception 'No hay suficiente stock de "%" en % (hay %)', v_prod.nombre, v_nombre_origen, v_prod.stock;
    end if;

    -- Mismo código en el destino: se usa; si no existe, se crea con los datos del origen
    select id into v_dest from productos where empresa_id = p_destino and codigo = v_prod.codigo;
    if v_dest is null then
      insert into productos (empresa_id, codigo, nombre, marca, iva_porcentaje, precio_venta, ubicacion, categoria_id)
      values (p_destino, v_prod.codigo, v_prod.nombre, v_prod.marca, v_prod.iva_porcentaje, v_prod.precio_venta, null,
              (select c2.id from categorias c2 join categorias c1 on c1.id = v_prod.categoria_id
                where c2.empresa_id = p_destino and c2.nombre = c1.nombre limit 1))
      returning id into v_dest;
    else
      update productos set activo = true where id = v_dest and not activo;
    end if;

    insert into consignacion_items (consignacion_id, producto_origen_id, producto_destino_id, cantidad, precio_acordado, costo_origen)
    values (v_consignacion, v_prod.id, v_dest, v_cant, v_precio, v_prod.costo_promedio);

    insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
    values (p_origen, v_prod.id, 'consignacion_salida', v_cant, v_prod.costo_promedio,
            'Consignación enviada a ' || v_nombre_destino, v_consignacion);
    insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
    values (p_destino, v_dest, 'consignacion_entrada', v_cant, v_precio,
            'Consignación recibida de ' || v_nombre_origen, v_consignacion);
  end loop;

  return v_consignacion;
end;
$$;

-- Devolver al origen unidades que el destino no ha vendido
create or replace function devolver_consignacion(p_item uuid, p_cantidad numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item record;
  v_estado record;
  v_nombre_origen text;
  v_nombre_destino text;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede devolver consignaciones';
  end if;
  select ci.*, c.empresa_origen, c.empresa_destino into v_item
    from consignacion_items ci join consignaciones c on c.id = ci.consignacion_id
   where ci.id = p_item for update of ci;
  if not found then
    raise exception 'La línea de consignación no existe';
  end if;

  select * into v_estado from consignacion_estado(v_item.empresa_origen, v_item.empresa_destino) e where e.item_id = p_item;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'La cantidad debe ser mayor que cero';
  end if;
  if p_cantidad > v_estado.en_vitrina then
    raise exception 'Solo quedan % unidad(es) sin vender de esta consignación', v_estado.en_vitrina;
  end if;
  if p_cantidad > v_estado.stock_destino then
    raise exception 'El stock de "%" en la empresa que la tiene es %', v_estado.nombre, v_estado.stock_destino;
  end if;

  select nombre into v_nombre_origen from empresas where id = v_item.empresa_origen;
  select nombre into v_nombre_destino from empresas where id = v_item.empresa_destino;

  update consignacion_items set devueltas = devueltas + p_cantidad where id = p_item;
  insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
  values (v_item.empresa_destino, v_item.producto_destino_id, 'consignacion_salida', p_cantidad, v_item.precio_acordado,
          'Devolución de consignación a ' || v_nombre_origen, v_item.consignacion_id);
  insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
  values (v_item.empresa_origen, v_item.producto_origen_id, 'consignacion_entrada', p_cantidad, v_item.costo_origen,
          'Devolución de consignación desde ' || v_nombre_destino, v_item.consignacion_id);
end;
$$;

-- Pago del destino al origen por lo vendido
create or replace function registrar_pago_consignacion(
  p_origen uuid, p_destino uuid, p_fecha date, p_valor numeric, p_forma text, p_nota text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede registrar pagos de consignación';
  end if;
  if p_valor is null or p_valor <= 0 then
    raise exception 'El valor debe ser mayor que cero';
  end if;
  insert into consignacion_pagos (empresa_origen, empresa_destino, fecha, valor, forma_pago, nota)
  values (p_origen, p_destino, coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), p_valor, p_forma,
          nullif(trim(p_nota), ''));
end;
$$;

revoke execute on function consignacion_estado(uuid, uuid) from anon, public;
revoke execute on function enviar_consignacion(uuid, uuid, jsonb, text) from anon, public;
revoke execute on function devolver_consignacion(uuid, numeric) from anon, public;
revoke execute on function registrar_pago_consignacion(uuid, uuid, date, numeric, text, text) from anon, public;
grant execute on function consignacion_estado(uuid, uuid) to authenticated;
grant execute on function enviar_consignacion(uuid, uuid, jsonb, text) to authenticated;
grant execute on function devolver_consignacion(uuid, numeric) to authenticated;
grant execute on function registrar_pago_consignacion(uuid, uuid, date, numeric, text, text) to authenticated;
