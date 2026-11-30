# «Mis consultas»: el colaborador escribe él mismo a dirección (parte B del chat interno)

Fecha: 2026-11-30. Pedido de Daniel: «haz el tema de las consultas que debías ajustar una de las reglas para que
pueda escalar directo a mí». Primera versión (duda → Laura y Lili, error → Daniel, marca «Atiende soporte»)
descartada por Daniel por complicada: «Si tienen una duda y no está en el manual, evidentemente ni Laura ni Lili
sabrán cómo resolverlo. Por qué no facilitas y directamente si tienen una consulta pueden hacerla en sus palabras y
nos llega a nosotros. Nada de intermediarios».

## Para qué

Las dudas de uso ya las responde la **Ayuda** (parte A, publicada el 2026-11-30): busca en el manual de uso del
sistema. Lo que no está en el manual tiene que llegar a dirección **escrito por quien lo vivió, con sus palabras**,
sin que nadie lo lea, lo interprete y lo reenvíe. Hoy eso pasa por WhatsApp o de palabra, y Laura o Lili lo cargan a
mano en Seguimiento → Equipo.

## Cómo funciona

1. **Un solo tipo de consulta.** Nada de elegir entre duda y error, ni a quién mandarla.
2. **Dónde se escribe**:
   - En la **Ayuda**, abajo de los resultados y en el mensaje de «no encontré nada»: «¿No encontraste la respuesta?
     **Escribinos**».
   - En **Seguimiento → Equipo**, botón «Nueva consulta» (para quien no es dirección; dirección sigue con «Nuevo
     pedido»).
3. **El formulario**: un solo cuadro de texto, «Contanos qué necesitás o qué pasó, con tus palabras» (obligatorio)
   y, opcional, el cliente (solo de su cartera). El asunto se arma solo con el comienzo del texto.
4. **A quién llega**: a **las tres personas de dirección a la vez** (todas las de dirección activas: hoy Laura, Lili y
   Daniel). Aparece en Seguimiento → Pendientes y suma en la tarjeta «Pendientes de seguimiento» del Panel, igual que
   cualquier pedido del equipo. No hay que bajar nada de la bitácora ni revisar nada cada tanto. Sale con prioridad
   media; dirección la cambia si hace falta.
5. **Se distingue de lo que carga dirección**: la consulta muestra «Escrita por <nombre> desde el sistema» (se sabe
   porque quien la creó es el mismo que la pide).
6. **Conversación**: cualquiera de dirección responde en el hilo (como hoy). El colaborador ve la respuesta en
   Seguimiento → Equipo y puede contestar mientras la consulta está abierta o en curso. Cerrada o cancelada, se lee
   pero no se escribe («Si necesitás algo más, mandá una consulta nueva»). Cuando el último mensaje (sin
   contar notas internas) lo escribió el propio colaborador, dirección ve la insignia «Sin responder» en Equipo y en
   Pendientes: sirve igual para una consulta nueva y para una respuesta. Se calcula de los mensajes: no se guarda
   nada nuevo. (Ajuste del plan: el borrador decía «Nueva respuesta de <nombre>», que quedaba raro en una consulta
   recién creada.)
7. Todo queda en la bitácora con quién y cuándo (ya lo hacen las rutas de pedidos).

**No cambia la base de datos**: se reutiliza `PedidoDelEquipo` tal cual (vía «Mensaje»). Sin migración.

## Regla 12: la excepción

Tercera excepción, explícita en `MATRIZ` y en `rbac.test.ts` («solo dirección puede hacer cambios»): recurso nuevo
**`consulta: crear`** para todos los roles que no son dirección (incluido `solo_lectura`). Las rutas de consulta
usan **siempre** el usuario de la sesión como solicitante y como autor, nunca uno que llegue en la petición (mismo
criterio que `horas: crear`), y solo dejan responder en pedidos donde él es el solicitante. No se le da
`pedido_equipo: crear` a nadie más (eso permitiría cargar pedidos a nombre de otro). Se actualizan el comentario de
`rbac.ts`, la regla 12 de `CLAUDE.md`, «Quién ve qué» y Seguimiento en el manual, y la pregunta frecuente
«Necesito pedirle algo a dirección. ¿Cómo lo hago?» (manual PDF y Ayuda salen del mismo `generar_pdfs.py`).

## No objetivos

- Avisos fuera del sistema (correo, WhatsApp, notificación al celular): REGLA 0-bis. Si Daniel los quiere, aparte.
- Adjuntar archivos o capturas. Chat en vivo, IA, respuestas automáticas.
- Que el colaborador vea consultas de otros o notas internas.
- Tipos, ruteo o marcas de soporte (versión descartada).

## Anti-objetivos

- Que un colaborador escriba a nombre de otro o cambie algo que no sea su propia consulta.
- Que una consulta no aparezca en Pendientes.
- Que se mande cualquier correo o mensaje fuera del sistema.

## Enfoques considerados

- **Reutilizar `PedidoDelEquipo` con un permiso nuevo y rutas propias** (elegido): conversación, estados, bitácora,
  Pendientes y Panel ya existen y están probados; sin migración.
- **Tabla nueva de consultas**: duplica todo eso y dirección miraría dos lugares.
- **Darles `pedido_equipo: crear` a todos**: abre cargar pedidos a nombre de otro.

## Lo que queda al constructor

Nombres de rutas y componentes, largo del asunto automático, y el texto de confirmación después de mandar.
