# «Mis consultas»: el colaborador escribe él mismo a dirección (parte B del chat interno)

Fecha: 2026-11-30. Pedido de Daniel: «haz el tema de las consultas que debías ajustar una de las reglas para que
pueda escalar directo a mí». Forma elegida por Daniel: «Adelante con tu recomendación», que es **el colaborador elige
el tipo**: una duda de uso va a Laura y Lili; un error del sistema va directo a Daniel.

## Para qué

Hoy, si alguien del equipo tiene una duda o encuentra una falla, se lo dice a Laura o Lili por WhatsApp o en persona,
y ellas lo cargan a mano en Seguimiento → Equipo. La ayuda 24/7 (parte A, publicada el 2026-11-30) termina diciendo
«preguntale a Laura o Lili». Con esto el colaborador lo escribe él mismo, desde el sistema, y queda registrado
con su nombre y su fecha. Los errores le llegan a Daniel sin pasar por nadie.

## Lo que ya existe y se reutiliza

Seguimiento → Equipo ya modela exactamente esto: `PedidoDelEquipo` es un «pedido de un colaborador a dirección»,
con solicitante, destinatarios (personas de dirección), prioridad, estado, conversación (`MensajeDePedido`, que
nunca se borra ni se edita), notas internas que el colaborador no ve, y «Derivar a soporte» (la pestaña
«Soporte», que es la lista que mira Daniel). Un colaborador ya ve **solo sus pedidos** (`alcanceDe` →
`soloDe: sujeto.usuarioId`). Lo único que falta es que el colaborador pueda **crearlo y responder** él mismo.
Hoy lo carga dirección en su nombre.

## Objetivos

1. **Botón «Nueva consulta»** en Seguimiento → Equipo para quien no es dirección (dirección sigue con su «Nuevo
   pedido» de siempre). El formulario pide:
   - **Tipo**: «Tengo una duda de cómo usar el sistema» o «Algo anda mal (un error)».
   - **Asunto** (obligatorio) y **qué pasó / qué necesitás** (texto, obligatorio).
   - **Cliente** (opcional, solo de su cartera, la misma regla que ya filtra el alta).
   - Nada más. No elige destinatarios, prioridad, «Recordar el» ni vía: eso lo decide el sistema o dirección.
2. **A quién llega:**
   - **Duda** → destinatarios: las personas de dirección activas que **no** atienden soporte (hoy: Laura y Lili).
   - **Error** → destinatarios: las que atienden soporte (hoy: Daniel), y el pedido nace **ya derivado a soporte**,
     así aparece en la pestaña «Soporte».
   - Si no hubiera nadie marcado en un grupo, va a todas las personas de dirección activas: una consulta nunca se
     queda sin destinatario.
3. **Quién atiende soporte**: una marca por usuario («Atiende soporte»), que dirección prende o apaga en la pantalla
   Equipo, junto al resto de los datos de la persona. Se publica con Daniel marcado. No se escribe el nombre de nadie
   en el código.
4. **El colaborador puede responder** en la conversación de sus propias consultas (no en las de otros, nunca notas
   internas). No puede cambiar estado, prioridad, destinatarios ni cancelar: eso sigue siendo de dirección.
5. **Vía «Desde el sistema»**: valor nuevo de `CanalContacto` (`SISTEMA`), para que la conversación diga la verdad
   sobre cómo llegó. Hoy las vías son llamada, mensaje, WhatsApp, correo y presencial.
6. **Cómo le llega a dirección**: igual que cualquier pedido del equipo. Aparece en Seguimiento → Pendientes y suma
   en la tarjeta «Pendientes de seguimiento» del Panel; los errores, además, en la pestaña «Soporte». No hay que
   bajar nada de la bitácora ni revisar nada «cada X tiempo».
7. **La ayuda apunta acá**: el mensaje de «no encontré nada» cambia de «preguntale a Laura o Lili» a ofrecer el
   botón «Mandar una consulta». La pregunta frecuente «Necesito pedirle algo a dirección. ¿Cómo lo hago?» y la
   sección de Seguimiento del manual se actualizan (manual PDF y ayuda salen del mismo `generar_pdfs.py`).
8. Todo queda en la bitácora con quién y cuándo (ya lo hacen las rutas de pedidos).

## Regla 12: la excepción

Se agrega una **tercera** excepción, explícita, en `MATRIZ` y en `rbac.test.ts` («solo dirección puede hacer
cambios»): un recurso nuevo **`consulta: crear`** para todos los roles. No se le da `pedido_equipo: crear` a nadie
más, porque eso permitiría cargar pedidos en nombre de otra persona. Las rutas de consulta usan **siempre** el
usuario de la sesión como solicitante y como autor (mismo criterio que `horas: crear`, regla 10), nunca uno que llegue
en la petición. Se actualiza el comentario de `rbac.ts`, la regla 12 de `CLAUDE.md` y la sección «Quién ve qué» del
manual.

## No objetivos

- Avisos fuera del sistema (correo, WhatsApp, notificación al celular): chocan con la REGLA 0-bis. Si Daniel los
  quiere, se deciden aparte.
- Que el colaborador adjunte archivos o capturas de pantalla.
- Chat en vivo, IA, respuestas automáticas.
- Que el colaborador vea las consultas de otros.

## Anti-objetivos (aunque funcione, sería un fracaso)

- Que un colaborador pueda escribir algo a nombre de otra persona, o cambiar algo que no sea su propia consulta.
- Que una consulta quede sin destinatario o no aparezca en Pendientes.
- Que se mande cualquier correo o mensaje fuera del sistema.
- Que el colaborador vea una nota interna de dirección.

## Enfoques considerados

- **Reutilizar `PedidoDelEquipo`** con un recurso de permiso nuevo y rutas propias (elegido): todo lo de
  conversación, estados, bitácora, Pendientes y Panel ya existe y ya está probado; el cambio es chico y no se duplica
  nada.
- **Tabla nueva de consultas**: duplicaría la conversación, los estados, la bandeja y la tarjeta del Panel, y
  dirección tendría que mirar dos lugares.
- **Darles `pedido_equipo: crear` a todos**: lo más corto, pero abre cargar pedidos a nombre de otro y mezcla la
  excepción con un recurso que hoy es de dirección.

## Restricciones

- Cambia la base: un valor de enum (`SISTEMA`) y una columna (`usuario.atiende_soporte`, booleano, falso por
  defecto). Migración escrita a mano y aplicada con `migrate deploy`, con respaldo antes y en el orden respaldar →
  migrar → publicar (lección 12). Marcar a Daniel es un `UPDATE` de una fila con `WHERE` por id, aparte, con la
  salida a la vista.
- Nada se publica con alguien conectado (regla de Daniel).
- Todo en español; ninguna cifra a mano.

## Decisiones tomadas por Claude (a revisar por Daniel)

Salieron de la lectura del diseño por un constructor que no participó de la conversación.

1. **Los destinatarios dicen a quién va dirigida, no esconden nada.** Laura, Lili y Daniel siguen viendo todo en
   Seguimiento, como hoy («dirección ve todo»). Lo que cambia es a nombre de quién figura y que los errores están en
   la pestaña «Soporte». Esconder los errores a Laura y Lili sería otra regla de visibilidad que nadie pidió.
2. **Responder**: el colaborador responde mientras la consulta está abierta o en curso. Cuando ya está resuelta o
   cancelada, la conversación se ve pero no se puede escribir, y el pie dice «Si necesitás algo más, mandá una
   consulta nueva». Para que dirección se entere de una respuesta, la consulta muestra **«Nueva respuesta de
   <nombre>»** en Equipo y en Pendientes cuando el último mensaje es del colaborador. Se calcula de los mensajes:
   no hace falta guardar nada nuevo.
3. **«Sus consultas» son todos los pedidos donde él es el solicitante**, también los que dirección cargó en su nombre
   por WhatsApp o llamada. Ya los ve hoy, y así puede contestar en el mismo hilo.
4. **Prioridad automática**: un error nace **alta** y una duda **media**. Dirección la cambia después si hace falta.
5. **Quién tiene `consulta: crear`**: todos los roles que no son dirección, incluido `solo_lectura` (una persona que
   solo mira también puede tener una duda). Dirección no la necesita: tiene «Nuevo pedido».
6. **«Desde el sistema» no se puede elegir a mano**: no aparece en los formularios de dirección ni en los contactos
   con clientes, y las rutas existentes lo rechazan. Solo lo pone la ruta de consultas.
7. **«Atiende soporte»** solo se puede prender en personas de dirección. Cambiarlo queda en la bitácora como cualquier
   cambio de un usuario. Si todos lo tuvieran prendido, las dudas irían a todos (la regla de nunca quedarse sin
   destinatario).

## Lo que queda al constructor

Los nombres de rutas y de componentes, dónde va exactamente el interruptor «Atiende soporte» en Equipo, y el texto
de confirmación después de mandar la consulta.
