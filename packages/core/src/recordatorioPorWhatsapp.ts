/**
 * Recordatorio de documentación por WhatsApp (2026-12-02).
 *
 * Los recordatorios a los clientes los manda una persona (Ariana) por WhatsApp:
 * por correo, según el equipo, «no hacen caso». El sistema solo ARMA el mensaje
 * y el enlace; lo envía la persona desde su WhatsApp (REGLA 0-bis: el sistema
 * no manda nada solo). El día que Daniel dé la orden de automatizarlo con
 * WhatsApp Business, el texto sale de acá igual: cambia quién aprieta «enviar».
 */

import { NOMBRES_DE_MESES } from './filtroDeFechas.js';

/** El texto que se le manda al cliente. `periodo` es `AAAA-MM`. */
export function mensajeDeRecordatorio(datos: { readonly cliente: string; readonly periodo: string }): string {
  const [anio, mes] = datos.periodo.split('-').map(Number) as [number, number];
  const cuando = `${NOMBRES_DE_MESES[mes - 1]} ${anio}`;
  // «GARSO S.A.» ya termina en punto; «ALUSAN E.A.S» no: el saludo cierra con uno solo.
  const nombre = datos.cliente.trim();
  const saludo = nombre.endsWith('.') ? `Hola, ${nombre}` : `Hola, ${nombre}.`;
  return (
    `${saludo} Le escribimos de EFFORT: todavía no recibimos la documentación de ${cuando}. ` +
    '¿Nos la puede enviar? Muchas gracias.'
  );
}

/**
 * Número en formato internacional sin `+` (lo que pide `wa.me`), para Paraguay:
 * `0981 123 456` → `595981123456`; `981123456` → `595981123456`. Null si no hay
 * un número que se pueda usar: WhatsApp se abre igual y la persona elige el chat.
 */
export function telefonoParaWhatsapp(telefono: string | null): string | null {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  if (digitos.length < 6) return null;
  if (digitos.startsWith('595')) return digitos;
  if (digitos.startsWith('0')) return `595${digitos.slice(1)}`;
  return `595${digitos}`;
}

/** Enlace que abre WhatsApp (aplicación o web) con el texto ya escrito. */
export function enlaceDeWhatsapp(telefono: string | null, texto: string): string {
  const numero = telefonoParaWhatsapp(telefono);
  return `https://wa.me/${numero ?? ''}?text=${encodeURIComponent(texto)}`;
}
