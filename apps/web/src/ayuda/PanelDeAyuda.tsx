import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { X } from 'lucide-react';

import type { Pantalla } from '../layout/Encabezado.js';
import { Boton } from '../ui/Primitivos.jsx';
import { ContenidoDeAyuda, type ConsultaEnCurso } from './ContenidoDeAyuda.js';

/**
 * Panel lateral con la ayuda de la pantalla que se está mirando. Se cierra con Escape,
 * con «Cerrar» o tocando el fondo. El foco va al buscador al abrir (lo hace `ContenidoDeAyuda`).
 *
 * «Escribinos» (abierto o no, y lo escrito) lo guarda quien monta el panel: cerrarlo de
 * cualquiera de las tres formas no pierde el borrador, que vuelve a estar al reabrir el
 * panel mientras la página siga abierta (no se pide confirmación al cerrar).
 */
export function PanelDeAyuda({
  pantalla,
  alCerrar,
  consultaEnCurso,
  alCambiarConsulta,
}: {
  readonly pantalla: Pantalla;
  readonly alCerrar: () => void;
  readonly consultaEnCurso: ConsultaEnCurso;
  readonly alCambiarConsulta: Dispatch<SetStateAction<ConsultaEnCurso>>;
}): JSX.Element {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') alCerrar();
    };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, [alCerrar]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-tinta/40" aria-hidden="true" onClick={alCerrar} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ayuda"
        className="relative flex h-full w-full flex-col bg-lienzo shadow-1 sm:max-w-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-borde bg-superficie px-5 py-3">
          <h2 className="text-sm font-semibold text-tinta">Ayuda</h2>
          <Boton variante="fantasma" icono={X} onClick={alCerrar}>
            Cerrar
          </Boton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <ContenidoDeAyuda
            pantalla={pantalla}
            enfocarBuscador
            consultaEnCurso={consultaEnCurso}
            alCambiarConsulta={alCambiarConsulta}
          />
        </div>
      </div>
    </div>
  );
}
