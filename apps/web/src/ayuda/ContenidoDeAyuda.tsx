import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';

import type { Pantalla } from '../layout/Encabezado.js';
import { useSesion } from '../contexts/SesionContext.js';
import { FormularioDeConsulta } from '../pantallas/seguimiento/FormularioDeConsulta.js';
import { Boton, CampoTexto, EncabezadoTarjeta, Tarjeta } from '../ui/Primitivos.jsx';
import { buscar, seccionesDePantalla, tienePalabrasUtiles, type ResultadoDeAyuda } from './buscar.js';
import { cargarManual } from './cargarManual.js';
import { TextoConMarcado } from './TextoConMarcado.js';
import type { BloqueDeAyuda, EntradaDeAyuda, ManualDeAyuda, SeccionDeAyuda } from './tipos.js';

/** Lo que se está leyendo en el visor; `null` es la lista o los resultados. */
type Vista = { readonly tipo: 'seccion' | 'entrada'; readonly id: string } | null;

type Carga =
  | { readonly estado: 'cargando' }
  | { readonly estado: 'error' }
  | { readonly estado: 'listo'; readonly manual: ManualDeAyuda };

function Bloque({ bloque, titulo }: { readonly bloque: BloqueDeAyuda; readonly titulo: string }): JSX.Element {
  switch (bloque.tipo) {
    case 'subtitulo':
      return (
        <h3 className="pt-2 text-sm font-semibold text-tinta">
          <TextoConMarcado texto={bloque.texto} />
        </h3>
      );
    case 'parrafo':
      return (
        <p className="text-sm text-tinta-suave">
          <TextoConMarcado texto={bloque.texto} />
        </p>
      );
    case 'puntos':
      return (
        <ul className="list-disc space-y-1 pl-5 text-sm text-tinta-suave">
          {bloque.items.map((item, i) => (
            <li key={i}>
              <TextoConMarcado texto={item} />
            </li>
          ))}
        </ul>
      );
    case 'tabla':
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <tbody>
              {bloque.filas.map((fila, i) => {
                const esEncabezado = bloque.encabezado && i === 0;
                return (
                  <tr key={i} className="border-b border-borde align-top">
                    {fila.map((celda, j) =>
                      esEncabezado ? (
                        <th key={j} scope="col" className="bg-superficie-tenue px-2 py-1.5 text-xs font-semibold text-tinta">
                          <TextoConMarcado texto={celda} />
                        </th>
                      ) : (
                        <td key={j} className="px-2 py-1.5 text-tinta-suave">
                          <TextoConMarcado texto={celda} />
                        </td>
                      ),
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    case 'imagen':
      return (
        <img
          src={`/ayuda/${bloque.archivo}`}
          alt={titulo}
          loading="lazy"
          className="w-full rounded border border-borde"
        />
      );
    case 'recuadro':
      return (
        <div className="space-y-2 rounded border border-borde border-l-4 border-l-marca-600 bg-superficie-tenue p-3">
          {bloque.bloques.map((b, i) => (
            <Bloque key={i} bloque={b} titulo={titulo} />
          ))}
        </div>
      );
  }
}

function ListaDeEntradas({
  entradas,
  alElegir,
}: {
  readonly entradas: readonly EntradaDeAyuda[];
  readonly alElegir: (id: string) => void;
}): JSX.Element {
  return (
    <ul className="divide-y divide-borde">
      {entradas.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            onClick={() => alElegir(e.id)}
            className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left text-sm text-tinta hover:text-marca-600"
          >
            <TextoConMarcado texto={e.titulo} />
            <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function SeccionVisible({
  seccion,
  manual,
  alElegirEntrada,
}: {
  readonly seccion: SeccionDeAyuda;
  readonly manual: ManualDeAyuda;
  readonly alElegirEntrada: (id: string) => void;
}): JSX.Element {
  const entradas = manual.entradas.filter((e) => seccion.entradas.includes(e.id));
  return (
    <Tarjeta className="space-y-3 px-5 py-4">
      <h3 className="text-base font-semibold text-tinta">
        <TextoConMarcado texto={seccion.titulo} />
      </h3>
      {seccion.bloques.map((b, i) => (
        <Bloque key={i} bloque={b} titulo={seccion.titulo} />
      ))}
      {entradas.length > 0 && <ListaDeEntradas entradas={entradas} alElegir={alElegirEntrada} />}
    </Tarjeta>
  );
}

/**
 * «Escribinos»: lo que la persona no encontró en el manual se lo manda a dirección
 * con el mismo formulario de «Nueva consulta» de Seguimiento → Equipo.
 */
function Escribinos({ introduccion }: { readonly introduccion?: string }): JSX.Element {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-tinta-suave">{introduccion ?? '¿No encontraste la respuesta?'}</p>
      {abierto ? (
        <Tarjeta>
          <FormularioDeConsulta alCancelar={() => setAbierto(false)} />
        </Tarjeta>
      ) : (
        <div>
          <Boton variante="primario" onClick={() => setAbierto(true)}>
            Escribinos
          </Boton>
        </div>
      )}
    </div>
  );
}

export function ContenidoDeAyuda({
  pantalla,
  enfocarBuscador = false,
}: {
  readonly pantalla?: Pantalla;
  /** El panel lateral manda el foco al buscador al abrirse. */
  readonly enfocarBuscador?: boolean;
}): JSX.Element {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [consulta, setConsulta] = useState('');
  const [vista, setVista] = useState<Vista>(null);
  const { sesion } = useSesion();
  // Dirección es quien recibe las consultas: no se escribe a sí misma.
  const puedeEscribir = sesion != null && sesion.rol !== 'direccion';

  useEffect(() => {
    let vigente = true;
    cargarManual().then(
      (manual) => {
        if (vigente) setCarga({ estado: 'listo', manual });
      },
      () => {
        if (vigente) setCarga({ estado: 'error' });
      },
    );
    return () => {
      vigente = false;
    };
  }, []);

  const manual = carga.estado === 'listo' ? carga.manual : undefined;
  const resultados = useMemo<readonly ResultadoDeAyuda[]>(
    () => (manual ? buscar(manual, consulta) : []),
    [manual, consulta],
  );

  if (carga.estado === 'error') {
    return <p className="text-sm text-critico">No se pudo cargar la ayuda. Recargá la página.</p>;
  }
  if (!manual) {
    return <p className="text-sm text-tinta-tenue">Cargando la ayuda…</p>;
  }

  const elegirEntrada = (id: string) => setVista({ tipo: 'entrada', id });
  const elegirSeccion = (id: string) => setVista({ tipo: 'seccion', id });

  const buscador = (
    <CampoTexto
      id="buscador-de-ayuda"
      etiqueta="¿Cómo hago…?"
      type="search"
      value={consulta}
      placeholder="Por ejemplo: subí un archivo y no aparece"
      autoFocus={enfocarBuscador}
      onChange={(e: { target: { value: string } }) => {
        setConsulta(e.target.value);
        setVista(null);
      }}
    />
  );

  // Visor: una sección o una pregunta/término, con «Volver» a la lista o a la búsqueda.
  if (vista) {
    const volver = (
      <div>
        <Boton variante="fantasma" icono={ArrowLeft} onClick={() => setVista(null)}>
          Volver
        </Boton>
      </div>
    );
    if (vista.tipo === 'entrada') {
      const entrada = manual.entradas.find((e) => e.id === vista.id);
      return (
        <div className="space-y-4">
          {buscador}
          {volver}
          {entrada && (
            <Tarjeta className="space-y-2 px-5 py-4">
              <h3 className="text-base font-semibold text-tinta">
                <TextoConMarcado texto={entrada.titulo} />
              </h3>
              <p className="text-sm text-tinta-suave">
                <TextoConMarcado texto={entrada.texto} />
              </p>
            </Tarjeta>
          )}
        </div>
      );
    }
    const seccion = manual.secciones.find((s) => s.id === vista.id);
    return (
      <div className="space-y-4">
        {buscador}
        {volver}
        {seccion && <SeccionVisible seccion={seccion} manual={manual} alElegirEntrada={elegirEntrada} />}
      </div>
    );
  }

  const preguntas = manual.entradas.filter((e) => e.tipo === 'pregunta');
  const preguntasFrecuentes = (
    <Tarjeta>
      <EncabezadoTarjeta titulo="Preguntas frecuentes" />
      <div className="px-5">
        <ListaDeEntradas entradas={preguntas} alElegir={elegirEntrada} />
      </div>
    </Tarjeta>
  );

  const hayConsulta = consulta.trim().length > 0 && tienePalabrasUtiles(consulta);

  if (hayConsulta && resultados.length > 0) {
    return (
      <div className="space-y-4">
        {buscador}
        <Tarjeta>
          <EncabezadoTarjeta titulo="Resultados" />
          <ul aria-label="Resultados" className="divide-y divide-borde px-5">
            {resultados.map((r) => (
              <li key={`${r.tipo}:${r.id}`}>
                <button
                  type="button"
                  onClick={() => setVista({ tipo: r.tipo, id: r.id })}
                  className="w-full py-3 text-left hover:text-marca-600"
                >
                  <span className="block text-sm font-medium text-tinta">
                    <TextoConMarcado texto={r.titulo} />
                  </span>
                  <span className="mt-0.5 block text-xs text-tinta-tenue">{r.fragmento}</span>
                </button>
              </li>
            ))}
          </ul>
        </Tarjeta>
        {puedeEscribir && <Escribinos />}
      </div>
    );
  }

  if (hayConsulta) {
    return (
      <div className="space-y-4">
        {buscador}
        {puedeEscribir ? (
          <Escribinos introduccion={`No encontré nada para «${consulta.trim()}». Probá con otras palabras o escribinos.`} />
        ) : (
          <p className="text-sm text-tinta-suave">{`No encontré nada para «${consulta.trim()}». Probá con otras palabras.`}</p>
        )}
        {preguntasFrecuentes}
      </div>
    );
  }

  const deLaPantalla = pantalla ? seccionesDePantalla(manual, pantalla) : [];
  return (
    <div className="space-y-4">
      {buscador}
      {deLaPantalla.map((s) => (
        <SeccionVisible key={s.id} seccion={s} manual={manual} alElegirEntrada={elegirEntrada} />
      ))}
      <Tarjeta>
        <EncabezadoTarjeta titulo={pantalla ? 'Todo el manual' : 'Índice'} />
        <ul aria-label="Índice de la ayuda" className="divide-y divide-borde px-5">
          {manual.secciones.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => elegirSeccion(s.id)}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm text-tinta hover:text-marca-600"
              >
                <TextoConMarcado texto={s.titulo} />
                <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      </Tarjeta>
      {!pantalla && preguntasFrecuentes}
    </div>
  );
}
