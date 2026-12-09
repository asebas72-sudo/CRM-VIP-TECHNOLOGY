import "server-only";
import type { AbonoAndres, CarteraAndres, ClienteAndres } from "@/lib/cartera-andres";
import { crearClienteServidor } from "@/lib/supabase/server";

type Fila = {
  id: string;
  fecha: string;
  producto: string;
  valor: number;
  nota: string | null;
  cartera_andres_clientes: ClienteAndres;
  cartera_andres_abonos: AbonoAndres[];
};

/** Todas las carteras con su cliente, abonos y saldo; error si falta la migración. */
export async function cargarCarteras(): Promise<{ carteras: CarteraAndres[]; clientes: ClienteAndres[]; error?: string }> {
  const supabase = await crearClienteServidor();
  const [carterasRes, clientesRes] = await Promise.all([
    supabase
      .from("cartera_andres")
      .select(
        "id, fecha, producto, valor, nota, cartera_andres_clientes (id, nombre, telefono, documento), cartera_andres_abonos (id, fecha, valor, forma_pago, nota)",
      )
      .order("fecha", { ascending: false })
      .order("creado_en", { ascending: false })
      .limit(5000),
    supabase.from("cartera_andres_clientes").select("id, nombre, telefono, documento").order("nombre").limit(5000),
  ]);
  const error = carterasRes.error ?? clientesRes.error;
  if (error) return { carteras: [], clientes: [], error: error.message };

  const carteras = ((carterasRes.data ?? []) as unknown as Fila[]).map((f) => {
    const abonos = f.cartera_andres_abonos.map((a) => ({ ...a, valor: Number(a.valor) }));
    const abonado = abonos.reduce((s, a) => s + a.valor, 0);
    return {
      id: f.id,
      fecha: f.fecha,
      producto: f.producto,
      valor: Number(f.valor),
      nota: f.nota,
      cliente: f.cartera_andres_clientes,
      abonos: abonos.sort((a, b) => b.fecha.localeCompare(a.fecha)),
      abonado,
      saldo: Number(f.valor) - abonado,
    };
  });
  return { carteras, clientes: (clientesRes.data ?? []) as ClienteAndres[] };
}

/** Saldo pendiente por cliente (para avisar en WhatsApp si tiene otras cuentas). */
export function saldosPorCliente(carteras: CarteraAndres[]): Record<string, number> {
  const saldos: Record<string, number> = {};
  for (const c of carteras) saldos[c.cliente.id] = (saldos[c.cliente.id] ?? 0) + c.saldo;
  return saldos;
}
