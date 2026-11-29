import type { Pantalla } from '../layout/Encabezado.js';

export type BloqueDeAyuda =
  | { readonly tipo: 'subtitulo'; readonly texto: string }
  | { readonly tipo: 'parrafo'; readonly texto: string }
  | { readonly tipo: 'puntos'; readonly items: readonly string[] }
  | { readonly tipo: 'tabla'; readonly filas: readonly (readonly string[])[]; readonly encabezado: boolean }
  | { readonly tipo: 'imagen'; readonly archivo: string } // nombre .webp dentro de /ayuda/
  | { readonly tipo: 'recuadro'; readonly bloques: readonly BloqueDeAyuda[] };

export interface SeccionDeAyuda {
  readonly id: string; // del título: minúsculas, sin tildes, guiones; único
  readonly titulo: string;
  readonly pantalla: Pantalla | null;
  readonly tipo: 'contenido' | 'preguntas' | 'glosario';
  readonly bloques: readonly BloqueDeAyuda[]; // vacío en 'preguntas' y 'glosario'
  readonly entradas: readonly string[]; // ids de EntradaDeAyuda; vacío en 'contenido'
}

export interface EntradaDeAyuda {
  readonly id: string;
  readonly seccionId: string;
  readonly tipo: 'pregunta' | 'termino';
  readonly titulo: string; // la pregunta o el término
  readonly texto: string; // la respuesta o la definición
}

export interface ManualDeAyuda {
  readonly aviso: string;
  readonly secciones: readonly SeccionDeAyuda[];
  readonly entradas: readonly EntradaDeAyuda[];
}
