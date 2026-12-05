/**
 * Faltantes: lo que se acabo o lo que un cliente pidio y no habia.
 *
 * Arriba, una caja para anotar al vuelo (escribir y Enter). Debajo, tres
 * listas que siguen el camino de cada producto:
 *
 *   Por pedir  ->  Pedidos (esperando que lleguen)  ->  Ya llegaron
 *
 * Si se anota algo que ya estaba por pedir no se duplica: se le suma una vez,
 * y lo que mas piden sube al comienzo de la lista.
 */

import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useApp } from "../App.jsx";
import { BotonTema } from "../components/Navegacion.jsx";
import { Aviso, BotonIcono, BottomSheet, Button, Card, CabeceraCard, CargandoCard, Pill, Segmented } from "../components/ui/index.jsx";
import { Iconos } from "../components/ui/Iconos.jsx";
import { useToast } from "../components/ui/Toast.jsx";
import { descargar, mensajeDeError, mensajeDeGuardado, pedir, verPdf } from "../lib/api.js";
import { useEscrituraFaltantes, useFaltantes } from "../lib/consultas.js";
import { ahoraBogota, diasEntre } from "../lib/fechas.js";
import { copiar, enlaceWhatsApp, haceDias, textoFaltantes } from "../lib/fiados.js";
import { plural } from "../lib/format.js";

const MOTIVOS = [
  { valor: "agotado", etiqueta: "Se acabó" },
  { valor: "cliente", etiqueta: "Lo pidió un cliente" },
];

/** Un instante de la base -> "hoy", "ayer", "hace 5 días" (en dias de Bogota). */
function cuando(momento, hoy) {
  if (!momento) return "";
  return haceDias(diasEntre(ahoraBogota(new Date(momento)).fecha, hoy) - 1);
}

/* ------------------------------------------------------------------ *
 * Anotar al vuelo
 * ------------------------------------------------------------------ */

function Anotar({ sugerencias, alAnotar, guardando, movil }) {
  const id = useId();
  const campo = useRef(null);
  const [producto, setProducto] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [motivo, setMotivo] = useState("agotado");
  const [nota, setNota] = useState("");
  const [error, setError] = useState("");

  const enviar = (e) => {
    e.preventDefault();
    if (producto.trim().length < 2) {
      setError("Escribe qué producto falta.");
      campo.current?.focus();
      return;
    }
    alAnotar(
      { producto: producto.trim(), cantidad: cantidad.trim() || null, motivo, nota: nota.trim() || null },
      {
        onSuccess: () => {
          // Se limpia y el cursor vuelve al campo: listo para anotar el siguiente.
          setProducto("");
          setCantidad("");
          setNota("");
          setError("");
          campo.current?.focus();
        },
        onError: (err) => setError(mensajeDeGuardado(err)),
      }
    );
  };

  return (
    <Card as="form" className="anotar" onSubmit={enviar} aria-labelledby={`${id}-t`}>
      <div>
        <h2 id={`${id}-t`} className="card-titulo">¿Qué falta?</h2>
        <p className="card-sub">Anótalo apenas lo notes y no se te olvida al hacer el pedido.</p>
      </div>
      <div className="anotar-fila">
        <div className="anotar-producto">
          <label htmlFor={`${id}-p`} className="sr-only">Producto que falta</label>
          <input
            ref={campo}
            id={`${id}-p`}
            className="campo-texto"
            type="text"
            maxLength={120}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="done"
            list={`${id}-s`}
            placeholder="Ej.: Dolex Gripa x 12"
            value={producto}
            onChange={(e) => { setProducto(e.target.value); setError(""); }}
          />
          <datalist id={`${id}-s`}>
            {sugerencias.map((s) => <option key={s} value={s} />)}
          </datalist>
        </div>
        <div className="anotar-cantidad">
          <label htmlFor={`${id}-c`} className="sr-only">Cantidad (opcional)</label>
          <input id={`${id}-c`} className="campo-texto" type="text" maxLength={40} autoComplete="off" enterKeyHint="done"
            placeholder={movil ? "Cantidad" : "Cantidad (opcional)"} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </div>
        <Button type="submit" variante="primario" icono={<Iconos.Mas />} disabled={guardando}>Anotar</Button>
      </div>
      <div className="anotar-pie">
        <Segmented opciones={MOTIVOS} valor={motivo} onCambio={setMotivo} etiqueta="Por qué falta" ancho={movil} />
        {motivo === "cliente" && (
          <div className="anotar-nota">
            <label htmlFor={`${id}-n`} className="sr-only">A quién avisarle cuando llegue (opcional)</label>
            <input id={`${id}-n`} className="campo-texto" type="text" maxLength={200} autoComplete="off"
              placeholder="¿A quién avisarle cuando llegue? (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
          </div>
        )}
      </div>
      {error && <span className="error-campo" role="alert">{error}</span>}
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Un renglon de la lista
 * ------------------------------------------------------------------ */

function Renglon({ f, hoy, accion, alEditar }) {
  const partes = [];
  if (f.motivo === "cliente") partes.push("Lo pidió un cliente");
  if (f.nota) partes.push(f.nota);
  if (f.estado === "pendiente") partes.push(`Anotado ${cuando(f.creadoEn, hoy)}`);
  if (f.estado === "pedido") partes.push(`Pedido ${cuando(f.pedidoEn, hoy)}`);
  if (f.estado === "recibido") partes.push(`Llegó ${cuando(f.recibidoEn, hoy)}`);

  return (
    <li className="faltante">
      <button type="button" className="faltante-textos" onClick={() => alEditar(f)} aria-label={`Editar ${f.producto}`}>
        <span className="faltante-nombre">
          {f.producto}
          {f.cantidad && <span className="faltante-cantidad"> · {f.cantidad}</span>}
        </span>
        <span className="faltante-sub">{partes.join(" · ")}</span>
      </button>
      {f.veces > 1 && f.estado !== "recibido" && (
        <Pill tono="info" className="pill-chica" title={`Se ha anotado ${f.veces} veces`}>{f.veces} veces</Pill>
      )}
      {accion}
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * Editar un renglon
 * ------------------------------------------------------------------ */

function FormularioFaltante({ f, alCerrar, guardar, mover, quitar, ocupado }) {
  const id = useId();
  const [producto, setProducto] = useState(f.producto);
  const [cantidad, setCantidad] = useState(f.cantidad || "");
  const [motivo, setMotivo] = useState(f.motivo);
  const [nota, setNota] = useState(f.nota || "");
  const [error, setError] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const alFallar = (e) => setError(mensajeDeGuardado(e));

  const enviar = () => {
    if (producto.trim().length < 2) return setError("Escribe qué producto falta.");
    guardar(
      { id: f.id, producto: producto.trim(), cantidad: cantidad.trim() || null, motivo, nota: nota.trim() || null },
      { onSuccess: alCerrar, onError: alFallar }
    );
    return undefined;
  };

  return (
    <>
      <div>
        <label htmlFor={`${id}-p`} className="campo-etiqueta">Producto</label>
        <input id={`${id}-p`} className="campo-texto" type="text" maxLength={120} autoComplete="off"
          value={producto} onChange={(e) => { setProducto(e.target.value); setError(""); }} data-autofocus />
      </div>
      <div>
        <label htmlFor={`${id}-c`} className="campo-etiqueta">Cantidad (opcional)</label>
        <input id={`${id}-c`} className="campo-texto" type="text" maxLength={40} autoComplete="off"
          placeholder="Ej.: 2 cajas" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
      </div>
      <Segmented opciones={MOTIVOS} valor={motivo} onCambio={setMotivo} etiqueta="Por qué falta" ancho />
      <div>
        <label htmlFor={`${id}-n`} className="campo-etiqueta">Nota (opcional)</label>
        <input id={`${id}-n`} className="campo-texto" type="text" maxLength={200} autoComplete="off"
          placeholder="Ej.: avisarle a doña Marta" value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
      {error && <span className="error-campo" role="alert">{error}</span>}
      <div className="hoja-botones">
        <Button variante="secundario" onClick={alCerrar}>Cancelar</Button>
        <Button variante="primario" onClick={enviar} disabled={ocupado}>Guardar</Button>
      </div>
      <div className="hoja-extras">
        {f.estado !== "pendiente" && (
          <Button variante="enlace" icono={<Iconos.Deshacer />} disabled={ocupado}
            onClick={() => mover({ ids: [f.id], estado: "pendiente" }, { onSuccess: alCerrar, onError: alFallar })}>
            Devolver a «Por pedir»
          </Button>
        )}
        {confirmando ? (
          <span className="hoja-confirmar" role="alertdialog" aria-label="Confirmar que se quita">
            ¿Quitarlo de la lista?
            <Button variante="enlace" onClick={() => setConfirmando(false)}>No</Button>
            <Button variante="enlace" className="btn-enlace-peligro" disabled={ocupado}
              onClick={() => quitar(f.id, { onSuccess: alCerrar, onError: alFallar })}>Sí, quitar</Button>
          </span>
        ) : (
          <Button variante="enlace" className="btn-enlace-peligro" onClick={() => setConfirmando(true)}>Quitar de la lista</Button>
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Pantalla
 * ------------------------------------------------------------------ */

export default function Faltantes() {
  const { tamano, tema, ahora, slotSuperior } = useApp();
  const movil = tamano === "movil";
  const hoy = ahora.fecha;
  const { mostrar } = useToast();
  const consulta = useFaltantes();
  const datos = consulta.data;

  const [editando, setEditando] = useState(null);
  const [descargando, setDescargando] = useState(false);
  const [verLlegados, setVerLlegados] = useState(false);

  const anotar = useEscrituraFaltantes((cuerpo) => pedir("/api/faltantes", { metodo: "POST", cuerpo }));
  const editar = useEscrituraFaltantes(({ id, ...cuerpo }) => pedir(`/api/faltantes/${id}`, { metodo: "PUT", cuerpo }));
  const mover = useEscrituraFaltantes((cuerpo) => pedir("/api/faltantes/estado", { metodo: "POST", cuerpo }));
  const quitar = useEscrituraFaltantes((id) => pedir(`/api/faltantes/${id}`, { metodo: "DELETE" }));
  const ocupado = editar.isPending || mover.isPending || quitar.isPending;

  const alFallar = (e) => mostrar({ titulo: mensajeDeGuardado(e) });

  const anotarProducto = (cuerpo, opciones = {}) =>
    anotar.mutate(cuerpo, {
      ...opciones,
      onSuccess: (r) => {
        opciones.onSuccess?.(r);
        // Avisos cortos: aqui se anota una cosa tras otra y el renglon ya se
        // ve aparecer en la lista.
        mostrar(r.repetido
          ? { titulo: `${r.faltante.producto} ya estaba por pedir`, texto: `Van ${r.faltante.veces} veces que lo anotas.`, duracion: 4000 }
          : { titulo: `Anotado: ${r.faltante.producto}`, duracion: 2500 });
      },
    });

  // Mover un renglon no avisa nada: se ve cambiar de lista. Solo se confirma
  // cuando se mueven varios de un toque (`titulo`).
  const pasar = (ids, estado, titulo) =>
    mover.mutate({ ids, estado }, { onSuccess: () => titulo && mostrar({ titulo, duracion: 3000 }), onError: alFallar });

  const pdf = async () => {
    setDescargando(true);
    try {
      const nombre = await descargar("/api/faltantes/pdf", "faltantes.pdf");
      mostrar({ titulo: `Se descargó ${nombre}` });
    } catch (e) {
      mostrar({ titulo: mensajeDeError(e) });
    } finally {
      setDescargando(false);
    }
  };

  const pendientes = datos?.pendientes || [];
  const pedidos = datos?.pedidos || [];
  const recibidos = datos?.recibidos || [];
  const hayPendientes = pendientes.length > 0;
  const textoLista = textoFaltantes(pendientes);

  const copiarLista = async () => {
    const ok = await copiar(textoLista);
    mostrar({ titulo: ok ? "Lista copiada" : "No se pudo copiar la lista" });
  };

  const encabezado = !movil && (
    <header className="encabezado-pagina">
      <h1>Faltantes</h1>
      <div className="encabezado-acciones">
        <Button variante="secundario" icono={<Iconos.Copiar />} onClick={copiarLista} disabled={!hayPendientes}>Copiar lista</Button>
        <Button variante="secundario" icono={<Iconos.Descargar />} onClick={pdf} disabled={descargando || !datos || (!hayPendientes && !pedidos.length)}>
          Descargar PDF
        </Button>
        <BotonTema tema={tema.efectivo} alternar={tema.alternar} />
      </div>
    </header>
  );

  if (!datos) {
    return (
      <>
        {encabezado}
        {consulta.isError ? (
          <Aviso tono="error" role="alert" titulo={mensajeDeError(consulta.error)}
            accion={<Button variante="secundario" onClick={() => consulta.refetch()}>Intentar de nuevo</Button>} />
        ) : (
          <>
            <CargandoCard alto={150} etiqueta="Cargando los faltantes" />
            <CargandoCard alto={260} />
          </>
        )}
      </>
    );
  }

  // Para autocompletar: lo que ya llego alguna vez (lo que se pide seguido).
  const sugerencias = [...new Set(recibidos.map((f) => f.producto))];
  const llegadosVisibles = verLlegados ? recibidos : recibidos.slice(0, 5);

  const porPedir = (
    <Card className="faltantes-card" aria-labelledby="por-pedir-t">
      <CabeceraCard id="por-pedir-t" titulo="Por pedir"
        subtitulo={hayPendientes ? plural(pendientes.length, "producto", "productos") : "No hay nada pendiente."}>
        {hayPendientes && (
          <div className="faltantes-acciones">
            <a className="btn btn-secundario" href={enlaceWhatsApp(textoLista)} target="_blank" rel="noopener noreferrer">
              <Iconos.Mensaje />
              {movil ? "WhatsApp" : "Enviar por WhatsApp"}
            </a>
            <Button variante="secundario" icono={<Iconos.Imprimir />} onClick={() => verPdf("/api/faltantes/pdf")}>Imprimir</Button>
          </div>
        )}
      </CabeceraCard>
      {hayPendientes ? (
        <>
          <ul className="faltantes-lista">
            {pendientes.map((f) => (
              <Renglon key={f.id} f={f} hoy={hoy} alEditar={setEditando}
                accion={
                  <Button variante="secundario" className="faltante-boton" disabled={mover.isPending}
                    onClick={() => pasar([f.id], "pedido")}>
                    Ya lo pedí
                  </Button>
                } />
            ))}
          </ul>
          {pendientes.length > 1 && (
            <div className="faltantes-pie">
              <Button variante="enlace" icono={<Iconos.Check />} disabled={mover.isPending}
                onClick={() => pasar(pendientes.map((f) => f.id), "pedido", plural(pendientes.length, "producto pasó a Pedidos", "productos pasaron a Pedidos"))}>
                Ya pedí todo
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="vacio">
          <strong>Todo al día</strong>
          Cuando algo se acabe o un cliente pregunte por algo que no hay, anótalo arriba.
        </p>
      )}
    </Card>
  );

  const enCamino = pedidos.length > 0 && (
    <Card className="faltantes-card" aria-labelledby="pedidos-t">
      <CabeceraCard id="pedidos-t" titulo="Pedidos" subtitulo={`${plural(pedidos.length, "producto", "productos")} esperando que lleguen.`} />
      <ul className="faltantes-lista">
        {pedidos.map((f) => (
          <Renglon key={f.id} f={f} hoy={hoy} alEditar={setEditando}
            accion={
              <Button variante="secundario" className="faltante-boton" disabled={mover.isPending}
                onClick={() => pasar([f.id], "recibido")}>
                Ya llegó
              </Button>
            } />
        ))}
      </ul>
    </Card>
  );

  const llegados = recibidos.length > 0 && (
    <Card className="faltantes-card" aria-labelledby="llegados-t">
      <CabeceraCard id="llegados-t" titulo="Ya llegaron" subtitulo="Los últimos. Si se vuelve a acabar, anótalo de un toque." />
      <ul className="faltantes-lista">
        {llegadosVisibles.map((f) => (
          <Renglon key={f.id} f={f} hoy={hoy} alEditar={setEditando}
            accion={
              <Button variante="enlace" className="faltante-boton" disabled={anotar.isPending}
                onClick={() => anotarProducto({ producto: f.producto, cantidad: f.cantidad, motivo: "agotado" }, { onError: alFallar })}>
                Volver a anotar
              </Button>
            } />
        ))}
      </ul>
      {recibidos.length > 5 && (
        <div className="faltantes-pie">
          <Button variante="enlace" onClick={() => setVerLlegados((v) => !v)}>{verLlegados ? "Ver menos" : `Ver los ${recibidos.length}`}</Button>
        </div>
      )}
    </Card>
  );

  return (
    <>
      {encabezado}
      <Anotar sugerencias={sugerencias} alAnotar={anotarProducto} guardando={anotar.isPending} movil={movil} />

      {movil ? (
        <>
          {porPedir}
          {enCamino}
          {llegados}
        </>
      ) : (
        <div className="fila">
          <div style={{ "--crece": 3, "--base": "420px" }}>{porPedir}</div>
          {(enCamino || llegados) && (
            <div style={{ "--crece": 2, "--base": "340px", display: "flex", flexDirection: "column", gap: 20 }}>
              {enCamino}
              {llegados}
            </div>
          )}
        </div>
      )}

      <BottomSheet abierto={Boolean(editando)} alCerrar={() => setEditando(null)} titulo="Editar producto">
        {editando && (
          <FormularioFaltante
            f={editando}
            alCerrar={() => setEditando(null)}
            guardar={editar.mutate}
            mover={mover.mutate}
            quitar={quitar.mutate}
            ocupado={ocupado}
          />
        )}
      </BottomSheet>

      {movil && slotSuperior && createPortal(
        <>
          <BotonIcono etiqueta="Copiar la lista por pedir" className="btn-icono-plano" onClick={copiarLista} disabled={!hayPendientes}>
            <Iconos.Copiar tam={22} />
          </BotonIcono>
          <BotonIcono etiqueta="Descargar PDF de faltantes" className="btn-icono-plano" onClick={pdf} disabled={descargando || (!hayPendientes && !pedidos.length)}>
            <Iconos.Descargar tam={22} />
          </BotonIcono>
        </>,
        slotSuperior
      )}
    </>
  );
}
