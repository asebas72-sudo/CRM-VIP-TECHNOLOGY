"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { botonPrimario, botonSecundario, Dialogo } from "@/components/dialogo";
import { pesos } from "@/lib/formato";
import {
  borrarPagoConsignacion,
  cambiarPrecioConsignacion,
  devolverConsignacion,
  enviarConsignacion,
  registrarPagoConsignacion,
  type Resultado,
} from "./acciones";

const campo =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20";
const soloEntero = (v: string) => Number(v.replace(/\D/g, "")) || 0;
const conMiles = (n: number) => (n ? n.toLocaleString("es-CO") : "");

export type ProductoOrigen = {
  id: string;
  codigo: string;
  nombre: string;
  stock: number;
  /** Lo que pagó el origen por unidad, con IVA */
  precio_compra: number;
  precio_venta: number;
};

type Linea = { producto: ProductoOrigen; cantidad: number; precio: number };

/** Quita tildes y espacios dobles para buscar sin importar cómo se escriba */
const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Nuevo envío en consignación: buscar productos del origen, cantidad y precio acordado. */
export function FormularioEnvio({
  origen,
  destino,
  nombreOrigen,
  nombreDestino,
  productos,
}: {
  origen: string;
  destino: string;
  nombreOrigen: string;
  nombreDestino: string;
  productos: ProductoOrigen[];
}) {
  const [texto, setTexto] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string>();
  const [listo, setListo] = useState(false);
  const [enviando, iniciar] = useTransition();

  const resultados = useMemo(() => {
    const t = normalizar(texto);
    if (!t) return [];
    const candidatos = productos.filter((p) => !lineas.some((l) => l.producto.id === p.id));
    // Código exacto (QR)
    const exacto = candidatos.filter((p) => normalizar(p.codigo) === t);
    if (exacto.length) return exacto;
    // Todas las palabras escritas deben aparecer en el nombre o el código, en cualquier orden
    const palabras = t.split(" ");
    return candidatos
      .filter((p) => {
        const donde = `${normalizar(p.nombre)} ${normalizar(p.codigo)}`;
        return palabras.every((w) => donde.includes(w));
      })
      .slice(0, 10);
  }, [texto, productos, lineas]);

  function agregar(p: ProductoOrigen) {
    setLineas((ls) => [...ls, { producto: p, cantidad: 1, precio: Math.round(p.precio_compra) }]);
    setTexto("");
    setListo(false);
  }

  const cambiar = (id: string, datos: Partial<Linea>) =>
    setLineas((ls) => ls.map((l) => (l.producto.id === id ? { ...l, ...datos } : l)));

  const total = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);

  function enviar() {
    setError(undefined);
    if (lineas.some((l) => !(l.cantidad > 0) || l.cantidad > l.producto.stock))
      return setError("Revise las cantidades: deben ser mayores a 0 y no pasar el stock.");
    iniciar(async () => {
      const r = await enviarConsignacion(
        origen,
        destino,
        lineas.map((l) => ({
          producto_id: l.producto.id,
          cantidad: l.cantidad,
          precio_acordado: l.precio,
        })),
        nota,
      );
      if (r.error) return setError(r.error);
      setLineas([]);
      setNota("");
      setListo(true);
    });
  }

  return (
    <section className="space-y-3 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <div>
        <h2 className="font-semibold text-slate-900">
          Enviar en consignación: {nombreOrigen} → {nombreDestino}
        </h2>
        <p className="text-xs text-slate-500">
          Sale del inventario de {nombreOrigen} y entra al de {nombreDestino}, que lo vende normalmente. Precio acordado = lo que{" "}
          {nombreDestino} le paga a {nombreOrigen} por cada unidad vendida.
        </p>
      </div>

      <div className="relative">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (resultados[0]) agregar(resultados[0]);
            }
          }}
          placeholder={`Buscar o escanear producto de ${nombreOrigen}...`}
          autoComplete="off"
          className={campo}
        />
        {texto.trim() && resultados.length === 0 && (
          <p className="mt-1 text-xs text-amber-700">
            No se encontró en {nombreOrigen}. Solo aparecen productos activos con stock (y que no sean servicios).
          </p>
        )}
        {resultados.length > 0 && (
          <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-slate-200">
            {resultados.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => agregar(p)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span>
                    <span className="font-medium text-slate-900">{p.nombre}</span>
                    <span className="block font-mono text-xs text-slate-500">{p.codigo}</span>
                  </span>
                  <span className="text-xs text-slate-500">stock {p.stock}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {lineas.length > 0 && (
        <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span>
              Precio de compra = lo que pagó {nombreOrigen}, con IVA. Margen para {nombreDestino} = precio de venta − precio acordado.
            </span>
            <button
              type="button"
              onClick={() => setLineas((ls) => ls.map((l) => ({ ...l, precio: Math.round(l.producto.precio_compra) })))}
              className="rounded-md bg-white px-2 py-1 font-semibold text-blue-700 ring-1 ring-slate-300 hover:bg-blue-50"
            >
              Todos al precio de compra
            </button>
          </div>
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">Producto</th>
                <th className="w-24 px-3 py-2 font-medium">Cant.</th>
                <th className="px-3 py-2 text-right font-medium">Precio compra (con IVA)</th>
                <th className="w-40 px-3 py-2 font-medium">Precio acordado</th>
                <th className="px-3 py-2 text-right font-medium">Margen {nombreDestino}</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lineas.map((l) => (
                <tr key={l.producto.id}>
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-900">{l.producto.nombre}</p>
                    <p className="text-xs text-slate-500">
                      {l.producto.codigo} · stock {l.producto.stock} · precio de venta {pesos(l.producto.precio_venta)}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      inputMode="numeric"
                      value={l.cantidad || ""}
                      onChange={(e) => cambiar(l.producto.id, { cantidad: soloEntero(e.target.value) })}
                      className={`${campo} text-right tabular-nums ${l.cantidad > l.producto.stock ? "border-red-400" : ""}`}
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                    {pesos(l.producto.precio_compra)}
                    {Math.round(l.producto.precio_compra) !== l.precio && (
                      <button
                        type="button"
                        onClick={() => cambiar(l.producto.id, { precio: Math.round(l.producto.precio_compra) })}
                        className="block w-full text-right text-xs text-blue-700 hover:underline"
                      >
                        usar este
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <input
                      inputMode="numeric"
                      value={conMiles(l.precio)}
                      onChange={(e) => cambiar(l.producto.id, { precio: soloEntero(e.target.value) })}
                      className={`${campo} text-right tabular-nums`}
                    />
                    {l.precio > Math.round(l.producto.precio_compra) && (
                      <span className="mt-0.5 block text-right text-xs text-green-700">
                        {nombreOrigen} gana {pesos(l.precio - l.producto.precio_compra)}
                      </span>
                    )}
                  </td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums ${
                      l.producto.precio_venta - l.precio > 0 ? "text-green-700" : "text-red-600"
                    }`}
                  >
                    {pesos(l.producto.precio_venta - l.precio)}
                    <span className="block text-xs text-slate-500">por unidad</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{pesos(l.cantidad * l.precio)}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setLineas((ls) => ls.filter((x) => x.producto.id !== l.producto.id))}
                      className="text-sm text-red-600 hover:underline"
                    >
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200">
                <td colSpan={5} className="px-3 py-2 text-right font-semibold">
                  Total a precio acordado
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{pesos(total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (opcional)" className={`${campo} flex-1`} />
        <button type="button" onClick={enviar} disabled={enviando || lineas.length === 0} className={botonPrimario}>
          {enviando ? "Enviando..." : "Enviar en consignación"}
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {listo && <p className="text-sm text-green-700">Consignación enviada: el inventario de ambas empresas quedó actualizado.</p>}
    </section>
  );
}

/** Devuelve al origen unidades sin vender de una línea consignada. */
export function BotonDevolver({ itemId, maximo, nombre }: { itemId: string; maximo: number; nombre: string }) {
  const [cambiando, iniciar] = useTransition();
  if (maximo <= 0) return null;
  return (
    <button
      type="button"
      disabled={cambiando}
      onClick={() => {
        const respuesta = prompt(`¿Cuántas unidades de "${nombre}" devuelve? (máximo ${maximo})`, String(maximo));
        if (respuesta === null) return;
        const cantidad = Number(respuesta.replace(",", "."));
        if (!(cantidad > 0) || cantidad > maximo) return alert(`Escriba una cantidad entre 1 y ${maximo}.`);
        iniciar(async () => {
          const r = await devolverConsignacion(itemId, cantidad);
          if (r.error) alert(r.error);
        });
      }}
      className="text-sm font-medium text-blue-700 hover:underline disabled:opacity-60"
    >
      {cambiando ? "..." : "Devolver"}
    </button>
  );
}

/** Cambia el precio acordado de una línea ya enviada. */
export function BotonPrecio({
  itemId,
  nombre,
  precio,
  costo,
  vendidas,
}: {
  itemId: string;
  nombre: string;
  precio: number;
  costo?: number;
  vendidas: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState(precio);
  const [error, setError] = useState<string>();
  const [guardando, iniciar] = useTransition();

  function abrir() {
    setNuevo(Math.round(precio));
    setError(undefined);
    setAbierto(true);
  }

  function guardar() {
    setError(undefined);
    iniciar(async () => {
      const r = await cambiarPrecioConsignacion(itemId, nuevo);
      if (r.error) setError(r.error);
      else setAbierto(false);
    });
  }

  return (
    <>
      <button type="button" onClick={abrir} className="block w-full text-right text-xs font-medium text-blue-700 hover:underline">
        Cambiar
      </button>
      <Dialogo
        abierto={abierto}
        titulo="Cambiar precio acordado"
        alCerrar={() => setAbierto(false)}
        acciones={
          <>
            <button type="button" className={botonSecundario} onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="button" className={botonPrimario} onClick={guardar} disabled={guardando || nuevo <= 0}>
              {guardando ? "Guardando..." : "Guardar precio"}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-left">
          <p>
            <strong className="text-slate-900">{nombre}</strong>
            {costo !== undefined && <span className="block">Precio de compra con IVA: {pesos(costo)}</span>}
          </p>
          <input
            autoFocus
            inputMode="numeric"
            aria-label="Precio acordado"
            value={conMiles(nuevo)}
            onChange={(e) => setNuevo(soloEntero(e.target.value))}
            onKeyDown={(e) => e.key === "Enter" && nuevo > 0 && !guardando && guardar()}
            className={`${campo} text-right text-lg tabular-nums`}
          />
          {vendidas > 0 && (
            <p className="text-amber-700">
              También cambia lo que se debe por {vendidas === 1 ? "la unidad ya vendida" : `las ${vendidas} unidades ya vendidas`}.
            </p>
          )}
          {error && <p className="text-red-700">{error}</p>}
        </div>
      </Dialogo>
    </>
  );
}

/** Pago del destino al origen por lo vendido. */
export function FormularioPago({
  origen,
  destino,
  hoy,
  saldo,
  nombreOrigen,
  nombreDestino,
}: {
  origen: string;
  destino: string;
  hoy: string;
  saldo: number;
  nombreOrigen: string;
  nombreDestino: string;
}) {
  const [valor, setValor] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const [estado, accion, guardando] = useActionState<Resultado, FormData>(async (previo, datos) => {
    const r = await registrarPagoConsignacion(previo, datos);
    // Guardado: limpia valor y nota para el siguiente pago
    if (r.ok) {
      setValor("");
      const nota = form.current?.elements.namedItem("nota");
      if (nota instanceof HTMLInputElement) nota.value = "";
    }
    return r;
  }, {});

  return (
    <form ref={form} action={accion} className="space-y-3 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <div>
        <h2 className="font-semibold text-slate-900">Registrar pago</h2>
        <p className="text-xs text-slate-500">
          {nombreDestino} le paga a {nombreOrigen} lo vendido. Saldo pendiente: <strong>{pesos(saldo)}</strong>. Al guardar
          se crea la compra en {nombreDestino} con los productos vendidos, sin sumar inventario otra vez.
        </p>
      </div>
      <input type="hidden" name="origen" value={origen} />
      <input type="hidden" name="destino" value={destino} />
      <input type="hidden" name="valor" value={valor} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium text-slate-700">
          Fecha
          <input type="date" name="fecha" defaultValue={hoy} max={hoy} className={`mt-1 ${campo}`} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Valor
          <input
            inputMode="numeric"
            value={valor ? Number(valor).toLocaleString("es-CO") : ""}
            onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
            placeholder={saldo > 0 ? Math.round(saldo).toLocaleString("es-CO") : "0"}
            className={`mt-1 ${campo} text-right tabular-nums`}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Forma de pago
          <select name="forma_pago" defaultValue="transferencia" className={`mt-1 ${campo}`}>
            <option value="transferencia">Transferencia</option>
            <option value="efectivo">Efectivo</option>
            <option value="tarjeta">Tarjeta</option>
          </select>
        </label>
      </div>
      <input name="nota" placeholder="Nota (opcional)" className={campo} />
      <div className="flex flex-wrap items-center gap-3">
        {saldo > 0 && (
          <button type="button" onClick={() => setValor(String(Math.round(saldo)))} className={botonSecundario}>
            Pagar todo el saldo
          </button>
        )}
        <button disabled={guardando || !valor} className={botonPrimario}>
          {guardando ? "Guardando..." : "Registrar pago"}
        </button>
      </div>
      {estado.error && <p className="text-sm text-red-700">{estado.error}</p>}
      {estado.ok && <p className="text-sm text-green-700">{estado.aviso ?? "Pago registrado."}</p>}
    </form>
  );
}

export function BotonBorrarPago({ id, valor, compra }: { id: string; valor: number; compra?: string }) {
  const [borrando, iniciar] = useTransition();
  return (
    <button
      type="button"
      disabled={borrando}
      onClick={() => {
        if (!confirm(`¿Borrar el pago de ${pesos(valor)}?${compra ? ` También se borra la compra ${compra}.` : ""} Esta acción no se puede deshacer.`)) return;
        iniciar(async () => {
          const r = await borrarPagoConsignacion(id);
          if (r.error) alert(r.error);
        });
      }}
      className="text-sm text-red-600 hover:underline disabled:opacity-60"
    >
      {borrando ? "..." : "Borrar"}
    </button>
  );
}
