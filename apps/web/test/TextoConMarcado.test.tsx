import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TextoConMarcado } from '../src/ayuda/TextoConMarcado.js';

describe('TextoConMarcado', () => {
  it('<b> pasa a <strong>', () => {
    const { container } = render(<TextoConMarcado texto="<b>Hola</b> mundo" />);
    const fuertes = container.querySelectorAll('strong');
    expect(fuertes).toHaveLength(1);
    expect(fuertes[0]?.textContent).toBe('Hola');
    expect(container.textContent).toBe('Hola mundo');
  });

  it('<br/> pasa a <br>', () => {
    const { container } = render(<TextoConMarcado texto="a<br/>b" />);
    expect(container.querySelectorAll('br')).toHaveLength(1);
  });

  it('<i> pasa a <em>', () => {
    const { container } = render(<TextoConMarcado texto="<i>x</i>" />);
    expect(container.querySelector('em')?.textContent).toBe('x');
  });

  it('una etiqueta no permitida se ve como texto y no se ejecuta', () => {
    const { container } = render(<TextoConMarcado texto="<script>alert(1)</script>" />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });

  it('una etiqueta sin cerrar queda como texto', () => {
    const { container } = render(<TextoConMarcado texto="<b>sin cerrar" />);
    expect(container.querySelector('strong')).toBeNull();
    expect(container.textContent).toBe('<b>sin cerrar');
  });
});
