/**
 * Tests de los módulos de negocio: documentos, proceso mensual, vencimientos,
 * balances y alertas.
 *
 * Ejercitan el servidor completo con dobles de persistencia. Lo que se prueba
 * acá es el comportamiento de las rutas: permisos, alcance de cartera,
 * validación, reglas de negocio y bitácora. El SQL de cada repositorio se
 * prueba aparte, en `test/integracion/`.
 */

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { authenticator } from 'otplib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { calcularDigitoVerificadorRuc } from '@effort/schema';

import type { AlertaAlmacenada } from '../src/puertos-dominio.js';
import { construirServidor, type Dependencias } from '../src/servidor.js';
import { registrarRutasDeAutenticacion } from '../src/rutas/autenticacion.js';
import { registrarRutasDeDocumentos } from '../src/rutas/documentos.js';
import { registrarRutasDeVencimientos } from '../src/rutas/vencimientos.js';
import { registrarRutasDeSolicitudes } from '../src/rutas/solicitudes.js';
import { registrarRutasDeSeguimiento } from '../src/rutas/seguimiento.js';
import { registrarRutasDeBalances } from '../src/rutas/balances.js';
import { registrarRutasDeAlertas } from '../src/rutas/alertas.js';
import { registrarRutasDeUsuarios } from '../src/rutas/usuarios.js';
import { registrarRutasDeReglasImpositivas } from '../src/rutas/reglas-impositivas.js';
import { registrarRutasDeReglasDeNotificacion } from '../src/rutas/reglas-notificacion.js';
import { registrarRutasDeEventos } from '../src/rutas/eventos.js';
import { registrarRutasDeClientes } from '../src/rutas/clientes.js';
import { registrarRutasDeActualizarAhora } from '../src/rutas/actualizar-ahora.js';
import { registrarRutasDeOneDrive } from '../src/rutas/onedrive.js';
import { hashearContrasena } from '../src/seguridad/credenciales.js';
import { AlmacenEnMemoria } from '../src/seguridad/limites.js';
import { nombreCookieSesion } from '../src/seguridad/sesiones.js';
import type { Configuracion } from '../src/configuracion.js';
import { activarCsrfEnInject } from './csrf-en-tests.js';
import {
  BitacoraFalsa,
  ClientesFalsos,
  clienteMinimo,
  ContactosFalsos,
  PedidosDelEquipoFalsos,
  SesionesFalsas,
  UsuariosFalsos,
} from './dobles.js';
import {
  AlertasFalsas,
  BalancesFalsos,
  DocumentosFalsos,
  ProcesoMensualFalso,
  ReglasDeNotificacionFalsas,
  ReglasImpositivasFalsas,
  SolicitudesFalsas,
  VencimientosFalsos,
  ExportacionesSigaFalsas,
  LiquidacionesFalsas,
  ObligacionesFalsas,
  EvidenciasFalsas,
  DriveFalsoDePrueba,
} from './dobles-dominio.js';

const CONTRASENA = 'una frase larga y memorable';
const MIO = '11111111-1111-4111-8111-111111111111';
const AJENO = '22222222-2222-4222-8222-222222222222';
/** Secreto de prueba para completar el segundo factor de dirección. */
const SECRETO_TOTP_DIRECCION = 'JBSWY3DPEHPK3PXP';

/** Reloj congelado: los días restantes de un vencimiento deben ser deterministas. */
const HOY = new Date('2026-04-21T13:00:00Z');

const configuracion: Configuracion = {
  NODE_ENV: 'test',
  PORT: 3000,
  DATABASE_URL: 'postgresql://prueba',
  SECRETO_COOKIES: 'un-secreto-de-pruebas-suficientemente-largo-1234',
  ORIGEN_PERMITIDO: 'http://localhost:5173',
  NIVEL_LOG: 'fatal',
};

interface Contexto {
  app: FastifyInstance;
  bitacora: BitacoraFalsa;
  documentos: DocumentosFalsos;
  procesoMensual: ProcesoMensualFalso;
  vencimientos: VencimientosFalsos;
  obligaciones: ObligacionesFalsas;
  evidencias: EvidenciasFalsas;
  drive: DriveFalsoDePrueba;
  solicitudes: SolicitudesFalsas;
  balances: BalancesFalsos;
  alertas: AlertasFalsas;
  usuarios: UsuariosFalsos;
  reglasImpositivas: ReglasImpositivasFalsas;
  reglasDeNotificacion: ReglasDeNotificacionFalsas;
  clientes: ClientesFalsos;
  sesiones: SesionesFalsas;
  pedidos: PedidosDelEquipoFalsos;
  contactos: ContactosFalsos;
}

async function montar(): Promise<Contexto> {
  const usuarios = new UsuariosFalsos();
  const clientes = new ClientesFalsos();
  const sesiones = new SesionesFalsas();
  const bitacora = new BitacoraFalsa();
  const documentos = new DocumentosFalsos();
  const procesoMensual = new ProcesoMensualFalso();
  const vencimientos = new VencimientosFalsos();
  const obligaciones = new ObligacionesFalsas();
  const evidencias = new EvidenciasFalsas();
  const drive = new DriveFalsoDePrueba();
  const solicitudes = new SolicitudesFalsas();
  const pedidos = new PedidosDelEquipoFalsos();
  const contactos = new ContactosFalsos();
  const balances = new BalancesFalsos();
  const alertas = new AlertasFalsas();
  const reglasImpositivas = new ReglasImpositivasFalsas();
  const reglasDeNotificacion = new ReglasDeNotificacionFalsas();
  const hash = await hashearContrasena(CONTRASENA);

  const base = {
    activo: true, hashContrasena: hash, secretoTotp: null,
    segundoFactorActivo: false, debeCambiarContrasena: false,
  };

  usuarios.usuarios.push(
    {
      id: 'usr-direccion', email: 'laura@effort.com.py', rol: 'direccion', veTodosLosClientes: true,
      ...base, secretoTotp: SECRETO_TOTP_DIRECCION, segundoFactorActivo: true,
    },
    {
      id: 'usr-responsable', email: 'responsable@effort.com.py', rol: 'responsable', veTodosLosClientes: true,
      ...base, secretoTotp: SECRETO_TOTP_DIRECCION, segundoFactorActivo: true,
    },
    { id: 'usr-auxiliar', email: 'aracely@effort.com.py', rol: 'auxiliar', veTodosLosClientes: false, ...base },
    /*
     * Dirección con la cartera ACOTADA a un cliente. Desde el 2026-09-24 solo
     * dirección puede escribir, así que las pruebas que ejercitan una escritura
     * bajo el alcance de una cartera (validaciones, bitácora, cliente ajeno) las
     * hace este usuario. Antes era un coordinador. Es un caso real: la cartera
     * es una capa independiente del rol (rbac.ts, capa 2).
     */
    {
      id: 'usr-direccion-acotada', email: 'karina@effort.com.py', rol: 'direccion', veTodosLosClientes: false,
      ...base, secretoTotp: SECRETO_TOTP_DIRECCION, segundoFactorActivo: true,
    },
    // Roles reales que, desde 2026-09-24, solo leen: para probar que no pueden escribir.
    { id: 'usr-coordinador', email: 'coordinador@effort.com.py', rol: 'coordinador', veTodosLosClientes: false, ...base },
    { id: 'usr-revisor', email: 'revisor@effort.com.py', rol: 'revisor_balance', veTodosLosClientes: true, ...base },
    { id: 'usr-lectura', email: 'lectura@effort.com.py', rol: 'solo_lectura', veTodosLosClientes: true, ...base },
  );

  usuarios.asignaciones.set('usr-auxiliar', [MIO]);
  usuarios.asignaciones.set('usr-coordinador', [MIO]);
  usuarios.asignaciones.set('usr-direccion-acotada', [MIO]);

  clientes.clientes.push(
    clienteMinimo({ id: MIO, codigo: '012', nombre: 'GARSO S.A.', ruc: '80017726-6', activo: true }),
    clienteMinimo({ id: AJENO, nombre: 'CLIENTE AJENO S.A.', ruc: '80019012-2', activo: true }),
  );

  const deps: Dependencias = {
    configuracion,
    usuarios,
    sesiones,
    clientes,
    contactos,
    pedidosDelEquipo: pedidos,
    bitacora,
    documentos,
    procesoMensual,
    vencimientos,
    obligaciones,
    evidencias,
    drive,
    driveDeOrigen: drive,
    solicitudes,
    balances,
    exportacionesSiga: new ExportacionesSigaFalsas(),
    liquidaciones: new LiquidacionesFalsas(),
    alertas,
    reglasImpositivas,
    reglasDeNotificacion,
    intentosDeAcceso: new AlmacenEnMemoria(),
    ahora: () => HOY,
  };

  const app = await construirServidor(deps);
  await registrarRutasDeAutenticacion(app, deps);
  await registrarRutasDeDocumentos(app, deps);
  await registrarRutasDeVencimientos(app, deps);
  await registrarRutasDeSolicitudes(app, deps);
  await registrarRutasDeSeguimiento(app, deps);
  await registrarRutasDeBalances(app, deps);
  await registrarRutasDeAlertas(app, deps);
  await registrarRutasDeUsuarios(app, deps);
  await registrarRutasDeReglasImpositivas(app, deps);
  await registrarRutasDeReglasDeNotificacion(app, deps);
  await registrarRutasDeEventos(app, deps);
  await registrarRutasDeClientes(app, deps);
  await registrarRutasDeActualizarAhora(app, deps);
  await registrarRutasDeOneDrive(app, deps);
  await app.ready();
  await activarCsrfEnInject(app);

  return {
    app, bitacora, documentos, procesoMensual, vencimientos, obligaciones, evidencias, drive, solicitudes, balances, alertas,
    usuarios, reglasImpositivas, reglasDeNotificacion, clientes, sesiones, pedidos, contactos,
  };
}

/**
 * Accede y, si el rol exige segundo factor, lo completa con un código TOTP
 * real generado a partir del secreto de la persona — la sesión no queda
 * `VIGENTE` para el resto de las pruebas hasta que eso pasa.
 */
async function acceder(ctx: Contexto, email: string): Promise<string> {
  const respuesta = await ctx.app.inject({
    method: 'POST', url: '/api/v1/acceso', payload: { email, contrasena: CONTRASENA },
  });
  const cookieObj = respuesta.cookies.find((c) => c.name === nombreCookieSesion(false));
  if (!cookieObj) throw new Error(`Sin cookie: ${respuesta.body}`);
  const cookie = `${cookieObj.name}=${cookieObj.value}`;

  const { segundoFactorRequerido } = JSON.parse(respuesta.body);
  if (segundoFactorRequerido) {
    const usuario = ctx.usuarios.usuarios.find((candidato) => candidato.email === email);
    if (!usuario?.secretoTotp) throw new Error(`Falta secretoTotp para completar el 2FA de ${email}`);

    const codigo = authenticator.generate(usuario.secretoTotp);
    await ctx.app.inject({
      method: 'POST', url: '/api/v1/acceso/segundo-factor',
      headers: { cookie }, payload: { codigo },
    });
  }

  return cookie;
}

let ctx: Contexto;
let direccion = '';
let responsable = '';
let auxiliar = '';
let coordinador = '';
let direccionAcotada = '';
let revisor = '';
let soloLectura = '';

beforeEach(async () => {
  ctx = await montar();
  direccion = await acceder(ctx, 'laura@effort.com.py');
  responsable = await acceder(ctx, 'responsable@effort.com.py');
  auxiliar = await acceder(ctx, 'aracely@effort.com.py');
  direccionAcotada = await acceder(ctx, 'karina@effort.com.py');
  coordinador = await acceder(ctx, 'coordinador@effort.com.py');
  revisor = await acceder(ctx, 'revisor@effort.com.py');
  soloLectura = await acceder(ctx, 'lectura@effort.com.py');
});

afterEach(async () => {
  await ctx.app.close();
});

/* ========================================================================== */

/*
 * Velocidad (2026-11-12): cada viaje a la base cuesta cientos de milisegundos
 * desde producción, y el hook de sesión corre en toda petición.
 */
describe('identificación en cada petición', () => {
  /** La sesión de dirección abierta en `beforeEach`. */
  function sesionDeDireccion() {
    return ctx.sesiones.sesiones.find((s) => s.usuarioId === 'usr-direccion' && !s.revocadaEn)!;
  }

  it('no reescribe la sesión en cada petición: la renueva una vez por minuto', async () => {
    const sesion = sesionDeDireccion();
    const reciente = new Date(HOY.getTime() - 30 * 1000);
    const vieja = new Date(HOY.getTime() - 2 * 60 * 1000);

    ctx.sesiones.sesiones[ctx.sesiones.sesiones.indexOf(sesion)] = { ...sesion, ultimoUsoEn: reciente };
    await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } });
    expect(sesionDeDireccion().ultimoUsoEn).toEqual(reciente);

    const actual = sesionDeDireccion();
    ctx.sesiones.sesiones[ctx.sesiones.sesiones.indexOf(actual)] = { ...actual, ultimoUsoEn: vieja };
    await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } });
    expect(sesionDeDireccion().ultimoUsoEn).toEqual(HOY);
  });

  it('cada respuesta dice cuánto tardó, y cuánto de eso fue identificar al usuario', async () => {
    const respuesta = await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } });
    expect(respuesta.headers['server-timing']).toMatch(/^sesion;dur=\d+, total;dur=\d+$/);

    const anonima = await ctx.app.inject({ method: 'GET', url: '/salud' });
    expect(anonima.headers['server-timing']).toMatch(/^total;dur=\d+$/);
  });

  // 2026-11-13: el Panel abre con 8 pedidos juntos y cada uno identificaba la
  // sesión por su cuenta, compitiendo por las conexiones a la base.
  it('pedidos simultáneos de la misma sesión comparten una sola consulta; uno posterior consulta de nuevo', async () => {
    const original = ctx.sesiones.buscarPorHash.bind(ctx.sesiones);
    let consultas = 0;
    ctx.sesiones.buscarPorHash = async (hash: string) => {
      consultas += 1;
      await new Promise((r) => setTimeout(r, 20));
      return original(hash);
    };

    const respuestas = await Promise.all(
      Array.from({ length: 6 }, () => ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } })),
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(consultas).toBe(1);

    await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } });
    expect(consultas).toBe(2);
  });

  it('una sesión revocada deja de valer en el pedido siguiente aunque antes hubo pedidos simultáneos', async () => {
    await Promise.all(
      Array.from({ length: 3 }, () => ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } })),
    );
    const sesion = sesionDeDireccion();
    ctx.sesiones.sesiones[ctx.sesiones.sesiones.indexOf(sesion)] = { ...sesion, revocadaEn: HOY };

    const despues = await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: direccion } });
    expect(despues.statusCode).toBe(401);
  });

  it('un responsable sigue viendo solo su cartera (usuario y cartera se piden a la vez)', async () => {
    const respuesta = await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: auxiliar } });
    expect(JSON.parse(respuesta.body)).toMatchObject({ veTodosLosClientes: false, cantidadDeClientesAsignados: 1, debeCambiarContrasena: false });
  });
});

describe('documentos', () => {
  const comprobante = {
    periodo: '2026-03',
    tipo: 'FACTURA_COMPRA',
    canalRecepcion: 'WHATSAPP',
    recibidoEn: '2026-04-05T12:00:00Z',
    rucEmisor: '80017726-6',
    timbrado: '12345678',
    numeroComprobante: '001-001-0000001',
    total: '1100000',
    tasa: 'DIEZ',
  };

  /**
   * Abrir el archivo de un documento.
   *
   * Lo que importa probar acá no es que descargue, sino que NO descargue
   * cuando no corresponde: el archivo de un cliente es información contable de
   * un tercero, y el sistema existe para que eso no se mezcle.
   */
  describe('abrir el archivo de un documento', () => {
    async function documentoConArchivo(clienteId: string): Promise<string> {
      const evidenciaId = randomUUID();
      ctx.evidencias.evidencias.push({
        id: evidenciaId,
        clienteId,
        nombreArchivo: 'Factura enero.pdf',
        rutaOneDrive: 'EFFORT Control 360/Entrada/x/Factura enero.pdf',
        itemIdOneDrive: 'item-1',
        tipoMime: 'application/pdf',
        tamanoBytes: 1024n,
      });
      ctx.drive.archivos.set('item-1', Buffer.from('%PDF-1.4 contenido de prueba'));

      const doc = await ctx.documentos.registrar({
        clienteId,
        periodo: '2026-03',
        tipo: 'FACTURA_COMPRA',
        canalRecepcion: 'ONEDRIVE',
        recibidoEn: new Date('2026-03-10T12:00:00Z'),
        rucEmisor: null, timbrado: null, numeroComprobante: null,
        total: null, tasa: null, anulado: false,
        evidenciaId,
        observaciones: null,
        creadoPorUsuarioId: 'usr-direccion',
      });
      return doc.id;
    }

    it('devuelve el archivo con su tipo y su nombre', async () => {
      const id = await documentoConArchivo(MIO);

      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/documentos/${id}/archivo`, headers: { cookie: direccion },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(respuesta.headers['content-type']).toBe('application/pdf');
      expect(String(respuesta.headers['content-disposition'])).toContain('Factura%20enero.pdf');
      expect(respuesta.rawPayload.toString()).toContain('contenido de prueba');
    });

    it('deja constancia en la bitácora de quién abrió qué archivo', async () => {
      const id = await documentoConArchivo(MIO);

      await ctx.app.inject({
        method: 'GET', url: `/api/v1/documentos/${id}/archivo`, headers: { cookie: direccion },
      });

      const evento = ctx.bitacora.filas.find((e) => e.accion === 'evidencia.archivo_abierto');
      expect(evento).toBeDefined();
      expect(evento?.clienteId).toBe(MIO);
    });

    it('un usuario sin acceso a ese cliente no puede abrir su archivo', async () => {
      const id = await documentoConArchivo(AJENO);

      const respuesta = await ctx.app.inject({
        // El auxiliar solo tiene MIO en su cartera.
        method: 'GET', url: `/api/v1/documentos/${id}/archivo`, headers: { cookie: auxiliar },
      });

      expect(respuesta.statusCode).toBe(404);
      expect(ctx.drive.leidos).toHaveLength(0);
    });

    it('un documento sin archivo asociado lo dice, no falla de forma confusa', async () => {
      const doc = await ctx.documentos.registrar({
        clienteId: MIO, periodo: '2026-03', tipo: 'ACTA', canalRecepcion: 'ONEDRIVE',
        recibidoEn: new Date('2026-03-10T12:00:00Z'),
        rucEmisor: null, timbrado: null, numeroComprobante: null,
        total: null, tasa: null, anulado: false, evidenciaId: null, observaciones: null,
        creadoPorUsuarioId: 'usr-direccion',
      });

      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/documentos/${doc.id}/archivo`, headers: { cookie: direccion },
      });

      expect(respuesta.statusCode).toBe(404);
      expect(respuesta.json()['error']).toBe('sin_archivo');
    });
  });

  it('registra un comprobante y devuelve el importe como texto, no como número', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada }, payload: comprobante,
    });

    expect(respuesta.statusCode).toBe(201);
    const { documento } = JSON.parse(respuesta.body);

    // Si viajara como número, un importe grande perdería precisión en el JSON.
    expect(documento.total).toBe('1100000');
    expect(typeof documento.total).toBe('string');
  });

  it('exige la terna completa de identificación del comprobante', async () => {
    // Sin timbrado ni número, el comprobante no se puede conciliar contra SIGA
    // ni detectar como duplicado.
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada },
      payload: { ...comprobante, timbrado: null, numeroComprobante: null },
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('acepta un documento sin identificación de comprobante (un contrato, un acta)', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada },
      payload: {
        periodo: '2026-03', tipo: 'CONTRATO', canalRecepcion: 'EMAIL',
        recibidoEn: '2026-04-05T12:00:00Z',
        rucEmisor: null, timbrado: null, numeroComprobante: null,
        total: null, tasa: null,
      },
    });

    expect(respuesta.statusCode).toBe(201);
  });

  it('un documento con importe debe declarar su tasa de IVA', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada }, payload: { ...comprobante, tasa: null },
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('no se pueden cargar documentos en un cliente ajeno', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${AJENO}/documentos`,
      headers: { cookie: direccionAcotada }, payload: comprobante,
    });

    expect(respuesta.statusCode).toBe(403);
    expect(ctx.documentos.documentos).toHaveLength(0);
  });

  it('solo_lectura no puede cargar documentos', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: soloLectura }, payload: comprobante,
    });

    expect(respuesta.statusCode).toBe(403);
  });

  it('rechazar un documento exige explicar por qué', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada }, payload: comprobante,
    });
    const { documento } = JSON.parse(alta.body);

    const sinMotivo = await ctx.app.inject({
      method: 'PATCH', url: `/api/v1/documentos/${documento.id}/estado`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'RECHAZADO' },
    });
    expect(sinMotivo.statusCode).toBe(400);

    const conMotivo = await ctx.app.inject({
      method: 'PATCH', url: `/api/v1/documentos/${documento.id}/estado`,
      headers: { cookie: direccionAcotada },
      payload: { estado: 'RECHAZADO', motivoRechazo: 'Comprobante ilegible.' },
    });
    expect(conMotivo.statusCode).toBe(200);
  });

  it('el cambio de estado queda en la bitácora con el valor anterior', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/documentos`,
      headers: { cookie: direccionAcotada }, payload: comprobante,
    });
    const { documento } = JSON.parse(alta.body);

    await ctx.app.inject({
      method: 'PATCH', url: `/api/v1/documentos/${documento.id}/estado`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'CARGADO_EN_SIGA' },
    });

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'documento.cambio_estado');
    expect(entrada).toBeDefined();
    expect((entrada?.datosAntes as Record<string, unknown>)['estado']).toBe('RECIBIDO');
    expect((entrada?.datosDespues as Record<string, unknown>)['estado']).toBe('CARGADO_EN_SIGA');
  });
});

/* ========================================================================== */

describe('proceso mensual', () => {
  it('editar un período que nadie abrió lo crea al vuelo', async () => {
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { comprobantesRetirados: true, documentosRecibidos: 42 },
    });

    expect(respuesta.statusCode).toBe(200);
    const { proceso } = JSON.parse(respuesta.body);
    expect(proceso.comprobantesRetirados).toBe(true);
    expect(proceso.documentosRecibidos).toBe(42);
  });

  it('el IVA no puede quedar a pagar y a favor al mismo tiempo', async () => {
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { ivaSaldoAPagar: '500000', ivaSaldoAFavor: '300000' },
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('acepta saldo a pagar con el otro en cero', async () => {
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { ivaSaldoAPagar: '500000', ivaSaldoAFavor: '0' },
    });

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body).proceso.ivaSaldoAPagar).toBe('500000');
  });

  it('rechaza campos que no existen en el proceso mensual', async () => {
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { clienteId: AJENO, comprobantesRetirados: true },
    });

    // clienteId no es editable: mover un mes de un cliente a otro no es una edición.
    expect(respuesta.statusCode).toBe(400);
  });

  it('el tablero del período solo trae los clientes de la cartera', async () => {
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada }, payload: { comprobantesRetirados: true },
    });
    ctx.procesoMensual.procesos.push({
      ...ctx.procesoMensual.procesos[0]!, id: 'otro', clienteId: AJENO,
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/proceso-mensual/2026-03', headers: { cookie: direccionAcotada },
    });

    const { procesos } = JSON.parse(respuesta.body);
    expect(procesos).toHaveLength(1);
    expect(procesos[0].clienteId).toBe(MIO);
  });

  it('documentosReales cuenta desde la tabla documento, incluso sin fila de proceso mensual (tarea 142)', async () => {
    await ctx.documentos.registrar({
      clienteId: MIO,
      periodo: '2026-03',
      tipo: 'FACTURA_COMPRA',
      canalRecepcion: 'ONEDRIVE',
      recibidoEn: new Date('2026-03-10T12:00:00Z'),
      rucEmisor: null, timbrado: null, numeroComprobante: null,
      total: null, tasa: null, anulado: false,
      evidenciaId: null, observaciones: null,
      creadoPorUsuarioId: 'usr-direccion',
    });
    const rechazado = await ctx.documentos.registrar({
      clienteId: MIO,
      periodo: '2026-03',
      tipo: 'FACTURA_COMPRA',
      canalRecepcion: 'ONEDRIVE',
      recibidoEn: new Date('2026-03-11T12:00:00Z'),
      rucEmisor: null, timbrado: null, numeroComprobante: null,
      total: null, tasa: null, anulado: false,
      evidenciaId: null, observaciones: null,
      creadoPorUsuarioId: 'usr-direccion',
    });
    await ctx.documentos.cambiarEstado(rechazado.id, 'RECHAZADO', 'Motivo de prueba', 'usr-direccion');

    // Sin ninguna fila en proceso_mensual: el cliente está "Sin iniciar" y
    // aun así el conteo real tiene que aparecer.
    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/proceso-mensual/2026-03', headers: { cookie: direccionAcotada },
    });

    const { procesos, documentosReales } = JSON.parse(respuesta.body);
    expect(procesos).toHaveLength(0);
    expect(documentosReales[MIO]).toBe(1);
  });

  it('solo dirección edita el proceso: ni un auxiliar ni un solo_lectura (2026-09-24)', async () => {
    const conDireccion = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: direccionAcotada }, payload: { documentosRecibidos: 10 },
    });
    expect(conDireccion.statusCode).toBe(200);

    const conAuxiliar = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: auxiliar }, payload: { documentosRecibidos: 10 },
    });
    expect(conAuxiliar.statusCode).toBe(403);

    const conLectura = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/proceso-mensual/2026-03`,
      headers: { cookie: soloLectura }, payload: { documentosRecibidos: 10 },
    });
    expect(conLectura.statusCode).toBe(403);
  });
});

/* ========================================================================== */

describe('radar de vencimientos', () => {
  const abogacia = {
    tipoDocumento: 'CONSTANCIA',
    descripcion: 'Presentación anual ante Abogacía',
    entidad: 'Abogacía del Tesoro',
    fechaVencimiento: '2026-04-28',
    riesgo: 'CRITICO',
  };

  it('calcula los días restantes en zona Paraguay, no en la del navegador', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada }, payload: abogacia,
    });

    expect(respuesta.statusCode).toBe(201);
    const { vencimiento } = JSON.parse(respuesta.body);

    // Del 21 al 28 de abril de 2026 hay 7 días.
    expect(vencimiento.diasRestantes).toBe(7);
    expect(vencimiento.nivelAlerta).toBe('ALTA');
  });

  it('clasifica el nivel de alerta según los días que faltan', async () => {
    // Umbrales: critica <= 2, alta <= 7, media <= 15, informativa <= 30.
    const fechas: Array<[string, number, string]> = [
      ['2026-04-19', -2, 'VENCIDO'],
      ['2026-04-22', 1, 'CRITICA'],
      ['2026-04-23', 2, 'CRITICA'],
      ['2026-04-27', 6, 'ALTA'],
      ['2026-04-28', 7, 'ALTA'],
      ['2026-04-30', 9, 'MEDIA'],
      ['2026-05-06', 15, 'MEDIA'],
      ['2026-05-07', 16, 'INFORMATIVA'],
      ['2026-05-21', 30, 'INFORMATIVA'],
      ['2026-05-22', 31, 'SIN_ALERTA'],
    ];

    for (const [fecha, dias, nivel] of fechas) {
      const respuesta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
        headers: { cookie: direccionAcotada },
        payload: { ...abogacia, fechaVencimiento: fecha },
      });

      const { vencimiento } = JSON.parse(respuesta.body);
      expect(vencimiento.diasRestantes, `fecha ${fecha}`).toBe(dias);
      expect(vencimiento.nivelAlerta, `fecha ${fecha}`).toBe(nivel);
    }
  });

  it('el radar resume cuántos hay en cada nivel', async () => {
    for (const fecha of ['2026-04-19', '2026-04-22', '2026-04-30']) {
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
        headers: { cookie: direccionAcotada },
        payload: { ...abogacia, fechaVencimiento: fecha },
      });
    }

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada },
    });

    const { resumen, vencimientos } = JSON.parse(respuesta.body);
    expect(resumen.VENCIDO).toBe(1); // 19/04, dos días atrás
    expect(resumen.CRITICA).toBe(1); // 22/04, mañana
    expect(resumen.MEDIA).toBe(1); //   30/04, en nueve días

    // Ordenado por urgencia: lo que ya venció va primero.
    expect(vencimientos[0].fechaVencimiento).toBe('2026-04-19');
  });

  it('rechaza una emisión posterior al vencimiento', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada },
      payload: { ...abogacia, fechaEmision: '2026-05-01' },
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('marcar como presentado saca la obligación del radar', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada }, payload: abogacia,
    });
    const { vencimiento } = JSON.parse(alta.body);

    const presentar = await ctx.app.inject({
      method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
      headers: { cookie: direccionAcotada },
      payload: { fechaPresentacion: '2026-04-20' },
    });
    expect(presentar.statusCode).toBe(200);

    const radar = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada },
    });
    expect(JSON.parse(radar.body).vencimientos).toHaveLength(0);
  });

  /*
   * Daniel, 2026-09-15: "no hace falta que pongas que tiene multa, sino
   * solamente los días de atraso". Lo presentado sale del radar pero no
   * desaparece: queda en esta lista con cuántos días después se presentó.
   */
  it('lo presentado se lista con los días de atraso, y cero es a tiempo', async () => {
    for (const [fechaPresentacion, descripcion] of [
      ['2026-04-28', 'A tiempo'],
      ['2026-05-08', 'Diez días tarde'],
    ] as const) {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
        headers: { cookie: direccionAcotada }, payload: { ...abogacia, descripcion },
      });
      const { vencimiento } = JSON.parse(alta.body);
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
        headers: { cookie: direccionAcotada }, payload: { fechaPresentacion },
      });
    }

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos/presentados', headers: { cookie: direccionAcotada },
    });

    expect(respuesta.statusCode).toBe(200);
    const { presentados } = JSON.parse(respuesta.body);
    const dias = Object.fromEntries(
      presentados.map((p: { descripcion: string; diasDeAtraso: number }) => [p.descripcion, p.diasDeAtraso]),
    );
    expect(dias).toEqual({ 'A tiempo': 0, 'Diez días tarde': 10 });
  });

  it('un cliente dado de baja no aparece en el radar ni en los presentados', async () => {
    for (const cookie of [direccionAcotada]) {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`, headers: { cookie }, payload: abogacia,
      });
      expect(alta.statusCode).toBe(201);
    }
    const otro = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`, headers: { cookie: direccionAcotada }, payload: { ...abogacia, descripcion: 'Ya presentado' },
    });
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/vencimientos/${JSON.parse(otro.body).vencimiento.id}/presentar`,
      headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-04-20' },
    });
    const indice = ctx.clientes.clientes.findIndex((c) => c.id === MIO);
    ctx.clientes.clientes[indice] = { ...ctx.clientes.clientes[indice]!, activo: false };

    const radar = await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada } });
    const presentados = await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos/presentados', headers: { cookie: direccionAcotada } });

    expect(JSON.parse(radar.body).vencimientos).toHaveLength(0);
    expect(JSON.parse(radar.body).resumen.VENCIDO + JSON.parse(radar.body).resumen.SIN_ALERTA + JSON.parse(radar.body).resumen.INFORMATIVA).toBe(0);
    expect(JSON.parse(presentados.body).presentados).toHaveLength(0);
  });

  it('no se puede presentar dos veces la misma obligación', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada }, payload: abogacia,
    });
    const { vencimiento } = JSON.parse(alta.body);

    await ctx.app.inject({
      method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
      headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-04-20' },
    });

    const segunda = await ctx.app.inject({
      method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
      headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-04-21' },
    });

    expect(segunda.statusCode).toBe(409);
  });

  it('la presentación queda en la bitácora: es la prueba de que se hizo', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada }, payload: abogacia,
    });
    const { vencimiento } = JSON.parse(alta.body);

    await ctx.app.inject({
      method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
      headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-04-20' },
    });

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'vencimiento.presentado');
    expect(entrada?.usuarioId).toBe('usr-direccion-acotada');
    expect((entrada?.datosDespues as Record<string, unknown>)['fechaPresentacion']).toBe(
      '2026-04-20',
    );
  });

  /*
   * «No aplica» (2026-11-12). El caso real: los anticipos de IRE. La planilla de
   * EFFORT dice que «depende de la liquidación del IRE para quedar o no obligado
   * a pagar», y sin esta acción la única salida era «Presentar» algo que nunca se
   * presentó, o dejarlo vencido para siempre.
   */
  describe('marcar que un vencimiento no corresponde', () => {
    async function crear() {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
        headers: { cookie: direccionAcotada }, payload: abogacia,
      });
      return JSON.parse(alta.body).vencimiento as { id: string };
    }
    const noAplica = (id: string, cookie: string, payload: unknown) =>
      ctx.app.inject({ method: 'POST', url: `/api/v1/vencimientos/${id}/no-aplica`, headers: { cookie }, payload: payload as never });

    it('sale del radar, y el motivo queda en la bitácora del cliente', async () => {
      const vencimiento = await crear();

      const respuesta = await noAplica(vencimiento.id, direccionAcotada, { motivo: 'El IRE 2025 no dejó impuesto a pagar: sin anticipo.' });
      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).vencimiento.estado).toBe('NO_APLICA');

      const radar = await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada } });
      expect(JSON.parse(radar.body).vencimientos).toHaveLength(0);

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'vencimiento.no_aplica');
      expect(entrada?.clienteId).toBe(MIO);
      expect(entrada?.usuarioId).toBe('usr-direccion-acotada');
      expect((entrada?.datosDespues as Record<string, unknown>)['motivo']).toBe('El IRE 2025 no dejó impuesto a pagar: sin anticipo.');
    });

    it('sin motivo no se puede: sacar algo del radar sin decir por qué es perderlo', async () => {
      const vencimiento = await crear();

      for (const payload of [{}, { motivo: '' }, { motivo: '   ' }, { motivo: 'no' }]) {
        const respuesta = await noAplica(vencimiento.id, direccionAcotada, payload);
        expect(respuesta.statusCode).toBe(400);
      }
      const radar = await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada } });
      expect(JSON.parse(radar.body).vencimientos).toHaveLength(1);
    });

    it('no se marca dos veces, ni sobre algo ya presentado', async () => {
      const uno = await crear();
      await noAplica(uno.id, direccionAcotada, { motivo: 'No corresponde este período.' });
      expect((await noAplica(uno.id, direccionAcotada, { motivo: 'No corresponde este período.' })).statusCode).toBe(409);

      const otro = await crear();
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${otro.id}/presentar`,
        headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-04-20' },
      });
      expect((await noAplica(otro.id, direccionAcotada, { motivo: 'No corresponde este período.' })).statusCode).toBe(409);
    });

    it('solo dirección: un responsable o un auxiliar no pueden sacar un vencimiento del radar', async () => {
      const vencimiento = await crear();

      for (const cookie of [responsable, auxiliar, soloLectura]) {
        const respuesta = await noAplica(vencimiento.id, cookie, { motivo: 'No corresponde este período.' });
        expect(respuesta.statusCode).toBe(403);
      }
      expect(ctx.bitacora.filas.some((f) => f.accion === 'vencimiento.no_aplica')).toBe(false);
    });
  });

  /*
   * «Pedir No aplica» (2026-12-02, Daniel). «No aplica» sigue siendo solo de
   * dirección (regla 12); el colaborador lo PIDE con motivo y dirección lo aprueba
   * con un clic. El pedido es una consulta común que además nombra el vencimiento.
   */
  describe('pedir «No aplica» (colaborador) y aprobarlo (dirección)', () => {
    const MOTIVO = 'La liquidación del IRE 2025 no dejó impuesto: no hay anticipo.';
    async function crear(clienteId = MIO) {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${clienteId}/vencimientos`,
        headers: { cookie: direccion }, payload: abogacia,
      });
      return JSON.parse(alta.body).vencimiento as { id: string; descripcion: string };
    }
    const pedir = (id: string, cookie: string, payload: unknown) =>
      ctx.app.inject({ method: 'POST', url: `/api/v1/vencimientos/${id}/pedir-no-aplica`, headers: { cookie }, payload: payload as never });
    const aprobar = (pedidoId: string, cookie: string) =>
      ctx.app.inject({ method: 'POST', url: `/api/v1/seguimiento/pedidos-equipo/${pedidoId}/aprobar-no-aplica`, headers: { cookie } });

    it('el colaborador lo pide con motivo: llega a toda dirección como consulta del vencimiento, que sigue en el radar', async () => {
      const vencimiento = await crear();

      const respuesta = await pedir(vencimiento.id, auxiliar, { motivo: MOTIVO });

      expect(respuesta.statusCode).toBe(201);
      const { pedido } = JSON.parse(respuesta.body);
      expect(pedido).toMatchObject({
        solicitanteUsuarioId: 'usr-auxiliar', clienteId: MIO, vencimientoId: vencimiento.id, estado: 'ABIERTO',
      });
      expect(pedido.asunto).toBe(`Pedido de «No aplica»: ${vencimiento.descripcion}`.slice(0, 200));
      expect(pedido.destinatarioUsuarioIds).toEqual(expect.arrayContaining(['usr-direccion', 'usr-direccion-acotada']));
      expect(ctx.pedidos.mensajes.find((m) => m.pedidoId === pedido.id)?.texto).toBe(MOTIVO);

      const radar = JSON.parse((await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: auxiliar } })).body);
      const fila = radar.vencimientos.find((v: { id: string }) => v.id === vencimiento.id);
      expect(fila.estado).not.toBe('NO_APLICA');
      expect(fila.pedidoDeNoAplica).toEqual({ pedidoId: pedido.id, solicitanteNombre: expect.any(String) });
    });

    it('sin motivo, 400; fuera de su cartera, 404; de nuevo mientras está abierto, 409', async () => {
      const mio = await crear();
      const ajeno = await crear(AJENO);

      expect((await pedir(mio.id, auxiliar, { motivo: 'no' })).statusCode).toBe(400);
      expect((await pedir(ajeno.id, auxiliar, { motivo: MOTIVO })).statusCode).toBe(404);
      expect((await pedir(mio.id, auxiliar, { motivo: MOTIVO })).statusCode).toBe(201);
      expect((await pedir(mio.id, auxiliar, { motivo: MOTIVO })).statusCode).toBe(409);
      expect(ctx.pedidos.pedidos).toHaveLength(1);
    });

    it('dirección no lo pide: lo marca directo', async () => {
      const vencimiento = await crear();

      expect((await pedir(vencimiento.id, direccion, { motivo: MOTIVO })).statusCode).toBe(403);
      expect(ctx.pedidos.pedidos).toHaveLength(0);
    });

    it('aprobar lo marca «No aplica» con el motivo del colaborador, contesta en el hilo y resuelve el pedido', async () => {
      const vencimiento = await crear();
      const { pedido } = JSON.parse((await pedir(vencimiento.id, auxiliar, { motivo: MOTIVO })).body);

      const respuesta = await aprobar(pedido.id, direccion);

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).pedido.estado).toBe('RESUELTO');
      expect((await ctx.vencimientos.buscarPorId(vencimiento.id, null))?.estado).toBe('NO_APLICA');
      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'vencimiento.no_aplica');
      expect(entrada?.usuarioId).toBe('usr-direccion');
      expect(entrada?.datosDespues).toMatchObject({ motivo: MOTIVO, pedidoId: pedido.id, pedidoPorUsuarioId: 'usr-auxiliar' });
      const ultimo = ctx.pedidos.mensajes.filter((m) => m.pedidoId === pedido.id).at(-1);
      expect(ultimo?.autorUsuarioId).toBe('usr-direccion');
      expect(ultimo?.texto).toMatch(/^Aprobado/);
      expect(ultimo?.notaInterna).toBe(false);
    });

    it('si dirección ya la había marcado directo, aprobar solo resuelve el pedido', async () => {
      const vencimiento = await crear();
      const { pedido } = JSON.parse((await pedir(vencimiento.id, auxiliar, { motivo: MOTIVO })).body);
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/no-aplica`,
        headers: { cookie: direccion }, payload: { motivo: 'No corresponde este período.' },
      });

      const respuesta = await aprobar(pedido.id, direccion);

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).pedido.estado).toBe('RESUELTO');
      expect(ctx.bitacora.filas.filter((f) => f.accion === 'vencimiento.no_aplica')).toHaveLength(1);
    });

    it('no se aprueba sobre algo ya presentado, ni un pedido que no es de «No aplica», ni dos veces', async () => {
      const vencimiento = await crear();
      const { pedido } = JSON.parse((await pedir(vencimiento.id, auxiliar, { motivo: MOTIVO })).body);
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
        headers: { cookie: direccion }, payload: { fechaPresentacion: '2026-04-20' },
      });
      expect((await aprobar(pedido.id, direccion)).statusCode).toBe(409);

      const consulta = await ctx.app.inject({
        method: 'POST', url: '/api/v1/seguimiento/consultas', headers: { cookie: auxiliar },
        payload: { texto: 'No encuentro dónde se carga una prórroga.' },
      });
      expect(consulta.statusCode).toBe(201);
      expect((await aprobar(JSON.parse(consulta.body).pedido.id, direccion)).statusCode).toBe(409);

      const otro = await crear();
      const segundo = JSON.parse((await pedir(otro.id, auxiliar, { motivo: MOTIVO })).body).pedido;
      expect((await aprobar(segundo.id, direccion)).statusCode).toBe(200);
      expect((await aprobar(segundo.id, direccion)).statusCode).toBe(409);
    });

    it('solo dirección aprueba', async () => {
      const vencimiento = await crear();
      const { pedido } = JSON.parse((await pedir(vencimiento.id, auxiliar, { motivo: MOTIVO })).body);

      for (const cookie of [auxiliar, responsable, soloLectura]) {
        expect((await aprobar(pedido.id, cookie)).statusCode).toBe(403);
      }
      expect((await ctx.vencimientos.buscarPorId(vencimiento.id, null))?.estado).not.toBe('NO_APLICA');
    });
  });

  /*
   * Prórroga (tarea 146). El caso real: la RG 50/2026 corrió los estados
   * financieros del ejercicio 2025 de abril al 30/06/2026, y por no tenerlo
   * cargado el sistema mostraba tres clientes con 60 días de atraso que en
   * realidad habían presentado a tiempo.
   */
  describe('prórroga de un vencimiento', () => {
    async function crear() {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
        headers: { cookie: direccionAcotada }, payload: abogacia,
      });
      return JSON.parse(alta.body).vencimiento as { id: string; fechaVencimiento: string };
    }

    it('corre la fecha y conserva la que fijaba el calendario', async () => {
      const vencimiento = await crear();

      const respuesta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: direccionAcotada },
        payload: { nuevaFecha: '2026-06-30', motivo: 'RG 50/2026' },
      });

      expect(respuesta.statusCode).toBe(200);
      const prorrogado = JSON.parse(respuesta.body).vencimiento;
      expect(prorrogado.fechaVencimiento).toBe('2026-06-30');
      expect(prorrogado.fechaVencimientoOriginal).toBe(vencimiento.fechaVencimiento);
    });

    it('una segunda prórroga no pisa la fecha original: la que importa es la del calendario', async () => {
      const vencimiento = await crear();
      const prorrogar = (nuevaFecha: string) =>
        ctx.app.inject({
          method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
          headers: { cookie: direccionAcotada }, payload: { nuevaFecha, motivo: 'RG 50/2026' },
        });

      await prorrogar('2026-06-30');
      const segunda = await prorrogar('2026-07-31');

      const prorrogado = JSON.parse(segunda.body).vencimiento;
      expect(prorrogado.fechaVencimiento).toBe('2026-07-31');
      expect(prorrogado.fechaVencimientoOriginal).toBe(vencimiento.fechaVencimiento);
    });

    it('exige un motivo: una fecha que no sigue la regla tiene que decir por qué', async () => {
      const vencimiento = await crear();

      const respuesta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: direccionAcotada }, payload: { nuevaFecha: '2026-06-30' },
      });

      expect(respuesta.statusCode).toBe(400);
    });

    it('rechaza prorrogar a la misma fecha que ya tenía', async () => {
      const vencimiento = await crear();

      const respuesta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: direccionAcotada },
        payload: { nuevaFecha: vencimiento.fechaVencimiento, motivo: 'RG 50/2026' },
      });

      expect(respuesta.statusCode).toBe(400);
    });

    it('un rol de solo lectura no puede prorrogar', async () => {
      const vencimiento = await crear();

      const respuesta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: soloLectura },
        payload: { nuevaFecha: '2026-06-30', motivo: 'RG 50/2026' },
      });

      expect(respuesta.statusCode).toBe(403);
    });

    it('queda en la bitácora con la fecha que tenía antes y el motivo', async () => {
      const vencimiento = await crear();

      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: direccionAcotada },
        payload: { nuevaFecha: '2026-06-30', motivo: 'RG 50/2026' },
      });

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'vencimiento.prorrogado');
      expect((entrada?.datosAntes as Record<string, unknown>)['fechaVencimiento']).toBe(
        vencimiento.fechaVencimiento,
      );
      expect((entrada?.datosDespues as Record<string, unknown>)['motivo']).toBe('RG 50/2026');
    });

    /*
     * Prórroga por resolución (Daniel, 2026-09-22): *"ahora son solo 5
     * clientes, pero cuando acepten serán más de 140 adicionales y no quiero
     * estar perdiendo minutos con cada uno"*. Una resolución de la DNIT no
     * alcanza a una fila: alcanza a todos los contribuyentes de un régimen.
     *
     * Dos modos, como el importador de comprobantes: `simulacion` dice a
     * quiénes alcanzaría sin escribir nada, `real` aplica. El modo no tiene
     * valor por defecto — una escritura masiva no se dispara por omisión.
     */
    describe('prórroga por resolución (en lote)', () => {
      const MISMA = 'Estados Financieros — período 2025-12';

      async function crearTres() {
        // Dos del cliente propio con la misma descripción, uno distinto.
        for (const [descripcion, fechaVencimiento] of [
          [MISMA, '2026-04-20'],
          [MISMA, '2026-04-27'],
          ['IRE — período 2025-12', '2026-04-20'],
        ] as const) {
          await ctx.app.inject({
            method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
            headers: { cookie: direccionAcotada },
            payload: { ...abogacia, descripcion, fechaVencimiento },
          });
        }
      }

      it('la simulación dice a quiénes alcanza y no escribe nada', async () => {
        await crearTres();

        const respuesta = await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: direccionAcotada },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'simulacion' },
        });

        expect(respuesta.statusCode).toBe(200);
        const cuerpo = JSON.parse(respuesta.body);
        expect(cuerpo.alcanzados).toHaveLength(2);
        expect(cuerpo.aplicados).toBe(0);
        // Nada cambió: las fechas siguen siendo las del calendario.
        const radar = JSON.parse(
          (await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada } })).body,
        );
        expect(radar.vencimientos.every((v: { fechaVencimiento: string }) => v.fechaVencimiento !== '2026-06-30')).toBe(true);
      });

      it('en modo real los corre a todos, y solo a los de esa obligación', async () => {
        await crearTres();

        const respuesta = await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: direccionAcotada },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'real' },
        });

        expect(JSON.parse(respuesta.body).aplicados).toBe(2);
        const radar = JSON.parse(
          (await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada } })).body,
        );
        const porDescripcion = (d: string) =>
          radar.vencimientos.filter((v: { descripcion: string }) => v.descripcion === d);
        expect(porDescripcion(MISMA).map((v: { fechaVencimiento: string }) => v.fechaVencimiento)).toEqual([
          '2026-06-30', '2026-06-30',
        ]);
        // Cada uno conserva la fecha que le fijaba el calendario, que no es la misma.
        expect(
          porDescripcion(MISMA).map((v: { fechaVencimientoOriginal: string }) => v.fechaVencimientoOriginal).sort(),
        ).toEqual(['2026-04-20', '2026-04-27']);
        expect(porDescripcion('IRE — período 2025-12')[0].fechaVencimiento).toBe('2026-04-20');
      });

      it('repetirlo no rompe ni vuelve a escribir: los que ya están en esa fecha se saltan', async () => {
        await crearTres();
        const aplicar = () =>
          ctx.app.inject({
            method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
            headers: { cookie: direccionAcotada },
            payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'real' },
          });

        await aplicar();
        const segunda = await aplicar();

        expect(segunda.statusCode).toBe(200);
        expect(JSON.parse(segunda.body).aplicados).toBe(0);
        expect(JSON.parse(segunda.body).yaEstaban).toBe(2);
      });

      it('deja una entrada de bitácora por vencimiento, no una sola del lote', async () => {
        await crearTres();

        await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: direccionAcotada },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'real' },
        });

        const entradas = ctx.bitacora.filas.filter((f) => f.accion === 'vencimiento.prorrogado');
        expect(entradas).toHaveLength(2);
        expect(new Set(entradas.map((e) => e.entidadId)).size).toBe(2);
      });

      it('no alcanza a un cliente fuera de la cartera de quien lo pide', async () => {
        ctx.vencimientos.vencimientos.push({
          id: 'venc-ajeno-eeff', clienteId: AJENO, tipoDocumento: 'CONSTANCIA',
          descripcion: MISMA, entidad: 'DNIT', fechaEmision: null,
          fechaVencimiento: new Date('2026-04-20'), fechaPresentacion: null,
          responsableId: null, estado: 'VIGENTE', riesgo: 'ALTO',
          evidenciaId: null, proximaAccion: null,
        });

        const respuesta = await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: direccionAcotada },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'real' },
        });

        expect(JSON.parse(respuesta.body).aplicados).toBe(0);
        const ajeno = ctx.vencimientos.vencimientos.find((v) => v.id === 'venc-ajeno-eeff');
        expect(ajeno?.fechaVencimiento.toISOString().slice(0, 10)).toBe('2026-04-20');
      });

      it('un rol de solo lectura no puede prorrogar en lote', async () => {
        await crearTres();

        const respuesta = await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: auxiliar },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026', modo: 'real' },
        });

        expect(respuesta.statusCode).toBe(403);
      });

      it('sin modo explícito no hace nada: una escritura masiva no se dispara por omisión', async () => {
        await crearTres();

        const respuesta = await ctx.app.inject({
          method: 'POST', url: '/api/v1/vencimientos/prorrogar-lote',
          headers: { cookie: direccionAcotada },
          payload: { descripcion: MISMA, nuevaFecha: '2026-06-30', motivo: 'RG 50/2026' },
        });

        expect(respuesta.statusCode).toBe(400);
      });
    });

    /*
     * El caso que importa de verdad: DIBEC, ECOAGRO y FUMIPRO ya estaban
     * PRESENTADAS cuando salió la resolución. El atraso que mostraba el sistema
     * era falso, y la prórroga tiene que poder aplicarse a lo ya presentado.
     */
    it('prorrogar un vencimiento ya presentado deja el atraso en cero y lo dice en la lista de presentados', async () => {
      const vencimiento = await crear();
      // Presentado el 2026-05-08 contra un vencimiento del 2026-04-28: 10 días.
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/presentar`,
        headers: { cookie: direccionAcotada }, payload: { fechaPresentacion: '2026-05-08' },
      });
      const antes = await ctx.app.inject({
        method: 'GET', url: '/api/v1/vencimientos/presentados', headers: { cookie: direccionAcotada },
      });
      expect(JSON.parse(antes.body).presentados[0].diasDeAtraso).toBe(10);
      expect(JSON.parse(antes.body).presentados[0].fechaVencimientoOriginal).toBeNull();

      const prorroga = await ctx.app.inject({
        method: 'POST', url: `/api/v1/vencimientos/${vencimiento.id}/prorrogar`,
        headers: { cookie: direccionAcotada },
        payload: { nuevaFecha: '2026-06-30', motivo: 'RG 50/2026' },
      });
      expect(prorroga.statusCode).toBe(200);

      const despues = await ctx.app.inject({
        method: 'GET', url: '/api/v1/vencimientos/presentados', headers: { cookie: direccionAcotada },
      });
      const [fila] = JSON.parse(despues.body).presentados;
      expect(fila.diasDeAtraso).toBe(0);
      expect(fila.fechaVencimiento).toBe('2026-06-30');
      expect(fila.fechaVencimientoOriginal).toBe(vencimiento.fechaVencimiento);
      expect(fila.motivoProrroga).toBe('RG 50/2026');
    });
  });

  it('el radar de un usuario no incluye vencimientos de clientes ajenos', async () => {
    ctx.vencimientos.vencimientos.push({
      id: 'venc-ajeno', clienteId: AJENO, tipoDocumento: 'CERTIFICADO',
      descripcion: 'De otro cliente', entidad: 'DNIT',
      fechaEmision: null, fechaVencimiento: new Date('2026-04-25'),
      fechaPresentacion: null, responsableId: null, estado: 'VIGENTE',
      riesgo: 'ALTO', evidenciaId: null, proximaAccion: null,
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos', headers: { cookie: direccionAcotada },
    });

    expect(JSON.parse(respuesta.body).vencimientos).toHaveLength(0);
  });
});

/* ========================================================================== */

describe('faltantes de OneDrive (tarea 152)', () => {
  /** 21/04/2026 es HOY: ambas fechas están vencidas y sin presentar. */
  function vencido(datos: {
    id: string;
    clienteId: string;
    periodo: string;
    tipoDocumento: string;
    descripcion: string;
    fechaVencimiento: string;
  }) {
    ctx.vencimientos.vencimientos.push({
      id: datos.id,
      clienteId: datos.clienteId,
      tipoDocumento: datos.tipoDocumento,
      descripcion: datos.descripcion,
      entidad: 'DNIT',
      fechaEmision: null,
      fechaVencimiento: new Date(`${datos.fechaVencimiento}T00:00:00.000Z`),
      fechaPresentacion: null,
      responsableId: null,
      estado: 'VIGENTE',
      riesgo: 'MEDIO',
      evidenciaId: null,
      proximaAccion: null,
      fechaVencimientoOriginal: null,
      motivoProrroga: null,
      periodo: datos.periodo,
    });
  }

  it('agrupa por cliente y período, sin liquidación cargada (libroRg90 no conectado en esta suite)', async () => {
    vencido({
      id: 'iva-1', clienteId: MIO, periodo: '2026-02',
      tipoDocumento: 'IVA_GENERAL', descripcion: 'IVA General — período 2026-02',
      fechaVencimiento: '2026-03-12',
    });
    vencido({
      id: 'rg90-1', clienteId: MIO, periodo: '2026-02',
      tipoDocumento: 'PLANILLA_RG90', descripcion: 'Planilla RG 90 — libro de compras y ventas — período 2026-02',
      fechaVencimiento: '2026-03-12',
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos/faltantes', headers: { cookie: direccionAcotada },
    });

    expect(respuesta.statusCode).toBe(200);
    const { faltantes } = JSON.parse(respuesta.body);
    expect(faltantes).toHaveLength(1);
    expect(faltantes[0].clienteNombre).toBe('GARSO S.A.');
    expect(faltantes[0].periodo).toBe('2026-02');
    expect(faltantes[0].obligaciones).toHaveLength(2);
    // Sin `libroRg90` conectado (deps no lo trae en esta suite), un período que
    // sí lo necesita queda en SIN_LIQUIDACION, no en un valor inventado.
    expect(faltantes[0].estadoPlanillaRg90).toBe('SIN_LIQUIDACION');
  });

  it('un EEFF vencido no exige planilla RG 90: NO_APLICA', async () => {
    vencido({
      id: 'eeff-1', clienteId: MIO, periodo: '2025-12',
      tipoDocumento: 'EEFF', descripcion: 'Estados Financieros — período 2025-12',
      fechaVencimiento: '2026-04-15',
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos/faltantes', headers: { cookie: direccionAcotada },
    });

    const { faltantes } = JSON.parse(respuesta.body);
    expect(faltantes[0].estadoPlanillaRg90).toBe('NO_APLICA');
  });

  it('un vencimiento no vencido (o ya presentado) no aparece en la lista', async () => {
    vencido({
      id: 'no-vencido', clienteId: MIO, periodo: '2026-09',
      tipoDocumento: 'IVA_GENERAL', descripcion: 'IVA General — período 2026-09',
      fechaVencimiento: '2026-10-12', // futuro respecto de HOY (21/04/2026)
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos/faltantes', headers: { cookie: direccionAcotada },
    });

    expect(JSON.parse(respuesta.body).faltantes).toHaveLength(0);
  });

  it('respeta la cartera: un coordinador sin el cliente asignado no lo ve', async () => {
    vencido({
      id: 'ajeno-1', clienteId: AJENO, periodo: '2026-02',
      tipoDocumento: 'IVA_GENERAL', descripcion: 'IVA General — período 2026-02',
      fechaVencimiento: '2026-03-12',
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/vencimientos/faltantes', headers: { cookie: direccionAcotada },
    });

    expect(JSON.parse(respuesta.body).faltantes).toHaveLength(0);
  });

  it('exige el permiso vencimiento.ver: sin sesión, 401', async () => {
    const respuesta = await ctx.app.inject({ method: 'GET', url: '/api/v1/vencimientos/faltantes' });
    expect(respuesta.statusCode).toBe(401);
  });
});

/* ========================================================================== */

describe('actualizar ahora (tarea 152-bis)', () => {
  it('sin sesión, 401', async () => {
    const respuesta = await ctx.app.inject({ method: 'POST', url: '/api/v1/actualizar-ahora' });
    expect(respuesta.statusCode).toBe(401);
  });

  // 2026-09-24 (Daniel): el equipo tiene que poder refrescar su cliente sin
  // pedírselo a dirección. «Actualizar» trae lo que ya está en OneDrive; no cambia
  // ningún dato de negocio que alguien haya escrito.
  it.each([
    ['responsable', () => responsable],
    ['coordinador', () => coordinador],
    ['auxiliar', () => auxiliar],
    ['revisor de balance', () => revisor],
  ])('%s SÍ puede actualizar', async (_rol, cookie) => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/actualizar-ahora', headers: { cookie: cookie() },
    });
    expect(respuesta.statusCode).toBe(200);
  });

  it('solo lectura no puede actualizar', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/actualizar-ahora', headers: { cookie: soloLectura },
    });
    expect(respuesta.statusCode).toBe(403);
  });

  it('dirección puede: sincroniza, recalcula y evalúa, y devuelve un resumen', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/actualizar-ahora', headers: { cookie: direccion },
    });

    expect(respuesta.statusCode).toBe(200);
    const cuerpo = JSON.parse(respuesta.body);
    expect(cuerpo).toEqual(
      expect.objectContaining({
        archivosNuevos: 0,
        archivosConFallo: 0,
        ivaOcupado: false,
        presentacionesMarcadas: 0,
      }),
    );
  });

  it('queda en la bitácora como actualización manual', async () => {
    await ctx.app.inject({
      method: 'POST', url: '/api/v1/actualizar-ahora', headers: { cookie: direccion },
    });

    const entradas = ctx.bitacora.filas.filter((e) => e.accion === 'sistema.actualizacion_manual');
    expect(entradas).toHaveLength(1);
    expect((entradas[0]?.datosDespues as { disparo?: string } | null)?.disparo).toBe('manual');
  });

  it('responsable también puede (tiene las tres acciones)', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/actualizar-ahora', headers: { cookie: responsable },
    });
    expect(respuesta.statusCode).toBe(200);
  });
});

/* ========================================================================== */

describe('sincronizar OneDrive a pedido (2026-11-13)', () => {
  it('sin cliente, sincroniza lo que cambió de todos', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccion },
    });
    expect(respuesta.statusCode).toBe(200);
  });

  it('con un cliente, intenta solo ese cliente y lo deja en su bitácora', async () => {
    const indice = ctx.clientes.clientes.findIndex((c) => c.id === MIO);
    ctx.clientes.clientes[indice] = { ...ctx.clientes.clientes[indice]!, carpetaOneDriveId: 'carpeta-garso' };
    const otro = ctx.clientes.clientes.findIndex((c) => c.id === AJENO);
    ctx.clientes.clientes[otro] = { ...ctx.clientes.clientes[otro]!, carpetaOneDriveId: 'carpeta-ajeno' };

    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccion }, payload: { clienteId: MIO },
    });

    expect(respuesta.statusCode).toBe(200);
    // El drive de esta prueba no sabe listar carpetas: el fallo dice QUÉ cliente se intentó.
    const cuerpo = JSON.parse(respuesta.body);
    expect(cuerpo.modo).toBe('cliente');
    expect(cuerpo.fallos.map((f: { cliente: string }) => f.cliente)).toEqual(['GARSO S.A.']);
    const entrada = ctx.bitacora.filas.find((e) => e.accion === 'evidencia.onedrive_sincronizado' && e.clienteId === MIO);
    expect((entrada?.datosDespues as { disparo?: string } | null)?.disparo).toBe('manual, un cliente');
  });

  it('un cliente fuera de la cartera de quien lo pide no se sincroniza', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccionAcotada }, payload: { clienteId: AJENO },
    });
    expect([403, 404]).toContain(respuesta.statusCode);
  });

  it('un cliente sin carpeta conectada responde 409 y lo dice', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccion }, payload: { clienteId: MIO },
    });
    expect(respuesta.statusCode).toBe(409);
    expect(JSON.parse(respuesta.body).error).toBe('sin_carpeta');
  });

  it('un cliente que no existe responde 404', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccion },
      payload: { clienteId: '99999999-9999-4999-8999-999999999999' },
    });
    expect(respuesta.statusCode).toBe(404);
  });

  it('un campo de más en el pedido se rechaza', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: direccion },
      payload: { clienteId: MIO, todo: true },
    });
    expect(respuesta.statusCode).toBe(400);
  });

  it('solo lectura no puede sincronizar', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/onedrive/sincronizar', headers: { cookie: soloLectura }, payload: { clienteId: MIO },
    });
    expect(respuesta.statusCode).toBe(403);
  });
});

describe('solicitudes de documentación', () => {
  const PERIODO = '2026-03';

  it('abrir el seguimiento de un cliente para un período lo deja ABIERTA', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccionAcotada },
      payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });

    expect(respuesta.statusCode).toBe(201);
    const { solicitud } = JSON.parse(respuesta.body);
    expect(solicitud.estado).toBe('ABIERTA');
    expect(solicitud.recordatoriosEnviados).toBe(0);
  });

  it('abrir el mismo (cliente, período) dos veces no duplica', async () => {
    const primera = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccionAcotada },
      payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });
    const segunda = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccionAcotada },
      payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });

    expect(JSON.parse(primera.body).solicitud.id).toBe(JSON.parse(segunda.body).solicitud.id);
    expect(ctx.solicitudes.solicitudes).toHaveLength(1);
  });

  // 2026-12-02 (Daniel): «Abrir el seguimiento de 88 clientes» mandaba un pedido
  // por cliente, uno detrás de otro, y tardaba dos minutos. Ahora es un solo pedido.
  describe('abrir el seguimiento de todos en un solo pedido', () => {
    const URL_TODAS = '/api/v1/solicitudes-documentacion/abrir-todas';
    const INACTIVO = '33333333-3333-4333-8333-333333333333';

    it('abre el de cada cliente activo de la cartera y deja un evento por cliente', async () => {
      ctx.clientes.clientes.push(
        clienteMinimo({ id: INACTIVO, nombre: 'PAUSADO S.A.', ruc: '80020000-1', activo: false }),
      );

      const respuesta = await ctx.app.inject({
        method: 'POST', url: URL_TODAS, headers: { cookie: direccion },
        payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).abiertas).toBe(2);
      expect(ctx.solicitudes.solicitudes.map((s) => s.clienteId).sort()).toEqual([MIO, AJENO].sort());
      const eventos = ctx.bitacora.filas.filter((f) => f.accion === 'solicitud.registrada');
      expect(eventos.map((e) => e.clienteId).sort()).toEqual([MIO, AJENO].sort());
      expect(eventos.every((e) => e.usuarioId === 'usr-direccion')).toBe(true);
    });

    it('respeta la cartera de quien lo pide', async () => {
      const respuesta = await ctx.app.inject({
        method: 'POST', url: URL_TODAS, headers: { cookie: direccionAcotada },
        payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });

      expect(JSON.parse(respuesta.body).abiertas).toBe(1);
      expect(ctx.solicitudes.solicitudes.map((s) => s.clienteId)).toEqual([MIO]);
    });

    it('no duplica ni cuenta las que ya estaban abiertas', async () => {
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
        headers: { cookie: direccion }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });

      const respuesta = await ctx.app.inject({
        method: 'POST', url: URL_TODAS, headers: { cookie: direccion },
        payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });

      expect(JSON.parse(respuesta.body).abiertas).toBe(1);
      expect(ctx.solicitudes.solicitudes).toHaveLength(2);
      expect(ctx.bitacora.filas.filter((f) => f.accion === 'solicitud.registrada')).toHaveLength(2);
    });

    it('solo lectura no puede abrirlo', async () => {
      const respuesta = await ctx.app.inject({
        method: 'POST', url: URL_TODAS, headers: { cookie: soloLectura },
        payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });

      expect(respuesta.statusCode).toBe(403);
      expect(ctx.solicitudes.solicitudes).toHaveLength(0);
    });
  });

  /*
   * Recordatorio por WhatsApp (2026-12-02, Daniel): lo manda una persona (Ariana)
   * desde su WhatsApp; el sistema registra que se mandó. Lo pueden registrar
   * dirección y quien tenga la marca «Manda recordatorios a clientes», que solo
   * dirección prende o apaga. El sistema no envía nada (REGLA 0-bis).
   */
  describe('recordatorio por WhatsApp', () => {
    async function abrir(clienteId = MIO) {
      const alta = await ctx.app.inject({
        method: 'POST', url: `/api/v1/clientes/${clienteId}/solicitudes-documentacion`,
        headers: { cookie: direccion }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
      });
      return JSON.parse(alta.body).solicitud as { id: string };
    }
    const registrar = (solicitudId: string, cookie: string) =>
      ctx.app.inject({
        method: 'POST', url: `/api/v1/solicitudes-documentacion/${solicitudId}/recordatorio-whatsapp`,
        headers: { cookie },
      });
    const darMarca = (usuarioId: string) => {
      const usuario = ctx.usuarios.usuarios.find((u) => u.id === usuarioId)!;
      usuario.enviaRecordatorios = true;
    };

    it('dirección lo registra: contacto WhatsApp saliente de la solicitud, suma un aviso y queda en la bitácora', async () => {
      const solicitud = await abrir();

      const respuesta = await registrar(solicitud.id, direccion);

      expect(respuesta.statusCode).toBe(201);
      expect(ctx.contactos.contactos).toHaveLength(1);
      expect(ctx.contactos.contactos[0]).toMatchObject({
        clienteId: MIO, periodo: PERIODO, solicitudId: solicitud.id, canal: 'WHATSAPP', direccion: 'SALIENTE',
        origenContacto: 'MANUAL', registradoPorUsuarioId: 'usr-direccion', huboRespuesta: false,
        resumen: 'Recordatorio de documentación por WhatsApp',
      });
      expect(ctx.solicitudes.solicitudes[0]!.recordatoriosEnviados).toBe(1);
      const evento = ctx.bitacora.filas.find((f) => f.accion === 'contacto.registrado');
      expect(evento).toMatchObject({ usuarioId: 'usr-direccion', clienteId: MIO });
      expect(evento?.datosDespues).toMatchObject({ canal: 'WHATSAPP', origen: 'recordatorio_whatsapp' });
    });

    it('quien tiene la marca lo registra; sin la marca, 403', async () => {
      const solicitud = await abrir();

      expect((await registrar(solicitud.id, auxiliar)).statusCode).toBe(403);
      expect(ctx.contactos.contactos).toHaveLength(0);

      darMarca('usr-auxiliar');
      expect((await registrar(solicitud.id, auxiliar)).statusCode).toBe(201);
      expect(ctx.contactos.contactos[0]!.registradoPorUsuarioId).toBe('usr-auxiliar');
      expect(ctx.solicitudes.solicitudes[0]!.recordatoriosEnviados).toBe(1);
    });

    it('con la marca, fuera de su cartera 404; una solicitud ya entregada, 409', async () => {
      darMarca('usr-auxiliar');
      const ajena = await abrir(AJENO);
      expect((await registrar(ajena.id, auxiliar)).statusCode).toBe(404);

      const mia = await abrir();
      await ctx.app.inject({
        method: 'POST', url: `/api/v1/solicitudes-documentacion/${mia.id}/cerrar`,
        headers: { cookie: direccion }, payload: { estado: 'ENTREGADA' },
      });
      expect((await registrar(mia.id, auxiliar)).statusCode).toBe(409);
      expect(ctx.contactos.contactos).toHaveLength(0);
    });

    it('/yo dice si la persona tiene la marca', async () => {
      const antes = JSON.parse((await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: auxiliar } })).body);
      expect(antes.enviaRecordatorios).toBe(false);
      darMarca('usr-auxiliar');
      const despues = JSON.parse((await ctx.app.inject({ method: 'GET', url: '/api/v1/yo', headers: { cookie: auxiliar } })).body);
      expect(despues.enviaRecordatorios).toBe(true);
    });

  });

  it('la vista por período respeta la cartera del usuario', async () => {
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccion }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${AJENO}/solicitudes-documentacion`,
      headers: { cookie: direccion }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: `/api/v1/solicitudes-documentacion?periodo=${PERIODO}`,
      headers: { cookie: direccionAcotada },
    });

    const { solicitudes } = JSON.parse(respuesta.body);
    expect(solicitudes).toHaveLength(1);
    expect(solicitudes[0].clienteId).toBe(MIO);
  });

  it('cerrar marca el estado indicado y queda en la bitácora', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccionAcotada }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });
    const { solicitud } = JSON.parse(alta.body);

    const cierre = await ctx.app.inject({
      method: 'POST', url: `/api/v1/solicitudes-documentacion/${solicitud.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'ENTREGADA' },
    });

    expect(cierre.statusCode).toBe(200);
    expect(JSON.parse(cierre.body).solicitud.estado).toBe('ENTREGADA');

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'solicitud.cerrada');
    expect(entrada?.usuarioId).toBe('usr-direccion-acotada');
    expect((entrada?.datosDespues as Record<string, unknown>)['estado']).toBe('ENTREGADA');
  });

  it('no se puede cerrar dos veces la misma solicitud', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: direccionAcotada }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });
    const { solicitud } = JSON.parse(alta.body);

    await ctx.app.inject({
      method: 'POST', url: `/api/v1/solicitudes-documentacion/${solicitud.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'ENTREGADA' },
    });
    const segunda = await ctx.app.inject({
      method: 'POST', url: `/api/v1/solicitudes-documentacion/${solicitud.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'CERRADA_MANUALMENTE' },
    });

    expect(segunda.statusCode).toBe(409);
  });

  it('no se puede cerrar una solicitud de un cliente fuera de la cartera', async () => {
    const alta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${AJENO}/solicitudes-documentacion`,
      headers: { cookie: direccion }, payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });
    const { solicitud } = JSON.parse(alta.body);

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/solicitudes-documentacion/${solicitud.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { estado: 'ENTREGADA' },
    });

    expect(respuesta.statusCode).toBe(404);
  });

  it('un auxiliar no puede abrir el seguimiento de un período (solo ver)', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/solicitudes-documentacion`,
      headers: { cookie: auxiliar },
      payload: { periodo: PERIODO, cuentaDesde: '2026-04-01' },
    });

    expect(respuesta.statusCode).toBe(403);
  });
});

/* ========================================================================== */

describe('balances: el sistema no aprueba', () => {
  /** Balance que cierra y con estado de resultados coherente. */
  const balanceLimpio = {
    activo: '1000000000',
    pasivo: '400000000',
    patrimonioNeto: '600000000',
    resultadoEjercicio: '150000000',
    estadoResultados: {
      ingresos: '500000000', costos: '200000000', gastos: '150000000', resultado: '150000000',
    },
  };

  /** Deja el proceso mensual del período en condiciones de no bloquear. */
  async function prepararProceso(): Promise<void> {
    await ctx.procesoMensual.asegurar(MIO, '2026-03');
    await ctx.procesoMensual.actualizar(MIO, '2026-03', {
      documentosFaltantes: 0,
      extractosRecibidos: true,
      conciliacionBancariaRealizada: true,
      liquidacionEnviada: true,
    });
  }

  it('un balance consistente queda listo para revisión humana, nunca aprobado', async () => {
    await prepararProceso();

    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    expect(respuesta.statusCode).toBe(200);
    const { balance, revision } = JSON.parse(respuesta.body);

    expect(balance.estado).toBe('LISTO_PARA_REVISION');
    expect(balance.estado).not.toBe('APROBADO');
    expect(revision.bloqueantes).toBe(0);
  });

  it('un balance que no cierra queda observado, con la diferencia exacta', async () => {
    await prepararProceso();

    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { ...balanceLimpio, activo: '1000000001' },
    });

    const { balance, revision } = JSON.parse(respuesta.body);
    expect(balance.estado).toBe('OBSERVADO');

    const ecuacion = revision.inconsistencias.find(
      (i: { codigo: string }) => i.codigo === 'ECUACION_PATRIMONIAL_NO_CIERRA',
    );
    expect(ecuacion.diferencia).toBe('1');
  });

  it('los documentos faltantes del proceso mensual bloquean el balance', async () => {
    await ctx.procesoMensual.asegurar(MIO, '2026-03');
    await ctx.procesoMensual.actualizar(MIO, '2026-03', {
      documentosFaltantes: 4, extractosRecibidos: true, conciliacionBancariaRealizada: true,
    });

    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const { balance, revision } = JSON.parse(respuesta.body);
    expect(balance.estado).toBe('OBSERVADO');
    expect(revision.inconsistencias.map((i: { codigo: string }) => i.codigo)).toContain(
      'DOCUMENTOS_FALTANTES',
    );
  });

  it('el contexto operativo sale del proceso mensual, no del cuerpo de la petición', async () => {
    await ctx.procesoMensual.asegurar(MIO, '2026-03');
    await ctx.procesoMensual.actualizar(MIO, '2026-03', { documentosFaltantes: 4 });

    // Intentar declarar en el cuerpo que no falta nada.
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { ...balanceLimpio, documentosFaltantes: 0 },
    });

    // El campo de más se rechaza; y aunque pasara, el dato sale del proceso.
    expect(respuesta.statusCode).toBe(400);
  });

  it('dirección puede aprobar un balance que está listo (el revisor ya no: 2026-09-24)', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    expect(respuesta.statusCode).toBe(200);
    const { balance } = JSON.parse(respuesta.body);
    expect(balance.estado).toBe('APROBADO');
    expect(balance.aprobadoPorUsuarioId).toBe('usr-direccion');
    expect(balance.aprobadoEn).not.toBeNull();
  });

  it('el revisor de balance ya no puede aprobar: solo dirección (ADR 0004, 2026-09-24)', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: revisor },
    });

    expect(respuesta.statusCode).toBe(403);
    expect(ctx.balances.balances[0]?.estado).not.toBe('APROBADO');
  });

  it('un coordinador no puede aprobar el balance', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: coordinador },
    });

    expect(respuesta.statusCode).toBe(403);
    expect(ctx.balances.balances[0]?.estado).not.toBe('APROBADO');
  });

  it('un auxiliar tampoco puede aprobar', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: auxiliar },
    });

    expect(respuesta.statusCode).toBe(403);
  });

  it('no se puede aprobar un balance observado, ni siendo dirección', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada },
      payload: { ...balanceLimpio, activo: '999999999' },
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    expect(respuesta.statusCode).toBe(409);
    expect(JSON.parse(respuesta.body).error).toBe('no_aprobable');
  });

  it('no se puede aprobar dos veces', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    const segunda = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    expect(segunda.statusCode).toBe(409);
    expect(JSON.parse(segunda.body).error).toBe('ya_aprobado');
  });

  it('la aprobación queda en la bitácora con nombre, rol y momento', async () => {
    await prepararProceso();
    await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'balance.aprobado');
    expect(entrada?.usuarioId).toBe('usr-direccion');

    const datos = entrada?.datosDespues as Record<string, unknown>;
    expect(datos['rol']).toBe('direccion');
    expect(datos['aprobadoEn']).toBe(HOY.toISOString());
  });

  it('no se puede aprobar un balance sin cifras cargadas', async () => {
    ctx.balances.balances.push({
      id: 'bal-vacio', clienteId: MIO, periodo: '2026-03',
      activo: null, pasivo: null, patrimonioNeto: null, resultadoEjercicio: null,
      estado: 'PENDIENTE', preparadoPorUsuarioId: null,
      aprobadoPorUsuarioId: null, aprobadoEn: null,
      inconsistencias: null, proximaAccion: null,
    });

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/balances/2026-03/aprobar`,
      headers: { cookie: direccion },
    });

    expect(respuesta.statusCode).toBe(409);
    expect(JSON.parse(respuesta.body).error).toBe('balance_incompleto');
  });

  it('los importes del balance viajan como texto', async () => {
    await prepararProceso();
    const respuesta = await ctx.app.inject({
      method: 'PUT', url: `/api/v1/clientes/${MIO}/balances/2026-03`,
      headers: { cookie: direccionAcotada }, payload: balanceLimpio,
    });

    const { balance } = JSON.parse(respuesta.body);
    expect(balance.activo).toBe('1000000000');
    expect(typeof balance.activo).toBe('string');
  });
});

describe('alertas', () => {
  function fixture(overrides: Partial<AlertaAlmacenada> = {}): AlertaAlmacenada {
    return {
      id: randomUUID(),
      clienteId: MIO,
      periodo: '2026-03',
      origen: 'vencimiento',
      criticidad: 'MEDIA',
      titulo: 'Vencimiento próximo',
      detalle: 'La presentación ante Abogacía vence en 5 días.',
      entidadRelacionada: 'vencimiento',
      entidadRelacionadaId: randomUUID(),
      responsableId: null,
      fechaLimite: null,
      estado: 'ABIERTA',
      cerradaPorUsuarioId: null,
      cerradaEn: null,
      motivoCierre: null,
      ...overrides,
    };
  }

  /*
   * Daniel, 2026-11-12: un cliente que no está en la lista de EFFORT no es
   * activo y no aparece. SIPAR, dado de baja el 2026-11-10, seguía en el Panel,
   * Vencimientos y Alertas por lo que tenía cargado de antes.
   */
  it('un cliente dado de baja no aparece en alertas; una alerta general sin cliente sí', async () => {
    ctx.alertas.alertas.push(
      fixture({ titulo: 'de un cliente activo' }),
      fixture({ clienteId: AJENO, titulo: 'de un cliente dado de baja' }),
      fixture({ clienteId: null, titulo: 'general' }),
    );
    const indice = ctx.clientes.clientes.findIndex((c) => c.id === AJENO);
    ctx.clientes.clientes[indice] = { ...ctx.clientes.clientes[indice]!, activo: false };

    const respuesta = await ctx.app.inject({ method: 'GET', url: '/api/v1/alertas', headers: { cookie: direccion } });

    const titulos = JSON.parse(respuesta.body).alertas.map((a: { titulo: string }) => a.titulo);
    expect(titulos).toContain('de un cliente activo');
    expect(titulos).toContain('general');
    expect(titulos).not.toContain('de un cliente dado de baja');
  });

  it('la vista consolidada ordena por criticidad, más urgente primero', async () => {
    ctx.alertas.alertas.push(
      fixture({ criticidad: 'MEDIA', titulo: 'media' }),
      fixture({ criticidad: 'CRITICA', titulo: 'critica' }),
      fixture({ criticidad: 'ALTA', titulo: 'alta' }),
      fixture({ criticidad: 'INFORMATIVA', titulo: 'informativa' }),
    );

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/alertas', headers: { cookie: direccionAcotada },
    });

    expect(respuesta.statusCode).toBe(200);
    const { alertas, resumen } = JSON.parse(respuesta.body);
    expect(alertas.map((a: { titulo: string }) => a.titulo)).toEqual([
      'critica', 'alta', 'media', 'informativa',
    ]);
    expect(resumen).toEqual({ CRITICA: 1, ALTA: 1, MEDIA: 1, INFORMATIVA: 1 });
  });

  it('no muestra alertas cerradas ni descartadas en la vista consolidada', async () => {
    ctx.alertas.alertas.push(
      fixture({ estado: 'CERRADA', titulo: 'cerrada' }),
      fixture({ estado: 'DESCARTADA', titulo: 'descartada' }),
      fixture({ estado: 'ABIERTA', titulo: 'abierta' }),
    );

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/alertas', headers: { cookie: direccionAcotada },
    });

    const { alertas } = JSON.parse(respuesta.body);
    expect(alertas).toHaveLength(1);
    expect(alertas[0].titulo).toBe('abierta');
  });

  it('un usuario con cartera acotada no ve alertas de un cliente ajeno', async () => {
    ctx.alertas.alertas.push(fixture({ clienteId: AJENO }));

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/alertas', headers: { cookie: auxiliar },
    });

    const { alertas } = JSON.parse(respuesta.body);
    expect(alertas).toHaveLength(0);
  });

  it('una alerta sin cliente asignado no llega a un usuario con cartera acotada', async () => {
    // Una alerta general (sin dueño) no entra por el filtro `IN (...)`: es la
    // aplicación del mismo "negar por defecto" que el resto del sistema.
    ctx.alertas.alertas.push(fixture({ clienteId: null }));

    const acotado = await ctx.app.inject({
      method: 'GET', url: '/api/v1/alertas', headers: { cookie: auxiliar },
    });
    expect(JSON.parse(acotado.body).alertas).toHaveLength(0);

    const sinRestriccion = await ctx.app.inject({
      method: 'GET', url: '/api/v1/alertas', headers: { cookie: revisor },
    });
    expect(JSON.parse(sinRestriccion.body).alertas).toHaveLength(1);
  });

  it('cerrar una alerta exige explicar el motivo', async () => {
    const alerta = fixture();
    ctx.alertas.alertas.push(alerta);

    const sinMotivo = await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: {},
    });
    expect(sinMotivo.statusCode).toBe(400);

    const conMotivo = await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { motivoCierre: 'Se presentó a tiempo.' },
    });
    expect(conMotivo.statusCode).toBe(200);
    expect(JSON.parse(conMotivo.body).alerta.estado).toBe('CERRADA');
  });

  it('no se puede cerrar dos veces la misma alerta', async () => {
    const alerta = fixture();
    ctx.alertas.alertas.push(alerta);

    await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { motivoCierre: 'Resuelta.' },
    });

    const segunda = await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { motivoCierre: 'De nuevo.' },
    });

    expect(segunda.statusCode).toBe(409);
    expect(JSON.parse(segunda.body).error).toBe('ya_cerrada');
  });

  it('no se puede cerrar una alerta de un cliente ajeno a la cartera', async () => {
    const alerta = fixture({ clienteId: AJENO });
    ctx.alertas.alertas.push(alerta);

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { motivoCierre: 'Intento.' },
    });

    expect(respuesta.statusCode).toBe(404);
  });

  it('solo_lectura no puede cerrar una alerta', async () => {
    const alerta = fixture();
    ctx.alertas.alertas.push(alerta);

    const respuesta = await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: soloLectura }, payload: { motivoCierre: 'Intento.' },
    });

    expect(respuesta.statusCode).toBe(403);
  });

  it('el cierre queda en la bitácora con el motivo y el estado anterior', async () => {
    const alerta = fixture();
    ctx.alertas.alertas.push(alerta);

    await ctx.app.inject({
      method: 'POST', url: `/api/v1/alertas/${alerta.id}/cerrar`,
      headers: { cookie: direccionAcotada }, payload: { motivoCierre: 'Se presentó a tiempo.' },
    });

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'alerta.cerrada');
    expect(entrada).toBeDefined();
    expect((entrada?.datosAntes as Record<string, unknown>)['estado']).toBe('ABIERTA');
    expect((entrada?.datosDespues as Record<string, unknown>)['motivoCierre']).toBe(
      'Se presentó a tiempo.',
    );
  });
});

describe('usuarios (equipo)', () => {
  const altaValida = {
    nombre: 'Nueva',
    apellido: 'Persona',
    email: 'nueva.persona@effort.com.py',
    rol: 'auxiliar',
    contrasenaInicial: 'una contraseña bien larga',
  };

  async function darDeAlta(payload: Record<string, unknown>) {
    return ctx.app.inject({
      method: 'POST', url: '/api/v1/usuarios',
      headers: { cookie: direccion }, payload,
    });
  }

  it('dirección da de alta un usuario y la respuesta no incluye el hash', async () => {
    const respuesta = await darDeAlta(altaValida);

    expect(respuesta.statusCode).toBe(201);
    const { usuario } = JSON.parse(respuesta.body);
    expect(usuario.email).toBe(altaValida.email);
    expect(usuario.activo).toBe(true);
    expect(usuario.hashContrasena).toBeUndefined();
    expect(usuario.secretoTotp).toBeUndefined();
  });

  it('un rol distinto de dirección no puede dar de alta un usuario', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/usuarios',
      headers: { cookie: auxiliar }, payload: altaValida,
    });

    expect(respuesta.statusCode).toBe(403);
  });

  it('no se puede repetir el correo de otro usuario', async () => {
    const respuesta = await darDeAlta({ ...altaValida, email: 'aracely@effort.com.py' });

    expect(respuesta.statusCode).toBe(409);
    expect(JSON.parse(respuesta.body).error).toBe('correo_en_uso');
  });

  it('rechaza una contraseña inicial demasiado corta', async () => {
    const respuesta = await darDeAlta({
      ...altaValida, email: 'otra@effort.com.py', contrasenaInicial: 'corta',
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('rechaza una contraseña inicial larga pero previsible', async () => {
    // Pasa el mínimo de largo del esquema Zod, pero cae en `validarFortaleza`.
    const respuesta = await darDeAlta({
      ...altaValida, email: 'otra2@effort.com.py', contrasenaInicial: 'unacontrasenalarga',
    });

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body).error).toBe('contrasena_debil');
  });

  it('un rol sin cartera no puede recibir clientes asignados', async () => {
    // direccion ve toda la cartera por diseño: no tiene un RolEnCliente válido.
    const respuesta = await darDeAlta({
      ...altaValida, email: 'otra2@effort.com.py', rol: 'direccion', clientesAsignados: [MIO],
    });

    expect(respuesta.statusCode).toBe(400);
  });

  it('el alta asigna la cartera indicada', async () => {
    const respuesta = await darDeAlta({
      ...altaValida, email: 'con.cartera@effort.com.py', clientesAsignados: [MIO],
    });

    const { usuario } = JSON.parse(respuesta.body);
    expect(await ctx.usuarios.clientesAsignados(usuario.id)).toEqual([MIO]);
  });

  it('el alta queda en la bitácora', async () => {
    await darDeAlta(altaValida);

    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'usuario.creado');
    expect(entrada).toBeDefined();
    expect(entrada?.usuarioId).toBe('usr-direccion');
  });

  it('la vista de equipo solo la ve dirección (según la matriz de RBAC)', async () => {
    const conAcceso = await ctx.app.inject({
      method: 'GET', url: '/api/v1/usuarios', headers: { cookie: direccion },
    });
    expect(conAcceso.statusCode).toBe(200);
    expect(JSON.parse(conAcceso.body).usuarios.length).toBeGreaterThan(0);

    const sinAcceso = await ctx.app.inject({
      method: 'GET', url: '/api/v1/usuarios', headers: { cookie: auxiliar },
    });
    expect(sinAcceso.statusCode).toBe(403);
  });

  describe('edición', () => {
    async function usuarioDePrueba(payload: Record<string, unknown> = {}) {
      const alta = await darDeAlta({ ...altaValida, email: `editable-${randomUUID()}@effort.com.py`, ...payload });
      return JSON.parse(alta.body).usuario as { id: string };
    }

    // «Manda recordatorios a clientes» (2026-12-02): solo dirección la prende o la apaga.
    it('solo dirección prende o apaga la marca «Manda recordatorios a clientes», y queda en la bitácora', async () => {
      const usuario = await usuarioDePrueba();

      const intento = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`, headers: { cookie: responsable },
        payload: { enviaRecordatorios: true },
      });
      expect(intento.statusCode).toBe(403);

      const cambio = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`, headers: { cookie: direccion },
        payload: { enviaRecordatorios: true },
      });
      expect(cambio.statusCode).toBe(200);
      expect(JSON.parse(cambio.body).usuario.enviaRecordatorios).toBe(true);
      const evento = ctx.bitacora.filas.filter((f) => f.accion === 'usuario.actualizado').at(-1);
      expect(evento?.datosAntes).toMatchObject({ enviaRecordatorios: false });
      expect(evento?.datosDespues).toMatchObject({ enviaRecordatorios: true });
    });

    it('edita rol y estado', async () => {
      const usuario = await usuarioDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { rol: 'coordinador', activo: false },
      });

      expect(respuesta.statusCode).toBe(200);
      const { usuario: actualizado } = JSON.parse(respuesta.body);
      expect(actualizado.rol).toBe('coordinador');
      expect(actualizado.activo).toBe(false);
    });

    it('reemplaza la cartera asignada', async () => {
      const usuario = await usuarioDePrueba({ clientesAsignados: [MIO] });
      expect(await ctx.usuarios.clientesAsignados(usuario.id)).toEqual([MIO]);

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { clientesAsignados: [AJENO] },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(await ctx.usuarios.clientesAsignados(usuario.id)).toEqual([AJENO]);
    });

    it('cada cliente que entra o sale de la cartera queda en la bitácora de ESE cliente', async () => {
      const usuario = await usuarioDePrueba({ clientesAsignados: [MIO] });
      const deCartera = (accion: string, clienteId: string) =>
        ctx.bitacora.filas.filter((f) => f.accion === accion && f.clienteId === clienteId && f.entidadId === usuario.id);
      expect(deCartera('cartera.cliente_asignado', MIO)).toHaveLength(1);

      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { clientesAsignados: [AJENO] },
      });

      expect(deCartera('cartera.cliente_quitado', MIO)).toHaveLength(1);
      const [asignado] = deCartera('cartera.cliente_asignado', AJENO);
      expect((asignado?.datosDespues as Record<string, unknown>)['responsable']).toBeTruthy();

      // La misma cartera otra vez: ningún evento de cartera nuevo.
      const contar = () => ctx.bitacora.filas.filter((f) => f.accion.startsWith('cartera.') && f.entidadId === usuario.id).length;
      const antes = contar();
      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { clientesAsignados: [AJENO] },
      });
      expect(contar()).toBe(antes);
    });

    it('editar sin mencionar clientesAsignados no toca la cartera existente', async () => {
      const usuario = await usuarioDePrueba({ clientesAsignados: [MIO] });

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { cargo: 'Auxiliar contable' },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(await ctx.usuarios.clientesAsignados(usuario.id)).toEqual([MIO]);
    });

    it('un rol sin cartera no puede recibir clientes asignados al editar', async () => {
      const usuario = await usuarioDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion },
        payload: { rol: 'solo_lectura', clientesAsignados: [MIO] },
      });

      expect(respuesta.statusCode).toBe(400);
    });

    it('no se puede editar un usuario inexistente', async () => {
      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${randomUUID()}`,
        headers: { cookie: direccion }, payload: { activo: false },
      });

      expect(respuesta.statusCode).toBe(404);
    });

    it('un rol distinto de dirección no puede editar', async () => {
      const usuario = await usuarioDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: auxiliar }, payload: { activo: false },
      });

      expect(respuesta.statusCode).toBe(403);
    });

    it('la edición queda en la bitácora con el estado anterior', async () => {
      const usuario = await usuarioDePrueba();

      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${usuario.id}`,
        headers: { cookie: direccion }, payload: { activo: false },
      });

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'usuario.actualizado');
      expect(entrada).toBeDefined();
      expect((entrada?.datosAntes as Record<string, unknown>)['activo']).toBe(true);
      expect((entrada?.datosDespues as Record<string, unknown>)['activo']).toBe(false);
    });
  });

  describe('costo por hora (tarea 156, DISCREPANCIAS 35)', () => {
    it('nuevo usuario nace con el valor por defecto, Gs. 200.000', async () => {
      const respuesta = await darDeAlta({
        ...altaValida,
        email: `costo-${randomUUID()}@effort.com.py`,
      });

      expect(JSON.parse(respuesta.body).usuario.costoPorHora).toBe('200000');
    });

    it('dirección puede editarlo', async () => {
      const alta = await darDeAlta({ ...altaValida, email: `costo-${randomUUID()}@effort.com.py` });
      const { id } = JSON.parse(alta.body).usuario;

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${id}`,
        headers: { cookie: direccion }, payload: { costoPorHora: '350000' },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).usuario.costoPorHora).toBe('350000');
    });

    it('rechaza un valor negativo', async () => {
      const alta = await darDeAlta({ ...altaValida, email: `costo-${randomUUID()}@effort.com.py` });
      const { id } = JSON.parse(alta.body).usuario;

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${id}`,
        headers: { cookie: direccion }, payload: { costoPorHora: '-1000' },
      });

      expect(respuesta.statusCode).toBe(400);
    });

    it('un responsable ve el equipo pero NO el costo por hora de nadie', async () => {
      await darDeAlta({ ...altaValida, email: `costo-${randomUUID()}@effort.com.py` });

      const respuesta = await ctx.app.inject({
        method: 'GET', url: '/api/v1/usuarios', headers: { cookie: responsable },
      });

      expect(respuesta.statusCode).toBe(200);
      const { usuarios } = JSON.parse(respuesta.body);
      expect(usuarios.length).toBeGreaterThan(0);
      for (const u of usuarios) {
        expect(u.costoPorHora).toBeUndefined();
      }
    });

    it('dirección sí lo ve en la lista del equipo', async () => {
      await darDeAlta({ ...altaValida, email: `costo-${randomUUID()}@effort.com.py` });

      const respuesta = await ctx.app.inject({
        method: 'GET', url: '/api/v1/usuarios', headers: { cookie: direccion },
      });

      const { usuarios } = JSON.parse(respuesta.body);
      expect(usuarios.some((u: { costoPorHora?: string }) => u.costoPorHora === '200000')).toBe(true);
    });

    it('un coordinador no puede editar (no tiene usuario.editar)', async () => {
      const alta = await darDeAlta({ ...altaValida, email: `costo-${randomUUID()}@effort.com.py` });
      const { id } = JSON.parse(alta.body).usuario;

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/usuarios/${id}`,
        headers: { cookie: coordinador }, payload: { costoPorHora: '999999' },
      });

      expect(respuesta.statusCode).toBe(403);
    });
  });

  describe('cartera de un usuario', () => {
    async function usuarioDePrueba(payload: Record<string, unknown> = {}) {
      const alta = await darDeAlta({ ...altaValida, email: `cartera-${randomUUID()}@effort.com.py`, ...payload });
      return JSON.parse(alta.body).usuario as { id: string };
    }

    it('devuelve la cartera vigente, para precargar el formulario de edición', async () => {
      const usuario = await usuarioDePrueba({ clientesAsignados: [MIO] });

      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/usuarios/${usuario.id}/clientes`,
        headers: { cookie: direccion },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).clienteIds).toEqual([MIO]);
    });

    it('un usuario sin cartera propia devuelve la lista vacía, no un error', async () => {
      const usuario = await usuarioDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/usuarios/${usuario.id}/clientes`,
        headers: { cookie: direccion },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).clienteIds).toEqual([]);
    });

    it('un usuario inexistente da 404, no una lista vacía silenciosa', async () => {
      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/usuarios/${randomUUID()}/clientes`,
        headers: { cookie: direccion },
      });

      expect(respuesta.statusCode).toBe(404);
    });

    it('un rol distinto de dirección/responsable no puede leer la cartera de otro usuario', async () => {
      const usuario = await usuarioDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'GET', url: `/api/v1/usuarios/${usuario.id}/clientes`,
        headers: { cookie: auxiliar },
      });

      expect(respuesta.statusCode).toBe(403);
    });
  });
});

describe('reglas impositivas', () => {
  const altaDiez = {
    nombre: 'IVA 10% general',
    tasa: 'DIEZ',
    divisorIvaIncluido: 11,
    vigenteDesde: '2026-01-01',
    fuente: 'Ley 125/91, art. 91.',
  };

  async function darDeAlta(payload: Record<string, unknown>) {
    return ctx.app.inject({
      method: 'POST', url: '/api/v1/reglas-impositivas',
      headers: { cookie: direccion }, payload,
    });
  }

  it('cualquier rol autenticado puede ver las reglas', async () => {
    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/reglas-impositivas', headers: { cookie: auxiliar },
    });
    expect(respuesta.statusCode).toBe(200);
  });

  it('un rol distinto de dirección no puede dar de alta una regla', async () => {
    const respuesta = await ctx.app.inject({
      method: 'POST', url: '/api/v1/reglas-impositivas',
      headers: { cookie: auxiliar }, payload: altaDiez,
    });
    expect(respuesta.statusCode).toBe(403);
  });

  it('dirección da de alta una regla nueva', async () => {
    const respuesta = await darDeAlta(altaDiez);

    expect(respuesta.statusCode).toBe(201);
    const { regla } = JSON.parse(respuesta.body);
    expect(regla.tasa).toBe('DIEZ');
    expect(regla.divisorIvaIncluido).toBe(11);
    expect(regla.vigenteHasta).toBeNull();
  });

  it('una tasa exenta no puede llevar divisor', async () => {
    const respuesta = await darDeAlta({
      ...altaDiez, tasa: 'EXENTA', divisorIvaIncluido: 11,
    });
    expect(respuesta.statusCode).toBe(400);
  });

  it('una tasa gravada exige divisor', async () => {
    const respuesta = await darDeAlta({ ...altaDiez, divisorIvaIncluido: null });
    expect(respuesta.statusCode).toBe(400);
  });

  it('una tasa exenta sin divisor es válida', async () => {
    const respuesta = await darDeAlta({
      ...altaDiez, tasa: 'EXENTA', divisorIvaIncluido: null, nombre: 'Exenta',
    });
    expect(respuesta.statusCode).toBe(201);
  });

  it('dar de alta una segunda regla de la misma tasa cierra la anterior', async () => {
    const primera = await darDeAlta(altaDiez);
    const { regla: reglaVieja } = JSON.parse(primera.body);

    const segunda = await darDeAlta({ ...altaDiez, vigenteDesde: '2026-07-01', nombre: 'IVA 10% actualizado' });
    expect(segunda.statusCode).toBe(201);

    const { reglas } = JSON.parse(
      (await ctx.app.inject({
        method: 'GET', url: '/api/v1/reglas-impositivas', headers: { cookie: direccion },
      })).body,
    );

    const vieja = reglas.find((r: { id: string }) => r.id === reglaVieja.id);
    expect(vieja.vigenteHasta).toBe('2026-06-30');
  });

  it('el alta queda en la bitácora', async () => {
    await darDeAlta(altaDiez);
    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'regla_impositiva.creada');
    expect(entrada).toBeDefined();
    expect(entrada?.usuarioId).toBe('usr-direccion');
  });

  describe('edición', () => {
    async function reglaDePrueba() {
      const alta = await darDeAlta(altaDiez);
      return JSON.parse(alta.body).regla as { id: string; vigenteDesde: string };
    }

    it('edita metadata sin tocar la tasa', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${regla.id}`,
        headers: { cookie: direccion },
        payload: { requiereConfirmacionCliente: false, fuente: 'Confirmado contra liquidación real.' },
      });

      expect(respuesta.statusCode).toBe(200);
      const { regla: actualizada } = JSON.parse(respuesta.body);
      expect(actualizada.requiereConfirmacionCliente).toBe(false);
      expect(actualizada.tasa).toBe('DIEZ');
    });

    it('no acepta cambiar la tasa ni el divisor por esta vía', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${regla.id}`,
        headers: { cookie: direccion }, payload: { tasa: 'CINCO' },
      });

      expect(respuesta.statusCode).toBe(400);
    });

    it('la vigencia no puede cerrar antes de haber empezado', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${regla.id}`,
        headers: { cookie: direccion }, payload: { vigenteHasta: '2025-01-01' },
      });

      expect(respuesta.statusCode).toBe(400);
      expect(JSON.parse(respuesta.body).error).toBe('vigencia_invalida');
    });

    it('no se puede editar una regla inexistente', async () => {
      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${randomUUID()}`,
        headers: { cookie: direccion }, payload: { fuente: 'x' },
      });

      expect(respuesta.statusCode).toBe(404);
    });

    it('un rol distinto de dirección no puede editar', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${regla.id}`,
        headers: { cookie: auxiliar }, payload: { fuente: 'x' },
      });

      expect(respuesta.statusCode).toBe(403);
    });

    it('la edición queda en la bitácora', async () => {
      const regla = await reglaDePrueba();

      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-impositivas/${regla.id}`,
        headers: { cookie: direccion }, payload: { requiereConfirmacionCliente: false },
      });

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'regla_impositiva.modificada');
      expect(entrada).toBeDefined();
      expect((entrada?.datosAntes as Record<string, unknown>)['requiereConfirmacionCliente']).toBe(true);
      expect((entrada?.datosDespues as Record<string, unknown>)['requiereConfirmacionCliente']).toBe(false);
    });
  });
});

describe('reglas de notificación', () => {
  const altaValida = {
    nombre: 'Documentación no entregada',
    evento: 'DOCUMENTACION_NO_ENTREGADA',
    diasHabilesDePlazo: 5,
    horaDeEnvio: '09:00',
    reintentarCadaDiasHabiles: 2,
    maximoRecordatorios: 4,
    escalarAPartirDelRecordatorio: 3,
    destinatariosIniciales: [{ tipo: 'RESPONSABLE_DEL_CLIENTE', valor: null }],
  };

  async function darDeAlta(payload: Record<string, unknown>) {
    return ctx.app.inject({
      method: 'POST', url: '/api/v1/reglas-notificacion',
      headers: { cookie: direccion }, payload,
    });
  }

  it('coordinador puede ver las reglas, pero no crearlas ni editarlas', async () => {
    const ver = await ctx.app.inject({
      method: 'GET', url: '/api/v1/reglas-notificacion', headers: { cookie: coordinador },
    });
    expect(ver.statusCode).toBe(200);

    const crear = await ctx.app.inject({
      method: 'POST', url: '/api/v1/reglas-notificacion',
      headers: { cookie: coordinador }, payload: altaValida,
    });
    expect(crear.statusCode).toBe(403);
  });

  it('auxiliar no tiene ningún acceso al recurso', async () => {
    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/reglas-notificacion', headers: { cookie: auxiliar },
    });
    expect(respuesta.statusCode).toBe(403);
  });

  it('dirección da de alta una regla', async () => {
    const respuesta = await darDeAlta(altaValida);

    expect(respuesta.statusCode).toBe(201);
    const { regla } = JSON.parse(respuesta.body);
    expect(regla.evento).toBe('DOCUMENTACION_NO_ENTREGADA');
    expect(regla.activa).toBe(true);
    expect(regla.destinatariosDeEscalamiento).toEqual([]);
    expect(regla.clientesAlcanzados).toEqual([]);
  });

  it('responsable ya no puede ni dar de alta ni editar reglas: solo dirección (2026-09-24)', async () => {
    const crear = await ctx.app.inject({
      method: 'POST', url: '/api/v1/reglas-notificacion',
      headers: { cookie: responsable }, payload: altaValida,
    });
    expect(crear.statusCode).toBe(403);

    const alta = await darDeAlta(altaValida);
    const { regla } = JSON.parse(alta.body);

    const editar = await ctx.app.inject({
      method: 'PATCH', url: `/api/v1/reglas-notificacion/${regla.id}`,
      headers: { cookie: responsable }, payload: { activa: false },
    });
    expect(editar.statusCode).toBe(403);
  });

  it('exige al menos un destinatario inicial', async () => {
    const respuesta = await darDeAlta({ ...altaValida, destinatariosIniciales: [] });
    expect(respuesta.statusCode).toBe(400);
  });

  it('un destinatario de tipo ROL exige valor', async () => {
    const respuesta = await darDeAlta({
      ...altaValida,
      destinatariosIniciales: [{ tipo: 'ROL', valor: null }],
    });
    expect(respuesta.statusCode).toBe(400);
  });

  it('rechaza una hora de envío mal formada', async () => {
    const respuesta = await darDeAlta({ ...altaValida, horaDeEnvio: '25:00' });
    expect(respuesta.statusCode).toBe(400);
  });

  it('el alta queda en la bitácora', async () => {
    await darDeAlta(altaValida);
    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'regla_notificacion.creada');
    expect(entrada).toBeDefined();
    expect(entrada?.usuarioId).toBe('usr-direccion');
  });

  describe('edición', () => {
    async function reglaDePrueba() {
      const alta = await darDeAlta(altaValida);
      return JSON.parse(alta.body).regla as { id: string };
    }

    it('puede desactivar una regla sin tocar el resto', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-notificacion/${regla.id}`,
        headers: { cookie: direccion }, payload: { activa: false },
      });

      expect(respuesta.statusCode).toBe(200);
      const { regla: actualizada } = JSON.parse(respuesta.body);
      expect(actualizada.activa).toBe(false);
      expect(actualizada.evento).toBe('DOCUMENTACION_NO_ENTREGADA');
    });

    it('reemplaza los destinatarios de escalamiento', async () => {
      const regla = await reglaDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-notificacion/${regla.id}`,
        headers: { cookie: direccion },
        payload: { destinatariosDeEscalamiento: [{ tipo: 'ROL', valor: 'direccion' }] },
      });

      expect(respuesta.statusCode).toBe(200);
      const { regla: actualizada } = JSON.parse(respuesta.body);
      expect(actualizada.destinatariosDeEscalamiento).toEqual([{ tipo: 'ROL', valor: 'direccion' }]);
    });

    it('no se puede editar una regla inexistente', async () => {
      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-notificacion/${randomUUID()}`,
        headers: { cookie: direccion }, payload: { activa: false },
      });
      expect(respuesta.statusCode).toBe(404);
    });

    it('la edición queda en la bitácora con el estado anterior', async () => {
      const regla = await reglaDePrueba();

      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/reglas-notificacion/${regla.id}`,
        headers: { cookie: direccion }, payload: { activa: false },
      });

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'regla_notificacion.modificada');
      expect(entrada).toBeDefined();
      expect((entrada?.datosAntes as Record<string, unknown>)['activa']).toBe(true);
      expect((entrada?.datosDespues as Record<string, unknown>)['activa']).toBe(false);
    });
  });
});

describe('eventos (event log)', () => {
  it('solo dirección puede consultar el historial', async () => {
    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/eventos', headers: { cookie: direccion },
    });
    expect(respuesta.statusCode).toBe(200);
  });

  // Restringido el 2026-09-10 a pedido de Daniel: antes `responsable` y
  // `revisor_balance` también entraban. La bitácora registra quién hizo cada
  // cosa, y eso incluye el trabajo de los compañeros — quién puede leerla
  // cambia lo que la herramienta significa para el equipo.
  it('ningún otro rol accede al historial, ni siquiera responsable o revisor', async () => {
    for (const cookie of [responsable, revisor, coordinador, auxiliar, soloLectura]) {
      const respuesta = await ctx.app.inject({
        method: 'GET', url: '/api/v1/eventos', headers: { cookie },
      });
      expect(respuesta.statusCode).toBe(403);
    }
  });

  it('trae los eventos ya generados por otras acciones, más reciente primero', async () => {
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada },
      payload: {
        tipoDocumento: 'CONSTANCIA', descripcion: 'Constancia RUC', entidad: 'SET',
        fechaVencimiento: '2026-12-31',
      },
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/eventos', headers: { cookie: direccion },
    });

    const { eventos } = JSON.parse(respuesta.body);
    expect(eventos.some((e: { accion: string }) => e.accion === 'vencimiento.registrado')).toBe(true);
  });

  it('filtra por entidad', async () => {
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada },
      payload: {
        tipoDocumento: 'CONSTANCIA', descripcion: 'Constancia RUC', entidad: 'SET',
        fechaVencimiento: '2026-12-31',
      },
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/eventos?entidad=vencimiento', headers: { cookie: direccion },
    });

    const { eventos } = JSON.parse(respuesta.body);
    expect(eventos.length).toBeGreaterThan(0);
    expect(eventos.every((e: { entidad: string }) => e.entidad === 'vencimiento')).toBe(true);
  });

  it('respeta el límite pedido', async () => {
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada },
      payload: {
        tipoDocumento: 'CONSTANCIA', descripcion: 'Uno', entidad: 'SET', fechaVencimiento: '2026-12-31',
      },
    });
    await ctx.app.inject({
      method: 'POST', url: `/api/v1/clientes/${MIO}/vencimientos`,
      headers: { cookie: direccionAcotada },
      payload: {
        tipoDocumento: 'CONSTANCIA', descripcion: 'Dos', entidad: 'SET', fechaVencimiento: '2026-12-31',
      },
    });

    const respuesta = await ctx.app.inject({
      method: 'GET', url: '/api/v1/eventos?limite=1', headers: { cookie: direccion },
    });

    const { eventos } = JSON.parse(respuesta.body);
    expect(eventos).toHaveLength(1);
  });

  it('el filtro de cartera excluye eventos de clientes ajenos, y también los que no tienen cliente', async () => {
    // Se prueba contra el doble directamente: la restricción de cartera no
    // depende de qué rol esté logueado, depende de `filtroDeClientes`, y acá
    // interesa aislar esa lógica sin necesitar un usuario acotado con acceso
    // al recurso `evento` (en la matriz real, solo lo tienen los roles que
    // ven toda la cartera).
    await ctx.bitacora.registrar({
      usuarioId: 'usr-direccion', accion: 'prueba.propia', entidad: 'prueba', entidadId: null,
      clienteId: MIO, datosAntes: null, datosDespues: null,
      ipTruncada: null, agenteUsuario: null, peticionId: null,
    });
    await ctx.bitacora.registrar({
      usuarioId: 'usr-direccion', accion: 'prueba.ajena', entidad: 'prueba', entidadId: null,
      clienteId: AJENO, datosAntes: null, datosDespues: null,
      ipTruncada: null, agenteUsuario: null, peticionId: null,
    });
    await ctx.bitacora.registrar({
      usuarioId: 'usr-direccion', accion: 'prueba.sin_cliente', entidad: 'prueba', entidadId: null,
      clienteId: null, datosAntes: null, datosDespues: null,
      ipTruncada: null, agenteUsuario: null, peticionId: null,
    });

    const acotado = await ctx.bitacora.listar({ entidad: 'prueba' }, [MIO], 50, 0);
    expect(acotado.map((e) => e.accion)).toEqual(['prueba.propia']);

    const completo = await ctx.bitacora.listar({ entidad: 'prueba' }, null, 50, 0);
    expect(completo.map((e) => e.accion).sort()).toEqual([
      'prueba.ajena', 'prueba.propia', 'prueba.sin_cliente',
    ]);
  });
});

describe('clientes', () => {
  const altaValida = {
    codigo: '201',
    nombre: 'Nuevo Cliente S.A.',
    ruc: '80099999-1',
    tipoPersona: 'JURIDICA',
  };

  async function darDeAlta(payload: Record<string, unknown>, cookie: string) {
    return ctx.app.inject({ method: 'POST', url: '/api/v1/clientes', headers: { cookie }, payload });
  }

  it('dirección da de alta un cliente', async () => {
    const respuesta = await darDeAlta(altaValida, direccion);

    expect(respuesta.statusCode).toBe(201);
    const { cliente } = JSON.parse(respuesta.body);
    expect(cliente.ruc).toBe('80099999-1');
    expect(cliente.activo).toBe(true);
  });

  describe('código de cliente y RUC pendiente (2026-11-01)', () => {
    it('sin código no hay alta: es el número de su carpeta y todo cliente nuevo lo lleva', async () => {
      const { codigo: _sinCodigo, ...sinCodigo } = altaValida;
      const respuesta = await darDeAlta(sinCodigo, direccion);
      expect(respuesta.statusCode).toBe(400);
    });

    it('el código son exactamente 3 cifras', async () => {
      for (const codigo of ['21', '0210', 'A21']) {
        const respuesta = await darDeAlta({ ...altaValida, codigo }, direccion);
        expect(respuesta.statusCode, codigo).toBe(400);
      }
    });

    it('no se puede repetir el código de otro cliente', async () => {
      // MIO (GARSO) está sembrado con el código 012.
      const respuesta = await darDeAlta({ ...altaValida, codigo: '012' }, direccion);
      expect(respuesta.statusCode).toBe(409);
      expect(JSON.parse(respuesta.body).error).toBe('codigo_en_uso');
    });

    it('sin RUC el cliente se da de alta con el RUC pendiente, nunca con uno de relleno', async () => {
      const { ruc: _sinRuc, ...sinRuc } = altaValida;
      const respuesta = await darDeAlta(sinRuc, direccion);

      expect(respuesta.statusCode).toBe(201);
      const { cliente } = JSON.parse(respuesta.body);
      expect(cliente.codigo).toBe('201');
      expect(cliente.ruc).toBeNull();
    });

    it('un RUC explícitamente null también queda pendiente, y dos pendientes conviven', async () => {
      const primero = await darDeAlta({ ...altaValida, ruc: null }, direccion);
      const segundo = await darDeAlta({ ...altaValida, codigo: '202', ruc: null }, direccion);

      expect(primero.statusCode).toBe(201);
      expect(segundo.statusCode).toBe(201);
    });

    it('con RUC, el dígito verificador se sigue validando igual', async () => {
      const respuesta = await darDeAlta({ ...altaValida, ruc: '80099999-2' }, direccion);
      expect(respuesta.statusCode).toBe(400);
    });

    it('a un cliente con RUC pendiente se le carga el RUC después, validado', async () => {
      const { ruc: _sinRuc, ...sinRuc } = altaValida;
      const alta = await darDeAlta(sinRuc, direccion);
      const { id } = JSON.parse(alta.body).cliente as { id: string };

      const invalido = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${id}`,
        headers: { cookie: direccion }, payload: { ruc: '80099999-2' },
      });
      expect(invalido.statusCode).toBe(400);

      const valido = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${id}`,
        headers: { cookie: direccion }, payload: { ruc: '80099999-1' },
      });
      expect(valido.statusCode).toBe(200);
      expect(JSON.parse(valido.body).cliente.ruc).toBe('80099999-1');
    });

    it('una edición no puede borrar un RUC ya cargado (no vuelve a «pendiente»)', async () => {
      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${MIO}`,
        headers: { cookie: direccion }, payload: { ruc: null },
      });
      expect(respuesta.statusCode).toBe(400);
    });
  });

  it('responsable ya no puede dar de alta: solo dirección (2026-09-24)', async () => {
    const respuesta = await darDeAlta(
      { ...altaValida, ruc: '80025000-1' }, responsable,
    );
    expect(respuesta.statusCode).toBe(403);
  });

  it('coordinador no puede dar de alta un cliente', async () => {
    const respuesta = await darDeAlta(altaValida, coordinador);
    expect(respuesta.statusCode).toBe(403);
  });

  it('no se puede repetir el RUC de otro cliente', async () => {
    // MIO ya está sembrado en el fixture con RUC 80017726-6.
    const respuesta = await darDeAlta({ ...altaValida, ruc: '80017726-6' }, direccion);

    expect(respuesta.statusCode).toBe(409);
    expect(JSON.parse(respuesta.body).error).toBe('ruc_en_uso');
  });

  it('auxiliar puede ver la cartera pero no dar de alta', async () => {
    const ver = await ctx.app.inject({
      method: 'GET', url: '/api/v1/clientes', headers: { cookie: auxiliar },
    });
    expect(ver.statusCode).toBe(200);

    const crear = await darDeAlta(altaValida, auxiliar);
    expect(crear.statusCode).toBe(403);
  });

  it('el alta queda en la bitácora', async () => {
    await darDeAlta(altaValida, direccion);
    const entrada = ctx.bitacora.filas.find((f) => f.accion === 'cliente.creado');
    expect(entrada).toBeDefined();
    expect(entrada?.usuarioId).toBe('usr-direccion');
  });

  describe('edición', () => {
    let siguienteCodigo = 300;
    async function clienteDePrueba() {
      const base = `800${Math.floor(Math.random() * 90000 + 10000)}`;
      const ruc = `${base}-${calcularDigitoVerificadorRuc(base)}`;
      siguienteCodigo += 1;
      const alta = await darDeAlta({ ...altaValida, codigo: String(siguienteCodigo), ruc }, direccion);
      return JSON.parse(alta.body).cliente as { id: string; ruc: string };
    }

    it('edita observaciones y estado activo', async () => {
      const cliente = await clienteDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${cliente.id}`,
        headers: { cookie: direccion }, payload: { activo: false, observaciones: 'Baja temporal.' },
      });

      expect(respuesta.statusCode).toBe(200);
      const { cliente: actualizado } = JSON.parse(respuesta.body);
      expect(actualizado.activo).toBe(false);
      expect(actualizado.observaciones).toBe('Baja temporal.');
    });

    it('corrige un RUC mal tipeado', async () => {
      const cliente = await clienteDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${cliente.id}`,
        headers: { cookie: direccion }, payload: { ruc: '80054135-9' },
      });

      expect(respuesta.statusCode).toBe(200);
      expect(JSON.parse(respuesta.body).cliente.ruc).toBe('80054135-9');
    });

    it('no permite cambiar el RUC a uno que ya usa otro cliente', async () => {
      const cliente = await clienteDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${cliente.id}`,
        headers: { cookie: direccion }, payload: { ruc: '80017726-6' },
      });

      expect(respuesta.statusCode).toBe(409);
      expect(JSON.parse(respuesta.body).error).toBe('ruc_en_uso');
    });

    it('no se puede editar un cliente inexistente', async () => {
      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${randomUUID()}`,
        headers: { cookie: direccion }, payload: { activo: false },
      });
      expect(respuesta.statusCode).toBe(404);
    });

    it('coordinador no puede editar', async () => {
      const cliente = await clienteDePrueba();

      const respuesta = await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${cliente.id}`,
        headers: { cookie: direccionAcotada }, payload: { activo: false },
      });
      expect(respuesta.statusCode).toBe(403);
    });

    it('la edición queda en la bitácora con el estado anterior', async () => {
      const cliente = await clienteDePrueba();

      await ctx.app.inject({
        method: 'PATCH', url: `/api/v1/clientes/${cliente.id}`,
        headers: { cookie: direccion }, payload: { activo: false },
      });

      const entrada = ctx.bitacora.filas.find((f) => f.accion === 'cliente.actualizado');
      expect(entrada).toBeDefined();
      expect((entrada?.datosAntes as Record<string, unknown>)['activo']).toBe(true);
      expect((entrada?.datosDespues as Record<string, unknown>)['activo']).toBe(false);
    });
  });
});
