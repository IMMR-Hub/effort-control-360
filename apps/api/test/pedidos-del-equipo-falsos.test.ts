/**
 * Doble `PedidosDelEquipoFalsos`: las pruebas de rutas dependen de él, así que
 * `creadoPorUsuarioId` y `esperaRespuesta` se fijan acá con los mismos casos que
 * el repositorio real prueba contra PostgreSQL. Criterio de «último mensaje»: el
 * orden del hilo (`ocurridoEn`, después `creadoEn`, después `id`), sin notas
 * internas ni mensajes reemplazados por una corrección.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import type { DatosDeMensaje } from '../src/puertos-dominio.js';
import { PedidosDelEquipoFalsos } from './dobles.js';

const ANA = '00000000-0000-4000-8000-0000000000a1';
const LAURA = '00000000-0000-4000-8000-0000000000d3';
const TODO = { todo: true } as const;

let doble: PedidosDelEquipoFalsos;

beforeEach(() => {
  doble = new PedidosDelEquipoFalsos();
});

function crear(registradoPorUsuarioId: string) {
  return doble.crear({
    solicitanteUsuarioId: ANA,
    destinatarioUsuarioIds: [LAURA],
    clienteId: null,
    asunto: 'Consulta',
    prioridad: 'ALTA',
    recordarEl: null,
    primerMensaje: { canal: 'PRESENCIAL', ocurridoEn: new Date('2026-11-27T12:00:00Z'), texto: 'Hola' },
    registradoPorUsuarioId,
  });
}

function mensaje(autor: string, notaInterna: boolean, ocurridoEn = '2026-11-27T13:00:00Z'): DatosDeMensaje {
  return {
    autorUsuarioId: autor,
    canal: 'MENSAJE',
    ocurridoEn: new Date(ocurridoEn),
    texto: 'Texto',
    notaInterna,
    registradoPorUsuarioId: autor,
  };
}

describe('PedidosDelEquipoFalsos: creadoPorUsuarioId y esperaRespuesta', () => {
  it('un pedido que escribió el propio solicitante espera respuesta', async () => {
    const pedido = await crear(ANA);
    expect(pedido.creadoPorUsuarioId).toBe(ANA);
    expect(pedido.esperaRespuesta).toBe(true);
    expect((await doble.listar(TODO, {}))[0]?.esperaRespuesta).toBe(true);
    expect((await doble.buscar(pedido.id, TODO))?.pedido.esperaRespuesta).toBe(true);
  });

  it('cargado por dirección en nombre de otro no espera respuesta', async () => {
    const pedido = await crear(LAURA);
    expect(pedido.creadoPorUsuarioId).toBe(LAURA);
    expect(pedido.esperaRespuesta).toBe(false);
    expect((await doble.listar(TODO, {}))[0]?.esperaRespuesta).toBe(false);
    expect((await doble.buscar(pedido.id, TODO))?.pedido.esperaRespuesta).toBe(false);
  });

  it('una respuesta de dirección lo apaga, la del colaborador lo prende y una nota interna no cambia nada', async () => {
    const pedido = await crear(ANA);
    const espera = async () => (await doble.buscar(pedido.id, TODO))!.pedido.esperaRespuesta;

    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(LAURA, false));
    expect(await espera()).toBe(false);

    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(ANA, false));
    expect(await espera()).toBe(true);

    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(LAURA, true));
    expect(await espera()).toBe(true);
  });

  it('dirección corrige una respuesta vieja después de que el colaborador escribió: sigue esperando respuesta', async () => {
    const pedido = await crear(ANA);
    const espera = async () => (await doble.buscar(pedido.id, TODO))!.pedido.esperaRespuesta;

    await new Promise((r) => setTimeout(r, 5));
    const respuesta = await doble.agregarMensaje(pedido.id, mensaje(LAURA, false, '2026-11-27T13:00:00Z'));
    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(ANA, false, '2026-11-27T14:00:00Z'));
    expect(await espera()).toBe(true);

    // La corrección es el mensaje creado más tarde, pero conserva la hora de la respuesta vieja:
    // en el hilo queda antes que el mensaje de Ana, y el reemplazado ya no cuenta.
    await new Promise((r) => setTimeout(r, 5));
    await doble.corregirMensaje(respuesta.id, mensaje(LAURA, false, '2026-11-27T13:00:00Z'));
    expect(await espera()).toBe(true);
    expect((await doble.listar(TODO, {}))[0]!.esperaRespuesta).toBe(true);
  });

  it('dirección registra tarde una llamada anterior al mensaje del colaborador: sigue esperando respuesta', async () => {
    const pedido = await crear(ANA);
    const espera = async () => (await doble.buscar(pedido.id, TODO))!.pedido.esperaRespuesta;

    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(ANA, false, '2026-11-27T14:00:00Z'));
    // Creada después (creadoEn posterior) pero ocurrida antes (ocurridoEn 13:00).
    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, { ...mensaje(LAURA, false, '2026-11-27T13:00:00Z'), canal: 'LLAMADA' });
    expect(await espera()).toBe(true);
    expect((await doble.listar(TODO, {}))[0]!.esperaRespuesta).toBe(true);
  });

  it('una respuesta de dirección que ocurrió después del mensaje del colaborador lo apaga', async () => {
    const pedido = await crear(ANA);
    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(ANA, false, '2026-11-27T14:00:00Z'));
    await new Promise((r) => setTimeout(r, 5));
    await doble.agregarMensaje(pedido.id, mensaje(LAURA, false, '2026-11-27T15:00:00Z'));
    expect((await doble.buscar(pedido.id, TODO))!.pedido.esperaRespuesta).toBe(false);
  });

  it('con `ocurridoEn` y `creadoEn` idénticos gana el mensaje de mayor id (mismo criterio que el repositorio real)', async () => {
    const pedido = await crear(ANA);
    const instante = new Date('2026-11-27T15:00:00Z');
    const deAna = { ...(await doble.agregarMensaje(pedido.id, mensaje(ANA, false))), id: '00000000-0000-4000-8000-000000000001', creadoEn: instante };
    const deLaura = { ...(await doble.agregarMensaje(pedido.id, mensaje(LAURA, false))), id: '00000000-0000-4000-8000-000000000002', creadoEn: instante };
    const sinOriginal = doble.mensajes.filter((m) => m.pedidoId !== pedido.id);

    // Cualquiera sea el orden de inserción, el de id mayor (Laura) es el último.
    for (const orden of [[deAna, deLaura], [deLaura, deAna]]) {
      doble.mensajes.splice(0, doble.mensajes.length, ...sinOriginal, ...orden);
      expect((await doble.buscar(pedido.id, TODO))!.pedido.esperaRespuesta).toBe(false);
      expect((await doble.listar(TODO, {}))[0]!.esperaRespuesta).toBe(false);
    }
  });
});
