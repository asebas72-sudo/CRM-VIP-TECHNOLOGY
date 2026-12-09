"use server";

import { revalidatePath } from "next/cache";
import { sesionActual } from "@/lib/empresa";
import { crearClienteServidor } from "@/lib/supabase/server";

export type Resultado = { ok?: boolean; error?: string; id?: string; saldo?: number };

const FALTA_MIGRACION = "Falta ejecutar la migración 0027_cartera_andres.sql en Supabase.";

async function exigirSuperadmin(): Promise<string | null> {
  const { perfil } = await sesionActual();
  return perfil.acceso_total ? null : "Solo el superadmin puede manejar la Cartera Andrés.";
}

function mensaje(error: { code?: string; message: string }): string {
  return error.code === "PGRST202" || error.code === "42P01" || error.code === "PGRST205" ? FALTA_MIGRACION : error.message;
}

const fechaValida = (f: string) => (/^\d{4}-\d{2}-\d{2}$/.test(f) ? f : null);

export type DatosCartera = {
  clienteId: string | null;
  nombre: string;
  telefono: string;
  documento: string;
  producto: string;
  valor: number;
  fecha: string;
  nota: string;
};

/** Crea la cartera; si el cliente es nuevo, lo crea también. */
export async function crearCartera(d: DatosCartera): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  if (!d.producto.trim()) return { error: "Escriba qué se vendió." };
  if (!(d.valor > 0)) return { error: "Escriba el valor." };

  const supabase = await crearClienteServidor();
  let clienteId = d.clienteId;
  if (clienteId) {
    // Se actualiza el teléfono si se cambió al crear la cartera
    if (d.telefono.trim()) {
      await supabase.from("cartera_andres_clientes").update({ telefono: d.telefono.trim() }).eq("id", clienteId);
    }
  } else {
    if (!d.nombre.trim()) return { error: "Escriba el nombre del cliente." };
    const { data, error } = await supabase
      .from("cartera_andres_clientes")
      .insert({ nombre: d.nombre.trim(), telefono: d.telefono.trim() || null, documento: d.documento.trim() || null })
      .select("id")
      .single();
    if (error) return { error: mensaje(error) };
    clienteId = data.id;
  }

  const { data, error } = await supabase
    .from("cartera_andres")
    .insert({
      cliente_id: clienteId,
      producto: d.producto.trim(),
      valor: Math.round(d.valor),
      fecha: fechaValida(d.fecha) ?? undefined,
      nota: d.nota.trim() || null,
    })
    .select("id")
    .single();
  if (error) return { error: mensaje(error) };
  revalidatePath("/cartera-andres");
  return { ok: true, id: data.id };
}

export async function abonarCartera(carteraId: string, valor: number, fecha: string, forma: string, nota: string): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  if (!(valor > 0)) return { error: "Escriba el valor del abono." };
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.rpc("abonar_cartera_andres", {
    p_cartera: carteraId,
    p_valor: Math.round(valor),
    p_fecha: fechaValida(fecha),
    p_forma: forma,
    p_nota: nota,
  });
  if (error) return { error: mensaje(error) };
  revalidatePath("/cartera-andres");
  revalidatePath(`/cartera-andres/${carteraId}`);
  return { ok: true, saldo: Number(data) };
}

export async function borrarAbono(abonoId: string, carteraId: string): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.from("cartera_andres_abonos").delete().eq("id", abonoId);
  if (error) return { error: mensaje(error) };
  revalidatePath("/cartera-andres");
  revalidatePath(`/cartera-andres/${carteraId}`);
  return { ok: true };
}

/** Borra la cartera con sus abonos (para corregir un registro equivocado). */
export async function borrarCartera(carteraId: string): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.from("cartera_andres").delete().eq("id", carteraId);
  if (error) return { error: mensaje(error) };
  revalidatePath("/cartera-andres");
  return { ok: true };
}

export async function actualizarCliente(clienteId: string, nombre: string, telefono: string, documento: string): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  if (!nombre.trim()) return { error: "El nombre es obligatorio." };
  const supabase = await crearClienteServidor();
  const { error } = await supabase
    .from("cartera_andres_clientes")
    .update({ nombre: nombre.trim(), telefono: telefono.trim() || null, documento: documento.trim() || null })
    .eq("id", clienteId);
  if (error) return { error: mensaje(error) };
  revalidatePath("/cartera-andres", "layout");
  return { ok: true };
}
