/**
 * Escritura del registro de eventos.
 *
 * Toda operación que cambia estado pasa por acá. No es opcional ni "cuando nos
 * acordamos": es lo que permite responder, meses después, quién aprobó un
 * balance, quién cambió una tasa de IVA o cuándo se le reclamó a un cliente.
 *
 * Dos reglas que se cumplen sin excepción:
 *
 *  1. Los datos se sanean antes de persistirse. Un `datosDespues` con el hash
 *     de una contraseña adentro convertiría la bitácora en el lugar más
 *     peligroso de la base.
 *
 *  2. Un fallo al escribir la bitácora NO tumba la operación de negocio, pero
 *     sí se registra como error grave. El criterio es discutible en ambos
 *     sentidos; se eligió así porque perder la trazabilidad de un contacto es
 *     malo, pero impedir que EFFORT registre el contacto es peor.
 */

import { sanear, truncarIp } from './seguridad/privacidad.js';

export interface EntradaDeBitacora {
  readonly usuarioId: string | null;
  readonly accion: string;
  readonly entidad: string;
  readonly entidadId: string | null;
  readonly clienteId: string | null;
  readonly datosAntes?: unknown;
  readonly datosDespues?: unknown;
  readonly ip?: string | null;
  readonly agenteUsuario?: string | null;
  readonly peticionId?: string | null;
}

/** Fila lista para insertar, ya saneada. */
export interface FilaDeBitacora {
  readonly usuarioId: string | null;
  readonly accion: string;
  readonly entidad: string;
  readonly entidadId: string | null;
  readonly clienteId: string | null;
  readonly datosAntes: unknown;
  readonly datosDespues: unknown;
  readonly ipTruncada: string | null;
  readonly agenteUsuario: string | null;
  readonly peticionId: string | null;
}

/** Longitud máxima del agente de usuario que se guarda. */
const LARGO_MAXIMO_AGENTE = 300;

/**
 * Prepara una entrada para persistirla.
 *
 * Función pura: se puede probar sin base de datos, que es justamente lo que
 * hace verificable el saneo.
 */
export function prepararEntrada(entrada: EntradaDeBitacora): FilaDeBitacora {
  return {
    usuarioId: entrada.usuarioId,
    accion: entrada.accion,
    entidad: entrada.entidad,
    entidadId: entrada.entidadId,
    clienteId: entrada.clienteId,
    datosAntes: entrada.datosAntes === undefined ? null : sanear(entrada.datosAntes),
    datosDespues: entrada.datosDespues === undefined ? null : sanear(entrada.datosDespues),
    ipTruncada: truncarIp(entrada.ip),
    agenteUsuario: entrada.agenteUsuario?.slice(0, LARGO_MAXIMO_AGENTE) ?? null,
    peticionId: entrada.peticionId ?? null,
  };
}

/** Fila ya persistida, tal como vuelve de la base. */
export interface EventoAlmacenado extends FilaDeBitacora {
  readonly id: string;
  readonly ocurridoEn: Date;
}

/** Todo campo es opcional: sin ninguno, se lista el historial completo (paginado). */
export interface FiltroDeEventos {
  readonly usuarioId?: string | undefined;
  readonly entidad?: string | undefined;
  readonly entidadId?: string | undefined;
  readonly clienteId?: string | undefined;
  readonly desde?: Date | undefined;
  readonly hasta?: Date | undefined;
}

/** Puerto de persistencia. La ruta no conoce Prisma; conoce esta interfaz. */
export interface RepositorioDeBitacora {
  registrar(fila: FilaDeBitacora): Promise<void>;
  /**
   * Varias filas en UNA escritura. Para las acciones que tocan muchos clientes
   * a la vez («Abrir el seguimiento de 88 clientes»): una fila por cliente,
   * como si se hubiera hecho de a uno, pero sin un viaje a la base por cada una.
   */
  registrarVarias(filas: readonly FilaDeBitacora[]): Promise<void>;
  /**
   * Consulta filtrable del historial, la más reciente primero.
   *
   * `cartera` aplica el mismo alcance que el resto del sistema: `null` no
   * restringe, un arreglo limita a esos clientes. Un evento sin `clienteId`
   * (un acceso, un cambio de tasa impositiva) no tiene dueño y por lo tanto
   * no entra en un `clienteId IN (...)` — solo lo ve quien tiene cartera
   * completa, igual que las alertas generales.
   */
  listar(
    filtro: FiltroDeEventos,
    cartera: readonly string[] | null,
    limite: number,
    desplazamiento: number,
  ): Promise<EventoAlmacenado[]>;
}

export interface RegistradorDeErrores {
  error(datos: Record<string, unknown>, mensaje: string): void;
}

/**
 * Escribe en la bitácora sin poder tumbar la operación que la originó.
 * Si falla, lo reporta como error grave para que se note en el monitoreo.
 */
export async function registrarEvento(
  repositorio: RepositorioDeBitacora,
  registrador: RegistradorDeErrores,
  entrada: EntradaDeBitacora,
): Promise<void> {
  try {
    await repositorio.registrar(prepararEntrada(entrada));
  } catch (error) {
    registrador.error(
      {
        accion: entrada.accion,
        entidad: entrada.entidad,
        entidadId: entrada.entidadId,
        causa: error instanceof Error ? error.message : 'desconocida',
      },
      'No se pudo escribir en la bitácora de eventos.',
    );
  }
}

/** Como `registrarEvento`, para muchas entradas a la vez y con el mismo criterio ante un fallo. */
export async function registrarEventos(
  repositorio: RepositorioDeBitacora,
  registrador: RegistradorDeErrores,
  entradas: readonly EntradaDeBitacora[],
): Promise<void> {
  if (entradas.length === 0) return;
  try {
    await repositorio.registrarVarias(entradas.map(prepararEntrada));
  } catch (error) {
    registrador.error(
      {
        accion: entradas[0]!.accion,
        entidad: entradas[0]!.entidad,
        cantidad: entradas.length,
        causa: error instanceof Error ? error.message : 'desconocida',
      },
      'No se pudo escribir en la bitácora de eventos.',
    );
  }
}

/** Acciones registradas. Enumeradas para que no se inventen nombres sueltos. */
export const ACCIONES = Object.freeze({
  ACCESO_EXITOSO: 'acceso.exitoso',
  ACCESO_FALLIDO: 'acceso.fallido',
  ACCESO_BLOQUEADO: 'acceso.bloqueado',
  SEGUNDO_FACTOR_SUPERADO: 'acceso.segundo_factor_superado',
  SEGUNDO_FACTOR_FALLIDO: 'acceso.segundo_factor_fallido',
  SESION_CERRADA: 'sesion.cerrada',
  SESION_REVOCADA: 'sesion.revocada',
  PERMISO_DENEGADO: 'seguridad.permiso_denegado',

  CLIENTE_CREADO: 'cliente.creado',
  CLIENTE_ACTUALIZADO: 'cliente.actualizado',
  USUARIO_CREADO: 'usuario.creado',
  USUARIO_ACTUALIZADO: 'usuario.actualizado',
  /* Credenciales propias: las ejecuta la persona sobre sí misma, no dirección. */
  CONTRASENA_CAMBIADA: 'usuario.contrasena_cambiada',
  SEGUNDO_FACTOR_INICIADO: 'usuario.segundo_factor_iniciado',
  SEGUNDO_FACTOR_ACTIVADO: 'usuario.segundo_factor_activado',

  SOLICITUD_REGISTRADA: 'solicitud.registrada',
  SOLICITUD_CERRADA: 'solicitud.cerrada',
  SOLICITUD_PRIORIDAD_CAMBIADA: 'solicitud.prioridad_cambiada',
  SOLICITUD_SITUACION_CAMBIADA: 'solicitud.situacion_cambiada',
  CONTACTO_REGISTRADO: 'contacto.registrado',
  RECORDATORIO_ENVIADO: 'recordatorio.enviado',
  CONSTANCIA_EMITIDA: 'constancia.emitida',

  PEDIDO_EQUIPO_CREADO: 'pedido_equipo.creado',
  PEDIDO_EQUIPO_MENSAJE: 'pedido_equipo.mensaje_agregado',
  PEDIDO_EQUIPO_MENSAJE_CORREGIDO: 'pedido_equipo.mensaje_corregido',
  PEDIDO_EQUIPO_CAMBIADO: 'pedido_equipo.cambiado',

  DOCUMENTO_REGISTRADO: 'documento.registrado',
  DOCUMENTO_IMPORTADO_DESDE_ARCHIVO: 'documento.importado_desde_archivo',
  DOCUMENTO_CAMBIO_ESTADO: 'documento.cambio_estado',
  /* Mismo nombre que ya usaba `scripts/reclasificar-documentos.mjs`. */
  DOCUMENTO_RECLASIFICADO: 'documento.reclasificado',
  ARCHIVO_ABIERTO: 'evidencia.archivo_abierto',
  ONEDRIVE_SINCRONIZADO: 'evidencia.onedrive_sincronizado',
  EVIDENCIA_RENOMBRADA_EN_ORIGEN: 'evidencia.renombrada_en_origen',
  PROCESO_MENSUAL_ACTUALIZADO: 'proceso_mensual.actualizado',

  VENCIMIENTO_REGISTRADO: 'vencimiento.registrado',
  VENCIMIENTO_PRESENTADO: 'vencimiento.presentado',
  VENCIMIENTO_PRORROGADO: 'vencimiento.prorrogado',
  VENCIMIENTO_NO_APLICA: 'vencimiento.no_aplica',
  VENCIMIENTOS_GENERADOS: 'vencimiento.generados_del_periodo',
  ALERTAS_EVALUADAS: 'alerta.evaluadas',
  ACTUALIZACION_MANUAL: 'sistema.actualizacion_manual',
  LIQUIDACION_IVA_CALCULADA: 'liquidacion_iva.calculada',
  HALLAZGO_DE_LIBRO_DECIDIDO: 'hallazgo_libro.decidido',

  SIGA_EXPORTACION_IMPORTADA: 'siga.exportacion_importada',
  SIGA_CONCILIACION_REVISADA: 'siga.conciliacion_revisada',

  LIQUIDACION_GENERADA: 'liquidacion.generada',
  LIQUIDACION_ENVIADA: 'liquidacion.enviada',
  LIQUIDACION_RESPONDIDA: 'liquidacion.respondida',

  BALANCE_ACTUALIZADO: 'balance.actualizado',
  BALANCE_APROBADO: 'balance.aprobado',
  REGLA_IMPOSITIVA_CREADA: 'regla_impositiva.creada',
  REGLA_IMPOSITIVA_MODIFICADA: 'regla_impositiva.modificada',
  REGLA_NOTIFICACION_CREADA: 'regla_notificacion.creada',
  REGLA_NOTIFICACION_MODIFICADA: 'regla_notificacion.modificada',

  ALERTA_CERRADA: 'alerta.cerrada',

  HORAS_REGISTRADAS: 'registro_de_horas.registradas',

  // Uno por cliente que entra o sale de la cartera de alguien, con su `clienteId`: así el cambio figura en la bitácora
  // del cliente y no solo en la del usuario (Daniel, 2026-11-10: «todo lo creado, modificado o borrado queda
  // registrado en una bitácora por cliente»).
  CARTERA_CLIENTE_ASIGNADO: 'cartera.cliente_asignado',
  CARTERA_CLIENTE_QUITADO: 'cartera.cliente_quitado',
} as const);
