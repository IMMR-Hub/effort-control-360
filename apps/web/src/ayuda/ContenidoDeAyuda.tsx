import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';

import type { Pantalla } from '../layout/Encabezado.js';
import { useSesion } from '../contexts/SesionContext.js';
import { ROLES_QUE_CONSULTAN } from '../pantallas/seguimiento/comun.js';
import {
  BORRADOR_VACIO,
  FormularioDeConsulta,
  type BorradorDeConsulta,
} from '../pantallas/seguimiento/FormularioDeConsulta.js';
import { Boton, CampoTexto, EncabezadoTarjeta, Tarjeta } from '../ui/Primitivos.jsx';
import { buscar, seccionesDePantalla, tienePalabrasUtiles, type ResultadoDeAyuda } from './buscar.js';
import { cargarManual } from './cargarManual.js';
import { TextoConMarcado } from './TextoConMarcado.js';
import type { BloqueDeAyuda, EntradaDeAyuda, ManualDeAyuda, SeccionDeAyuda } from './tipos.js';

/** Lo que se está leyendo en el visor; `null` es la lista o los resultados. */
type Vista = { readonly tipo: 'seccion' | 'entrada'; readonly id: string } | null;

/**
 * «Escribinos» abierto o no, y lo escrito. Vive en `ContenidoDeAyuda` (o más arriba, en el
 * panel «?») y no en el formulario: así sobrevive a cambiar o borrar la búsqueda y a abrir
 * un resultado y volver, que cambian lo que se muestra debajo del buscador.
 */
export interface ConsultaEnCurso extends BorradorDeConsulta {
  readonly abierta: boolean;
}

export const SIN_CONSULTA: ConsultaEnCurso = { abierta: false, ...BORRADOR_VACIO };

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
 * con el mismo formulario de «Nueva consulta» de Seguimiento → Equipo. Este es solo
 * el botón: el formulario abierto se muestra siempre en el mismo lugar, debajo del
 * buscador (ver `ContenidoDeAyuda`).
 */
function Escribinos({
  introduccion,
  abierta,
  alAbrir,
}: {
  readonly introduccion?: string;
  readonly abierta: boolean;
  readonly alAbrir: () => void;
}): JSX.Element | null {
  // Con el formulario ya abierto, «¿No encontraste la respuesta?» sin botón no dice nada.
  if (abierta && !introduccion) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-tinta-suave">{introduccion ?? '¿No encontraste la respuesta?'}</p>
      {!abierta && (
        <div>
          <Boton variante="primario" onClick={alAbrir}>
            Escribinos
          </Boton>
        </div>
      )}
    </div>
  );
}

/**
 * Siempre a la vista, sin tener que buscar antes (2026-12-03, Daniel: «lo que no veo es el
 * apartado debajo del signo de ?, para que puedan reportar una falla o una consulta que no
 * está dentro del manual»). Antes «Escribinos» aparecía solo después de una búsqueda.
 * Dirección no se escribe a sí misma: ve adónde le llega lo que manda el equipo.
 */
function ReportarFallaOConsulta({
  puedeEscribir,
  abierta,
  alAbrir,
}: {
  readonly puedeEscribir: boolean;
  readonly abierta: boolean;
  readonly alAbrir: () => void;
}): JSX.Element | null {
  if (puedeEscribir && abierta) return null;
  return (
    <div className="space-y-2 rounded border border-borde border-l-4 border-l-marca-600 bg-superficie-tenue p-3">
      <p className="text-sm font-semibold text-tinta">¿Una falla o una duda que no está en el manual?</p>
      {puedeEscribir ? (
        <>
          <p className="text-sm text-tinta-suave">
            Contala con tus palabras. Le llega a dirección y la respuesta la ves en Seguimiento → Equipo.
          </p>
          <div>
            <Boton variante="primario" onClick={alAbrir}>
              Escribinos
            </Boton>
          </div>
        </>
      ) : (
        <p className="text-sm text-tinta-suave">
          El equipo la manda desde acá con «Escribinos», y te llegan a Seguimiento → Equipo.
        </p>
      )}
    </div>
  );
}

export function ContenidoDeAyuda({
  pantalla,
  enfocarBuscador = false,
  consultaEnCurso,
  alCambiarConsulta,
}: {
  readonly pantalla?: Pantalla;
  /** El panel lateral manda el foco al buscador al abrirse. */
  readonly enfocarBuscador?: boolean;
  /**
   * «Escribinos» guardado afuera (el panel «?» lo guarda en `AppShell` para que cerrar el
   * panel no lo pierda); va junto con `alCambiarConsulta`. Sin estas props se guarda acá.
   */
  readonly consultaEnCurso?: ConsultaEnCurso;
  readonly alCambiarConsulta?: Dispatch<SetStateAction<ConsultaEnCurso>>;
}): JSX.Element {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [consulta, setConsulta] = useState('');
  const [vista, setVista] = useState<Vista>(null);
  const [consultaPropia, setConsultaPropia] = useState<ConsultaEnCurso>(SIN_CONSULTA);
  const controlada = consultaEnCurso !== undefined && alCambiarConsulta !== undefined;
  const enCurso = controlada ? consultaEnCurso : consultaPropia;
  const cambiarConsulta = controlada ? alCambiarConsulta : setConsultaPropia;
  const { sesion } = useSesion();
  // Escriben los roles con `consulta: crear`; dirección es quien las recibe y no se escribe a sí misma.
  const puedeEscribir = ROLES_QUE_CONSULTAN.has(sesion?.rol ?? '');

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

  const abrirConsulta = () => cambiarConsulta((c) => ({ ...c, abierta: true }));

  // El formulario abierto va SIEMPRE en el mismo lugar, debajo del buscador, cualquiera sea lo
  // que se muestre abajo: React no lo desmonta al cambiar la búsqueda ni al abrir un resultado y
  // volver. «Cerrar» lo oculta y conserva lo escrito.
  const formulario =
    puedeEscribir && enCurso.abierta ? (
      <Tarjeta>
        <FormularioDeConsulta
          borrador={{ texto: enCurso.texto, clienteId: enCurso.clienteId }}
          alCambiarBorrador={(borrador) => cambiarConsulta((c) => ({ ...c, ...borrador }))}
          alCancelar={() => cambiarConsulta((c) => ({ ...c, abierta: false }))}
          enfocarAlAbrir
        />
      </Tarjeta>
    ) : null;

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

  /** Lo que va debajo del buscador (y del formulario, si está abierto). */
  function cuerpo(manualListo: ManualDeAyuda): JSX.Element {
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
        const entrada = manualListo.entradas.find((e) => e.id === vista.id);
        return (
          <>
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
          </>
        );
      }
      const seccion = manualListo.secciones.find((s) => s.id === vista.id);
      return (
        <>
          {volver}
          {seccion && <SeccionVisible seccion={seccion} manual={manualListo} alElegirEntrada={elegirEntrada} />}
        </>
      );
    }

    if (hayConsulta && resultados.length > 0) {
      return (
        <>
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
          {puedeEscribir && <Escribinos abierta={enCurso.abierta} alAbrir={abrirConsulta} />}
        </>
      );
    }

    if (hayConsulta) {
      return (
        <>
          {puedeEscribir ? (
            <Escribinos
              introduccion={`No encontré nada para «${consulta.trim()}». Probá con otras palabras o escribinos.`}
              abierta={enCurso.abierta}
              alAbrir={abrirConsulta}
            />
          ) : (
            <p className="text-sm text-tinta-suave">{`No encontré nada para «${consulta.trim()}». Probá con otras palabras.`}</p>
          )}
          {preguntasFrecuentes}
        </>
      );
    }

    const deLaPantalla = pantalla ? seccionesDePantalla(manualListo, pantalla) : [];
    return (
      <>
        <ReportarFallaOConsulta puedeEscribir={puedeEscribir} abierta={enCurso.abierta} alAbrir={abrirConsulta} />
        {deLaPantalla.map((s) => (
          <SeccionVisible key={s.id} seccion={s} manual={manualListo} alElegirEntrada={elegirEntrada} />
        ))}
        <Tarjeta>
          <EncabezadoTarjeta titulo={pantalla ? 'Todo el manual' : 'Índice'} />
          <ul aria-label="Índice de la ayuda" className="divide-y divide-borde px-5">
            {manualListo.secciones.map((s) => (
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
      </>
    );
  }

  // Buscador y formulario en posiciones fijas (0 y 1); el resto, en un contenedor propio.
  return (
    <div className="space-y-4">
      {buscador}
      {formulario}
      <div className="space-y-4">{cuerpo(manual)}</div>
    </div>
  );
}
