/**
 * Radar de vencimientos societarios, legales y tributarios
 * (`apps/api/src/rutas/vencimientos.ts`).
 *
 * `diasRestantes` y `nivelAlerta` los calcula el servidor en zona
 * `America/Asuncion` — nunca el navegador, que puede estar en cualquier huso.
 */

import { peticion } from './cliente.js';
import type { NivelRiesgo, TipoDocumento } from './tipos-compartidos.js';

export type { NivelRiesgo, TipoDocumento };

export type NivelAlerta = 'VENCIDO' | 'CRITICA' | 'ALTA' | 'MEDIA' | 'INFORMATIVA' | 'SIN_ALERTA';
export type EstadoVencimiento = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'PRESENTADO' | 'NO_APLICA';

export interface Vencimiento {
  readonly id: string;
  readonly clienteId: string;
  readonly tipoDocumento: TipoDocumento;
  readonly descripcion: string;
  readonly entidad: string;
  /** Fecha civil "AAAA-MM-DD", o `null`. */
  readonly fechaEmision: string | null;
  readonly fechaVencimiento: string;
  readonly fechaPresentacion: string | null;
  readonly responsableId: string | null;
  readonly estado: EstadoVencimiento;
  readonly riesgo: NivelRiesgo;
  readonly evidenciaId: string | null;
  readonly proximaAccion: string | null;
  /** Fecha que fijaba el calendario antes de una prórroga. `null` si nunca se prorrogó. */
  readonly fechaVencimientoOriginal: string | null;
  /** Resolución que dispuso la prórroga. `null` si nunca se prorrogó. */
  readonly motivoProrroga: string | null;
  readonly diasRestantes: number;
  readonly nivelAlerta: NivelAlerta;
  /**
   * «Pedir No aplica» (2026-12-02): un colaborador pidió marcarla «No aplica» y
   * dirección todavía no lo resolvió. Opcional: solo lo trae el radar.
   */
  readonly pedidoDeNoAplica?: { readonly pedidoId: string; readonly solicitanteNombre: string } | null;
}

export type ResumenPorNivel = Record<NivelAlerta, number>;

export function obtenerRadar(): Promise<{
  hoy: { anio: number; mes: number; dia: number };
  resumen: ResumenPorNivel;
  vencimientos: readonly Vencimiento[];
}> {
  return peticion('GET', '/api/v1/vencimientos');
}

/** Una obligación ya presentada, con cuántos días después del vencimiento se presentó. */
export interface VencimientoPresentado {
  readonly id: string;
  readonly clienteId: string;
  readonly descripcion: string;
  readonly entidad: string;
  readonly fechaVencimiento: string;
  readonly fechaPresentacion: string | null;
  /** Fecha que fijaba el calendario antes de una prórroga. `null` si nunca se prorrogó. */
  readonly fechaVencimientoOriginal: string | null;
  /** Resolución que dispuso la prórroga. `null` si nunca se prorrogó. */
  readonly motivoProrroga: string | null;
  readonly evidenciaId: string | null;
  /** 0 = a tiempo. */
  readonly diasDeAtraso: number;
  /** La fecha es la de impresión del aviso de Marangatú: los días son un máximo. */
  readonly fechaAproximada: boolean;
}

export function listarPresentados(): Promise<{ presentados: readonly VencimientoPresentado[] }> {
  return peticion('GET', '/api/v1/vencimientos/presentados');
}

export function listarVencimientosDeCliente(
  clienteId: string,
): Promise<{ vencimientos: readonly Vencimiento[] }> {
  return peticion('GET', `/api/v1/clientes/${clienteId}/vencimientos`);
}

/** Un cliente y una obligación que no produjeron vencimiento, y por qué. */
export interface OmisionDeGeneracion {
  readonly cliente: string;
  readonly obligacion: string;
  readonly motivo: string;
}

export interface ResumenDeGeneracion {
  readonly periodo: string;
  readonly creados: number;
  readonly yaExistian: number;
  readonly omitidos: readonly OmisionDeGeneracion[];
}

/**
 * Genera los vencimientos del período desde el calendario tributario.
 *
 * Se puede repetir: el servidor no duplica lo que ya existe.
 */
export function generarVencimientos(periodo: string): Promise<ResumenDeGeneracion> {
  return peticion('POST', '/api/v1/vencimientos/generar', { periodo });
}

export interface AltaDeVencimiento {
  readonly tipoDocumento: TipoDocumento;
  readonly descripcion: string;
  readonly entidad: string;
  readonly fechaEmision?: string | null;
  readonly fechaVencimiento: string;
  readonly responsableId?: string | null;
  readonly riesgo?: NivelRiesgo;
  readonly evidenciaId?: string | null;
  readonly proximaAccion?: string | null;
}

export function crearVencimiento(
  clienteId: string,
  datos: AltaDeVencimiento,
): Promise<{ vencimiento: Vencimiento }> {
  return peticion('POST', `/api/v1/clientes/${clienteId}/vencimientos`, datos);
}

export function marcarPresentado(
  id: string,
  fechaPresentacion: string,
  evidenciaId: string | null = null,
): Promise<{ vencimiento: Vencimiento }> {
  return peticion('POST', `/api/v1/vencimientos/${id}/presentar`, { fechaPresentacion, evidenciaId });
}

/**
 * Marca que la obligación no le corresponde a ese cliente en ese período. El
 * motivo es obligatorio: queda en los eventos del cliente.
 */
/**
 * El colaborador PIDE «No aplica» con su motivo: le llega a dirección como
 * consulta. La obligación sigue en el radar hasta que dirección lo apruebe.
 */
export function pedirNoAplica(id: string, motivo: string): Promise<{ pedido: { id: string } }> {
  return peticion('POST', `/api/v1/vencimientos/${encodeURIComponent(id)}/pedir-no-aplica`, { motivo });
}

export function marcarNoAplica(id: string, motivo: string): Promise<{ vencimiento: Vencimiento }> {
  return peticion('POST', `/api/v1/vencimientos/${id}/no-aplica`, { motivo });
}

/**
 * Corre la fecha de vencimiento por una resolución de prórroga.
 *
 * El motivo no es opcional: una fecha que no sigue la regla del calendario y
 * no dice por qué es un número sin explicación.
 */
export function prorrogar(
  id: string,
  nuevaFecha: string,
  motivo: string,
): Promise<{ vencimiento: Vencimiento }> {
  return peticion('POST', `/api/v1/vencimientos/${id}/prorrogar`, { nuevaFecha, motivo });
}

/** Estado de las planillas RG 90 de compras y ventas de un cliente y período. */
export type EstadoPlanillaRg90 =
  | 'NO_APLICA'
  | 'SIN_LIQUIDACION'
  | 'FALTA_COMPRAS'
  | 'FALTA_VENTAS'
  | 'FALTAN_AMBAS'
  | 'COMPLETA';

export interface ObligacionFaltante {
  readonly id: string;
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly periodo: string;
  readonly tipoDocumento: string;
  readonly descripcion: string;
  readonly fechaVencimiento: string;
  readonly diasDeAtraso: number;
}

/** Un cliente y período con algo pendiente de subir al OneDrive (tarea 152). */
export interface FaltanteDeClientePeriodo {
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly periodo: string;
  readonly obligaciones: readonly ObligacionFaltante[];
  readonly estadoPlanillaRg90: EstadoPlanillaRg90;
}

/**
 * Lista de lo que falta subir al OneDrive, por cliente y período.
 *
 * No es una alerta más: es la vista para pasarle al equipo como lista de
 * carga pendiente (comprobantes de presentación vencidos y planillas RG 90).
 */
export function obtenerFaltantes(): Promise<{ faltantes: readonly FaltanteDeClientePeriodo[] }> {
  return peticion('GET', '/api/v1/vencimientos/faltantes');
}

/** Lo que devuelve una prórroga por resolución, simulada o aplicada. */
export interface ResumenDeProrrogaEnLote {
  readonly modo: 'simulacion' | 'real';
  readonly nuevaFecha: string;
  readonly alcanzados: readonly { readonly id: string; readonly clienteId?: string }[];
  /** Cuántos ya tenían la fecha nueva y por lo tanto no se tocaron. */
  readonly yaEstaban: number;
  readonly aplicados: number;
}

/**
 * Corre el plazo de una obligación entera por una resolución.
 *
 * `simulacion` no escribe: sirve para saber a cuántos alcanzaría antes de
 * decidir. El motivo solo es obligatorio al aplicar.
 */
export function prorrogarLote(
  descripcion: string,
  nuevaFecha: string,
  motivo: string | null,
  modo: 'simulacion' | 'real',
): Promise<ResumenDeProrrogaEnLote> {
  return peticion('POST', '/api/v1/vencimientos/prorrogar-lote', {
    descripcion,
    nuevaFecha,
    motivo,
    modo,
  });
}
