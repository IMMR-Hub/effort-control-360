/**
 * «Nueva consulta»: cualquier persona que no es de dirección le escribe a
 * dirección lo que necesita o lo que pasó (regla 12: `consulta: crear`).
 *
 * Quién la manda y a quién le llega lo decide el servidor (la sesión y
 * dirección): acá solo van el texto y, si hay, el cliente relacionado.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';

import { Boton, CampoSelect } from '../../ui/Primitivos.jsx';
import { listarClientes, type Cliente } from '../../api/clientes.js';
import { crearConsulta, type PedidoDelEquipo } from '../../api/seguimiento.js';
import { mensajeDeError, unirNombres } from './comun.js';

const CLASE_AREA =
  'rounded border border-borde-fuerte bg-superficie px-3 py-1.5 text-sm text-tinta focus-visible:outline-none';

export function FormularioDeConsulta({
  alMandar,
  alCancelar,
}: {
  readonly alMandar?: (pedido: PedidoDelEquipo) => void;
  readonly alCancelar?: () => void;
}) {
  const [clientes, setClientes] = useState<readonly Cliente[]>([]);
  const [clienteId, setClienteId] = useState('');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    listarClientes()
      .then(({ clientes: lista }) => {
        if (vigente) setClientes(lista);
      })
      .catch(() => {
        // Sin la lista se puede mandar igual una consulta sin cliente.
      });
    return () => {
      vigente = false;
    };
  }, []);

  const opciones = useMemo(
    () => [
      { valor: '', etiqueta: 'Sin cliente' },
      ...clientes.filter((c) => c.activo).map((c) => ({ valor: c.id, etiqueta: c.nombre })),
    ],
    [clientes],
  );

  async function mandar(evento: FormEvent) {
    evento.preventDefault();
    const limpio = texto.trim();
    if (limpio === '' || enviando) return;
    setEnviando(true);
    setError(null);
    setListo(null);
    try {
      const { pedido } = await crearConsulta({ texto: limpio, clienteId: clienteId === '' ? null : clienteId });
      setTexto('');
      setClienteId('');
      setListo(
        `Listo: les llegó a ${unirNombres(pedido.destinatarioNombres)}. La respuesta la vas a ver en Seguimiento → Equipo.`,
      );
      alMandar?.(pedido);
    } catch (motivo) {
      // El texto escrito se queda: solo se avisa qué pasó.
      setError(mensajeDeError(motivo));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void mandar(e)}
      className="space-y-4 border-b border-borde px-5 py-4"
      aria-label="Nueva consulta"
    >
      {error && (
        <p role="alert" className="rounded border border-critico-borde bg-critico-fondo px-3 py-2 text-sm text-critico">
          {error}
        </p>
      )}
      {listo && (
        <p role="status" className="rounded border border-borde bg-superficie-tenue px-3 py-2 text-sm text-tinta-suave">
          {listo}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="consultaTexto" className="text-xs font-medium text-tinta-suave">
          Contanos qué necesitás o qué pasó, con tus palabras
        </label>
        <textarea
          id="consultaTexto"
          rows={4}
          maxLength={4000}
          disabled={enviando}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className={CLASE_AREA}
        />
      </div>
      <CampoSelect
        id="consultaCliente"
        etiqueta="Cliente relacionado (opcional)"
        opciones={opciones}
        disabled={enviando}
        value={clienteId}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setClienteId(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        {alCancelar && (
          <Boton variante="fantasma" disabled={enviando} onClick={alCancelar}>
            Cerrar
          </Boton>
        )}
        <Boton variante="primario" type="submit" disabled={enviando || texto.trim() === ''}>
          {enviando ? 'Mandando…' : 'Mandar'}
        </Boton>
      </div>
    </form>
  );
}
