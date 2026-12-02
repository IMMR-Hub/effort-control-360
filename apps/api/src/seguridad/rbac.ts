/**
 * Control de acceso.
 *
 * Dos capas independientes, y las dos tienen que dar permiso:
 *
 *   1. ¿Este rol puede ejecutar esta acción sobre este tipo de recurso?
 *   2. ¿Este usuario puede ver a ESTE cliente en particular?
 *
 * La segunda es la que importa acá. EFFORT maneja datos contables de empresas
 * que compiten entre sí; que un auxiliar pueda leer la facturación de un
 * cliente que no le corresponde no es un detalle de permisos, es una fuga de
 * información sensible entre terceros.
 *
 * Principio: negar por defecto. La matriz enumera lo PERMITIDO. Todo lo que no
 * figura, se rechaza. Un recurso nuevo nace inaccesible hasta que alguien
 * decida explícitamente quién lo usa.
 */

import type { Rol } from '@effort/schema';

export type Recurso =
  | 'cliente'
  | 'usuario'
  | 'documento'
  | 'evidencia'
  | 'proceso_mensual'
  | 'exportacion_siga'
  | 'liquidacion'
  | 'balance'
  | 'vencimiento'
  | 'alerta'
  | 'obligacion'
  | 'regla_notificacion'
  | 'solicitud'
  | 'contacto'
  | 'constancia'
  | 'evento'
  | 'configuracion'
  | 'regla_impositiva'
  | 'horas'
  | 'resumen_horas'
  | 'actualizacion'
  | 'pedido_equipo'
  | 'consulta';

export type Accion = 'ver' | 'crear' | 'editar' | 'eliminar' | 'aprobar' | 'exportar' | 'cerrar';

type MatrizDePermisos = Readonly<Record<Rol, Readonly<Partial<Record<Recurso, readonly Accion[]>>>>>;

/**
 * Matriz de permisos.
 *
 * Ninguna combinación está implícita. `eliminar` casi no aparece a propósito:
 * en un sistema que existe para poder demostrar qué pasó, borrar es la
 * operación más peligrosa que hay. Los registros se dan de baja, no se borran.
 */
export const MATRIZ: MatrizDePermisos = Object.freeze({
  direccion: {
    cliente: ['ver', 'crear', 'editar', 'exportar'],
    usuario: ['ver', 'crear', 'editar'],
    documento: ['ver', 'crear', 'editar', 'exportar'],
    evidencia: ['ver', 'crear', 'exportar'],
    proceso_mensual: ['ver', 'crear', 'editar', 'exportar'],
    exportacion_siga: ['ver', 'crear', 'editar', 'exportar'],
    liquidacion: ['ver', 'crear', 'editar', 'exportar'],
    balance: ['ver', 'crear', 'editar', 'aprobar', 'exportar'],
    vencimiento: ['ver', 'crear', 'editar', 'exportar'],
    // 'crear' acá significa 'puede pedirle al sistema que evalúe y levante las
    // que correspondan', no 'puede inventar una alerta a mano': no existe ruta
    // de alta manual. Ver rutas/alertas.ts.
    alerta: ['ver', 'crear', 'cerrar', 'exportar'],
    obligacion: ['ver', 'crear', 'editar'],
    regla_notificacion: ['ver', 'crear', 'editar'],
    solicitud: ['ver', 'crear', 'editar', 'cerrar', 'exportar'],
    contacto: ['ver', 'crear', 'exportar'],
    constancia: ['ver', 'exportar'],
    /*
     * Pedidos del equipo (regla 12): crear, editar y responder pedidos por
     * esta vía es solo de dirección. Los demás roles ven solo los pedidos
     * que les corresponden (ese filtro vive en el repositorio, no acá, spec
     * §5.3) y escriben únicamente por `consulta: crear` («Mis consultas»):
     * SU consulta a dirección y sus respuestas en ella.
     */
    pedido_equipo: ['ver', 'crear', 'editar'],
    /**
     * La bitácora la ve SOLO dirección (Daniel, Lili y Laura).
     *
     * Restringido el 2026-09-10 a pedido de Daniel: antes también la veían
     * `responsable` y `revisor_balance`. Registra quién hizo cada cosa, y eso
     * incluye el trabajo de los compañeros — que todo el equipo pueda leerlo
     * cambia lo que la herramienta significa para quienes la usan.
     */
    evento: ['ver', 'exportar'],
    configuracion: ['ver', 'editar'],
    regla_impositiva: ['ver', 'crear', 'editar'],
    // Dirección también carga sus propias horas — hace trabajo facturable
    // como cualquiera, y `horas` acá es siempre sobre uno mismo (ver
    // `rutas/horas.ts`: nadie ve ni carga las horas de otra persona por esta
    // vía, ni siquiera dirección).
    horas: ['ver', 'crear'],
    // El resumen agregado (cuánto le dedicó cada quien a cada cliente) es
    // distinto: mismo criterio que restringió `evento` a dirección el
    // 2026-09-10 — "eso incluye el trabajo de los compañeros, y que todo el
    // equipo pueda leerlo cambia lo que la herramienta significa para
    // quienes la usan". Nunca expone el registro día a día de otra persona,
    // solo el total del período: ver `RepositorioDeHoras.resumen`.
    resumen_horas: ['ver', 'exportar'],
    actualizacion: ['crear'],
  },

  /*
   * REGLA VIGENTE DESDE 2026-09-24 (Daniel): SOLAMENTE dirección —Laura, Lili y
   * Daniel— puede hacer cambios. Todos los demás roles son de lectura, con
   * exactamente tres excepciones, todas explícitas y probadas en `rbac.test.ts`:
   *
   *  - `horas: crear` — cada persona carga SUS horas (regla 10 de CLAUDE.md), y
   *    la ruta usa siempre el usuario de la sesión, nunca uno que llegue en la
   *    petición.
   *  - `actualizacion: crear` — el botón «Actualizar». Trae a la base lo que ya
   *    está en OneDrive y recalcula lo derivado; no cambia ningún dato de
   *    negocio que una persona haya escrito.
   *  - `consulta: crear` — cada persona le escribe SU consulta a dirección
   *    («Mis consultas»). La ruta usa siempre el usuario de la sesión como
   *    solicitante y autor, nunca uno que llegue en la petición; los
   *    destinatarios son siempre dirección. Dirección no la tiene: carga
   *    pedidos con `pedido_equipo`. «Pedir No aplica» (2026-12-02) es una
   *    consulta de este tipo que nombra un vencimiento: pedirlo no cambia el
   *    vencimiento; lo cambia dirección al aprobarlo (`vencimiento: editar`).
   *
   * Y una por PERSONA, fuera de esta matriz (2026-12-02): la marca «Manda
   * recordatorios a clientes» (`usuario.enviaRecordatorios`, solo dirección la
   * cambia) deja registrar el recordatorio por WhatsApp que esa persona mandó.
   * Ver `rutas/solicitudes.ts` y `CLAUDE.md`, regla 12.
   *
   * Cambiar su propia contraseña y su segundo factor no pasa por esta matriz:
   * son rutas de la propia cuenta (`/api/v1/mi/...`) que solo tocan al usuario
   * de la sesión.
   *
   * `exportar` se conserva donde ya existía: sacar datos no los modifica.
   * `revisor_balance` ya no aprueba: aprobar es un cambio, y queda solo en
   * dirección (ADR 0004).
   */
  responsable: {
    cliente: ['ver', 'exportar'],
    usuario: ['ver'],
    documento: ['ver', 'exportar'],
    evidencia: ['ver', 'exportar'],
    proceso_mensual: ['ver', 'exportar'],
    exportacion_siga: ['ver', 'exportar'],
    liquidacion: ['ver', 'exportar'],
    balance: ['ver', 'exportar'],
    vencimiento: ['ver', 'exportar'],
    alerta: ['ver', 'exportar'],
    obligacion: ['ver'],
    regla_notificacion: ['ver'],
    solicitud: ['ver', 'exportar'],
    contacto: ['ver', 'exportar'],
    constancia: ['ver', 'exportar'],
    configuracion: ['ver'],
    regla_impositiva: ['ver'],
    horas: ['ver', 'crear'],
    actualizacion: ['crear'],
    pedido_equipo: ['ver'],
    consulta: ['crear'],
  },

  coordinador: {
    cliente: ['ver'],
    documento: ['ver'],
    evidencia: ['ver'],
    proceso_mensual: ['ver'],
    exportacion_siga: ['ver'],
    liquidacion: ['ver'],
    balance: ['ver'],
    vencimiento: ['ver'],
    alerta: ['ver'],
    obligacion: ['ver'],
    regla_notificacion: ['ver'],
    solicitud: ['ver'],
    contacto: ['ver'],
    constancia: ['ver', 'exportar'],
    configuracion: ['ver'],
    regla_impositiva: ['ver'],
    horas: ['ver', 'crear'],
    actualizacion: ['crear'],
    pedido_equipo: ['ver'],
    consulta: ['crear'],
  },

  auxiliar: {
    cliente: ['ver'],
    documento: ['ver'],
    evidencia: ['ver'],
    proceso_mensual: ['ver'],
    exportacion_siga: ['ver'],
    liquidacion: ['ver'],
    balance: ['ver'],
    vencimiento: ['ver'],
    alerta: ['ver'],
    obligacion: ['ver'],
    solicitud: ['ver'],
    contacto: ['ver'],
    constancia: ['ver'],
    regla_impositiva: ['ver'],
    horas: ['ver', 'crear'],
    actualizacion: ['crear'],
    pedido_equipo: ['ver'],
    consulta: ['crear'],
  },

  revisor_balance: {
    cliente: ['ver'],
    documento: ['ver'],
    evidencia: ['ver'],
    proceso_mensual: ['ver'],
    exportacion_siga: ['ver'],
    liquidacion: ['ver'],
    balance: ['ver', 'exportar'],
    vencimiento: ['ver'],
    alerta: ['ver'],
    obligacion: ['ver'],
    solicitud: ['ver'],
    contacto: ['ver'],
    constancia: ['ver'],
    regla_impositiva: ['ver'],
    horas: ['ver', 'crear'],
    actualizacion: ['crear'],
    pedido_equipo: ['ver'],
    consulta: ['crear'],
  },

  solo_lectura: {
    cliente: ['ver'],
    documento: ['ver'],
    proceso_mensual: ['ver'],
    exportacion_siga: ['ver'],
    liquidacion: ['ver'],
    balance: ['ver'],
    vencimiento: ['ver'],
    alerta: ['ver'],
    obligacion: ['ver'],
    solicitud: ['ver'],
    contacto: ['ver'],
    constancia: ['ver'],
    regla_impositiva: ['ver'],
    pedido_equipo: ['ver'],
    consulta: ['crear'],
  },
});

/** Roles que están obligados a usar segundo factor. */
export const ROLES_CON_SEGUNDO_FACTOR_OBLIGATORIO: readonly Rol[] = Object.freeze([
  'direccion',
  'responsable',
]);

export function requiereSegundoFactor(rol: Rol): boolean {
  return ROLES_CON_SEGUNDO_FACTOR_OBLIGATORIO.includes(rol);
}

/** Lo mínimo que hace falta saber de un usuario para decidir un acceso. */
export interface SujetoAutenticado {
  readonly usuarioId: string;
  readonly rol: Rol;
  readonly activo: boolean;
  readonly veTodosLosClientes: boolean;
  readonly clientesAsignados: readonly string[];
}

/** Capa 1: ¿el rol puede hacer esto sobre este tipo de recurso? */
export function puede(sujeto: SujetoAutenticado, recurso: Recurso, accion: Accion): boolean {
  if (!sujeto.activo) return false;

  const permisosDelRol = MATRIZ[sujeto.rol];
  const accionesPermitidas = permisosDelRol[recurso];

  return accionesPermitidas?.includes(accion) ?? false;
}

/**
 * Capa 2: ¿este usuario puede tocar los datos de ESTE cliente?
 *
 * Un usuario sin `veTodosLosClientes` solo alcanza su cartera asignada, sin
 * importar cuán amplio sea su rol.
 */
export function puedeAccederAlCliente(sujeto: SujetoAutenticado, clienteId: string): boolean {
  if (!sujeto.activo) return false;
  if (sujeto.veTodosLosClientes) return true;
  return sujeto.clientesAsignados.includes(clienteId);
}

/**
 * Filtro de cartera para las consultas.
 *
 * `null` significa "sin restricción". Un arreglo, aunque esté vacío, significa
 * "solo estos": un usuario sin clientes asignados no ve nada, en vez de verlo
 * todo. Ese caso es la falla clásica de este tipo de filtros.
 */
export function filtroDeClientes(sujeto: SujetoAutenticado): readonly string[] | null {
  return sujeto.veTodosLosClientes ? null : sujeto.clientesAsignados;
}

export class ErrorDeAutorizacion extends Error {
  override readonly name = 'ErrorDeAutorizacion';
  readonly codigoHttp = 403;

  constructor(mensaje: string) {
    super(mensaje);
  }
}

/**
 * Comprueba las dos capas y falla si alguna no da permiso.
 *
 * El mensaje de error es deliberadamente parco: decir "no tenés acceso al
 * cliente X" le confirma a quien sondea que el cliente X existe.
 */
export function exigirPermiso(
  sujeto: SujetoAutenticado,
  recurso: Recurso,
  accion: Accion,
  clienteId?: string | null,
): void {
  if (!puede(sujeto, recurso, accion)) {
    throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
  }

  if (clienteId && !puedeAccederAlCliente(sujeto, clienteId)) {
    throw new ErrorDeAutorizacion('No tenés permiso para realizar esta acción.');
  }
}
