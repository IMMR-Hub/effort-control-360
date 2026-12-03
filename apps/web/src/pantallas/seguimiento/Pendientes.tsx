/**
 * Pestaña «Pendientes»: todo lo abierto en una sola lista — los pedidos del
 * equipo y las solicitudes de documentación a clientes (diseño §5.1).
 *
 * El orden y los contadores vienen del servidor (`ordenarPendientes` y
 * `resumirPendientes` de `@effort/core`): la pantalla no reordena ni cuenta por
 * su cuenta, así lista y contadores no se contradicen. «Vencido» sale de
 * `recordatorioVencido`, la misma función que usa el servidor.
 */

import { useEffect, useMemo, useState } from 'react';

import { recordatorioVencido } from '@effort/core';

import { Badge, CampoSelect, EncabezadoTarjeta, Tabla, Tarjeta, Td, Th } from '../../ui/Primitivos.jsx';
import {
  TEXTO_DE_SITUACION,
  listarPendientes,
  type EstadoDePedido,
  type ItemDeBandeja,
  type ResumenDePendientes,
} from '../../api/seguimiento.js';
import { useSesion } from '../../contexts/SesionContext.js';
import { listarClientes, type Cliente } from '../../api/clientes.js';
import {
  FiltroDeClienteSelector,
  TODOS_LOS_CLIENTES,
  nombreDelClienteFiltrado,
  type FiltroDeCliente,
} from '../../ui/FiltroDeCliente.js';
import {
  FiltroDeTerminacionSelector,
  TODAS_LAS_TERMINACIONES,
  coincideConTerminacion,
  sufijoDeTerminacion,
  terminacionesDeClientes,
  type FiltroDeTerminacion,
} from '../../ui/FiltroDeTerminacionDeRuc.js';
import {
  FiltroDeColaboradorSelector,
  sufijoDeColaborador,
  useFiltroDeColaborador,
} from '../../ui/FiltroDeColaborador.js';
import { AccionesDePedido, AccionesDeSolicitud, EstadoDeSolicitud } from './AccionesRapidas.js';
import {
  ETIQUETA_PRIORIDAD,
  OPCIONES_PRIORIDAD,
  ROLES_QUE_ABREN,
  antiguedad,
  coincideConElCliente,
  coincideConElColaborador,
  destinatariosPosibles,
  etiquetaDeEstado,
  formatearDia,
  mensajeDeError,
} from './comun.js';

/** «03/12»: el día y el mes en Paraguay, para la línea del «Estado». */
function diaYMes(instanteIso: string): string {
  // 'en-CA' da siempre AAAA-MM-DD con ceros; 'es-PY' a veces quita el cero del día («3/12»).
  const [, mes, dia] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' })
    .format(new Date(instanteIso))
    .split('-');
  return `${dia}/${mes}`;
}

const OPCIONES_TIPO = [
  { valor: '', etiqueta: 'Todos' },
  { valor: 'EQUIPO', etiqueta: 'Equipo' },
  { valor: 'CLIENTE', etiqueta: 'Cliente' },
];

const OPCIONES_FILTRO_PRIORIDAD = [{ valor: '', etiqueta: 'Todas' }, ...OPCIONES_PRIORIDAD];

function resumenEnTexto(resumen: ResumenDePendientes): string {
  const abiertos = `${resumen.total} ${resumen.total === 1 ? 'abierto' : 'abiertos'}`;
  const criticos = `${resumen.criticos} ${resumen.criticos === 1 ? 'crítico' : 'críticos'}`;
  return `${abiertos} · ${criticos} · ${resumen.vencidos} con recordatorio vencido`;
}

export default function Pendientes({
  alAbrirPedido,
  clienteInicial = TODOS_LOS_CLIENTES,
  colaboradorInicial,
}: {
  /** Lleva a la pestaña «Equipo» con ese pedido abierto. */
  readonly alAbrirPedido?: (pedidoId: string) => void;
  /** El cliente que venía elegido en el Panel, si se llegó desde su tarjeta de pendientes. */
  readonly clienteInicial?: string;
  /** El colaborador que venía elegido en el Panel. */
  readonly colaboradorInicial?: string;
} = {}) {
  const { sesion } = useSesion();
  const puedeEscribir = ROLES_QUE_ABREN.has(sesion?.rol ?? '');
  /**
   * «Recibido» y «Estado» de las solicitudes a clientes (2026-12-03): dirección y quien
   * tenga la marca «Manda recordatorios a clientes» (hoy Ariana). El servidor lo vuelve
   * a comprobar.
   */
  const puedeMarcarSolicitudes = puedeEscribir || sesion?.enviaRecordatorios === true;
  const [filtroDeCliente, setFiltroDeCliente] = useState<FiltroDeCliente>(clienteInicial);
  // Solo dirección ve el selector (lo decide el propio filtro); su lista del equipo sirve también para «Derivar».
  const colaborador = useFiltroDeColaborador(filtroDeCliente, setFiltroDeCliente, colaboradorInicial);
  const [clientes, setClientes] = useState<readonly Cliente[]>([]);
  const [terminacion, setTerminacion] = useState<FiltroDeTerminacion>(TODAS_LAS_TERMINACIONES);
  const terminaciones = useMemo(() => terminacionesDeClientes(clientes), [clientes]);
  const destinatarios = useMemo(() => destinatariosPosibles(colaborador.colaboradores), [colaborador.colaboradores]);

  const [datos, setDatos] = useState<{ items: readonly ItemDeBandeja[]; resumen: ResumenDePendientes } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [tipo, setTipo] = useState('');
  const [prioridad, setPrioridad] = useState('');

  useEffect(() => {
    let vigente = true;
    listarPendientes()
      .then((respuesta) => {
        if (!vigente) return;
        setDatos(respuesta);
        setError(null);
      })
      .catch((motivo: unknown) => {
        if (vigente) setError(mensajeDeError(motivo));
      });
    return () => {
      vigente = false;
    };
  }, [recarga]);

  useEffect(() => {
    let vigente = true;
    listarClientes()
      // Sin la lista el selector queda sin opciones, pero el filtro que llegó del Panel sigue valiendo y se puede quitar.
      .then(({ clientes: lista }) => {
        if (vigente) setClientes(lista);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  const recargar = () => setRecarga((n) => n + 1);

  if (error && !datos) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-critico">{error}</p>
      </div>
    );
  }

  if (!datos) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-tinta-tenue">Cargando…</p>
      </div>
    );
  }

  const ahora = new Date();
  // Filtrar no reordena: lo que queda sigue en el orden del servidor.
  const visibles = datos.items.filter(
    (item) =>
      (tipo === '' || item.tipo === tipo) &&
      (prioridad === '' || item.prioridad === prioridad) &&
      coincideConElCliente(item, filtroDeCliente) &&
      coincideConElColaborador(item, colaborador) &&
      coincideConTerminacion(item.clienteId, terminacion, terminaciones),
  );
  const filtrado = visibles.length !== datos.items.length;
  const clienteFiltrado = nombreDelClienteFiltrado(filtroDeCliente, clientes);
  const columnas = puedeEscribir ? 8 : 7;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold">Pendientes de seguimiento</h1>
        <p className="mt-1 max-w-2xl text-sm text-tinta-suave">
          Los pedidos del equipo y los pedidos de documentación a clientes que siguen abiertos, de lo más
          urgente a lo menos. «Recordar el» es solo una marca en esta pantalla: no manda ningún aviso.
        </p>
      </div>

      <Tarjeta>
        <EncabezadoTarjeta
          titulo="Todo lo abierto"
          descripcion={`${resumenEnTexto(datos.resumen)}${filtrado ? ` · con estos filtros se ven ${visibles.length}` : ''}${sufijoDeColaborador(colaborador)}${clienteFiltrado ? ` · cliente: ${clienteFiltrado}` : ''}${sufijoDeTerminacion(terminacion)}`}
          acciones={
            <div className="flex flex-wrap items-end gap-3">
              <FiltroDeColaboradorSelector id="filtroColaboradorPendientes" filtro={colaborador} />
              <FiltroDeClienteSelector
                id="filtroClientePendientes"
                clientes={clientes}
                valor={filtroDeCliente}
                onCambiar={setFiltroDeCliente}
                cartera={colaborador.cartera}
              />
              <FiltroDeTerminacionSelector
                id="filtroTerminacionPendientes"
                valor={terminacion}
                onCambiar={setTerminacion}
              />
              <CampoSelect
                id="filtroTipoPendientes"
                etiqueta="Tipo"
                opciones={OPCIONES_TIPO}
                value={tipo}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTipo(e.target.value)}
              />
              <CampoSelect
                id="filtroPrioridadPendientes"
                etiqueta="Prioridad"
                opciones={OPCIONES_FILTRO_PRIORIDAD}
                value={prioridad}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setPrioridad(e.target.value)}
              />
            </div>
          }
        />
        {clienteFiltrado && (
          <p className="flex flex-wrap items-center gap-3 border-b border-borde px-5 py-2 text-sm text-tinta-suave">
            <span>Mostrando solo los pendientes de {clienteFiltrado}.</span>
            <button
              type="button"
              className="underline underline-offset-2 hover:text-tinta"
              onClick={() => setFiltroDeCliente(TODOS_LOS_CLIENTES)}
            >
              Quitar el filtro de cliente
            </button>
          </p>
        )}
        {error && <p className="border-b border-borde px-5 py-2 text-sm text-critico">{error}</p>}
        <Tabla etiqueta="Pendientes de seguimiento">
          <thead>
            <tr>
              <Th>Tipo</Th>
              <Th>Prioridad</Th>
              <Th>De quién</Th>
              <Th>Asunto</Th>
              <Th>Recordar el</Th>
              <Th>Estado</Th>
              <Th>Antigüedad</Th>
              {puedeEscribir && <Th>Acciones</Th>}
            </tr>
          </thead>
          <tbody>
            {visibles.map((item) => {
              const vencido = recordatorioVencido(item.recordarEl, ahora);
              const prioridadDelItem = ETIQUETA_PRIORIDAD[item.prioridad];
              const estado = etiquetaDeEstado(item.tipo, item.estado);
              return (
                <tr key={`${item.tipo}-${item.id}`} className={vencido ? 'bg-critico-fondo' : ''}>
                  <Td className="text-tinta-suave">{item.tipo === 'EQUIPO' ? 'Equipo' : 'Cliente'}</Td>
                  <Td>
                    <Badge tono={prioridadDelItem.tono} conIcono={false}>{prioridadDelItem.texto}</Badge>
                  </Td>
                  <Td>{item.deQuien}</Td>
                  <Td className="font-medium">
                    {item.tipo === 'EQUIPO' && alAbrirPedido ? (
                      <button
                        type="button"
                        className="text-left underline-offset-2 hover:underline"
                        onClick={() => alAbrirPedido(item.id)}
                      >
                        {item.titulo}
                      </button>
                    ) : (
                      item.titulo
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-tinta-suave">
                    {item.recordarEl ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span>{formatearDia(item.recordarEl)}</span>
                        {vencido && <Badge tono="critico">Vencido</Badge>}
                      </span>
                    ) : (
                      '—'
                    )}
                  </Td>
                  <Td>
                    {item.tipo === 'CLIENTE' && puedeMarcarSolicitudes ? (
                      <>
                        <EstadoDeSolicitud
                          id={item.id}
                          textoSinEstado={estado.texto}
                          situacion={item.situacion?.valor ?? null}
                          alCambiar={recargar}
                        />
                        {item.situacion && (
                          <span className="mt-1 block text-xs text-tinta-suave">
                            {`${item.situacion.porNombre}, ${diaYMes(item.situacion.en)}`}
                            {item.estado !== 'ABIERTA' && ` · ${estado.texto}`}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <Badge tono={estado.tono}>{estado.texto}</Badge>
                          {puedeEscribir && item.tipo === 'EQUIPO' && item.esperaRespuesta && (
                            <Badge tono="critico" conIcono={false}>Sin responder</Badge>
                          )}
                        </span>
                        {item.situacion && (
                          <span className="mt-1 block text-xs text-tinta-suave">
                            {`${TEXTO_DE_SITUACION[item.situacion.valor]} · ${item.situacion.porNombre}, ${diaYMes(item.situacion.en)}`}
                          </span>
                        )}
                      </>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-tinta-suave">{antiguedad(item.creadoEn, ahora)}</Td>
                  {puedeEscribir && (
                    <Td>
                      {item.tipo === 'EQUIPO' ? (
                        <AccionesDePedido
                          id={item.id}
                          estado={item.estado as EstadoDePedido}
                          derivadoASoporte={item.derivadoASoporte}
                          recordarEl={item.recordarEl}
                          destinatarios={destinatarios}
                          alCambiar={recargar}
                        />
                      ) : (
                        <AccionesDeSolicitud
                          id={item.id}
                          prioridad={item.prioridad}
                          recordarEl={item.recordarEl}
                          alCambiar={recargar}
                        />
                      )}
                    </Td>
                  )}
                </tr>
              );
            })}
            {datos.items.length === 0 && (
              <tr>
                <td colSpan={columnas} className="px-4 py-8 text-center text-sm text-tinta-tenue">
                  No hay pendientes abiertos.
                </td>
              </tr>
            )}
            {datos.items.length > 0 && visibles.length === 0 && (
              <tr>
                <td colSpan={columnas} className="px-4 py-8 text-center text-sm text-tinta-tenue">
                  Ningún pendiente con estos filtros.
                </td>
              </tr>
            )}
          </tbody>
        </Tabla>
      </Tarjeta>
    </div>
  );
}
