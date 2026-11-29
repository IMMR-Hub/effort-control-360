import type { ManualDeAyuda } from './tipos.js';

let pendiente: Promise<ManualDeAyuda> | undefined;

/**
 * Carga el manual de ayuda la primera vez que se pide, en un archivo aparte del paquete principal
 * (carga diferida). Se guarda la promesa para no pedirlo dos veces; si falla —por ejemplo, un
 * paquete viejo después de un despliegue— se olvida, y la próxima llamada vuelve a intentar.
 */
export function cargarManual(): Promise<ManualDeAyuda> {
  if (!pendiente) {
    pendiente = import('./manual.json').then(
      (modulo) => modulo.default as unknown as ManualDeAyuda,
      (error: unknown) => {
        pendiente = undefined;
        throw error;
      },
    );
  }
  return pendiente;
}
