/**
 * Repositorio de los pedidos del equipo (Seguimiento) contra Prisma.
 *
 * No tiene método de borrado, y no es un olvido (REGLA 0): un pedido se resuelve
 * o se cancela con motivo, y un mensaje se corrige con otro mensaje. La base
 * además rechaza DELETE y cualquier UPDATE de un mensaje salvo marcar
 * `corregido_por_id`.
 *
 * El alcance se aplica ACÁ y no en la ruta: con `soloDe`, el filtro por
 * solicitante y la exclusión de notas internas no dependen de que cada ruta
 * se acuerde de hacerlos.
 */

import { Prisma } from '@prisma/client';

import type {
  AltaDePedido,
  AlcanceDePedidos,
  CambioDePedido,
  DatosDeMensaje,
  MensajeAlmacenado,
  PedidoAlmacenado,
  RepositorioDePedidosDelEquipo,
} from '../puertos-dominio.js';
import { ErrorDeAplicacion } from '../servidor.js';
import type { PrismaClient } from './prisma.js';

const CAMPOS_DE_MENSAJE = {
  id: true,
  pedidoId: true,
  autorUsuarioId: true,
  canal: true,
  ocurridoEn: true,
  texto: true,
  notaInterna: true,
  registradoPorUsuarioId: true,
  corregidoPorId: true,
  creadoEn: true,
} as const;

type FilaDePedido = Prisma.PedidoDelEquipoGetPayload<Record<string, never>>;

/** `@db.Date` llega como un `Date` a medianoche UTC: el texto del día es esa fecha, sin husos. */
function diaATexto(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

function textoADia(texto: string | null): Date | null {
  return texto ? new Date(`${texto}T00:00:00.000Z`) : null;
}

/** Autor y registrador del último mensaje vigente (ver `CON_ULTIMO_MENSAJE_PUBLICO`), si lo hay. */
interface UltimoMensajePublico {
  readonly autorUsuarioId: string;
  readonly registradoPorUsuarioId: string;
}

/**
 * Trae solo el último mensaje vigente: ni las notas internas ni los mensajes reemplazados por
 * una corrección (`corregidoPorId` no nulo) prenden o apagan «espera respuesta». «Último» es
 * en el orden en que se muestra el hilo: el de `ocurridoEn` más reciente; si empatan, el de
 * `creadoEn` más reciente; si también, el de mayor `id`. Es el mismo criterio en `buscar` y en
 * el doble de pruebas.
 */
const CON_ULTIMO_MENSAJE_PUBLICO = {
  mensajes: {
    where: { notaInterna: false, corregidoPorId: null },
    orderBy: [{ ocurridoEn: 'desc' }, { creadoEn: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { autorUsuarioId: true, registradoPorUsuarioId: true },
  },
} satisfies Prisma.PedidoDelEquipoInclude;

type FilaConUltimo = FilaDePedido & { mensajes: UltimoMensajePublico[] };

function aPedidoConUltimo(fila: FilaConUltimo): PedidoAlmacenado {
  const { mensajes, ...pedido } = fila;
  return aPedido(pedido, mensajes[0]);
}

function aPedido(fila: FilaDePedido, ultimo: UltimoMensajePublico | undefined): PedidoAlmacenado {
  return {
    id: fila.id,
    solicitanteUsuarioId: fila.solicitanteUsuarioId,
    destinatarioUsuarioIds: fila.destinatarioUsuarioIds,
    clienteId: fila.clienteId,
    vencimientoId: fila.vencimientoId,
    asunto: fila.asunto,
    prioridad: fila.prioridad,
    estado: fila.estado,
    recordarEl: diaATexto(fila.recordarEl),
    motivoDeCancelacion: fila.motivoDeCancelacion,
    derivadoASoporte: fila.derivadoASoporte,
    derivadoASoporteEn: fila.derivadoASoporteEn,
    creadoPorUsuarioId: fila.creadoPorUsuarioId,
    esperaRespuesta:
      ultimo !== undefined &&
      ultimo.autorUsuarioId === fila.solicitanteUsuarioId &&
      ultimo.registradoPorUsuarioId === fila.solicitanteUsuarioId,
    creadoEn: fila.creadoEn,
    actualizadoEn: fila.actualizadoEn,
  };
}

/** `true` si `a` va después de `b` en el hilo: por `ocurridoEn`, después `creadoEn`, después `id`. */
function vaDespues(
  a: { ocurridoEn: Date; creadoEn: Date; id: string },
  b: { ocurridoEn: Date; creadoEn: Date; id: string },
): boolean {
  if (a.ocurridoEn.getTime() !== b.ocurridoEn.getTime()) return a.ocurridoEn > b.ocurridoEn;
  if (a.creadoEn.getTime() !== b.creadoEn.getTime()) return a.creadoEn > b.creadoEn;
  return a.id > b.id;
}

function datosDeMensaje(pedidoId: string, datos: DatosDeMensaje) {
  return {
    pedidoId,
    autorUsuarioId: datos.autorUsuarioId,
    canal: datos.canal as never,
    ocurridoEn: datos.ocurridoEn,
    texto: datos.texto,
    notaInterna: datos.notaInterna,
    registradoPorUsuarioId: datos.registradoPorUsuarioId,
  };
}

export class PedidosDelEquipoPrisma implements RepositorioDePedidosDelEquipo {
  constructor(private readonly prisma: PrismaClient) {}

  async crear(alta: AltaDePedido): Promise<PedidoAlmacenado> {
    const fila = await this.prisma.$transaction(async (tx) =>
      tx.pedidoDelEquipo.create({
        data: {
          solicitanteUsuarioId: alta.solicitanteUsuarioId,
          destinatarioUsuarioIds: [...alta.destinatarioUsuarioIds],
          clienteId: alta.clienteId,
          vencimientoId: alta.vencimientoId ?? null,
          asunto: alta.asunto,
          prioridad: alta.prioridad,
          recordarEl: textoADia(alta.recordarEl),
          creadoPorUsuarioId: alta.registradoPorUsuarioId,
          mensajes: {
            create: {
              autorUsuarioId: alta.solicitanteUsuarioId,
              canal: alta.primerMensaje.canal as never,
              ocurridoEn: alta.primerMensaje.ocurridoEn,
              texto: alta.primerMensaje.texto,
              registradoPorUsuarioId: alta.registradoPorUsuarioId,
            },
          },
        },
        include: CON_ULTIMO_MENSAJE_PUBLICO,
      }),
    );
    return aPedidoConUltimo(fila);
  }

  async listar(
    alcance: AlcanceDePedidos,
    filtro: { estados?: readonly string[] },
  ): Promise<PedidoAlmacenado[]> {
    const filas = await this.prisma.pedidoDelEquipo.findMany({
      where: {
        ...('soloDe' in alcance ? { solicitanteUsuarioId: alcance.soloDe } : {}),
        ...(filtro.estados && filtro.estados.length > 0
          ? { estado: { in: [...filtro.estados] as never[] } }
          : {}),
      },
      include: CON_ULTIMO_MENSAJE_PUBLICO,
      orderBy: { creadoEn: 'desc' },
    });
    return filas.map(aPedidoConUltimo);
  }

  async buscar(
    id: string,
    alcance: AlcanceDePedidos,
  ): Promise<{ pedido: PedidoAlmacenado; mensajes: MensajeAlmacenado[] } | null> {
    const soloDe = 'soloDe' in alcance;
    const fila = await this.prisma.pedidoDelEquipo.findFirst({
      where: { id, ...(soloDe ? { solicitanteUsuarioId: alcance.soloDe } : {}) },
      include: {
        mensajes: {
          where: soloDe ? { notaInterna: false } : {},
          select: CAMPOS_DE_MENSAJE,
          orderBy: [{ ocurridoEn: 'asc' }, { creadoEn: 'asc' }],
        },
      },
    });
    if (!fila) return null;
    const { mensajes, ...pedido } = fila;
    // Se calcula de la lista ya traída, con el mismo criterio que el include de las demás
    // consultas: sin notas internas ni mensajes reemplazados, y el último por `ocurridoEn`,
    // después `creadoEn`, después `id` (el orden en que se muestra el hilo).
    const ultimo = mensajes
      .filter((m) => !m.notaInterna && m.corregidoPorId === null)
      .reduce<(typeof mensajes)[number] | undefined>(
        (masNuevo, m) => (!masNuevo || vaDespues(m, masNuevo) ? m : masNuevo),
        undefined,
      );
    return { pedido: aPedido(pedido, ultimo), mensajes };
  }

  async agregarMensaje(pedidoId: string, datos: DatosDeMensaje): Promise<MensajeAlmacenado> {
    return this.prisma.mensajeDePedido.create({
      data: datosDeMensaje(pedidoId, datos),
      select: CAMPOS_DE_MENSAJE,
    });
  }

  async corregirMensaje(mensajeId: string, datos: DatosDeMensaje): Promise<MensajeAlmacenado> {
    return this.prisma.$transaction(async (tx) => {
      // Se bloquea la fila del mensaje antes de leerla: dos correcciones
      // simultáneas se turnan, y la segunda ve `corregido_por_id` ya marcado y
      // responde 409. Sin el bloqueo, las dos pasarían la lectura y la segunda
      // recién chocaría con el disparador de la base (que rechaza el segundo
      // UPDATE con un error genérico de permisos, no con un 409).
      await tx.$queryRaw`SELECT id FROM mensaje_de_pedido WHERE id = ${mensajeId}::uuid FOR UPDATE`;
      const viejo = await tx.mensajeDePedido.findUnique({
        where: { id: mensajeId },
        select: { id: true, pedidoId: true, corregidoPorId: true },
      });
      if (!viejo) throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
      if (viejo.corregidoPorId) throw yaCorregido();

      const nuevo = await tx.mensajeDePedido.create({
        data: datosDeMensaje(viejo.pedidoId, datos),
        select: CAMPOS_DE_MENSAJE,
      });
      // La única columna que la base deja tocar, y solo de NULL a un valor.
      await tx.mensajeDePedido.update({
        where: { id: viejo.id },
        data: { corregidoPorId: nuevo.id },
        select: { id: true },
      });
      return nuevo;
    });
  }

  async cambiar(id: string, cambio: CambioDePedido, usuarioId: string): Promise<PedidoAlmacenado> {
    return this.prisma.$transaction(async (tx) => {
      const actual = await tx.pedidoDelEquipo.findUnique({
        where: { id },
        select: { derivadoASoporte: true },
      });
      if (!actual) throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');

      const data: Prisma.PedidoDelEquipoUncheckedUpdateInput = { actualizadoPorUsuarioId: usuarioId };
      if (cambio.prioridad !== undefined) data.prioridad = cambio.prioridad;
      if (cambio.estado !== undefined) data.estado = cambio.estado;
      if (cambio.recordarEl !== undefined) data.recordarEl = textoADia(cambio.recordarEl);
      if (cambio.motivoDeCancelacion !== undefined) {
        data.motivoDeCancelacion = cambio.motivoDeCancelacion;
      }
      if (cambio.destinatarioUsuarioIds !== undefined) {
        data.destinatarioUsuarioIds = [...cambio.destinatarioUsuarioIds];
      }
      if (cambio.asunto !== undefined) data.asunto = cambio.asunto;
      if (cambio.clienteId !== undefined) data.clienteId = cambio.clienteId;
      if (cambio.derivadoASoporte !== undefined) {
        data.derivadoASoporte = cambio.derivadoASoporte;
        // La fecha es la de la derivación: si ya estaba derivado no se pisa.
        if (cambio.derivadoASoporte && !actual.derivadoASoporte) {
          data.derivadoASoporteEn = new Date();
        }
      }

      return aPedidoConUltimo(
        await tx.pedidoDelEquipo.update({ where: { id }, data, include: CON_ULTIMO_MENSAJE_PUBLICO }),
      );
    });
  }

  async listarDerivadosASoporte(): Promise<PedidoAlmacenado[]> {
    const filas = await this.prisma.pedidoDelEquipo.findMany({
      where: { derivadoASoporte: true },
      include: CON_ULTIMO_MENSAJE_PUBLICO,
      orderBy: { derivadoASoporteEn: 'desc' },
    });
    return filas.map(aPedidoConUltimo);
  }
}

function yaCorregido(): ErrorDeAplicacion {
  return new ErrorDeAplicacion(409, 'Ese mensaje ya fue corregido.', 'ya_corregido');
}
