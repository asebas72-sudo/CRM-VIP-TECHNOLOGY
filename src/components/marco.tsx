"use client";

import { Menu, PanelLeftClose, Pin } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

/**
 * Estructura de la aplicación según la pantalla:
 * - "/" (¿Qué vas a hacer?): solo el contenido, sin menú ni barra.
 * - Reparaciones: menú lateral sin la barra de empresa (cada formulario
 *   y listado maneja su propia empresa).
 * - Ventas: menú lateral y barra superior con la empresa activa.
 *
 * En computador el menú lateral se esconde para aprovechar la pantalla:
 * queda una franja a la izquierda y aparece al pasar el mouse. En tablets
 * o pantallas táctiles se abre tocando la pestaña ☰ y se cierra tocando
 * afuera. Con el botón "Fijar menú" se queda abierto. En celular se ve arriba, como antes.
 */
export function Marco({ menu, barra, children }: { menu: ReactNode; barra: ReactNode; children: ReactNode }) {
  const ruta = usePathname();
  const [fijo, setFijo] = useState(false);
  const [conMouse, setConMouse] = useState(false); // el mouse está encima
  const [tocado, setTocado] = useState(false); // se abrió tocando la pestaña
  const visible = conMouse || tocado;

  if (ruta === "/") {
    return <main className="min-h-screen bg-slate-100 p-4 md:p-8">{children}</main>;
  }

  const botonFijar = (
    <button
      type="button"
      onClick={() => {
        setFijo(!fijo);
        setTocado(false);
        setConMouse(false);
      }}
      title={fijo ? "Ocultar el menú automáticamente" : "Dejar el menú siempre visible"}
      className="hidden w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-slate-400 hover:bg-slate-800 hover:text-white md:flex"
    >
      {fijo ? <PanelLeftClose className="size-4" aria-hidden /> : <Pin className="size-4" aria-hidden />}
      {fijo ? "Ocultar menú" : "Fijar menú"}
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 md:flex-row print:block print:bg-white">
      {fijo ? (
        <div className="barra-menu flex flex-col bg-slate-900 md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-x-hidden md:overflow-y-auto print:hidden [&>aside]:flex-1">
          {menu}
          <div className="px-4 pb-4">{botonFijar}</div>
        </div>
      ) : (
        <>
          {/* Celular: menú arriba como siempre */}
          <div className="md:hidden print:hidden">{menu}</div>
          {/* Computador: franja a la izquierda; el menú se desliza encima del contenido al pasar el mouse */}
          {tocado && (
            <div className="fixed inset-0 z-30 hidden bg-slate-900/40 md:block print:hidden" onClick={() => setTocado(false)} aria-hidden />
          )}
          {/* Se abre con el mouse encima, con Tab del teclado o tocando la pestaña. Se mira pointerType
              porque en pantallas táctiles no hay "hover" o se queda pegado después de tocar */}
          <div
            className={`fixed inset-y-0 left-0 z-40 hidden w-60 transition-transform duration-200 ease-out has-[:focus-visible]:translate-x-0 md:block print:hidden ${
              visible ? "translate-x-0" : "-translate-x-[calc(100%-10px)]"
            }`}
            onPointerEnter={(e) => e.pointerType === "mouse" && setConMouse(true)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setConMouse(false)}
          >
            <div
              className="barra-menu flex h-full flex-col overflow-x-hidden overflow-y-auto bg-slate-900 shadow-2xl [&>aside]:flex-1"
              onClick={(e) => {
                // Al escoger una opción se cierra para dejar ver la página
                if ((e.target as HTMLElement).closest("a")) setTocado(false);
              }}
            >
              {menu}
              <div className="px-4 pb-4">{botonFijar}</div>
            </div>
            {/* Franja y pestaña visibles cuando está escondido; la pestaña cabe en el margen y no tapa el contenido */}
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setTocado(true)}
              aria-label="Abrir menú"
              aria-expanded={visible}
              className={`absolute inset-y-0 right-0 w-[10px] bg-slate-900 transition-opacity ${visible ? "pointer-events-none opacity-0" : ""}`}
            >
              <span className="absolute top-1/2 left-0 flex h-20 w-9 -translate-y-1/2 items-center justify-center rounded-r-xl bg-slate-900 text-white shadow-md">
                <Menu className="size-5" aria-hidden />
              </span>
            </button>
          </div>
        </>
      )}
      <div className="min-w-0 flex-1 md:pl-[10px] print:pl-0">
        {/* Reparaciones e Informes manejan varias empresas a la vez: sin barra de empresa */}
        {!ruta.startsWith("/servicio") && !ruta.startsWith("/informes") && barra}
        <main className="p-4 md:p-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}
