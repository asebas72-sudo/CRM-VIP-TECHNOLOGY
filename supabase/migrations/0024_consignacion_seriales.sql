-- =====================================================================
-- CRM VIP TECHNOLOGY - Consignación de productos con serial
--
-- Los productos que manejan serial ya se pueden enviar en consignación:
-- se escogen los seriales y esos seriales pasan a la empresa que recibe
-- (y vuelven al origen si se devuelven).
-- Ejecutar completo en Supabase > SQL Editor (después de la 0023).
-- =====================================================================

alter table seriales
  add column if not exists consignacion_item_id uuid references consignacion_items(id) on delete set null;

-- Enviar productos en consignación.
-- p_items: [{producto_id, cantidad, precio_acordado, serial_ids?: uuid[]}]
create or replace function enviar_consignacion(p_origen uuid, p_destino uuid, p_items jsonb, p_nota text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_consignacion uuid;
  v_item uuid;
  v_linea jsonb;
  v_prod record;
  v_dest record;
  v_dest_id uuid;
  v_cant numeric;
  v_precio numeric;
  v_seriales uuid[];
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
    if v_prod.es_servicio then
      raise exception '"%" es un servicio: no se puede enviar en consignación', v_prod.nombre;
    end if;
    if v_cant is null or v_cant <= 0 or v_precio is null or v_precio < 0 then
      raise exception 'Revise cantidad y precio acordado de "%"', v_prod.nombre;
    end if;
    if v_prod.stock < v_cant then
      raise exception 'No hay suficiente stock de "%" en % (hay %)', v_prod.nombre, v_nombre_origen, v_prod.stock;
    end if;

    -- Seriales: deben ser tantos como la cantidad y estar disponibles en el origen
    v_seriales := '{}';
    if v_prod.maneja_serial then
      select coalesce(array_agg(x::uuid), '{}') into v_seriales
        from jsonb_array_elements_text(coalesce(v_linea -> 'serial_ids', '[]'::jsonb)) x;
      if cardinality(v_seriales) <> v_cant then
        raise exception 'Escoja % serial(es) de "%"', v_cant, v_prod.nombre;
      end if;
      if (select count(*) from seriales
           where id = any(v_seriales) and producto_id = v_prod.id and empresa_id = p_origen and estado = 'disponible') <> v_cant then
        raise exception 'Algún serial de "%" no está disponible', v_prod.nombre;
      end if;
    end if;

    -- Mismo código en el destino: se usa; si no existe, se crea con los datos del origen
    select * into v_dest from productos where empresa_id = p_destino and codigo = v_prod.codigo for update;
    if not found then
      insert into productos (empresa_id, codigo, nombre, marca, iva_porcentaje, precio_venta, maneja_serial, categoria_id)
      values (p_destino, v_prod.codigo, v_prod.nombre, v_prod.marca, v_prod.iva_porcentaje, v_prod.precio_venta, v_prod.maneja_serial,
              (select c2.id from categorias c2 join categorias c1 on c1.id = v_prod.categoria_id
                where c2.empresa_id = p_destino and c2.nombre = c1.nombre limit 1))
      returning id into v_dest_id;
    else
      v_dest_id := v_dest.id;
      if v_dest.maneja_serial <> v_prod.maneja_serial then
        if v_dest.stock > 0 then
          raise exception '"%" maneja serial en una empresa y en la otra no: iguálelo en Productos antes de enviarlo', v_prod.nombre;
        end if;
        update productos set maneja_serial = v_prod.maneja_serial where id = v_dest_id;
      end if;
      update productos set activo = true where id = v_dest_id and not activo;
    end if;

    insert into consignacion_items (consignacion_id, producto_origen_id, producto_destino_id, cantidad, precio_acordado, costo_origen)
    values (v_consignacion, v_prod.id, v_dest_id, v_cant, v_precio, v_prod.costo_promedio)
    returning id into v_item;

    insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
    values (p_origen, v_prod.id, 'consignacion_salida', v_cant, v_prod.costo_promedio,
            'Consignación enviada a ' || v_nombre_destino, v_consignacion);
    insert into movimientos_inventario (empresa_id, producto_id, tipo, cantidad, costo_unitario, nota, consignacion_id)
    values (p_destino, v_dest_id, 'consignacion_entrada', v_cant, v_precio,
            'Consignación recibida de ' || v_nombre_origen, v_consignacion);

    if cardinality(v_seriales) > 0 then
      update seriales set empresa_id = p_destino, producto_id = v_dest_id, consignacion_item_id = v_item
      where id = any(v_seriales);
    end if;
  end loop;

  return v_consignacion;
end;
$$;

-- Devolver al origen unidades que el destino no ha vendido (con sus seriales)
create or replace function devolver_consignacion(p_item uuid, p_cantidad numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_item record;
  v_estado record;
  v_serial boolean;
  v_seriales uuid[];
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

  -- Seriales de esta consignación que siguen disponibles en el destino
  select maneja_serial into v_serial from productos where id = v_item.producto_destino_id;
  if v_serial then
    select coalesce(array_agg(id), '{}') into v_seriales from (
      select id from seriales
       where consignacion_item_id = p_item and empresa_id = v_item.empresa_destino and estado = 'disponible'
       order by serial limit p_cantidad::int
    ) s;
    if cardinality(v_seriales) < p_cantidad then
      raise exception 'Solo hay % serial(es) de esta consignación sin vender', cardinality(v_seriales);
    end if;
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

  if v_serial then
    update seriales set empresa_id = v_item.empresa_origen, producto_id = v_item.producto_origen_id, consignacion_item_id = null
    where id = any(v_seriales);
  end if;
end;
$$;
