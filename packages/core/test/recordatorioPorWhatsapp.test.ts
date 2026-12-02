/**
 * Recordatorio por WhatsApp (2026-12-02): el texto y el enlace. Lo envía una
 * persona; el sistema solo arma el mensaje (REGLA 0-bis).
 */

import { describe, expect, it } from 'vitest';

import { enlaceDeWhatsapp, mensajeDeRecordatorio, telefonoParaWhatsapp } from '../src/recordatorioPorWhatsapp.js';

describe('mensaje de recordatorio', () => {
  it('nombra al cliente y el mes en palabras', () => {
    expect(mensajeDeRecordatorio({ cliente: 'GARSO S.A.', periodo: '2026-12' })).toBe(
      'Hola, GARSO S.A. Le escribimos de EFFORT: todavía no recibimos la documentación de diciembre 2026. ' +
        '¿Nos la puede enviar? Muchas gracias.',
    );
  });

  it('un nombre que no termina en punto lleva uno solo', () => {
    expect(mensajeDeRecordatorio({ cliente: ' ALUSAN E.A.S ', periodo: '2026-01' })).toMatch(
      /^Hola, ALUSAN E\.A\.S\. Le escribimos de EFFORT: todavía no recibimos la documentación de enero 2026\./,
    );
  });
});

describe('teléfono para WhatsApp (Paraguay)', () => {
  it.each([
    ['0981 123 456', '595981123456'],
    ['(0981) 123-456', '595981123456'],
    ['981123456', '595981123456'],
    ['+595 981 123456', '595981123456'],
    ['595981123456', '595981123456'],
    ['021 600 000', '59521600000'],
  ])('%s → %s', (entrada, esperado) => {
    expect(telefonoParaWhatsapp(entrada)).toBe(esperado);
  });

  it.each([[null], [''], ['   '], ['sin dato'], ['12']])('%s no es un teléfono: null', (entrada) => {
    expect(telefonoParaWhatsapp(entrada)).toBeNull();
  });
});

describe('enlace de WhatsApp', () => {
  it('con teléfono abre el chat de ese número con el texto', () => {
    expect(enlaceDeWhatsapp('0981 123 456', 'Hola, ¿nos envía?')).toBe(
      'https://wa.me/595981123456?text=Hola%2C%20%C2%BFnos%20env%C3%ADa%3F',
    );
  });

  it('sin teléfono abre WhatsApp con el texto y deja elegir el contacto', () => {
    expect(enlaceDeWhatsapp(null, 'Hola')).toBe('https://wa.me/?text=Hola');
  });
});
