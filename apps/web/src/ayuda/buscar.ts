/**
 * Buscador de la ayuda: sin IA, sin red, sin expresiones regulares armadas
 * con lo que escribe la persona. Las palabras se comparan por listas de
 * palabras y con `startsWith`, así que una consulta como «(*?[» no puede
 * romper nada.
 */

import type { Pantalla } from '../layout/Encabezado.js';
import type { BloqueDeAyuda, ManualDeAyuda, SeccionDeAyuda } from './tipos.js';

export interface ResultadoDeAyuda {
  readonly tipo: 'seccion' | 'entrada';
  readonly id: string;
  readonly seccionId: string;
  readonly titulo: string;
  readonly fragmento: string;
  readonly puntaje: number;
}

const MAXIMO_POR_DEFECTO = 8;
const LARGO_MAXIMO_DE_FRAGMENTO = 160;
const LARGO_DE_VENTANA = 150;

/** Palabras que no ayudan a buscar (ya normalizadas, sin tildes). */
const PALABRAS_VACIAS: ReadonlySet<string> = new Set([
  'como', 'hago', 'hacer', 'que', 'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una',
  'y', 'o', 'a', 'en', 'para', 'por', 'con', 'se', 'me', 'mi', 'no', 'es', 'lo', 'al',
]);

/** Sinónimos en ambos sentidos, ya normalizados. */
const SINONIMOS: ReadonlyMap<string, readonly string[]> = (() => {
  const pares: readonly (readonly [string, string])[] = [
    ['clave', 'contrasena'],
    ['celular', 'telefono'],
    ['archivo', 'documento'],
    ['subir', 'cargar'],
    ['subi', 'cargar'],
    ['borrar', 'eliminar'],
  ];
  const mapa = new Map<string, string[]>();
  for (const [a, b] of pares) {
    mapa.set(a, [...(mapa.get(a) ?? []), b]);
    mapa.set(b, [...(mapa.get(b) ?? []), a]);
  }
  return mapa;
})();

const PESO_TITULO = 5;
const PESO_SUBTITULO = 3;
const PESO_TEXTO = 1;

/** Minúsculas, sin diacríticos y con espacios simples. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Quita `<b>`, `</b>`, `<i>`, `</i>` y cambia `<br/>` por un espacio. */
export function textoPlano(marcado: string): string {
  return marcado.replace(/<br\/>/g, ' ').replace(/<\/?[bi]>/g, '');
}

/** Palabras (letras y dígitos) de un texto ya normalizado. */
function palabrasDe(normalizado: string): string[] {
  return normalizado.split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 0);
}

/** Una palabra del texto coincide con la buscada (o con un sinónimo). */
function coincide(palabraDeTexto: string, buscada: string): boolean {
  return buscada.length >= 4 ? palabraDeTexto.startsWith(buscada) : palabraDeTexto === buscada;
}

/** La palabra buscada junto con sus sinónimos. */
function variantes(palabra: string): readonly string[] {
  return [palabra, ...(SINONIMOS.get(palabra) ?? [])];
}

function algunaCoincide(palabrasDeTexto: readonly string[], buscadas: readonly string[]): boolean {
  return palabrasDeTexto.some((p) => buscadas.some((b) => coincide(p, b)));
}

/** Una parte de texto de una unidad, con el peso que le toca. */
interface Parte {
  readonly plano: string;
  readonly palabras: readonly string[];
  readonly peso: number;
}

interface Unidad {
  readonly tipo: 'seccion' | 'entrada';
  readonly id: string;
  readonly seccionId: string;
  readonly titulo: string;
  /** La primera parte es siempre el título. */
  readonly partes: readonly Parte[];
  /** Orden de aparición, para desempatar de forma estable. */
  readonly orden: number;
}

function parteDe(marcado: string, peso: number): Parte {
  const plano = textoPlano(marcado);
  return { plano, palabras: palabrasDe(normalizar(plano)), peso };
}

function partesDeBloques(bloques: readonly BloqueDeAyuda[]): Parte[] {
  const partes: Parte[] = [];
  for (const b of bloques) {
    switch (b.tipo) {
      case 'subtitulo':
        partes.push(parteDe(b.texto, PESO_SUBTITULO));
        break;
      case 'parrafo':
        partes.push(parteDe(b.texto, PESO_TEXTO));
        break;
      case 'puntos':
        for (const item of b.items) partes.push(parteDe(item, PESO_TEXTO));
        break;
      case 'tabla':
        for (const fila of b.filas) for (const celda of fila) partes.push(parteDe(celda, PESO_TEXTO));
        break;
      case 'recuadro':
        partes.push(...partesDeBloques(b.bloques));
        break;
      case 'imagen':
        break;
    }
  }
  return partes;
}

function construirUnidades(manual: ManualDeAyuda): Unidad[] {
  const unidades: Unidad[] = [];
  let orden = 0;
  for (const s of manual.secciones) {
    if (s.tipo !== 'contenido') continue;
    unidades.push({
      tipo: 'seccion',
      id: s.id,
      seccionId: s.id,
      titulo: s.titulo,
      partes: [parteDe(s.titulo, PESO_TITULO), ...partesDeBloques(s.bloques)],
      orden: orden++,
    });
  }
  for (const e of manual.entradas) {
    unidades.push({
      tipo: 'entrada',
      id: e.id,
      seccionId: e.seccionId,
      titulo: e.titulo,
      partes: [parteDe(e.titulo, PESO_TITULO), parteDe(e.texto, PESO_TEXTO)],
      orden: orden++,
    });
  }
  return unidades;
}

const UNIDADES_POR_MANUAL = new WeakMap<ManualDeAyuda, readonly Unidad[]>();

/** Las unidades se arman una vez por manual, no en cada tecla. */
function unidadesDe(manual: ManualDeAyuda): readonly Unidad[] {
  let unidades = UNIDADES_POR_MANUAL.get(manual);
  if (!unidades) {
    unidades = construirUnidades(manual);
    UNIDADES_POR_MANUAL.set(manual, unidades);
  }
  return unidades;
}

/** Palabras de la consulta, normalizadas y sin las vacías. */
function palabrasDeConsulta(consulta: string): string[] {
  return palabrasDe(normalizar(consulta)).filter((p) => !PALABRAS_VACIAS.has(p));
}

/** La consulta trae al menos una palabra que sirve para buscar (no solo «cómo hago»). */
export function tienePalabrasUtiles(consulta: string): boolean {
  return palabrasDeConsulta(consulta).length > 0;
}

function puntajeDe(unidad: Unidad, palabras: readonly string[]): number {
  let total = 0;
  for (const palabra of palabras) {
    const buscadas = variantes(palabra);
    for (const parte of unidad.partes) {
      if (algunaCoincide(parte.palabras, buscadas)) total += parte.peso;
    }
  }
  return total;
}

/** Recorta alrededor de `desde` sin partir palabras. */
function recortar(plano: string, desde: number): string {
  if (plano.length <= LARGO_MAXIMO_DE_FRAGMENTO) return plano;
  let inicio = Math.max(0, desde - 40);
  if (inicio > 0) {
    const espacio = plano.indexOf(' ', inicio);
    inicio = espacio === -1 || espacio > desde ? inicio : espacio + 1;
  }
  let fin = Math.min(plano.length, inicio + LARGO_DE_VENTANA);
  if (fin < plano.length) {
    const espacio = plano.lastIndexOf(' ', fin);
    if (espacio > inicio) fin = espacio;
  }
  const cuerpo = plano.slice(inicio, fin).trim();
  return `${inicio > 0 ? '…' : ''}${cuerpo}${fin < plano.length ? '…' : ''}`;
}

/** El fragmento sale del texto (el título ya se muestra aparte), con sus tildes. */
function fragmentoDe(unidad: Unidad, palabras: readonly string[]): string {
  const buscadas = palabras.flatMap(variantes);
  const partesDeTexto = unidad.partes.slice(1);
  for (const parte of partesDeTexto) {
    for (const m of parte.plano.matchAll(/[\p{L}\p{N}]+/gu)) {
      const palabra = normalizar(m[0]);
      if (buscadas.some((b) => coincide(palabra, b))) {
        return recortar(parte.plano, m.index ?? 0);
      }
    }
  }
  return recortar(partesDeTexto[0]?.plano ?? '', 0);
}

/**
 * Busca en las secciones de contenido y en todas las entradas. Gana el
 * puntaje más alto; a igual puntaje, la entrada antes que la sección.
 */
export function buscar(
  manual: ManualDeAyuda,
  consulta: string,
  maximo: number = MAXIMO_POR_DEFECTO,
): readonly ResultadoDeAyuda[] {
  const palabras = palabrasDeConsulta(consulta);
  if (palabras.length === 0) return [];

  return unidadesDe(manual)
    .map((u) => ({ u, puntaje: puntajeDe(u, palabras) }))
    .filter((x) => x.puntaje > 0)
    .sort((a, b) => {
      if (b.puntaje !== a.puntaje) return b.puntaje - a.puntaje;
      if (a.u.tipo !== b.u.tipo) return a.u.tipo === 'entrada' ? -1 : 1;
      return a.u.orden - b.u.orden;
    })
    .slice(0, Math.max(0, maximo))
    .map(({ u, puntaje }) => ({
      tipo: u.tipo,
      id: u.id,
      seccionId: u.seccionId,
      titulo: u.titulo,
      fragmento: fragmentoDe(u, palabras),
      puntaje,
    }));
}

/** Las secciones de una pantalla, en el orden del manual. */
export function seccionesDePantalla(manual: ManualDeAyuda, pantalla: Pantalla): readonly SeccionDeAyuda[] {
  return manual.secciones.filter((s) => s.pantalla === pantalla);
}
