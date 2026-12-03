/**
 * Lleva la pantalla hasta un formulario recién abierto y deja el cursor en su
 * primer campo.
 *
 * Por qué existe (2026-12-03, Daniel con Ariana Campos en Equipo): los
 * formularios de alta y edición se dibujan DEBAJO de la tabla. Con 12 usuarios
 * —o 88 clientes— quedaban fuera de la pantalla, y apretar «Editar» parecía no
 * hacer nada. `clave` vuelve a desplazar cuando se pasa de editar una fila a
 * otra sin cerrar el formulario.
 */
import { useEffect, useRef } from 'react';

export function useMostrarAlAbrir<T extends HTMLElement>(abierto: boolean, clave?: unknown) {
  const referencia = useRef<T>(null);
  useEffect(() => {
    if (!abierto) return;
    const elemento = referencia.current;
    if (!elemento) return;
    // `scrollIntoView` no existe en jsdom; en el navegador sí.
    elemento.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    const primerCampo = elemento.querySelector<HTMLElement>(
      'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])',
    );
    primerCampo?.focus({ preventScroll: true });
  }, [abierto, clave]);
  return referencia;
}
