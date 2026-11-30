# «Mis consultas» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cualquier persona del equipo que no es dirección escriba ella misma una consulta, con sus palabras, y que les llegue a la vez a todas las personas de dirección, con conversación de ida y vuelta.

**Architecture:** Se reutiliza `PedidoDelEquipo` sin tocar la base. Un recurso de permiso nuevo, `consulta: crear` (tercera excepción de la regla 12), habilita dos rutas que usan siempre el usuario de la sesión. El repositorio expone dos datos derivados (`creadoPorUsuarioId`, `esperaRespuesta`). En la web, un formulario único (`FormularioDeConsulta`) se usa desde Seguimiento → Equipo y desde la Ayuda.

**Tech Stack:** Fastify + Zod + Prisma 6.19.3 (PostgreSQL/Supabase), React + Vite + Tailwind, Vitest, Python (`generar_pdfs.py`).

**Spec:** `docs/superpowers/specs/2026-11-30-mis-consultas-design.md`

## Global Constraints

- Todo en español: código, comentarios, nombres, textos de interfaz (regla 7 de `CLAUDE.md`).
- **Sin migración ni cambio de `schema.prisma`.** Vía del mensaje: `'MENSAJE'`. Prioridad: `'MEDIA'`. `recordarEl`: `null`.
- Solicitante, autor y `registradoPor` = **siempre** `sujeto.usuarioId`; el cuerpo de las rutas de consulta no acepta ningún id de persona (`.strict()`).
- Destinatarios = todas las personas con rol `direccion` y `activo`. Ningún nombre de persona escrito en el código.
- Nada envía correos ni mensajes fuera del sistema (REGLA 0-bis).
- El colaborador nunca ve notas internas ni consultas ajenas (ajeno = 404, igual que inexistente).
- Textos fijos: etiqueta del cuadro «Contanos qué necesitás o qué pasó, con tus palabras»; botón «Mandar»; botón de la Ayuda «Escribinos»; insignia «Sin responder»; pie de consulta cerrada «Si necesitás algo más, mandá una consulta nueva.»; línea de origen «Escrita por <nombre> desde el sistema».
- No agregar dependencias. No borrar archivos. Tests desde la raíz del repo (`npx vitest run <ruta>`).

## Review Focus

1. Un colaborador que manda `solicitanteUsuarioId`, `autorUsuarioId` o `notaInterna` en el cuerpo → 400 (el esquema es estricto), nunca se escribe a nombre de otro.
2. Un colaborador que responde en una consulta ajena → 404; en una propia ya `RESUELTO` o `CANCELADO` → 409 `consulta_cerrada`.
3. Una consulta con un cliente fuera de su cartera → 403, como en el alta de pedidos.
4. Texto con solo espacios o de más de 4000 caracteres → 400; un texto de una sola línea muy larga da un asunto de 80 caracteres como máximo sin cortar palabras a la mitad.
5. Dirección que llama a las rutas de consulta → 403 (dirección usa «Nuevo pedido»); la nota interna de dirección como último mensaje no apaga «Sin responder».

---

### Task 1: Repositorio — quién lo creó y si espera respuesta

**Files:**
- Modify: `apps/api/src/puertos-dominio.ts` (interfaz `PedidoAlmacenado`)
- Modify: `apps/api/src/repositorios/pedidosDelEquipo.ts` (`aPedido` y todas las consultas que devuelven `PedidoAlmacenado`: `crear`, `listar`, `buscar`, `cambiar`, `listarDerivadosASoporte`)
- Modify: `apps/api/test/dobles.ts` (`PedidosDelEquipoFalsos`)
- Test: `apps/api/test/integracion/pedidos-del-equipo.test.ts`

**Interfaces:**
- Produces: `PedidoAlmacenado` gana
  - `readonly creadoPorUsuarioId: string`
  - `readonly esperaRespuesta: boolean` — `true` si el mensaje **no interno** más reciente (por `creadoEn`) tiene `autorUsuarioId === registradoPorUsuarioId === pedido.solicitanteUsuarioId`. Las notas internas no cuentan (ni lo prenden ni lo apagan).

- [ ] **Step 1: Tests de integración** (mismo patrón y limpieza que el archivo):
  - `'un pedido que escribió el propio solicitante espera respuesta'`: `crear` con `registradoPorUsuarioId: ANA` y `solicitanteUsuarioId: ANA` → `pedido.creadoPorUsuarioId === ANA`, `pedido.esperaRespuesta === true`, y lo mismo en `listar(ALCANCE_DIRECCION, {})` y `buscar(id, ALCANCE_DIRECCION)`.
  - `'cargado por dirección en nombre de otro no espera respuesta'`: solicitante ANA, `registradoPorUsuarioId: LAURA` → `esperaRespuesta === false`, `creadoPorUsuarioId === LAURA`.
  - `'una respuesta de dirección lo apaga y una nota interna no'`: pedido de ANA escrito por ANA → `agregarMensaje` de LAURA (no interno) → `false`; luego mensaje de ANA (autor y registrado ANA) → `true`; luego nota interna de LAURA → sigue `true`.
- [ ] **Step 2:** Correr `npx vitest run apps/api/test/integracion/pedidos-del-equipo.test.ts` → FAIL (propiedades inexistentes). Si no hay base (`HAY_BASE_DE_DATOS` falso) se saltean: decirlo en el informe, no fingir el verde.
- [ ] **Step 3: Implementar.** En Prisma, incluir en cada consulta `mensajes: { where: { notaInterna: false }, orderBy: [{ creadoEn: 'desc' }], take: 1, select: { autorUsuarioId: true, registradoPorUsuarioId: true } }` (en `buscar`, calcularlo de la lista ya traída para no duplicar la consulta). `aPedido(fila, ultimo)` calcula `esperaRespuesta`. El doble calcula lo mismo sobre sus mensajes en memoria.
- [ ] **Step 4:** Correr el test de integración y `npx vitest run apps/api/test/seguimiento.test.ts` → PASS (la ruta existente sigue igual; `pedidoASalida` esparce el pedido, así que los dos campos nuevos salen solos).
- [ ] **Step 5: Commit** `feat(seguimiento): el pedido dice quién lo cargó y si espera respuesta`.

### Task 2: Permiso `consulta: crear` y rutas de consulta

**Files:**
- Modify: `apps/api/src/seguridad/rbac.ts` (tipo `Recurso`, `MATRIZ`, comentario de la regla 12)
- Modify: `apps/api/test/rbac.test.ts`
- Modify: `apps/api/src/rutas/seguimiento.ts`
- Test: `apps/api/test/seguimiento.test.ts` (bloque nuevo `describe('consultas del colaborador', …)`)
- Modify: `CLAUDE.md` (regla 12: «exactamente dos excepciones» → tres, agregando `consulta: crear` con su porqué)

**Interfaces:**
- Consumes: `PedidoAlmacenado.creadoPorUsuarioId`, `.esperaRespuesta` (Task 1).
- Produces:
  - `export function asuntoDeConsulta(texto: string): string` en `apps/api/src/rutas/seguimiento.ts`: primera línea no vacía, espacios colapsados, hasta 80 caracteres; si se corta, en el último espacio antes del 80 y termina en `…` (si no hay espacio, corta en 79 + `…`).
  - `POST /api/v1/seguimiento/consultas` — cuerpo `{ texto: string (1–4000, trim), clienteId?: uuid | null }` `.strict()`. 201 `{ pedido }` (misma forma que `pedidoASalida`).
  - `POST /api/v1/seguimiento/consultas/:id/mensajes` — cuerpo `{ texto }` `.strict()`. 201 `{ mensaje }` (misma forma que `mensajeASalida`).
  - `ItemDeBandeja` (pendientes) gana `esperaRespuesta: boolean` (`false` en `CLIENTE`).

- [ ] **Step 1: Tests de permisos** en `rbac.test.ts`: `EXCEPCIONES` suma `'consulta|crear'`; el test «exactamente estas» pasa a esperar, además de las actuales, `consulta|crear` para `auxiliar`, `coordinador`, `responsable`, `revisor_balance` **y** `solo_lectura`; nuevo `it('dirección no usa consulta: carga pedidos')` → `puede(direccion,'consulta','crear') === false`.
- [ ] **Step 2: Tests de rutas** (con los dobles, patrón del archivo, TOTP y `await activarCsrfEnInject`):
  - `'un colaborador manda una consulta y les llega a toda dirección'` → 201; `pedido.solicitanteUsuarioId === creadoPorUsuarioId ===` el colaborador; `destinatarioUsuarioIds` = ids de todas las de dirección activas (ninguna inactiva); `prioridad 'MEDIA'`; el primer mensaje tiene `canal 'MENSAJE'`, autor y `registradoPor` el colaborador; aparece en `GET /api/v1/seguimiento/pendientes` de dirección con `esperaRespuesta: true`; hay un evento `PEDIDO_EQUIPO_CREADO` en la bitácora.
  - `'el asunto se arma del texto'`: `asuntoDeConsulta('  hola\n\nsegunda')` → `'hola'`; un texto de 200 caracteres sin saltos → largo ≤ 80, termina en `'…'`, no corta una palabra.
  - Review Focus 1: cuerpo con `solicitanteUsuarioId` / `autorUsuarioId` / `notaInterna` → 400.
  - Review Focus 3: `clienteId` fuera de su cartera → 403.
  - Review Focus 4: texto `'   '` → 400; 4001 caracteres → 400.
  - Review Focus 5: dirección → 403 en las dos rutas.
  - `'responde en su consulta abierta'` → 201, mensaje no interno con autor el colaborador; Review Focus 2: consulta ajena → 404; propia `RESUELTO` o `CANCELADO` → 409 con código `consulta_cerrada`.
- [ ] **Step 3:** Correr `npx vitest run apps/api/test/rbac.test.ts apps/api/test/seguimiento.test.ts` → FAIL.
- [ ] **Step 4: Implementar.** `consulta: ['crear']` en los cinco roles que no son dirección. Rutas con `autorizar(peticion, 'consulta', 'crear')`; `exigirPermiso(sujeto, 'consulta', 'crear', clienteId)` si hay cliente; `validarCliente`; destinatarios de `cargarUsuarios`; si no hay ninguna persona de dirección activa → 409 `sin_destinatarios`. Responder: `buscar(id, { soloDe: sujeto.usuarioId })`. Bitácora: `PEDIDO_EQUIPO_CREADO` (con `datosDespues.origen: 'consulta'`) y `PEDIDO_EQUIPO_MENSAJE`, como las rutas vecinas. Actualizar el comentario de cabecera del archivo («solo dirección escribe» ya no es exacto) y el de la regla 12 en `rbac.ts`.
- [ ] **Step 5:** Correr los dos archivos → PASS. Correr `npx vitest run apps/api` → sin fallos nuevos (si algo falla por red, decirlo: lección 15).
- [ ] **Step 6: Commit** `feat(seguimiento): el colaborador manda su consulta (regla 12, tercera excepción)`.

### Task 3: Web — «Nueva consulta», responder y «Sin responder»

**Files:**
- Modify: `apps/web/src/api/seguimiento.ts`
- Create: `apps/web/src/pantallas/seguimiento/FormularioDeConsulta.tsx`
- Modify: `apps/web/src/pantallas/seguimiento/Equipo.tsx`, `DetalleDePedido.tsx`, `Pendientes.tsx`
- Test: `apps/web/test/SeguimientoEquipo.test.tsx` (o `Seguimiento.test.tsx`, donde ya se prueban estas pantallas)

**Interfaces:**
- Consumes: rutas y campos de Task 2.
- Produces:
  - `crearConsulta(datos: { texto: string; clienteId: string | null }): Promise<{ pedido: PedidoDelEquipo }>`
  - `responderConsulta(id: string, texto: string): Promise<{ mensaje: MensajeDePedido }>`
  - `PedidoDelEquipo` gana `creadoPorUsuarioId: string` y `esperaRespuesta: boolean`; `ItemDeBandeja` gana `esperaRespuesta: boolean`.
  - `export function FormularioDeConsulta(props: { readonly alMandar?: (pedido: PedidoDelEquipo) => void; readonly alCancelar?: () => void }): JSX.Element` — cuadro de texto con la etiqueta fija, selector de cliente opcional («Sin cliente» por defecto; lista de `listarClientes()`), botón «Mandar» deshabilitado con texto vacío o mientras envía. Al mandar bien muestra «Listo: les llegó a {destinatarioNombres unidos con ", " y " y "}. La respuesta la vas a ver en Seguimiento → Equipo.» Error del servidor: mensaje visible con `role="alert"`, el texto escrito no se pierde.

- [ ] **Step 1: Tests**:
  - `'un colaborador ve «Nueva consulta», la manda y la ve en su lista'`: sesión `responsable`; botón «Nueva consulta» visible; escribir y «Mandar» llama a `POST /api/v1/seguimiento/consultas` con `{ texto, clienteId: null }`; aparece «Listo: les llegó a …» con los nombres que devolvió el servidor; la lista se recarga.
  - `'dirección no ve «Nueva consulta»'` (sigue viendo «Nuevo pedido»).
  - `'el colaborador responde en su consulta abierta y no en una cerrada'`: en una `ABIERTO` hay cuadro «Responder» que llama a `/consultas/:id/mensajes`; en una `RESUELTO` no hay cuadro y está el pie fijo.
  - `'dirección ve «Sin responder» y «Escrita por … desde el sistema»'`: con `esperaRespuesta: true` la insignia aparece en la fila de Equipo y en la de Pendientes; en el detalle, con `creadoPorUsuarioId === solicitanteUsuarioId`, la línea de origen.
  - `'si falla el envío, el texto queda y se ve el error'`.
- [ ] **Step 2:** Correr el archivo de test → FAIL.
- [ ] **Step 3: Implementar.** En `DetalleDePedido`, el cuadro de respuesta del colaborador es aparte del formulario de dirección (que pide autor, vía y nota interna): un solo cuadro y «Mandar». Respetar la lección 16 (no anidar marcado nuevo en primitivos de `ui/`).
- [ ] **Step 4:** Correr el archivo, `npx vitest run apps/web` y `npx tsc --noEmit -p apps/web` → PASS (timeouts bajo carga: correr el archivo solo y decirlo).
- [ ] **Step 5: Commit** `feat(seguimiento): «Nueva consulta», responder y «Sin responder» en pantalla`.

### Task 4: Ayuda «Escribinos» y manual al día

**Files:**
- Modify: `apps/web/src/ayuda/ContenidoDeAyuda.tsx`
- Modify: `apps/web/test/Ayuda.test.tsx`
- Modify: el generador `generar_pdfs.py` (buscar su ruta en el repo) y los regenerados `apps/web/src/ayuda/manual.json`, `docs/manual/Manual de uso - EFFORT Control 360.pdf`
- Test: `apps/web/test/ayudaManual.test.ts` (ya existente: debe seguir en verde)

**Interfaces:**
- Consumes: `FormularioDeConsulta` (Task 3), `useSesion` (`apps/web/src/contexts/SesionContext.js`).

- [ ] **Step 1: Tests** en `Ayuda.test.tsx`:
  - `'sin resultados, un colaborador ve «Escribinos» y manda la consulta desde la Ayuda'`: el mensaje pasa a ser «No encontré nada para «…». Probá con otras palabras o escribinos.» seguido del botón «Escribinos»; al apretarlo aparece el formulario (etiqueta fija) dentro de la Ayuda.
  - `'con resultados, abajo está «¿No encontraste la respuesta? Escribinos»'`.
  - `'dirección no ve «Escribinos»'` (y su mensaje sin resultados dice «Probá con otras palabras.»).
  - Ajustar los tests existentes que fijaban «preguntale a Laura o Lili».
- [ ] **Step 2:** Correr `npx vitest run apps/web/test/Ayuda.test.tsx` → FAIL.
- [ ] **Step 3: Implementar** en `ContenidoDeAyuda` (sirve para la pantalla Ayuda y para el panel «?»).
- [ ] **Step 4: Manual.** En `generar_pdfs.py`: la pregunta frecuente «Necesito pedirle algo a dirección. ¿Cómo lo hago?» pasa a explicar «Nueva consulta» / «Escribinos» (les llega a toda dirección a la vez, la respuesta se ve en Seguimiento → Equipo, se puede contestar mientras está abierta); la sección de Seguimiento → Equipo y «Quién ve qué» dicen que cualquiera puede mandar su propia consulta y contestar en ella. No afirmar nada que el código no haga (lección 22). Regenerar; si el PDF de la Guía solo cambió metadata, `git checkout` de ese PDF; no commitear `docs/manual/imagenes/_recortes/`.
- [ ] **Step 5:** Correr `npx vitest run apps/web/test/Ayuda.test.tsx apps/web/test/ayudaManual.test.ts apps/web/test/ayudaBuscar.test.ts`, `npx tsc --noEmit -p apps/web` y `npm run build -w apps/web` → PASS.
- [ ] **Step 6: Commit** `feat(ayuda): «Escribinos» manda una consulta desde la Ayuda; manual al día`.
