-- =====================================================================
-- CRM VIP TECHNOLOGY - Cartera Andrés (menú VIP, solo superadmin)
--
-- Cartera personal: clientes, lo que se les vendió y su valor, y los
-- abonos que van dando hasta quedar en cero. No pertenece a ninguna
-- empresa ni toca el inventario.
-- Ejecutar completo en Supabase > SQL Editor.
-- =====================================================================

create table if not exists cartera_andres_clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) > 0),
  telefono text,
  documento text,
  creado_en timestamptz not null default now()
);

create table if not exists cartera_andres (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references cartera_andres_clientes(id),
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  producto text not null check (length(trim(producto)) > 0),
  valor numeric(14,2) not null check (valor > 0),
  nota text,
  creado_por uuid references auth.users(id) default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists cartera_andres_cliente_idx on cartera_andres (cliente_id);

create table if not exists cartera_andres_abonos (
  id uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references cartera_andres(id) on delete cascade,
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  valor numeric(14,2) not null check (valor > 0),
  forma_pago text not null default 'efectivo' check (forma_pago in ('efectivo', 'transferencia', 'tarjeta')),
  nota text,
  creado_por uuid references auth.users(id) default auth.uid(),
  creado_en timestamptz not null default now()
);
create index if not exists cartera_andres_abonos_cartera_idx on cartera_andres_abonos (cartera_id);

-- Solo el superadmin ve y maneja esta cartera
do $$
declare
  t text;
begin
  foreach t in array array['cartera_andres_clientes', 'cartera_andres', 'cartera_andres_abonos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "superadmin" on %I', t);
    execute format('create policy "superadmin" on %I for all using (tiene_acceso_total()) with check (tiene_acceso_total())', t);
  end loop;
end $$;

-- Abono: no puede pasar del saldo. Devuelve el saldo que queda.
create or replace function abonar_cartera_andres(p_cartera uuid, p_valor numeric, p_fecha date, p_forma text, p_nota text)
returns numeric language plpgsql security invoker set search_path = public as $$
declare
  v_valor numeric;
  v_abonado numeric;
begin
  if not tiene_acceso_total() then
    raise exception 'Solo un superadmin puede registrar abonos';
  end if;
  select valor into v_valor from cartera_andres where id = p_cartera for update;
  if v_valor is null then
    raise exception 'La cartera no existe';
  end if;
  select coalesce(sum(valor), 0) into v_abonado from cartera_andres_abonos where cartera_id = p_cartera;
  if p_valor is null or p_valor <= 0 then
    raise exception 'El abono debe ser mayor que cero';
  end if;
  if p_valor > v_valor - v_abonado then
    raise exception 'El abono supera el saldo pendiente (%)', v_valor - v_abonado;
  end if;
  insert into cartera_andres_abonos (cartera_id, fecha, valor, forma_pago, nota)
  values (p_cartera, coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), p_valor,
          coalesce(nullif(p_forma, ''), 'efectivo'), nullif(trim(p_nota), ''));
  return v_valor - v_abonado - p_valor;
end;
$$;

revoke execute on function abonar_cartera_andres(uuid, numeric, date, text, text) from anon, public;
grant execute on function abonar_cartera_andres(uuid, numeric, date, text, text) to authenticated;
