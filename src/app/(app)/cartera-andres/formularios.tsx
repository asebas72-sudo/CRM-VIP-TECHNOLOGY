"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { botonExito, botonPrimario, botonSecundario, Dialogo } from "@/components/dialogo";
import {
  FORMAS_PAGO,
  mensajeEstadoCuenta,
  mensajeNuevaCartera,
  type CarteraAndres,
  type ClienteAndres,
} from "@/lib/cartera-andres";
import { pesos } from "@/lib/formato";
import { enlaceWhatsapp } from "@/lib/servicio";
import { abonarCartera, actualizarCliente, borrarAbono, borrarCartera, crearCartera } from "./acciones";

const campo =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20";
const etiqueta = "block text-sm font-medium text-slate-700";
const soloEntero = (v: string) => Number(v.replace(/\D/g, "")) || 0;
const conMiles = (n: number) => (n ? n.toLocaleString("es-CO") : "");
const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();

/** Ventana para revisar (y ajustar) el mensaje antes de abrir WhatsApp. */
function DialogoWhatsapp({
  abierto,
  titulo,
  texto,
  telefono,
  alCerrar,
  children,
}: {
  abierto: boolean;
  titulo: string;
  texto: string;
  telefono: string | null;
  alCerrar: () => void;
  children?: React.ReactNode;
}) {
  // Se guarda lo editado junto al texto original: si cambia el original, vuelve a empezar
  const [editado, setEditado] = useState<{ base: string; texto: string } | null>(null);
  const [celular, setCelular] = useState<{ base: string | null; valor: string } | null>(null);
  const mensaje = editado && editado.base === texto ? editado.texto : texto;
  const numero = celular && celular.base === telefono ? celular.valor : (telefono ?? "");
  const enlace = enlaceWhatsapp(numero, mensaje);

  return (
    <Dialogo
      abierto={abierto}
      tono="exito"
      titulo={titulo}
      alCerrar={alCerrar}
      acciones={
        <>
          <button type="button" className={botonSecundario} onClick={alCerrar}>
            Cerrar
          </button>
          {enlace ? (
            <a href={enlace} target="_blank" rel="noopener noreferrer" className={botonExito} onClick={alCerrar}>
              Enviar por WhatsApp
            </a>
          ) : (
            <span className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-500">Falta el celular</span>
          )}
        </>
      }
    >
      {children}
      <label className="block text-sm font-medium text-slate-700">
        Celular
        <input
          value={numero}
          onChange={(e) => setCelular({ base: telefono, valor: e.target.value })}
          inputMode="tel"
          placeholder="Ej: 3001234567"
          className={`${campo} mt-1`}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Mensaje
        <textarea
          value={mensaje}
          onChange={(e) => setEditado({ base: texto, texto: e.target.value })}
          rows={10}
          className={`${campo} mt-1 font-mono text-xs`}
        />
      </label>
    </Dialogo>
  );
}

/** Registro de una cartera nueva: cliente (existente o nuevo), producto, valor y fecha. */
export function FormularioNuevaCartera({
  clientes,
  saldos,
  hoy,
}: {
  clientes: ClienteAndres[];
  saldos: Record<string, number>;
  hoy: string;
}) {
  const router = useRouter();
  const [cliente, setCliente] = useState<ClienteAndres | null>(null);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [documento, setDocumento] = useState("");
  const [producto, setProducto] = useState("");
  const [valor, setValor] = useState(0);
  const [fechaCartera, setFechaCartera] = useState(hoy);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string>();
  const [creada, setCreada] = useState<{ id: string; texto: string; telefono: string | null } | null>(null);
  const [guardando, iniciar] = useTransition();

  const sugerencias = useMemo(() => {
    const t = normalizar(nombre);
    if (cliente || t.length < 2) return [];
    return clientes
      .filter((c) => normalizar(`${c.nombre} ${c.telefono ?? ""} ${c.documento ?? ""}`).includes(t))
      .slice(0, 8);
  }, [nombre, clientes, cliente]);

  function elegir(c: ClienteAndres) {
    setCliente(c);
    setNombre(c.nombre);
    setTelefono(c.telefono ?? "");
    setDocumento(c.documento ?? "");
  }

  function limpiarCliente() {
    setCliente(null);
    setNombre("");
    setTelefono("");
    setDocumento("");
  }

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    iniciar(async () => {
      const r = await crearCartera({
        clienteId: cliente?.id ?? null,
        nombre,
        telefono,
        documento,
        producto,
        valor,
        fecha: fechaCartera,
        nota,
      });
      if (r.error || !r.id) return setError(r.error ?? "No se pudo guardar.");
      const datosCliente = { id: cliente?.id ?? "", nombre: nombre.trim(), telefono: telefono.trim() || null, documento: null };
      setCreada({
        id: r.id,
        telefono: datosCliente.telefono,
        texto: mensajeNuevaCartera(
          { fecha: fechaCartera, producto: producto.trim(), valor, cliente: datosCliente },
          cliente ? (saldos[cliente.id] ?? 0) : 0,
        ),
      });
      limpiarCliente();
      setProducto("");
      setValor(0);
      setFechaCartera(hoy);
      setNota("");
      router.refresh();
    });
  }

  return (
    <form onSubmit={guardar} className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <h2 className="font-semibold text-slate-900">Nueva cartera</h2>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="relative">
          <label className={etiqueta}>
            Cliente
            <input
              value={nombre}
              onChange={(e) => {
                setNombre(e.target.value);
                if (cliente) setCliente(null);
              }}
              placeholder="Buscar o escribir nombre nuevo"
              autoComplete="off"
              required
              className={`${campo} mt-1`}
            />
          </label>
          {cliente ? (
            <p className="mt-1 text-xs text-green-700">
              Cliente registrado
              {saldos[cliente.id] > 0 && ` · ya debe ${pesos(saldos[cliente.id])}`} ·{" "}
              <button type="button" onClick={limpiarCliente} className="text-blue-700 hover:underline">
                cambiar
              </button>
            </p>
          ) : (
            nombre.trim().length >= 2 && sugerencias.length === 0 && <p className="mt-1 text-xs text-blue-700">Se creará como cliente nuevo</p>
          )}
          {sugerencias.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-slate-200">
              {sugerencias.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => elegir(c)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-900">{c.nombre}</span>
                    <span className="text-xs text-slate-500">{c.telefono}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className={etiqueta}>
          Celular (WhatsApp)
          <input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" className={`${campo} mt-1`} />
        </label>
        <label className={etiqueta}>
          Cédula (opcional)
          <input
            value={documento}
            onChange={(e) => setDocumento(e.target.value)}
            disabled={cliente !== null}
            className={`${campo} mt-1 disabled:bg-slate-100`}
          />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <label className={`${etiqueta} sm:col-span-2`}>
          Producto vendido
          <input value={producto} onChange={(e) => setProducto(e.target.value)} required className={`${campo} mt-1`} />
        </label>
        <label className={etiqueta}>
          Valor
          <input
            value={conMiles(valor)}
            onChange={(e) => setValor(soloEntero(e.target.value))}
            inputMode="numeric"
            required
            className={`${campo} mt-1 text-right tabular-nums`}
          />
        </label>
        <label className={etiqueta}>
          Fecha
          <input type="date" value={fechaCartera} max={hoy} onChange={(e) => setFechaCartera(e.target.value)} className={`${campo} mt-1`} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (opcional)" className={`${campo} flex-1`} />
        <button disabled={guardando || valor <= 0} className={botonPrimario}>
          {guardando ? "Guardando..." : "Registrar cartera"}
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}

      <DialogoWhatsapp
        abierto={creada !== null}
        titulo="Cartera registrada"
        texto={creada?.texto ?? ""}
        telefono={creada?.telefono ?? null}
        alCerrar={() => setCreada(null)}
      >
        <p>¿Le envía el mensaje al cliente?</p>
      </DialogoWhatsapp>
    </form>
  );
}

/** Abono a una cartera; al guardar ofrece enviar el estado de cuenta por WhatsApp. */
export function FormularioAbono({ cartera, otrosSaldos, hoy }: { cartera: CarteraAndres; otrosSaldos: number; hoy: string }) {
  const router = useRouter();
  const [valor, setValor] = useState(0);
  const [fechaAbono, setFechaAbono] = useState(hoy);
  const [forma, setForma] = useState("efectivo");
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string>();
  const [enviado, setEnviado] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    iniciar(async () => {
      const r = await abonarCartera(cartera.id, valor, fechaAbono, forma, nota);
      if (r.error) return setError(r.error);
      const abono = { id: "nuevo", fecha: fechaAbono, valor, forma_pago: forma, nota: nota || null };
      const abonado = cartera.abonado + valor;
      setEnviado(
        mensajeEstadoCuenta(
          { ...cartera, abonos: [...cartera.abonos, abono], abonado, saldo: cartera.valor - abonado },
          otrosSaldos,
          abono,
        ),
      );
      setValor(0);
      setNota("");
      setFechaAbono(hoy);
      router.refresh();
    });
  }

  return (
    <form onSubmit={guardar} className="space-y-3 rounded-2xl bg-white p-5 ring-1 ring-slate-200">
      <h2 className="font-semibold text-slate-900">Registrar abono</h2>
      {cartera.saldo <= 0 ? (
        <p className="text-sm text-green-700">Esta cartera ya está pagada.</p>
      ) : (
        <>
          <div className="flex gap-2">
            <input
              value={conMiles(valor)}
              onChange={(e) => setValor(soloEntero(e.target.value))}
              inputMode="numeric"
              placeholder="Valor del abono"
              className={`${campo} text-right text-lg tabular-nums`}
            />
            <button type="button" className={botonSecundario} onClick={() => setValor(cartera.saldo)}>
              Todo
            </button>
          </div>
          {valor > cartera.saldo && <p className="text-sm text-red-600">El abono no puede superar el saldo ({pesos(cartera.saldo)}).</p>}
          <div className="flex gap-2">
            {FORMAS_PAGO.map((f) => (
              <button
                key={f.valor}
                type="button"
                onClick={() => setForma(f.valor)}
                className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-semibold ${
                  forma === f.valor ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
                }`}
              >
                {f.texto}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input type="date" value={fechaAbono} max={hoy} onChange={(e) => setFechaAbono(e.target.value)} className={campo} />
            <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (opcional)" className={campo} />
          </div>
          <button disabled={guardando || valor <= 0 || valor > cartera.saldo} className={`${botonExito} w-full`}>
            {guardando ? "Guardando..." : `Abonar ${pesos(valor)}`}
          </button>
          {error && <p className="text-sm text-red-700">{error}</p>}
        </>
      )}

      <DialogoWhatsapp
        abierto={enviado !== null}
        titulo="Abono registrado"
        texto={enviado ?? ""}
        telefono={cartera.cliente.telefono}
        alCerrar={() => setEnviado(null)}
      >
        <p>¿Le envía el comprobante con el historial al cliente?</p>
      </DialogoWhatsapp>
    </form>
  );
}

/** Enviar el estado de cuenta en cualquier momento. */
export function BotonEstadoCuenta({ cartera, otrosSaldos }: { cartera: CarteraAndres; otrosSaldos: number }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={botonExito}>
        Enviar estado de cuenta por WhatsApp
      </button>
      <DialogoWhatsapp
        abierto={abierto}
        titulo="Estado de cuenta"
        texto={mensajeEstadoCuenta(cartera, otrosSaldos)}
        telefono={cartera.cliente.telefono}
        alCerrar={() => setAbierto(false)}
      />
    </>
  );
}

export function BotonBorrarAbono({ abonoId, carteraId, valor }: { abonoId: string; carteraId: string; valor: number }) {
  const [borrando, iniciar] = useTransition();
  return (
    <button
      type="button"
      disabled={borrando}
      onClick={() => {
        if (!confirm(`¿Borrar el abono de ${pesos(valor)}? El saldo vuelve a subir.`)) return;
        iniciar(async () => {
          const r = await borrarAbono(abonoId, carteraId);
          if (r.error) alert(r.error);
        });
      }}
      className="text-xs text-red-600 hover:underline disabled:opacity-60"
    >
      {borrando ? "..." : "Borrar"}
    </button>
  );
}

export function BotonBorrarCartera({ carteraId, abonos }: { carteraId: string; abonos: number }) {
  const router = useRouter();
  const [borrando, iniciar] = useTransition();
  return (
    <button
      type="button"
      disabled={borrando}
      onClick={() => {
        const aviso = abonos > 0 ? ` También se borran sus ${abonos} abono(s).` : "";
        if (!confirm(`¿Borrar esta cartera? No se puede deshacer.${aviso}`)) return;
        iniciar(async () => {
          const r = await borrarCartera(carteraId);
          if (r.error) return alert(r.error);
          router.push("/cartera-andres");
        });
      }}
      className="text-sm text-red-600 hover:underline disabled:opacity-60"
    >
      {borrando ? "Borrando..." : "Borrar cartera"}
    </button>
  );
}

/** Corregir nombre, celular o cédula del cliente. */
export function EditarCliente({ cliente }: { cliente: ClienteAndres }) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState(cliente.nombre);
  const [telefono, setTelefono] = useState(cliente.telefono ?? "");
  const [documento, setDocumento] = useState(cliente.documento ?? "");
  const [error, setError] = useState<string>();
  const [guardando, iniciar] = useTransition();

  function abrir() {
    setNombre(cliente.nombre);
    setTelefono(cliente.telefono ?? "");
    setDocumento(cliente.documento ?? "");
    setError(undefined);
    setAbierto(true);
  }

  return (
    <>
      <button type="button" onClick={abrir} className="text-sm font-medium text-blue-700 hover:underline">
        Editar cliente
      </button>
      <Dialogo
        abierto={abierto}
        titulo="Editar cliente"
        alCerrar={() => setAbierto(false)}
        acciones={
          <>
            <button type="button" className={botonSecundario} onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className={botonPrimario}
              disabled={guardando}
              onClick={() =>
                iniciar(async () => {
                  const r = await actualizarCliente(cliente.id, nombre, telefono, documento);
                  if (r.error) setError(r.error);
                  else setAbierto(false);
                })
              }
            >
              {guardando ? "Guardando..." : "Guardar"}
            </button>
          </>
        }
      >
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre" className={campo} />
        <input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Celular" inputMode="tel" className={campo} />
        <input value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Cédula" className={campo} />
        {error && <p className="text-red-700">{error}</p>}
      </Dialogo>
    </>
  );
}
