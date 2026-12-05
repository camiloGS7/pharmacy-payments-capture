/** Ayudas de fiados y faltantes que no dependen de React. */

import { diaMes, pesos } from "./format.js";

export const MEDIOS_ABONO = [
  { valor: "efectivo", etiqueta: "Efectivo" },
  { valor: "transferencia", etiqueta: "Transferencia" },
];
export const NOMBRE_MEDIO = { efectivo: "Efectivo", transferencia: "Transferencia" };

/** "  María   Pérez " -> "maria perez" (igual que claveTexto en el servidor). */
export function clave(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** "3001234567" -> "300 123 4567" */
export function telefonoBonito(t) {
  if (!t) return "";
  return t.length === 10 ? `${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6)}` : t;
}

/** "2026-10-21" -> "21 oct"; si es de otro año, "21 oct 2025". */
export function fechaBreve(iso, hoy) {
  if (!iso) return "";
  return iso.slice(0, 4) === (hoy || "").slice(0, 4) ? diaMes(iso) : `${diaMes(iso)} ${iso.slice(0, 4)}`;
}

/** 0 -> "hoy"; 1 -> "ayer"; 12 -> "hace 12 días" */
export function haceDias(n) {
  if (n === null || n === undefined) return "";
  if (n <= 0) return "hoy";
  if (n === 1) return "ayer";
  return `hace ${n} días`;
}

/**
 * Enlace que abre WhatsApp con el mensaje ya escrito. Con un celular
 * colombiano (10 digitos que empiezan por 3) abre el chat de esa persona; sin
 * celular, WhatsApp deja escoger a quien mandarlo.
 */
export function enlaceWhatsApp(texto, telefono) {
  const destino = telefono && /^3\d{9}$/.test(telefono) ? `57${telefono}` : "";
  return `https://wa.me/${destino}?text=${encodeURIComponent(texto)}`;
}

/** El recordatorio de saldo: corto, amable y sin regaños. */
export function mensajeRecordatorio(deudor) {
  const nombre = deudor.nombre.trim().split(/\s+/)[0];
  return (
    `Hola ${nombre}, le escribimos de Farmacia Glosar. ` +
    `Le recordamos que tiene un saldo pendiente de ${pesos(deudor.saldo).replace(" ", " ")}. ` +
    "Cuando pueda pasar a abonar se lo agradecemos. ¡Feliz día!"
  );
}

/** La lista de faltantes como texto, para copiarla o mandarla por WhatsApp. */
export function textoFaltantes(pendientes) {
  const renglones = pendientes.map((f) => `• ${f.producto}${f.cantidad ? ` — ${f.cantidad}` : ""}`);
  return ["Pedido Farmacia Glosar", ...renglones].join("\n");
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Sin permiso de portapapeles (http o navegador viejo): el metodo antiguo.
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
