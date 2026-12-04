# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Convenciones de commit

Los commits se firman como si los hubiera hecho el usuario: **sin** trailer
`Co-Authored-By` ni ninguna otra mencion a Claude o a IA en el mensaje. El
autor de git ya es el del usuario (`git config user.name`/`user.email`); no lo
sobrescribas.

## Estructura del repositorio

Una carpeta de codigo y varias de apoyo, sin workspace que las una:

- **`site/`** - **todo el sitio**. Next.js 16 (App Router) con `output: 'export'`,
  las 38 paginas estaticas (39 desde el 09/12/2026), las tres Netlify Functions (contacto, calculadora y
  receptor de informes CSP) y el motor PBCG. Aqui ocurre todo el desarrollo.
- **`contracts/`** - contrato de ingestion para EspoCRM, mapeo de enums y los
  vectores de oro del PBCG, compartidos con el servicio local de importacion, que
  es externo a este repositorio.
- **`docs/`** - especificacion (`ISNLA-DOC-XXXX-YY-...`). No se compila.
  **`docs/*.xlsx` esta en `.gitignore`**: contiene tarifas y datos reales de
  clientes. Y `docs/*-metadata-*.md`, que puede llevar claves de API.
- **`index.html`** (raiz) - pagina «En Construccion». Es lo que sirve el dominio
  hoy. No comparte codigo con nada y no entra en ningun build.
- **`Dockerfile` + `docker-compose.yml`** (raiz) - **servidor de revision
  interno**, no el despliegue. Compila `site/` dentro de la imagen y sirve `out/`
  mas las funciones con `scripts/static-server.mjs`. Va con
  `PREVIEW_NOINDEX=1` y sin las credenciales de Microsoft (`MS_*`), asi que los formularios calculan de
  verdad y avisan en pantalla de que no han registrado ni enviado nada.
  **Solo red interna**: lleva contenido sin aprobar y texto legal sin revisar.
- **`claves/`** - material criptografico. **Nunca en git** (ver `.gitignore`).

El despliegue de produccion lo hace **Netlify** desde `site/netlify.toml`.

### Dentro de `site/`

```text
site/
├── src/                  Next.js. NO puede importar de pbcg/ ni de netlify/
│   ├── app/              layout raiz, la ruta atrapatodo y la 404
│   ├── components/       blocks · blog · calculadora · forms · layout · seo · ui
│   ├── config/           routes.ts (manifiesto, con el interruptor IDIOMAS_ACTIVOS) y logos.ts
│   ├── generated/        blog.json e images.json · SALIDA de build, no se edita
│   ├── i18n/             carga de mensajes (next-intl)
│   ├── lib/              navegacion, metadatos, jsonld, empresa, blog/, api/
│   └── paginas/          un renderizador por pagina + registro.tsx
├── netlify/functions/    quote.ts, contact.ts y _comun.ts. Netlify las despliega aparte
├── pbcg/                 motor economico + CLI. 37 pruebas. Solo lo ejecuta la funcion
├── content/blog/         los articulos, en Markdown: es/ y en/ (en/ se conserva sin compilar)
├── assets/images/        originales de las imagenes. NO se publican tal cual
├── messages/             es.json y en.json (en.json se conserva sin usar)
├── public/               logos, imagenes procesadas, sitemap y robots
├── scripts/              build, verificaciones y el servidor de `pnpm preview`
├── e2e/                  pruebas de Playwright en cuatro anchuras
└── netlify.toml          redirecciones (incluido el legado /es/* y /en/*) y cabeceras
```

### El blog se escribe en Markdown, y se compila en build

Un articulo es **un fichero** en `content/blog/<idioma>/<slug>.md`; el nombre del
fichero es la URL. `content:build` valida la cabecera con zod, convierte el
Markdown a HTML y emite `src/generated/blog.json`, que es lo unico que leen las
paginas. Hay **24 articulos en espanol en `content/blog/es/`, 23 publicados** y
uno programado (el 24.º, el del registro de actividades de tratamiento, tiene
`date: 2026-12-09` y sale en el primer build posterior, con lo que el sitio pasa a
24); los 22 articulos en ingles siguen en `content/blog/en/` sin compilarse
(`IDIOMAS_ACTIVOS`) y los dos ultimos no tienen traduccion.

**Un articulo con fecha futura no se publica.** `content:build` lo oculta (pagina,
listado y sitemap) hasta el primer build posterior a su `date`; como el sitio es
estatico, ese build lo tiene que provocar alguien: un push, *Trigger deploy* en
Netlify o `.github/workflows/publicacion-programada.yml`, que llama a un build
hook (secreto `NETLIFY_BUILD_HOOK`) el 09/12/2026 a las 07:15 UTC. `CONTENT_BUILD_NOW`
fija el «ahora» para previsualizar. Un articulo programado no puede estar
enlazado desde otro publicado (rompe el build).

El conversor (`markdown-it`) **se queda en el build**: no viaja al navegador, asi
que publicar veinte articulos mas no mueve el presupuesto de `check:js`. El mismo
patron que `images:build`: fuente en `content/`, salida en `src/generated/`.

`content:build` falla el build si una cabecera esta mal, si una imagen del cuerpo
no sale de `assets/images/`, si queda un shortcode de Hugo sin convertir o si un
enlace interno apunta a un articulo que no existe. El flujo completo de autoria
esta en `site/content/blog/README.md`.

### Lo que ya no existe

- **`web/`** - la SPA de Vite. Eliminada: su texto legal esta portado palabra por
  palabra (98 de 101 cadenas identicas; las 3 restantes eran los enlaces «volver
  al inicio», sustituidos por migas de pan) y su inventario de URLs quedo
  recogido en las redirecciones de `netlify.toml`. Sigue en el commit de baseline
  `dba82ef` si hace falta consultarla.
- **`gateway/`** - el Web Gateway publico con Fastify. Cancelado por
  ISNLA-DOC-0008-MIG-02: EspoCRM no se expone, y la ingestion pasa por correo
  cifrado con un importador local. El motor se movio a `site/pbcg/`.
  ⚠️ `site/pbcg/README.md` sigue redactado como si fuera aquel repositorio
  aparte: esta desactualizado, no lo tomes como estado actual.

## Comandos

Todo se instala y compila desde `site/` con **pnpm 12.6.0** (Node 26.14.0, ambos
fijados en `packageManager`/`engines`). El CI esta en `.github/workflows/`: `verificar.yml`
(lint, tipos, pruebas, `check:age`, auditoria de produccion, build, presupuesto de JS y e2e),
`codeql.yml` y `revision-dependencias.yml`. Ver «Seguridad y cadena de suministro».

```bash
cd site
pnpm install --frozen-lockfile

pnpm dev              # content:build → next dev
pnpm build            # clean → images:build → content:build → seo:build → next build → verify:export
pnpm preview          # sirve out/ con scripts/static-server.mjs (no existe `next start`: output es 'export')

pnpm lint             # eslint . --max-warnings=0 (`next lint` no existe en Next 16)
pnpm typecheck        # tsc --noEmit
pnpm test             # content:build → vitest run · 419 pruebas en 22 ficheros
pnpm test:e2e         # playwright test · 420 pruebas en cuatro anchuras, contra out/ (424 desde el 09/12)

pnpm check:i18n       # es.json y en.json, misma estructura de claves
pnpm check:routes     # ningun RouteId sin registrar, ningun slug duplicado por idioma
pnpm check:js         # presupuesto de JavaScript por pagina (techo 160 KB gzip; medida real 146,1)
pnpm check:age       # ninguna version del lockfile con menos de 7 dias (consulta el registro de npm)
pnpm verify:architecture  # sin codigo de servidor y sin imports de pbcg/ ni netlify/ desde src/
pnpm verify:export        # inspecciona out/: artefacto completo y sin filtraciones

pnpm correos:preview  # escribe las plantillas de correo en .correos/ sin enviar nada
pnpm calcular         # CLI del motor PBCG
pnpm vectores         # regenera los vectores de oro de contracts/
```

`pnpm build` esta encadenado: no llames a `next build` directamente si quieres el
artefacto completo. Las pruebas e2e necesitan un `out/` recien construido.

## Arquitectura de `site/` (Next.js 16, `output: 'export'`)

**Una sola ruta fisica resuelve las 15 paginas del sitio.**
`src/app/[[...slug]]/page.tsx` es un atrapatodo con `generateStaticParams()` y
`dynamicParams = false` (obligatorio con exportacion estatica). No hay un
`page.tsx` por seccion: el contenido real vive en `src/paginas/` (Home, Mssp,
Catalogos, Grc, Software, Sectores, Compania, Contacto, Blog, Articulo,
Calculadora, Legales, NoEncontrada) y `src/paginas/registro.tsx` mapea cada
`RouteId` a su renderizador. El `Record<RouteId, …>` no es decorativo: anadir un
`RouteId` sin escribir su renderizador **no compila**.

Hasta el 11/08/2026 esta ruta vivia bajo un segmento `src/app/[locale]/`, con un
`layout.tsx` de idioma separado del raiz. Con `IDIOMAS_ACTIVOS = ['es']` no hay
segmento de idioma en la URL, asi que `src/app/layout.tsx` hace directamente lo
que antes hacia el layout de idioma (`<html lang>`, cabecera y pie), fijo a
`DEFAULT_LOCALE`. Devolver el ingles exige recuperar ese segmento; el detalle
completo esta en `PLAN-solo-espanol.md` mientras siga vigente.

El artefacto son **38 paginas HTML** (39 desde el 09/12/2026, cuando entra el articulo
programado): 15 rutas activas -la 404 es una de ellas- y 23 articulos, todo en espanol
y sin prefijo. En `out/` hay dos ficheros mas,
`404.html` y `_not-found/index.html`, que son la misma pagina que `/404/`: Next
la escribe tres veces porque el path del manifiesto coincide con el que reserva
para `app/not-found.tsx`. Con el ingles activo (`IDIOMAS_ACTIVOS = ['es', 'en']`)
vuelven a ser 78: 15 rutas x 2 idiomas, 22 articulos x 2 idiomas y las piezas
sueltas de la eleccion de idioma en `/`.

**`src/config/routes.ts` es el manifiesto central de rutas** - unica fuente de
verdad, consumida por navegacion, pie, `generateStaticParams`, metadatos,
sitemap, migas de pan, JSON-LD y las pruebas e2e. Declara 16 `RouteId` -15
activos mas `calculator`, retirada con `CALCULADORA_ACTIVA`- con
`paths` en los dos idiomas del catalogo (`LOCALES`) y anclas traducidas (`#idi` ↔
`#rdi`), aunque solo se publiquen los de `IDIOMAS_ACTIVOS`. No anadas una ruta
sin registrarla aqui; `check:routes` falla.

`enabled: false` retira una ruta de la navegacion, del pie, del sitemap, del
build y de las pruebas de una sola vez, y hace que su URL responda 404. Es el
interruptor que usan `BLOG_ENABLED` y `CALCULADORA_ACTIVA`.

**La calculadora del PBCG esta implementada y retirada, no pendiente.** La
pagina, `CalculadoraCliente`, el motor y la funcion `quote` existen y pasan sus
pruebas; `CALCULADORA_ACTIVA = false` en `routes.ts` la deja fuera del sitio
mientras Direccion cierra como se calcula el presupuesto (29/07/2026). Todos los
CTA que apuntaban a ella llevan al formulario de contacto. Mientras tanto `/api/quote`
responde 404 (salvo con la variable de entorno `CALCULADORA_ACTIVA=true`, que solo
ponen las pruebas e2e). Para reactivarla:
poner `true` -en `routes.ts` **y** como variable de entorno en Netlify- y devolver esos CTA (barra, Home, MSSP IT, catalogo IT y articulos),
la entrada de `check:js` y las pruebas retiradas de `e2e/contexto-no-seguro.spec.ts`
y `e2e/movil.spec.ts`. La funcion `quote` no tiene limite de peticiones propio (el plan
Free admite 2 reglas y las usan `contact` y `csp-report`): al reactivarla hay que decidir
que regla se cede o pasar a un plan con mas.

**El sitio se publica en espanol y se sirve en la raiz del dominio**
(`https://secnorthlabs.eu/contacto/`, no `/es/contacto/`). Decision de
Direccion del 11/08/2026: el publico objetivo es espanol y el ingles «no hace
falta por ahora», mas un motivo con fecha -Cookiebot en version trial escanea 50
paginas y el sitio con ingles tiene 78; sin el, 37-.

Es un interruptor, como `BLOG_ENABLED` o `CALCULADORA_ACTIVA`, y no un borrado:

- `IDIOMAS_ACTIVOS` en `src/config/routes.ts` es `['es']`; con `['es', 'en']`
  vuelve el ingles completo, con su propio prefijo `/en/` (`PREFIJO_URL`).
- `messages/en.json`, los 22 articulos de `content/blog/en/` y los `paths.en`
  del manifiesto **se conservan intactos**. `content:build` solo compila
  `IDIOMAS_ACTIVOS`; los `.md` en ingles se quedan en disco sin tocar.
- El legado con prefijo (`/es/*`, `/en/*`) no da 404: `netlify.toml` lo redirige
  301 a la URL sin prefijo (una regla para las 37 URLs espanolas, mas una lista
  explicita para las paginas fijas en ingles, que no comparten slug con la
  espanola). `scripts/static-server.mjs` lee esas mismas reglas para que
  `pnpm preview` y las pruebas E2E se comporten igual que produccion.
- El selector de idioma de la cabecera, la cláusula legal de prevalencia entre
  idiomas y los `hreflang`/`alternates` de SEO se ocultan con `MULTIIDIOMA`
  (`= IDIOMAS_ACTIVOS.length > 1`), no se borran.

Hasta el 11/08/2026 la raiz repartia por idioma del navegador con dos reglas
**302** de `netlify.toml`, un script bloqueante (`public/reparto-idioma.js`) y su
copia para `pnpm preview` (`scripts/idioma-preferido.mjs`). Las tres piezas se
han retirado: `/` es ahora la Home real, en espanol, sin ninguna regla de por
medio. Si el dia de manana vuelve a hacer falta reparto de raiz -por ejemplo, al
reactivar el ingles con `IDIOMAS_ACTIVOS = ['es', 'en']`- el diseno anterior sigue
disponible en el historial de git.

`src/i18n/mensajes.ts` + `request.ts` (next-intl) importan `messages/es.json` y
`messages/en.json` en build; los dos arboles de claves deben coincidir
(`check:i18n`) aunque solo uno se publique. No se monta ningun provider global de
traduccion: las paginas son componentes de build y los componentes de cliente
reciben solo las cadenas que necesitan, como props.

**Se publica midiendo, y hay un pendiente abierto.** GTM y GA4 escriben cookies al
abrir la pagina, y en la UE eso exige consentimiento previo. El aviso lo pondra
**Cookiebot**, cuyo escaner necesita que las etiquetas disparen para inventariar
las cookies: sin medicion la declaracion saldria vacia. De ahi el orden acordado
el 30/07/2026 — publicar midiendo, escanear, activar el banner con Consent Mode v2
(`analytics_storage` en `denied`) y sustituir la tabla de cookies escrita a mano de
`Legales.tsx` por la declaracion dinamica de Cookiebot.
⚠️ **Hasta el paso 3, la politica de cookies afirma algo que no es cierto.** Es una
ventana con fecha de cierre, no un descuido; no dejarla abierta indefinidamente.
Las cadenas `consent` de `messages/*.json` se escribieron para un aviso propio: si
el banner lo pone Cookiebot, quedan sin usar.

**Son etiquetas en el HTML, no un componente de cliente.**
`src/components/seo/Analitica.tsx` emite un `<script async src>` que carga
`public/analitica.js`; no usa `@next/third-parties` a proposito, porque eso mete
`next/script` -codigo de cliente- en las 15 paginas a la vez. **GA4 se configura
dentro del contenedor de GTM, no desde el codigo**: hacerlo desde `analitica.js`
duplicaba la medicion y, peor, dejaba a Analytics fuera del Consent Mode, que solo
gobierna lo que dispara GTM. La CSP de `netlify.toml` esta abierta a
`googletagmanager.com` y lleva `'unsafe-inline'` en `script-src`, obligado por los
fragmentos de hidratacion de Next: con `output: 'export'` no hay servidor que
genere un nonce.

**La regla dura de arquitectura, con enforcement automatico.**
`scripts/assert-static-architecture.mjs` (`verify:architecture`) falla el build
por dos motivos distintos:

- **Codigo de servidor en `site/`**: `'use server'`, `cookies()`, `draftMode()`,
  `revalidatePath/Tag()`, `runtime = 'nodejs'|'edge'`, `output: 'standalone'`,
  `import 'server-only'`, `from 'next/headers'`, `src/app/api/`, `route.ts`,
  `middleware.ts`, `proxy.ts` o `.netlify/edge-functions`.
- **Cualquier fichero de `src/` que importe de `pbcg/` o de `netlify/`.** Es lo
  unico que impide que las tarifas del modelo economico acaben en el navegador
  (bloqueante B01), y sustituye a la garantia que daba tener el motor en otro
  repositorio.

`verify:export` cierra la misma puerta desde el otro lado: inspecciona `out/`
buscando tarifas, nombres de clientes, `.env`, source maps o restos de servidor,
y comprueba que cada ruta activa tenga su HTML con un solo `h1`, `lang` correcto
y canonica (mas `hreflang` si `MULTIIDIOMA`, y que no quede ningun `out/es/**` ni
`out/en/**` si no lo es).

**La regla de componentes es la inversa de la intuicion comun:** el minimo de
Client Components (`'use client'` solo para interaccion real - menu movil,
formularios, calculadora, filtro del blog), y ningun runtime desplegado. Los
Server Components de build no son «mas peligrosos»: son los que generan HTML sin
enviar JavaScript. `check:js` pone el techo en 160 KB gzip por pagina, y como las
15 paginas se resuelven con una sola ruta atrapatodo, **todas cargan los mismos
chunks**: dividir por pagina no sirve.

## Seguridad y cadena de suministro

**Funciones.** Cada una declara su ruta publica y su limite en su propio
`export const config` (`path` y `rateLimit`), no en `netlify.toml`: Netlify no admite
limites de funciones en ese fichero, y con `path` la funcion solo responde en la ruta
publica, no en `/.netlify/functions/<nombre>`. Antes habia redirecciones `/api/*` con el
limite colgando de ellas, y llamar a la URL de la funcion directamente lo esquivaba.
`contact`: 20 por minuto y por IP; `csp-report`: 60. `rutas.test.ts` lo fija. **Solo se
puede comprobar de verdad en un deploy preview**: que `/.netlify/functions/contact`
da 404 y que mas de 20 peticiones por minuto a `/api/contact` reciben 429.

**Cabeceras.** `netlify.toml` lleva una `Content-Security-Policy` **en bloqueo** con solo
`object-src`, `base-uri`, `frame-ancestors` y `form-action` (no listan hosts, asi que no
pueden romper una pagina), y la politica completa en `Report-Only` con sumidero en
`/api/csp-report`. Con 'unsafe-inline' obligado por Next, un `script-src` en bloqueo no
protegeria lo que parece. Antes de pasar la completa a bloqueo hay que anadir los hosts
de Cookiebot; `scripts/netlify-cabeceras.test.mjs` fija el contenido.

**Dependencias.** Ninguna version con menos de 7 dias entra en el lockfile: tres capas
(pnpm `minimumReleaseAge`, cooldown de Dependabot y `pnpm check:age` en CI). Detalle y
como pedir una excepcion en `site/CLAUDE.md`. `pnpm audit --prod --audit-level=high` va en
el CI. Los `overrides` de `pnpm-workspace.yaml` (transitivas con aviso) no los mantiene
Dependabot: cada uno lleva su motivo y se retira a mano.

**CI.** Las acciones van fijadas por SHA con la version en el comentario, con permisos
minimos y sin guardar credenciales (`workflows.test.mjs` lo fija). Al anadir una accion
nueva, fijala por SHA: Dependabot la mantiene.

**Canal de aviso.** `SECURITY.md` y `site/public/.well-known/security.txt` (RFC 9116).
⚠️ `security.txt` **caduca** el 2027-04-29: una prueba falla cuando pasa su fecha. Renuevalo
antes.

## El motor PBCG y las funciones de ingestion

**Variante hibrida** (decision de Direccion del 28/07/2026, MIG-02 §0.4): el
motor se ejecuta en servidor, dentro de una Netlify Function del propio proyecto,
para poder devolver el precio al momento. Las tarifas no viajan al navegador -el
codigo de una funcion no se descarga-, pero el modelo si vive en el repositorio
que Netlify clona. Es el coste asumido, documentado en ISNLA-DOC-0008-REQ-01 §0.1.

| Pieza | Estado |
|---|---|
| Motor PBCG (`site/pbcg/src/`: `calculate.ts`, `config.ts`, `schemas.ts`, `types.ts`, `contrato.ts`) | ✅ Implementado y probado contra el «caso de oro» del Excel (37 pruebas) |
| `POST /api/quote` y `POST /api/contact` (`site/netlify/functions/`) | ✅ Validacion, antispam, calculo, respuesta y registro sin datos personales |
| Envio del aviso de contacto a `operaciones@` por Microsoft Graph | ✅ `_correo.ts` (Entra ID `client_credentials` y `sendMail` por `fetch`, sin SDK) y `_plantillas/aviso-contacto.ts` (ES y EN). Necesita `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_SENDER` (buzon compartido `web@`) y `CONTACT_MAILBOX_TO`; **sin ninguna**, modo prueba (200 `skipped`); con la configuracion a medias o mal formada (un GUID mal pegado, un destino con coma) responde 503 y registra `config_invalida`, para no perder consultas en silencio. ⚠️ Sin vuelta atras: **no fusionar a `main` hasta que esas variables esten en Netlify**, o el formulario de produccion responde «modo prueba» y no envia nada |
| Entrega del lead de la calculadora: firma JWS Ed25519, cifrado JWE RSA-OAEP-256 y envio al buzon de ingestion | ⬜ **Pendiente** - hay un `TODO` en `quote.ts`. Bloqueado por el buzon `leads-ingest@` y las claves (REQ-01, bloques B y C). **Resend esta descartado tambien para este flujo** (decision del 03/12/2026): el transporte se decidira cuando se desbloquee, y lo natural es reutilizar `_correo.ts` con otro buzon y otro ambito RBAC. Mientras siga abierto, `quote.ts` fija `enviado = false` y responde siempre `delivery: 'skipped'`: **no puede derivarse del entorno**, o el dia que exista `LEAD_MAILBOX_TO` diria «enviado» sin enviar nada. Lo cubre `quote.test.ts` |
| Ingestion en EspoCRM | Fuera de este repositorio: correo cifrado a un importador local. El contrato esta en `contracts/` |

**Son dos buzones distintos, y el correo que va a cada uno es distinto.**
`CONTACT_MAILBOX_TO` (`operaciones@secnorthlabs.eu`) lo lee una persona: recibe el aviso
maquetado, con los datos en claro y `Reply-To` apuntando al visitante.
`LEAD_MAILBOX_TO` (`leads-ingest@`) lo lee un programa: recibe el sobre cifrado
de MIG-02 §9, sin un solo dato legible. Cifrar el primero lo dejaria inutil para
quien tiene que atender la consulta; maquetar el segundo solo serviria para colar
datos personales donde no deben estar. El coste del primero es que **Microsoft 365
trata datos personales en claro** -como encargado del tratamiento, en el propio
tenant-, y por eso el asunto y las trazas siguen sin llevar
ninguno (decision de Direccion del 30/07/2026).

**Reglas que no se negocian:**

1. El sitio no contiene ninguna tarifa ni coeficiente en lo que se publica - ni en
   codigo de `src/`, ni en JSON, comentarios o tests. `verify:export` lo comprueba
   en cada build.
2. La funcion recalcula siempre; no confia en ningun total, horquilla ni numero de
   horas que llegue del navegador.
3. La respuesta al cliente es solo el `PublicQuoteDto` (via `toPublicDto()`) -
   nunca coeficientes, desglose de horas internas, tarifa efectiva ni margen.
4. De la hoja `PARAMETROS` del Excel no se porta coste interno (`B7`, `B8`); de
   `CALCULADORA` no se portan tarifa efectiva (`E29`) ni margen bruto (`E30`).
5. Ningun dato personal en los logs - solo `requestId` y `submission.id`.

## Idioma del proyecto

El codigo, los comentarios, los nombres de componentes y los de fichero estan en
**espanol**. Manten esa convencion al anadir codigo. Los comentarios explican
**por que**, no que hace la linea de al lado: cuando una decision tiene una
alternativa evidente que se descarto, el comentario dice cual y por que.

## graphify

Herramienta **local y opcional**: si `graphify-out/` existe en tu copia, es un grafo
de conocimiento del repositorio (nodos centrales, comunidades y relaciones entre
ficheros). **No se versiona**: `/graphify-out/` esta en `.gitignore`, es salida
generada con su propia cache y cada persona la construye en su maquina. Tampoco se
versiona `.claude/` (hooks y skill de graphify, que fallarian donde no este la
herramienta). Si no existe el grafo, ignora esta seccion y busca en el codigo como
siempre.

Reglas, solo cuando `graphify-out/graph.json` existe:

- Antes del primer grep, busqueda o lectura de codigo fuente para una pregunta sobre
  el codigo, ejecuta `graphify query "<pregunta>"`, y pon esta regla en el prompt de
  todo subagente que explore codigo. Lee ficheros en bruto solo para las lineas que el
  grafo o una lectura previa ya hayan localizado. Usa `graphify path "<A>" "<B>"` para
  relaciones y `graphify explain "<concepto>"` para conceptos concretos: devuelven un
  subgrafo acotado, normalmente mucho mas pequeno que `GRAPH_REPORT.md` o un grep.
- Si existe `graphify-out/wiki/index.md`, usalo para navegar a grandes rasgos en lugar
  de recorrer el codigo.
- Lee `graphify-out/GRAPH_REPORT.md` solo para una revision de arquitectura amplia o
  cuando `query`/`path`/`explain` no den contexto suficiente.
- Tras modificar codigo, ejecuta `graphify update .` para mantener el grafo al dia (solo
  AST, sin coste de API).
- El grafo puede estar desfasado respecto al codigo: ante una duda, manda el fichero.
