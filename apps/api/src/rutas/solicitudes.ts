/**
 * Solicitudes de documentación: el seguimiento de "quién no entregó todavía".
 *
 * El motor que decide cuándo insistir y cuándo escalar ya existe en
 * `@effort/core/seguimiento.ts` desde la Parte 1.3 (`planificarProximoRecordatorio`).
 * Esta ruta solo abre y cierra el seguimiento de un período; el job que manda
 * los recordatorios de verdad y que incrementa `recordatoriosEnviados` es la
 * Parte 6 (despachador de notificaciones), todavía no construida — hasta
 * entonces esos avisos se registran a mano como contactos (`rutas/contactos.ts`).
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { fechaIsoSchema, idSchema, periodoSchema } from '@effort/schema';

import { ACCIONES, registrarEvento, registrarEventos } from '../bitacora.js';
import { ErrorDeAplicacion, exigirSesion, type Dependencias } from '../servidor.js';
import { ErrorDeAutorizacion, filtroDeClientes, puede, type SujetoAutenticado } from '../seguridad/rbac.js';
import { VALORES_DE_SITUACION, type SolicitudAlmacenada } from '../puertos-dominio.js';
import { autorizar, paramsCliente, paramsId } from './comun.js';

const consultaPeriodo = z.object({ periodo: periodoSchema }).strict();

const abrirSchema = z
  .object({
    periodo: periodoSchema,
    /** Fecha desde la que corre el plazo en días hábiles. */
    cuentaDesde: fechaIsoSchema,
    reglaId: idSchema.nullable().default(null),
  })
  .strict();

const cerrarSchema = z
  .object({
    estado: z.enum(['ENTREGADA', 'CERRADA_MANUALMENTE']),
  })
  .strict();

const situacionSchema = z
  .object({
    situacion: z.enum(VALORES_DE_SITUACION).nullable(),
  })
  .strict();

const ESTADOS_TERMINALES = new Set(['ENTREGADA', 'CERRADA_MANUALMENTE']);

function aSalida(solicitud: SolicitudAlmacenada) {
  return {
    ...solicitud,
    situacion: solicitud.situacion
      ? { ...solicitud.situacion, en: solicitud.situacion.en.toISOString() }
      : null,
    cuentaDesde: solicitud.cuentaDesde.toISOString().slice(0, 10),
    ultimoRecordatorioEn: solicitud.ultimoRecordatorioEn?.toISOString().slice(0, 10) ?? null,
    creadoEn: solicitud.creadoEn.toISOString(),
  };
}

export async function registrarRutasDeSolicitudes(
  app: FastifyInstance,
  deps: Dependencias,
): Promise<void> {
  /**
   * La marca «Manda recordatorios a clientes» (`usuario.enviaRecordatorios`): regla 12,
   * cuarta excepción, por persona. Solo dirección la prende o apaga (Equipo → Editar).
   */
  async function tieneLaMarca(sujeto: SujetoAutenticado): Promise<boolean> {
    if (!sujeto.activo) return false;
    return (await deps.usuarios.buscarListadoPorId(sujeto.usuarioId))?.enviaRecordatorios === true;
  }

  /** Vista de toda la cartera para un período: es la tabla de la pantalla de seguimiento. */
  app.get('/api/v1/solicitudes-documentacion', async (peticion) => {
    const sujeto = autorizar(peticion, 'solicitud', 'ver');
    const { periodo } = consultaPeriodo.parse(peticion.query ?? {});

    const solicitudes = await deps.solicitudes.listarPorPeriodo(periodo, filtroDeClientes(sujeto));
    return { solicitudes: solicitudes.map(aSalida) };
  });

  app.get('/api/v1/clientes/:clienteId/solicitudes-documentacion', async (peticion) => {
    const { clienteId } = paramsCliente.parse(peticion.params);
    const sujeto = autorizar(peticion, 'solicitud', 'ver', clienteId);

    const solicitudes = await deps.solicitudes.listarPorCliente(
      clienteId,
      filtroDeClientes(sujeto),
    );
    return { solicitudes: solicitudes.map(aSalida) };
  });

  /**
   * Abre el seguimiento de un cliente para un período.
   *
   * Idempotente: pedirlo de nuevo para el mismo (cliente, período) no crea una
   * fila nueva ni pisa el progreso ya hecho — el repositorio lo resuelve con
   * `upsert`, no esta ruta.
   */
  app.post('/api/v1/clientes/:clienteId/solicitudes-documentacion', async (peticion, respuesta) => {
    const { clienteId } = paramsCliente.parse(peticion.params);
    const sujeto = autorizar(peticion, 'solicitud', 'crear', clienteId);
    const cuerpo = abrirSchema.parse(peticion.body);

    const solicitud = await deps.solicitudes.registrar({
      clienteId,
      periodo: cuerpo.periodo,
      cuentaDesde: new Date(cuerpo.cuentaDesde),
      reglaId: cuerpo.reglaId,
    });

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.SOLICITUD_REGISTRADA,
      entidad: 'solicitud_documentacion',
      entidadId: solicitud.id,
      clienteId,
      datosDespues: { periodo: solicitud.periodo, cuentaDesde: cuerpo.cuentaDesde },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return respuesta.code(201).send({ solicitud: aSalida(solicitud) });
  });

  /**
   * Abre el seguimiento del período para TODOS los clientes activos de la
   * cartera de quien lo pide, en un solo pedido.
   *
   * Antes la pantalla mandaba un pedido por cliente, uno detrás de otro: con 88
   * clientes tardaba dos minutos (Daniel, 2026-12-02: «aceptable son 2-4
   * segundos»). Acá son dos escrituras: las solicitudes y su bitácora, con una
   * fila por cliente igual que si se hubieran abierto de a uno. Lo que ya estaba
   * abierto queda como estaba y no se cuenta.
   */
  app.post('/api/v1/solicitudes-documentacion/abrir-todas', async (peticion) => {
    const sujeto = autorizar(peticion, 'solicitud', 'crear');
    const cuerpo = abrirSchema.parse(peticion.body);

    const clientes = (await deps.clientes.listar(filtroDeClientes(sujeto))).filter((c) => c.activo);
    const creadas = await deps.solicitudes.registrarVarias(
      clientes.map((cliente) => ({
        clienteId: cliente.id,
        periodo: cuerpo.periodo,
        cuentaDesde: new Date(cuerpo.cuentaDesde),
        reglaId: cuerpo.reglaId,
      })),
    );

    await registrarEventos(
      deps.bitacora,
      peticion.log,
      creadas.map((solicitud) => ({
        usuarioId: sujeto.usuarioId,
        accion: ACCIONES.SOLICITUD_REGISTRADA,
        entidad: 'solicitud_documentacion',
        entidadId: solicitud.id,
        clienteId: solicitud.clienteId,
        datosDespues: { periodo: solicitud.periodo, cuentaDesde: cuerpo.cuentaDesde },
        ip: peticion.ip,
        agenteUsuario: peticion.headers['user-agent'] ?? null,
        peticionId: String(peticion.id),
      })),
    );

    return { abiertas: creadas.length, solicitudes: creadas.map(aSalida) };
  });

  /**
   * Recordatorio por WhatsApp (2026-12-02, Daniel). Lo MANDA una persona desde su
   * WhatsApp (el botón solo lo abre con el texto escrito); esta ruta deja
   * constancia de que se mandó: un contacto WhatsApp saliente de la solicitud y
   * un aviso más. El sistema no envía nada (REGLA 0-bis).
   *
   * Regla 12, cuarta excepción y por PERSONA, no por rol: la acepta dirección
   * (`contacto: crear`) o quien tiene la marca «Manda recordatorios a clientes»
   * (`usuario.enviaRecordatorios`), que solo dirección prende o apaga. Canal,
   * dirección, origen y texto son fijos y el autor es la sesión: con la marca no
   * se puede cargar ningún otro contacto ni cambiar nada más.
   */
  app.post('/api/v1/solicitudes-documentacion/:id/recordatorio-whatsapp', async (peticion, respuesta) => {
    const sujeto = exigirSesion(peticion);
    const { id } = paramsId.parse(peticion.params);

    // El permiso antes que buscar nada: quien no puede, recibe 403 sin saber si existe.
    if (!sujeto.activo || !(puede(sujeto, 'contacto', 'crear') || (await tieneLaMarca(sujeto)))) {
      throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
    }

    const solicitud = await deps.solicitudes.buscarPorId(id, filtroDeClientes(sujeto));
    if (!solicitud) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }
    if (ESTADOS_TERMINALES.has(solicitud.estado)) {
      throw new ErrorDeAplicacion(409, 'Esta solicitud ya está cerrada: no hace falta recordarle nada.', 'ya_cerrada');
    }

    const ahora = deps.ahora();
    const contacto = await deps.contactos.registrar({
      clienteId: solicitud.clienteId,
      periodo: solicitud.periodo,
      solicitudId: solicitud.id,
      canal: 'WHATSAPP',
      direccion: 'SALIENTE',
      origenContacto: 'MANUAL',
      ocurridoEn: ahora,
      registradoPorUsuarioId: sujeto.usuarioId,
      huboRespuesta: false,
      quienAtendio: null,
      resumen: 'Recordatorio de documentación por WhatsApp',
      evidenciaId: null,
    });
    const actualizada = await deps.solicitudes.registrarRecordatorioEnviado(
      solicitud.id,
      ahora,
      solicitud.recordatoriosEnviados + 1,
      false,
    );

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.CONTACTO_REGISTRADO,
      entidad: 'registro_contacto',
      entidadId: contacto.id,
      clienteId: solicitud.clienteId,
      datosDespues: {
        canal: 'WHATSAPP',
        origen: 'recordatorio_whatsapp',
        periodo: solicitud.periodo,
        solicitudId: solicitud.id,
        numeroDeRecordatorio: actualizada.recordatoriosEnviados,
      },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return respuesta.code(201).send({ contacto, solicitud: aSalida(actualizada) });
  });

  /**
   * Cierra manualmente: el cliente entregó, o EFFORT decidió no seguir
   * insistiendo. No es la única forma en que una solicitud llega a un estado
   * terminal (el motor de seguimiento también puede marcarla `AGOTADA`), pero
   * es la única acción manual que expone esta ruta.
   */
  app.post('/api/v1/solicitudes-documentacion/:id/cerrar', async (peticion) => {
    const { id } = paramsId.parse(peticion.params);
    const sujeto = exigirSesion(peticion);
    // «Recibido» en Pendientes (2026-12-03): quien tiene la marca también puede cerrar,
    // pero SOLO como `ENTREGADA`. «Cerrada a mano» (dejar de insistir) es de dirección.
    const esDireccion = sujeto.activo && puede(sujeto, 'solicitud', 'cerrar');
    const conMarca = !esDireccion && (await tieneLaMarca(sujeto));
    if (!esDireccion && !conMarca) {
      throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
    }
    const cuerpo = cerrarSchema.parse(peticion.body);
    if (conMarca && cuerpo.estado !== 'ENTREGADA') {
      throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
    }

    const previa = await deps.solicitudes.buscarPorId(id, filtroDeClientes(sujeto));
    if (!previa) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }

    if (ESTADOS_TERMINALES.has(previa.estado)) {
      throw new ErrorDeAplicacion(409, 'Esta solicitud ya está cerrada.', 'ya_cerrada');
    }

    const solicitud = await deps.solicitudes.cerrar(id, cuerpo.estado, sujeto.usuarioId);

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.SOLICITUD_CERRADA,
      entidad: 'solicitud_documentacion',
      entidadId: id,
      clienteId: previa.clienteId,
      datosAntes: { estado: previa.estado },
      datosDespues: { estado: solicitud.estado },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return { solicitud: aSalida(solicitud) };
  });
  /**
   * «Estado» del seguimiento (Pendientes, 2026-12-03, Daniel: «En espera», «Va a
   * traer», «Retirar», «No contesta»). Lo ponen dirección (`solicitud: editar`) y
   * quien tiene la marca. Solo anota en qué quedó, con quién y cuándo: no cambia el
   * estado de la solicitud, ni la prioridad, ni los avisos, y no envía nada. No es
   * un contacto: un contacto exige la vía, y el estado no la sabe.
   */
  app.post('/api/v1/solicitudes-documentacion/:id/situacion', async (peticion) => {
    const { id } = paramsId.parse(peticion.params);
    const sujeto = exigirSesion(peticion);
    const permitido = (sujeto.activo && puede(sujeto, 'solicitud', 'editar')) || (await tieneLaMarca(sujeto));
    if (!permitido) {
      throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
    }
    const cuerpo = situacionSchema.parse(peticion.body);

    const previa = await deps.solicitudes.buscarPorId(id, filtroDeClientes(sujeto));
    if (!previa) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }
    if (ESTADOS_TERMINALES.has(previa.estado)) {
      throw new ErrorDeAplicacion(409, 'Esta solicitud ya está cerrada.', 'ya_cerrada');
    }

    const solicitud = await deps.solicitudes.cambiarSituacion(
      id,
      cuerpo.situacion === null
        ? null
        : { valor: cuerpo.situacion, en: deps.ahora(), porUsuarioId: sujeto.usuarioId },
    );

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.SOLICITUD_SITUACION_CAMBIADA,
      entidad: 'solicitud_documentacion',
      entidadId: id,
      clienteId: previa.clienteId,
      datosAntes: { situacion: previa.situacion?.valor ?? null },
      datosDespues: { situacion: cuerpo.situacion },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return { solicitud: aSalida(solicitud) };
  });
}
