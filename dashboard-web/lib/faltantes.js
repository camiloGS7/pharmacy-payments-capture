/**
 * Faltantes: lo que se acabo o lo que un cliente pidio y no habia, para armar
 * el pedido. Cada renglon pasa por tres estados:
 *
 *   pendiente (hay que pedirlo) -> pedido (ya se encargo) -> recibido (llego)
 */

const { claveTexto } = require("./fiados");

const ESTADOS = ["pendiente", "pedido", "recibido"];
const MOTIVOS = ["agotado", "cliente"];
const MAX_PRODUCTO = 120;
const MAX_CANTIDAD = 40;
const MAX_NOTA = 200;
// Cuantos "ya llegaron" se muestran: sirven para volver a anotar algo rapido.
const MAX_RECIBIDOS = 30;

const limpiar = (valor) => (typeof valor === "string" ? valor.replace(/\s+/g, " ").trim() : "");

function opcional(valor, maximo, nombre, errores) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== "string") {
    errores.push(`${nombre} debe ser texto.`);
    return null;
  }
  const limpio = limpiar(valor);
  if (limpio.length > maximo) {
    errores.push(`${nombre} es muy larga (máximo ${maximo} letras).`);
    return null;
  }
  return limpio || null;
}

/** Valida { producto, cantidad, motivo, nota }. */
function validarFaltante(cuerpo) {
  const errores = [];
  const c = cuerpo && typeof cuerpo === "object" ? cuerpo : {};

  const producto = limpiar(c.producto);
  if (producto.length < 2) errores.push("Escribe qué producto falta.");
  else if (producto.length > MAX_PRODUCTO) errores.push(`El nombre del producto es muy largo (máximo ${MAX_PRODUCTO} letras).`);

  const cantidad = opcional(c.cantidad, MAX_CANTIDAD, "La cantidad", errores);
  const nota = opcional(c.nota, MAX_NOTA, "La nota", errores);

  const motivo = c.motivo === undefined || c.motivo === null ? "agotado" : c.motivo;
  if (!MOTIVOS.includes(motivo)) errores.push('motivo debe ser "agotado" o "cliente".');

  if (errores.length) return { ok: false, errores };
  return { ok: true, datos: { producto, clave: claveTexto(producto), cantidad, motivo, nota } };
}

function filaFaltante(f) {
  return {
    id: f.id,
    producto: f.producto,
    cantidad: f.cantidad,
    motivo: f.motivo,
    nota: f.nota,
    veces: f.veces,
    estado: f.estado,
    creadoEn: f.creado_en,
    actualizadoEn: f.actualizado_en,
    pedidoEn: f.pedido_en,
    recibidoEn: f.recibido_en,
  };
}

/**
 * La lista completa: todo lo pendiente (primero lo mas pedido), todo lo que
 * esta en camino y los ultimos que llegaron.
 */
async function listarFaltantes(db) {
  const [abiertos, recibidos] = await Promise.all([
    db.query(
      `SELECT * FROM faltantes WHERE estado IN ('pendiente', 'pedido')
        ORDER BY veces DESC, creado_en DESC, id DESC`
    ),
    db.query(
      `SELECT * FROM faltantes WHERE estado = 'recibido'
        ORDER BY recibido_en DESC NULLS LAST, id DESC LIMIT $1`,
      [MAX_RECIBIDOS]
    ),
  ]);
  const filas = abiertos.rows.map(filaFaltante);
  return {
    pendientes: filas.filter((f) => f.estado === "pendiente"),
    pedidos: filas
      .filter((f) => f.estado === "pedido")
      .sort((a, b) => new Date(b.pedidoEn || 0) - new Date(a.pedidoEn || 0)),
    recibidos: recibidos.rows.map(filaFaltante),
  };
}

module.exports = { ESTADOS, MOTIVOS, validarFaltante, filaFaltante, listarFaltantes };
