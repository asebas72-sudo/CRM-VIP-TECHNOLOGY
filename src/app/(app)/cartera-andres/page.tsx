import Link from "next/link";
import { redirect } from "next/navigation";
import { sesionActual } from "@/lib/empresa";
import { fecha, pesos } from "@/lib/formato";
import { cargarCarteras, saldosPorCliente } from "./datos";
import { FormularioNuevaCartera } from "./formularios";

const FILTROS = [
  { valor: "pendientes", texto: "Con saldo" },
  { valor: "pagadas", texto: "Pagadas" },
  { valor: "todas", texto: "Todas" },
] as const;

/** Cartera personal de Andrés (menú VIP). Solo superadmin. */
export default async function PaginaCarteraAndres({ searchParams }: PageProps<"/cartera-andres">) {
  const { perfil } = await sesionActual();
  if (!perfil.acceso_total) redirect("/");
  const p = await searchParams;
  const filtro = FILTROS.find((f) => f.valor === p.ver)?.valor ?? "pendientes";
  const busqueda = typeof p.q === "string" ? p.q.trim() : "";
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

  const { carteras, clientes, error } = await cargarCarteras();
  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Cartera Andrés</h1>
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Falta ejecutar la migración <strong>0027_cartera_andres.sql</strong> en Supabase. Detalle: {error}
        </p>
      </div>
    );
  }

  const saldos = saldosPorCliente(carteras);
  const pendientes = carteras.filter((c) => c.saldo > 0);
  const totalPorCobrar = pendientes.reduce((s, c) => s + c.saldo, 0);
  const totalVendido = carteras.reduce((s, c) => s + c.valor, 0);
  const totalAbonado = carteras.reduce((s, c) => s + c.abonado, 0);
  const clientesDeben = new Set(pendientes.map((c) => c.cliente.id)).size;

  const texto = busqueda.toLowerCase();
  const lista = carteras
    .filter((c) => (filtro === "pendientes" ? c.saldo > 0 : filtro === "pagadas" ? c.saldo <= 0 : true))
    .filter(
      (c) =>
        !texto ||
        `${c.cliente.nombre} ${c.cliente.telefono ?? ""} ${c.cliente.documento ?? ""} ${c.producto}`.toLowerCase().includes(texto),
    );

  const enlace = (ver: string) => `/cartera-andres?ver=${ver}${busqueda ? `&q=${encodeURIComponent(busqueda)}` : ""}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Cartera Andrés</h1>
        <p className="text-sm text-slate-500">Cartera personal: lo vendido a cada cliente y sus abonos. Solo superadmin.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-slate-900 p-4">
          <p className="text-sm text-slate-300">Por cobrar</p>
          <p className="text-2xl font-bold tabular-nums text-white">{pesos(totalPorCobrar)}</p>
          <p className="text-xs text-slate-400">{clientesDeben} cliente(s) con saldo</p>
        </div>
        <Tarjeta titulo="Total vendido" valor={pesos(totalVendido)} detalle={`${carteras.length} cartera(s)`} />
        <Tarjeta titulo="Total abonado" valor={pesos(totalAbonado)} detalle="Lo que ya han pagado" />
      </div>

      <FormularioNuevaCartera clientes={clientes} saldos={saldos} hoy={hoy} />

      <section className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {FILTROS.map((f) => (
              <Link
                key={f.valor}
                href={enlace(f.valor)}
                className={`rounded-md px-3 py-1 text-sm font-medium ${
                  filtro === f.valor ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {f.texto}
              </Link>
            ))}
          </div>
          <form className="flex gap-2">
            <input type="hidden" name="ver" value={filtro} />
            <input
              name="q"
              defaultValue={busqueda}
              placeholder="Buscar cliente, celular o producto..."
              className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white">Buscar</button>
          </form>
        </div>
        <table className="mt-3 w-full min-w-[820px] text-sm">
          <thead className="border-y border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Fecha</th>
              <th className="px-4 py-2 text-left font-medium">Cliente</th>
              <th className="px-4 py-2 text-left font-medium">Producto</th>
              <th className="px-4 py-2 text-right font-medium">Valor</th>
              <th className="px-4 py-2 text-right font-medium">Abonado</th>
              <th className="px-4 py-2 text-right font-medium">Saldo</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lista.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="px-4 py-2 whitespace-nowrap text-slate-600">{fecha(c.fecha)}</td>
                <td className="px-4 py-2">
                  <p className="font-medium text-slate-900">{c.cliente.nombre}</p>
                  {c.cliente.telefono && <p className="text-xs text-slate-500">{c.cliente.telefono}</p>}
                </td>
                <td className="px-4 py-2 text-slate-700">{c.producto}</td>
                <td className="px-4 py-2 text-right tabular-nums">{pesos(c.valor)}</td>
                <td className="px-4 py-2 text-right tabular-nums text-green-700">{pesos(c.abonado)}</td>
                <td className={`px-4 py-2 text-right font-semibold tabular-nums ${c.saldo > 0 ? "text-red-600" : "text-green-700"}`}>
                  {c.saldo > 0 ? pesos(c.saldo) : "Pagada"}
                </td>
                <td className="px-4 py-2 text-right">
                  <Link
                    href={`/cartera-andres/${c.id}`}
                    className="rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    {c.saldo > 0 ? "Abonar" : "Ver"}
                  </Link>
                </td>
              </tr>
            ))}
            {lista.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  {carteras.length === 0 ? "Aún no hay carteras registradas." : "No hay carteras con ese filtro."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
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
