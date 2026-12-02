"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { botonPrimario, botonSecundario } from "@/components/dialogo";
import { pesos } from "@/lib/formato";
import {
  borrarPagoConsignacion,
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
  costo_promedio: number;
  precio_venta: number;
  maneja_serial: boolean;
};

type Serial = { id: string; serial: string };
type Linea = { producto: ProductoOrigen; cantidad: number; precio: number; seriales: string[] };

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
  seriales,
}: {
  origen: string;
  destino: string;
  nombreOrigen: string;
  nombreDestino: string;
  productos: ProductoOrigen[];
  seriales: Record<string, Serial[]>;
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
    // Código exacto (QR) o serial escaneado
    const exacto = candidatos.filter((p) => normalizar(p.codigo) === t);
    if (exacto.length) return exacto;
    const porSerial = candidatos.filter((p) => (seriales[p.id] ?? []).some((s) => normalizar(s.serial) === t));
    if (porSerial.length) return porSerial;
    // Todas las palabras escritas deben aparecer en el nombre o el código, en cualquier orden
    const palabras = t.split(" ");
    return candidatos
      .filter((p) => {
        const donde = `${normalizar(p.nombre)} ${normalizar(p.codigo)}`;
        return palabras.every((w) => donde.includes(w));
      })
      .slice(0, 10);
  }, [texto, productos, lineas, seriales]);

  function agregar(p: ProductoOrigen) {
    // Si se escaneó un serial, queda escogido de una vez
    const escaneado = (seriales[p.id] ?? []).find((s) => normalizar(s.serial) === normalizar(texto));
    const elegidos = p.maneja_serial && escaneado ? [escaneado.id] : [];
    setLineas((ls) => [
      ...ls,
      {
        producto: p,
        cantidad: p.maneja_serial ? elegidos.length : 1,
        precio: Math.round(p.costo_promedio),
        seriales: elegidos,
      },
    ]);
    setTexto("");
    setListo(false);
  }

  // Serial escaneado de un producto que ya está en la lista
  const serialEnLinea = (() => {
    const t = normalizar(texto);
    if (!t) return null;
    for (const l of lineas) {
      const s = (seriales[l.producto.id] ?? []).find((x) => normalizar(x.serial) === t);
      if (s) return { linea: l, serial: s };
    }
    return null;
  })();

  function marcarSerialEscaneado() {
    if (!serialEnLinea) return;
    const { linea, serial } = serialEnLinea;
    if (!linea.seriales.includes(serial.id)) {
      const nuevos = [...linea.seriales, serial.id];
      cambiar(linea.producto.id, { seriales: nuevos, cantidad: nuevos.length });
    }
    setTexto("");
  }

  const cambiar = (id: string, datos: Partial<Linea>) =>
    setLineas((ls) => ls.map((l) => (l.producto.id === id ? { ...l, ...datos } : l)));

  const total = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);

  function enviar() {
    setError(undefined);
    if (lineas.some((l) => l.producto.maneja_serial && l.seriales.length === 0))
      return setError("Escoja los seriales de los productos que los manejan.");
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
          ...(l.producto.maneja_serial ? { serial_ids: l.seriales } : {}),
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
              if (serialEnLinea) marcarSerialEscaneado();
              else if (resultados[0]) agregar(resultados[0]);
            }
          }}
          placeholder={`Buscar o escanear producto de ${nombreOrigen}...`}
          autoComplete="off"
          className={campo}
        />
        {serialEnLinea && (
          <p className="mt-1 text-xs text-blue-700">
            Serial de {serialEnLinea.linea.producto.nombre}: presione Enter para marcarlo.
          </p>
        )}
        {texto.trim() && resultados.length === 0 && !serialEnLinea && (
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
              Precio de compra = costo de {nombreOrigen}. Margen para {nombreDestino} = precio de venta − precio acordado.
            </span>
            <button
              type="button"
              onClick={() => setLineas((ls) => ls.map((l) => ({ ...l, precio: Math.round(l.producto.costo_promedio) })))}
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
                <th className="px-3 py-2 text-right font-medium">Precio compra</th>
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
                    {l.producto.maneja_serial && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {(seriales[l.producto.id] ?? []).map((s) => {
                          const elegido = l.seriales.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                const nuevos = elegido ? l.seriales.filter((x) => x !== s.id) : [...l.seriales, s.id];
                                cambiar(l.producto.id, { seriales: nuevos, cantidad: nuevos.length });
                              }}
                              className={`rounded-md px-2 py-0.5 font-mono text-xs ring-1 ${
                                elegido ? "bg-blue-600 text-white ring-blue-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                              }`}
                            >
                              {s.serial}
                            </button>
                          );
                        })}
                        {(seriales[l.producto.id] ?? []).length === 0 ? (
                          <span className="text-xs text-red-600">No tiene seriales disponibles.</span>
                        ) : (
                          l.seriales.length === 0 && <span className="text-xs text-amber-700">Toque los seriales que envía.</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <input
                      inputMode="numeric"
                      disabled={l.producto.maneja_serial}
                      value={l.cantidad || ""}
                      onChange={(e) => cambiar(l.producto.id, { cantidad: soloEntero(e.target.value) })}
                      className={`${campo} text-right tabular-nums disabled:bg-slate-100 ${l.cantidad > l.producto.stock ? "border-red-400" : ""}`}
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                    {pesos(l.producto.costo_promedio)}
                    {Math.round(l.producto.costo_promedio) !== l.precio && (
                      <button
                        type="button"
                        onClick={() => cambiar(l.producto.id, { precio: Math.round(l.producto.costo_promedio) })}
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
                    {l.precio > Math.round(l.producto.costo_promedio) && (
                      <span className="mt-0.5 block text-right text-xs text-green-700">
                        {nombreOrigen} gana {pesos(l.precio - l.producto.costo_promedio)}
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
          {nombreDestino} le paga a {nombreOrigen} lo vendido. Saldo pendiente: <strong>{pesos(saldo)}</strong>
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
      {estado.ok && <p className="text-sm text-green-700">Pago registrado.</p>}
    </form>
  );
}

export function BotonBorrarPago({ id, valor }: { id: string; valor: number }) {
  const [borrando, iniciar] = useTransition();
  return (
    <button
      type="button"
      disabled={borrando}
      onClick={() => {
        if (!confirm(`¿Borrar el pago de ${pesos(valor)}? Esta acción no se puede deshacer.`)) return;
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
