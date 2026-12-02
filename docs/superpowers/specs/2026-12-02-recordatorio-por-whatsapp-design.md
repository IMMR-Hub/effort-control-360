# Recordatorio de documentación por WhatsApp (botón; el envío lo hace una persona)

Fecha: 2026-12-02. Pedido de Daniel después de la reunión con el equipo: los recordatorios a los clientes para que
entreguen la documentación los manda **una sola persona, Ariana Campos, por WhatsApp** («por correo en teoría no
hacen caso»). «Hacé el botón de WhatsApp para los recordatorios.» Decisiones de Daniel:

- «Lo deben ver Ariana, Laura, Lili y yo. Solo nosotros 3 podemos asignar o dar de baja a quien más pueda hacer eso.»
- «Cuando tengamos definido todos los números y cómo hacer el envío por WhatsApp, lo haremos automatizado. Yo daré
  la orden para iniciar eso.» → El sistema NO envía nada (REGLA 0-bis). El envío automático (WhatsApp Business) es
  otra etapa, solo con orden expresa de Daniel.

## Cómo funciona

1. **Marca por persona «Manda recordatorios a clientes»** (`usuario.envia_recordatorios`, falso por defecto). La
   prenden o apagan solo Laura, Lili y Daniel, en Equipo → Editar (`usuario: editar`, solo dirección). Hoy: Ariana.
2. **Botón «WhatsApp»** en Seguimiento → Clientes, en cada cliente que no entregó. Lo ven dirección y quien tiene la
   marca. Abre WhatsApp con el mensaje ya escrito:
   «Hola, <cliente>. Le escribimos de EFFORT: todavía no recibimos la documentación de <mes año>. ¿Nos la puede
   enviar? Muchas gracias.»
   Con teléfono cargado en la ficha del cliente abre su chat; sin teléfono (hoy ninguno de los 88 lo tiene), WhatsApp
   pide elegir el contacto. Paraguay: `0981…` → `595981…`.
3. **«¿Lo mandaste?»**: al volver, la pantalla pregunta. «Sí, lo mandé» registra un contacto WhatsApp saliente,
   manual, atado a la solicitud, con «Recordatorio de documentación por WhatsApp», la hora y quién; suma un aviso a la
   solicitud (columna «Avisos» y constancia de gestión) y queda en la bitácora. «No» no registra nada.
4. **Quién ve a quién:** la marca no cambia la cartera. Para que Ariana vea los 88 clientes, dirección le prende
   «Ve todos los clientes» (ya existe, solo lectura).

## Regla 12: cuarta excepción, por persona

Ruta `POST /api/v1/solicitudes-documentacion/:id/recordatorio-whatsapp`: la acepta dirección (`contacto: crear`) o
quien tiene la marca. Solo crea ESE contacto (canal, dirección, origen y texto fijos; usuario de la sesión); no edita
ni borra nada. La solicitud tiene que estar en la cartera de quien lo pide y no entregada. No está en `MATRIZ` porque
es por persona y no por rol; la cubren pruebas propias (sin marca, 403) y queda escrita en `CLAUDE.md`.

## No objetivos

- Envío automático, WhatsApp Business API, mensajes a números sin intervención humana (orden de Daniel).
- Plantillas editables desde la pantalla (si hace falta, después). Cargar los teléfonos (lo hace el equipo).

## Enfoques considerados

- **Marca por persona** (elegido): «solo ella», y dirección decide quién.
- **`contacto: crear` para todo el rol responsable**: seis personas con un permiso que hoy usa una.
