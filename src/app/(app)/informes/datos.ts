import "server-only";
import { nombreCategoria } from "@/app/(app)/gastos/opciones";
import { crearClienteServidor } from "@/lib/supabase/server";

const ZONA = "America/Bogota";

/** AAAA-MM-DD en hora de Colombia */
export function diaColombia(fecha: Date | string): string {
  return new Date(fecha).toLocaleDateString("en-CA", { timeZone: ZONA });
}

function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1;
}

export type Periodo = { clave: string; desde: string; hasta: string; texto: string };

export const PRESETS: { clave: string; texto: string }[] = [
  { clave: "hoy", texto: "Hoy" },
  { clave: "7d", texto: "Últimos 7 días" },
  { clave: "30d", texto: "Últimos 30 días" },
  { clave: "mes", texto: "Este mes" },
  { clave: "mes-anterior", texto: "Mes anterior" },
  { clave: "90d", texto: "Últimos 90 días" },
  { clave: "anio", texto: "Este año" },
];

export function resolverPeriodo(clave: string | undefined, desde?: string, hasta?: string): Periodo {
  const hoy = diaColombia(new Date());
  const valido = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (clave === "rango" && valido(desde) && valido(hasta) && desde! <= hasta!) {
    return { clave, desde: desde!, hasta: hasta!, texto: `${desde} a ${hasta}` };
  }
  const texto = (c: string) => PRESETS.find((p) => p.clave === c)!.texto;
  switch (clave) {
    case "hoy":
      return { clave, desde: hoy, hasta: hoy, texto: texto(clave) };
    case "7d":
      return { clave, desde: sumarDias(hoy, -6), hasta: hoy, texto: texto(clave) };
    case "mes":
      return { clave, desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, texto: texto(clave) };
    case "mes-anterior": {
      const finAnterior = sumarDias(`${hoy.slice(0, 7)}-01`, -1);
      return { clave, desde: `${finAnterior.slice(0, 7)}-01`, hasta: finAnterior, texto: texto(clave) };
    }
    case "90d":
      return { clave, desde: sumarDias(hoy, -89), hasta: hoy, texto: texto(clave) };
    case "anio":
      return { clave, desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy, texto: texto(clave) };
    default:
      return { clave: "30d", desde: sumarDias(hoy, -29), hasta: hoy, texto: texto("30d") };
  }
}

const inicio = (dia: string) => `${dia}T00:00:00-05:00`;
const fin = (dia: string) => `${dia}T23:59:59.999-05:00`;

type Venta = {
  id: string;
  empresa_id: string;
  fecha: string;
  tipo: string;
  forma_pago: string;
  subtotal: number;
  total: number;
  saldo: number;
  vendedor_id: string | null;
  venta_items: { producto_id: string; descripcion: string; cantidad: number; total: number; iva_porcentaje: number; costo_unitario: number }[];
};

export type Fila = { etiqueta: string; valor: number; detalle?: string; enlace?: string };

export type Kpi = Informe["kpi"];

export type Informe = {
  periodo: Periodo;
  dias: { dia: string; ventas: number; utilidad: number; numero: number }[];
  kpi: {
    ventas: number;
    ventasAnterior: number;
    utilidad: number;
    margen: number | null;
    numeroVentas: number;
    ticket: number;
    unidades: number;
    recaudo: number;
    /** Parte del dinero recibido que corresponde a productos */
    recaudoProductos: number;
    /** Parte del dinero recibido que corresponde a servicios (asesorías, soporte, reparaciones) */
    recaudoServicios: number;
    /** Compras normales (reposición); no incluye las marcadas como inversión */
    compras: number;
    numeroCompras: number;
    /** Compras marcadas como inversión inicial (capital de los socios) */
    comprasInversion: number;
    numeroComprasInversion: number;
    gastos: number;
    inversiones: number;
    /** Utilidad bruta menos gastos (las inversiones no restan) */
    utilidadNeta: number;
    inventarioCosto: number;
    inventarioVenta: number;
    unidadesStock: number;
    cartera: number;
    carteraVencida: number;
    agotados: number;
    bajoMinimo: number;
  };
  /** Los mismos indicadores, empresa por empresa */
  porEmpresaKpi: (Kpi & { empresaId: string; nombre: string })[];
  porTipo: Fila[];
  porFormaPago: Fila[];
  /** Dinero recibido (contado + abonos) por forma de pago */
  recibidoPorForma: { forma: string; valor: number; pagos: number }[];
  /** Cruce día a día: lo que entró por ventas contra lo que salió en compras */
  cuadre: { dia: string; recibido: number; compras: number; gastos: number; inversiones: number; inversionInicial: number }[];
  /** Crédito y separados vendidos en el periodo: lo que aún deben de esas ventas */
  porCobrar: { ventas: number; valor: number; pendiente: number };
  /** Gastos e inversiones por categoría */
  porCategoriaGasto: (Fila & { tipo: string })[];
  comprasDetalle: { id: string; fecha: string; proveedor: string; numero: string; total: number; empresa: string; esInversion: boolean }[];
  topProductos: Fila[];
  porEmpresa: Fila[];
  porVendedor: Fila[];
  porCategoria: Fila[];
  porProveedor: Fila[];
  sinMovimiento: Fila[];
  reponer: Fila[];
  margenBajo: Fila[];
  carteraVencida: Fila[];
};

const TIPO: Record<string, string> = { contado: "Contado", credito: "Crédito", separado: "Separado" };
const FORMA: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  mixto: "Mixto",
};

function agrupar<T>(lista: T[], clave: (x: T) => string, valor: (x: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of lista) m.set(clave(x), (m.get(clave(x)) ?? 0) + valor(x));
  return m;
}

const ordenar = (filas: Fila[]) => filas.sort((a, b) => b.valor - a.valor);

export async function construirInforme(
  empresas: { id: string; nombre: string }[],
  periodo: Periodo,
): Promise<Informe> {
  const supabase = await crearClienteServidor();
  const ids = empresas.map((e) => e.id);
  const nombreEmpresa = new Map(empresas.map((e) => [e.id, e.nombre]));
  const hoy = diaColombia(new Date());
  const largo = diasEntre(periodo.desde, periodo.hasta);
  const anteriorHasta = sumarDias(periodo.desde, -1);
  const anteriorDesde = sumarDias(anteriorHasta, -(largo - 1));

  const [ventasRes, anteriorRes, pagosRes, comprasRes, productosRes, carteraRes, gastosRes] = await Promise.all([
    supabase
      .from("ventas")
      .select(
        "id, empresa_id, fecha, tipo, forma_pago, subtotal, total, saldo, vendedor_id," +
          " venta_items (producto_id, descripcion, cantidad, total, iva_porcentaje, costo_unitario)",
      )
      .in("empresa_id", ids)
      .eq("estado", "pagada")
      .gte("fecha", inicio(periodo.desde))
      .lte("fecha", fin(periodo.hasta))
      .limit(10000),
    supabase
      .from("ventas")
      .select("empresa_id, total")
      .in("empresa_id", ids)
      .eq("estado", "pagada")
      .gte("fecha", inicio(anteriorDesde))
      .lte("fecha", fin(anteriorHasta))
      .limit(10000),
    supabase
      .from("pagos")
      .select("empresa_id, valor, forma_pago, fecha, ventas!inner (estado, venta_items (total, productos (es_servicio)))")
      .in("empresa_id", ids)
      .eq("ventas.estado", "pagada")
      .gte("fecha", inicio(periodo.desde))
      .lte("fecha", fin(periodo.hasta))
      .limit(20000),
    supabase
      .from("compras")
      .select("id, empresa_id, fecha, numero_factura, total, es_inversion, proveedores (nombre)")
      .in("empresa_id", ids)
      .gte("fecha", periodo.desde)
      .lte("fecha", periodo.hasta)
      .limit(5000),
    supabase
      .from("productos")
      .select("id, empresa_id, codigo, nombre, stock, stock_minimo, costo_promedio, precio_venta, iva_porcentaje, categorias (nombre)")
      .eq("es_servicio", false)
      .in("empresa_id", ids)
      .eq("activo", true)
      .limit(20000),
    supabase
      .from("ventas")
      .select("id, empresa_id, consecutivo, saldo, fecha_vencimiento, clientes (nombre)")
      .in("empresa_id", ids)
      .eq("estado", "pagada")
      .gt("saldo", 0)
      .limit(5000),
    supabase
      .from("gastos")
      .select("empresa_id, fecha, tipo, categoria, valor")
      .in("empresa_id", ids)
      .gte("fecha", periodo.desde)
      .lte("fecha", periodo.hasta)
      .limit(20000),
  ]);

  for (const r of [ventasRes, anteriorRes, pagosRes, comprasRes, productosRes, carteraRes]) {
    if (r.error) throw new Error(`No se pudo construir el informe: ${r.error.message}`);
  }

  const ventas = (ventasRes.data ?? []) as unknown as Venta[];
  const items = ventas.flatMap((v) => v.venta_items.map((i) => ({ ...i, empresa_id: v.empresa_id })));
  const costoDe = (v: Venta) => v.venta_items.reduce((s, i) => s + Number(i.cantidad) * Number(i.costo_unitario), 0);

  // --- Serie diaria (todos los días del periodo, también los de $0) ---
  const porDia = new Map<string, { ventas: number; utilidad: number; numero: number }>();
  for (let d = periodo.desde; d <= periodo.hasta; d = sumarDias(d, 1)) porDia.set(d, { ventas: 0, utilidad: 0, numero: 0 });
  for (const v of ventas) {
    const dia = porDia.get(diaColombia(v.fecha));
    if (!dia) continue;
    dia.ventas += Number(v.total);
    dia.utilidad += Number(v.subtotal) - costoDe(v);
    dia.numero += 1;
  }

  // --- Productos ---
  type Producto = {
    id: string;
    empresa_id: string;
    codigo: string;
    nombre: string;
    stock: number;
    stock_minimo: number;
    costo_promedio: number;
    precio_venta: number;
    iva_porcentaje: number;
    categorias: { nombre: string } | null;
  };
  const productos = (productosRes.data ?? []) as unknown as Producto[];
  const vendidoPorProducto = agrupar(items, (i) => i.producto_id, (i) => Number(i.cantidad));
  const valorPorProducto = agrupar(items, (i) => i.producto_id, (i) => Number(i.total));
  const sufijoEmpresa = (empresaId: string) => (empresas.length > 1 ? ` · ${nombreEmpresa.get(empresaId)}` : "");

  const productoPorId = new Map(productos.map((p) => [p.id, p]));
  const topProductos = ordenar(
    [...valorPorProducto].map(([id, valor]) => {
      const p = productoPorId.get(id);
      const item = items.find((i) => i.producto_id === id);
      return {
        etiqueta: (p?.nombre ?? item?.descripcion ?? "Producto") + (item ? sufijoEmpresa(item.empresa_id) : ""),
        valor,
        detalle: `${vendidoPorProducto.get(id) ?? 0} und.${p ? ` · stock ${p.stock}` : ""}`,
        enlace: p ? `/productos/${p.id}` : undefined,
      };
    }),
  ).slice(0, 10);

  const conStock = productos.filter((p) => Number(p.stock) > 0);

  const porCategoria = ordenar(
    [...agrupar(conStock, (p) => p.categorias?.nombre ?? "Sin categoría", (p) => Number(p.stock) * Number(p.costo_promedio))].map(
      ([etiqueta, valor]) => ({ etiqueta, valor }),
    ),
  );

  // Capital quieto: stock al costo de productos que no se vendieron en el periodo
  const sinMovimiento = ordenar(
    conStock
      .filter((p) => !vendidoPorProducto.has(p.id))
      .map((p) => ({
        etiqueta: p.nombre + sufijoEmpresa(p.empresa_id),
        valor: Number(p.stock) * Number(p.costo_promedio),
        detalle: `${p.stock} und. sin ventas en el periodo`,
        enlace: `/productos/${p.id}`,
      })),
  ).slice(0, 10);

  // Qué reponer: lo que se vende y está agotado o bajo el mínimo
  const reponer = ordenar(
    productos
      .filter((p) => Number(p.stock) <= 0 || (Number(p.stock_minimo) > 0 && Number(p.stock) <= Number(p.stock_minimo)))
      .map((p) => ({
        etiqueta: p.nombre + sufijoEmpresa(p.empresa_id),
        valor: vendidoPorProducto.get(p.id) ?? 0,
        detalle: `stock ${p.stock}${Number(p.stock_minimo) > 0 ? ` · mín. ${p.stock_minimo}` : ""} · vendidas en el periodo`,
        enlace: `/productos/${p.id}`,
      })),
  ).slice(0, 10);

  const margenBajo = productos
    .filter((p) => Number(p.costo_promedio) > 0)
    .map((p) => {
      const base = Number(p.precio_venta) / (1 + Number(p.iva_porcentaje) / 100);
      return { p, m: ((base - Number(p.costo_promedio)) / Number(p.costo_promedio)) * 100 };
    })
    .filter(({ m }) => m < 10)
    .sort((a, b) => a.m - b.m)
    .slice(0, 10)
    .map(({ p, m }) => ({
      etiqueta: p.nombre + sufijoEmpresa(p.empresa_id),
      valor: m,
      detalle: Number(p.precio_venta) <= 0 ? "sin precio de venta" : "margen sobre el costo",
      enlace: `/productos/${p.id}`,
    }));

  // --- Cartera ---
  type Cartera = { id: string; empresa_id: string; consecutivo: number; saldo: number; fecha_vencimiento: string | null; clientes: { nombre: string } | null };
  const cartera = (carteraRes.data ?? []) as unknown as Cartera[];
  const vencidas = cartera.filter((c) => c.fecha_vencimiento && c.fecha_vencimiento < hoy);
  const carteraVencida = ordenar(
    [...agrupar(vencidas, (c) => (c.clientes?.nombre ?? "Sin cliente") + sufijoEmpresa(c.empresa_id), (c) => Number(c.saldo))].map(([etiqueta, valor]) => ({
      etiqueta,
      valor,
      enlace: "/cartera",
    })),
  ).slice(0, 10);

  // --- Compras ---
  type Compra = {
    id: string;
    empresa_id: string;
    fecha: string;
    numero_factura: string;
    total: number;
    es_inversion: boolean;
    proveedores: { nombre: string } | null;
  };
  const compras = (comprasRes.data ?? []) as unknown as Compra[];
  const porProveedor = ordenar(
    [...agrupar(compras, (c) => c.proveedores?.nombre ?? "Sin proveedor", (c) => Number(c.total))].map(([etiqueta, valor]) => ({
      etiqueta,
      valor,
    })),
  ).slice(0, 10);

  // --- Vendedores ---
  const idsVendedores = [...new Set(ventas.map((v) => v.vendedor_id).filter(Boolean))] as string[];
  const { data: perfiles } = idsVendedores.length
    ? await supabase.from("perfiles").select("usuario_id, nombre, correo").in("usuario_id", idsVendedores)
    : { data: [] };
  const nombreVendedor = new Map((perfiles ?? []).map((p) => [p.usuario_id, p.nombre ?? p.correo]));

  const anterior = (anteriorRes.data ?? []) as { empresa_id: string; total: number }[];
  type Pago = {
    empresa_id: string;
    valor: number;
    forma_pago: string;
    fecha: string;
    ventas: { venta_items: { total: number; productos: { es_servicio: boolean } | null }[] };
  };
  const pagos = (pagosRes.data ?? []) as unknown as Pago[];
  // Una venta puede llevar productos y servicios: cada pago se reparte según lo que vale cada parte
  const parteServicios = (x: Pago) => {
    const lineas = x.ventas.venta_items;
    const total = lineas.reduce((s, i) => s + Number(i.total), 0);
    const servicios = lineas.reduce((s, i) => s + (i.productos?.es_servicio ? Number(i.total) : 0), 0);
    return total > 0 ? Math.round((Number(x.valor) * servicios) / total) : 0;
  };

  // --- Cruce: entradas (pagos recibidos) contra salidas (compras) ---
  // Si la tabla de gastos aún no existe (migración 0018 sin ejecutar), el informe sigue sin ellos
  type Gasto = { empresa_id: string; fecha: string; tipo: string; categoria: string; valor: number };
  const gastos = (gastosRes.error ? [] : (gastosRes.data ?? [])) as Gasto[];
  const cuadre = new Map<string, { recibido: number; compras: number; gastos: number; inversiones: number; inversionInicial: number }>();
  for (let d = periodo.desde; d <= periodo.hasta; d = sumarDias(d, 1))
    cuadre.set(d, { recibido: 0, compras: 0, gastos: 0, inversiones: 0, inversionInicial: 0 });
  for (const g of gastos) {
    const dia = cuadre.get(g.fecha);
    if (!dia) continue;
    if (g.tipo === "inversion") dia.inversiones += Number(g.valor);
    else dia.gastos += Number(g.valor);
  }
  const porCategoriaGasto = [...agrupar(gastos, (g) => `${g.tipo}|${g.categoria}`, (g) => Number(g.valor))]
    .map(([clave, valor]) => {
      const [tipo, categoria] = clave.split("|");
      return { tipo, etiqueta: nombreCategoria(tipo, categoria), valor, detalle: tipo === "inversion" ? "Inversión" : "Gasto" };
    })
    .sort((a, b) => b.valor - a.valor);
  for (const x of pagos) {
    const dia = cuadre.get(diaColombia(x.fecha));
    if (dia) dia.recibido += Number(x.valor);
  }
  for (const c of compras) {
    const dia = cuadre.get(c.fecha);
    if (!dia) continue;
    // La inversión inicial va aparte: no se resta de lo que entró por ventas
    if (c.es_inversion) dia.inversionInicial += Number(c.total);
    else dia.compras += Number(c.total);
  }
  const recibidoPorForma = [...new Set(pagos.map((x) => x.forma_pago))]
    .map((forma) => {
      const de = pagos.filter((x) => x.forma_pago === forma);
      return { forma: FORMA[forma] ?? forma, valor: de.reduce((s, x) => s + Number(x.valor), 0), pagos: de.length };
    })
    .sort((a, b) => b.valor - a.valor);
  const suma = <T,>(lista: T[], valor: (x: T) => number) => lista.reduce((t, x) => t + valor(x), 0);

  function kpiDe(incluir: (empresaId: string) => boolean): Kpi {
    const v = ventas.filter((x) => incluir(x.empresa_id));
    const sinIva = suma(v, (x) => Number(x.subtotal));
    const total = suma(v, (x) => Number(x.total));
    const util = sinIva - suma(v, costoDe);
    const prods = productos.filter((x) => incluir(x.empresa_id));
    const enStock = prods.filter((x) => Number(x.stock) > 0);
    const cart = cartera.filter((x) => incluir(x.empresa_id));
    const comp = compras.filter((x) => incluir(x.empresa_id) && !x.es_inversion);
    const compInv = compras.filter((x) => incluir(x.empresa_id) && x.es_inversion);
    const gas = gastos.filter((x) => incluir(x.empresa_id));
    const recaudo = suma(pagos.filter((x) => incluir(x.empresa_id)), (x) => Number(x.valor));
    const recaudoServicios = suma(pagos.filter((x) => incluir(x.empresa_id)), parteServicios);
    const totalGastos = suma(gas.filter((x) => x.tipo !== "inversion"), (x) => Number(x.valor));
    return {
      ventas: total,
      ventasAnterior: suma(anterior.filter((x) => incluir(x.empresa_id)), (x) => Number(x.total)),
      utilidad: util,
      margen: sinIva > 0 ? (util / sinIva) * 100 : null,
      numeroVentas: v.length,
      ticket: v.length ? total / v.length : 0,
      unidades: suma(v, (x) => suma(x.venta_items, (i) => Number(i.cantidad))),
      recaudo,
      recaudoProductos: recaudo - recaudoServicios,
      recaudoServicios,
      compras: suma(comp, (x) => Number(x.total)),
      numeroCompras: comp.length,
      comprasInversion: suma(compInv, (x) => Number(x.total)),
      numeroComprasInversion: compInv.length,
      gastos: totalGastos,
      inversiones: suma(gas.filter((x) => x.tipo === "inversion"), (x) => Number(x.valor)),
      utilidadNeta: util - totalGastos,
      inventarioCosto: suma(enStock, (x) => Number(x.stock) * Number(x.costo_promedio)),
      inventarioVenta: suma(enStock, (x) => Number(x.stock) * Number(x.precio_venta)),
      unidadesStock: suma(enStock, (x) => Number(x.stock)),
      cartera: suma(cart, (x) => Number(x.saldo)),
      carteraVencida: suma(cart.filter((c) => c.fecha_vencimiento && c.fecha_vencimiento < hoy), (x) => Number(x.saldo)),
      agotados: prods.filter((x) => Number(x.stock) <= 0).length,
      bajoMinimo: prods.filter((x) => Number(x.stock) > 0 && Number(x.stock_minimo) > 0 && Number(x.stock) <= Number(x.stock_minimo)).length,
    };
  }

  const filas = (m: Map<string, number>, nombre: (k: string) => string) =>
    ordenar([...m].map(([k, valor]) => ({ etiqueta: nombre(k), valor })));

  return {
    periodo,
    dias: [...porDia].map(([dia, d]) => ({ dia, ...d })),
    kpi: kpiDe(() => true),
    porEmpresaKpi: empresas.map((e) => ({ ...kpiDe((id) => id === e.id), empresaId: e.id, nombre: e.nombre })),
    porTipo: filas(agrupar(ventas, (v) => v.tipo, (v) => Number(v.total)), (k) => TIPO[k] ?? k),
    recibidoPorForma,
    porCategoriaGasto,
    cuadre: [...cuadre].map(([dia, d]) => ({ dia, ...d })),
    porCobrar: (() => {
      const credito = ventas.filter((v) => v.tipo !== "contado");
      return {
        ventas: credito.length,
        valor: credito.reduce((s, v) => s + Number(v.total), 0),
        pendiente: credito.reduce((s, v) => s + Number(v.saldo ?? 0), 0),
      };
    })(),
    comprasDetalle: [...compras]
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .slice(0, 100)
      .map((c) => ({
        id: c.id,
        fecha: c.fecha,
        proveedor: c.proveedores?.nombre ?? "Sin proveedor",
        numero: c.numero_factura,
        total: Number(c.total),
        empresa: nombreEmpresa.get(c.empresa_id) ?? "",
        esInversion: c.es_inversion,
      })),
    porFormaPago: filas(
      agrupar(ventas.filter((v) => v.tipo === "contado"), (v) => v.forma_pago, (v) => Number(v.total)),
      (k) => FORMA[k] ?? k,
    ),
    topProductos,
    porEmpresa: filas(agrupar(ventas, (v) => v.empresa_id, (v) => Number(v.total)), (k) => nombreEmpresa.get(k) ?? k),
    porVendedor: filas(agrupar(ventas, (v) => v.vendedor_id ?? "", (v) => Number(v.total)), (k) => nombreVendedor.get(k) ?? "Sin vendedor"),
    porCategoria,
    porProveedor,
    sinMovimiento,
    reponer,
    margenBajo,
    carteraVencida,
  };
}
