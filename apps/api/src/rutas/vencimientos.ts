/**
 * Radar de vencimientos societarios, legales y tributarios.
 *
 * Este módulo existe por un hecho concreto: EFFORT pagó una multa de
 * Gs. 6.000.000 por no presentar a tiempo ante Abogacía. La vista principal
 * responde "qué vence, en cuántos días y quién lo tiene", ordenado por urgencia.
 *
 * Los días restantes y el nivel de alerta los calcula `@effort/core` en zona
 * `America/Asuncion`, no la base ni el navegador: un vencimiento que cae
 * "mañana" para un servidor en otro huso puede ser "hoy" en Asunción, y con
 * multas de por medio ese día de diferencia es justamente el problema.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  armarListaDeFaltantes,
  diasRestantes,
  fechaCivilDesdeIso,
  hoyEnParaguay,
  nivelAlertaPorDias,
  type NivelAlerta,
  type VencimientoVencidoFaltante,
} from '@effort/core';
import { fechaIsoSchema, idSchema, nivelRiesgoSchema, periodoSchema, textoCorto, textoLargo, tipoDocumentoSchema } from '@effort/schema';

import { ACCIONES, registrarEvento } from '../bitacora.js';
import { ErrorDeAplicacion, type Dependencias } from '../servidor.js';
import { filtroDeClientes } from '../seguridad/rbac.js';
import type { VencimientoAlmacenado } from '../puertos-dominio.js';
import { generarVencimientosDelPeriodo } from '../servicios/generadorDeVencimientos.js';
import { pedidosDeNoAplicaAbiertos } from './seguimiento.js';
import { autorizar, paramsCliente, paramsId, soloDeClientesActivos } from './comun.js';

const crearVencimientoSchema = z
  .object({
    tipoDocumento: tipoDocumentoSchema,
    descripcion: textoCorto,
    entidad: textoCorto,
    fechaEmision: fechaIsoSchema.nullable().default(null),
    fechaVencimiento: fechaIsoSchema,
    responsableId: idSchema.nullable().default(null),
    riesgo: nivelRiesgoSchema.default('MEDIO'),
    evidenciaId: idSchema.nullable().default(null),
    proximaAccion: textoLargo.nullable().default(null),
  })
  .strict()
  .refine(
    (venc) =>
      venc.fechaEmision === null || venc.fechaEmision <= venc.fechaVencimiento,
    { message: 'La emisión no puede ser posterior al vencimiento.', path: ['fechaEmision'] },
  );

const presentarSchema = z
  .object({
    fechaPresentacion: fechaIsoSchema,
    evidenciaId: idSchema.nullable().default(null),
  })
  .strict();

/**
 * «No aplica»: solo el motivo, y obligatorio. Sacar un vencimiento del radar
 * sin decir por qué es la forma más fácil de perder uno que sí correspondía.
 */
const noAplicaSchema = z
  .object({
    motivo: z.string().trim().min(5, 'Escribí por qué no corresponde.').max(500),
  })
  .strict();

/**
 * Prórroga: la fecha nueva y por qué.
 *
 * El motivo es obligatorio y no tiene valor por defecto a propósito. Una fecha
 * que no sigue la regla del calendario y además no dice por qué es exactamente
 * el número sin explicación que este sistema existe para no tener.
 */
const prorrogarSchema = z
  .object({
    nuevaFecha: fechaIsoSchema,
    motivo: textoCorto,
  })
  .strict();

/**
 * Prórroga por resolución: la misma obligación, para toda la cartera.
 *
 * `modo` no tiene valor por defecto, igual que el importador de comprobantes:
 * una escritura que toca 145 filas de una vez no puede dispararse porque
 * alguien omitió un campo. Sin modo es un 400, no un "simulá por las dudas".
 */
const prorrogarLoteSchema = z
  .object({
    descripcion: z.string().trim().min(1).max(400),
    nuevaFecha: fechaIsoSchema,
    // Opcional solo para simular: preguntar "a cuántos alcanzaría" no exige
    // haber decidido todavía la resolución. Aplicar, sí.
    motivo: textoCorto.nullable().default(null),
    modo: z.enum(['simulacion', 'real']),
  })
  .strict()
  .refine((cuerpo) => cuerpo.modo !== 'real' || Boolean(cuerpo.motivo?.trim()), {
    message: 'Una prórroga sin la resolución que la dispone es una fecha sin explicación.',
    path: ['motivo'],
  });

/** Vencimiento con los días restantes y el nivel de alerta ya calculados. */
interface VencimientoConAlerta {
  readonly vencimiento: VencimientoAlmacenado;
  readonly diasRestantes: number;
  readonly nivelAlerta: NivelAlerta;
}

/**
 * Agrega días restantes y nivel de alerta.
 *
 * Se calcula acá y no en la interfaz para que el navegador del usuario, que
 * puede estar en cualquier huso, no cambie el resultado. La API es la única
 * que decide cuántos días faltan.
 */
function conAlerta(
  vencimiento: VencimientoAlmacenado,
  ahora: Date,
): VencimientoConAlerta {
  const fecha = fechaCivilDesdeIso(vencimiento.fechaVencimiento.toISOString().slice(0, 10));
  const dias = diasRestantes(fecha, ahora);

  return { vencimiento, diasRestantes: dias, nivelAlerta: nivelAlertaPorDias(dias) };
}

function aSalida(item: VencimientoConAlerta) {
  return {
    ...item.vencimiento,
    fechaEmision: item.vencimiento.fechaEmision?.toISOString().slice(0, 10) ?? null,
    fechaVencimiento: item.vencimiento.fechaVencimiento.toISOString().slice(0, 10),
    fechaPresentacion: item.vencimiento.fechaPresentacion?.toISOString().slice(0, 10) ?? null,
    fechaVencimientoOriginal:
      item.vencimiento.fechaVencimientoOriginal?.toISOString().slice(0, 10) ?? null,
    diasRestantes: item.diasRestantes,
    nivelAlerta: item.nivelAlerta,
  };
}

export async function registrarRutasDeVencimientos(
  app: FastifyInstance,
  deps: Dependencias,
): Promise<void> {
  /**
   * El radar completo de la cartera.
   *
   * Devuelve además un resumen por nivel, que es lo que alimenta los
   * indicadores de la pantalla: cuántos vencidos, cuántos críticos, cuántos
   * altos. Se calcula acá para que la interfaz no tenga que contar nada.
   */
  app.get('/api/v1/vencimientos', async (peticion) => {
    const sujeto = autorizar(peticion, 'vencimiento', 'ver');
    const ahora = deps.ahora();

    const filtro = filtroDeClientes(sujeto);
    const [todas, clientes, pedidosDeNoAplica] = await Promise.all([
      deps.vencimientos.listar(filtro),
      deps.clientes.listar(filtro),
      pedidosDeNoAplicaAbiertos(deps),
    ]);
    const filas = soloDeClientesActivos(todas, clientes);
    const conAlertas = filas.map((fila) => conAlerta(fila, ahora));

    const resumen: Record<NivelAlerta, number> = {
      VENCIDO: 0, CRITICA: 0, ALTA: 0, MEDIA: 0, INFORMATIVA: 0, SIN_ALERTA: 0,
    };
    for (const item of conAlertas) {
      resumen[item.nivelAlerta] += 1;
    }

    return {
      hoy: hoyEnParaguay(ahora),
      resumen,
      vencimientos: conAlertas.map((item) => ({
        ...aSalida(item),
        // «Pedir No aplica» (2026-12-02): quién lo pidió, mientras dirección no lo resuelve.
        pedidoDeNoAplica: pedidosDeNoAplica.get(item.vencimiento.id) ?? null,
      })),
    };
  });

  /**
   * Lista de lo que falta subir al OneDrive, por cliente y período (tarea 152).
   *
   * Pedido de Daniel: *"¿cómo se supone que uno puede controlar qué está y
   * qué no está cargado?"*. No es una alerta nueva — las alertas ya avisan
   * vencimiento por vencimiento (tarea 151) — es la vista consolidada para
   * pasarle al equipo como lista de lo que tiene que subir.
   *
   * Reusa el radar (`listar`, que ya excluye lo presentado) filtrado a
   * `nivelAlerta = 'VENCIDO'`, y le suma el estado de la planilla RG 90 del
   * mismo período. El libro RG 90 es opcional (como el resto de lo que
   * depende de OneDrive): sin él, todo período con IVA queda `SIN_LIQUIDACION`
   * en vez de romper la pantalla.
   */
  app.get('/api/v1/vencimientos/faltantes', async (peticion) => {
    const sujeto = autorizar(peticion, 'vencimiento', 'ver');
    const ahora = deps.ahora();
    const filtro = filtroDeClientes(sujeto);

    const [todas, clientes, liquidaciones] = await Promise.all([
      deps.vencimientos.listar(filtro),
      deps.clientes.listar(filtro),
      deps.libroRg90?.comprobantesPorClientePeriodo(filtro) ?? Promise.resolve([]),
    ]);
    const filas = soloDeClientesActivos(todas, clientes);

    const nombrePorCliente = new Map(clientes.map((c) => [c.id, c.nombre]));

    const vencidos: VencimientoVencidoFaltante[] = filas
      .map((fila) => conAlerta(fila, ahora))
      .filter((item) => item.nivelAlerta === 'VENCIDO' && item.vencimiento.periodo !== null)
      .map((item) => ({
        id: item.vencimiento.id,
        clienteId: item.vencimiento.clienteId,
        clienteNombre: nombrePorCliente.get(item.vencimiento.clienteId) ?? item.vencimiento.clienteId,
        periodo: item.vencimiento.periodo as string,
        tipoDocumento: item.vencimiento.tipoDocumento,
        descripcion: item.vencimiento.descripcion,
        fechaVencimiento: item.vencimiento.fechaVencimiento.toISOString().slice(0, 10),
        diasDeAtraso: -item.diasRestantes,
      }));

    return { faltantes: armarListaDeFaltantes(vencidos, liquidaciones) };
  });

  /**
   * Lo ya presentado, con los días de atraso de cada presentación.
   *
   * Daniel, 2026-09-15: *"no hace falta que pongas que tiene multa, sino
   * solamente los días de atraso"*. Por eso el dato es un número de días y
   * nada más: cero es "a tiempo"; la interpretación la hace EFFORT.
   *
   * Los días se cuentan en fechas civiles (las dos columnas son `DATE`), así
   * que no hay huso horario que pueda correr la cuenta un día.
   */
  app.get('/api/v1/vencimientos/presentados', async (peticion) => {
    const sujeto = autorizar(peticion, 'vencimiento', 'ver');
    const filtro = filtroDeClientes(sujeto);
    // Las tres consultas salen juntas. Antes la de fechas aproximadas esperaba a
    // la lista para preguntar solo por sus evidencias: un viaje más a la base, en
    // fila (~130 ms desde producción), para ahorrar unas pocas filas.
    const [todas, clientes, aproximadas] = await Promise.all([
      deps.vencimientos.listarPresentados(filtro),
      deps.clientes.listar(filtro),
      deps.declaraciones?.evidenciasConFechaAproximada() ?? new Set<string>(),
    ]);
    const filas = soloDeClientesActivos(todas, clientes);

    return {
      presentados: filas.map((v) => {
        const presentado = v.fechaPresentacion;
        const atraso = presentado
          ? Math.round((presentado.getTime() - v.fechaVencimiento.getTime()) / 86_400_000)
          : 0;
        return {
          id: v.id,
          clienteId: v.clienteId,
          descripcion: v.descripcion,
          entidad: v.entidad,
          fechaVencimiento: v.fechaVencimiento.toISOString().slice(0, 10),
          fechaPresentacion: presentado?.toISOString().slice(0, 10) ?? null,
          // Sin esto, una fecha prorrogada se ve como un error de carga: no
          // sigue el calendario y nada dice por qué.
          fechaVencimientoOriginal: v.fechaVencimientoOriginal?.toISOString().slice(0, 10) ?? null,
          motivoProrroga: v.motivoProrroga,
          evidenciaId: v.evidenciaId,
          diasDeAtraso: Math.max(0, atraso),
          // La prueba es un aviso de Marangatú impreso: la fecha es la de
          // impresión, así que los días de atraso son un máximo.
          fechaAproximada: v.evidenciaId !== null && aproximadas.has(v.evidenciaId),
        };
      }),
    };
  });

  /**
   * Genera los vencimientos del período a partir del calendario tributario.
   *
   * Se puede repetir sin miedo: lo que ya existe no se duplica ni se pisa (ver
   * `registrarGenerados`). Devuelve además qué NO se generó y por qué — una
   * generación que "salió bien" pero dejó un cliente afuera en silencio es
   * exactamente el tipo de falla que este sistema existe para evitar.
   */
  app.post('/api/v1/vencimientos/generar', async (peticion) => {
    const sujeto = autorizar(peticion, 'vencimiento', 'crear');
    const { periodo } = z
      .object({ periodo: periodoSchema })
      .strict()
      .parse(peticion.body);

    const resumen = await generarVencimientosDelPeriodo(
      { clientes: deps.clientes, obligaciones: deps.obligaciones, vencimientos: deps.vencimientos },
      periodo,
      sujeto.usuarioId,
    );

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.VENCIMIENTOS_GENERADOS,
      entidad: 'vencimiento',
      entidadId: null,
      clienteId: null,
      datosDespues: {
        periodo,
        creados: resumen.creados,
        yaExistian: resumen.yaExistian,
        omitidos: resumen.omitidos.length,
      },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return resumen;
  });

  app.get('/api/v1/clientes/:clienteId/vencimientos', async (peticion) => {
    const { clienteId } = paramsCliente.parse(peticion.params);
    const sujeto = autorizar(peticion, 'vencimiento', 'ver', clienteId);
    const ahora = deps.ahora();

    const filas = await deps.vencimientos.listarPorCliente(clienteId, filtroDeClientes(sujeto));

    return { vencimientos: filas.map((fila) => aSalida(conAlerta(fila, ahora))) };
  });

  app.post('/api/v1/clientes/:clienteId/vencimientos', async (peticion, respuesta) => {
    const { clienteId } = paramsCliente.parse(peticion.params);
    const sujeto = autorizar(peticion, 'vencimiento', 'crear', clienteId);
    const cuerpo = crearVencimientoSchema.parse(peticion.body);

    const vencimiento = await deps.vencimientos.registrar({
      clienteId,
      tipoDocumento: cuerpo.tipoDocumento,
      descripcion: cuerpo.descripcion,
      entidad: cuerpo.entidad,
      fechaEmision: cuerpo.fechaEmision === null ? null : new Date(cuerpo.fechaEmision),
      fechaVencimiento: new Date(cuerpo.fechaVencimiento),
      responsableId: cuerpo.responsableId,
      riesgo: cuerpo.riesgo,
      evidenciaId: cuerpo.evidenciaId,
      proximaAccion: cuerpo.proximaAccion,
      creadoPorUsuarioId: sujeto.usuarioId,
    });

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.VENCIMIENTO_REGISTRADO,
      entidad: 'vencimiento',
      entidadId: vencimiento.id,
      clienteId,
      datosDespues: {
        descripcion: vencimiento.descripcion,
        entidad: vencimiento.entidad,
        fechaVencimiento: cuerpo.fechaVencimiento,
      },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return respuesta.code(201).send({ vencimiento: aSalida(conAlerta(vencimiento, deps.ahora())) });
  });

  /**
   * Marca una obligación como presentada.
   *
   * Es la acción que cierra el ciclo del radar. Queda en la bitácora con quién
   * la presentó y cuándo: si alguna vez hay una discusión sobre si una
   * presentación se hizo o no, esa entrada es la respuesta.
   */
  app.post('/api/v1/vencimientos/:id/presentar', async (peticion) => {
    const { id } = paramsId.parse(peticion.params);
    const sujeto = autorizar(peticion, 'vencimiento', 'editar');
    const cuerpo = presentarSchema.parse(peticion.body);

    const previo = await deps.vencimientos.buscarPorId(id, filtroDeClientes(sujeto));
    if (!previo) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }

    if (previo.estado === 'PRESENTADO') {
      throw new ErrorDeAplicacion(
        409,
        'Esta obligación ya figura como presentada.',
        'ya_presentado',
      );
    }

    const vencimiento = await deps.vencimientos.marcarPresentado(
      id,
      new Date(cuerpo.fechaPresentacion),
      cuerpo.evidenciaId,
      sujeto.usuarioId,
    );

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.VENCIMIENTO_PRESENTADO,
      entidad: 'vencimiento',
      entidadId: id,
      clienteId: previo.clienteId,
      datosAntes: { estado: previo.estado },
      datosDespues: {
        estado: 'PRESENTADO',
        fechaPresentacion: cuerpo.fechaPresentacion,
        evidenciaId: cuerpo.evidenciaId,
      },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return { vencimiento: aSalida(conAlerta(vencimiento, deps.ahora())) };
  });

  /**
   * Marca que una obligación NO le corresponde a ese cliente en ese período.
   *
   * Daniel, 2026-11-12, al cargar los anticipos de IRE: la planilla de EFFORT
   * avisa que el anticipo «depende de la liquidación del IRE para quedar o no
   * obligado a pagar». Sin esto, la única salida era «Presentar» algo que nunca
   * se presentó, o dejarlo vencido para siempre — las dos cosas son mentira.
   *
   * No es «presentado»: no hay fecha ni evidencia. Sale del radar y de las
   * alertas (que ya ignoraban `NO_APLICA`), y el motivo —obligatorio— queda en
   * la bitácora del cliente. Solo dirección (regla 12: `vencimiento.editar`).
   */
  app.post('/api/v1/vencimientos/:id/no-aplica', async (peticion) => {
    const { id } = paramsId.parse(peticion.params);
    const sujeto = autorizar(peticion, 'vencimiento', 'editar');
    const cuerpo = noAplicaSchema.parse(peticion.body);

    const previo = await deps.vencimientos.buscarPorId(id, filtroDeClientes(sujeto));
    if (!previo) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }
    if (previo.estado === 'PRESENTADO') {
      throw new ErrorDeAplicacion(409, 'Esta obligación ya figura como presentada.', 'ya_presentado');
    }
    if (previo.estado === 'NO_APLICA') {
      throw new ErrorDeAplicacion(409, 'Esta obligación ya figura como «No aplica».', 'ya_no_aplica');
    }

    const vencimiento = await deps.vencimientos.marcarNoAplica(id, sujeto.usuarioId);

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.VENCIMIENTO_NO_APLICA,
      entidad: 'vencimiento',
      entidadId: id,
      clienteId: previo.clienteId,
      datosAntes: { estado: previo.estado },
      datosDespues: {
        estado: 'NO_APLICA',
        motivo: cuerpo.motivo,
        descripcion: previo.descripcion,
        fechaVencimiento: previo.fechaVencimiento.toISOString().slice(0, 10),
      },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return { vencimiento: aSalida(conAlerta(vencimiento, deps.ahora())) };
  });

  /**
   * Corre la fecha de vencimiento por una resolución de prórroga.
   *
   * Lo carga una persona a mano, con el motivo, y queda en la bitácora con la
   * fecha que tenía antes: una prórroga es una decisión de la autoridad que
   * alguien verificó, no algo que el sistema pueda deducir solo.
   */
  /**
   * Corre el plazo de una obligación entera por una resolución.
   *
   * Daniel, 2026-09-22: *"ahora son solo 5 clientes, pero cuando acepten serán
   * más de 140 adicionales y no quiero estar perdiendo minutos con cada uno"*.
   * Una resolución de la DNIT alcanza a todos los contribuyentes de un
   * régimen, así que la unidad de trabajo es la obligación, no la fila.
   *
   * Tres garantías, todas con prueba: la simulación no escribe nada; cada
   * vencimiento conserva la fecha que SU calendario le fijaba (no una común);
   * y repetirlo no vuelve a escribir, porque los que ya están en la fecha
   * nueva se saltan. Esto último es lo que lo hace seguro de reintentar.
   */
  app.post('/api/v1/vencimientos/prorrogar-lote', async (peticion) => {
    const sujeto = autorizar(peticion, 'vencimiento', 'editar');
    const cuerpo = prorrogarLoteSchema.parse(peticion.body);

    const candidatos = await deps.vencimientos.listarPorDescripcion(
      cuerpo.descripcion,
      filtroDeClientes(sujeto),
    );
    const porCorrer = candidatos.filter(
      (venc) => venc.fechaVencimiento.toISOString().slice(0, 10) !== cuerpo.nuevaFecha,
    );

    const alcanzados = candidatos.map((venc) => ({
      id: venc.id,
      clienteId: venc.clienteId,
      descripcion: venc.descripcion,
      estado: venc.estado,
      fechaVencimiento: venc.fechaVencimiento.toISOString().slice(0, 10),
      fechaVencimientoOriginal: venc.fechaVencimientoOriginal?.toISOString().slice(0, 10) ?? null,
    }));
    const resumen = {
      modo: cuerpo.modo,
      nuevaFecha: cuerpo.nuevaFecha,
      motivo: cuerpo.motivo,
      alcanzados,
      yaEstaban: candidatos.length - porCorrer.length,
    };

    if (cuerpo.modo === 'simulacion') {
      return { ...resumen, aplicados: 0 };
    }

    for (const venc of porCorrer) {
      const anterior = venc.fechaVencimiento.toISOString().slice(0, 10);
      await deps.vencimientos.prorrogar(
        venc.id,
        new Date(`${cuerpo.nuevaFecha}T00:00:00.000Z`),
        cuerpo.motivo ?? '',
        sujeto.usuarioId,
      );

      // Una entrada por vencimiento, no una del lote: dentro de seis meses la
      // pregunta va a ser "por qué ESTA fila no sigue el calendario".
      await registrarEvento(deps.bitacora, peticion.log, {
        usuarioId: sujeto.usuarioId,
        accion: ACCIONES.VENCIMIENTO_PRORROGADO,
        entidad: 'vencimiento',
        entidadId: venc.id,
        clienteId: venc.clienteId,
        datosAntes: { fechaVencimiento: anterior },
        datosDespues: { fechaVencimiento: cuerpo.nuevaFecha, motivo: cuerpo.motivo, enLote: true },
        ip: peticion.ip,
        agenteUsuario: peticion.headers['user-agent'] ?? null,
        peticionId: String(peticion.id),
      });
    }

    return { ...resumen, aplicados: porCorrer.length };
  });

  app.post('/api/v1/vencimientos/:id/prorrogar', async (peticion) => {
    const { id } = paramsId.parse(peticion.params);
    const sujeto = autorizar(peticion, 'vencimiento', 'editar');
    const cuerpo = prorrogarSchema.parse(peticion.body);

    const previo = await deps.vencimientos.buscarPorId(id, filtroDeClientes(sujeto));
    if (!previo) {
      throw new ErrorDeAplicacion(404, 'Recurso inexistente.', 'no_encontrado');
    }

    const anterior = previo.fechaVencimiento.toISOString().slice(0, 10);
    if (cuerpo.nuevaFecha === anterior) {
      throw new ErrorDeAplicacion(
        400,
        'La fecha nueva es la misma que la actual.',
        'sin_cambio',
      );
    }

    const vencimiento = await deps.vencimientos.prorrogar(
      id,
      new Date(`${cuerpo.nuevaFecha}T00:00:00.000Z`),
      cuerpo.motivo,
      sujeto.usuarioId,
    );

    await registrarEvento(deps.bitacora, peticion.log, {
      usuarioId: sujeto.usuarioId,
      accion: ACCIONES.VENCIMIENTO_PRORROGADO,
      entidad: 'vencimiento',
      entidadId: id,
      clienteId: previo.clienteId,
      datosAntes: { fechaVencimiento: anterior },
      datosDespues: { fechaVencimiento: cuerpo.nuevaFecha, motivo: cuerpo.motivo },
      ip: peticion.ip,
      agenteUsuario: peticion.headers['user-agent'] ?? null,
      peticionId: String(peticion.id),
    });

    return { vencimiento: aSalida(conAlerta(vencimiento, deps.ahora())) };
  });
}
