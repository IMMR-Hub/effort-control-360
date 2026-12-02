# «Pedir No aplica»: el colaborador lo pide, dirección lo aprueba con un clic

Fecha: 2026-12-02. Pedido de Daniel en la reunión con el equipo: «Ese botón de no aplica se les puede habilitar
también a los colaboradores o deben solicitarle directamente a Laura o Lili que lo hagan por seguridad?». Propuesta
aceptada («Sí, hacelo»): el colaborador lo pide con motivo obligatorio, le llega a dirección y lo aprueba con un clic.

## Para qué

«No aplica» saca una obligación del radar y de las alertas. Si se marca por error, nadie se entera hasta la multa: por
eso sigue siendo solo de dirección (regla 12). Pero quien conoce al cliente es el colaborador (Ganadera Indiana, el
anticipo de IRE que «no aplica»), y hoy tiene que avisar por WhatsApp o de palabra.

## Cómo funciona

1. **Colaborador** (todo rol que no es dirección, con el cliente en su cartera): en Vencimientos, cada obligación
   pendiente tiene «Pedir No aplica». Pide el motivo (obligatorio, mismas reglas que el «No aplica» de dirección).
2. **El pedido es una consulta** («Mis consultas», `PedidoDelEquipo`): les llega a todas las personas de dirección
   activas, aparece en Seguimiento → Pendientes y en la tarjeta del Panel, con conversación de ida y vuelta. Asunto
   `Pedido de «No aplica»: <descripción del vencimiento>`, cliente del vencimiento, primer mensaje = el motivo.
   Nueva columna `pedido_del_equipo.vencimiento_id` (nula, con clave foránea): es lo que lo distingue de una consulta
   común y lo único que cambia en la base.
3. **Mientras está abierto**, la fila del vencimiento dice «No aplica pedido» (para todos) y el colaborador no puede
   pedirlo de nuevo (409).
4. **Dirección** abre el pedido y aprieta «Aprobar No aplica»: el vencimiento pasa a `NO_APLICA` con el motivo del
   colaborador en la bitácora (quién lo pidió, quién lo aprobó, el pedido), el hilo recibe «Aprobado: la obligación
   quedó como «No aplica».» y el pedido queda resuelto. Si la obligación ya estaba como «No aplica» (dirección la
   marcó directo), aprobar solo resuelve el pedido. Si ya figura presentada, 409.
5. **Rechazar** no es un botón nuevo: dirección contesta en el hilo y cancela el pedido con motivo, como cualquier
   consulta. El colaborador lo ve en Seguimiento → Equipo.

## No objetivos

- Que el colaborador marque «No aplica» sin aprobación. Avisos fuera del sistema (REGLA 0-bis).
- Pedir «Presentar» o «Prórroga» del mismo modo (si sirve, después).

## Enfoques considerados

- **Consulta con `vencimiento_id`** (elegido): reutiliza Pendientes, Panel, conversación y bitácora de «Mis
  consultas»; una columna nueva.
- **Columnas de «pedido» en `vencimiento`**: dirección tendría que mirar Vencimientos además de Pendientes, y no hay
  conversación para preguntar o rechazar.
- **Darles «No aplica» directo**: descartado por Daniel y por la regla 12.

## Decisiones del constructor (Claude)

Nombres de rutas: `POST /api/v1/vencimientos/:id/pedir-no-aplica` (permiso `consulta: crear` sobre el cliente) y
`POST /api/v1/seguimiento/pedidos-equipo/:id/aprobar-no-aplica` (`vencimiento: editar` y `pedido_equipo: editar`).
