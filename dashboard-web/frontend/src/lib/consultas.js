/**
 * Consultas compartidas entre pantallas (TanStack Query).
 *
 * TanStack Query guarda cada respuesta bajo una clave (['resumen','hoy'],
 * ['cierre', fecha]...). Dos componentes que piden la misma clave comparten
 * una sola peticion, y al guardar un cierre basta con "invalidar" sus claves
 * para que todas las pantallas que lo muestran se pongan al dia solas.
 */

import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { pedir } from "./api.js";

export const clienteConsultas = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20000,
      retry: (intentos, error) => error?.estado !== 400 && error?.estado !== 503 && intentos < 2,
    },
  },
});

/** Cada 60 s: la captura del correo tarda segundos, y asi no se gastan consultas a Neon. */
export const REFRESCO_MS = 60000;

export function useResumenHoy() {
  return useQuery({
    queryKey: ["resumen", "hoy"],
    queryFn: ({ signal }) => pedir("/api/resumen/hoy", { signal }),
    refetchInterval: REFRESCO_MS,
  });
}

/** Los pagos de hoy, para "¿Ya llegó el pago?" (se filtra en el navegador, al instante). */
export function usePagosDeHoy() {
  return useQuery({
    queryKey: ["pagos", "hoy", "busqueda"],
    queryFn: ({ signal }) => pedir("/api/pagos?periodo=hoy&limite=200", { signal }),
    refetchInterval: REFRESCO_MS,
  });
}

export function useConfiguracion() {
  return useQuery({
    queryKey: ["configuracion"],
    queryFn: ({ signal }) => pedir("/api/configuracion", { signal }),
    staleTime: 5 * 60000,
  });
}

export function useGuardarConfiguracion() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: (cambios) => pedir("/api/configuracion", { metodo: "PUT", cuerpo: cambios }),
    // Se pinta el cambio antes de que conteste el servidor (un switch que
    // tarda un segundo en moverse parece roto) y se deshace si falla.
    onMutate: async (cambios) => {
      await cliente.cancelQueries({ queryKey: ["configuracion"] });
      const anterior = cliente.getQueryData(["configuracion"]);
      if (anterior) {
        cliente.setQueryData(["configuracion"], {
          ...anterior,
          ...cambios,
          avisos: { ...anterior.avisos, ...(cambios.avisos || {}) },
        });
      }
      return { anterior };
    },
    onError: (_error, _cambios, contexto) => {
      if (contexto?.anterior) cliente.setQueryData(["configuracion"], contexto.anterior);
    },
    onSuccess: (datos) => {
      cliente.setQueryData(["configuracion"], datos);
      cliente.invalidateQueries({ queryKey: ["resumen"] });
    },
  });
}

/**
 * Fiados: totales y todas las personas. La comparten la pantalla de Fiados, el
 * formulario (para sugerir nombres) y la tarjeta "Te deben" del Resumen.
 */
export function useFiados() {
  return useQuery({
    queryKey: ["fiados", "lista"],
    queryFn: ({ signal }) => pedir("/api/fiados", { signal }),
  });
}

export function useFichaDeudor(id) {
  return useQuery({
    queryKey: ["fiados", "deudor", id],
    queryFn: ({ signal }) => pedir(`/api/fiados/deudores/${id}`, { signal }),
    enabled: Boolean(id),
  });
}

/**
 * Las tres escrituras de fiados responden con la ficha completa de la
 * persona, ya recalculada: se guarda tal cual y se refresca lo que depende de
 * ella (la lista, el Resumen y el cierre del dia, que muestra los abonos).
 */
function useEscrituraFiados(mutationFn) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (ficha) => {
      cliente.setQueryData(["fiados", "deudor", ficha.deudor.id], ficha);
      cliente.invalidateQueries({ queryKey: ["fiados", "lista"] });
      cliente.invalidateQueries({ queryKey: ["cierre"] });
    },
  });
}

export function useAnotarMovimiento() {
  return useEscrituraFiados((cuerpo) => pedir("/api/fiados/movimientos", { metodo: "POST", cuerpo }));
}

export function useAnularMovimiento() {
  return useEscrituraFiados(({ id, motivo }) =>
    pedir(`/api/fiados/movimientos/${id}/anular`, { metodo: "POST", cuerpo: { motivo } })
  );
}

export function useEditarDeudor() {
  return useEscrituraFiados(({ id, ...datos }) =>
    pedir(`/api/fiados/deudores/${id}`, { metodo: "PUT", cuerpo: datos })
  );
}

export function useFaltantes() {
  return useQuery({
    queryKey: ["faltantes"],
    queryFn: ({ signal }) => pedir("/api/faltantes", { signal }),
  });
}

/** Cualquier cambio en faltantes: al terminar se vuelve a pedir la lista. */
export function useEscrituraFaltantes(mutationFn) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (datos) => {
      // Mover de estado ya devuelve la lista entera: se pinta sin esperar.
      if (datos?.pendientes) cliente.setQueryData(["faltantes"], datos);
      else cliente.invalidateQueries({ queryKey: ["faltantes"] });
    },
  });
}

export function useCaptura() {
  return useQuery({
    queryKey: ["captura"],
    queryFn: ({ signal }) => pedir("/api/captura", { signal }),
    refetchInterval: REFRESCO_MS,
  });
}
