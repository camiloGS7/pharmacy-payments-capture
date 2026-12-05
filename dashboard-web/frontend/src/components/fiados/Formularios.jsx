/**
 * Los formularios de fiados, todos en hoja (abajo en el celular, centrada en
 * pantallas grandes): anotar un fiado, registrar un abono, anular un
 * movimiento y corregir los datos de una persona.
 *
 * Cada hoja pinta su formulario solo mientras esta abierta: al cerrarla el
 * formulario se desmonta y la proxima vez arranca limpio, sin restos de lo
 * que se escribio antes.
 */

import { useId, useMemo, useRef, useState } from "react";

import { mensajeDeGuardado } from "../../lib/api.js";
import { useAnotarMovimiento, useAnularMovimiento, useEditarDeudor } from "../../lib/consultas.js";
import { MEDIOS_ABONO, NOMBRE_MEDIO, clave, fechaBreve, telefonoBonito } from "../../lib/fiados.js";
import { pesos } from "../../lib/format.js";
import { BottomSheet, Button, MoneyInput, Pill, Segmented } from "../ui/index.jsx";
import { Iconos } from "../ui/Iconos.jsx";

/** Un celular colombiano o un fijo: 7 a 10 digitos. Vacio tambien vale. */
function telefonoValido(texto) {
  let digitos = texto.replace(/\D/g, "");
  if (digitos.length === 12 && digitos.startsWith("57")) digitos = digitos.slice(2);
  return digitos.length === 0 || (digitos.length >= 7 && digitos.length <= 10);
}

function Botones({ alCerrar, alGuardar, guardando, texto, peligro = false }) {
  return (
    <div className="hoja-botones">
      <Button variante="secundario" onClick={alCerrar}>Cancelar</Button>
      <Button variante={peligro ? "peligro" : "primario"} onClick={alGuardar} disabled={guardando}>
        {guardando ? "Guardando…" : texto}
      </Button>
    </div>
  );
}

function CampoFecha({ id, valor, onCambio, hoy }) {
  return (
    <div>
      <label htmlFor={id} className="campo-etiqueta">Fecha</label>
      <input
        id={id}
        type="date"
        className="campo-fecha campo-fecha-ancho"
        value={valor}
        max={hoy}
        onChange={(e) => e.target.value && onCambio(e.target.value)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Nuevo fiado
 * ------------------------------------------------------------------ */

function FormularioFiado({ deudor, deudores, hoy, alCerrar, alGuardar }) {
  const id = useId();
  const anotar = useAnotarMovimiento();
  const [elegido, setElegido] = useState(deudor || null);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [productos, setProductos] = useState("");
  const [monto, setMonto] = useState(null);
  const [fecha, setFecha] = useState(hoy);
  const [error, setError] = useState("");
  const campoProductos = useRef(null);

  const q = clave(nombre);
  const sugeridos = useMemo(
    () => (q ? deudores.filter((d) => clave(d.nombre).includes(q)).slice(0, 4) : []),
    [q, deudores]
  );
  // Si escribio el nombre completo de alguien que ya existe, es esa persona
  // aunque no la haya tocado en la lista.
  const exacto = useMemo(() => deudores.find((d) => clave(d.nombre) === q) || null, [q, deudores]);
  const esNueva = !elegido && !exacto && q.length >= 2;
  const cambiar = (fn) => (valor) => { fn(valor); setError(""); };
  // Al escoger a la persona el cursor pasa solo a "Qué se llevó".
  const elegir = (d) => {
    setElegido(d);
    setError("");
    setTimeout(() => campoProductos.current?.focus(), 0);
  };

  const guardar = () => {
    const persona = elegido || exacto;
    if (!persona && q.length < 2) return setError("Escribe a quién le fías.");
    if (!persona && !telefonoValido(telefono)) return setError("El celular debe tener 10 dígitos.");
    if (!productos.trim()) return setError("Escribe qué se llevó.");
    if (!monto) return setError("Escribe cuánto vale lo que se llevó.");
    anotar.mutate(
      {
        tipo: "fiado",
        monto,
        fecha,
        productos: productos.trim(),
        ...(persona
          ? { deudorId: persona.id }
          : { deudor: { nombre: nombre.trim(), telefono: telefono.trim() || null } }),
      },
      { onSuccess: alGuardar, onError: (e) => setError(mensajeDeGuardado(e)) }
    );
    return undefined;
  };

  return (
    <>
      {elegido ? (
        <div>
          <span className="campo-etiqueta">A quién le fías</span>
          <div className="persona-elegida">
            <span className="persona-elegida-textos">
              <strong>{elegido.nombre}</strong>
              <span>{elegido.saldo > 0 ? `Debe ${pesos(elegido.saldo)}` : "Está al día"}</span>
            </span>
            {!deudor && (
              <Button variante="enlace" onClick={() => { setElegido(null); setNombre(""); }}>Cambiar</Button>
            )}
          </div>
        </div>
      ) : (
        <div>
          <label htmlFor={`${id}-n`} className="campo-etiqueta">A quién le fías</label>
          <input
            id={`${id}-n`}
            className="campo-texto"
            type="text"
            maxLength={60}
            autoComplete="off"
            autoCapitalize="words"
            placeholder="Nombre de la persona"
            value={nombre}
            onChange={(e) => cambiar(setNombre)(e.target.value)}
            data-autofocus
          />
          {sugeridos.length > 0 && (
            <ul className="sugeridos" aria-label="Personas que ya están en tu lista">
              {sugeridos.map((d) => (
                <li key={d.id}>
                  <button type="button" className="sugerido" onClick={() => elegir(d)}>
                    <span className="sugerido-nombre">{d.nombre}</span>
                    <span className="sugerido-saldo num">{d.saldo > 0 ? `Debe ${pesos(d.saldo)}` : "Al día"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {sugeridos.length > 0 && !exacto ? (
            <p className="campo-nota">Si ya está en tu lista, tócala. Si es alguien nuevo, termina de escribir su nombre.</p>
          ) : esNueva ? (
            <p className="campo-nota">Persona nueva: quedará guardada en tu lista.</p>
          ) : null}
        </div>
      )}

      {esNueva && sugeridos.length === 0 && (
        <div>
          <label htmlFor={`${id}-t`} className="campo-etiqueta">Celular (opcional, para recordarle por WhatsApp)</label>
          <input
            id={`${id}-t`}
            className="campo-texto"
            type="tel"
            inputMode="numeric"
            maxLength={16}
            autoComplete="off"
            placeholder="300 123 4567"
            value={telefono}
            onChange={(e) => cambiar(setTelefono)(e.target.value)}
          />
        </div>
      )}

      <div>
        <label htmlFor={`${id}-p`} className="campo-etiqueta">Qué se llevó</label>
        <textarea
          ref={campoProductos}
          id={`${id}-p`}
          className="campo-texto campo-area"
          rows={2}
          maxLength={300}
          placeholder="Ej.: 2 acetaminofén, 1 suero"
          value={productos}
          onChange={(e) => cambiar(setProductos)(e.target.value)}
          data-autofocus={elegido ? true : undefined}
        />
      </div>

      <div className="campos-dos">
        <MoneyInput id={`${id}-m`} etiqueta="Cuánto vale" valor={monto} onCambio={cambiar(setMonto)} />
        <CampoFecha id={`${id}-f`} valor={fecha} onCambio={setFecha} hoy={hoy} />
      </div>

      {error && <span className="error-campo" role="alert">{error}</span>}
      <Botones alCerrar={alCerrar} alGuardar={guardar} guardando={anotar.isPending} texto="Anotar fiado" />
    </>
  );
}

export function HojaFiado({ abierto, alCerrar, deudor = null, deudores = [], hoy, alGuardar }) {
  return (
    <BottomSheet abierto={abierto} alCerrar={alCerrar} titulo={deudor ? `Fiado para ${deudor.nombre}` : "Nuevo fiado"}>
      <FormularioFiado deudor={deudor} deudores={deudores} hoy={hoy} alCerrar={alCerrar} alGuardar={alGuardar} />
    </BottomSheet>
  );
}

/* ------------------------------------------------------------------ *
 * Abono
 * ------------------------------------------------------------------ */

function FormularioAbono({ deudor, hoy, alCerrar, alGuardar }) {
  const id = useId();
  const anotar = useAnotarMovimiento();
  const [monto, setMonto] = useState(null);
  const [medio, setMedio] = useState("efectivo");
  const [fecha, setFecha] = useState(hoy);
  const [nota, setNota] = useState("");
  const [error, setError] = useState("");

  const queda = deudor.saldo - (monto || 0);
  const guardar = () => {
    if (!monto) return setError("Escribe cuánto abonó.");
    if (monto > deudor.saldo) return setError(`El abono es mayor que lo que debe (${pesos(deudor.saldo)}).`);
    anotar.mutate(
      { tipo: "abono", deudorId: deudor.id, monto, medio, fecha, nota: nota.trim() || null },
      {
        onSuccess: alGuardar,
        onError: (e) =>
          setError(e.codigo === "abono-mayor" ? `El abono es mayor que lo que debe (${pesos(e.cuerpo.saldo)}).` : mensajeDeGuardado(e)),
      }
    );
    return undefined;
  };

  return (
    <>
      <div className="abono-debe">
        <span>Debe</span>
        <strong className="num">{pesos(deudor.saldo)}</strong>
      </div>

      <div>
        <MoneyInput
          id={`${id}-m`}
          etiqueta="Cuánto abona"
          valor={monto}
          onCambio={(v) => { setMonto(v); setError(""); }}
          grande
          data-autofocus
        />
        <div className="abono-atajos">
          <button type="button" className="chip" aria-pressed={monto === deudor.saldo} onClick={() => { setMonto(deudor.saldo); setError(""); }}>
            Paga todo · {pesos(deudor.saldo)}
          </button>
        </div>
      </div>

      <div>
        <span className="campo-etiqueta" id={`${id}-me`}>Cómo pagó</span>
        <Segmented opciones={MEDIOS_ABONO} valor={medio} onCambio={setMedio} etiqueta="Cómo pagó" ancho />
      </div>

      <div className="campos-dos">
        <CampoFecha id={`${id}-f`} valor={fecha} onCambio={setFecha} hoy={hoy} />
        <div>
          <label htmlFor={`${id}-n`} className="campo-etiqueta">Nota (opcional)</label>
          <input id={`${id}-n`} className="campo-texto" type="text" maxLength={200} autoComplete="off"
            placeholder="Ej.: lo trajo la hija" value={nota} onChange={(e) => setNota(e.target.value)} />
        </div>
      </div>

      {monto > 0 && (
        <p className={"abono-queda" + (queda < 0 ? " abono-queda-mal" : "")} aria-live="polite">
          {queda < 0
            ? `Es más de lo que debe: sobran ${pesos(-queda)}.`
            : queda === 0
              ? "Con este abono queda al día."
              : <>Queda debiendo <strong className="num">{pesos(queda)}</strong>.</>}
        </p>
      )}
      {error && <span className="error-campo" role="alert">{error}</span>}
      <Botones alCerrar={alCerrar} alGuardar={guardar} guardando={anotar.isPending} texto="Registrar abono" />
    </>
  );
}

export function HojaAbono({ abierto, alCerrar, deudor, hoy, alGuardar }) {
  return (
    <BottomSheet abierto={abierto} alCerrar={alCerrar} titulo={deudor ? `Abono de ${deudor.nombre}` : "Abono"}>
      {deudor && <FormularioAbono deudor={deudor} hoy={hoy} alCerrar={alCerrar} alGuardar={alGuardar} />}
    </BottomSheet>
  );
}

/* ------------------------------------------------------------------ *
 * Anular un movimiento
 * ------------------------------------------------------------------ */

function FormularioAnular({ movimiento, hoy, alCerrar, alGuardar }) {
  const id = useId();
  const anular = useAnularMovimiento();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const esFiado = movimiento.tipo === "fiado";

  const guardar = () =>
    anular.mutate(
      { id: movimiento.id, motivo: motivo.trim() },
      {
        onSuccess: alGuardar,
        onError: (e) =>
          setError(
            e.codigo === "tiene-abonos"
              ? "Este fiado ya tiene abonos encima. Anula primero el abono y después el fiado."
              : mensajeDeGuardado(e)
          ),
      }
    );

  return (
    <>
      <div className="anular-resumen">
        <span className="anular-resumen-textos">
          <strong>{esFiado ? movimiento.productos : `Abono · ${NOMBRE_MEDIO[movimiento.medio]}`}</strong>
          <span>{fechaBreve(movimiento.fecha, hoy)}</span>
        </span>
        <strong className="num">{pesos(movimiento.monto)}</strong>
      </div>
      <p className="hoja-texto">
        {esFiado ? "El fiado" : "El abono"} deja de contar en el saldo, pero no se borra: queda tachado en el historial con la fecha de hoy.
      </p>
      <div>
        <label htmlFor={`${id}-m`} className="campo-etiqueta">Por qué se anula (opcional)</label>
        <input id={`${id}-m`} className="campo-texto" type="text" maxLength={200} autoComplete="off"
          placeholder="Ej.: se anotó dos veces" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      {error && <span className="error-campo" role="alert">{error}</span>}
      <Botones alCerrar={alCerrar} alGuardar={guardar} guardando={anular.isPending} texto={esFiado ? "Anular fiado" : "Anular abono"} peligro />
    </>
  );
}

export function HojaAnular({ movimiento, hoy, alCerrar, alGuardar }) {
  return (
    <BottomSheet abierto={Boolean(movimiento)} alCerrar={alCerrar} titulo={movimiento?.tipo === "abono" ? "¿Anular este abono?" : "¿Anular este fiado?"}>
      {movimiento && <FormularioAnular movimiento={movimiento} hoy={hoy} alCerrar={alCerrar} alGuardar={alGuardar} />}
    </BottomSheet>
  );
}

/* ------------------------------------------------------------------ *
 * Datos de la persona
 * ------------------------------------------------------------------ */

function FormularioDeudor({ deudor, alCerrar, alGuardar }) {
  const id = useId();
  const editar = useEditarDeudor();
  const [nombre, setNombre] = useState(deudor.nombre);
  const [telefono, setTelefono] = useState(telefonoBonito(deudor.telefono));
  const [notas, setNotas] = useState(deudor.notas || "");
  const [error, setError] = useState("");

  const guardar = () => {
    if (nombre.trim().length < 2) return setError("Escribe el nombre de la persona.");
    if (!telefonoValido(telefono)) return setError("El celular debe tener 10 dígitos.");
    editar.mutate(
      { id: deudor.id, nombre: nombre.trim(), telefono: telefono.trim() || null, notas: notas.trim() || null },
      {
        onSuccess: alGuardar,
        onError: (e) => setError(e.codigo === "nombre-repetido" ? "Ya tienes otra persona con ese nombre." : mensajeDeGuardado(e)),
      }
    );
    return undefined;
  };

  return (
    <>
      <div>
        <label htmlFor={`${id}-n`} className="campo-etiqueta">Nombre</label>
        <input id={`${id}-n`} className="campo-texto" type="text" maxLength={60} autoComplete="off" autoCapitalize="words"
          value={nombre} onChange={(e) => { setNombre(e.target.value); setError(""); }} data-autofocus />
      </div>
      <div>
        <label htmlFor={`${id}-t`} className="campo-etiqueta">Celular (para recordarle por WhatsApp)</label>
        <input id={`${id}-t`} className="campo-texto" type="tel" inputMode="numeric" maxLength={16} autoComplete="off"
          placeholder="300 123 4567" value={telefono} onChange={(e) => { setTelefono(e.target.value); setError(""); }} />
      </div>
      <div>
        <label htmlFor={`${id}-o`} className="campo-etiqueta">Nota (opcional)</label>
        <input id={`${id}-o`} className="campo-texto" type="text" maxLength={200} autoComplete="off"
          placeholder="Ej.: vive en el 302, paga los 15" value={notas} onChange={(e) => setNotas(e.target.value)} />
      </div>
      {error && <span className="error-campo" role="alert">{error}</span>}
      <Botones alCerrar={alCerrar} alGuardar={guardar} guardando={editar.isPending} texto="Guardar" />
    </>
  );
}

export function HojaDeudor({ abierto, alCerrar, deudor, alGuardar }) {
  return (
    <BottomSheet abierto={abierto} alCerrar={alCerrar} titulo="Datos de la persona">
      {deudor && <FormularioDeudor deudor={deudor} alCerrar={alCerrar} alGuardar={alGuardar} />}
    </BottomSheet>
  );
}

/** La etiqueta de estado de una persona: al dia, debe o atrasada. */
export function PillDeuda({ deudor, chica = false }) {
  const clase = chica ? "pill-chica" : undefined;
  if (deudor.saldo <= 0) return <Pill tono="ok" className={clase}><Iconos.Check tam={12} />Al día</Pill>;
  // En la lista (chica) va corta para no comerse el nombre de la persona.
  if (deudor.atrasado) {
    return (
      <Pill tono="warn" className={clase} title={`${deudor.diasSinAbonar} días sin abonar`}>
        {deudor.diasSinAbonar} días{chica ? "" : " sin abonar"}
        {chica && <span className="sr-only"> sin abonar</span>}
      </Pill>
    );
  }
  return null;
}
