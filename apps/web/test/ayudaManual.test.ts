import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import manualCrudo from '../src/ayuda/manual.json';
import { ENLACES } from '../src/layout/Encabezado.js';
import type { BloqueDeAyuda, ManualDeAyuda } from '../src/ayuda/tipos.js';

const manual = manualCrudo as unknown as ManualDeAyuda;

/** Recorre los bloques, entrando en los recuadros. */
function aplanar(bloques: readonly BloqueDeAyuda[]): BloqueDeAyuda[] {
  return bloques.flatMap((b) => (b.tipo === 'recuadro' ? [b, ...aplanar(b.bloques)] : [b]));
}

function textosDe(bloques: readonly BloqueDeAyuda[]): string[] {
  return aplanar(bloques).flatMap((b) => {
    if (b.tipo === 'subtitulo' || b.tipo === 'parrafo') return [b.texto];
    if (b.tipo === 'puntos') return [...b.items];
    if (b.tipo === 'tabla') return b.filas.flat();
    return [];
  });
}

describe('manual.json (lo genera generar_pdfs.py)', () => {
  it('cada pantalla del menú tiene al menos una sección', () => {
    for (const enlace of ENLACES.filter((e) => e.id !== 'ayuda')) {
      expect(
        manual.secciones.some((s) => s.pantalla === enlace.id),
        enlace.id,
      ).toBe(true);
    }
  });

  it('cada imagen nombrada existe en public/ayuda', () => {
    const archivos = manual.secciones.flatMap((s) =>
      aplanar(s.bloques).flatMap((b) => (b.tipo === 'imagen' ? [b.archivo] : [])),
    );
    expect(archivos.length).toBeGreaterThan(0);
    for (const archivo of archivos) {
      expect(archivo.endsWith('.webp'), archivo).toBe(true);
      expect(existsSync(resolve(__dirname, '../public/ayuda', archivo)), archivo).toBe(true);
    }
  });

  it('no queda ninguna etiqueta fuera de <b>, <i> y <br/>', () => {
    const textos = [
      ...manual.secciones.flatMap((s) => [s.titulo, ...textosDe(s.bloques)]),
      ...manual.entradas.flatMap((e) => [e.titulo, e.texto]),
    ];
    expect(textos.length).toBeGreaterThan(0);
    for (const texto of textos) {
      // Misma gramática que `TextoConMarcado`: <b>…</b> e <i>…</i> sin anidar y <br/>.
      const sinMarcado = texto.replace(/<b>[^<]*<\/b>|<i>[^<]*<\/i>|<br\/>/g, '');
      expect(sinMarcado.includes('<'), texto).toBe(false);
    }
  });

  it('los ids de secciones y entradas son únicos y las entradas apuntan a una sección que las lista', () => {
    const idsSecciones = manual.secciones.map((s) => s.id);
    expect(new Set(idsSecciones).size).toBe(idsSecciones.length);
    const idsEntradas = manual.entradas.map((e) => e.id);
    expect(new Set(idsEntradas).size).toBe(idsEntradas.length);
    for (const entrada of manual.entradas) {
      const seccion = manual.secciones.find((s) => s.id === entrada.seccionId);
      expect(seccion, entrada.id).toBeDefined();
      expect(seccion?.entradas, entrada.id).toContain(entrada.id);
    }
    for (const seccion of manual.secciones) {
      for (const id of seccion.entradas) expect(idsEntradas, id).toContain(id);
      if (seccion.tipo === 'contenido') expect(seccion.entradas).toEqual([]);
      else expect(seccion.bloques).toEqual([]);
    }
  });

  it('la guía de primer ingreso no está y las preguntas frecuentes sí, como entradas', () => {
    expect(manual.secciones.some((s) => /primer ingreso|cada vez que entres/i.test(s.titulo))).toBe(false);
    expect(
      manual.entradas.some(
        (e) => e.tipo === 'pregunta' && e.titulo === 'Subí un archivo a OneDrive y no aparece.',
      ),
    ).toBe(true);
  });

  it('el aviso dice que no se edita a mano', () => {
    expect(manual.aviso).toBe('Generado por docs/manual/herramientas/generar_pdfs.py — no editar a mano.');
  });

  it('trae las preguntas frecuentes reales nuevas', () => {
    const preguntas = manual.entradas.filter((e) => e.tipo === 'pregunta').map((e) => e.titulo);
    expect(preguntas.length).toBeGreaterThanOrEqual(8);
    expect(manual.entradas.some((e) => /20 guaraníes/.test(e.texto))).toBe(true);
    for (const titulo of [
      'Un comprobante tiene una diferencia de pocos guaraníes. ¿Es un problema?',
      'En Seguimiento, ¿«Recordar el» le manda un aviso a alguien?',
      'Necesito pedirle algo a dirección. ¿Cómo lo hago?',
      'El Panel me muestra números de todos los clientes. ¿Puedo ver solo uno?',
    ]) {
      expect(preguntas, titulo).toContain(titulo);
    }
  });

  it('la sección 3 explica la Ayuda y el botón «?»', () => {
    const s3 = manual.secciones.find((x) => x.titulo.startsWith('3.'))!;
    expect(JSON.stringify(s3.bloques)).toMatch(/«Ayuda»/);
    expect(JSON.stringify(s3.bloques)).toMatch(/«\?»/);
  });
});
