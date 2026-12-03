/**
 * Pantalla «Ayuda», botón «?» y panel lateral (Ayuda 24/7, tarea 4).
 * Se monta la aplicación entera con el `manual.json` real; solo la carga fallida se prueba aparte.
 */

import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProveedorDeSesion } from '../src/contexts/SesionContext.js';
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

  it('dirección no ve «Escribinos»: sin resultados, su mensaje dice solo «Probá con otras palabras.» y deja las preguntas frecuentes debajo', async () => {
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), { target: { value: 'zzzqqq' } });

    expect(
      await screen.findByText(
        'No encontré nada para «zzzqqq». Probá con otras palabras.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Escribinos' })).not.toBeInTheDocument();
    expect(screen.getByText('Preguntas frecuentes')).toBeInTheDocument();
    // La lista no es solo el encabezado: trae preguntas reales del manual.
    expect(screen.getByRole('button', { name: 'Subí un archivo a OneDrive y no aparece.' })).toBeInTheDocument();
  });

  it('sin resultados, un colaborador ve «Escribinos» y manda la consulta desde la Ayuda', async () => {
    mockearPanel('responsable');
    mock.mockDeRuta('POST /api/v1/seguimiento/consultas', () =>
      respuestaJson(
        {
          pedido: {
            id: 'p1',
            destinatarioUsuarioIds: ['u-d1'],
            destinatarioNombres: ['Dirección Uno'],
          },
        },
        { status: 201 },
      ),
    );
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), { target: { value: 'zzzqqq' } });

    expect(
      await screen.findByText('No encontré nada para «zzzqqq». Probá con otras palabras o escribinos.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Escribinos' }));
    const cuadro = await screen.findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras');
    fireEvent.change(cuadro, { target: { value: 'No me aparece el cliente' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mandar' }));

    expect(await screen.findByText(/Listo: les llegó a Dirección Uno/)).toBeInTheDocument();
    await waitFor(() => expect(mock.llamadasA('POST /api/v1/seguimiento/consultas')).toHaveLength(1));
    const cuerpo = JSON.parse(String((mock.llamadasA('POST /api/v1/seguimiento/consultas')[0]![1] as RequestInit).body));
    expect(cuerpo).toEqual({ texto: 'No me aparece el cliente', clienteId: null });
  });

  it('sin buscar nada, el panel «?» ya ofrece a un colaborador reportar una falla o una consulta (2026-12-03)', async () => {
    // Daniel: «lo que no veo es el apartado debajo del signo de ?, para que puedan reportar
    // una falla o una consulta que no está dentro del manual». Antes solo aparecía tras buscar.
    mockearPanel('responsable');
    await montarAplicacion();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayuda de esta pantalla' }));
    const panel = await screen.findByRole('dialog', { name: 'Ayuda' });

    expect(await within(panel).findByText('¿Una falla o una duda que no está en el manual?')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Escribinos' }));
    expect(
      await within(panel).findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras'),
    ).toBeInTheDocument();
  });

  it('sin buscar nada, dirección ve en el panel «?» adónde le llegan las fallas y consultas del equipo', async () => {
    await montarAplicacion();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayuda de esta pantalla' }));
    const panel = await screen.findByRole('dialog', { name: 'Ayuda' });

    expect(await within(panel).findByText(/te llegan a Seguimiento → Equipo/)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Escribinos' })).not.toBeInTheDocument();
  });

  it('con resultados, un colaborador ve abajo «¿No encontraste la respuesta? Escribinos»', async () => {
    mockearPanel('responsable');
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), {
      target: { value: 'subí un archivo y no aparece' },
    });
    await screen.findByRole('list', { name: 'Resultados' });
    expect(screen.getByText('¿No encontraste la respuesta?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Escribinos' })).toBeInTheDocument();
  });

  it('con «Escribinos» abierto, cambiar o borrar la búsqueda no pierde lo escrito', async () => {
    mockearPanel('responsable');
    await abrirPantallaAyuda();
    const buscador = screen.getByRole('searchbox', { name: '¿Cómo hago…?' });
    fireEvent.change(buscador, { target: { value: 'zzzqqq' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Escribinos' }));
    fireEvent.change(await screen.findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras'), {
      target: { value: 'No me aparece el cliente' },
    });

    // Otra búsqueda, ahora con resultados: el formulario sigue abierto con el texto.
    fireEvent.change(buscador, { target: { value: 'subí un archivo y no aparece' } });
    await screen.findByRole('list', { name: 'Resultados' });
    expect(screen.getByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue(
      'No me aparece el cliente',
    );
    // Con el formulario abierto no se repite el botón.
    expect(screen.queryByRole('button', { name: 'Escribinos' })).not.toBeInTheDocument();

    // Búsqueda borrada: vuelve el índice y el texto sigue.
    fireEvent.change(buscador, { target: { value: '' } });
    await screen.findByRole('list', { name: 'Índice de la ayuda' });
    expect(screen.getByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue(
      'No me aparece el cliente',
    );
  });

  it('con «Escribinos» abierto, abrir un resultado y «Volver» deja el formulario abierto con el texto', async () => {
    mockearPanel('responsable');
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), {
      target: { value: 'subí un archivo y no aparece' },
    });
    const lista = await screen.findByRole('list', { name: 'Resultados' });
    fireEvent.click(screen.getByRole('button', { name: 'Escribinos' }));
    fireEvent.change(await screen.findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras'), {
      target: { value: 'Sigue sin aparecer' },
    });

    fireEvent.click(within(within(lista).getAllByRole('listitem')[0]!).getByRole('button'));
    expect(await screen.findByRole('heading', { name: 'Subí un archivo a OneDrive y no aparece.' })).toBeInTheDocument();
    expect(screen.getByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue('Sigue sin aparecer');

    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    await screen.findByRole('list', { name: 'Resultados' });
    expect(screen.getByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue('Sigue sin aparecer');
  });

  it('en el panel «?», cerrar con Escape o «Cerrar» y volver a abrir conserva el borrador', async () => {
    mockearPanel('responsable');
    await montarAplicacion();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayuda de esta pantalla' }));
    let panel = await screen.findByRole('dialog', { name: 'Ayuda' });
    fireEvent.change(await within(panel).findByRole('searchbox', { name: '¿Cómo hago…?' }), { target: { value: 'zzzqqq' } });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Escribinos' }));
    fireEvent.change(await within(panel).findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras'), {
      target: { value: 'Escrito antes de cerrar' },
    });

    fireEvent.keyDown(panel, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }));
    panel = await screen.findByRole('dialog', { name: 'Ayuda' });
    expect(await within(panel).findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue(
      'Escrito antes de cerrar',
    );

    // «Cerrar» del panel (el primero; el del formulario es el segundo) tampoco lo pierde.
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Cerrar' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }));
    panel = await screen.findByRole('dialog', { name: 'Ayuda' });
    expect(await within(panel).findByLabelText('Contanos qué necesitás o qué pasó, con tus palabras')).toHaveValue(
      'Escrito antes de cerrar',
    );
  });

  it('con resultados, dirección no ve «Escribinos»', async () => {
    await abrirPantallaAyuda();
    fireEvent.change(screen.getByRole('searchbox', { name: '¿Cómo hago…?' }), {
      target: { value: 'subí un archivo y no aparece' },
    });
    await screen.findByRole('list', { name: 'Resultados' });
    expect(screen.queryByRole('button', { name: 'Escribinos' })).not.toBeInTheDocument();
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
    render(
      <ProveedorDeSesion>
        <ContenidoDeAyuda />
      </ProveedorDeSesion>,
    );
    expect(await screen.findByText('No se pudo cargar la ayuda. Recargá la página.')).toBeInTheDocument();
  });

  it('el cliente elegido en «Escribinos» también sobrevive a cambiar la búsqueda', async () => {
    mockearPanel('responsable');
    mock.mockDeRuta('GET /api/v1/clientes', () =>
      respuestaJson({ clientes: [{ id: 'c1', nombre: 'GARSO S.A.', activo: true }] }),
    );
    render(
      <ProveedorDeSesion>
        <ContenidoDeAyuda />
      </ProveedorDeSesion>,
    );
    const buscador = await screen.findByRole('searchbox', { name: '¿Cómo hago…?' });
    fireEvent.change(buscador, { target: { value: 'zzzqqq' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Escribinos' }));
    const selector = await screen.findByLabelText(/Cliente relacionado/);
    await screen.findByRole('option', { name: 'GARSO S.A.' });
    fireEvent.change(selector, { target: { value: 'c1' } });

    fireEvent.change(buscador, { target: { value: 'wwwkkk' } });
    expect(await screen.findByText(/No encontré nada para «wwwkkk»/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Cliente relacionado/)).toHaveValue('c1');
  }, 40_000);

  it('una sección con imagen la muestra perezosa, con el título como texto alternativo', async () => {
    render(
      <ProveedorDeSesion>
        <ContenidoDeAyuda pantalla="panel" />
      </ProveedorDeSesion>,
    );
    const imagen = await screen.findByRole('img', { name: 'Panel general' });
    expect(imagen).toHaveAttribute('src', '/ayuda/p01-panel-general.webp');
    expect(imagen).toHaveAttribute('loading', 'lazy');
  });
});
