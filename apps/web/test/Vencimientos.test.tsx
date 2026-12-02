/**
 * Radar de vencimientos (tarea 104, pantalla 4 de 12).
 *
 * `diasRestantes` y `nivelAlerta` los manda el servidor ya calculados — la
 * pantalla no hace ninguna cuenta de fechas, así que los tests no necesitan
 * mockear una fecha "de hoy".
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { crearFetchMock, respuestaJson } from './ayuda-fetch-mock.js';
import type { HojaDeReporte, Reporte } from '../src/ui/reporteExcel.js';

// La descarga real necesita un navegador; acá se mira QUÉ se iba a descargar.
const { descargarReporte } = vi.hoisted(() => ({ descargarReporte: vi.fn(async () => {}) }));
vi.mock('../src/ui/reporteExcel.js', async (original) => ({
  ...(await original<typeof import('../src/ui/reporteExcel.js')>()),
  descargarReporte,
}));

/** Cada fila de la hoja como la vería Excel: los valores de sus columnas. */
function celdas(hoja: HojaDeReporte): unknown[][] {
  return hoja.filas.map((fila) => hoja.columnas.map((c) => c.valor(fila as never)));
}

const GARSO = {
  id: 'cli-garso',
  nombre: 'GARSO S.A.',
  ruc: '80017726-6',
  tipoPersona: 'JURIDICA',
  regimenTributario: null,
  email: null,
  telefono: null,
  canalPreferido: 'WHATSAPP',
  carpetaOneDriveId: null,
  activo: true,
  observaciones: null,
};

const VENCIMIENTO_ABOGACIA = {
  id: 'venc-1',
  clienteId: 'cli-garso',
  tipoDocumento: 'CONSTANCIA',
  descripcion: 'Presentación anual ante Abogacía',
  entidad: 'Abogacía del Tesoro',
  fechaEmision: null,
  fechaVencimiento: '2026-04-28',
  fechaPresentacion: null,
  responsableId: null,
  estado: 'VIGENTE',
  riesgo: 'CRITICO',
  evidenciaId: null,
  proximaAccion: null,
  diasRestantes: 2,
  nivelAlerta: 'CRITICA',
};

const RESUMEN = { VENCIDO: 0, CRITICA: 1, ALTA: 0, MEDIA: 0, INFORMATIVA: 0, SIN_ALERTA: 0 };

let mock: ReturnType<typeof crearFetchMock>;
let usuario: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  descargarReporte.mockClear();
  mock = crearFetchMock();
  vi.stubGlobal('fetch', mock.fetchMock);
  usuario = userEvent.setup();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function montar(
  rol: string = 'direccion',
  opciones: {
    nivelInicial?: 'TODOS' | 'PROXIMOS' | 'VENCIDO';
    clienteInicial?: string;
    vencimientos?: readonly unknown[];
    clientes?: readonly unknown[];
  } = {},
) {
  mock.mockDeRuta('GET /api/v1/yo', () =>
    respuestaJson({ usuarioId: 'u1', rol, veTodosLosClientes: true, cantidadDeClientesAsignados: 0 }),
  );
  mock.mockDeRuta('GET /api/v1/csrf', () => respuestaJson({ csrfToken: 'token-de-prueba' }));
  mock.mockDeRuta('GET /api/v1/clientes', () => respuestaJson({ clientes: opciones.clientes ?? [GARSO] }));
  mock.mockDeRuta('GET /api/v1/vencimientos', () =>
    respuestaJson({
      hoy: { anio: 2026, mes: 4, dia: 26 },
      resumen: RESUMEN,
      vencimientos: opciones.vencimientos ?? [VENCIMIENTO_ABOGACIA],
    }),
  );

  vi.resetModules();
  const { ProveedorDeSesion } = await import('../src/contexts/SesionContext.js');
  const Vencimientos = (await import('../src/pantallas/Vencimientos.js')).default;

  render(
    <ProveedorDeSesion>
      <Vencimientos
        {...(opciones.nivelInicial ? { nivelInicial: opciones.nivelInicial } : {})}
        {...(opciones.clienteInicial ? { clienteInicial: opciones.clienteInicial } : {})}
      />
    </ProveedorDeSesion>,
  );

  if (opciones.vencimientos) await screen.findByLabelText('Nivel de alerta');
  else await screen.findByText('Presentación anual ante Abogacía');
  await waitFor(() => {
    expect(mock.llamadasA('GET /api/v1/yo')).toHaveLength(1);
  });
}

describe('radar de vencimientos', () => {
  it('muestra el radar con los días restantes y el nivel de alerta que manda el servidor', async () => {
    await montar();

    expect(screen.getByText('GARSO S.A.', { selector: 'td' })).toBeVisible();
    expect(screen.getByText('Abogacía del Tesoro')).toBeVisible();
    expect(screen.getByText('2026-04-28')).toBeVisible();
    expect(screen.getByText('2')).toBeVisible();
    expect(screen.getByText('Crítica')).toBeVisible();
  });

  it('el resumen por nivel viene del servidor, no de un conteo hecho en la pantalla', async () => {
    await montar();

    const indicadorCriticos = screen.getByText('Críticos').closest('div')!;
    expect(indicadorCriticos.textContent).toContain('1');
  });

  it('un rol de solo lectura no ve el botón de alta ni el de presentar', async () => {
    await montar('auxiliar');

    expect(screen.queryByRole('button', { name: 'Nuevo vencimiento' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Marcar presentado/ })).not.toBeInTheDocument();
  });

  it('dirección puede dar de alta un vencimiento nuevo', async () => {
    await montar('direccion');

    await usuario.click(screen.getByRole('button', { name: 'Nuevo vencimiento' }));
    await usuario.type(screen.getByLabelText('Descripción'), 'Renovación de patente');
    await usuario.type(screen.getByLabelText('Entidad'), 'Municipalidad');
    await usuario.type(screen.getByLabelText('Fecha de vencimiento'), '2026-06-15');

    mock.mockDeRuta('POST /api/v1/clientes/cli-garso/vencimientos', () =>
      respuestaJson(
        { vencimiento: { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', descripcion: 'Renovación de patente' } },
        { status: 201 },
      ),
    );
    mock.mockDeRuta('GET /api/v1/vencimientos', () =>
      respuestaJson({
        hoy: { anio: 2026, mes: 4, dia: 26 },
        resumen: RESUMEN,
        vencimientos: [VENCIMIENTO_ABOGACIA, { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', descripcion: 'Renovación de patente' }],
      }),
    );

    await usuario.click(screen.getByRole('button', { name: 'Crear vencimiento' }));

    await waitFor(() => {
      expect(mock.llamadasA('POST /api/v1/clientes/cli-garso/vencimientos')).toHaveLength(1);
    });
    const [, opciones] = mock.llamadasA('POST /api/v1/clientes/cli-garso/vencimientos')[0]!;
    const cuerpo = JSON.parse(String(opciones?.body));
    expect(cuerpo.descripcion).toBe('Renovación de patente');
    expect(cuerpo.entidad).toBe('Municipalidad');
    expect(cuerpo.fechaVencimiento).toBe('2026-06-15');
    expect(cuerpo.fechaEmision).toBeNull();

    expect(await screen.findByText('Renovación de patente')).toBeVisible();
  });

  it('marcar presentado pide la fecha y la manda al servidor', async () => {
    await montar();
    vi.spyOn(window, 'prompt').mockReturnValue('2026-04-20');

    mock.mockDeRuta('POST /api/v1/vencimientos/venc-1/presentar', () =>
      respuestaJson({ vencimiento: { ...VENCIMIENTO_ABOGACIA, estado: 'PRESENTADO' } }),
    );
    mock.mockDeRuta('GET /api/v1/vencimientos', () =>
      respuestaJson({ hoy: { anio: 2026, mes: 4, dia: 26 }, resumen: RESUMEN, vencimientos: [] }),
    );

    await usuario.click(screen.getByRole('button', { name: /Marcar presentado/ }));

    await waitFor(() => {
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/presentar')).toHaveLength(1);
    });
    const [, opciones] = mock.llamadasA('POST /api/v1/vencimientos/venc-1/presentar')[0]!;
    expect(JSON.parse(String(opciones?.body))).toEqual({
      fechaPresentacion: '2026-04-20',
      evidenciaId: null,
    });
  });

  /*
   * «No aplica» (2026-11-12): un anticipo de IRE puede no corresponder. Es un
   * formulario de la pantalla con el motivo obligatorio, no un prompt.
   */
  describe('marcar que un vencimiento no corresponde', () => {
    it('pide el motivo, lo manda al servidor y la fila sale del radar', async () => {
      await montar();
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-1/no-aplica', () =>
        respuestaJson({ vencimiento: { ...VENCIMIENTO_ABOGACIA, estado: 'NO_APLICA' } }),
      );

      await usuario.click(screen.getByRole('button', { name: 'No aplica: Presentación anual ante Abogacía' }));
      const dialogo = await screen.findByRole('dialog', { name: /No aplica/ });
      expect(within(dialogo).getByText(/dejar de aparecer en Vencimientos y en las alertas/)).toBeVisible();

      await usuario.type(within(dialogo).getByLabelText('Por qué no corresponde'), 'No le corresponde este año');
      mock.mockDeRuta('GET /api/v1/vencimientos', () =>
        respuestaJson({ hoy: { anio: 2026, mes: 4, dia: 26 }, resumen: RESUMEN, vencimientos: [] }),
      );
      await usuario.click(within(dialogo).getByRole('button', { name: 'Marcar «No aplica»' }));

      await waitFor(() => expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/no-aplica')).toHaveLength(1));
      const [, opciones] = mock.llamadasA('POST /api/v1/vencimientos/venc-1/no-aplica')[0]!;
      expect(JSON.parse(String(opciones!.body))).toEqual({ motivo: 'No le corresponde este año' });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /No aplica/ })).not.toBeInTheDocument());
      expect(screen.queryByText('Presentación anual ante Abogacía')).not.toBeInTheDocument();
    });

    it('sin motivo no llama al servidor y dice qué falta', async () => {
      await montar();
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-1/no-aplica', () => respuestaJson({ vencimiento: VENCIMIENTO_ABOGACIA }));

      await usuario.click(screen.getByRole('button', { name: 'No aplica: Presentación anual ante Abogacía' }));
      const dialogo = await screen.findByRole('dialog', { name: /No aplica/ });
      await usuario.click(within(dialogo).getByRole('button', { name: 'Marcar «No aplica»' }));

      expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/por qué no corresponde/i);
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/no-aplica')).toHaveLength(0);
    });

    it('cancelar no llama al servidor', async () => {
      await montar();
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-1/no-aplica', () => respuestaJson({ vencimiento: VENCIMIENTO_ABOGACIA }));
      await usuario.click(screen.getByRole('button', { name: 'No aplica: Presentación anual ante Abogacía' }));
      await usuario.click(within(await screen.findByRole('dialog', { name: /No aplica/ })).getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByRole('dialog', { name: /No aplica/ })).not.toBeInTheDocument();
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/no-aplica')).toHaveLength(0);
    });
  });

  it('un rol sin edición no ve «No aplica»', async () => {
    await montar('responsable');
    expect(screen.queryByRole('button', { name: /^No aplica/ })).not.toBeInTheDocument();
  });

  /*
   * «Pedir No aplica» (2026-12-02, Daniel): el colaborador no lo marca, lo pide con
   * motivo; le llega a dirección como consulta y la fila sigue en el radar.
   */
  describe('pedir «No aplica» (colaborador)', () => {
    it('pide el motivo, manda el pedido y la fila queda con «No aplica pedido»', async () => {
      await montar('auxiliar');
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-1/pedir-no-aplica', () =>
        respuestaJson({ pedido: { id: 'ped-1' } }, { status: 201 }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Pedir No aplica: Presentación anual ante Abogacía' }));
      const dialogo = await screen.findByRole('dialog', { name: /Pedir «No aplica»/ });
      expect(within(dialogo).getByText(/sigue en Vencimientos y en las alertas/)).toBeVisible();

      await usuario.type(within(dialogo).getByLabelText('Por qué no corresponde'), 'No tuvo impuesto el año pasado');
      mock.mockDeRuta('GET /api/v1/vencimientos', () =>
        respuestaJson({
          hoy: { anio: 2026, mes: 4, dia: 26 },
          resumen: RESUMEN,
          vencimientos: [{ ...VENCIMIENTO_ABOGACIA, pedidoDeNoAplica: { pedidoId: 'ped-1', solicitanteNombre: 'Aracely Gaona' } }],
        }),
      );
      await usuario.click(within(dialogo).getByRole('button', { name: 'Mandar el pedido' }));

      await waitFor(() => expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/pedir-no-aplica')).toHaveLength(1));
      const [, opciones] = mock.llamadasA('POST /api/v1/vencimientos/venc-1/pedir-no-aplica')[0]!;
      expect(JSON.parse(String(opciones!.body))).toEqual({ motivo: 'No tuvo impuesto el año pasado' });
      expect(await screen.findByText('«No aplica» pedido por Aracely Gaona')).toBeVisible();
      expect(screen.getByText('Presentación anual ante Abogacía')).toBeVisible();
      expect(screen.queryByRole('button', { name: /^Pedir No aplica/ })).not.toBeInTheDocument();
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/no-aplica')).toHaveLength(0);
    });

    it('dirección no ve «Pedir No aplica» (lo marca directo) pero sí que un colaborador lo pidió', async () => {
      await montar('direccion', {
        vencimientos: [{ ...VENCIMIENTO_ABOGACIA, pedidoDeNoAplica: { pedidoId: 'ped-1', solicitanteNombre: 'Aracely Gaona' } }],
      });

      expect(screen.queryByRole('button', { name: /^Pedir No aplica/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'No aplica: Presentación anual ante Abogacía' })).toBeVisible();
      expect(screen.getByText('«No aplica» pedido por Aracely Gaona')).toBeVisible();
    });
  });

  it('cancelar el prompt de presentar (sin fecha) no llama al servidor', async () => {
    await montar();
    vi.spyOn(window, 'prompt').mockReturnValue(null);

    await usuario.click(screen.getByRole('button', { name: /Marcar presentado/ }));

    expect(mock.llamadasA('POST /api/v1/vencimientos/venc-1/presentar')).toHaveLength(0);
  });

  /*
   * Tarea 146. DIBEC, ECOAGRO y FUMIPRO ya estaban presentadas cuando salió la
   * RG 50/2026: el botón tiene que estar también en la lista de presentados.
   */
  describe('prórroga de lo ya presentado', () => {
    const PRESENTADO = {
      id: 'venc-p1',
      clienteId: 'cli-garso',
      descripcion: 'Estados financieros 2025',
      entidad: 'DNIT',
      fechaVencimiento: '2026-04-28',
      fechaPresentacion: '2026-06-30',
      fechaVencimientoOriginal: null,
      motivoProrroga: null,
      evidenciaId: null,
      diasDeAtraso: 63,
      fechaAproximada: false,
    };

    /*
     * Daniel, 2026-09-22: con 145 clientes, dos cuadritos del navegador por
     * fila no es una forma de trabajar. El formulario reemplaza a
     * `window.prompt` (que además la automatización no puede completar) y trae
     * la casilla que aplica la resolución a toda la obligación de una vez.
     */
    it('la prórroga se carga en un formulario de la pantalla, no en un prompt del navegador', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar();
      await screen.findByText('Estados financieros 2025');
      const prompt = vi.spyOn(window, 'prompt');
      mock.mockDeRuta('POST /api/v1/vencimientos/prorrogar-lote', () =>
        respuestaJson({ alcanzados: [{ id: 'venc-p1' }, { id: 'otro' }], aplicados: 0, yaEstaban: 0 }),
      );
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-p1/prorrogar', () =>
        respuestaJson({ vencimiento: { ...VENCIMIENTO_ABOGACIA, id: 'venc-p1' } }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Prorrogar: Estados financieros 2025' }));

      const formulario = await screen.findByRole('dialog', { name: /Prorrogar/ });
      expect(formulario).toBeVisible();
      expect(prompt).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText('Nueva fecha de vencimiento'), {
        target: { value: '2026-06-30' },
      });
      await usuario.type(screen.getByLabelText(/Resolución que la dispone/), 'RG 50/2026');
      await usuario.click(screen.getByRole('button', { name: 'Aplicar la prórroga' }));

      await waitFor(() => {
        expect(mock.llamadasA('POST /api/v1/vencimientos/venc-p1/prorrogar')).toHaveLength(1);
      });
      const [, opciones] = mock.llamadasA('POST /api/v1/vencimientos/venc-p1/prorrogar')[0]!;
      expect(JSON.parse(String(opciones?.body))).toEqual({
        nuevaFecha: '2026-06-30',
        motivo: 'RG 50/2026',
      });
    });

    it('con la casilla marcada aplica la resolución a toda la obligación de una vez', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar();
      await screen.findByText('Estados financieros 2025');
      mock.mockDeRuta('POST /api/v1/vencimientos/prorrogar-lote', () =>
        respuestaJson({
          alcanzados: [{ id: 'venc-p1' }, { id: 'otro-1' }, { id: 'otro-2' }],
          aplicados: 0,
          yaEstaban: 0,
        }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Prorrogar: Estados financieros 2025' }));
      // La simulación corre sola al abrir: sin ese número, la casilla pediría
      // aceptar a ciegas una escritura sobre toda la cartera.
      expect(await screen.findByText(/alcanza a 3 vencimientos/i)).toBeVisible();

      fireEvent.change(screen.getByLabelText('Nueva fecha de vencimiento'), {
        target: { value: '2026-06-30' },
      });
      await usuario.type(screen.getByLabelText(/Resolución que la dispone/), 'RG 50/2026');
      await usuario.click(screen.getByLabelText(/Aplicar a los 3/));
      await usuario.click(screen.getByRole('button', { name: 'Aplicar la prórroga' }));

      await waitFor(() => {
        const reales = mock
          .llamadasA('POST /api/v1/vencimientos/prorrogar-lote')
          .filter(([, o]) => JSON.parse(String(o?.body)).modo === 'real');
        expect(reales).toHaveLength(1);
      });
      const real = mock
        .llamadasA('POST /api/v1/vencimientos/prorrogar-lote')
        .map(([, o]) => JSON.parse(String(o?.body)))
        .find((c) => c.modo === 'real');
      expect(real).toEqual({
        descripcion: 'Estados financieros 2025',
        nuevaFecha: '2026-06-30',
        motivo: 'RG 50/2026',
        modo: 'real',
      });
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-p1/prorrogar')).toHaveLength(0);
    });

    it('sin motivo no deja aplicar: una fecha sin resolución es un número sin explicación', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar();
      await screen.findByText('Estados financieros 2025');
      mock.mockDeRuta('POST /api/v1/vencimientos/prorrogar-lote', () =>
        respuestaJson({ alcanzados: [{ id: 'venc-p1' }], aplicados: 0, yaEstaban: 0 }),
      );
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-p1/prorrogar', () =>
        respuestaJson({ vencimiento: VENCIMIENTO_ABOGACIA }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Prorrogar: Estados financieros 2025' }));
      await screen.findByRole('dialog', { name: /Prorrogar/ });
      await usuario.click(screen.getByRole('button', { name: 'Aplicar la prórroga' }));

      expect(await screen.findByText(/poné la resolución/i)).toBeVisible();
      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-p1/prorrogar')).toHaveLength(0);
    });

    it('tras aplicarla, la fila se recarga y muestra de dónde venía la fecha', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar();
      await screen.findByText('Estados financieros 2025');
      expect(screen.getByText('63 dias'.replace('dias', 'días'))).toBeVisible();
      mock.mockDeRuta('POST /api/v1/vencimientos/prorrogar-lote', () =>
        respuestaJson({ alcanzados: [{ id: 'venc-p1' }], aplicados: 0, yaEstaban: 0 }),
      );
      mock.mockDeRuta('POST /api/v1/vencimientos/venc-p1/prorrogar', () =>
        respuestaJson({ vencimiento: { ...VENCIMIENTO_ABOGACIA, id: 'venc-p1' } }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Prorrogar: Estados financieros 2025' }));
      await screen.findByRole('dialog', { name: /Prorrogar/ });
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({
          presentados: [
            {
              ...PRESENTADO,
              fechaVencimiento: '2026-06-30',
              fechaVencimientoOriginal: '2026-04-28',
              motivoProrroga: 'RG 50/2026',
              diasDeAtraso: 0,
            },
          ],
        }),
      );
      await usuario.type(screen.getByLabelText(/Resolución que la dispone/), 'RG 50/2026');
      await usuario.click(screen.getByRole('button', { name: 'Aplicar la prórroga' }));

      expect(await screen.findByText('A tiempo')).toBeVisible();
      expect(screen.getByText(/prorrogado del 2026-04-28 — RG 50\/2026/)).toBeVisible();
      // El formulario se cierra solo: dejarlo abierto invita a aplicarla dos veces.
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /Prorrogar/ })).not.toBeInTheDocument();
      });
    });

    it('cancelar el formulario no llama al servidor', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar();
      await screen.findByText('Estados financieros 2025');
      mock.mockDeRuta('POST /api/v1/vencimientos/prorrogar-lote', () =>
        respuestaJson({ alcanzados: [{ id: 'venc-p1' }], aplicados: 0, yaEstaban: 0 }),
      );

      await usuario.click(screen.getByRole('button', { name: 'Prorrogar: Estados financieros 2025' }));
      await screen.findByRole('dialog', { name: /Prorrogar/ });
      await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(mock.llamadasA('POST /api/v1/vencimientos/venc-p1/prorrogar')).toHaveLength(0);
      expect(screen.queryByRole('dialog', { name: /Prorrogar/ })).not.toBeInTheDocument();
    });

    it('un rol de solo lectura no ve «Prórroga» en los presentados', async () => {
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [PRESENTADO] }),
      );
      await montar('auxiliar');
      await screen.findByText('Estados financieros 2025');

      expect(screen.queryByRole('button', { name: /Prorrogar/ })).not.toBeInTheDocument();
    });
  });

  /*
   * Daniel, 2026-09-21: «Vencimientos próximos dice 2 pero no aparece. Va a la
   * misma página y en la lista no aparece "próximo"». «Próximos» son los
   * críticos y los altos (vencen en 7 días o menos); la lista no tenía cómo
   * filtrarlos ni siquiera nombraba la palabra.
   */
  describe('filtro por cliente (2026-10-01)', () => {
    const OTRO = { ...GARSO, id: 'cli-otro', nombre: 'OTRO S.A.', ruc: '80000001-1' };
    const DOS = [
      VENCIMIENTO_ABOGACIA,
      { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', clienteId: 'cli-otro', descripcion: 'Patente municipal' },
    ];

    it('elegir un cliente deja solo sus vencimientos, y «Todos los clientes» los vuelve a mostrar', async () => {
      await montar('direccion', { clientes: [GARSO, OTRO], vencimientos: DOS });
      expect(screen.getByText('Presentación anual ante Abogacía')).toBeVisible();
      expect(screen.getByText('Patente municipal')).toBeVisible();

      await usuario.selectOptions(screen.getByLabelText('Cliente'), 'cli-otro');

      expect(screen.queryByText('Presentación anual ante Abogacía')).not.toBeInTheDocument();
      expect(screen.getByText('Patente municipal')).toBeVisible();
      expect(screen.getByText(/1 obligaciones activas .*cliente: OTRO S\.A\./)).toBeVisible();

      await usuario.selectOptions(screen.getByLabelText('Cliente'), '');

      expect(screen.getByText('Presentación anual ante Abogacía')).toBeVisible();
      expect(screen.getByText('Patente municipal')).toBeVisible();
    });
  });

  it('llegar desde el Panel con un cliente elegido abre la lista ya filtrada por ese cliente (2026-11-26)', async () => {
    const OTRO = { ...GARSO, id: 'cli-otro', nombre: 'OTRO S.A.', ruc: '80000001-1' };
    await montar('direccion', {
      clientes: [GARSO, OTRO],
      clienteInicial: 'cli-otro',
      vencimientos: [
        VENCIMIENTO_ABOGACIA,
        { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', clienteId: 'cli-otro', descripcion: 'Patente municipal' },
      ],
    });

    expect(screen.getByLabelText('Cliente')).toHaveValue('cli-otro');
    expect(await screen.findByText('Patente municipal')).toBeVisible();
    expect(screen.queryByText('Presentación anual ante Abogacía')).not.toBeInTheDocument();
  });

  describe('filtro por colaborador (2026-11-26)', () => {
    const OTRO = { ...GARSO, id: 'cli-otro', nombre: 'OTRO S.A.', ruc: '80000001-1' };
    const DOS = [
      VENCIMIENTO_ABOGACIA,
      { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', clienteId: 'cli-otro', descripcion: 'Patente municipal' },
    ];
    const ARIANA = {
      id: 'u-ariana',
      nombre: 'Ariana',
      apellido: 'Campos',
      email: 'ariana@example.com',
      telefono: null,
      cargo: null,
      rol: 'responsable',
      activo: true,
      veTodosLosClientes: false,
      ultimoAccesoEn: null,
    };
    const INACTIVA = { ...ARIANA, id: 'u-inactiva', nombre: 'Elias', apellido: 'Pausado', activo: false };

    function mockDelEquipo() {
      mock.mockDeRuta('GET /api/v1/usuarios', () => respuestaJson({ usuarios: [ARIANA, INACTIVA] }));
      mock.mockDeRuta('GET /api/v1/usuarios/u-ariana/clientes', () => respuestaJson({ clienteIds: ['cli-otro'] }));
    }

    it('elegir a una persona deja solo los vencimientos de sus clientes, y «Todo el equipo» los vuelve a mostrar', async () => {
      mockDelEquipo();
      await montar('direccion', { clientes: [GARSO, OTRO], vencimientos: DOS });
      const selector = await screen.findByLabelText('Colaborador');
      // Solo personas activas: una cuenta pausada no tiene cartera que mirar.
      expect(within(selector).queryByRole('option', { name: 'Elias Pausado' })).not.toBeInTheDocument();

      await usuario.selectOptions(selector, 'u-ariana');

      await waitFor(() => expect(screen.queryByText('Presentación anual ante Abogacía')).not.toBeInTheDocument());
      expect(screen.getByText('Patente municipal')).toBeVisible();
      expect(screen.getByText(/1 obligaciones activas .*colaborador: Ariana Campos/)).toBeVisible();
      // El filtro de cliente ofrece solo los clientes de esa persona.
      const opcionesDeCliente = within(screen.getByLabelText('Cliente')).getAllByRole('option').map((o) => o.textContent);
      expect(opcionesDeCliente).toEqual(['Todos los clientes', 'OTRO S.A.']);

      await usuario.selectOptions(selector, '');

      expect(screen.getByText('Presentación anual ante Abogacía')).toBeVisible();
      expect(screen.getByText('Patente municipal')).toBeVisible();
    });

    it('si el cliente elegido no es de esa persona, el filtro de cliente vuelve a «Todos»', async () => {
      mockDelEquipo();
      await montar('direccion', { clientes: [GARSO, OTRO], vencimientos: DOS });
      await usuario.selectOptions(screen.getByLabelText('Cliente'), 'cli-garso');

      await usuario.selectOptions(await screen.findByLabelText('Colaborador'), 'u-ariana');

      await waitFor(() => expect(screen.getByLabelText('Cliente')).toHaveValue(''));
      expect(screen.getByText('Patente municipal')).toBeVisible();
    });

    it('el Excel dice qué colaborador se eligió', async () => {
      mockDelEquipo();
      await montar('direccion', { clientes: [GARSO, OTRO], vencimientos: DOS });
      await usuario.selectOptions(await screen.findByLabelText('Colaborador'), 'u-ariana');
      await screen.findByText(/colaborador: Ariana Campos/);

      await usuario.click(screen.getByRole('button', { name: /Descargar Excel/ }));

      await waitFor(() => expect(descargarReporte).toHaveBeenCalledTimes(1));
      const reporte = (descargarReporte.mock.calls[0] as unknown as [Reporte])[0];
      expect(reporte.filtros).toContain('Colaborador: Ariana Campos');
      expect(celdas(reporte.hojas[0]!).map((fila) => fila).flat()).not.toContain('Presentación anual ante Abogacía');
    });

    it('quien no es dirección no ve el filtro: ya ve solo su propia cartera', async () => {
      mockDelEquipo();
      await montar('responsable', { clientes: [GARSO, OTRO], vencimientos: DOS });

      expect(screen.queryByLabelText('Colaborador')).not.toBeInTheDocument();
      expect(mock.llamadasA('GET /api/v1/usuarios')).toHaveLength(0);
    });
  });

  describe('Excel (2026-10-02)', () => {
    it('descarga el radar y los presentados que quedan a la vista, con los filtros escritos', async () => {
      const OTRO = { ...GARSO, id: 'cli-otro', nombre: 'OTRO S.A.', ruc: '80000001-1' };
      const presentado = {
        id: 'pres-1',
        clienteId: 'cli-otro',
        descripcion: 'IVA — período 2026-08',
        entidad: 'DNIT',
        fechaVencimiento: '2026-09-21',
        fechaPresentacion: '2026-09-23',
        fechaVencimientoOriginal: null,
        motivoProrroga: null,
        evidenciaId: 'ev-1',
        diasDeAtraso: 2,
        fechaAproximada: false,
      };
      mock.mockDeRuta('GET /api/v1/vencimientos/presentados', () =>
        respuestaJson({ presentados: [presentado, { ...presentado, id: 'pres-2', clienteId: 'cli-garso' }] }),
      );
      await montar('auxiliar', {
        clientes: [GARSO, OTRO],
        vencimientos: [
          VENCIMIENTO_ABOGACIA,
          { ...VENCIMIENTO_ABOGACIA, id: 'venc-2', clienteId: 'cli-otro', descripcion: 'Patente municipal' },
        ],
      });
      await usuario.selectOptions(screen.getByLabelText('Cliente'), 'cli-otro');
      await screen.findByText('IVA — período 2026-08');

      await usuario.click(screen.getByRole('button', { name: 'Descargar Excel' }));

      await waitFor(() => expect(descargarReporte).toHaveBeenCalledTimes(1));
      const [reporte, detalle] = descargarReporte.mock.calls[0] as unknown as [Reporte, string | null];
      expect(detalle).toBe('OTRO S.A.');
      expect(reporte.titulo).toBe('Vencimientos');
      expect(reporte.filtros).toContain('Cliente: OTRO S.A.');
      expect(reporte.hojas.map((h) => h.nombre)).toEqual(['Radar', 'Presentados']);
      const [radar, presentados] = reporte.hojas as [HojaDeReporte, HojaDeReporte];
      expect(celdas(radar)).toHaveLength(1);
      expect(celdas(radar)[0]).toEqual(expect.arrayContaining(['OTRO S.A.', 'Patente municipal', '2026-04-28', 2, 'Crítica']));
      expect(celdas(presentados)).toEqual([
        expect.arrayContaining(['OTRO S.A.', 'IVA — período 2026-08', '2026-09-23', 2, 'Declaración en OneDrive']),
      ]);
    });
  });

  describe('filtro por nivel de alerta', () => {
    const conNivel = (id: string, descripcion: string, nivelAlerta: string, diasRestantes: number) => ({
      ...VENCIMIENTO_ABOGACIA, id, descripcion, nivelAlerta, diasRestantes,
    });
    const FILAS = [
      conNivel('v1', 'Vencido uno', 'VENCIDO', -5),
      conNivel('v2', 'Critico uno', 'CRITICA', 1),
      conNivel('v3', 'Alto uno', 'ALTA', 5),
      conNivel('v4', 'Medio uno', 'MEDIA', 12),
      conNivel('v5', 'Lejano uno', 'SIN_ALERTA', 90),
    ];

    it('sin filtro muestra todo', async () => {
      await montar('direccion', { vencimientos: FILAS });

      for (const d of ['Vencido uno', 'Critico uno', 'Alto uno', 'Medio uno', 'Lejano uno']) {
        expect(screen.getByText(d)).toBeVisible();
      }
    });

    it('«Próximos» muestra críticos, altos y medios: los que vencen en 15 días o menos (2026-09-24)', async () => {
      await montar('direccion', { vencimientos: FILAS });

      await usuario.selectOptions(screen.getByLabelText('Nivel de alerta'), 'PROXIMOS');

      expect(screen.getByText('Critico uno')).toBeVisible();
      expect(screen.getByText('Alto uno')).toBeVisible();
      expect(screen.getByText('Medio uno')).toBeVisible();
      expect(screen.queryByText('Vencido uno')).not.toBeInTheDocument();
      expect(screen.queryByText('Lejano uno')).not.toBeInTheDocument();
    });

    it('llegar desde el Panel con «próximos» abre la lista ya filtrada', async () => {
      await montar('direccion', { vencimientos: FILAS, nivelInicial: 'PROXIMOS' });

      expect(screen.getByLabelText('Nivel de alerta')).toHaveValue('PROXIMOS');
      expect(screen.getByText('Critico uno')).toBeVisible();
      expect(screen.queryByText('Lejano uno')).not.toBeInTheDocument();
    });

    it('filtrar por vencidos deja solo los vencidos', async () => {
      await montar('direccion', { vencimientos: FILAS, nivelInicial: 'VENCIDO' });

      expect(screen.getByText('Vencido uno')).toBeVisible();
      expect(screen.queryByText('Critico uno')).not.toBeInTheDocument();
    });
  });
});
