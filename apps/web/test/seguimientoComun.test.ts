import { describe, expect, it } from 'vitest';

import { unirNombres } from '../src/pantallas/seguimiento/comun.js';

describe('unirNombres', () => {
  it('un nombre queda solo, dos con «y», tres o más con comas y «y»', () => {
    expect(unirNombres(['A'])).toBe('A');
    expect(unirNombres(['A', 'B'])).toBe('A y B');
    expect(unirNombres(['A', 'B', 'C'])).toBe('A, B y C');
  });
});
