import Link from "next/link";
import { redirect } from "next/navigation";
import { sesionActual } from "@/lib/empresa";
import { cantidad, fecha, pesos } from "@/lib/formato";
import { crearClienteServidor } from "@/lib/supabase/server";
import { BotonBorrarPago, BotonDevolver, BotonPrecio, FormularioEnvio, FormularioPago, type ProductoOrigen } from "./formularios";

type Estado = {
  item_id: string;
  consignacion_id: string;
  fecha: string;
  producto_destino_id: string;
  codigo: string;
  nombre: string;
  enviadas: number;
  devueltas: number;
  vendidas: number;
  en_vitrina: number;
  precio_acordado: number;
  stock_destino: number;
};

type Pago = {
  id: string;
  fecha: string;
  valor: number;
  forma_pago: string;
  nota: string | null;
  compras: { numero_factura: string; total: number } | null;
};

const FORMA: Record<string, string> = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia" };

type ItemCompra = { cantidad: number; costo_unitario: number; iva_porcentaje: number };

/** Promedio por unidad de lo comprado, sin IVA y con IVA (null si nunca se compró) */
function promedioCompra(items: ItemCompra[]): { sinIva: number; conIva: number } | null {
  const unidades = items.reduce((s, i) => s + Number(i.cantidad), 0);
  if (!(unidades > 0)) return null;
  const sinIva = items.reduce((s, i) => s + Number(i.cantidad) * Number(i.costo_unitario), 0);
  const conIva = items.reduce((s, i) => s + Number(i.cantidad) * Number(i.costo_unitario) * (1 + Number(i.iva_porcentaje) / 100), 0);
  return { sinIva: sinIva / unidades, conIva: conIva / unidades };
}

export default async function PaginaConsignaciones({ searchParams }: PageProps<"/consignaciones">) {
  const { perfil, todas } = await sesionActual();
  if (!perfil.acceso_total) redirect("/");
  const p = await searchParams;

  const empresas = todas.map((e) => ({ id: e.id, nombre: e.nombre }));
  if (empresas.length < 2) {
    return (
      <p className="rounded-2xl bg-white p-8 text-center text-slate-500 ring-1 ring-slate-200">
        La consignación necesita al menos dos empresas.
      </p>
    );
  }
  // Todas las direcciones posibles: origen → destino
  const pares = empresas.flatMap((o) => empresas.filter((d) => d.id !== o.id).map((d) => ({ origen: o, destino: d })));
  const par = pares.find((x) => x.origen.id === p.o && x.destino.id === p.d) ?? pares[0];
  const { origen, destino } = par;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

  const supabase = await crearClienteServidor();
  const [estadoRes, pagosRes, productosRes] = await Promise.all([
    supabase.rpc("consignacion_estado", { p_origen: origen.id, p_destino: destino.id }),
    supabase
      .from("consignacion_pagos")
      .select("id, fecha, valor, forma_pago, nota, compras (numero_factura, total)")
      .eq("empresa_origen", origen.id)
      .eq("empresa_destino", destino.id)
      .order("fecha", { ascending: false })
      .order("creado_en", { ascending: false }),
    supabase
      .from("productos")
      .select("id, codigo, nombre, stock, costo_promedio, precio_venta, compra_items (cantidad, costo_unitario, iva_porcentaje)")
      .eq("empresa_id", origen.id)
      .eq("activo", true)
      .eq("es_servicio", false)
      .gt("stock", 0)
      .order("nombre")
      .limit(3000),
  ]);

  if (estadoRes.error || pagosRes.error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Consignaciones</h1>
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Esta opción aún no está lista en la base de datos (falta ejecutar la migración 0023_consignaciones.sql o la 0028_compra_por_pago_consignacion.sql). Detalle:{" "}
          {(estadoRes.error ?? pagosRes.error)?.message}
        </p>
      </div>
    );
  }

  const lineas = (estadoRes.data ?? []) as Estado[];
  // La compra puede llegar como objeto o como lista de un elemento, según la versión de la API
  const pagos = ((pagosRes.data ?? []) as unknown as (Omit<Pago, "compras"> & { compras: Pago["compras"] | Pago["compras"][] })[]).map(
    (x): Pago => ({ ...x, compras: (Array.isArray(x.compras) ? x.compras[0] : x.compras) ?? null }),
  );
  const productos = (productosRes.data ?? []).map(
    (x): ProductoOrigen => ({
      id: x.id,
      codigo: x.codigo,
      nombre: x.nombre,
      stock: Number(x.stock),
      precio_compra: promedioCompra(x.compra_items)?.conIva ?? Number(x.costo_promedio),
      precio_venta: Number(x.precio_venta),
    }),
  );
  // Precio de compra de cada línea: costo del origen al enviar más el IVA que pagó
  const { data: costos } = lineas.length
    ? await supabase.from("consignacion_items").select("id, costo_origen, productos!producto_origen_id (compra_items (cantidad, costo_unitario, iva_porcentaje))").in("id", lineas.map((l) => l.item_id))
    : { data: [] };
  const costoDe = new Map(
    ((costos ?? []) as unknown as { id: string; costo_origen: number; productos: { compra_items: ItemCompra[] } | null }[]).map((c) => {
      const compra = promedioCompra(c.productos?.compra_items ?? []);
      const iva = compra && compra.sinIva > 0 ? compra.conIva / compra.sinIva : 1;
      return [c.id, Number(c.costo_origen) * iva];
    }),
  );

  const suma = (f: (l: Estado) => number) => lineas.reduce((s, l) => s + f(l), 0);
  const valorEnviado = suma((l) => Number(l.enviadas) * Number(l.precio_acordado));
  const valorVendido = suma((l) => Number(l.vendidas) * Number(l.precio_acordado));
  const valorVitrina = suma((l) => Number(l.en_vitrina) * Number(l.precio_acordado));
  const valorDevuelto = suma((l) => Number(l.devueltas) * Number(l.precio_acordado));
  const pagado = pagos.reduce((s, x) => s + Number(x.valor), 0);
  const saldo = valorVendido - pagado;

  // Más recientes primero
  const ordenadas = [...lineas].sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Consignaciones</h1>
        <p className="text-sm text-slate-500">
          Productos que una empresa le entrega a otra para vender, a un precio acordado. Solo superadmin.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg bg-white p-1 ring-1 ring-slate-200">
        {pares.map((x) => {
          const activo = x.origen.id === origen.id && x.destino.id === destino.id;
          return (
            <Link
              key={`${x.origen.id}-${x.destino.id}`}
              href={`/consignaciones?o=${x.origen.id}&d=${x.destino.id}`}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                activo ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {x.origen.nombre} → {x.destino.nombre}
            </Link>
          );
        })}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Tarjeta titulo="Enviado" valor={pesos(valorEnviado)} detalle={`${cantidad(suma((l) => Number(l.enviadas)))} und.`} />
        <Tarjeta
          titulo={`En vitrina de ${destino.nombre}`}
          valor={pesos(valorVitrina)}
          detalle={`${cantidad(suma((l) => Number(l.en_vitrina)))} und. sin vender`}
        />
        <Tarjeta
          titulo="Vendido"
          valor={pesos(valorVendido)}
          detalle={`${cantidad(suma((l) => Number(l.vendidas)))} und. · devuelto ${pesos(valorDevuelto)}`}
        />
        <Tarjeta titulo="Pagado" valor={pesos(pagado)} detalle={`${pagos.length} pago(s)`} />
        <div className={`rounded-xl p-4 ring-1 ${saldo > 0 ? "bg-slate-900 ring-slate-900" : "bg-green-50 ring-green-200"}`}>
          <p className={`text-sm ${saldo > 0 ? "text-slate-300" : "text-green-800"}`}>
            {destino.nombre} le debe a {origen.nombre}
          </p>
          <p className={`text-2xl font-bold tabular-nums ${saldo > 0 ? "text-white" : "text-green-900"}`}>{pesos(saldo)}</p>
          <p className={`text-xs ${saldo > 0 ? "text-slate-400" : "text-green-700"}`}>Vendido − pagado</p>
        </div>
      </div>

      <FormularioEnvio
        origen={origen.id}
        destino={destino.id}
        nombreOrigen={origen.nombre}
        nombreDestino={destino.nombre}
        productos={productos}
      />

      <section className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <div className="px-5 pt-4">
          <h2 className="font-semibold text-slate-900">Productos en consignación</h2>
          <p className="text-xs text-slate-500">
            Vendidas se calcula con las ventas del producto en {destino.nombre} desde el envío: primero se descuentan de la
            consignación. Total para {origen.nombre} = vendidas × precio acordado, sin descontar los pagos.
          </p>
        </div>
        <table className="mt-3 w-full min-w-[1000px] text-sm">
          <thead className="border-y border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Enviado</th>
              <th className="px-4 py-2 text-left font-medium">Producto</th>
              <th className="px-4 py-2 text-right font-medium">Enviadas</th>
              <th className="px-4 py-2 text-right font-medium">Vendidas</th>
              <th className="px-4 py-2 text-right font-medium">Devueltas</th>
              <th className="px-4 py-2 text-right font-medium">En vitrina</th>
              <th className="px-4 py-2 text-right font-medium">Precio compra (con IVA)</th>
              <th className="px-4 py-2 text-right font-medium">Precio acordado</th>
              <th className="px-4 py-2 text-right font-medium">Total para {origen.nombre}</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ordenadas.map((l) => (
              <tr key={l.item_id} className="hover:bg-slate-50">
                <td className="px-4 py-2 whitespace-nowrap text-slate-600">{fecha(l.fecha)}</td>
                <td className="px-4 py-2">
                  <Link href={`/productos/${l.producto_destino_id}`} className="font-medium text-slate-900 hover:text-blue-700">
                    {l.nombre}
                  </Link>
                  <span className="block font-mono text-xs text-slate-500">{l.codigo}</span>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{cantidad(l.enviadas)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-green-700">{cantidad(l.vendidas)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-slate-500">{cantidad(l.devueltas)}</td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{cantidad(l.en_vitrina)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-slate-500">
                  {costoDe.has(l.item_id) ? pesos(costoDe.get(l.item_id)) : "—"}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {pesos(l.precio_acordado)}
                  <BotonPrecio
                    itemId={l.item_id}
                    nombre={l.nombre}
                    precio={Number(l.precio_acordado)}
                    costo={costoDe.get(l.item_id)}
                    vendidas={Number(l.vendidas)}
                  />
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{pesos(Number(l.vendidas) * Number(l.precio_acordado))}</td>
                <td className="px-4 py-2 text-right">
                  <BotonDevolver
                    itemId={l.item_id}
                    maximo={Math.min(Number(l.en_vitrina), Number(l.stock_destino))}
                    nombre={l.nombre}
                  />
                </td>
              </tr>
            ))}
            {ordenadas.length === 0 && (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                  Aún no hay productos en consignación de {origen.nombre} a {destino.nombre}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <FormularioPago
          origen={origen.id}
          destino={destino.id}
          hoy={hoy}
          saldo={saldo}
          nombreOrigen={origen.nombre}
          nombreDestino={destino.nombre}
        />
        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold text-slate-900">Pagos registrados</h2>
          {pagos.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Aún no hay pagos.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {pagos.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="font-medium text-slate-900">{fecha(x.fecha)}</span>
                    <span className="text-slate-500"> · {FORMA[x.forma_pago] ?? x.forma_pago}</span>
                    {x.nota && <span className="block text-xs text-slate-500">{x.nota}</span>}
                    <span className="block text-xs text-slate-500">
                      {x.compras
                        ? `Compra ${x.compras.numero_factura} en ${destino.nombre} por ${pesos(x.compras.total)}`
                        : "Sin compra"}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <strong className="tabular-nums">{pesos(x.valor)}</strong>
                    <BotonBorrarPago id={x.id} valor={Number(x.valor)} compra={x.compras?.numero_factura} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Tarjeta({ titulo, valor, detalle }: { titulo: string; valor: string; detalle: string }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-sm text-slate-600">{titulo}</p>
      <p className="text-2xl font-bold tabular-nums text-slate-900">{valor}</p>
      <p className="text-xs text-slate-500">{detalle}</p>
    </div>
  );
}
