import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FORMAS_PAGO } from "@/lib/cartera-andres";
import { sesionActual } from "@/lib/empresa";
import { fecha, pesos } from "@/lib/formato";
import { cargarCarteras, saldosPorCliente } from "../datos";
import { BotonBorrarAbono, BotonBorrarCartera, BotonEstadoCuenta, EditarCliente, FormularioAbono } from "../formularios";

const FORMA = Object.fromEntries(FORMAS_PAGO.map((f) => [f.valor, f.texto]));

export default async function DetalleCarteraAndres({ params }: PageProps<"/cartera-andres/[id]">) {
  const { perfil } = await sesionActual();
  if (!perfil.acceso_total) redirect("/");
  const { id } = await params;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

  const { carteras, error } = await cargarCarteras();
  if (error) throw new Error(error);
  const cartera = carteras.find((c) => c.id === id);
  if (!cartera) notFound();

  const otrosSaldos = (saldosPorCliente(carteras)[cartera.cliente.id] ?? 0) - cartera.saldo;
  const otras = carteras.filter((c) => c.cliente.id === cartera.cliente.id && c.id !== cartera.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/cartera-andres" className="text-sm text-blue-700 hover:underline">
            ← Cartera Andrés
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">{cartera.cliente.nombre}</h1>
          <p className="text-sm text-slate-500">
            {[cartera.cliente.telefono, cartera.cliente.documento && `C.C. ${cartera.cliente.documento}`].filter(Boolean).join(" · ") ||
              "Sin celular registrado"}
          </p>
          <EditarCliente cliente={cartera.cliente} />
        </div>
        <BotonEstadoCuenta cartera={cartera} otrosSaldos={otrosSaldos} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-sm text-slate-600">{cartera.producto}</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900">{pesos(cartera.valor)}</p>
          <p className="text-xs text-slate-500">
            Vendido el {fecha(cartera.fecha)}
            {cartera.nota && ` · ${cartera.nota}`}
          </p>
        </div>
        <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-sm text-slate-600">Abonado</p>
          <p className="text-2xl font-bold tabular-nums text-green-700">{pesos(cartera.abonado)}</p>
          <p className="text-xs text-slate-500">{cartera.abonos.length} abono(s)</p>
        </div>
        <div className={`rounded-xl p-4 ring-1 ${cartera.saldo > 0 ? "bg-slate-900 ring-slate-900" : "bg-green-50 ring-green-200"}`}>
          <p className={`text-sm ${cartera.saldo > 0 ? "text-slate-300" : "text-green-800"}`}>Saldo pendiente</p>
          <p className={`text-2xl font-bold tabular-nums ${cartera.saldo > 0 ? "text-white" : "text-green-900"}`}>
            {cartera.saldo > 0 ? pesos(cartera.saldo) : "Pagada"}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <FormularioAbono cartera={cartera} otrosSaldos={otrosSaldos} hoy={hoy} />

        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold text-slate-900">Historial de abonos</h2>
          {cartera.abonos.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Aún no hay abonos.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {cartera.abonos.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="font-medium text-slate-900">{fecha(a.fecha)}</span>
                    <span className="text-slate-500"> · {FORMA[a.forma_pago] ?? a.forma_pago}</span>
                    {a.nota && <span className="block text-xs text-slate-500">{a.nota}</span>}
                  </span>
                  <span className="flex items-center gap-3">
                    <strong className="tabular-nums text-green-700">{pesos(a.valor)}</strong>
                    <BotonBorrarAbono abonoId={a.id} carteraId={cartera.id} valor={a.valor} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {otras.length > 0 && (
        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold text-slate-900">Otras cuentas de {cartera.cliente.nombre}</h2>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {otras.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={`/cartera-andres/${c.id}`} className="text-blue-700 hover:underline">
                  {fecha(c.fecha)} · {c.producto}
                </Link>
                <span className={`font-semibold tabular-nums ${c.saldo > 0 ? "text-red-600" : "text-green-700"}`}>
                  {c.saldo > 0 ? `Debe ${pesos(c.saldo)}` : "Pagada"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="text-right">
        <BotonBorrarCartera carteraId={cartera.id} abonos={cartera.abonos.length} />
      </div>
    </div>
  );
}
