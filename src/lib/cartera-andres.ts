/**
 * Cartera Andrés: tipos y mensajes de WhatsApp. Sin dependencias del
 * servidor: lo usan también los formularios del navegador.
 */
import { fecha, pesos } from "./formato";

export type ClienteAndres = { id: string; nombre: string; telefono: string | null; documento: string | null };

export type AbonoAndres = { id: string; fecha: string; valor: number; forma_pago: string; nota: string | null };

export type CarteraAndres = {
  id: string;
  fecha: string;
  producto: string;
  valor: number;
  nota: string | null;
  cliente: ClienteAndres;
  abonos: AbonoAndres[];
  abonado: number;
  saldo: number;
};

export const FORMAS_PAGO: { valor: string; texto: string }[] = [
  { valor: "efectivo", texto: "Efectivo" },
  { valor: "transferencia", texto: "Transferencia" },
  { valor: "tarjeta", texto: "Tarjeta" },
];

const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? nombre;

/** Saldo de las demás cuentas del cliente, para mencionarlo si tiene más de una. */
function otrasCuentas(otrosSaldos: number): string[] {
  return otrosSaldos > 0 ? ["", `Saldo de tus otras cuentas: ${pesos(otrosSaldos)}`] : [];
}

/** Mensaje al registrar una cartera nueva. */
export function mensajeNuevaCartera(c: Pick<CarteraAndres, "fecha" | "producto" | "valor" | "cliente">, otrosSaldos = 0): string {
  return [
    `Hola ${primerNombre(c.cliente.nombre)}, te comparto el registro de tu compra:`,
    "",
    `Producto: ${c.producto}`,
    `Fecha: ${fecha(c.fecha)}`,
    `Valor: ${pesos(c.valor)}`,
    `Saldo pendiente: ${pesos(c.valor)}`,
    ...otrasCuentas(otrosSaldos),
    "",
    "Cada abono que hagas te lo confirmo por este medio. Gracias por tu confianza.",
    "Andrés Alvarez",
  ].join("\n");
}

/** Estado de cuenta con el historial de abonos (se usa al abonar y cuando se quiera enviar). */
export function mensajeEstadoCuenta(c: CarteraAndres, otrosSaldos = 0, abonoNuevo?: AbonoAndres): string {
  const historial = [...c.abonos]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((a) => `- ${fecha(a.fecha)}: ${pesos(a.valor)}`);
  return [
    abonoNuevo
      ? `Hola ${primerNombre(c.cliente.nombre)}, recibí tu abono de ${pesos(abonoNuevo.valor)} el ${fecha(abonoNuevo.fecha)}. Muchas gracias.`
      : `Hola ${primerNombre(c.cliente.nombre)}, te comparto el estado de tu cuenta:`,
    "",
    `Producto: ${c.producto} (${fecha(c.fecha)})`,
    `Valor total: ${pesos(c.valor)}`,
    `Total abonado: ${pesos(c.abonado)}`,
    c.saldo > 0 ? `Saldo pendiente: ${pesos(c.saldo)}` : "Tu cuenta quedó totalmente pagada.",
    ...(historial.length ? ["", "Historial de abonos:", ...historial] : []),
    ...otrasCuentas(otrosSaldos),
    "",
    "Andrés Alvarez",
  ].join("\n");
}
