-- =====================================================================
-- Farmacia Glosar · Migracion 002: fiados y lista de faltantes
--
-- La corre scripts/migrar.js dentro de UNA transaccion (sin BEGIN/COMMIT
-- aqui). Es idempotente: solo crea tablas e indices nuevos y no toca nada de
-- lo que ya existe (pagos, cierres, configuracion).
--
-- Reglas de diseno:
--   * Un fiado y un abono son dos tipos de MOVIMIENTO de la misma persona. El
--     saldo nunca se guarda: siempre es fiados - abonos. Asi no puede quedar
--     un saldo "viejo" que no cuadre con sus movimientos.
--   * Nada se borra. Un movimiento equivocado se ANULA (queda con su fecha y
--     su motivo) y deja de contar. Si alguien dice "yo no debo eso", el rastro
--     esta ahi.
--   * Plata en pesos enteros (BIGINT), igual que en los cierres.
--   * `fecha` es el dia del fiado o del abono en hora de Bogota (DATE), el que
--     Gloria escoge en el formulario; `creado_en` es cuando se anoto.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Personas a las que se les fia.
--    `clave` es el nombre sin tildes, en minusculas y con espacios simples
--    (la calcula el servidor). Es UNIQUE para que "Maria Perez" y
--    "maría  pérez" no terminen siendo dos cuentas distintas.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS deudores (
  id              SERIAL PRIMARY KEY,
  nombre          TEXT        NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 60),
  clave           TEXT        NOT NULL UNIQUE,
  telefono        TEXT        CHECK (telefono IS NULL OR telefono ~ '^[0-9]{7,10}$'),
  notas           TEXT        CHECK (notas IS NULL OR length(notas) <= 200),
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 2. Movimientos: lo que se fio y lo que se abono.
--    Un fiado lleva `productos`; un abono lleva `medio` (para que el cierre
--    de caja sepa cuanta plata de abonos entro en efectivo ese dia).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS movimientos_fiado (
  id                SERIAL PRIMARY KEY,
  deudor_id         INTEGER     NOT NULL REFERENCES deudores(id) ON DELETE RESTRICT,
  tipo              TEXT        NOT NULL CHECK (tipo IN ('fiado', 'abono')),
  monto             BIGINT      NOT NULL CHECK (monto > 0),
  fecha             DATE        NOT NULL,
  productos         TEXT        CHECK (productos IS NULL OR length(productos) BETWEEN 1 AND 300),
  medio             TEXT        CHECK (medio IS NULL OR medio IN ('efectivo', 'transferencia')),
  nota              TEXT        CHECK (nota IS NULL OR length(nota) <= 200),
  anulado_en        TIMESTAMPTZ,
  motivo_anulacion  TEXT        CHECK (motivo_anulacion IS NULL OR length(motivo_anulacion) <= 200),
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (tipo = 'fiado' AND productos IS NOT NULL AND medio IS NULL) OR
    (tipo = 'abono' AND medio IS NOT NULL AND productos IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_movimientos_fiado_deudor ON movimientos_fiado (deudor_id, fecha, id);
-- Para "abonos y fiados de este dia" en el cierre de caja.
CREATE INDEX IF NOT EXISTS idx_movimientos_fiado_fecha ON movimientos_fiado (fecha);

-- ---------------------------------------------------------------------
-- 3. Faltantes: lo que se acabo o lo que un cliente pidio y no habia.
--    pendiente (hay que pedirlo) -> pedido (ya se encargo) -> recibido.
--    `veces` sube cada vez que se vuelve a anotar el mismo producto mientras
--    sigue pendiente: lo mas pedido se ve primero al armar el pedido.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS faltantes (
  id              SERIAL PRIMARY KEY,
  producto        TEXT        NOT NULL CHECK (length(btrim(producto)) BETWEEN 2 AND 120),
  clave           TEXT        NOT NULL,
  cantidad        TEXT        CHECK (cantidad IS NULL OR length(cantidad) <= 40),
  motivo          TEXT        NOT NULL DEFAULT 'agotado' CHECK (motivo IN ('agotado', 'cliente')),
  nota            TEXT        CHECK (nota IS NULL OR length(nota) <= 200),
  veces           INTEGER     NOT NULL DEFAULT 1 CHECK (veces >= 1),
  estado          TEXT        NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pedido', 'recibido')),
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  pedido_en       TIMESTAMPTZ,
  recibido_en     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_faltantes_estado ON faltantes (estado, actualizado_en DESC);
-- Un mismo producto solo puede estar una vez en "por pedir".
CREATE UNIQUE INDEX IF NOT EXISTS idx_faltantes_pendiente_clave ON faltantes (clave) WHERE estado = 'pendiente';
