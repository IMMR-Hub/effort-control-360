/**
 * Puertos de los módulos de negocio.
 *
 * Separados de `puertos.ts` (que tiene los de autenticación y acceso) porque
 * cambian por motivos distintos: los de seguridad son estables, estos crecen
 * con cada módulo del handoff.
 *
 * Todo método que lee datos de clientes recibe el filtro de cartera, y no es
 * opcional. Un parámetro opcional se termina omitiendo, y omitirlo acá expone
 * la cartera completa.
 */

import type { Prioridad } from '@effort/core';

export type FiltroDeCartera = readonly string[] | null;

/* ========================================================================== */
/* Documentos                                                                 */
/* ========================================================================== */

export interface DocumentoAlmacenado {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipo: string;
  readonly canalRecepcion: string;
  readonly recibidoEn: Date;
  readonly rucEmisor: string | null;
  readonly timbrado: string | null;
  readonly numeroComprobante: string | null;
  readonly total: bigint | null;
  readonly tasa: string | null;
  readonly anulado: boolean;
  readonly estado: string;
  readonly motivoRechazo: string | null;
  readonly evidenciaId: string | null;
  readonly observaciones: string | null;
  /**
   * Nombre con que el archivo está guardado (de la evidencia). Solo lo trae la
   * lista: es lo que permite a una persona comprobar qué documento es cada fila.
   */
  readonly nombreArchivo?: string | null;
  /**
   * Dónde está guardado el archivo (de la evidencia). Solo lo trae la lista: la
   * pantalla agrupa por esto las versiones de un mismo archivo (2026-09-30).
   */
  readonly rutaOneDrive?: string | null;
}

export interface AltaDeDocumento {
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipo: string;
  readonly canalRecepcion: string;
  readonly recibidoEn: Date;
  readonly rucEmisor: string | null;
  readonly timbrado: string | null;
  readonly numeroComprobante: string | null;
  readonly total: bigint | null;
  readonly tasa: string | null;
  readonly anulado: boolean;
  readonly evidenciaId: string | null;
  readonly observaciones: string | null;
  readonly creadoPorUsuarioId: string;
}

export interface RepositorioDeDocumentos {
  listar(
    clienteId: string,
    periodo: string | null,
    filtro: FiltroDeCartera,
  ): Promise<DocumentoAlmacenado[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<DocumentoAlmacenado | null>;
  registrar(datos: AltaDeDocumento): Promise<DocumentoAlmacenado>;
  /**
   * Alta en lote, en una sola sentencia (tarea 94): usa la restricción única
   * de `(clienteId, rucEmisor, timbrado, numeroComprobante)` para saltear en
   * silencio las filas que ya existen, en vez de duplicarlas o de romper todo
   * el lote por una sola fila repetida. Devuelve solo lo que efectivamente se
   * insertó — puede ser menos que `datos.length` si algunas ya estaban.
   */
  registrarLote(datos: readonly AltaDeDocumento[]): Promise<DocumentoAlmacenado[]>;
  cambiarEstado(
    id: string,
    estado: string,
    motivoRechazo: string | null,
    usuarioId: string,
  ): Promise<DocumentoAlmacenado>;
  /**
   * Documentos del período que entran en la conciliación contra SIGA.
   *
   * Devuelve TODOS los vigentes, tengan o no la terna de identificación:
   * los que no la tienen no se pueden comparar, pero hay que saber cuántos
   * son. Si se filtraran acá, la conciliación informaría "todo cuadra" sobre
   * un conjunto incompleto sin decir que dejó documentos afuera.
   */
  documentosDelPeriodo(clienteId: string, periodo: string): Promise<DocumentoAlmacenado[]>;
  /**
   * Cantidad real de documentos recibidos por cliente en un período, contada
   * desde la tabla `documento` (tarea 142) — no depende de que alguien la
   * cargue a mano en `proceso_mensual.documentosRecibidos`. Mismo criterio de
   * "vigente" que `documentosDelPeriodo`: excluye rechazados y duplicados,
   * incluye anulados y los que no tienen número de comprobante.
   */
  contarPorCliente(periodo: string, filtro: FiltroDeCartera): Promise<Record<string, number>>;
  /**
   * Documentos de ese cliente cuyo archivo es esta evidencia. Lo usa la
   * sincronización al reconocer un archivo que ya tenía (2026-11-01).
   */
  deEvidencia(evidenciaId: string, clienteId: string): Promise<DocumentoAlmacenado[]>;
  /**
   * Cambia tipo y período de un documento reconocido en OneDrive, **solo si
   * todavía tiene los valores `anterior`**: si alguien lo cambió entre la
   * lectura y ahora, no se pisa (mismo criterio que
   * `scripts/reclasificar-documentos.mjs`). Devuelve si se aplicó. No borra
   * nada; el rastro lo deja quien llama, en la bitácora.
   */
  reclasificarDesdeOrigen(
    id: string,
    anterior: { readonly tipo: string; readonly periodo: string },
    nuevo: { readonly tipo: string; readonly periodo: string },
    usuarioId: string,
  ): Promise<boolean>;
}

/* ========================================================================== */
/* Proceso mensual                                                            */
/* ========================================================================== */

export interface ProcesoMensualAlmacenado {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly comprobantesRetirados: boolean;
  readonly fechaRetiro: Date | null;
  readonly documentosRecibidos: number;
  readonly documentosFaltantes: number;
  readonly documentosObservados: number;
  readonly comprasCargadasSiga: boolean;
  readonly ventasCargadasSiga: boolean;
  readonly retencionesCargadas: boolean;
  readonly extractosRecibidos: boolean;
  readonly conciliacionBancariaRealizada: boolean;
  readonly ivaRevisado: boolean;
  readonly ivaSaldoAPagar: bigint | null;
  readonly ivaSaldoAFavor: bigint | null;
  readonly liquidacionGenerada: boolean;
  readonly liquidacionEnviada: boolean;
  readonly balanceAplica: boolean;
  readonly estadoGeneral: string;
  readonly riesgo: string;
  readonly proximaAccion: string | null;
  readonly fechaLimiteInterna: Date | null;
  readonly observaciones: string | null;
}

type ProcesoEditable = Omit<ProcesoMensualAlmacenado, 'id' | 'clienteId' | 'periodo'>;

/**
 * Campos que se pueden modificar de un proceso mensual.
 *
 * Con `exactOptionalPropertyTypes` activo, `Partial<T>` no admite pasar
 * `undefined` explícito, y las rutas construyen el objeto de cambios con
 * propiedades condicionales que pueden serlo. Por eso se declara el `undefined`
 * de forma explícita en vez de usar `Partial`.
 *
 * `clienteId` y `periodo` quedan fuera: identifican la fila, no son datos que
 * se editen. Moverlos convertiría un mes de un cliente en el mes de otro.
 */
export type CamposEditablesDelProceso = {
  [K in keyof ProcesoEditable]?: ProcesoEditable[K] | undefined;
};

export interface RepositorioDeProcesoMensual {
  listar(periodo: string, filtro: FiltroDeCartera): Promise<ProcesoMensualAlmacenado[]>;
  buscar(
    clienteId: string,
    periodo: string,
    filtro: FiltroDeCartera,
  ): Promise<ProcesoMensualAlmacenado | null>;
  /**
   * Crea la fila del período si no existe, o devuelve la que ya está.
   * El proceso mensual es una fila por cliente y período: la base tiene la
   * unicidad, así que dos peticiones simultáneas no pueden duplicarla.
   */
  asegurar(
    clienteId: string,
    periodo: string,
    usuarioId: string,
  ): Promise<ProcesoMensualAlmacenado>;
  actualizar(
    clienteId: string,
    periodo: string,
    cambios: CamposEditablesDelProceso,
    usuarioId: string,
  ): Promise<ProcesoMensualAlmacenado>;
}

/* ========================================================================== */
/* Vencimientos                                                               */
/* ========================================================================== */

export interface VencimientoAlmacenado {
  readonly id: string;
  readonly clienteId: string;
  readonly tipoDocumento: string;
  readonly descripcion: string;
  readonly entidad: string;
  readonly fechaEmision: Date | null;
  readonly fechaVencimiento: Date;
  readonly fechaPresentacion: Date | null;
  readonly responsableId: string | null;
  readonly estado: string;
  readonly riesgo: string;
  readonly evidenciaId: string | null;
  readonly proximaAccion: string | null;
  /** Fecha que fijaba el calendario antes de una prórroga. `null` si nunca se prorrogó. */
  readonly fechaVencimientoOriginal: Date | null;
  /** Por qué se prorrogó: la resolución que lo dispuso. `null` si nunca se prorrogó. */
  readonly motivoProrroga: string | null;
  /** "AAAA-MM". `null` en un vencimiento cargado a mano, sin período del calendario. */
  readonly periodo: string | null;
}

export interface AltaDeVencimiento {
  readonly clienteId: string;
  readonly tipoDocumento: string;
  readonly descripcion: string;
  readonly entidad: string;
  readonly fechaEmision: Date | null;
  readonly fechaVencimiento: Date;
  readonly responsableId: string | null;
  readonly riesgo: string;
  readonly evidenciaId: string | null;
  readonly proximaAccion: string | null;
  readonly creadoPorUsuarioId: string;
}

/**
 * Alta de un vencimiento generado por el calendario, no cargado a mano.
 *
 * Lleva `obligacionId` y `periodo`, que son justamente los que la restricción
 * única usa para que regenerar el mismo período no duplique nada.
 */
export interface AltaDeVencimientoGenerado extends AltaDeVencimiento {
  readonly obligacionId: string;
  readonly periodo: string;
}

export interface RepositorioDeVencimientos {
  /** Todos los de la cartera, ordenados por fecha: es el radar. */
  listar(filtro: FiltroDeCartera): Promise<VencimientoAlmacenado[]>;
  /**
   * Los ya presentados, del más reciente al más viejo.
   *
   * El radar los excluye —lo que importa ahí es qué falta—, y sin esta vista
   * una presentación hecha con días de atraso desaparecía sin dejar rastro en
   * la pantalla.
   */
  listarPresentados(filtro: FiltroDeCartera): Promise<VencimientoAlmacenado[]>;
  listarPorCliente(clienteId: string, filtro: FiltroDeCartera): Promise<VencimientoAlmacenado[]>;
  /**
   * Todos los de una misma obligación y período, presentados incluidos.
   *
   * Existe para las prórrogas por resolución: la DNIT no corre el plazo de un
   * contribuyente, lo corre para todos los de un régimen. La descripción ya
   * lleva el período adentro ("Estados Financieros — período 2025-12"), así
   * que identifica la clase sin ambigüedad. Incluye los PRESENTADO a
   * propósito: son justamente los que muestran un atraso falso hasta que la
   * prórroga se carga. Excluye NO_APLICA, que no tiene plazo que correr.
   */
  listarPorDescripcion(
    descripcion: string,
    filtro: FiltroDeCartera,
  ): Promise<VencimientoAlmacenado[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<VencimientoAlmacenado | null>;
  registrar(datos: AltaDeVencimiento): Promise<VencimientoAlmacenado>;
  /**
   * Inserta en lote saltando los que ya existen, y devuelve cuántos entraron
   * de verdad. Sin el "saltar", regenerar un período que ya se generó sería un
   * error en vez de una operación segura de repetir.
   */
  registrarGenerados(altas: readonly AltaDeVencimientoGenerado[]): Promise<number>;
  /**
   * Corre la fecha de vencimiento por una prórroga, guardando de dónde venía.
   *
   * La primera prórroga guarda la fecha original; una segunda sobre el mismo
   * vencimiento NO la pisa — lo que interesa conservar es la que fijaba el
   * calendario, no la prórroga anterior.
   */
  prorrogar(
    id: string,
    nuevaFecha: Date,
    motivo: string,
    usuarioId: string,
  ): Promise<VencimientoAlmacenado>;
  marcarPresentado(
    id: string,
    fechaPresentacion: Date,
    evidenciaId: string | null,
    usuarioId: string,
  ): Promise<VencimientoAlmacenado>;
  /**
   * Deja el vencimiento en `NO_APLICA`: a ese cliente, ese período, la
   * obligación no le corresponde (un anticipo de IRE que la liquidación no
   * obliga a pagar). Sale del radar y de las alertas, igual que lo presentado.
   * El motivo no va acá: queda en la bitácora del cliente, que es donde se
   * busca por qué una fila dejó de aparecer.
   */
  marcarNoAplica(id: string, usuarioId: string): Promise<VencimientoAlmacenado>;
}

/* ========================================================================== */
/* Envíos de notificación (la constancia de que se avisó)                    */
/* ========================================================================== */

export interface AltaDeEnvioDeNotificacion {
  readonly clienteId: string | null;
  readonly alertaId: string;
  readonly destinatario: string;
  readonly asunto: string;
  readonly estado: string;
  readonly idMensajeProveedor: string | null;
  readonly errorProveedor: string | null;
  readonly despachadoEn: Date | null;
}

export interface RepositorioDeEnvios {
  /**
   * Los avisos que YA salieron, para no repetirlos.
   *
   * Solo los efectivamente enviados: un intento fallido debe poder reintentarse
   * en la corrida siguiente.
   */
  enviados(): Promise<{ alertaId: string; destinatario: string }[]>;
  registrar(datos: AltaDeEnvioDeNotificacion): Promise<void>;
}

/* ========================================================================== */
/* Evidencias (el archivo real detrás de cada documento)                     */
/* ========================================================================== */

export interface EvidenciaAlmacenada {
  readonly id: string;
  readonly clienteId: string | null;
  readonly nombreArchivo: string;
  readonly rutaOneDrive: string;
  readonly itemIdOneDrive: string | null;
  readonly tipoMime: string;
  readonly tamanoBytes: bigint;
}

export interface AltaDeEvidencia {
  readonly clienteId: string;
  readonly nombreArchivo: string;
  readonly rutaOneDrive: string;
  readonly itemIdOneDrive: string;
  readonly tipoMime: string;
  readonly tamanoBytes: bigint;
  readonly sha256: string;
  readonly subidoPorUsuarioId: string;
  /** Identidad del archivo en el drive de origen, para poder saltearlo luego. */
  readonly itemIdOrigen: string | null;
  readonly modificadoEnOrigen: Date | null;
}

export interface ResultadoDeRegistro {
  readonly evidencia: EvidenciaAlmacenada;
  /** False cuando ese contenido ya estaba y solo se le anotó el origen. */
  readonly esNueva: boolean;
  /**
   * Solo cuando ese contenido ya estaba y se le actualizaron nombre y ruta:
   * los que tenía antes, para dejarlos en la bitácora. `null` si no se tocaron
   * (la evidencia es de otro cliente).
   */
  readonly anterior?: { readonly nombreArchivo: string; readonly rutaOneDrive: string } | null;
}

/** Lo mínimo para decidir si un archivo del origen ya se importó. */
export interface HuellaDeOrigen {
  readonly itemIdOrigen: string;
  readonly modificadoEnOrigen: Date | null;
  /**
   * Ruta de la copia que tiene anotada la evidencia de este archivo, solo si
   * esa evidencia describe a este mismo archivo (mismo `itemIdOrigen`, mismo
   * cliente). Si no coincide con la ruta actual, el archivo se renombró o se
   * movió y hay que volver a mirarlo aunque su fecha no haya cambiado.
   */
  readonly rutaRegistrada?: string | null;
}

export interface RepositorioDeEvidencias {
  buscarPorId(id: string): Promise<EvidenciaAlmacenada | null>;
  /**
   * Qué archivos del origen ya tiene este cliente.
   *
   * Es lo que permite que una corrida normal no descargue nada: se listan los
   * archivos (barato) y solo se baja lo que no está en este conjunto o cambió
   * de fecha.
   */
  huellasDeOrigen(clienteId: string): Promise<HuellaDeOrigen[]>;
  /**
   * Registra un archivo; si ese contenido ya estaba, le anota de dónde vino y,
   * si la evidencia es del mismo cliente, su nombre y su ruta actuales (antes
   * del 2026-11-01 quedaban los de la primera vez, aunque lo renombraran).
   *
   * La unicidad la decide la huella `sha256` del contenido, no el nombre ni la
   * ruta: el mismo archivo renombrado, o copiado a otra carpeta, sigue siendo
   * el mismo archivo.
   *
   * Lo importante del caso "ya estaba": igual se le graba el `itemIdOrigen`.
   * Sin eso, un archivo ya importado se volvería a descargar en cada corrida
   * para siempre — es exactamente lo que pasaba con los 671 documentos que se
   * habían cargado con un script, antes de que existiera esta marca.
   */
  registrarOVincular(datos: AltaDeEvidencia): Promise<ResultadoDeRegistro>;
}

/* ========================================================================== */
/* Obligaciones tributarias (el calendario que genera los vencimientos)      */
/* ========================================================================== */

export interface ObligacionAlmacenada {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly entidad: string;
  readonly formulario: string | null;
  readonly periodicidad: 'MENSUAL' | 'ANUAL';
  readonly mesDeCierreAnual: number | null;
  readonly diasPorTerminacionRuc: readonly number[];
  readonly confirmadaPorEffort: boolean;
  readonly activa: boolean;
  readonly fuente: string;
}

/** Una obligación vigente para un cliente, con su ventana de vigencia. */
export interface ObligacionDeClienteAlmacenada {
  readonly id: string;
  readonly clienteId: string;
  readonly obligacionId: string;
  readonly desde: Date;
  readonly hasta: Date | null;
}

export interface RepositorioDeObligaciones {
  listar(): Promise<ObligacionAlmacenada[]>;
  /**
   * Solo las que EFFORT confirmó y están activas: son las únicas que el
   * generador puede usar. Una obligación sin confirmar existe para poder
   * revisarla, no para producir avisos que alguien va a creer.
   */
  listarGenerables(): Promise<ObligacionAlmacenada[]>;
  asignacionesDeClientes(): Promise<ObligacionDeClienteAlmacenada[]>;
}

/* ========================================================================== */
/* Solicitudes de documentación                                              */
/* ========================================================================== */

export interface SolicitudAlmacenada {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly estado: string;
  readonly cuentaDesde: Date;
  readonly recordatoriosEnviados: number;
  readonly ultimoRecordatorioEn: Date | null;
  readonly reglaId: string | null;
  /** Para ordenar la bandeja de pendientes junto con los pedidos del equipo. */
  readonly prioridad: 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA';
  /** Fecha civil 'AAAA-MM-DD' (Paraguay) o null. Marca visual: nunca dispara un envío. */
  readonly recordarEl: string | null;
  /** Instante en que se abrió el seguimiento. */
  readonly creadoEn: Date;
  /**
   * «Estado» del seguimiento en Pendientes (2026-12-03). Opcional para no obligar a
   * cada doble a declararlo: ausente equivale a `null` (sin estado).
   */
  readonly situacion?: SituacionDeSolicitud | null;
}

/** En qué quedó el seguimiento con el cliente (Pendientes → «Estado»). */
export const VALORES_DE_SITUACION = ['EN_ESPERA', 'VA_A_TRAER', 'RETIRAR', 'NO_CONTESTA'] as const;
export type ValorDeSituacion = (typeof VALORES_DE_SITUACION)[number];

export interface SituacionDeSolicitud {
  readonly valor: ValorDeSituacion;
  readonly en: Date;
  readonly porUsuarioId: string;
}

/** Lo que se puede cambiar de una solicitud desde la bandeja de pendientes. */
export interface CambioDePrioridadDeSolicitud {
  readonly prioridad?: SolicitudAlmacenada['prioridad'];
  readonly recordarEl?: string | null;
}

export interface AltaDeSolicitud {
  readonly clienteId: string;
  readonly periodo: string;
  readonly cuentaDesde: Date;
  readonly reglaId: string | null;
}

export interface RepositorioDeSolicitudes {
  /** Todas las de un período, en la cartera: es la vista de la pantalla de seguimiento. */
  listarPorPeriodo(periodo: string, filtro: FiltroDeCartera): Promise<SolicitudAlmacenada[]>;
  listarPorCliente(clienteId: string, filtro: FiltroDeCartera): Promise<SolicitudAlmacenada[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<SolicitudAlmacenada | null>;
  /**
   * Todas las que todavía pueden recibir un recordatorio (no `ENTREGADA`,
   * `CERRADA_MANUALMENTE` ni `AGOTADA`), de toda la cartera. Es lo que barre
   * el despachador de recordatorios (tarea 96) en cada corrida — no filtra
   * por período porque una solicitud abierta de un mes viejo sigue
   * necesitando que se le insista.
   */
  listarAbiertas(): Promise<SolicitudAlmacenada[]>;
  /**
   * Las que siguen pendientes de atender (`ABIERTA`, `RESPONDIDA_SIN_ENTREGA`,
   * `ESCALADA`, `AGOTADA`), de todos los períodos y de la cartera dada, en UNA
   * sola consulta. Incluye `AGOTADA`: dejó de recibir recordatorios pero el
   * cliente sigue sin entregar, y eso es justo lo que la bandeja tiene que mostrar.
   */
  listarPendientes(filtro: FiltroDeCartera): Promise<SolicitudAlmacenada[]>;
  /** Pone o quita (`null`) el «Estado» del seguimiento. Nunca toca `estado`, prioridad ni avisos. */
  cambiarSituacion(id: string, situacion: SituacionDeSolicitud | null): Promise<SolicitudAlmacenada>;
  /** Cambia solo prioridad y/o recordatorio visual; nunca el estado. */
  cambiarPrioridad(
    id: string,
    cambio: CambioDePrioridadDeSolicitud,
    usuarioId: string,
  ): Promise<SolicitudAlmacenada>;
  /**
   * Abre el seguimiento de un cliente para un período. Idempotente: pedirlo
   * de nuevo para el mismo (cliente, período) no crea una fila duplicada, la
   * devuelve tal cual — abrir el seguimiento dos veces no es un error.
   */
  registrar(datos: AltaDeSolicitud): Promise<SolicitudAlmacenada>;
  /**
   * Abre el seguimiento de muchos clientes en UNA escritura. Los (cliente,
   * período) que ya estaban abiertos se saltean sin tocarlos; devuelve solo
   * las solicitudes creadas ahora.
   */
  registrarVarias(datos: readonly AltaDeSolicitud[]): Promise<SolicitudAlmacenada[]>;
  /** Cierra manualmente: entregó, o se decidió no seguir insistiendo. */
  cerrar(
    id: string,
    estado: 'ENTREGADA' | 'CERRADA_MANUALMENTE',
    usuarioId: string,
  ): Promise<SolicitudAlmacenada>;
  /**
   * Deja constancia de que se envió (o se intentó enviar) un recordatorio:
   * suma uno a `recordatoriosEnviados`, fija `ultimoRecordatorioEn`, y si el
   * envío llevaba copia a dirección pasa el estado a `ESCALADA` (solo si
   * todavía estaba `ABIERTA`/`RESPONDIDA_SIN_ENTREGA` — no pisa un estado
   * que ya avanzó por otra vía).
   */
  registrarRecordatorioEnviado(
    id: string,
    fecha: Date,
    numeroDeRecordatorio: number,
    esEscalamiento: boolean,
  ): Promise<SolicitudAlmacenada>;
}

/* ========================================================================== */
/* Recordatorios de seguimiento enviados (tarea 96)                          */
/* ========================================================================== */

export interface AltaDeRecordatorioEnviado {
  readonly reglaId: string;
  readonly clienteId: string;
  readonly solicitudId: string;
  readonly destinatario: string;
  readonly asunto: string;
  readonly numeroDeRecordatorio: number;
  readonly esEscalamiento: boolean;
  readonly estado: 'ENVIADO' | 'FALLIDO';
  readonly idMensajeProveedor: string | null;
  readonly errorProveedor: string | null;
  readonly despachadoEn: Date | null;
}

export interface RecordatorioEnviadoAlmacenado extends AltaDeRecordatorioEnviado {
  readonly id: string;
  readonly creadoEn: Date;
}

export interface RepositorioDeRecordatorios {
  /** Ya intentados, para no repetir el mismo número de recordatorio dos veces. */
  enviados(): Promise<{ solicitudId: string; numeroDeRecordatorio: number }[]>;
  /**
   * Historial de una solicitud, del más reciente al más viejo — es lo que
   * consulta la tarea 99 para contar fallos consecutivos.
   */
  listarPorSolicitud(solicitudId: string): Promise<RecordatorioEnviadoAlmacenado[]>;
  registrar(datos: AltaDeRecordatorioEnviado): Promise<void>;
}

/* ========================================================================== */
/* Balances                                                                   */
/* ========================================================================== */

export interface BalanceAlmacenado {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly activo: bigint | null;
  readonly pasivo: bigint | null;
  readonly patrimonioNeto: bigint | null;
  readonly resultadoEjercicio: bigint | null;
  readonly estado: string;
  readonly preparadoPorUsuarioId: string | null;
  readonly aprobadoPorUsuarioId: string | null;
  readonly aprobadoEn: Date | null;
  readonly inconsistencias: unknown;
  readonly proximaAccion: string | null;
}

export interface CifrasDeBalance {
  readonly activo: bigint;
  readonly pasivo: bigint;
  readonly patrimonioNeto: bigint;
  readonly resultadoEjercicio: bigint;
}

export interface RepositorioDeBalances {
  listar(periodo: string | null, filtro: FiltroDeCartera): Promise<BalanceAlmacenado[]>;
  buscar(
    clienteId: string,
    periodo: string,
    filtro: FiltroDeCartera,
  ): Promise<BalanceAlmacenado | null>;
  guardarCifras(
    clienteId: string,
    periodo: string,
    cifras: CifrasDeBalance,
    estado: string,
    inconsistencias: unknown,
    usuarioId: string,
  ): Promise<BalanceAlmacenado>;
  /**
   * Única forma de llegar a APROBADO en todo el sistema.
   *
   * Recibe el usuario y el momento porque quedan grabados en la fila: la
   * aprobación de un balance es un acto con responsabilidad profesional y
   * tiene que tener nombre y fecha. Ver ADR 0004.
   */
  aprobar(
    clienteId: string,
    periodo: string,
    aprobadoPorUsuarioId: string,
    aprobadoEn: Date,
  ): Promise<BalanceAlmacenado>;
}

/* ========================================================================== */
/* Exportaciones de SIGA                                                      */
/* ========================================================================== */

export interface ComprobanteSigaAlmacenado {
  readonly id: string;
  readonly exportacionId: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly rucEmisor: string;
  readonly timbrado: string;
  readonly numeroComprobante: string;
  readonly total: bigint;
  readonly tasa: string;
  readonly anulado: boolean;
  readonly fecha: Date;
}

export interface ExportacionSigaAlmacenada {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipoReporte: string;
  readonly formato: string;
  readonly evidenciaId: string | null;
  readonly importadaEn: Date;
  readonly filasLeidas: number;
  readonly estadoRevision: string;
  readonly proximaAccion: string | null;
  readonly observaciones: string | null;
}

/** Fila de comprobante tal como llega desde el archivo exportado por SIGA. */
export interface FilaSigaEntrante {
  readonly rucEmisor: string;
  readonly timbrado: string;
  readonly numeroComprobante: string;
  readonly total: bigint;
  readonly tasa: string;
  readonly anulado: boolean;
  readonly fecha: Date;
}

export interface AltaDeExportacionSiga {
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipoReporte: string;
  readonly formato: string;
  readonly evidenciaId: string | null;
  readonly observaciones: string | null;
  readonly comprobantes: readonly FilaSigaEntrante[];
  readonly creadoPorUsuarioId: string;
}

export interface RepositorioDeExportacionesSiga {
  listar(
    clienteId: string,
    periodo: string | null,
    filtro: FiltroDeCartera,
  ): Promise<ExportacionSigaAlmacenada[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<ExportacionSigaAlmacenada | null>;
  /**
   * Registra la exportación junto con sus filas, en una sola transacción.
   *
   * Si las filas fallaran a mitad de camino, quedaría una exportación que dice
   * tener N comprobantes con solo algunos cargados, y la conciliación
   * reportaría diferencias que no existen.
   */
  registrar(datos: AltaDeExportacionSiga): Promise<ExportacionSigaAlmacenada>;
  comprobantesDelPeriodo(clienteId: string, periodo: string): Promise<ComprobanteSigaAlmacenado[]>;
  actualizarEstadoRevision(
    id: string,
    estado: string,
    proximaAccion: string | null,
    usuarioId: string,
  ): Promise<ExportacionSigaAlmacenada>;
}

/* ========================================================================== */
/* Liquidaciones                                                              */
/* ========================================================================== */

export interface LiquidacionAlmacenada {
  readonly id: string;
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipo: string;
  readonly archivoEvidenciaId: string | null;
  readonly destinatario: string | null;
  readonly canal: string | null;
  readonly fechaEnvio: Date | null;
  readonly evidenciaEnvioId: string | null;
  readonly responsableId: string | null;
  readonly estado: string;
  readonly respuestaCliente: string | null;
  readonly respondidaEn: Date | null;
  readonly proximaAccion: string | null;
  readonly observaciones: string | null;
}

export interface AltaDeLiquidacion {
  readonly clienteId: string;
  readonly periodo: string;
  readonly tipo: string;
  readonly archivoEvidenciaId: string | null;
  readonly responsableId: string | null;
  readonly observaciones: string | null;
  readonly creadoPorUsuarioId: string;
}

export interface DatosDeEnvio {
  readonly destinatario: string;
  readonly canal: string;
  readonly fechaEnvio: Date;
  readonly evidenciaEnvioId: string | null;
}

export interface RepositorioDeLiquidaciones {
  listar(periodo: string | null, filtro: FiltroDeCartera): Promise<LiquidacionAlmacenada[]>;
  listarPorCliente(
    clienteId: string,
    filtro: FiltroDeCartera,
  ): Promise<LiquidacionAlmacenada[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<LiquidacionAlmacenada | null>;
  registrar(datos: AltaDeLiquidacion): Promise<LiquidacionAlmacenada>;
  marcarEnviada(id: string, envio: DatosDeEnvio, usuarioId: string): Promise<LiquidacionAlmacenada>;
  registrarRespuesta(
    id: string,
    respuesta: string,
    respondidaEn: Date,
    usuarioId: string,
  ): Promise<LiquidacionAlmacenada>;
}

/* ========================================================================== */
/* Alertas                                                                   */
/* ========================================================================== */

export interface AlertaAlmacenada {
  readonly id: string;
  readonly clienteId: string | null;
  readonly periodo: string | null;
  readonly origen: string;
  readonly criticidad: string;
  readonly titulo: string;
  readonly detalle: string;
  readonly entidadRelacionada: string | null;
  readonly entidadRelacionadaId: string | null;
  readonly responsableId: string | null;
  readonly fechaLimite: Date | null;
  readonly estado: string;
  readonly cerradaPorUsuarioId: string | null;
  readonly cerradaEn: Date | null;
  readonly motivoCierre: string | null;
  /** Cuándo la levantó el motor. Opcional para no romper los dobles viejos. */
  readonly creadoEn?: Date;
}

export interface AltaDeAlerta {
  readonly clienteId: string | null;
  readonly periodo: string | null;
  /** Qué regla la levantó: `vencimiento_vencido`, `documentacion_faltante`… */
  readonly origen: string;
  readonly criticidad: string;
  readonly titulo: string;
  readonly detalle: string;
  readonly entidadRelacionada: string | null;
  readonly entidadRelacionadaId: string | null;
  readonly fechaLimite: Date | null;
}

export interface RepositorioDeAlertas {
  /**
   * Vista consolidada de la cartera, ordenada por criticidad y luego por
   * antigüedad. Solo trae `ABIERTA` y `EN_CURSO`: lo que ya se cerró o se
   * descartó no compite por atención en el radar del día a día.
   */
  listar(filtro: FiltroDeCartera): Promise<AlertaAlmacenada[]>;
  buscarPorId(id: string, filtro: FiltroDeCartera): Promise<AlertaAlmacenada | null>;
  /**
   * Alta en lote de lo que detectó el motor.
   *
   * Hasta el 2026-09-10 este método no existía: la tabla `alerta` se podía
   * leer y cerrar, pero NINGUNA línea del sistema podía crear una. La pantalla
   * de Alertas iba a estar vacía para siempre, y nadie lo había notado porque
   * "vacía" se parece mucho a "no hay nada que avisar".
   *
   * Devuelve cuántas entraron de verdad: las que ya estaban abiertas para la
   * misma entidad se saltan, para no volver a avisar de lo mismo cada vez que
   * el motor corre.
   */
  crear(altas: readonly AltaDeAlerta[]): Promise<number>;
  /**
   * Las entidades que ya tuvieron una alerta de ese origen, en CUALQUIER estado.
   *
   * Hace falta para los avisos de hechos consumados (una presentación fuera de
   * término): el índice único de la base solo cubre las ABIERTAS, así que sin
   * esto una alerta cerrada por una persona volvería a levantarse en la corrida
   * siguiente y cerrarla no significaría nada.
   */
  yaRegistradas(origen: string): Promise<ReadonlySet<string>>;
  /**
   * Pone al día el texto, la criticidad y la fecha límite de una alerta que
   * sigue ABIERTA o EN CURSO. Nunca toca una cerrada: esa ya la decidió una
   * persona.
   *
   * Existe porque hasta el 2026-09-23 una alerta se escribía una vez y no se
   * tocaba más: en producción había dos que decían «Vence en 1 día» con nueve
   * días de vencidas, y una «Vence en 8 días», MEDIA, ya vencida.
   */
  actualizar(
    id: string,
    cambios: {
      readonly titulo: string;
      readonly detalle: string;
      readonly criticidad: string;
      readonly fechaLimite: Date | null;
    },
  ): Promise<void>;
  /**
   * Única forma de llegar a `CERRADA`. Exige motivo, usuario y momento: una
   * alerta cerrada sin explicación no se distingue de una que se ignoró.
   */
  cerrar(
    id: string,
    motivoCierre: string,
    usuarioId: string,
    cerradaEn: Date,
  ): Promise<AlertaAlmacenada>;
}

/* ========================================================================== */
/* Reglas impositivas                                                        */
/* ========================================================================== */

export interface ReglaImpositivaAlmacenada {
  readonly id: string;
  readonly nombre: string;
  readonly tasa: string;
  readonly divisorIvaIncluido: number | null;
  readonly vigenteDesde: Date;
  readonly vigenteHasta: Date | null;
  readonly requiereConfirmacionCliente: boolean;
  readonly fuente: string;
}

export interface AltaDeReglaImpositiva {
  readonly nombre: string;
  readonly tasa: string;
  readonly divisorIvaIncluido: number | null;
  readonly vigenteDesde: Date;
  readonly fuente: string;
  readonly creadoPorUsuarioId: string;
}

/**
 * Campos editables sin abrir una vigencia nueva.
 *
 * `tasa`, `divisorIvaIncluido` y `vigenteDesde` no están: son "qué se aplica
 * y desde cuándo", y cambiarlos sobre una fila que ya pudo haberse usado para
 * calcular algo reescribiría el historial en vez de registrar el cambio. Para
 * eso existe `crear`, que cierra la vigente y abre una nueva.
 */
export type CamposEditablesDeReglaImpositiva = {
  nombre?: string | undefined;
  vigenteHasta?: Date | null | undefined;
  requiereConfirmacionCliente?: boolean | undefined;
  fuente?: string | undefined;
};

export interface RepositorioDeReglasImpositivas {
  /** Todas, vigentes e históricas: es lo que permite auditar qué tasa regía cuándo. */
  listar(): Promise<ReglaImpositivaAlmacenada[]>;
  buscarPorId(id: string): Promise<ReglaImpositivaAlmacenada | null>;
  /**
   * Da de alta una regla nueva. Si había una vigente con la misma `tasa`, la
   * cierra (`vigenteHasta` al día anterior al `vigenteDesde` de la nueva) en
   * la misma transacción — nunca quedan dos reglas vigentes para la misma
   * tasa al mismo tiempo.
   */
  crear(datos: AltaDeReglaImpositiva): Promise<ReglaImpositivaAlmacenada>;
  actualizar(
    id: string,
    cambios: CamposEditablesDeReglaImpositiva,
    usuarioId: string,
  ): Promise<ReglaImpositivaAlmacenada>;
}

/* ========================================================================== */
/* Reglas de notificación                                                    */
/* ========================================================================== */

export interface DestinatarioRegla {
  readonly tipo: string;
  readonly valor: string | null;
}

export interface ReglaDeNotificacionAlmacenada {
  readonly id: string;
  readonly nombre: string;
  readonly activa: boolean;
  readonly evento: string;
  readonly diasHabilesDePlazo: number;
  readonly horaDeEnvio: string;
  readonly reintentarCadaDiasHabiles: number;
  readonly maximoRecordatorios: number;
  readonly escalarAPartirDelRecordatorio: number;
  readonly destinatariosIniciales: readonly DestinatarioRegla[];
  readonly destinatariosDeEscalamiento: readonly DestinatarioRegla[];
  /** Vacío alcanza a toda la cartera; con ids, solo a esos clientes. */
  readonly clientesAlcanzados: readonly string[];
  /** Referencia a una plantilla de contenido. Todavía no existe esa tabla. */
  readonly plantillaId: string | null;
}

export interface AltaDeReglaDeNotificacion {
  readonly nombre: string;
  readonly activa: boolean;
  readonly evento: string;
  readonly diasHabilesDePlazo: number;
  readonly horaDeEnvio: string;
  readonly reintentarCadaDiasHabiles: number;
  readonly maximoRecordatorios: number;
  readonly escalarAPartirDelRecordatorio: number;
  readonly destinatariosIniciales: readonly DestinatarioRegla[];
  readonly destinatariosDeEscalamiento: readonly DestinatarioRegla[];
  readonly clientesAlcanzados: readonly string[];
  readonly plantillaId: string | null;
  readonly creadoPorUsuarioId: string;
}

export type CamposEditablesDeReglaDeNotificacion = {
  nombre?: string | undefined;
  activa?: boolean | undefined;
  evento?: string | undefined;
  diasHabilesDePlazo?: number | undefined;
  horaDeEnvio?: string | undefined;
  reintentarCadaDiasHabiles?: number | undefined;
  maximoRecordatorios?: number | undefined;
  escalarAPartirDelRecordatorio?: number | undefined;
  destinatariosIniciales?: readonly DestinatarioRegla[] | undefined;
  destinatariosDeEscalamiento?: readonly DestinatarioRegla[] | undefined;
  clientesAlcanzados?: readonly string[] | undefined;
  plantillaId?: string | null | undefined;
};

export interface RepositorioDeReglasDeNotificacion {
  listar(): Promise<ReglaDeNotificacionAlmacenada[]>;
  buscarPorId(id: string): Promise<ReglaDeNotificacionAlmacenada | null>;
  crear(datos: AltaDeReglaDeNotificacion): Promise<ReglaDeNotificacionAlmacenada>;
  actualizar(
    id: string,
    cambios: CamposEditablesDeReglaDeNotificacion,
    usuarioId: string,
  ): Promise<ReglaDeNotificacionAlmacenada>;
}

/* ========================================================================== */
/* Pedidos del equipo (Seguimiento)                                           */
/* ========================================================================== */

export type EstadoDePedido = 'ABIERTO' | 'EN_CURSO' | 'RESUELTO' | 'CANCELADO';

export interface PedidoAlmacenado {
  readonly id: string;
  readonly solicitanteUsuarioId: string;
  readonly destinatarioUsuarioIds: readonly string[];
  readonly clienteId: string | null;
  /** «Pedir No aplica» (2026-12-02): el vencimiento que se pide marcar. Null en cualquier otro pedido. */
  readonly vencimientoId: string | null;
  readonly asunto: string;
  readonly prioridad: Prioridad;
  readonly estado: EstadoDePedido;
  /** 'AAAA-MM-DD' o null. Solo una marca visual: nunca dispara un envío (REGLA 0-bis). */
  readonly recordarEl: string | null;
  readonly motivoDeCancelacion: string | null;
  readonly derivadoASoporte: boolean;
  readonly derivadoASoporteEn: Date | null;
  /** Quien cargó el pedido en el sistema (puede no ser el solicitante). */
  readonly creadoPorUsuarioId: string;
  /**
   * Dato crudo: `true` si el último mensaje vigente del hilo —sin notas internas ni mensajes
   * reemplazados por una corrección; «último» por `ocurridoEn`, después `creadoEn`, después
   * `id`— tiene como autor al solicitante y lo registró él mismo. No mira el rol del
   * solicitante: la ruta lo apaga si el solicitante es de dirección (un pedido que dirección
   * se carga a sí misma no espera respuesta de nadie).
   */
  readonly esperaRespuesta: boolean;
  readonly creadoEn: Date;
  readonly actualizadoEn: Date;
}

export interface MensajeAlmacenado {
  readonly id: string;
  readonly pedidoId: string;
  readonly autorUsuarioId: string;
  readonly canal: string;
  readonly ocurridoEn: Date;
  readonly texto: string;
  readonly notaInterna: boolean;
  readonly registradoPorUsuarioId: string;
  readonly corregidoPorId: string | null;
  readonly creadoEn: Date;
}

export type DatosDeMensaje = Omit<MensajeAlmacenado, 'id' | 'pedidoId' | 'corregidoPorId' | 'creadoEn'>;

export interface AltaDePedido {
  readonly solicitanteUsuarioId: string;
  readonly destinatarioUsuarioIds: readonly string[];
  readonly clienteId: string | null;
  readonly asunto: string;
  readonly prioridad: Prioridad;
  readonly recordarEl: string | null;
  readonly primerMensaje: { readonly canal: string; readonly ocurridoEn: Date; readonly texto: string };
  readonly registradoPorUsuarioId: string;
  /** Solo en un pedido de «No aplica». */
  readonly vencimientoId?: string | null;
}

export type CambioDePedido = Partial<
  Pick<
    PedidoAlmacenado,
    | 'prioridad'
    | 'estado'
    | 'recordarEl'
    | 'motivoDeCancelacion'
    | 'destinatarioUsuarioIds'
    | 'derivadoASoporte'
    | 'asunto'
    | 'clienteId'
  >
>;

/** `{ todo: true }` = dirección (ve todo); `{ soloDe }` = solo los pedidos de ese solicitante, sin notas internas. */
export type AlcanceDePedidos = { readonly todo: true } | { readonly soloDe: string };

export interface RepositorioDePedidosDelEquipo {
  /** Pedido y primer mensaje en una sola transacción. */
  crear(alta: AltaDePedido): Promise<PedidoAlmacenado>;
  /** Del más nuevo al más viejo. */
  listar(alcance: AlcanceDePedidos, filtro: { estados?: readonly string[] }): Promise<PedidoAlmacenado[]>;
  /** Mensajes del más viejo al más nuevo. Con `soloDe`, null si el pedido es ajeno y sin notas internas. */
  buscar(
    id: string,
    alcance: AlcanceDePedidos,
  ): Promise<{ pedido: PedidoAlmacenado; mensajes: MensajeAlmacenado[] } | null>;
  agregarMensaje(pedidoId: string, datos: DatosDeMensaje): Promise<MensajeAlmacenado>;
  /** Crea el mensaje nuevo y marca el viejo como corregido. 409 `ya_corregido` si ya lo estaba. */
  corregirMensaje(mensajeId: string, datos: DatosDeMensaje): Promise<MensajeAlmacenado>;
  cambiar(id: string, cambio: CambioDePedido, usuarioId: string): Promise<PedidoAlmacenado>;
  listarDerivadosASoporte(): Promise<PedidoAlmacenado[]>;
}
