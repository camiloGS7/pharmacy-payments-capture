/**
 * Pruebas de las reglas de fiados y faltantes (las funciones puras; nada de
 * esto toca la base).
 *
 *     npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import fiados from "../lib/fiados.js";
import faltantes from "../lib/faltantes.js";

const HOY = "2026-11-10";

test("claveTexto: tildes, mayusculas y espacios no hacen otra persona", () => {
  assert.equal(fiados.claveTexto("  María   PÉREZ "), "maria perez");
  assert.equal(fiados.claveTexto("Maria Perez"), fiados.claveTexto("maría pérez"));
  assert.equal(fiados.claveTexto("Ñoño"), "nono");
});

test("limpiarTelefono: acepta formatos comunes y rechaza basura", () => {
  assert.equal(fiados.limpiarTelefono("300 123 4567"), "3001234567");
  assert.equal(fiados.limpiarTelefono("+57 300-123-4567"), "3001234567");
  assert.equal(fiados.limpiarTelefono("6012345"), "6012345");
  assert.equal(fiados.limpiarTelefono(""), null);
  assert.equal(fiados.limpiarTelefono(null), null);
  assert.equal(fiados.limpiarTelefono("123"), undefined);
  assert.equal(fiados.limpiarTelefono("30012345678901"), undefined);
});

test("validarDeudor: nombre obligatorio, telefono opcional", () => {
  const bien = fiados.validarDeudor({ nombre: "  Marta   Pérez ", telefono: "300 123 4567" });
  assert.equal(bien.ok, true);
  assert.deepEqual(bien.datos, { nombre: "Marta Pérez", clave: "marta perez", telefono: "3001234567", notas: null });

  assert.equal(fiados.validarDeudor({ nombre: "M" }).ok, false);
  assert.equal(fiados.validarDeudor({ nombre: "Marta", telefono: "12" }).ok, false);
  assert.equal(fiados.validarDeudor(null).ok, false);
});

test("validarMovimiento: un fiado necesita productos y monto entero", () => {
  const bien = fiados.validarMovimiento({ tipo: "fiado", monto: 35000, productos: " 2 acetaminofén,  1 suero " }, HOY);
  assert.equal(bien.ok, true);
  assert.deepEqual(bien.datos, {
    tipo: "fiado", monto: 35000, fecha: HOY, productos: "2 acetaminofén, 1 suero", medio: null, nota: null,
  });

  assert.equal(fiados.validarMovimiento({ tipo: "fiado", monto: 35000 }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ tipo: "fiado", monto: 0, productos: "x" }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ tipo: "fiado", monto: 10.5, productos: "x" }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ tipo: "fiado", monto: "100", productos: "x" }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ tipo: "regalo", monto: 100 }, HOY).ok, false);
});

test("validarMovimiento: un abono necesita medio y no lleva productos", () => {
  const bien = fiados.validarMovimiento({ tipo: "abono", monto: 20000, medio: "efectivo", productos: "ignorado" }, HOY);
  assert.equal(bien.ok, true);
  assert.equal(bien.datos.productos, null);
  assert.equal(bien.datos.medio, "efectivo");

  assert.equal(fiados.validarMovimiento({ tipo: "abono", monto: 20000 }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ tipo: "abono", monto: 20000, medio: "cheque" }, HOY).ok, false);
});

test("validarMovimiento: la fecha no puede ser futura ni inventada", () => {
  const base = { tipo: "abono", monto: 1000, medio: "efectivo" };
  assert.equal(fiados.validarMovimiento({ ...base, fecha: "2026-11-09" }, HOY).ok, true);
  assert.equal(fiados.validarMovimiento({ ...base, fecha: "2026-11-11" }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ ...base, fecha: "2026-02-31" }, HOY).ok, false);
  assert.equal(fiados.validarMovimiento({ ...base, fecha: "2019-01-01" }, HOY).ok, false);
});

test("conSaldos: ordena por fecha y los anulados no mueven el saldo", () => {
  const movimientos = [
    { id: 3, tipo: "abono", monto: 20000, fecha: "2026-10-20", anulado: false },
    { id: 1, tipo: "fiado", monto: 50000, fecha: "2026-10-01", anulado: false },
    { id: 2, tipo: "fiado", monto: 9999, fecha: "2026-10-05", anulado: true },
    { id: 4, tipo: "fiado", monto: 5000, fecha: "2026-10-20", anulado: false },
  ];
  const r = fiados.conSaldos(movimientos);
  assert.deepEqual(r.map((m) => m.id), [1, 2, 3, 4]);
  assert.deepEqual(r.map((m) => m.saldoDespues), [50000, null, 30000, 35000]);
  assert.equal(fiados.saldoDe(movimientos), 35000);
});

test("estadoDeuda: los dias se cuentan desde el ultimo abono o desde la deuda actual", () => {
  // Nunca abono: cuenta desde el fiado mas viejo pendiente.
  assert.deepEqual(
    fiados.estadoDeuda({ saldo: 1000, desde: "2026-10-01", ultimoAbono: null }, HOY),
    { diasSinAbonar: 40, atrasado: true }
  );
  // Abono hace poco: no esta atrasado aunque la deuda sea vieja.
  assert.deepEqual(
    fiados.estadoDeuda({ saldo: 1000, desde: "2026-08-01", ultimoAbono: "2026-11-01" }, HOY),
    { diasSinAbonar: 9, atrasado: false }
  );
  // Pago todo en enero y fio ayer: el abono viejo no lo vuelve atrasado.
  assert.deepEqual(
    fiados.estadoDeuda({ saldo: 1000, desde: "2026-11-09", ultimoAbono: "2026-01-15" }, HOY),
    { diasSinAbonar: 1, atrasado: false }
  );
  // Justo 30 dias ya cuenta como atrasado.
  assert.equal(fiados.estadoDeuda({ saldo: 1, desde: "2026-10-11", ultimoAbono: null }, HOY).atrasado, true);
  assert.equal(fiados.estadoDeuda({ saldo: 1, desde: "2026-10-12", ultimoAbono: null }, HOY).atrasado, false);
  // Al dia.
  assert.deepEqual(
    fiados.estadoDeuda({ saldo: 0, desde: null, ultimoAbono: "2026-11-01" }, HOY),
    { diasSinAbonar: null, atrasado: false }
  );
});

test("totalesDe: solo suman los que deben", () => {
  const t = fiados.totalesDe([
    { saldo: 50000, atrasado: true },
    { saldo: 20000, atrasado: false },
    { saldo: 0, atrasado: false },
  ]);
  assert.deepEqual(t, { saldo: 70000, personas: 2, atrasadas: 1, saldoAtrasado: 50000 });
});

test("validarFaltante: producto obligatorio, lo demas opcional", () => {
  const bien = faltantes.validarFaltante({ producto: "  Dolex   Gripa ", cantidad: "2 cajas" });
  assert.equal(bien.ok, true);
  assert.deepEqual(bien.datos, {
    producto: "Dolex Gripa", clave: "dolex gripa", cantidad: "2 cajas", motivo: "agotado", nota: null,
  });
  assert.equal(faltantes.validarFaltante({ producto: "x" }).ok, false);
  assert.equal(faltantes.validarFaltante({ producto: "Dolex", motivo: "robo" }).ok, false);
  assert.equal(faltantes.validarFaltante({ producto: "Dolex", cantidad: "x".repeat(41) }).ok, false);
});
