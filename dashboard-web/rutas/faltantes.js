/**
 * Lista de faltantes.
 *
 * GET    /api/faltantes              Por pedir, pedidos y los ultimos que llegaron
 * GET    /api/faltantes/pdf          PDF de lo que hay que pedir
 * POST   /api/faltantes              Anota un producto (o le suma una vez si ya estaba)
 * PUT    /api/faltantes/:id          Corrige producto, cantidad, motivo o nota
 * POST   /api/faltantes/estado       Mueve uno o varios: { ids, estado }
 * DELETE /api/faltantes/:id          Lo quita de la lista
 */

const express = require("express");

const { ESTADOS, filaFaltante, listarFaltantes, validarFaltante } = require("../lib/faltantes");
const { hoyBogota } = require("../lib/fechas");
const { ErrorHttp, enviarPdf, idDeRuta, ruta, validacion } = require("../lib/http");
const { pdfFaltantes } = require("../lib/pdf");

const noExiste = () => new ErrorHttp(404, "Ese producto ya no está en la lista.", { codigo: "no-existe" });
const yaEsta = () => new ErrorHttp(409, "Ese producto ya está en la lista por pedir.", { codigo: "repetido" });
// 23505: violacion de un indice UNIQUE (aqui, dos pendientes con el mismo nombre).
const esRepetido = (error) => error && error.code === "23505";

module.exports = function rutasFaltantes(db) {
  const router = express.Router();
  const json = express.json({ limit: "16kb" });

  router.get(
    "/api/faltantes",
    ruta(async (_req, res) => {
      res.json(await listarFaltantes(db));
    })
  );

  router.get(
    "/api/faltantes/pdf",
    ruta(async (req, res) => {
      const hoy = hoyBogota();
      enviarPdf(req, res, pdfFaltantes(await listarFaltantes(db), hoy), `faltantes_${hoy}.pdf`);
    })
  );

  router.post(
    "/api/faltantes",
    json,
    ruta(async (req, res) => {
      const v = validarFaltante(req.body);
      if (!v.ok) throw validacion(v.errores);
      const d = v.datos;

      // Si ya esta por pedir no se duplica: se le suma una vez mas (lo que mas
      // piden sube en la lista) y se completan los datos que falten.
      const { rows } = await db.query(
        `INSERT INTO faltantes (producto, clave, cantidad, motivo, nota)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (clave) WHERE estado = 'pendiente' DO UPDATE
           SET veces = faltantes.veces + 1,
               cantidad = COALESCE(EXCLUDED.cantidad, faltantes.cantidad),
               nota = COALESCE(EXCLUDED.nota, faltantes.nota),
               motivo = CASE WHEN EXCLUDED.motivo = 'cliente' THEN 'cliente' ELSE faltantes.motivo END,
               actualizado_en = now()
         RETURNING *, (xmax <> 0) AS repetido`,
        [d.producto, d.clave, d.cantidad, d.motivo, d.nota]
      );
      const fila = rows[0];
      res.status(fila.repetido ? 200 : 201).json({ faltante: filaFaltante(fila), repetido: fila.repetido });
    })
  );

  router.put(
    "/api/faltantes/:id",
    json,
    ruta(async (req, res) => {
      const id = idDeRuta(req.params.id);
      const v = validarFaltante(req.body);
      if (!v.ok) throw validacion(v.errores);
      const d = v.datos;
      try {
        const { rows } = await db.query(
          `UPDATE faltantes
              SET producto = $2, clave = $3, cantidad = $4, motivo = $5, nota = $6, actualizado_en = now()
            WHERE id = $1 RETURNING *`,
          [id, d.producto, d.clave, d.cantidad, d.motivo, d.nota]
        );
        if (!rows.length) throw noExiste();
        res.json({ faltante: filaFaltante(rows[0]) });
      } catch (error) {
        throw esRepetido(error) ? yaEsta() : error;
      }
    })
  );

  router.post(
    "/api/faltantes/estado",
    json,
    ruta(async (req, res) => {
      const { ids, estado } = req.body && typeof req.body === "object" ? req.body : {};
      if (!ESTADOS.includes(estado)) throw validacion(["estado no es válido."]);
      if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((i) => Number.isInteger(i) && i > 0)) {
        throw validacion(["ids debe ser una lista de números."]);
      }
      try {
        // Al volver a "pendiente" se limpian las fechas de pedido y llegada; al
        // pasar a "pedido" o "recibido" se anota cuando fue.
        await db.query(
          `UPDATE faltantes
              SET estado = $2,
                  pedido_en = CASE WHEN $2 = 'pendiente' THEN NULL
                                   WHEN $2 = 'pedido' THEN now()
                                   ELSE COALESCE(pedido_en, now()) END,
                  recibido_en = CASE WHEN $2 = 'recibido' THEN now() ELSE NULL END,
                  veces = CASE WHEN $2 = 'pendiente' AND estado = 'recibido' THEN 1 ELSE veces END,
                  actualizado_en = now()
            WHERE id = ANY($1::int[]) AND estado <> $2`,
          [ids, estado]
        );
      } catch (error) {
        throw esRepetido(error) ? yaEsta() : error;
      }
      res.json(await listarFaltantes(db));
    })
  );

  router.delete(
    "/api/faltantes/:id",
    ruta(async (req, res) => {
      const { rowCount } = await db.query("DELETE FROM faltantes WHERE id = $1", [idDeRuta(req.params.id)]);
      if (!rowCount) throw noExiste();
      res.json({ ok: true });
    })
  );

  return router;
};
