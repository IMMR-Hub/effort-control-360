/**
 * Radar de vencimientos (tarea 104, pantalla 4 de 12).
 *
 * Existe por un hecho concreto: EFFORT pagó una multa de Gs. 6.000.000 por no
 * presentar a tiempo ante Abogacía. Los días restantes y el nivel de alerta
 * ya vienen calculados del servidor, en zona `America/Asuncion` — acá no se
 * recalcula nada, solo se muestra.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Ban, CalendarCheck, CalendarClock, Plus } from 'lucide-react';

import {
  dentroDelRango,
  describirFiltro,
  hoyEnParaguay,
  rangoDelFiltro,
  type FiltroDeFechas,
  type RangoDeFechas,
} from '@effort/core';
import { periodoSchema } from '@effort/schema';

import {
  Badge,
  Boton,
  CampoSelect,
  CampoTexto,
  EncabezadoTarjeta,
  Indicador,
  Tabla,
  Tarjeta,
  Td,
  Th,
} from '../ui/Primitivos.jsx';
import {
  ETIQUETA_NIVEL_ALERTA,
  OPCIONES_FILTRO_DE_NIVEL,
  coincideConNivel,
  type FiltroDeNivel,
  etiquetaDeTipoDeVencimiento,
  OPCIONES_RIESGO,
  OPCIONES_TIPO_DOCUMENTO,
  TONO_NIVEL_ALERTA,
  TONO_RIESGO,
} from '../ui/etiquetas.js';
import { ErrorDeApi } from '../api/cliente.js';
import { listarClientes, type Cliente } from '../api/clientes.js';
import {
  crearVencimiento,
  generarVencimientos,
  marcarPresentado,
  obtenerRadar,
  type NivelRiesgo,
  type ResumenDeGeneracion,
  type ResumenPorNivel,
  type TipoDocumento,
  type Vencimiento,
  type VencimientoPresentado,
} from '../api/vencimientos.js';
import { useSesion } from '../contexts/SesionContext.js';
import { DialogoDeNoAplica } from './DialogoDeNoAplica.js';
import { DialogoDeProrroga, type VencimientoProrrogable } from './DialogoDeProrroga.js';
import VencimientosPresentados from './VencimientosPresentados.js';
import { FiltroDeFechasSelector } from '../ui/FiltroDeFechas.js';
import {
  FiltroDeClienteSelector,
  TODOS_LOS_CLIENTES,
  coincideConCliente,
  filtroDeClienteEnPalabras,
  nombreDelClienteFiltrado,
  type FiltroDeCliente,
} from '../ui/FiltroDeCliente.js';
import {
  FiltroDeColaboradorSelector,
  coincideConColaborador,
  filtroDeColaboradorEnPalabras,
  sufijoDeColaborador,
  useFiltroDeColaborador,
} from '../ui/FiltroDeColaborador.js';
import { BotonDescargarExcel } from '../ui/BotonDescargarExcel.js';
import { hoja, type Reporte } from '../ui/reporteExcel.js';
import { useMostrarAlAbrir } from '../ui/useMostrarAlAbrir.js';

const ROLES_QUE_EDITAN = new Set(['direccion']);

const RESUMEN_VACIO: ResumenPorNivel = {
  VENCIDO: 0,
  CRITICA: 0,
  ALTA: 0,
  MEDIA: 0,
  INFORMATIVA: 0,
  SIN_ALERTA: 0,
};

interface FormularioAlta {
  clienteId: string;
  tipoDocumento: TipoDocumento;
  descripcion: string;
  entidad: string;
  fechaEmision: string;
  fechaVencimiento: string;
  riesgo: NivelRiesgo;
  proximaAccion: string;
}

function formularioVacio(clienteId: string): FormularioAlta {
  return {
    clienteId,
    tipoDocumento: 'CONSTANCIA',
    descripcion: '',
    entidad: '',
    fechaEmision: '',
    fechaVencimiento: '',
    riesgo: 'MEDIO',
    proximaAccion: '',
  };
}

export default function Vencimientos({
  nivelInicial = 'TODOS',
  clienteInicial = TODOS_LOS_CLIENTES,
  colaboradorInicial,
}: {
  readonly nivelInicial?: FiltroDeNivel;
  readonly clienteInicial?: string;
  readonly colaboradorInicial?: string;
} = {}) {
  const { sesion } = useSesion();
  const puedeEditar = ROLES_QUE_EDITAN.has(sesion?.rol ?? '');
  /** «Pedir No aplica» (2026-12-02): quien no es dirección lo pide; no lo marca. */
  const puedePedir = Boolean(sesion) && !puedeEditar;
  const conAcciones = puedeEditar || puedePedir;

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clientes, setClientes] = useState<readonly Cliente[]>([]);
  const [vencimientos, setVencimientos] = useState<readonly Vencimiento[]>([]);
  const [resumen, setResumen] = useState<ResumenPorNivel>(RESUMEN_VACIO);

  const [formularioAbierto, setFormularioAbierto] = useState(false);
  const referenciaDelFormulario = useMostrarAlAbrir<HTMLElement>(formularioAbierto);
  const [formulario, setFormulario] = useState<FormularioAlta>(formularioVacio(''));
  const [guardando, setGuardando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);

  const periodoPorDefecto = useMemo(() => {
    const hoy = hoyEnParaguay(new Date());
    return `${hoy.anio}-${String(hoy.mes).padStart(2, '0')}`;
  }, []);
  const [periodoAGenerar, setPeriodoAGenerar] = useState(periodoPorDefecto);
  const [generando, setGenerando] = useState(false);
  const [resumenGeneracion, setResumenGeneracion] = useState<ResumenDeGeneracion | null>(null);

  async function generarDelPeriodo() {
    if (!periodoSchema.safeParse(periodoAGenerar).success) return;
    setGenerando(true);
    setError(null);
    try {
      setResumenGeneracion(await generarVencimientos(periodoAGenerar));
      await recargar();
    } catch (motivo) {
      setError(motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.');
    } finally {
      setGenerando(false);
    }
  }

  async function recargar() {
    setCargando(true);
    setError(null);
    try {
      const [{ clientes: listaDeClientes }, radar] = await Promise.all([
        listarClientes(),
        obtenerRadar(),
      ]);
      setClientes(listaDeClientes);
      setVencimientos(radar.vencimientos);
      setResumen(radar.resumen);
    } catch (motivo) {
      setError(motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    void recargar();
  }, []);

  const clientesActivos = useMemo(() => clientes.filter((c) => c.activo), [clientes]);
  const nombreDeCliente = useMemo(() => {
    const mapa = new Map(clientes.map((c) => [c.id, c.nombre]));
    return (clienteId: string) => mapa.get(clienteId) ?? clienteId;
  }, [clientes]);

  /*
   * El radar arranca en "todas las fechas": su trabajo es mostrar todo lo que
   * falta. Con un filtro, se recorta por fecha de vencimiento, y los
   * presentados de más abajo por fecha de presentación.
   */
  const [filtro, setFiltro] = useState<FiltroDeFechas>({ tipo: 'todo' });
  const rango: RangoDeFechas | null = useMemo(
    () => rangoDelFiltro(filtro, hoyEnParaguay(new Date())),
    [filtro],
  );

  const [filtroDeNivel, setFiltroDeNivel] = useState<FiltroDeNivel>(nivelInicial);
  const [filtroDeCliente, setFiltroDeCliente] = useState<FiltroDeCliente>(clienteInicial);
  const colaborador = useFiltroDeColaborador(filtroDeCliente, setFiltroDeCliente, colaboradorInicial);
  // Los presentados los trae su propia tarjeta; los guarda acá solo para el Excel.
  const [presentadosVisibles, setPresentadosVisibles] = useState<readonly VencimientoPresentado[]>([]);

  // `filasDelRango` alimenta los indicadores (que cuentan todos los niveles);
  // `filas`, la tabla, además aplica el filtro de nivel.
  const filasDelRango = useMemo(
    () =>
      [...vencimientos]
        .filter((v) => dentroDelRango(v.fechaVencimiento, rango))
        .filter((v) => coincideConCliente(v.clienteId, filtroDeCliente) && coincideConColaborador(v.clienteId, colaborador))
        .sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento)),
    [vencimientos, rango, filtroDeCliente, colaborador.cartera],
  );
  const filas = useMemo(
    () => filasDelRango.filter((v) => coincideConNivel(v.nivelAlerta, filtroDeNivel)),
    [filasDelRango, filtroDeNivel],
  );

  // Con filtro, el resumen se cuenta sobre lo filtrado: si no, los indicadores
  // dirían una cosa y la tabla otra.
  const resumenVisible: ResumenPorNivel = useMemo(() => {
    if (rango === null && filtroDeCliente === TODOS_LOS_CLIENTES && colaborador.cartera === null) return resumen;
    const cuenta = { ...RESUMEN_VACIO };
    for (const v of filasDelRango) cuenta[v.nivelAlerta] += 1;
    return cuenta;
  }, [rango, resumen, filasDelRango, filtroDeCliente, colaborador.cartera]);

  const etiquetaDelNivel = OPCIONES_FILTRO_DE_NIVEL.find((o) => o.valor === filtroDeNivel)?.etiqueta ?? '';

  /** Lo mismo que muestra la pantalla, con sus filtros: el radar y los presentados. */
  function reporte(): Reporte {
    return {
      titulo: 'Vencimientos',
      filtros: [
        ...filtroDeColaboradorEnPalabras(colaborador),
        filtroDeClienteEnPalabras(filtroDeCliente, clientes),
        `Fechas: ${describirFiltro(filtro)} (el radar, por fecha de vencimiento; los presentados, por fecha de presentación)`,
        `Nivel de alerta: ${etiquetaDelNivel}`,
      ],
      hojas: [
        hoja(
          'Radar',
          [
            { titulo: 'Cliente', valor: (v: Vencimiento) => nombreDeCliente(v.clienteId) },
            { titulo: 'Tipo', valor: (v) => etiquetaDeTipoDeVencimiento(v.tipoDocumento) },
            { titulo: 'Descripción', valor: (v) => v.descripcion },
            { titulo: 'Entidad', valor: (v) => v.entidad },
            { titulo: 'Vence', valor: (v) => v.fechaVencimiento, formato: 'fecha' },
            { titulo: 'Días restantes', valor: (v) => v.diasRestantes, formato: 'entero' },
            { titulo: 'Alerta', valor: (v) => ETIQUETA_NIVEL_ALERTA[v.nivelAlerta] },
            { titulo: 'Riesgo', valor: (v) => v.riesgo },
            { titulo: 'Prorrogado del', valor: (v) => v.fechaVencimientoOriginal, formato: 'fecha' },
            { titulo: 'Motivo de la prórroga', valor: (v) => v.motivoProrroga },
            { titulo: 'Próxima acción', valor: (v) => v.proximaAccion },
          ],
          filas,
        ),
        hoja(
          'Presentados',
          [
            { titulo: 'Cliente', valor: (p: VencimientoPresentado) => nombreDeCliente(p.clienteId) },
            { titulo: 'Obligación', valor: (p) => p.descripcion },
            { titulo: 'Entidad', valor: (p) => p.entidad },
            { titulo: 'Vencía', valor: (p) => p.fechaVencimiento, formato: 'fecha' },
            { titulo: 'Presentado', valor: (p) => p.fechaPresentacion, formato: 'fecha' },
            { titulo: 'Días de atraso', valor: (p) => p.diasDeAtraso, formato: 'entero' },
            {
              titulo: 'Fecha de presentación',
              valor: (p) => (p.fechaAproximada ? 'Aproximada (aviso de Marangatú: el atraso es un máximo)' : 'Exacta'),
            },
            { titulo: 'Prueba', valor: (p) => (p.evidenciaId ? 'Declaración en OneDrive' : 'Cargada a mano') },
            { titulo: 'Prorrogado del', valor: (p) => p.fechaVencimientoOriginal, formato: 'fecha' },
            { titulo: 'Motivo de la prórroga', valor: (p) => p.motivoProrroga },
          ],
          presentadosVisibles,
        ),
      ],
    };
  }

  function abrirAlta() {
    setFormulario(formularioVacio(clientesActivos[0]?.id ?? ''));
    setErrorFormulario(null);
    setFormularioAbierto(true);
  }

  async function guardarAlta(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setErrorFormulario(null);
    try {
      await crearVencimiento(formulario.clienteId, {
        tipoDocumento: formulario.tipoDocumento,
        descripcion: formulario.descripcion.trim(),
        entidad: formulario.entidad.trim(),
        fechaEmision: formulario.fechaEmision === '' ? null : formulario.fechaEmision,
        fechaVencimiento: formulario.fechaVencimiento,
        riesgo: formulario.riesgo,
        proximaAccion: formulario.proximaAccion.trim() === '' ? null : formulario.proximaAccion.trim(),
      });
      setFormularioAbierto(false);
      await recargar();
    } catch (motivo) {
      setErrorFormulario(
        motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.',
      );
    } finally {
      setGuardando(false);
    }
  }

  async function manejarPresentar(vencimiento: Vencimiento) {
    const hoy = new Date().toISOString().slice(0, 10);
    const fecha = window.prompt(
      `¿Qué día se presentó "${vencimiento.descripcion}"? (AAAA-MM-DD)`,
      hoy,
    );
    if (!fecha || !fecha.trim()) return;
    try {
      await marcarPresentado(vencimiento.id, fecha.trim());
      await recargar();
    } catch (motivo) {
      setError(motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.');
    }
  }

  /**
   * Prórroga: la DNIT corre plazos por resolución seguido, y hasta ahora no
   * había forma de reflejarlo — el sistema mostraba tres clientes con 60 días
   * de atraso que habían presentado a tiempo. La fecha y el motivo los carga
   * una persona: una resolución es algo que alguien leyó y verificó.
   */
  const [prorrogando, setProrrogando] = useState<VencimientoProrrogable | null>(null);
  /** «No aplica»: la obligación no le corresponde a ese cliente (un anticipo de IRE sin impuesto que anticipar). */
  const [descartando, setDescartando] = useState<Vencimiento | null>(null);
  /** «Pedir No aplica»: el colaborador se lo pide a dirección. */
  const [pidiendo, setPidiendo] = useState<Vencimiento | null>(null);

  if (cargando) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-tinta-tenue">Cargando…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-critico">{error}</p>
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-[86rem] space-y-5 px-5 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Vencimientos</h1>
          <p className="mt-1 max-w-2xl text-sm text-tinta-suave">
            Obligaciones societarias, legales y tributarias, ordenadas por urgencia. Días restantes y
            nivel de alerta calculados en zona Paraguay.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <FiltroDeFechasSelector id="filtroVencimientos" valor={filtro} onCambiar={setFiltro} permitirTodo />
            <CampoSelect
              id="filtroDeNivel"
              etiqueta="Nivel de alerta"
              value={filtroDeNivel}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFiltroDeNivel(e.target.value as FiltroDeNivel)
              }
              opciones={OPCIONES_FILTRO_DE_NIVEL}
              className="w-56"
            />
            <FiltroDeColaboradorSelector id="filtroDeColaboradorVencimientos" filtro={colaborador} />
            <FiltroDeClienteSelector
              id="filtroDeClienteVencimientos"
              clientes={clientes}
              valor={filtroDeCliente}
              onCambiar={setFiltroDeCliente}
              cartera={colaborador.cartera}
            />
            <BotonDescargarExcel reporte={reporte} detalleDelNombre={nombreDelClienteFiltrado(filtroDeCliente, clientes)} />
          </div>
        </div>
        {puedeEditar && (
          <div className="flex flex-wrap items-end gap-3">
            <CampoTexto
              id="periodoAGenerar"
              etiqueta="Generar período"
              type="month"
              value={periodoAGenerar}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPeriodoAGenerar(e.target.value)}
              className="w-40"
            />
            <Boton
              variante="secundario"
              icono={CalendarClock}
              onClick={() => void generarDelPeriodo()}
              disabled={generando}
            >
              {generando ? 'Generando…' : 'Generar del calendario'}
            </Boton>
            <Boton variante="primario" icono={Plus} onClick={abrirAlta}>
              Nuevo vencimiento
            </Boton>
          </div>
        )}
      </div>

      {resumenGeneracion && (
        <div
          role="status"
          className="rounded border border-borde-marca bg-superficie-tenue px-4 py-3 text-sm text-tinta-suave"
        >
          <p>
            Período {resumenGeneracion.periodo}: {resumenGeneracion.creados} vencimientos generados
            {resumenGeneracion.yaExistian > 0 && `, ${resumenGeneracion.yaExistian} ya existían`}.
          </p>
          {resumenGeneracion.creados === 0 && resumenGeneracion.yaExistian === 0 && (
            <p className="mt-1 text-tinta-tenue">
              No se generó nada. Falta cargar el calendario tributario y asignarle sus obligaciones
              a cada cliente — hasta entonces el sistema no tiene de dónde deducir qué vence.
            </p>
          )}
          {resumenGeneracion.omitidos.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {resumenGeneracion.omitidos.map((omision) => (
                <li key={`${omision.cliente}-${omision.obligacion}`} className="text-critico">
                  {omision.cliente} · {omision.obligacion}: {omision.motivo}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Resumen por nivel de alerta (según los días que faltan)">
        <Indicador etiqueta="Vencidos" valor={resumenVisible.VENCIDO} tono="critico" destacado={resumenVisible.VENCIDO > 0} />
        <Indicador etiqueta="Críticos" valor={resumenVisible.CRITICA} tono="critico" />
        <Indicador etiqueta="Altos" valor={resumenVisible.ALTA} tono="parcial" />
        <Indicador etiqueta="Medios" valor={resumenVisible.MEDIA} tono="pendiente" />
        <Indicador etiqueta="Informativos" valor={resumenVisible.INFORMATIVA} tono="proceso" />
        <Indicador etiqueta="Sin alerta" valor={resumenVisible.SIN_ALERTA} tono="completo" />
      </section>

      <Tarjeta>
        <EncabezadoTarjeta
          titulo="Radar de vencimientos"
          descripcion={`${filas.length} obligaciones activas · vencen: ${describirFiltro(filtro)}${
            filtroDeNivel === 'TODOS'
              ? ''
              : ` · nivel: ${etiquetaDelNivel}`
          }${sufijoDeColaborador(colaborador)}${filtroDeCliente === TODOS_LOS_CLIENTES ? '' : ` · cliente: ${nombreDeCliente(filtroDeCliente)}`}`}
        />
        <Tabla etiqueta="Radar de vencimientos">
          <thead>
            <tr>
              <Th>Cliente</Th>
              <Th>Tipo</Th>
              <Th>Descripción</Th>
              <Th>Entidad</Th>
              <Th>Vence</Th>
              <Th numerica>Días</Th>
              <Th>Alerta</Th>
              <Th>Riesgo</Th>
              {conAcciones && <Th>Acciones</Th>}
            </tr>
          </thead>
          <tbody>
            {filas.map((v) => (
              <tr key={v.id}>
                <Td className="font-medium">{nombreDeCliente(v.clienteId)}</Td>
                <Td className="text-tinta-suave">{etiquetaDeTipoDeVencimiento(v.tipoDocumento)}</Td>
                <Td>
                  {v.descripcion}
                  {v.pedidoDeNoAplica && (
                    <span className="mt-0.5 block text-[11px] font-normal text-parcial">
                      «No aplica» pedido por {v.pedidoDeNoAplica.solicitanteNombre}
                    </span>
                  )}
                </Td>
                <Td className="text-tinta-suave">{v.entidad}</Td>
                <Td className="cifra text-tinta-suave">
                  {v.fechaVencimiento}
                  {v.fechaVencimientoOriginal && (
                    // Sin esto, la fecha prorrogada parece un error de carga:
                    // no sigue la regla del calendario y nada dice por qué.
                    <span className="mt-0.5 block text-[11px] font-normal text-tinta-tenue">
                      prorrogado del {v.fechaVencimientoOriginal}
                      {v.motivoProrroga ? ` — ${v.motivoProrroga}` : ''}
                    </span>
                  )}
                </Td>
                <Td numerica className={v.diasRestantes <= 2 ? 'font-semibold text-critico' : ''}>
                  {v.diasRestantes}
                </Td>
                <Td>
                  <Badge tono={TONO_NIVEL_ALERTA[v.nivelAlerta]} conIcono={false}>
                    {ETIQUETA_NIVEL_ALERTA[v.nivelAlerta]}
                  </Badge>
                </Td>
                <Td>
                  <Badge tono={TONO_RIESGO[v.riesgo]} conIcono={false}>{v.riesgo}</Badge>
                </Td>
                {puedeEditar && (
                  <Td>
                    <Boton
                      variante="fantasma"
                      icono={CalendarCheck}
                      aria-label={`Marcar presentado: ${v.descripcion}`}
                      onClick={() => void manejarPresentar(v)}
                    >
                      Presentar
                    </Boton>
                    <Boton
                      variante="fantasma"
                      icono={CalendarClock}
                      aria-label={`Prorrogar: ${v.descripcion}`}
                      onClick={() => setProrrogando(v)}
                    >
                      Prórroga
                    </Boton>
                    <Boton
                      variante="fantasma"
                      icono={Ban}
                      aria-label={`No aplica: ${v.descripcion}`}
                      onClick={() => setDescartando(v)}
                    >
                      No aplica
                    </Boton>
                  </Td>
                )}
                {puedePedir && (
                  <Td>
                    {!v.pedidoDeNoAplica && (
                      <Boton
                        variante="fantasma"
                        icono={Ban}
                        aria-label={`Pedir No aplica: ${v.descripcion}`}
                        onClick={() => setPidiendo(v)}
                      >
                        Pedir No aplica
                      </Boton>
                    )}
                  </Td>
                )}
              </tr>
            ))}
            {filas.length === 0 && (
              <tr>
                <td colSpan={conAcciones ? 9 : 8} className="px-4 py-8 text-center text-sm text-tinta-tenue">
                  No hay obligaciones pendientes en el radar.
                </td>
              </tr>
            )}
          </tbody>
        </Tabla>
      </Tarjeta>

      <VencimientosPresentados
        clientes={clientes}
        rango={rango}
        clienteId={filtroDeCliente}
        cartera={colaborador.cartera}
        puedeEditar={puedeEditar}
        alCambiarVisibles={setPresentadosVisibles}
      />

      {prorrogando && (
        <DialogoDeProrroga
          vencimiento={prorrogando}
          alCerrar={() => setProrrogando(null)}
          alAplicar={recargar}
        />
      )}

      {descartando && puedeEditar && (
        <DialogoDeNoAplica
          vencimiento={descartando}
          cliente={nombreDeCliente(descartando.clienteId)}
          alCerrar={() => setDescartando(null)}
          alAplicar={recargar}
        />
      )}

      {pidiendo && puedePedir && (
        <DialogoDeNoAplica
          vencimiento={pidiendo}
          cliente={nombreDeCliente(pidiendo.clienteId)}
          modo="pedir"
          alCerrar={() => setPidiendo(null)}
          alAplicar={recargar}
        />
      )}

      {formularioAbierto && puedeEditar && (
        <Tarjeta referencia={referenciaDelFormulario} className="max-w-2xl">
          <EncabezadoTarjeta
            titulo="Nuevo vencimiento"
            descripcion="Los días restantes y el nivel de alerta se calculan solos a partir de la fecha de vencimiento."
          />
          <form onSubmit={guardarAlta} className="space-y-4 px-5 py-4">
            {errorFormulario && (
              <p className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
                {errorFormulario}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoSelect
                id="clienteId"
                etiqueta="Cliente"
                opciones={clientesActivos.map((c) => ({ valor: c.id, etiqueta: c.nombre }))}
                value={formulario.clienteId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setFormulario({ ...formulario, clienteId: e.target.value })
                }
              />
              <CampoSelect
                id="tipoDocumento"
                etiqueta="Tipo de documento"
                opciones={OPCIONES_TIPO_DOCUMENTO}
                value={formulario.tipoDocumento}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setFormulario({ ...formulario, tipoDocumento: e.target.value as TipoDocumento })
                }
              />
              <CampoTexto
                id="descripcion"
                etiqueta="Descripción"
                required
                className="sm:col-span-2"
                value={formulario.descripcion}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setFormulario({ ...formulario, descripcion: e.target.value })
                }
              />
              <CampoTexto
                id="entidad"
                etiqueta="Entidad"
                required
                placeholder="DNIT, Abogacía del Tesoro, IPS..."
                value={formulario.entidad}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setFormulario({ ...formulario, entidad: e.target.value })
                }
              />
              <CampoSelect
                id="riesgo"
                etiqueta="Riesgo"
                opciones={OPCIONES_RIESGO}
                value={formulario.riesgo}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setFormulario({ ...formulario, riesgo: e.target.value as NivelRiesgo })
                }
              />
              <CampoTexto
                id="fechaEmision"
                etiqueta="Fecha de emisión"
                type="date"
                value={formulario.fechaEmision}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setFormulario({ ...formulario, fechaEmision: e.target.value })
                }
              />
              <CampoTexto
                id="fechaVencimiento"
                etiqueta="Fecha de vencimiento"
                type="date"
                required
                value={formulario.fechaVencimiento}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setFormulario({ ...formulario, fechaVencimiento: e.target.value })
                }
              />
              <CampoTexto
                id="proximaAccion"
                etiqueta="Próxima acción"
                className="sm:col-span-2"
                value={formulario.proximaAccion}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setFormulario({ ...formulario, proximaAccion: e.target.value })
                }
              />
            </div>
            <div className="flex justify-end gap-2">
              <Boton
                variante="fantasma"
                type="button"
                onClick={() => setFormularioAbierto(false)}
                disabled={guardando}
              >
                Cancelar
              </Boton>
              <Boton variante="primario" type="submit" disabled={guardando}>
                {guardando ? 'Guardando…' : 'Crear vencimiento'}
              </Boton>
            </div>
          </form>
        </Tarjeta>
      )}
    </main>
  );
}
