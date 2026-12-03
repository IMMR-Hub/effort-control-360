/**
 * Solicitudes de documentación (`apps/api/src/rutas/solicitudes.ts`).
 */

import { peticion } from './cliente.js';

export interface SolicitudDocumentacion {
  readonly id: string;
  readonly clienteId: string;
  /** Texto "AAAA-MM". */
  readonly periodo: string;
  readonly estado:
    | 'ABIERTA'
    | 'RESPONDIDA_SIN_ENTREGA'
    | 'ENTREGADA'
    | 'ESCALADA'
    | 'AGOTADA'
    | 'CERRADA_MANUALMENTE';
  /** Fecha civil "AAAA-MM-DD". */
  readonly cuentaDesde: string;
  readonly recordatoriosEnviados: number;
  readonly ultimoRecordatorioEn: string | null;
  readonly reglaId: string | null;
}

export function listarSolicitudesPorPeriodo(
  periodo: string,
): Promise<{ solicitudes: readonly SolicitudDocumentacion[] }> {
  return peticion('GET', '/api/v1/solicitudes-documentacion', undefined, { periodo });
}

export function abrirSolicitud(
  clienteId: string,
  datos: { periodo: string; cuentaDesde: string; reglaId?: string | null },
): Promise<{ solicitud: SolicitudDocumentacion }> {
  return peticion('POST', `/api/v1/clientes/${clienteId}/solicitudes-documentacion`, datos);
}

/**
 * Abre el seguimiento del período para todos los clientes activos de la cartera,
 * en UN pedido (antes era uno por cliente y con 88 tardaba dos minutos).
 */
export function abrirSolicitudesDeTodos(datos: {
  periodo: string;
  cuentaDesde: string;
  reglaId?: string | null;
}): Promise<{ abiertas: number; solicitudes: SolicitudDocumentacion[] }> {
  return peticion('POST', '/api/v1/solicitudes-documentacion/abrir-todas', datos);
}

/**
 * Deja constancia de que se mandó un recordatorio por WhatsApp (lo envía la
 * persona desde su WhatsApp; el sistema no manda nada). Suma un aviso.
 */
export function registrarRecordatorioPorWhatsapp(
  solicitudId: string,
): Promise<{ solicitud: SolicitudDocumentacion }> {
  return peticion('POST', `/api/v1/solicitudes-documentacion/${encodeURIComponent(solicitudId)}/recordatorio-whatsapp`);
}

/**
 * «Estado» del seguimiento en Pendientes (2026-12-03): en qué quedó con el cliente.
 * `null` lo quita. No cambia el estado de la solicitud ni envía nada.
 */
export function cambiarSituacionDeSolicitud(
  id: string,
  situacion: 'EN_ESPERA' | 'VA_A_TRAER' | 'RETIRAR' | 'NO_CONTESTA' | null,
): Promise<{ solicitud: SolicitudDocumentacion }> {
  return peticion('POST', `/api/v1/solicitudes-documentacion/${encodeURIComponent(id)}/situacion`, { situacion });
}

export function cerrarSolicitud(
  id: string,
  estado: 'ENTREGADA' | 'CERRADA_MANUALMENTE',
): Promise<{ solicitud: SolicitudDocumentacion }> {
  return peticion('POST', `/api/v1/solicitudes-documentacion/${id}/cerrar`, { estado });
}
