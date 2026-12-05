/**
 * La ficha de una persona: cuanto debe, sus botones (abono, fiado, WhatsApp,
 * PDF) y todos sus movimientos con el saldo que dejo cada uno.
 *
 * En escritorio va al lado de la lista; en el celular y la tablet ocupa la
 * pantalla, con los dos botones principales fijos abajo.
 */

import { useState } from "react";
import { createPortal } from "react-dom";

import { useApp } from "../../App.jsx";
import { descargar, mensajeDeError, verPdf } from "../../lib/api.js";
import { useFichaDeudor } from "../../lib/consultas.js";
import { NOMBRE_MEDIO, enlaceWhatsApp, fechaBreve, haceDias, mensajeRecordatorio, telefonoBonito } from "../../lib/fiados.js";
import { diasEntre } from "../../lib/fechas.js";
import { pesos, plural } from "../../lib/format.js";
import { Aviso, BotonIcono, Button, Card, CabeceraCard, CargandoCard } from "../ui/index.jsx";
import { Iconos } from "../ui/Iconos.jsx";
import { useToast } from "../ui/Toast.jsx";
import { HojaAbono, HojaAnular, HojaDeudor, HojaFiado, PillDeuda } from "./Formularios.jsx";

function Movimiento({ m, hoy, alAnular }) {
  const esFiado = m.tipo === "fiado";
  const titulo = esFiado ? m.productos : `Abono · ${NOMBRE_MEDIO[m.medio]}`;
  return (
    <li className={"mov" + (m.anulado ? " mov-anulado" : "")}>
      <span className={`mov-icono mov-${m.tipo}`} aria-hidden="true">
        {esFiado ? <Iconos.Fiados tam={16} /> : <Iconos.Check tam={16} />}
      </span>
      <span className="mov-textos">
        <span className="mov-titulo">{titulo}</span>
        <span className="mov-sub">
          {fechaBreve(m.fecha, hoy)}
          {m.nota ? ` · ${m.nota}` : ""}
          {m.anulado
            ? ` · Anulado${m.motivoAnulacion ? `: ${m.motivoAnulacion}` : ""}`
            : <> · Saldo <span className="num">{pesos(m.saldoDespues)}</span></>}
        </span>
      </span>
      <span className={"mov-monto num" + (esFiado ? "" : " mov-monto-abono")}>
        <span className="sr-only">{esFiado ? "Fiado de" : "Abono de"} </span>
        {esFiado ? pesos(m.monto) : `− ${pesos(m.monto)}`}
      </span>
      {m.anulado ? (
        <span className="mov-hueco" aria-hidden="true" />
      ) : (
        <BotonIcono etiqueta={`Anular ${esFiado ? "fiado" : "abono"} de ${pesos(m.monto)}`} className="btn-icono-plano mov-anular" onClick={() => alAnular(m)}>
          <Iconos.Cerrar />
        </BotonIcono>
      )}
    </li>
  );
}

export default function FichaDeudor({ id, alCerrar }) {
  const { tamano, slotAccion } = useApp();
  const movil = tamano === "movil";
  const escritorio = tamano === "escritorio";
  const { mostrar } = useToast();
  const consulta = useFichaDeudor(id);
  const [hoja, setHoja] = useState(null); // "fiado" | "abono" | "datos"
  const [anulando, setAnulando] = useState(null);
  const [descargando, setDescargando] = useState(false);

  const volver = !escritorio && (
    <a className="btn btn-enlace ficha-volver" href="#/fiados">
      <Iconos.Izquierda tam={16} />
      Todos los fiados
    </a>
  );

  if (!consulta.data) {
    if (consulta.isError) {
      const noExiste = consulta.error?.estado === 404;
      return (
        <div className="ficha-columna">
          {volver}
          <Aviso tono="error" role="alert"
            titulo={noExiste ? "Esa persona ya no está en la lista." : mensajeDeError(consulta.error)}
            accion={noExiste
              ? <a className="btn btn-secundario" href="#/fiados">Ver todos</a>
              : <Button variante="secundario" onClick={() => consulta.refetch()}>Intentar de nuevo</Button>} />
        </div>
      );
    }
    return (
      <div className="ficha-columna">
        {volver}
        <CargandoCard alto={220} etiqueta="Cargando la cuenta" />
        <CargandoCard alto={200} />
      </div>
    );
  }

  const { deudor: d, movimientos, hoy } = consulta.data;
  const debe = d.saldo > 0;
  const vigentes = movimientos.filter((m) => !m.anulado).length;
  const rutaPdf = `/api/fiados/deudores/${d.id}/pdf`;

  const cerrarHoja = () => setHoja(null);
  const guardado = (titulo) => (ficha) => {
    setHoja(null);
    setAnulando(null);
    const s = ficha.deudor.saldo;
    mostrar({ titulo, texto: s > 0 ? `${ficha.deudor.nombre} queda debiendo ${pesos(s)}` : `${ficha.deudor.nombre} queda al día` });
  };

  const pdf = async () => {
    setDescargando(true);
    try {
      const nombre = await descargar(rutaPdf, `fiado_${d.id}.pdf`);
      mostrar({ titulo: `Se descargó ${nombre}` });
    } catch (e) {
      mostrar({ titulo: mensajeDeError(e) });
    } finally {
      setDescargando(false);
    }
  };

  const desde = d.desde ? diasEntre(d.desde, hoy) - 1 : null;
  const detalle = !debe
    ? d.movimientos ? "No debe nada." : "Sin movimientos."
    : [
        `Debe desde ${fechaBreve(d.desde, hoy)}${desde > 1 ? ` (${haceDias(desde)})` : ""}`,
        d.ultimoAbono ? `último abono ${fechaBreve(d.ultimoAbono, hoy)}` : "no ha abonado",
      ].join(" · ");

  const botonAbono = (
    <Button variante="primario" onClick={() => setHoja("abono")} disabled={!debe}>Registrar abono</Button>
  );
  const botonFiado = (
    <Button variante={debe ? "secundario" : "primario"} icono={<Iconos.Mas />} onClick={() => setHoja("fiado")}>Agregar fiado</Button>
  );

  return (
    <div className="ficha-columna">
      {volver}

      <Card className="ficha" aria-labelledby="ficha-t">
        <div className="ficha-arriba">
          <span className="inicial inicial-grande" aria-hidden="true">{d.nombre.trim().charAt(0).toUpperCase()}</span>
          <div className="ficha-textos">
            <h2 id="ficha-t" className="ficha-nombre">{d.nombre}</h2>
            {d.telefono ? (
              <a className="ficha-telefono" href={`tel:${d.telefono}`}><Iconos.Telefono tam={14} />{telefonoBonito(d.telefono)}</a>
            ) : (
              <button type="button" className="ficha-telefono ficha-telefono-falta" onClick={() => setHoja("datos")}>Agregar celular</button>
            )}
          </div>
          <BotonIcono etiqueta="Editar nombre, celular o nota" className="btn-icono-plano" onClick={() => setHoja("datos")}>
            <Iconos.Editar tam={18} />
          </BotonIcono>
          {escritorio && (
            <BotonIcono etiqueta="Cerrar la ficha" className="btn-icono-plano" onClick={alCerrar}>
              <Iconos.Cerrar tam={18} />
            </BotonIcono>
          )}
        </div>

        <div className="ficha-saldo">
          <span className="kpi-etiqueta">{debe ? "Debe" : "Saldo"}</span>
          <span className={"detalle-monto num" + (debe ? "" : " ficha-saldo-cero")}>{pesos(d.saldo)}</span>
          <span className="ficha-detalle">{detalle}</span>
          <PillDeuda deudor={d} />
        </div>

        {d.notas && <p className="ficha-nota">{d.notas}</p>}

        {!movil && <div className="ficha-acciones">{botonAbono}{botonFiado}</div>}

        <div className="ficha-atajos">
          {debe && (
            <a className="btn btn-secundario" href={enlaceWhatsApp(mensajeRecordatorio(d), d.telefono)} target="_blank" rel="noopener noreferrer"
              title="Abre WhatsApp con el recordatorio del saldo ya escrito" aria-label="Recordar el saldo por WhatsApp">
              <Iconos.Mensaje />
              WhatsApp
            </a>
          )}
          <Button variante="secundario" icono={<Iconos.Descargar />} onClick={pdf} disabled={descargando}
            title="Descargar el estado de cuenta en PDF" aria-label="Descargar el estado de cuenta en PDF">
            PDF
          </Button>
          <Button variante="secundario" icono={<Iconos.Imprimir />} onClick={() => verPdf(rutaPdf)}
            title="Abrir el estado de cuenta para imprimirlo">
            Imprimir
          </Button>
        </div>
      </Card>

      <Card className="movs-card" aria-labelledby="movs-t">
        <CabeceraCard id="movs-t" nivel={3} titulo="Movimientos"
          subtitulo={vigentes ? `${plural(vigentes, "movimiento", "movimientos")} · fiado ${pesos(d.totalFiado)} · abonado ${pesos(d.totalAbonado)}` : "Todavía no hay movimientos."} />
        {movimientos.length > 0 && (
          <ul className="movs">
            {movimientos.map((m) => <Movimiento key={m.id} m={m} hoy={hoy} alAnular={setAnulando} />)}
          </ul>
        )}
      </Card>

      <HojaFiado abierto={hoja === "fiado"} alCerrar={cerrarHoja} deudor={d} hoy={hoy} alGuardar={guardado("Fiado anotado")} />
      <HojaAbono abierto={hoja === "abono"} alCerrar={cerrarHoja} deudor={d} hoy={hoy} alGuardar={guardado("Abono registrado")} />
      <HojaDeudor abierto={hoja === "datos"} alCerrar={cerrarHoja} deudor={d}
        alGuardar={() => { setHoja(null); mostrar({ titulo: "Datos guardados" }); }} />
      <HojaAnular movimiento={anulando} hoy={hoy} alCerrar={() => setAnulando(null)} alGuardar={guardado("Movimiento anulado")} />

      {movil && slotAccion && createPortal(
        <div className="barra-accion">
          <div className="barra-accion-botones">{botonFiado}{botonAbono}</div>
        </div>,
        slotAccion
      )}
    </div>
  );
}
