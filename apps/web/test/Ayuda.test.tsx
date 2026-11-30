/**
 * Pantalla «Ayuda», botón «?» y panel lateral (Ayuda 24/7, tarea 4).
 * Se monta la aplicación entera con el `manual.json` real; solo la carga fallida se prueba aparte.
 */

import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cargarManual } from '../src/ayuda/cargarManual.js';
import { ContenidoDeAyuda } from '../src/ayuda/ContenidoDeAyuda.js';
import { crearFetchMock, respuestaJson } from './ayuda-fetch-mock.js';

// El manual real, cargado como lo hace la aplicación; solo se reemplaza cuando un test pide que falle.
vi.mock('../src/ayuda/cargarManual.js', () => ({
  cargarManual: vi.fn(async () => (await import('../src/ayuda/manual.json')).default),
}));

let mock: ReturnType<typeof crearFetchMock>;

// Montar la aplicación entera es lento con la máquina cargada (mismo criterio que `Aplicacion.test.tsx`).
configure({ asyncUtilTimeout: 15_000 });

function mockearPanel(rol: string): void {
  mock.mockDeRuta('GET /api/v1/yo', () =>
    respuestaJson({ usuarioId: 'u1', rol, veTodosLosClientes: true, cantidadDeClientesAsignados: 0 }),
  );
  mock.mockDeRuta('GET /api/v1/csrf', () => respuestaJson({ csrfToken: 'token-de-prueba' }));
  mock.mockDeRuta('GET /api/v1/clientes', () => respuestaJson({ clientes: [] }));
  mock.mockDeRuta('GET /api/v1/vencimientos', () =>
    respuestaJson({
      hoy: { anio: 2026, mes: 4, dia: 22 },
      resumen: { VENCIDO: 0, CRITICA: 0, ALTA: 0, MEDIA: 0, INFORMATIVA: 0, SIN_ALERTA: 0 },
      vencimientos: [],
    }),
  );
  mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () => respuestaJson({ presentados: [] }));
  mock.mockDeRuta('GET /api/v1/alertas', () =>
    respuestaJson({ alertas: [], resumen: { CRITICA: 0, ALTA: 0, MEDIA: 0, INFORMATIVA: 0 } }),
  );
  mock.mockDeRuta('GET /api/v1/solicitudes-documentacion', () => respuestaJson({ solicitudes: [] }));
  mock.mockDeRuta('GET /api/v1/balances', () => respuestaJson({ balances: [] }));
  mock.mockDeRuta('GET /api/v1/liquidaciones', () => respuestaJson({ liquidaciones: [] }));
  mock.mockDeRuta('GET /api/v1/seguimiento/pendientes', () =>
    respuestaJson({ items: [], resumen: { total: 0, criticos: 0, vencidos: 0 } }),
  );
  mock.mockDeRuta('GET /api/v1/usuarios', () => respuestaJson({ usuarios: [] }));
}

beforeEach(() => {
  mock = crearFetchMock();
  vi.stubGlobal('fetch', mock.fetchMock);
  mockearPanel('direccion');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function montarAplicacion(): Promise<void> {
  vi.resetModules();
  const { Aplicacion } = await import('../src/Aplicacion.js');
  render(<Aplicacion />);
  await screen.findByText('Panel general');
}

async function abrirPantallaAyuda(): Promise<void> {
  await montarAplicacion();
  fireEvent.click(await screen.findByRole('button', { name: 'Ayuda' }));
  await screen.findByRole('searchbox', { name: '¿Cómo hago…?' });
}

describe('Ayuda en la aplicación', { timeout: 40_000 }, () => {
  it('el menú muestra «Ayuda» con rol dirección', async () => {
    await montarAplicacion();
    expect(await screen.findByRole('button', { name: 'Ayuda' })).toBeInTheDocument();
  });

  it('el menú muestra «Ayuda» y el botón «?» con rol responsable', async () => {
    mockearPanel('responsable');
    await montarAplicacion();
    expect(await screen.findByRole('button', { name: 'Ayuda' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ayuda de esta pantalla' })).toBeInTheDocument();
  });

  it('«?» abre el panel con la ayuda de la pantalla; Escape y «Cerrar» lo cierran', async () => {
    await montarAplicacion();

    fireEvent.click(await screen.findByRole('button', { name: 'Ayuda de esta pantalla' }));
    const panel = await screen.findByRole('dialog', { name: 'Ayuda' });
    expect(await within(panel).findByRole('heading', { name: 'Panel general' })).toBeInTheDocument();
    await waitFor(() => {
      expect(within(panel).getByRole('searchbox', { name: '¿Cómo hago…?' })).toHaveFocus();
    });

    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('en la pantalla Ayuda no hay botón «Ayuda de esta pantalla»', async () => {
    await abrirPantallaAyuda();
    expect(screen.queryByRole('button', { name: 'Ayuda de esta pantalla' })).not.toBeInTheDocument();
  });

  it('buscar «subí un archivo y no aparece» da primero la pregunta y al tocarla se ve la respuesta', async () => {
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), {
      target: { value: 'subí un archivo y no aparece' },
    });

    const lista = await screen.findByRole('list', { name: 'Resultados' });
    const primero = within(lista).getAllByRole('listitem')[0]!;
    expect(primero).toHaveTextContent('Subí un archivo a OneDrive y no aparece.');

    fireEvent.click(within(primero).getByRole('button'));
    expect(await screen.findByRole('heading', { name: 'Subí un archivo a OneDrive y no aparece.' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument();
  });

  it('una búsqueda sin resultados dice qué hacer y deja las preguntas frecuentes debajo', async () => {
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), { target: { value: 'zzzqqq' } });

    expect(
      await screen.findByText(
        'No encontré nada para «zzzqqq». Probá con otras palabras o preguntale a Laura o Lili: ellas lo anotan en Seguimiento → Equipo.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Preguntas frecuentes')).toBeInTheDocument();
    // La lista no es solo el encabezado: trae preguntas reales del manual.
    expect(screen.getByRole('button', { name: 'Subí un archivo a OneDrive y no aparece.' })).toBeInTheDocument();
  });

  it('sin búsqueda, la pantalla Ayuda muestra el índice y las preguntas frecuentes debajo', async () => {
    await abrirPantallaAyuda();
    expect(await screen.findByRole('list', { name: 'Índice de la ayuda' })).toBeInTheDocument();
    expect(screen.getByText('Preguntas frecuentes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subí un archivo a OneDrive y no aparece.' })).toBeInTheDocument();
  });

  it('al cerrar el panel con Escape el foco vuelve al botón «?»', async () => {
    await montarAplicacion();
    const boton = await screen.findByRole('button', { name: 'Ayuda de esta pantalla' });
    fireEvent.click(boton);
    const panel = await screen.findByRole('dialog', { name: 'Ayuda' });
    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }));
  });

  it('con la búsqueda vacía o «cómo hago» se ve el índice de secciones', async () => {
    await abrirPantallaAyuda();
    expect(await screen.findByRole('list', { name: 'Índice de la ayuda' })).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), { target: { value: 'cómo hago' } });
    expect(await screen.findByRole('list', { name: 'Índice de la ayuda' })).toBeInTheDocument();
    expect(screen.queryByText(/No encontré nada/)).not.toBeInTheDocument();
  });
});

describe('ContenidoDeAyuda', () => {
  it('si la carga del manual falla, lo dice y no queda en blanco', async () => {
    vi.mocked(cargarManual).mockRejectedValueOnce(new Error('chunk viejo'));
    render(<ContenidoDeAyuda />);
    expect(await screen.findByText('No se pudo cargar la ayuda. Recargá la página.')).toBeInTheDocument();
  });

  it('una sección con imagen la muestra perezosa, con el título como texto alternativo', async () => {
    render(<ContenidoDeAyuda pantalla="panel" />);
    const imagen = await screen.findByRole('img', { name: 'Panel general' });
    expect(imagen).toHaveAttribute('src', '/ayuda/p01-panel-general.webp');
    expect(imagen).toHaveAttribute('loading', 'lazy');
  });
});
