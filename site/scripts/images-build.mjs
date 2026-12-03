// Pipeline de imagenes en build (Fase 11.3).
//
// Con images.unoptimized: true no hay optimizador en runtime, asi que las
// variantes se generan aqui: AVIF + WebP + fallback en los anchos de la matriz
// mobile-first, mas un manifest con las dimensiones reales para poder escribir
// width/height y no provocar CLS.
//
// Los originales viven en assets/images/ (FUERA de public/) para que no se
// publiquen sin procesar. Mientras no exista ese directorio, el script no tiene
// nada que hacer: el hero es CSS y SVG, que es lo que mantiene el LCP bajo.
//
// ═══════════════════════════════════════════════════════════════════════════════
// INCREMENTAL: una imagen que no ha cambiado no se vuelve a codificar.
//
// Codificar los originales (45 MB) a AVIF y WebP en siete anchos tarda ~95 s en un
// portatil de 12 nucleos y ~7,5 min en un runner de CI de 2 vCPU, y `pnpm typecheck`
// y `pnpm build` lo ejecutan los dos: el CI gastaba unos 15 min en recodificar lo
// mismo dos veces y el job se quedaba sin margen para los e2e (limite de 20 min).
//
// Para cada original se guarda el SHA-256 de su contenido junto con la
// configuracion que determina la salida (anchos, calidades y version de sharp/libvips).
// Si coincide y todas las variantes siguen en `public/img`, se reutiliza la entrada
// del manifiesto sin tocar sharp. Cualquier duda (cache ausente o ilegible,
// variante que falta, hash distinto) regenera esa imagen: la cache solo puede
// ahorrar trabajo, nunca cambiar lo que se publica.
//
// La cache vive FUERA de `public/` (en `.cache/images/`), porque todo lo de `public/`
// acaba publicado en `out/`. `--force` ignora la cache y regenera todo.
// ═══════════════════════════════════════════════════════════════════════════════
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join, basename } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = join(root, 'assets', 'images')
const outputDir = join(root, 'public', 'img')
const manifestPath = join(root, 'src', 'generated', 'images.json')
const cachePath = join(root, '.cache', 'images', 'hashes.json')

const WIDTHS = [320, 480, 640, 768, 1024, 1280, 1600]
const QUALITY = { avif: 55, webp: 78 }
// Sube este numero si cambia la logica de generacion sin cambiar WIDTHS ni QUALITY.
const VERSION_SCRIPT = 1
const FORCE = process.argv.includes('--force')
const SOURCE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif'])

const exists = async (path) =>
  access(path).then(
    () => true,
    () => false,
  )

if (!(await exists(sourceDir))) {
  console.log('images:build · sin assets/images/, nada que procesar')
  process.exit(0)
}

const sources = (await readdir(sourceDir)).filter((file) =>
  SOURCE_EXTENSIONS.has(extname(file).toLowerCase()),
)

if (sources.length === 0) {
  console.log('images:build · assets/images/ vacio, nada que procesar')
  process.exit(0)
}

const { default: sharp } = await import('sharp')

await mkdir(outputDir, { recursive: true })
await mkdir(dirname(manifestPath), { recursive: true })
await mkdir(dirname(cachePath), { recursive: true })

// Todo lo que, ademas del original, cambia los bytes de salida.
const configuracion = JSON.stringify({
  VERSION_SCRIPT,
  WIDTHS,
  QUALITY,
  sharp: sharp.versions,
})

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')

/** Cache previa, o `{}` si no existe, esta corrupta o es de otra forma. */
async function leerCache() {
  if (FORCE) return {}
  try {
    const datos = JSON.parse(await readFile(cachePath, 'utf8'))
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {}
  } catch {
    return {}
  }
}

/** ¿Estan en disco todas las variantes que dice la entrada? */
async function variantesPresentes(entrada) {
  const rutas = [...(entrada.avif ?? []), ...(entrada.webp ?? [])].map((v) => v?.src)
  if (rutas.length === 0 || rutas.some((r) => typeof r !== 'string' || !r.startsWith('/img/'))) {
    return false
  }
  const comprobaciones = await Promise.all(rutas.map((r) => exists(join(outputDir, basename(r)))))
  return comprobaciones.every(Boolean)
}

const cachePrevia = await leerCache()
const cacheNueva = {}
const manifest = {}
let reutilizadas = 0

for (const file of sources) {
  const name = basename(file, extname(file))
  const contenido = await readFile(join(sourceDir, file))
  const hash = sha256(`${configuracion}
`) + sha256(contenido)

  const previa = cachePrevia[file]
  if (previa?.hash === hash && previa.entrada && (await variantesPresentes(previa.entrada))) {
    manifest[name] = previa.entrada
    cacheNueva[file] = previa
    reutilizadas++
    continue
  }

  const input = sharp(contenido)
  const { width: intrinsicWidth, height: intrinsicHeight } = await input.metadata()

  if (!intrinsicWidth || !intrinsicHeight) {
    throw new Error(`images:build · ${file} no declara dimensiones`)
  }

  // Nunca ampliar: un ancho mayor que el original solo produce peso extra.
  const widths = WIDTHS.filter((width) => width <= intrinsicWidth)
  if (widths.length === 0) widths.push(intrinsicWidth)

  const variants = { avif: [], webp: [] }

  for (const width of widths) {
    for (const format of /** @type {const} */ (['avif', 'webp'])) {
      const target = `${name}-${width}.${format}`
      await input
        .clone()
        .resize({ width })
        .toFormat(format, { quality: QUALITY[format] })
        .toFile(join(outputDir, target))
      variants[format].push({ width, src: `/img/${target}` })
    }
  }

  manifest[name] = {
    width: intrinsicWidth,
    height: intrinsicHeight,
    aspectRatio: intrinsicWidth / intrinsicHeight,
    ...variants,
  }
  cacheNueva[file] = { hash, entrada: manifest[name] }
}

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
await writeFile(cachePath, `${JSON.stringify(cacheNueva, null, 2)}\n`, 'utf8')

console.log(
  `images:build · ${sources.length} imagen(es) en ${WIDTHS.length} anchos ` +
    `(${sources.length - reutilizadas} generadas, ${reutilizadas} reutilizadas de la cache)`,
)
