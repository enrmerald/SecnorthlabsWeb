@AGENTS.md

# Trabajar dentro de `site/`

El mapa del repositorio, las reglas de arquitectura y el estado del motor PBCG
estan en el `CLAUDE.md` de la raiz. Esto es lo que hace falta para tocar codigo
aqui sin romper nada.

## Antes de dar por cerrado un cambio

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm check:i18n && pnpm check:routes && pnpm verify:architecture
pnpm check:age        # ninguna version del lockfile con menos de 7 dias (consulta el registro)
pnpm build            # incluye verify:export
pnpm check:js         # necesita out/ construido
pnpm test:e2e         # necesita out/ construido
```

Ninguna de estas comprobaciones es opcional cuando el cambio toca rutas,
mensajes, componentes de cliente o el artefacto. `pnpm test:e2e` construye contra
`out/`, no contra `next dev`: si no reconstruyes, pruebas la version anterior.

## Donde va cada cosa

| Quiero… | Toco |
|---|---|
| Anadir o quitar una pagina | `src/config/routes.ts` (manifiesto) + `src/paginas/registro.tsx` + su renderizador en `src/paginas/` + el namespace en `messages/*.json` |
| Retirar una pagina sin borrarla | `enabled: false` en su ruta. Sale de navegacion, pie, sitemap, build y pruebas de golpe, y la URL pasa a 404 |
| Cambiar un texto | `messages/es.json` **y** `messages/en.json`. Nunca cadenas sueltas en el JSX |
| Publicar un articulo | un `.md` en `content/blog/<idioma>/`. El nombre del fichero es la URL. Ver `content/blog/README.md`. Con `date` futura queda programado: no sale hasta un build posterior a esa fecha (`CONTENT_BUILD_NOW` para previsualizarlo; `publicacion-programada.yml` provoca el build) |
| Anadir una imagen | el original en `assets/images/`; `images:build` genera `public/img/` y `src/generated/images.json` |
| Tocar el modelo economico | `pbcg/`. **Jamas** desde `src/` |
| Cambiar una plantilla de correo | `netlify/functions/_plantillas/`. Se ve con `pnpm correos:preview`, que no envia nada. Tablas y CSS en linea: el navegador de la vista previa es mas permisivo que Outlook |
| Redirecciones, cabeceras o CSP | `netlify.toml`. `next.config.ts` no puede hacerlo con `output: 'export'` |
| La ruta publica o el limite de peticiones de una funcion | `export const config` de la propia funcion (`path` y `rateLimit`, como literales). **No** en `netlify.toml`: ahi Netlify no admite limites de funciones, y una redireccion `/api/*` a `/.netlify/functions/…` dejaria de funcionar (con `path` esa URL esta inactiva) y el limite se esquivaria llamandola directamente. El plan Free admite 2 reglas de limite. `pnpm preview` lee el `path` de cada funcion, asi que una funcion sin `config.path` no se sirve. Lo fija `netlify/functions/_pruebas/rutas.test.ts` |
| Una accion nueva en `.github/workflows/` | Fijala por SHA de commit con la version en el comentario (`uses: owner/accion@<sha> # v1.2.3`), con `permissions` minimos y `persist-credentials: false`. Lo comprueba `scripts/workflows.test.mjs`; Dependabot mantiene el SHA |
| Analitica (GA4 y GTM) | `src/components/seo/Analitica.tsx`, arranque en `public/analitica.js`, identificadores en `src/config/analitica.ts`. Va en el layout raiz (`src/app/layout.tsx`), y con un solo idioma eso incluye `/`. GA4 se configura dentro del contenedor de GTM, no desde el codigo, para que Consent Mode -y Cookiebot- puedan gobernarlo. ⚠️ Se publica midiendo sin banner a proposito, para que Cookiebot pueda inventariar las cookies; ver la nota del layout |
| Devolver el ingles | `IDIOMAS_ACTIVOS` en `src/config/routes.ts`, de `['es']` a `['es', 'en']`. Ver `PLAN-solo-espanol.md` mientras siga vigente: recupera el segmento `[locale]` en `src/app/`, el selector de idioma y el reparto de raiz. Las 14 reglas de legado `/en/…` de `netlify.toml` **no** hay que tocarlas: no llevan `force`, asi que se apartan solas en cuanto el fichero exista. Ponerles `force` dejaria el ingles inalcanzable con todas las comprobaciones en verde |

`src/generated/` es **salida de build**: no se edita a mano.

## Reglas que rompen el build si las saltas

- **Nada de `src/` importa de `pbcg/` ni de `netlify/`.** Es lo unico que impide
  que las tarifas acaben en el navegador. Lo comprueba `verify:architecture`.
- **Nada de codigo de servidor**: `'use server'`, `route.ts`, `middleware.ts`,
  `proxy.ts`, `src/app/api/`, `cookies()`, `next/headers`, `runtime = …`,
  `import 'server-only'`. La lista completa esta en
  `scripts/assert-static-architecture.mjs`.
- **Ni una tarifa ni un nombre de cliente en `out/`.** Lo comprueba
  `verify:export` sobre el artefacto ya construido.
- **`es.json` y `en.json` con el mismo arbol de claves** (`check:i18n`).
- **Ninguna ruta sin registrar y ningun slug duplicado por idioma**
  (`check:routes`), que ademas exige que todo `routeId` citado en los mensajes
  exista y este activo.

## Componentes: el minimo de cliente

`'use client'` esta en cinco ficheros y solo donde hay interaccion real: el menu
movil (`layout/NavbarCliente`), los dos formularios (`forms/FormularioContacto`,
`calculadora/CalculadoraCliente`) con sus campos (`forms/campos`) y el filtro del
blog (`blog/ListaFiltrable`). Todo lo demas es componente de build y sale como
HTML sin enviar JavaScript.

Las 15 paginas se resuelven con una sola ruta atrapatodo, asi que **todas cargan
los mismos chunks**: dividir por pagina no reduce nada, y `next/dynamic` sobre
los dos formularios se probo y salio 0,6 KB peor. El techo de `check:js` son
**160 KB gzip** y la medida real es 146,1: unos 13 KB de holgura, que estan para
absorber un parche de React o de Next, **no para gastarlos** (con `next` 16.2 eran
156,8 y 3 KB; subir a 16.4 los libero, y no por eso se gastan). Un componente de
cliente nuevo se mide antes y se decide con el numero delante. Antes el techo
estaba en 157 -0,2 KB de margen- y eso hacia que lo que rompiera el build fuera
una actualizacion que nadie eligio, lo que ensena a subir el techo sin mirar.

Los componentes de build leen los mensajes y pasan **solo las cadenas que hacen
falta** como props a los de cliente. No hay provider global de traduccion.

## Antiguedad minima de las dependencias

Ninguna version publicada hace menos de **7 dias** entra en el lockfile. Son tres
capas, y cada una cubre el hueco de la anterior:

1. `minimumReleaseAge: 10080` y `minimumReleaseAgeStrict: true` en
   `pnpm-workspace.yaml`: pnpm no resuelve versiones recientes (falla en CI y
   pregunta en local).
2. El cooldown de Dependabot, para que no abra PR de algo que pnpm rechazaria.
3. `pnpm check:age` en CI: comprueba el lockfile ya resuelto contra el registro, por
   si alguien instalo con la barrera desactivada o edito el lockfile a mano. El
   minimo de 7 dias esta escrito **tambien** en `scripts/check-age.mjs`: rebajar
   solo el yaml hace fallar el CI.

**Parche de seguridad urgente que aun no cumple los 7 dias:** se anade a
`minimumReleaseAgeExclude` en `pnpm-workspace.yaml` como `nombre@version`, con un
comentario encima con motivo, fecha de alta y fecha de retirada, en un commit
propio. No se desactiva la barrera ni se baja el numero. `check:age` avisa cuando
una excepcion ya cumple la antiguedad: hay que retirarla.

## Trampas conocidas

- **`next lint` no existe en Next 16.** El linter se invoca aparte (`pnpm lint`)
  y `next build` no lo ejecuta.
- **No hay `next start`.** Con `output: 'export'` lo que se sirve es `out/`, y de
  eso se encarga `scripts/static-server.mjs` (`pnpm preview`), que ademas imita a
  Netlify: barra final, la 404 unica, las reglas 301 de legado (`/es/*`, `/en/*`,
  leidas del propio `netlify.toml`) y `/api/*` invocando las funciones de verdad, en la ruta que cada una declara en su `config.path` (no sirve `/.netlify/functions/…`, como produccion). No aplica las cabeceras de `netlify.toml` ni los limites de peticiones: eso solo se ve en un deploy de Netlify.
- **Vitest no resuelve el alias `@/`.** En un fichero que importe **valores** (no
  solo tipos) desde un modulo que las pruebas cargan, usa ruta relativa.
- **`crypto.randomUUID()` no existe fuera de contexto seguro** (HTTP por IP, que
  es como se sirve el servidor de revision). Un `useEffect` que lo llamaba
  desmontaba el arbol entero y dejaba los formularios en blanco. Lo cubre
  `e2e/contexto-no-seguro.spec.ts`.
- **Playwright no tiene proyecto `chromium`.** Las anchuras son `movil-320`,
  `movil-390`, `tablet-768` y `escritorio-1440`, y la matriz existe porque un
  breakpoint no demuestra que el contenido quepa.
- **Los logos de terceros no se recolorean.** Van en capsula clara y se
  referencian en su version positiva; el motivo completo esta en
  `src/config/logos.ts`.

## Estilo

Codigo, comentarios y nombres de fichero en **espanol**. Los comentarios explican
**por que**, y cuando una decision tenia una alternativa evidente que se
descarto, dicen cual y que la descarto. Sigue la densidad de comentario del
fichero que estas tocando.
