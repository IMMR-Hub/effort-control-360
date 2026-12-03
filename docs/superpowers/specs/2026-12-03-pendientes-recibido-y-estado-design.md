# Pendientes: «Recibido» y «Estado» en los pedidos de documentación — diseño corto

**Fecha:** 2026-12-03. **Pedido de Daniel:** en Pendientes, en vez de «Reagendar» y «Cerrar», un botón
«Recibido» y un estado que diga lo que sale del seguimiento: «En espera», «Va a traer», «Retirar», «No
contesta». Aprobó la propuesta: «Sí, armalo», con que lo usen dirección y quien tenga la marca de Ariana.

## Por qué

En Pendientes, cada pedido de documentación a un cliente tenía solo «Reagendar» y «Cerrar» («Cerrada a
mano»). No había forma de decir «llegó» (el estado `ENTREGADA` existía en el servidor, pero ningún botón lo
usaba) ni de anotar en qué quedó el seguimiento. Ariana, que hace los recordatorios, no podía tocar nada.

## Qué se construye

1. **«Recibido»** (botón principal de cada pedido a un cliente): pide confirmar («Queda como entregada y
   sale de Pendientes») y cierra la solicitud como `ENTREGADA` con la ruta que ya existe
   (`POST /solicitudes-documentacion/:id/cerrar`). Bitácora `solicitud.cerrada`, como hoy.
2. **«Estado»** (selector): «Sin estado», «En espera», «Va a traer», «Retirar», «No contesta». Se guarda en
   la solicitud (`situacion`, `situacion_en`, `situacion_por_usuario_id`; migración a mano, columnas nulas,
   no toca filas) con `POST /solicitudes-documentacion/:id/situacion`. Bitácora nueva
   `solicitud.situacion_cambiada` con el antes y el después. La fila muestra «Va a traer · Ariana Campos,
   03/12». No cambia el estado de la solicitud, la prioridad ni los avisos, y no envía nada.
3. **«Reagendar» y «Cerrar»** quedan, como acciones secundarias, solo para dirección.

## Quién

- Dirección: todo (`solicitud: cerrar` y `solicitud: editar` en la matriz).
- Quien tenga la marca «Manda recordatorios a clientes» (`usuario.envia_recordatorios`): «Recibido» (solo
  `ENTREGADA`, nunca «Cerrada a mano») y «Estado». Amplía la cuarta excepción de la regla 12, por persona,
  como el recordatorio por WhatsApp. Sin la marca: 403. Siempre dentro de su cartera (fuera: 404).
- Una solicitud ya cerrada: 409 en las dos rutas.

## Decisión distinta de lo que se propuso en el chat

Se había dicho que cada estado «queda registrado como contacto». No se hace así: un contacto exige la vía
(llamada, WhatsApp…) y el estado no la sabe, y un contacto inventado ensucia la evidencia ante un reclamo.
Queda en la solicitud (quién y cuándo, a la vista en la fila) y en la bitácora (historial completo). Los
contactos se siguen registrando con «Registrar contacto» o el botón «WhatsApp».

## Fuera de alcance

Mostrar el estado en Seguimiento → Clientes; estados para los pedidos del equipo; filtros por estado.

## Pruebas

API: las dos rutas con dirección, con la marca, sin la marca (403), fuera de cartera (404), cerrada (409),
«Cerrada a mano» con la marca (403), valor inválido (400); la bandeja trae el estado con el nombre.
Integración: la columna nueva se guarda y vuelve. Web: «Recibido» confirma y llama a cerrar con
`ENTREGADA`; el selector manda el estado; la fila lo muestra; con la marca se ven solo «Recibido» y
«Estado»; sin permiso, nada.
