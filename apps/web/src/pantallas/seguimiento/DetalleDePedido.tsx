/**
 * Detalle de un pedido del equipo: sus datos y la conversación en orden
 * cronológico (diseño §5.1).
 *
 * Un mensaje no se edita ni se borra (REGLA 0): «Corregir» agrega uno nuevo que
 * lo reemplaza, y el viejo queda a la vista marcado como corregido. Las notas
 * internas llevan su marca; a quien no es de dirección el servidor ni se las
 * manda, así que acá no hay nada que esconder.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { MessageSquarePlus, Pencil } from 'lucide-react';

import { Badge, Boton, CampoSelect, CampoTexto, EncabezadoTarjeta, Tarjeta } from '../../ui/Primitivos.jsx';
import type { Cliente } from '../../api/clientes.js';
import { ErrorDeApi } from '../../api/cliente.js';
import {
  agregarMensaje,
  aprobarNoAplica,
  cambiarPedido,
  corregirMensaje,
  obtenerPedido,
  responderConsulta,
  type CanalDePedido,
  type MensajeDePedido,
  type PedidoDelEquipo,
  type Prioridad,
} from '../../api/seguimiento.js';
import type { Usuario } from '../../api/usuarios.js';
import {
  ETIQUETA_ESTADO_PEDIDO,
  ETIQUETA_PRIORIDAD,
  OPCIONES_CANAL,
  OPCIONES_PRIORIDAD,
  formatearDia,
  formatearFechaHora,
  horaDeParaguayParaCampo,
  instanteDesdeHoraDeParaguay,
  mensajeDeError,
  nombreDeUsuario,
} from './comun.js';

/**
 * «Corregir datos»: asunto y cliente de un pedido abierto. Manda solo lo que cambió
 * y el cambio queda en el registro con el valor de antes y el de después.
 */
function FormularioDeCorreccion({
  pedido,
  clientes,
  alCancelar,
  alGuardar,
}: {
  readonly pedido: PedidoDelEquipo;
  readonly clientes: readonly Cliente[];
  readonly alCancelar: () => void;
  readonly alGuardar: () => void | Promise<void>;
}) {
  const [asunto, setAsunto] = useState(pedido.asunto);
  const [clienteId, setClienteId] = useState(pedido.clienteId ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opciones = useMemo(() => {
    const activos = clientes.filter((c) => c.activo).map((c) => ({ valor: c.id, etiqueta: c.nombre }));
    // El cliente actual siempre se ofrece, aunque esté inactivo o no esté en la lista cargada.
    const actualFalta = pedido.clienteId !== null && !activos.some((o) => o.valor === pedido.clienteId);
    return [
      { valor: '', etiqueta: 'Ninguno' },
      ...(actualFalta ? [{ valor: pedido.clienteId as string, etiqueta: pedido.clienteNombre ?? 'Cliente actual' }] : []),
      ...activos,
    ];
  }, [clientes, pedido.clienteId, pedido.clienteNombre]);

  const asuntoLimpio = asunto.trim();
  const cambioAsunto = asuntoLimpio !== pedido.asunto;
  const cambioCliente = clienteId !== (pedido.clienteId ?? '');
  const valido = asuntoLimpio.length >= 1 && asuntoLimpio.length <= 200;

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (!valido || (!cambioAsunto && !cambioCliente) || guardando) return;
    setGuardando(true);
    setError(null);
    try {
      await cambiarPedido(pedido.id, {
        accion: 'corregir',
        ...(cambioAsunto ? { asunto: asuntoLimpio } : {}),
        ...(cambioCliente ? { clienteId: clienteId === '' ? null : clienteId } : {}),
      });
      await alGuardar();
    } catch (motivo) {
      setError(mensajeDeError(motivo));
      setGuardando(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void guardar(e)}
      className="space-y-4 border-b border-borde px-5 py-4"
      aria-label="Corregir datos"
    >
      {error && (
        <p role="alert" className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoTexto
          id="correccionAsunto"
          etiqueta="Asunto"
          maxLength={200}
          required
          disabled={guardando}
          value={asunto}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAsunto(e.target.value)}
        />
        <CampoSelect
          id="correccionCliente"
          etiqueta="Cliente relacionado"
          opciones={opciones}
          disabled={guardando}
          value={clienteId}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setClienteId(e.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Boton variante="fantasma" disabled={guardando} onClick={alCancelar}>
          Descartar
        </Boton>
        <Boton variante="primario" type="submit" disabled={guardando || !valido || (!cambioAsunto && !cambioCliente)}>
          {guardando ? 'Guardando…' : 'Guardar datos'}
        </Boton>
      </div>
    </form>
  );
}

/**
 * Lo que ve y puede hacer quien no es de dirección en su consulta abierta: un
 * solo cuadro y «Mandar». Aparte del formulario de dirección (autor, vía, nota
 * interna): el servidor pone la sesión como autor y el canal.
 */
function CuadroDeRespuesta({
  pedidoId,
  alMandar,
  alCerrarseLaConsulta,
}: {
  readonly pedidoId: string;
  readonly alMandar: () => void;
  /** El servidor dijo que la consulta ya se cerró: el detalle avisa y se recarga. */
  readonly alCerrarseLaConsulta: (mensaje: string) => void;
}) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function mandar(evento: FormEvent) {
    evento.preventDefault();
    const limpio = texto.trim();
    if (limpio === '' || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await responderConsulta(pedidoId, limpio);
      setTexto('');
      alMandar();
    } catch (motivo) {
      if (motivo instanceof ErrorDeApi && motivo.codigo === 'consulta_cerrada') {
        // El cuadro desaparece al recargar: el aviso lo muestra el detalle.
        alCerrarseLaConsulta(mensajeDeError(motivo));
        return;
      }
      // El texto escrito se queda.
      setError(mensajeDeError(motivo));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={(e) => void mandar(e)} className="space-y-3 border-b border-borde px-5 py-4" aria-label="Responder en la consulta">
      {error && (
        <p role="alert" className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="respuestaTexto" className="text-xs font-medium text-tinta-suave">
          Responder
        </label>
        <textarea
          id="respuestaTexto"
          rows={3}
          maxLength={4000}
          disabled={enviando}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="rounded border border-borde-fuerte bg-superficie px-3 py-1.5 text-sm text-tinta focus-visible:outline-none"
        />
      </div>
      <div className="flex justify-end">
        <Boton variante="primario" type="submit" disabled={enviando || texto.trim() === ''}>
          {enviando ? 'Mandando…' : 'Mandar'}
        </Boton>
      </div>
    </form>
  );
}

/** `null` = mensaje nuevo; si no, el mensaje que se corrige. */
type Edicion = { readonly corrige: MensajeDePedido | null } | null;

function FormularioDeMensaje({
  pedido,
  corrige,
  autores,
  canalSugerido,
  alCancelar,
  alGuardar,
}: {
  readonly pedido: PedidoDelEquipo;
  readonly corrige: MensajeDePedido | null;
  readonly autores: readonly { valor: string; etiqueta: string }[];
  readonly canalSugerido: CanalDePedido;
  readonly alCancelar: () => void;
  readonly alGuardar: () => void | Promise<void>;
}) {
  const [autor, setAutor] = useState(corrige?.autorUsuarioId ?? pedido.solicitanteUsuarioId);
  const [canal, setCanal] = useState<CanalDePedido>(corrige?.canal ?? canalSugerido);
  const [cuando, setCuando] = useState(() => horaDeParaguayParaCampo(corrige ? new Date(corrige.ocurridoEn) : new Date()));
  const [texto, setTexto] = useState(corrige?.texto ?? '');
  const [notaInterna, setNotaInterna] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (texto.trim() === '' || cuando === '') return;
    setGuardando(true);
    setError(null);
    const datos = {
      autorUsuarioId: autor,
      canal,
      ocurridoEn: instanteDesdeHoraDeParaguay(cuando),
      texto: texto.trim(),
    };
    try {
      if (corrige) {
        await corregirMensaje(corrige.id, pedido.id, datos);
      } else {
        await agregarMensaje(pedido.id, { ...datos, notaInterna });
      }
      await alGuardar();
    } catch (motivo) {
      setError(mensajeDeError(motivo));
      setGuardando(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void guardar(e)}
      className="space-y-4 border-b border-borde px-5 py-4"
      aria-label={corrige ? 'Corregir mensaje' : 'Agregar mensaje'}
    >
      {error && (
        <p role="alert" className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
          {error}
        </p>
      )}
      {corrige && (
        <p className="text-xs text-tinta-tenue">
          El mensaje original no se borra: queda a la vista, marcado como corregido.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <CampoSelect
          id="mensajeAutor"
          etiqueta="Autor"
          opciones={[...autores]}
          value={autor}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAutor(e.target.value)}
        />
        <CampoSelect
          id="mensajeVia"
          etiqueta="Vía"
          opciones={OPCIONES_CANAL}
          value={canal}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setCanal(e.target.value as CanalDePedido)}
        />
        <CampoTexto
          id="mensajeCuando"
          etiqueta="Cuándo"
          type="datetime-local"
          required
          value={cuando}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCuando(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="mensajeTexto" className="text-xs font-medium text-tinta-suave">
          Texto
        </label>
        <textarea
          id="mensajeTexto"
          rows={3}
          maxLength={4000}
          required
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="rounded border border-borde-fuerte bg-superficie px-3 py-1.5 text-sm text-tinta focus-visible:outline-none"
        />
      </div>
      {!corrige && (
        <div>
          <label className="flex items-center gap-2 text-sm text-tinta-suave">
            <input
              type="checkbox"
              checked={notaInterna}
              aria-describedby="mensajeNotaInternaAyuda"
              onChange={(e) => setNotaInterna(e.target.checked)}
            />
            Nota interna
          </label>
          <p id="mensajeNotaInternaAyuda" className="mt-0.5 pl-6 text-xs text-tinta-tenue">
            Solo la ve dirección; el colaborador nunca la recibe.
          </p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Boton variante="fantasma" disabled={guardando} onClick={alCancelar}>
          Descartar
        </Boton>
        <Boton variante="primario" type="submit" disabled={guardando || texto.trim() === ''}>
          {guardando ? 'Guardando…' : corrige ? 'Guardar corrección' : 'Guardar mensaje'}
        </Boton>
      </div>
    </form>
  );
}

export function DetalleDePedido({
  pedidoId,
  version,
  puedeEscribir,
  sesionUsuarioId = null,
  usuarios,
  clientes,
  alCambiar,
}: {
  readonly pedidoId: string;
  /** Cambia cada vez que la pantalla recarga: el detalle se vuelve a pedir. */
  readonly version: number;
  readonly puedeEscribir: boolean;
  /** La persona de la sesión: solo quien abrió la consulta la contesta (el servidor lo vuelve a comprobar). */
  readonly sesionUsuarioId?: string | null;
  readonly usuarios: readonly Usuario[];
  readonly clientes: readonly Cliente[];
  readonly alCambiar: () => void;
}) {
  // Lo cargado y el error se guardan con el pedido al que pertenecen: al pasar
  // de un pedido a otro no se confunden, y un error se ve aunque haya datos viejos.
  const [carga, setCarga] = useState<{
    readonly pedidoId: string;
    readonly datos: { pedido: PedidoDelEquipo; mensajes: readonly MensajeDePedido[] } | null;
    readonly error: string | null;
  } | null>(null);
  const datos = carga?.pedidoId === pedidoId ? carga.datos : null;
  const error = carga?.pedidoId === pedidoId ? carga.error : null;
  const [edicion, setEdicion] = useState<Edicion>(null);
  const [corrigiendoDatos, setCorrigiendoDatos] = useState(false);
  const [errorDeCambio, setErrorDeCambio] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    obtenerPedido(pedidoId)
      .then((respuesta) => {
        if (vigente) setCarga({ pedidoId, datos: respuesta, error: null });
      })
      .catch((motivo: unknown) => {
        if (!vigente) return;
        const mensaje = mensajeDeError(motivo);
        setCarga((previa) => ({
          pedidoId,
          datos: previa?.pedidoId === pedidoId ? previa.datos : null,
          error: mensaje,
        }));
      });
    return () => {
      vigente = false;
    };
  }, [pedidoId, version]);

  const autores = useMemo(() => {
    if (!datos) return [];
    const solicitante = { valor: datos.pedido.solicitanteUsuarioId, etiqueta: datos.pedido.solicitanteNombre };
    const deDireccion = usuarios
      .filter((u) => u.activo && u.rol === 'direccion' && u.id !== solicitante.valor)
      .map((u) => ({ valor: u.id, etiqueta: nombreDeUsuario(u) }));
    return [solicitante, ...deDireccion];
  }, [datos, usuarios]);

  if (!datos && error) {
    return (
      <Tarjeta>
        <p role="alert" className="px-5 py-8 text-center text-sm text-critico">{error}</p>
      </Tarjeta>
    );
  }
  if (!datos) {
    return (
      <Tarjeta>
        <p className="px-5 py-8 text-center text-sm text-tinta-tenue">Cargando el pedido…</p>
      </Tarjeta>
    );
  }

  const { pedido, mensajes } = datos;
  const abierto = pedido.estado === 'ABIERTO' || pedido.estado === 'EN_CURSO';
  const estado = ETIQUETA_ESTADO_PEDIDO[pedido.estado];
  const prioridad = ETIQUETA_PRIORIDAD[pedido.prioridad];
  const cliente = pedido.clienteNombre;
  const correcciones = new Set(mensajes.map((m) => m.corregidoPorId).filter((id): id is string => id !== null));

  async function cambiar(escribir: () => Promise<unknown>) {
    setErrorDeCambio(null);
    try {
      await escribir();
      alCambiar();
    } catch (motivo) {
      setErrorDeCambio(mensajeDeError(motivo));
    }
  }

  const ultimoCanal = mensajes[mensajes.length - 1]?.canal ?? 'LLAMADA';

  return (
    <Tarjeta>
      <EncabezadoTarjeta
        titulo={pedido.asunto}
        descripcion={`De ${pedido.solicitanteNombre} · Para ${pedido.destinatarioNombres.join(', ')} · cargado el ${formatearFechaHora(pedido.creadoEn)}${
          cliente ? ` · cliente: ${cliente}` : ''
        }`}
        acciones={
          puedeEscribir && (
            <div className="flex flex-wrap gap-2">
              {abierto && (
                <Boton icono={Pencil} aria-expanded={corrigiendoDatos} onClick={() => setCorrigiendoDatos((v) => !v)}>
                  Corregir datos
                </Boton>
              )}
              <Boton variante="primario" icono={MessageSquarePlus} onClick={() => setEdicion({ corrige: null })}>
                Agregar mensaje
              </Boton>
            </div>
          )
        }
      />

      <div className="flex flex-wrap items-end gap-3 border-b border-borde px-5 py-3">
        <Badge tono={estado.tono}>{estado.texto}</Badge>
        <Badge tono={prioridad.tono} conIcono={false}>Prioridad {prioridad.texto.toLowerCase()}</Badge>
        {pedido.recordarEl && <Badge tono="pendiente" conIcono={false}>Recordar el {formatearDia(pedido.recordarEl)}</Badge>}
        {puedeEscribir && abierto && pedido.esperaRespuesta && <Badge tono="critico" conIcono={false}>Sin responder</Badge>}
        {pedido.derivadoASoporte && <Badge tono="proceso" conIcono={false}>Derivado a soporte</Badge>}
        {puedeEscribir && abierto && (
          <>
            <CampoSelect
              id={`prioridad-${pedido.id}`}
              etiqueta="Prioridad"
              opciones={OPCIONES_PRIORIDAD}
              value={pedido.prioridad}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                void cambiar(() =>
                  cambiarPedido(pedido.id, { accion: 'prioridad', prioridad: e.target.value as Prioridad }),
                )
              }
            />
            {pedido.estado === 'ABIERTO' && (
              <Boton onClick={() => void cambiar(() => cambiarPedido(pedido.id, { accion: 'en_curso' }))}>
                Marcar en curso
              </Boton>
            )}
            {pedido.vencimientoId && (
              // «Pedir No aplica» (2026-12-02): aprobarlo es un clic. Rechazarlo es
              // contestar en el hilo y cancelar, como cualquier consulta.
              <Boton variante="primario" onClick={() => void cambiar(() => aprobarNoAplica(pedido.id))}>
                Aprobar No aplica
              </Boton>
            )}
          </>
        )}
      </div>
      {pedido.motivoDeCancelacion && (
        <p className="border-b border-borde px-5 py-2 text-sm text-tinta-suave">
          Motivo de la cancelación: {pedido.motivoDeCancelacion}
        </p>
      )}
      {error && <p role="alert" className="border-b border-borde px-5 py-2 text-sm text-critico">{error}</p>}
      {errorDeCambio && <p className="border-b border-borde px-5 py-2 text-sm text-critico">{errorDeCambio}</p>}

      {puedeEscribir && abierto && corrigiendoDatos && (
        <FormularioDeCorreccion
          key={pedido.id}
          pedido={pedido}
          clientes={clientes}
          alCancelar={() => setCorrigiendoDatos(false)}
          alGuardar={() => {
            setCorrigiendoDatos(false);
            alCambiar();
          }}
        />
      )}

      {/* La bandera la calcula el servidor (solicitante que la cargó él mismo y no es de dirección). */}
      {pedido.escritaDesdeElSistema && (
        <p className="border-b border-borde px-5 py-2 text-xs text-tinta-tenue">
          Escrita por {pedido.solicitanteNombre} desde el sistema
        </p>
      )}

      {!puedeEscribir && sesionUsuarioId === pedido.solicitanteUsuarioId && abierto && (
        <CuadroDeRespuesta
          pedidoId={pedido.id}
          alMandar={alCambiar}
          alCerrarseLaConsulta={(mensaje) => {
            setErrorDeCambio(mensaje);
            alCambiar();
          }}
        />
      )}
      {!puedeEscribir && sesionUsuarioId === pedido.solicitanteUsuarioId && !abierto && (
        <p className="border-b border-borde px-5 py-3 text-sm text-tinta-suave">
          Si necesitás algo más, mandá una consulta nueva.
        </p>
      )}

      {puedeEscribir && edicion && (
        <FormularioDeMensaje
          key={edicion.corrige?.id ?? 'nuevo'}
          pedido={pedido}
          corrige={edicion.corrige}
          autores={autores}
          canalSugerido={ultimoCanal}
          alCancelar={() => setEdicion(null)}
          alGuardar={() => {
            setEdicion(null);
            alCambiar();
          }}
        />
      )}

      <ol className="divide-y divide-borde" aria-label="Conversación del pedido">
        {mensajes.map((mensaje) => {
          const fueCorregido = mensaje.corregidoPorId !== null;
          return (
            <li key={mensaje.id} className="px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-medium">{mensaje.autorNombre}</span>
                <span className="text-xs text-tinta-tenue">
                  {mensaje.canal.charAt(0) + mensaje.canal.slice(1).toLowerCase()} · {formatearFechaHora(mensaje.ocurridoEn)}
                </span>
                {mensaje.notaInterna && <Badge tono="parcial">Nota interna</Badge>}
                {fueCorregido && <Badge tono="pendiente" conIcono={false}>Corregido</Badge>}
                {correcciones.has(mensaje.id) && <Badge tono="proceso" conIcono={false}>Corrección</Badge>}
                {puedeEscribir && !fueCorregido && (
                  <Boton variante="fantasma" className="ml-auto" onClick={() => setEdicion({ corrige: mensaje })}>
                    Corregir
                  </Boton>
                )}
              </div>
              <p
                className={`mt-1 whitespace-pre-wrap text-sm ${fueCorregido ? 'text-tinta-tenue line-through' : 'text-tinta-suave'}`}
              >
                {mensaje.texto}
              </p>
            </li>
          );
        })}
        {mensajes.length === 0 && (
          <li className="px-5 py-8 text-center text-sm text-tinta-tenue">Este pedido todavía no tiene mensajes.</li>
        )}
      </ol>
    </Tarjeta>
  );
}
