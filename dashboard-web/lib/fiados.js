/**
 * Fiados: a quien se le fio, cuanto debe y que ha abonado.
 *
 * Arriba van las reglas de negocio como funciones puras (validar, calcular el
 * saldo, decidir si una deuda esta atrasada): no tocan la base y se prueban
 * con `npm test`. Abajo, las consultas que usan las rutas y el PDF.
 *
 * El saldo de una persona nunca se guarda: es la suma de sus fiados menos la
 * de sus abonos, sin contar los movimientos anulados.
 */

const { diasEntre, esFecha, sumarDias } = require("./fechas");

const MEDIOS = ["efectivo", "transferencia"];
const MONTO_MAXIMO = 100000000;
// Despues de cuantos dias sin abonar una deuda se resalta como atrasada.
const DIAS_ATRASO = 30;
// Hasta cuanto tiempo atras se puede anotar un fiado viejo (pasar el cuaderno).
const MAX_DIAS_ATRAS = 365 * 3;

const MAX_NOMBRE = 60;
const MAX_PRODUCTOS = 300;
const MAX_NOTA = 200;

/* ------------------------------------------------------------------ *
 * Reglas puras
 * ------------------------------------------------------------------ */

/** "  María   Pérez " -> "maria perez". Dos nombres con la misma clave son la misma persona. */
function claveTexto(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const limpiar = (valor) => (typeof valor === "string" ? valor.replace(/\s+/g, " ").trim() : "");

/**
 * Deja solo los digitos de un telefono. Acepta "300 123 4567", "+57 300..." y
 * fijos de 7 digitos. Devuelve null si viene vacio y undefined si no sirve.
 */
function limpiarTelefono(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string" && typeof valor !== "number") return undefined;
  let digitos = String(valor).replace(/\D/g, "");
  if (!digitos) return null;
  if (digitos.length === 12 && digitos.startsWith("57")) digitos = digitos.slice(2);
  return digitos.length >= 7 && digitos.length <= 10 ? digitos : undefined;
}

function textoOpcional(valor, maximo, nombre, errores) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== "string") {
    errores.push(`${nombre} debe ser texto.`);
    return null;
  }
  const limpio = limpiar(valor);
  if (limpio.length > maximo) {
    errores.push(`${nombre} es muy largo (máximo ${maximo} letras).`);
    return null;
  }
  return limpio || null;
}

/** Valida los datos de una persona: { nombre, telefono, notas }. */
function validarDeudor(cuerpo) {
  const errores = [];
  const c = cuerpo && typeof cuerpo === "object" ? cuerpo : {};

  const nombre = limpiar(c.nombre);
  if (nombre.length < 2) errores.push("Escribe el nombre de la persona.");
  else if (nombre.length > MAX_NOMBRE) errores.push(`El nombre es muy largo (máximo ${MAX_NOMBRE} letras).`);

  const telefono = limpiarTelefono(c.telefono);
  if (telefono === undefined) errores.push("El celular debe tener 10 dígitos (o 7 si es un fijo).");

  const notas = textoOpcional(c.notas, MAX_NOTA, "La nota", errores);

  if (errores.length) return { ok: false, errores };
  return { ok: true, datos: { nombre, clave: claveTexto(nombre), telefono, notas } };
}

/**
 * Valida un fiado o un abono. No confia en el navegador.
 * Devuelve { ok, datos: { tipo, monto, fecha, productos, medio, nota } }.
 */
function validarMovimiento(cuerpo, hoy) {
  const errores = [];
  const c = cuerpo && typeof cuerpo === "object" ? cuerpo : {};

  const tipo = c.tipo;
  if (tipo !== "fiado" && tipo !== "abono") errores.push('tipo debe ser "fiado" o "abono".');

  if (!Number.isInteger(c.monto) || c.monto < 1 || c.monto > MONTO_MAXIMO) {
    errores.push("Escribe el monto en pesos, sin centavos.");
  }

  const fecha = c.fecha === undefined || c.fecha === null || c.fecha === "" ? hoy : c.fecha;
  if (!esFecha(fecha)) errores.push("La fecha no es válida.");
  else if (fecha > hoy) errores.push("La fecha no puede ser después de hoy.");
  else if (fecha < sumarDias(hoy, -MAX_DIAS_ATRAS)) errores.push("La fecha es demasiado antigua.");

  let productos = null;
  let medio = null;
  if (tipo === "fiado") {
    productos = limpiar(c.productos);
    if (!productos) errores.push("Escribe qué se llevó.");
    else if (productos.length > MAX_PRODUCTOS) errores.push(`La lista de productos es muy larga (máximo ${MAX_PRODUCTOS} letras).`);
  } else if (tipo === "abono") {
    medio = c.medio;
    if (!MEDIOS.includes(medio)) errores.push("Elige si el abono fue en efectivo o por transferencia.");
  }

  const nota = textoOpcional(c.nota, MAX_NOTA, "La nota", errores);

  if (errores.length) return { ok: false, errores };
  return { ok: true, datos: { tipo, monto: c.monto, fecha, productos: productos || null, medio, nota } };
}

/** Fiados menos abonos, sin los anulados. */
function saldoDe(movimientos) {
  return movimientos.reduce((saldo, m) => {
    if (m.anulado) return saldo;
    return saldo + (m.tipo === "fiado" ? m.monto : -m.monto);
  }, 0);
}

/**
 * Ordena los movimientos del mas viejo al mas nuevo y le pone a cada uno el
 * saldo que quedo despues de el (`saldoDespues`). Los anulados no mueven el
 * saldo y quedan con null.
 */
function conSaldos(movimientos) {
  const orden = [...movimientos].sort((a, b) =>
    a.fecha === b.fecha ? a.id - b.id : a.fecha < b.fecha ? -1 : 1
  );
  let saldo = 0;
  return orden.map((m) => {
    if (m.anulado) return { ...m, saldoDespues: null };
    saldo += m.tipo === "fiado" ? m.monto : -m.monto;
    return { ...m, saldoDespues: saldo };
  });
}

/**
 * Desde cuando debe una persona y cuantos dias lleva sin abonar.
 *
 * `desde` es la fecha del fiado mas viejo que todavia no esta cubierto (los
 * abonos se van comiendo primero los fiados mas viejos). Los dias sin abonar
 * se cuentan desde el ultimo abono o, si el ultimo abono es anterior a la
 * deuda actual, desde `desde`: quien pago todo en enero y fio ayer no esta
 * atrasado.
 */
function estadoDeuda({ saldo, desde, ultimoAbono }, hoy) {
  if (saldo <= 0 || !desde) return { diasSinAbonar: null, atrasado: false };
  const referencia = ultimoAbono && ultimoAbono > desde ? ultimoAbono : desde;
  const diasSinAbonar = Math.max(0, diasEntre(referencia, hoy) - 1);
  return { diasSinAbonar, atrasado: diasSinAbonar >= DIAS_ATRASO };
}

/* ------------------------------------------------------------------ *
 * Consultas
 * ------------------------------------------------------------------ */

function filaDeudor(f, hoy) {
  const totalFiado = f.total_fiado || 0;
  const totalAbonado = f.total_abonado || 0;
  const saldo = totalFiado - totalAbonado;
  const desde = saldo > 0 ? f.desde : null;
  const ultimoAbono = f.ultimo_abono || null;
  return {
    id: f.id,
    nombre: f.nombre,
    telefono: f.telefono,
    notas: f.notas,
    saldo,
    totalFiado,
    totalAbonado,
    desde,
    ultimoAbono,
    ultimoFiado: f.ultimo_fiado || null,
    movimientos: f.movimientos || 0,
    ...estadoDeuda({ saldo, desde, ultimoAbono }, hoy),
  };
}

/**
 * Todas las personas con sus totales, o una sola si se pasa `id`. Primero las
 * que deben (de mayor a menor deuda) y despues las que estan al dia.
 */
async function listarDeudores(db, hoy, { id = null } = {}) {
  const { rows } = await db.query(
    `WITH m AS (
       SELECT * FROM movimientos_fiado
        WHERE anulado_en IS NULL AND ($1::int IS NULL OR deudor_id = $1)
     ),
     tot AS (
       SELECT deudor_id,
              COALESCE(SUM(monto) FILTER (WHERE tipo = 'fiado'), 0)::bigint AS total_fiado,
              COALESCE(SUM(monto) FILTER (WHERE tipo = 'abono'), 0)::bigint AS total_abonado,
              MAX(fecha) FILTER (WHERE tipo = 'abono') AS ultimo_abono,
              MAX(fecha) FILTER (WHERE tipo = 'fiado') AS ultimo_fiado,
              COUNT(*)::int AS movimientos
         FROM m GROUP BY deudor_id
     ),
     -- El fiado mas viejo que los abonos todavia no alcanzan a cubrir.
     acum AS (
       SELECT deudor_id, fecha,
              SUM(monto) OVER (PARTITION BY deudor_id ORDER BY fecha, id) AS acumulado
         FROM m WHERE tipo = 'fiado'
     ),
     pend AS (
       SELECT a.deudor_id, MIN(a.fecha) AS desde
         FROM acum a JOIN tot t USING (deudor_id)
        WHERE a.acumulado > t.total_abonado
        GROUP BY a.deudor_id
     )
     SELECT d.id, d.nombre, d.telefono, d.notas,
            t.total_fiado, t.total_abonado, t.ultimo_abono, t.ultimo_fiado, t.movimientos,
            p.desde
       FROM deudores d
       LEFT JOIN tot  t ON t.deudor_id = d.id
       LEFT JOIN pend p ON p.deudor_id = d.id
      WHERE $1::int IS NULL OR d.id = $1
      ORDER BY (COALESCE(t.total_fiado, 0) - COALESCE(t.total_abonado, 0)) DESC, d.nombre`,
    [id]
  );
  return rows.map((f) => filaDeudor(f, hoy));
}

function totalesDe(deudores) {
  const deben = deudores.filter((d) => d.saldo > 0);
  const atrasadas = deben.filter((d) => d.atrasado);
  return {
    saldo: deben.reduce((t, d) => t + d.saldo, 0),
    personas: deben.length,
    atrasadas: atrasadas.length,
    saldoAtrasado: atrasadas.reduce((t, d) => t + d.saldo, 0),
  };
}

/** Lo que pide la pantalla de Fiados: totales y la lista completa de personas. */
async function resumenFiados(db, hoy) {
  const deudores = await listarDeudores(db, hoy);
  return { hoy, diasAtraso: DIAS_ATRASO, totales: totalesDe(deudores), deudores };
}

function filaMovimiento(f) {
  return {
    id: f.id,
    tipo: f.tipo,
    monto: f.monto,
    fecha: f.fecha,
    productos: f.productos,
    medio: f.medio,
    nota: f.nota,
    anulado: f.anulado_en !== null,
    anuladoEn: f.anulado_en,
    motivoAnulacion: f.motivo_anulacion,
    creadoEn: f.creado_en,
  };
}

/**
 * La ficha de una persona: sus datos, sus totales y todos sus movimientos del
 * mas reciente al mas viejo, cada uno con el saldo que dejo. null si no existe.
 */
async function fichaDeudor(db, id, hoy) {
  const [deudores, movimientos] = await Promise.all([
    listarDeudores(db, hoy, { id }),
    db.query(
      `SELECT id, tipo, monto, fecha, productos, medio, nota, anulado_en, motivo_anulacion, creado_en
         FROM movimientos_fiado WHERE deudor_id = $1`,
      [id]
    ),
  ]);
  if (!deudores.length) return null;
  return {
    hoy,
    diasAtraso: DIAS_ATRASO,
    deudor: deudores[0],
    movimientos: conSaldos(movimientos.rows.map(filaMovimiento)).reverse(),
  };
}

const FIADOS_VACIOS = { fiado: 0, fiados: 0, abonosEfectivo: 0, abonosTransferencia: 0, abonos: 0 };

/**
 * Lo que se fio y lo que se abono en un dia, para mostrarlo en el cierre de
 * caja. Si la tabla todavia no existe (codigo desplegado sin migrar) responde
 * ceros: el cierre no puede dejar de abrir por culpa de los fiados.
 */
async function fiadosDelDia(db, fecha) {
  try {
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(monto) FILTER (WHERE tipo = 'fiado'), 0)::bigint AS fiado,
              COUNT(*) FILTER (WHERE tipo = 'fiado')::int AS fiados,
              COALESCE(SUM(monto) FILTER (WHERE tipo = 'abono' AND medio = 'efectivo'), 0)::bigint AS abonos_efectivo,
              COALESCE(SUM(monto) FILTER (WHERE tipo = 'abono' AND medio = 'transferencia'), 0)::bigint AS abonos_transferencia,
              COUNT(*) FILTER (WHERE tipo = 'abono')::int AS abonos
         FROM movimientos_fiado
        WHERE fecha = $1 AND anulado_en IS NULL`,
      [fecha]
    );
    const f = rows[0];
    return {
      fiado: f.fiado,
      fiados: f.fiados,
      abonosEfectivo: f.abonos_efectivo,
      abonosTransferencia: f.abonos_transferencia,
      abonos: f.abonos,
    };
  } catch (error) {
    if (error.code === "42P01") return { ...FIADOS_VACIOS };
    throw error;
  }
}

module.exports = {
  MEDIOS,
  MONTO_MAXIMO,
  DIAS_ATRASO,
  claveTexto,
  limpiarTelefono,
  validarDeudor,
  validarMovimiento,
  saldoDe,
  conSaldos,
  estadoDeuda,
  totalesDe,
  listarDeudores,
  resumenFiados,
  fichaDeudor,
  fiadosDelDia,
};
