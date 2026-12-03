/**
 * Pantalla de clientes (tarea 104, pantalla 2 de 12).
 *
 * Cartera completa (o la que le toque a la cartera del usuario, según RBAC),
 * con alta y edición para `direccion`/`responsable` — el resto de los roles
 * ve la lista pero no puede tocarla, mismo control de acceso que ya aplica el
 * servidor en `apps/api/src/rutas/clientes.ts`.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Pencil, Plus, Search } from 'lucide-react';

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
import { ErrorDeApi } from '../api/cliente.js';
import {
  actualizarCliente,
  crearCliente,
  listarClientes,
  listarFaltantesDeClientes,
  type CanalRecepcion,
  type Cliente,
  type TipoPersona,
} from '../api/clientes.js';
import { useSesion } from '../contexts/SesionContext.js';
import { BotonDescargarExcel } from '../ui/BotonDescargarExcel.js';
import { hoja, type Reporte } from '../ui/reporteExcel.js';
import { useMostrarAlAbrir } from '../ui/useMostrarAlAbrir.js';

const ETIQUETA_CANAL: Record<CanalRecepcion, string> = {
  WHATSAPP: 'WhatsApp',
  EMAIL: 'Correo',
  ONEDRIVE: 'OneDrive',
  FISICO_ESCANEADO: 'Físico escaneado',
  SISTEMA: 'Sistema',
};

const OPCIONES_TIPO_PERSONA = [
  { valor: 'JURIDICA', etiqueta: 'Jurídica' },
  { valor: 'FISICA', etiqueta: 'Física' },
];

const OPCIONES_CANAL = Object.entries(ETIQUETA_CANAL).map(([valor, etiqueta]) => ({
  valor,
  etiqueta,
}));

interface FormularioCliente {
  readonly codigo: string;
  readonly nombre: string;
  readonly ruc: string;
  readonly tipoPersona: TipoPersona;
  readonly regimenTributario: string;
  readonly email: string;
  readonly telefono: string;
  readonly canalPreferido: CanalRecepcion | '';
  readonly observaciones: string;
  readonly activo: boolean;
}

const FORMULARIO_VACIO: FormularioCliente = {
  codigo: '',
  nombre: '',
  ruc: '',
  tipoPersona: 'JURIDICA',
  regimenTributario: '',
  email: '',
  telefono: '',
  canalPreferido: '',
  observaciones: '',
  activo: true,
};

function aFormulario(cliente: Cliente): FormularioCliente {
  return {
    codigo: cliente.codigo ?? '',
    nombre: cliente.nombre,
    ruc: cliente.ruc ?? '',
    tipoPersona: cliente.tipoPersona as TipoPersona,
    regimenTributario: cliente.regimenTributario ?? '',
    email: cliente.email ?? '',
    telefono: cliente.telefono ?? '',
    canalPreferido: (cliente.canalPreferido as CanalRecepcion | null) ?? '',
    observaciones: cliente.observaciones ?? '',
    activo: cliente.activo,
  };
}

/** `''` en el formulario significa "sin definir": se manda `null`, no la cadena vacía. */
function vacioANulo(valor: string): string | null {
  return valor.trim() === '' ? null : valor.trim();
}

/**
 * Minúsculas y sin tildes: «garcía» tiene que encontrar «GARCIA S.A.», porque
 * quien busca no sabe cómo se cargó el nombre (y la ñ también cuenta como n).
 */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Lo que se muestra (y se descarga) en la columna RUC de un cliente sin RUC.
 * El cliente existe —tiene carpeta y código— pero el sistema no le calcula los
 * vencimientos que dependen de la terminación del RUC.
 */
const TEXTO_RUC_PENDIENTE = 'RUC pendiente';

/** La etiqueta que ve el usuario en la columna «Tipo». */
function etiquetaDeTipoDePersona(tipoPersona: string): string {
  return tipoPersona === 'JURIDICA' ? 'Jurídica' : 'Física';
}

export default function Clientes() {
  const { sesion } = useSesion();
  const puedeEditar = sesion?.rol === 'direccion';

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clientes, setClientes] = useState<readonly Cliente[]>([]);
  const [faltantes, setFaltantes] = useState<Readonly<Record<string, readonly string[]>> | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [soloActivos, setSoloActivos] = useState(true);

  const [edicion, setEdicion] = useState<Cliente | null>(null);
  const [formularioAbierto, setFormularioAbierto] = useState(false);
  const referenciaDelFormulario = useMostrarAlAbrir<HTMLElement>(formularioAbierto, edicion?.id);
  const [formulario, setFormulario] = useState<FormularioCliente>(FORMULARIO_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);

  async function recargar() {
    setCargando(true);
    setError(null);
    try {
      const { clientes: lista } = await listarClientes();
      setClientes(lista);
      // Aparte y sin frenar la tabla: si falla, la cartera se ve igual, sin la columna de faltantes llena.
      listarFaltantesDeClientes()
        .then(({ faltantes: f }) => setFaltantes(f))
        .catch(() => setFaltantes(null));
    } catch (motivo) {
      setError(motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    void recargar();
  }, []);

  // `coincidentes` alimenta los indicadores (que cuentan activos e inactivos);
  // `clientesFiltrados`, la tabla, además aplica «Solo activos». Mismo reparto
  // que en Vencimientos: lo que se busca recorta todo, el tilde de estado solo la tabla.
  const coincidentes = useMemo(() => {
    const termino = normalizar(busqueda.trim());
    return clientes.filter(
      (c) =>
        !termino ||
        normalizar(c.nombre).includes(termino) ||
        normalizar(c.ruc ?? '').includes(termino) ||
        (c.codigo ?? '').includes(termino),
    );
  }, [clientes, busqueda]);
  const clientesFiltrados = useMemo(
    () =>
      coincidentes
        .filter((c) => !soloActivos || c.activo)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    [coincidentes, soloActivos],
  );

  const hayBusqueda = busqueda.trim() !== '';
  const activos = coincidentes.filter((c) => c.activo).length;
  // Sobre la cartera completa, no sobre la búsqueda: el aviso es para que
  // dirección sepa cuántos clientes no tienen vencimientos calculados.
  const conRucPendiente = clientes.filter((c) => c.ruc === null && c.activo).length;
  const incompletos = faltantes ? coincidentes.filter((c) => c.activo && faltantes[c.id]).length : null;
  const textoDeDatos = (c: Cliente): string => {
    if (!c.activo) return '';
    if (!faltantes) return '';
    const falta = faltantes[c.id];
    return falta ? `Incompleto: falta ${falta.join('; ')}` : 'Completo';
  };

  /** Lo mismo que muestra la pantalla, con sus filtros: la cartera tal como queda en la tabla. */
  function reporte(): Reporte {
    return {
      titulo: 'Clientes',
      filtros: [
        hayBusqueda ? `Cliente: nombre, código o RUC con «${busqueda.trim()}»` : 'Cliente: todos',
        `Estado: ${soloActivos ? 'solo activos' : 'activos e inactivos'}`,
      ],
      hojas: [
        hoja(
          'Cartera',
          [
            { titulo: 'Código', valor: (c: Cliente) => c.codigo ?? '' },
            { titulo: 'Nombre', valor: (c) => c.nombre },
            { titulo: 'RUC', valor: (c) => c.ruc ?? TEXTO_RUC_PENDIENTE },
            { titulo: 'Tipo', valor: (c) => etiquetaDeTipoDePersona(c.tipoPersona) },
            {
              titulo: 'Canal preferido',
              valor: (c) => (c.canalPreferido ? ETIQUETA_CANAL[c.canalPreferido as CanalRecepcion] : ''),
            },
            { titulo: 'Estado', valor: (c) => (c.activo ? 'Activo' : 'Inactivo') },
            { titulo: 'Datos', valor: (c) => textoDeDatos(c) },
          ],
          clientesFiltrados,
        ),
      ],
    };
  }

  function abrirAlta() {
    setEdicion(null);
    setFormulario(FORMULARIO_VACIO);
    setErrorFormulario(null);
    setFormularioAbierto(true);
  }

  function abrirEdicion(cliente: Cliente) {
    setEdicion(cliente);
    setFormulario(aFormulario(cliente));
    setErrorFormulario(null);
    setFormularioAbierto(true);
  }

  function cerrarFormulario() {
    setFormularioAbierto(false);
    setEdicion(null);
  }

  async function manejarEnvio(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErrorFormulario(null);
    setGuardando(true);
    try {
      const ruc = vacioANulo(formulario.ruc);
      const datosComunes = {
        codigo: formulario.codigo.trim(),
        nombre: formulario.nombre.trim(),
        tipoPersona: formulario.tipoPersona,
        regimenTributario: vacioANulo(formulario.regimenTributario),
        email: vacioANulo(formulario.email),
        telefono: vacioANulo(formulario.telefono),
        canalPreferido: formulario.canalPreferido === '' ? null : formulario.canalPreferido,
        observaciones: vacioANulo(formulario.observaciones),
      };

      if (edicion) {
        // Un RUC vacío en la edición no se manda: se puede cargar o corregir,
        // no borrar (el servidor lo rechazaría).
        await actualizarCliente(edicion.id, {
          ...datosComunes,
          ...(ruc === null ? {} : { ruc }),
          activo: formulario.activo,
        });
      } else {
        await crearCliente({ ...datosComunes, ruc });
      }

      cerrarFormulario();
      await recargar();
    } catch (motivo) {
      setErrorFormulario(
        motivo instanceof ErrorDeApi ? motivo.message : 'No se pudo conectar con el servidor.',
      );
    } finally {
      setGuardando(false);
    }
  }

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
            <h1 className="text-lg font-semibold">Clientes</h1>
            <p className="mt-1 max-w-2xl text-sm text-tinta-suave">
              Cartera de EFFORT. {puedeEditar ? 'Alta y edición completas.' : 'Vista de solo lectura.'}
            </p>
          </div>
          {puedeEditar && (
            <Boton variante="primario" icono={Plus} onClick={abrirAlta}>
              Nuevo cliente
            </Boton>
          )}
        </div>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Resumen de la cartera">
          <Indicador
            etiqueta="Clientes"
            valor={coincidentes.length}
            detalle={hayBusqueda ? 'que coinciden con la búsqueda' : 'en la cartera visible'}
            tono="proceso"
          />
          <Indicador etiqueta="Activos" valor={activos} tono="completo" />
          <Indicador etiqueta="Inactivos" valor={coincidentes.length - activos} tono="pendiente" />
          {incompletos !== null && (
            <Indicador
              etiqueta="Incompletos"
              valor={incompletos}
              detalle="activos a los que les falta algún dato"
              tono="parcial"
            />
          )}
        </section>

        {puedeEditar && conRucPendiente > 0 && (
          <div
            role="status"
            className="flex items-start gap-2 rounded border border-parcial-borde bg-parcial-fondo px-4 py-3 text-sm text-parcial"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>
              <strong>
                {conRucPendiente === 1
                  ? '1 cliente activo con RUC pendiente.'
                  : `${conRucPendiente} clientes activos con RUC pendiente.`}
              </strong>{' '}
              El sistema no les calcula los vencimientos que dependen de la terminación del RUC. Cargalo con
              «Editar» apenas EFFORT lo confirme: nunca se usa un RUC inventado.
            </p>
          </div>
        )}

        <Tarjeta>
          <EncabezadoTarjeta
            titulo="Cartera"
            descripcion={`${clientesFiltrados.length} de ${clientes.length} clientes${
              hayBusqueda ? ` · búsqueda: «${busqueda.trim()}»` : ''
            }`}
            acciones={
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-tinta-suave">
                  <input
                    type="checkbox"
                    checked={soloActivos}
                    onChange={(evento) => setSoloActivos(evento.target.checked)}
                  />
                  Solo activos
                </label>
                <div className="relative">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tinta-tenue"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(evento) => setBusqueda(evento.target.value)}
                    placeholder="Buscar por nombre, código o RUC"
                    aria-label="Buscar cliente"
                    className="min-h-9 rounded border border-borde-fuerte bg-superficie py-1.5 pl-8 pr-3 text-sm text-tinta focus-visible:outline-none"
                  />
                </div>
                <BotonDescargarExcel reporte={reporte} />
              </div>
            }
          />
          <Tabla etiqueta="Cartera de clientes">
            <thead>
              <tr>
                <Th>Código</Th>
                <Th>Nombre</Th>
                <Th>RUC</Th>
                <Th>Tipo</Th>
                <Th>Canal preferido</Th>
                <Th>Estado</Th>
                <Th>Datos</Th>
                {puedeEditar && <Th>Acciones</Th>}
              </tr>
            </thead>
            <tbody>
              {clientesFiltrados.map((cliente) => (
                <tr key={cliente.id} className="hover:bg-superficie-tenue">
                  <Td className="cifra text-tinta-suave">{cliente.codigo ?? '—'}</Td>
                  <Td className="font-medium">{cliente.nombre}</Td>
                  <Td className="cifra text-tinta-suave">
                    {cliente.ruc ?? <Badge tono="parcial">{TEXTO_RUC_PENDIENTE}</Badge>}
                  </Td>
                  <Td className="text-tinta-suave">{etiquetaDeTipoDePersona(cliente.tipoPersona)}</Td>
                  <Td className="text-tinta-suave">
                    {cliente.canalPreferido
                      ? ETIQUETA_CANAL[cliente.canalPreferido as CanalRecepcion]
                      : '—'}
                  </Td>
                  <Td>
                    <Badge tono={cliente.activo ? 'completo' : 'pendiente'} conIcono={false}>
                      {cliente.activo ? 'Activo' : 'Inactivo'}
                    </Badge>
                  </Td>
                  <Td>
                    {cliente.activo && faltantes && (
                      faltantes[cliente.id] ? (
                        <div className="flex flex-col items-start gap-1">
                          <Badge tono="parcial">Incompleto</Badge>
                          <span className="text-xs text-tinta-suave">Falta: {faltantes[cliente.id]!.join('; ')}</span>
                        </div>
                      ) : (
                        <Badge tono="completo">Completo</Badge>
                      )
                    )}
                  </Td>
                  {puedeEditar && (
                    <Td>
                      <Boton
                        variante="fantasma"
                        icono={Pencil}
                        onClick={() => abrirEdicion(cliente)}
                        aria-label={`Editar ${cliente.nombre}`}
                      >
                        Editar
                      </Boton>
                    </Td>
                  )}
                </tr>
              ))}
              {clientesFiltrados.length === 0 && (
                <tr>
                  <td
                    colSpan={puedeEditar ? 8 : 7}
                    className="px-4 py-8 text-center text-sm text-tinta-tenue"
                  >
                    Ningún cliente coincide con la búsqueda.
                  </td>
                </tr>
              )}
            </tbody>
          </Tabla>
        </Tarjeta>

        {formularioAbierto && puedeEditar && (
          <Tarjeta referencia={referenciaDelFormulario} className="max-w-2xl">
            <EncabezadoTarjeta
              titulo={edicion ? `Editar — ${edicion.nombre}` : 'Nuevo cliente'}
              descripcion={
                edicion
                  ? 'Todo campo es editable, incluido el RUC. Un RUC ya cargado se corrige, no se borra.'
                  : 'El código es el número de su carpeta. Sin RUC, el cliente queda «RUC pendiente»; con RUC, se valida el dígito verificador.'
              }
            />
            <form onSubmit={manejarEnvio} className="space-y-4 px-5 py-4">
              {errorFormulario && (
                <p className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
                  {errorFormulario}
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <CampoTexto
                  id="codigo"
                  etiqueta="Código"
                  required
                  placeholder="002"
                  inputMode="numeric"
                  maxLength={3}
                  value={formulario.codigo}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, codigo: e.target.value })
                  }
                />
                <CampoTexto
                  id="nombre"
                  etiqueta="Nombre / Razón social"
                  required
                  value={formulario.nombre}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, nombre: e.target.value })
                  }
                />
                <CampoTexto
                  id="ruc"
                  etiqueta="RUC"
                  placeholder="80012345-6 (vacío = pendiente)"
                  value={formulario.ruc}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, ruc: e.target.value })
                  }
                />
                <CampoSelect
                  id="tipoPersona"
                  etiqueta="Tipo de persona"
                  opciones={OPCIONES_TIPO_PERSONA}
                  value={formulario.tipoPersona}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    setFormulario({ ...formulario, tipoPersona: e.target.value as TipoPersona })
                  }
                />
                <CampoTexto
                  id="regimenTributario"
                  etiqueta="Régimen tributario"
                  value={formulario.regimenTributario}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, regimenTributario: e.target.value })
                  }
                />
                <CampoTexto
                  id="email"
                  etiqueta="Correo"
                  type="email"
                  value={formulario.email}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, email: e.target.value })
                  }
                />
                <CampoTexto
                  id="telefono"
                  etiqueta="Teléfono"
                  value={formulario.telefono}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setFormulario({ ...formulario, telefono: e.target.value })
                  }
                />
                <CampoSelect
                  id="canalPreferido"
                  etiqueta="Canal preferido"
                  placeholder="Sin definir"
                  opciones={OPCIONES_CANAL}
                  value={formulario.canalPreferido}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    setFormulario({
                      ...formulario,
                      canalPreferido: e.target.value as CanalRecepcion | '',
                    })
                  }
                />
                {edicion && (
                  <label className="flex items-center gap-2 self-end pb-2 text-sm text-tinta-suave">
                    <input
                      type="checkbox"
                      checked={formulario.activo}
                      onChange={(e) => setFormulario({ ...formulario, activo: e.target.checked })}
                    />
                    Cliente activo
                  </label>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="observaciones" className="text-xs font-medium text-tinta-suave">
                  Observaciones
                </label>
                <textarea
                  id="observaciones"
                  rows={3}
                  value={formulario.observaciones}
                  onChange={(e) => setFormulario({ ...formulario, observaciones: e.target.value })}
                  className="rounded border border-borde-fuerte bg-superficie px-3 py-1.5 text-sm text-tinta focus-visible:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Boton variante="fantasma" type="button" onClick={cerrarFormulario} disabled={guardando}>
                  Cancelar
                </Boton>
                <Boton variante="primario" type="submit" disabled={guardando}>
                  {guardando ? 'Guardando…' : edicion ? 'Guardar cambios' : 'Crear cliente'}
                </Boton>
              </div>
            </form>
          </Tarjeta>
        )}
    </main>
  );
}
