/**
 * Filtro «Terminación de RUC» de Seguimiento (Clientes y Pendientes).
 *
 * Pedido del equipo en la reunión del 2026-12-02 (vía Daniel): la DNIT vence
 * cada obligación según la terminación del RUC, y el seguimiento se organiza
 * igual — primero los clientes que vencen antes. La terminación es la de
 * `terminacionDeRuc` de `@effort/core` (la última cifra del NÚMERO, sin el
 * dígito verificador: `80007729-6` termina en 9), la misma que usa el
 * calendario de vencimientos. Una sola definición.
 *
 * Filtra lo que ya se trajo del servidor: no abre ningún acceso nuevo. Un
 * cliente con «RUC pendiente», o algo sin cliente, no tiene terminación: con
 * una terminación elegida no entra.
 */

import { terminacionDeRuc } from '@effort/core';

import { CampoSelect } from './Primitivos.jsx';

/** `''` = todas; si no, la cifra `'0'`…`'9'`. */
export type FiltroDeTerminacion = string;

export const TODAS_LAS_TERMINACIONES: FiltroDeTerminacion = '';

/** La terminación de cada cliente, o `null` si no tiene RUC o no se puede leer. */
export function terminacionesDeClientes(
  clientes: readonly { readonly id: string; readonly ruc: string | null }[],
): ReadonlyMap<string, number | null> {
  return new Map(
    clientes.map((cliente) => {
      if (!cliente.ruc) return [cliente.id, null];
      try {
        return [cliente.id, terminacionDeRuc(cliente.ruc)];
      } catch {
        return [cliente.id, null];
      }
    }),
  );
}

export function coincideConTerminacion(
  clienteId: string | null | undefined,
  filtro: FiltroDeTerminacion,
  terminaciones: ReadonlyMap<string, number | null>,
): boolean {
  if (filtro === TODAS_LAS_TERMINACIONES) return true;
  if (!clienteId) return false;
  return terminaciones.get(clienteId) === Number(filtro);
}

/** « · RUC terminado en 3» para la descripción de una tabla, o `''` si son todas. */
export function sufijoDeTerminacion(filtro: FiltroDeTerminacion): string {
  return filtro === TODAS_LAS_TERMINACIONES ? '' : ` · RUC terminado en ${filtro}`;
}

/** «Terminación de RUC: 3» para la línea de filtros del Excel, o nada si son todas. */
export function filtroDeTerminacionEnPalabras(filtro: FiltroDeTerminacion): string[] {
  return filtro === TODAS_LAS_TERMINACIONES ? [] : [`Terminación de RUC: ${filtro}`];
}

const OPCIONES = [
  { valor: TODAS_LAS_TERMINACIONES, etiqueta: 'Todas' },
  ...Array.from({ length: 10 }, (_, cifra) => ({ valor: String(cifra), etiqueta: `Termina en ${cifra}` })),
];

export function FiltroDeTerminacionSelector({
  id,
  valor,
  onCambiar,
}: {
  readonly id: string;
  readonly valor: FiltroDeTerminacion;
  readonly onCambiar: (valor: FiltroDeTerminacion) => void;
}) {
  return (
    <CampoSelect
      id={id}
      etiqueta="Terminación de RUC"
      value={valor}
      onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onCambiar(e.target.value)}
      opciones={OPCIONES}
    />
  );
}
