import { describe, expect, it } from 'vitest';

import manualCrudo from '../src/ayuda/manual.json';
import { buscar, normalizar, seccionesDePantalla, textoPlano } from '../src/ayuda/buscar.js';
import type { ManualDeAyuda } from '../src/ayuda/tipos.js';

const manual = manualCrudo as unknown as ManualDeAyuda;

describe('normalizar y textoPlano', () => {
  it('pasa a minúsculas, quita tildes y junta espacios', () => {
    expect(normalizar('  ¿Contraseña   ÑANDÚ?  ')).toBe('¿contrasena nandu?');
  });

  it('quita <b> e <i> y cambia <br/> por un espacio', () => {
    expect(textoPlano('<b>Hola</b> <i>mundo</i>a<br/>b')).toBe('Hola mundoa b');
  });
});

describe('buscar', () => {
  it('encuentra la pregunta de OneDrive con una frase natural', () => {
    const r = buscar(manual, 'subí un archivo y no aparece')[0];
    expect(r?.tipo).toBe('entrada');
    expect(r?.titulo).toBe('Subí un archivo a OneDrive y no aparece.');
  });

  it('«clave» y «contraseña» dan la misma primera entrada (sinónimo)', () => {
    const a = buscar(manual, 'clave')[0];
    const b = buscar(manual, 'contraseña')[0];
    expect(a?.id).toBe(b?.id);
    expect(a?.tipo).toBe('entrada');
    expect(a?.titulo).toBe('Me olvidé la contraseña o cambié de celular.');
  });

  it('no distingue mayúsculas', () => {
    expect(buscar(manual, 'VENCIMIENTOS')).toEqual(buscar(manual, 'vencimientos'));
  });

  it('un comienzo de palabra largo alcanza («vencid» → «vencido»)', () => {
    const r = buscar(manual, 'vencid');
    const textos = r.map((x) => {
      const e = manual.entradas.find((en) => en.id === x.id);
      return normalizar(`${x.titulo} ${e?.texto ?? ''} ${x.fragmento}`);
    });
    expect(textos.some((t) => t.includes('vencido'))).toBe(true);
  });

  it('«eventos» trae la sección de Eventos entre las 3 primeras', () => {
    const r = buscar(manual, 'eventos').slice(0, 3);
    const ids = r.filter((x) => x.tipo === 'seccion').map((x) => x.id);
    const seccion = manual.secciones.find((s) => s.pantalla === 'eventos');
    expect(seccion).toBeDefined();
    expect(ids).toContain(seccion?.id);
  });

  it('consulta vacía, de espacios o solo de palabras vacías: nada', () => {
    expect(buscar(manual, '')).toEqual([]);
    expect(buscar(manual, '   ')).toEqual([]);
    expect(buscar(manual, 'cómo hago')).toEqual([]);
  });

  it('caracteres raros no rompen', () => {
    expect(Array.isArray(buscar(manual, '(*?\['))).toBe(true);
    expect(Array.isArray(buscar(manual, 'a+b'))).toBe(true);
  });

  it('respeta el máximo (8 por defecto)', () => {
    expect(buscar(manual, 'cliente').length).toBeLessThanOrEqual(8);
    expect(buscar(manual, 'cliente', 2).length).toBeLessThanOrEqual(2);
  });

  it('solo las secciones de contenido salen como sección', () => {
    const noContenido = new Set(manual.secciones.filter((s) => s.tipo !== 'contenido').map((s) => s.id));
    for (const q of ['cliente', 'vencimiento', 'glosario', 'preguntas', 'frecuentes', 'archivo']) {
      for (const r of buscar(manual, q, 50)) {
        if (r.tipo === 'seccion') expect(noContenido.has(r.id)).toBe(false);
      }
    }
  });

  it('cada fragmento mide a lo sumo 160 caracteres y no tiene «<»', () => {
    for (const q of ['cliente', 'vencimiento', 'archivo', 'contraseña', 'alerta', 'horas']) {
      for (const r of buscar(manual, q, 50)) {
        expect(r.fragmento.length).toBeLessThanOrEqual(160);
        expect(r.fragmento).not.toContain('<');
      }
    }
  });
});

describe('seccionesDePantalla', () => {
  it('devuelve las secciones de la pantalla en el orden del manual', () => {
    expect(seccionesDePantalla(manual, 'seguimiento').length).toBe(3);
    expect(seccionesDePantalla(manual, 'panel')[0]?.titulo).toBe('Panel general');
  });
});
