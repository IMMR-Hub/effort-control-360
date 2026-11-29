/**
 * Pantalla «Ayuda»: el manual completo con buscador, para consultar a cualquier hora.
 * No usa las props de navegación.
 */

import { ContenidoDeAyuda } from '../ayuda/ContenidoDeAyuda.js';
import type { PropsDePantalla } from '../Aplicacion.js';

export default function Ayuda(_props: PropsDePantalla): JSX.Element {
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-5 py-6">
      <div>
        <h1 className="text-lg font-semibold">Ayuda</h1>
        <p className="mt-1 text-sm text-tinta-suave">
          Escribí qué querés hacer o qué te pasó, y buscamos la respuesta en el manual.
        </p>
      </div>
      <ContenidoDeAyuda />
    </main>
  );
}
