import type { ReactNode } from 'react';

/**
 * Muestra un texto del manual con el marcado mínimo permitido: `<b>`, `<i>`
 * y `<br/>`. Todo lo demás, incluida cualquier otra etiqueta, se muestra como
 * texto literal. Nunca se interpreta HTML: se arman nodos de React.
 */
export function TextoConMarcado({ texto }: { readonly texto: string }): JSX.Element {
  const nodos: ReactNode[] = [];
  let resto = texto;
  let clave = 0;
  while (resto.length > 0) {
    const m = /<b>([^<]*)<\/b>|<i>([^<]*)<\/i>|<br\/>/.exec(resto);
    if (!m) {
      nodos.push(resto);
      break;
    }
    if (m.index > 0) nodos.push(resto.slice(0, m.index));
    if (m[1] !== undefined) nodos.push(<strong key={clave++}>{m[1]}</strong>);
    else if (m[2] !== undefined) nodos.push(<em key={clave++}>{m[2]}</em>);
    else nodos.push(<br key={clave++} />);
    resto = resto.slice(m.index + m[0].length);
  }
  return <>{nodos}</>;
}
