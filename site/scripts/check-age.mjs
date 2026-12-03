// check:age - antiguedad minima de las versiones fijadas en el lockfile.
//
// Es la tercera capa de la barrera de cadena de suministro (ISNLA-DOC-0008-01,
// seccion 12.4). La primera es `minimumReleaseAge` de pnpm, que impide RESOLVER
// versiones recientes; la segunda, el cooldown de Dependabot. Esta comprueba el
// resultado: que NINGUNA version que haya acabado en `pnpm-lock.yaml` tenga menos
// de 7 dias de vida, salvo excepcion escrita.
//
// Por que hace falta si pnpm ya lo hace: pnpm solo vigila cuando resuelve. Un
// `pnpm install --config.minimumReleaseAge=0`, otra version de pnpm o un lockfile
// editado a mano se saltan la primera capa sin dejar rastro, y este script es lo
// que lo detecta en CI. Y `--frozen-lockfile`, que es lo que ejecuta Netlify, no
// resuelve nada: no puede protegerse a si mismo.
//
// El minimo esta ESCRITO AQUI ademas de en `pnpm-workspace.yaml`, a proposito: si
// solo se leyera del yaml, rebajar la barrera seria cambiar un numero en un
// fichero y la comprobacion lo aceptaria. Asi hay que tocar dos sitios, y el
// segundo es este script, que se revisa como codigo.
//
// Falla CERRADO: sin red, sin fecha de publicacion o con una respuesta rara del
// registro, el resultado es un error, no un «todo bien».
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

/** Antiguedad minima exigible, en minutos: 7 dias. Ver el comentario de arriba. */
export const MINIMO_MINUTOS = 7 * 24 * 60

const REGISTRO = 'https://registry.npmjs.org'
const SIMULTANEAS = 8
const TIEMPO_MAXIMO_MS = 30_000
const INTENTOS = 3

// ── Lectura de ficheros (funciones puras: se prueban sin red) ────────────────

/**
 * Pares `nombre@version` de la seccion `packages:` del lockfile (formato 9).
 *
 * Se omiten las dependencias que no vienen del registro (tarball y git): no
 * tienen fecha de publicacion que comprobar, y pnpm tampoco se la exige.
 */
export function extraerPaquetes(lockfile) {
  const lineas = lockfile.split(/\r?\n/)
  const salida = new Set()

  // pnpm 12 escribe el lockfile en DOS documentos YAML separados por `---`: el
  // primero con el propio pnpm (packageManagerDependencies) y el segundo con el
  // proyecto, y cada uno lleva su `packages:`. Se recorren todos. Leer solo el
  // primero dejaba a check:age comprobando 15 versiones en lugar de las ~550
  // reales y pasando en verde: justo el fallo silencioso que este script existe
  // para no tener.
  for (let inicio = 0; inicio < lineas.length; inicio++) {
    if (lineas[inicio] !== 'packages:') continue

    let i = inicio + 1
    for (; i < lineas.length; i++) {
      const linea = lineas[i]
      // Una clave de primer nivel (`snapshots:`) o un separador de documento
      // (`---`) cierra la seccion.
      if (/^\S/.test(linea)) break

      const clave = /^ {2}(?:'([^']+)'|([^\s'][^:]*)):\s*$/.exec(linea)
      if (!clave) continue
      const id = clave[1] ?? clave[2]

      const resolucion = lineas[i + 1] ?? ''
      if (/tarball:|type: git|repo:/.test(resolucion)) continue

      const arroba = id.lastIndexOf('@')
      if (arroba <= 0) continue
      const nombre = id.slice(0, arroba)
      const version = id.slice(arroba + 1)
      if (!/^\d+\.\d+\.\d+/.test(version)) continue
      salida.add(`${nombre}@${version}`)
    }
    inicio = i - 1
  }
  return [...salida].sort()
}

/**
 * Ajustes de `pnpm-workspace.yaml` que importan aqui.
 *
 * No se usa un parser de YAML: seria una dependencia solo para tres claves, y
 * este script existe precisamente para no fiarse de nada que no se pueda leer.
 */
export function leerAjustes(yaml) {
  const lineas = yaml.split(/\r?\n/)

  const escalar = (clave) => {
    const l = lineas.find((x) => new RegExp(`^${clave}:`).test(x))
    if (!l) return undefined
    return l
      .slice(clave.length + 1)
      .replace(/#.*$/, '')
      .trim()
  }

  const minutos = Number(escalar('minimumReleaseAge'))

  const excepciones = []
  const i = lineas.findIndex((x) => /^minimumReleaseAgeExclude:/.test(x))
  if (i !== -1) {
    for (let j = i + 1; j < lineas.length; j++) {
      const l = lineas[j]
      // Un comentario no cierra la lista, tambien en columna 0 (asi esta escrito el
      // ejemplo de pnpm-workspace.yaml). Sin esto, las excepciones que siguen a ese
      // comentario no se leian y `check:age` fallaba con una excepcion documentada.
      if (/^\s*#/.test(l)) continue
      if (/^\S/.test(l)) break
      const m = /^\s+-\s+(.+?)\s*(?:#.*)?$/.exec(l)
      if (!m) continue
      excepciones.push(m[1].replace(/^['"]|['"]$/g, ''))
    }
  }

  return {
    minutos: Number.isFinite(minutos) ? minutos : undefined,
    estricto: escalar('minimumReleaseAgeStrict') === 'true',
    excepciones,
  }
}

/** `nombre` cubre cualquier version; `nombre@1.2.3` y `nombre@1.2.3 || 1.2.4`, solo esas. */
export function estaExcepcionado(nombre, version, excepciones) {
  return excepciones.some((e) => {
    const arroba = e.lastIndexOf('@')
    if (arroba <= 0) return e === nombre
    if (e.slice(0, arroba) !== nombre) return false
    return e
      .slice(arroba + 1)
      .split('||')
      .map((v) => v.trim())
      .includes(version)
  })
}

/**
 * Decide que versiones incumplen.
 *
 * `tiempos` es `{ 'nombre@version': fecha ISO | undefined }`. Una version sin
 * fecha es un incumplimiento: no hay forma de saber cuando se publico.
 */
export function evaluar({ paquetes, tiempos, ahora, minutos, excepciones }) {
  const incumplen = []
  const sinFecha = []
  const maduras = new Set()

  for (const id of paquetes) {
    const arroba = id.lastIndexOf('@')
    const nombre = id.slice(0, arroba)
    const version = id.slice(arroba + 1)
    const excepcionada = estaExcepcionado(nombre, version, excepciones)

    const publicada = Date.parse(tiempos[id] ?? '')
    if (Number.isNaN(publicada)) {
      if (!excepcionada) sinFecha.push(id)
      continue
    }

    const dias = (ahora - publicada) / 86_400_000
    const reciente = ahora - publicada < minutos * 60_000
    if (reciente && !excepcionada) incumplen.push({ id, dias })
    if (!reciente && excepcionada) maduras.add(id)
  }

  // Excepciones que ya no hacen falta: hay que retirarlas, que se acumulan.
  const obsoletas = excepciones.filter((e) =>
    [...maduras].some((id) => estaExcepcionado(id.slice(0, id.lastIndexOf('@')), id.slice(id.lastIndexOf('@') + 1), [e])),
  )

  return { incumplen, sinFecha, obsoletas }
}

// ── Red ──────────────────────────────────────────────────────────────────────

/**
 * URL del documento de un paquete en el registro.
 *
 * `encodeURIComponent` y no `nombre.replace('/', '%2F')`: `replace` con una cadena
 * solo sustituye la primera aparicion, y aunque hoy un nombre solo lleva una barra
 * (`@scope/paquete`), la funcion no puede depender de eso. Para `@scope/paquete`
 * da `%40scope%2Fpaquete`, que el registro de npm acepta igual que `@scope%2Fpaquete`.
 */
export function urlRegistro(nombre) {
  return `${REGISTRO}/${encodeURIComponent(nombre)}`
}

async function fechasDe(nombre) {
  const url = urlRegistro(nombre)
  let ultimo
  for (let intento = 1; intento <= INTENTOS; intento++) {
    try {
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      })
      if (r.ok) {
        const datos = await r.json()
        if (!datos || typeof datos.time !== 'object' || datos.time === null) {
          throw new Error('respuesta sin campo `time`')
        }
        return datos.time
      }
      // 4xx no mejora repitiendolo; 5xx y 429 si pueden ser transitorios.
      ultimo = new Error(`HTTP ${r.status}`)
      if (r.status < 500 && r.status !== 429) break
    } catch (e) {
      ultimo = e
    }
  }
  throw new Error(`no se pudo consultar ${nombre}: ${ultimo?.message ?? ultimo}`)
}

async function consultarTiempos(paquetes) {
  const nombres = [...new Set(paquetes.map((id) => id.slice(0, id.lastIndexOf('@'))))]
  const porNombre = new Map()
  const errores = []

  let siguiente = 0
  const trabajador = async () => {
    while (siguiente < nombres.length) {
      const nombre = nombres[siguiente++]
      try {
        porNombre.set(nombre, await fechasDe(nombre))
      } catch (e) {
        errores.push(e.message)
      }
    }
  }
  await Promise.all(Array.from({ length: SIMULTANEAS }, trabajador))

  const tiempos = {}
  for (const id of paquetes) {
    const nombre = id.slice(0, id.lastIndexOf('@'))
    const version = id.slice(id.lastIndexOf('@') + 1)
    tiempos[id] = porNombre.get(nombre)?.[version]
  }
  return { tiempos, errores }
}

// ── Ejecucion ────────────────────────────────────────────────────────────────

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const [lockfile, yaml] = await Promise.all([
    readFile(join(root, 'pnpm-lock.yaml'), 'utf8'),
    readFile(join(root, 'pnpm-workspace.yaml'), 'utf8'),
  ])

  const { minutos, estricto, excepciones } = leerAjustes(yaml)
  const fallos = []

  // La barrera de pnpm tiene que seguir siendo, como minimo, esta.
  if (minutos === undefined || minutos < MINIMO_MINUTOS) {
    fallos.push(
      `minimumReleaseAge en pnpm-workspace.yaml es ${minutos ?? 'inexistente'} y debe ser >= ${MINIMO_MINUTOS} (7 dias)`,
    )
  }
  if (!estricto) {
    fallos.push('minimumReleaseAgeStrict debe ser true en pnpm-workspace.yaml')
  }

  const paquetes = extraerPaquetes(lockfile)
  if (paquetes.length === 0) {
    fallos.push('no se ha encontrado ningun paquete en pnpm-lock.yaml: formato inesperado')
  }

  const { tiempos, errores } = await consultarTiempos(paquetes)
  for (const e of errores) fallos.push(e)

  const { incumplen, sinFecha, obsoletas } = evaluar({
    paquetes,
    tiempos,
    ahora: Date.now(),
    minutos: Math.max(minutos ?? 0, MINIMO_MINUTOS),
    excepciones,
  })

  for (const { id, dias } of incumplen) {
    fallos.push(`${id} tiene ${dias.toFixed(1)} dias y el minimo es ${MINIMO_MINUTOS / 1440}`)
  }
  for (const id of sinFecha) fallos.push(`${id}: el registro no da su fecha de publicacion`)

  for (const e of obsoletas) {
    console.warn(`check:age · aviso · la excepcion «${e}» ya cumple la antiguedad: retirala de pnpm-workspace.yaml`)
  }

  if (fallos.length > 0) {
    console.error(`check:age · ERROR · ${fallos.length} problema(s):`)
    for (const f of fallos) console.error(`  - ${f}`)
    console.error(
      '\nSi es un parche de seguridad urgente, anadelo a minimumReleaseAgeExclude con el motivo y la fecha de retirada.',
    )
    process.exit(1)
  }

  console.log(
    `check:age · OK · ${paquetes.length} versiones, todas con >= ${MINIMO_MINUTOS / 1440} dias o con excepcion escrita (${excepciones.length})`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
