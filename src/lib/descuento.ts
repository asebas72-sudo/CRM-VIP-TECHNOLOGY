/**
 * Reparte un descuento en pesos completos entre las líneas, según su valor.
 * La última línea recibe lo que falte, para que la suma sea exacta.
 */
export function repartirDescuento(totales: number[], descuento: number): number[] {
  let resto = descuento;
  let base = totales.reduce((s, t) => s + Math.max(0, t), 0);
  return totales.map((t) => {
    if (t <= 0 || base <= 0) return 0;
    const parte = Math.min(t, Math.round((resto * t) / base));
    resto -= parte;
    base -= t;
    return parte;
  });
}
