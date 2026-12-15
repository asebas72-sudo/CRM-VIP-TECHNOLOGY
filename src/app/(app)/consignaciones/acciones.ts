"use server";

import { revalidatePath } from "next/cache";
import { sesionActual } from "@/lib/empresa";
import { pesos } from "@/lib/formato";
import { crearClienteServidor } from "@/lib/supabase/server";

export type Resultado = { ok?: boolean; error?: string; aviso?: string };

const FALTA_MIGRACION = "Falta ejecutar la migración 0023_consignaciones.sql en Supabase.";

async function exigirSuperadmin(): Promise<string | null> {
  const { perfil } = await sesionActual();
  return perfil.acceso_total ? null : "Solo el superadmin puede manejar consignaciones.";
}

function refrescar() {
  revalidatePath("/consignaciones");
  revalidatePath("/productos");
  revalidatePath("/informes");
  revalidatePath("/compras");
}

function mensaje(error: { code?: string; message: string }): string {
  return error.code === "PGRST202" ? FALTA_MIGRACION : error.message;
}

export async function enviarConsignacion(
  origen: string,
  destino: string,
  items: { producto_id: string; cantidad: number; precio_acordado: number }[],
  nota: string,
): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  if (items.length === 0) return { error: "Agregue al menos un producto." };

  const supabase = await crearClienteServidor();
  const { error } = await supabase.rpc("enviar_consignacion", {
    p_origen: origen,
    p_destino: destino,
    p_items: items,
    p_nota: nota,
  });
  if (error) return { error: mensaje(error) };
  refrescar();
  return { ok: true };
}

export async function devolverConsignacion(itemId: string, cantidad: number): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.rpc("devolver_consignacion", { p_item: itemId, p_cantidad: cantidad });
  if (error) return { error: mensaje(error) };
  refrescar();
  return { ok: true };
}

export async function cambiarPrecioConsignacion(itemId: string, precio: number): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  if (!(precio > 0)) return { error: "Escriba el precio acordado." };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.rpc("cambiar_precio_consignacion", { p_item: itemId, p_precio: precio });
  if (error?.code === "PGRST202")
    return { error: "Falta ejecutar la migración 0026_cambiar_precio_consignacion.sql en Supabase." };
  if (error) return { error: error.message };
  refrescar();
  return { ok: true };
}

export async function registrarPagoConsignacion(_: Resultado, form: FormData): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  const valor = Number(String(form.get("valor") ?? "").replace(/\D/g, ""));
  if (!(valor > 0)) return { error: "Escriba el valor pagado." };

  const supabase = await crearClienteServidor();
  const { data, error } = await supabase.rpc("registrar_pago_consignacion", {
    p_origen: String(form.get("origen")),
    p_destino: String(form.get("destino")),
    p_fecha: String(form.get("fecha") ?? "") || null,
    p_valor: valor,
    p_forma: String(form.get("forma_pago") ?? "transferencia"),
    p_nota: String(form.get("nota") ?? ""),
  });
  if (error) return { error: mensaje(error) };
  refrescar();
  const r = data as { compra: string | null; total: number; a_favor: number } | null;
  const partes = ["Pago registrado."];
  if (r?.compra) partes.push(`Se creó la compra ${r.compra} por ${pesos(r.total)}.`);
  else if (r) partes.push("No se creó compra: el dinero disponible no alcanza para una unidad vendida pendiente.");
  if (r && Number(r.a_favor) > 0) partes.push(`Quedan ${pesos(r.a_favor)} a favor para la próxima compra.`);
  return { ok: true, aviso: partes.join(" ") };
}

export async function borrarPagoConsignacion(id: string): Promise<Resultado> {
  const noPermitido = await exigirSuperadmin();
  if (noPermitido) return { error: noPermitido };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.from("consignacion_pagos").delete().eq("id", id);
  if (error) return { error: mensaje(error) };
  refrescar();
  return { ok: true };
}
