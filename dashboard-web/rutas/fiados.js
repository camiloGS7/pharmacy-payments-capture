/**
 * Fiados.
 *
 * GET  /api/fiados                          Totales y todas las personas
 * GET  /api/fiados/pdf                      PDF de quien debe
 * GET  /api/fiados/deudores/:id             Ficha: datos, saldo y movimientos
 * PUT  /api/fiados/deudores/:id             Corrige nombre, celular o nota
 * GET  /api/fiados/deudores/:id/pdf         Estado de cuenta de la persona
 * POST /api/fiados/movimientos              Anota un fiado o un abono
 * POST /api/fiados/movimientos/:id/anular   Anula un movimiento (no lo borra)
 *
 * Todo lo que cambia el saldo de una persona bloquea primero su fila
 * (SELECT ... FOR UPDATE): si desde dos celulares se registran dos abonos a la
 * vez, el segundo espera y ve el saldo ya actualizado, asi nunca se abona mas
 * de lo que se debe.
 */

const express = require("express");

const { hoyBogota } = require("../lib/fechas");
const { claveTexto, fichaDeudor, resumenFiados, validarDeudor, validarMovimiento } = require("../lib/fiados");
const { ErrorHttp, enviarPdf, idDeRuta, ruta, validacion } = require("../lib/http");
const { pdfEstadoCuenta, pdfFiados } = require("../lib/pdf");

const noExiste = () => new ErrorHttp(404, "Esa persona no existe.", { codigo: "no-existe" });

/** "María Pérez" -> "maria-perez", para el nombre del archivo. */
const paraArchivo = (nombre) => claveTexto(nombre).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "persona";

async function saldoActual(cliente, deudorId) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(SUM(CASE WHEN tipo = 'fiado' THEN monto ELSE -monto END), 0)::bigint AS saldo
       FROM movimientos_fiado WHERE deudor_id = $1 AND anulado_en IS NULL`,
    [deudorId]
  );
  return rows[0].saldo;
}

module.exports = function rutasFiados(db, { enTransaccion }) {
  const router = express.Router();
  const json = express.json({ limit: "16kb" });

  router.get(
    "/api/fiados",
    ruta(async (_req, res) => {
      res.json(await resumenFiados(db, hoyBogota()));
    })
  );

  router.get(
    "/api/fiados/pdf",
    ruta(async (req, res) => {
      const hoy = hoyBogota();
      enviarPdf(req, res, pdfFiados(await resumenFiados(db, hoy)), `fiados_${hoy}.pdf`);
    })
  );

  router.get(
    "/api/fiados/deudores/:id",
    ruta(async (req, res) => {
      const ficha = await fichaDeudor(db, idDeRuta(req.params.id), hoyBogota());
      if (!ficha) throw noExiste();
      res.json(ficha);
    })
  );

  router.get(
    "/api/fiados/deudores/:id/pdf",
    ruta(async (req, res) => {
      const hoy = hoyBogota();
      const ficha = await fichaDeudor(db, idDeRuta(req.params.id), hoy);
      if (!ficha) throw noExiste();
      enviarPdf(req, res, pdfEstadoCuenta(ficha), `fiado_${paraArchivo(ficha.deudor.nombre)}_${hoy}.pdf`);
    })
  );

  router.put(
    "/api/fiados/deudores/:id",
    json,
    ruta(async (req, res) => {
      const id = idDeRuta(req.params.id);
      const v = validarDeudor(req.body);
      if (!v.ok) throw validacion(v.errores);
      const d = v.datos;

      const repetido = await db.query("SELECT 1 FROM deudores WHERE clave = $1 AND id <> $2", [d.clave, id]);
      if (repetido.rows.length) {
        throw new ErrorHttp(409, "Ya hay otra persona con ese nombre.", { codigo: "nombre-repetido" });
      }
      const { rowCount } = await db.query(
        `UPDATE deudores SET nombre = $2, clave = $3, telefono = $4, notas = $5, actualizado_en = now()
          WHERE id = $1`,
        [id, d.nombre, d.clave, d.telefono, d.notas]
      );
      if (!rowCount) throw noExiste();
      res.json(await fichaDeudor(db, id, hoyBogota()));
    })
  );

  router.post(
    "/api/fiados/movimientos",
    json,
    ruta(async (req, res) => {
      const hoy = hoyBogota();
      const cuerpo = req.body && typeof req.body === "object" ? req.body : {};
      const v = validarMovimiento(cuerpo, hoy);
      if (!v.ok) throw validacion(v.errores);
      const m = v.datos;

      // La persona llega por id (ya existe) o con sus datos (es nueva).
      const esNueva = cuerpo.deudorId === undefined || cuerpo.deudorId === null;
      let persona = null;
      if (esNueva) {
        if (m.tipo === "abono") throw validacion(["Elige a quién le registras el abono."]);
        const vd = validarDeudor(cuerpo.deudor);
        if (!vd.ok) throw validacion(vd.errores);
        persona = vd.datos;
      } else if (!Number.isInteger(cuerpo.deudorId) || cuerpo.deudorId < 1) {
        throw validacion(["deudorId no es válido."]);
      }

      const deudorId = await enTransaccion(async (cliente) => {
        let id;
        if (persona) {
          // Si el nombre ya existe (con o sin tildes) se usa esa misma cuenta
          // en vez de abrir otra. DO UPDATE (y no DO NOTHING) para que la fila
          // quede bloqueada y RETURNING siempre devuelva el id.
          const r = await cliente.query(
            `INSERT INTO deudores (nombre, clave, telefono, notas) VALUES ($1, $2, $3, $4)
             ON CONFLICT (clave) DO UPDATE
               SET telefono = COALESCE(deudores.telefono, EXCLUDED.telefono), actualizado_en = now()
             RETURNING id`,
            [persona.nombre, persona.clave, persona.telefono, persona.notas]
          );
          id = r.rows[0].id;
        } else {
          const r = await cliente.query("SELECT id FROM deudores WHERE id = $1 FOR UPDATE", [cuerpo.deudorId]);
          if (!r.rows.length) throw noExiste();
          id = r.rows[0].id;
        }

        if (m.tipo === "abono") {
          const saldo = await saldoActual(cliente, id);
          if (saldo <= 0) {
            throw new ErrorHttp(400, "Esta persona no debe nada.", { codigo: "sin-deuda", saldo });
          }
          if (m.monto > saldo) {
            throw new ErrorHttp(400, "El abono es mayor que lo que debe.", { codigo: "abono-mayor", saldo });
          }
        }

        await cliente.query(
          `INSERT INTO movimientos_fiado (deudor_id, tipo, monto, fecha, productos, medio, nota)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, m.tipo, m.monto, m.fecha, m.productos, m.medio, m.nota]
        );
        return id;
      });

      res.status(201).json(await fichaDeudor(db, deudorId, hoy));
    })
  );

  router.post(
    "/api/fiados/movimientos/:id/anular",
    json,
    ruta(async (req, res) => {
      const id = idDeRuta(req.params.id);
      const crudo = req.body && typeof req.body.motivo === "string" ? req.body.motivo.replace(/\s+/g, " ").trim() : "";
      if (crudo.length > 200) throw validacion(["El motivo es muy largo (máximo 200 letras)."]);
      const motivo = crudo || null;

      const deudorId = await enTransaccion(async (cliente) => {
        const previo = await cliente.query("SELECT deudor_id FROM movimientos_fiado WHERE id = $1", [id]);
        if (!previo.rows.length) throw new ErrorHttp(404, "Ese movimiento no existe.", { codigo: "no-existe" });
        const dueno = previo.rows[0].deudor_id;
        await cliente.query("SELECT id FROM deudores WHERE id = $1 FOR UPDATE", [dueno]);

        // Se vuelve a leer con la persona ya bloqueada: otro celular pudo
        // anularlo mientras tanto.
        const { rows } = await cliente.query(
          "SELECT tipo, monto, anulado_en FROM movimientos_fiado WHERE id = $1",
          [id]
        );
        const mov = rows[0];
        if (mov.anulado_en !== null) return dueno; // ya estaba anulado: nada que hacer

        if (mov.tipo === "fiado") {
          const saldo = await saldoActual(cliente, dueno);
          if (saldo - mov.monto < 0) {
            throw new ErrorHttp(400, "Ese fiado ya tiene abonos encima.", { codigo: "tiene-abonos", saldo });
          }
        }
        await cliente.query(
          "UPDATE movimientos_fiado SET anulado_en = now(), motivo_anulacion = $2 WHERE id = $1",
          [id, motivo]
        );
        return dueno;
      });

      res.json(await fichaDeudor(db, deudorId, hoyBogota()));
    })
  );

  return router;
};
