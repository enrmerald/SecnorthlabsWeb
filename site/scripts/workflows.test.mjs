import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dirWorkflows = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows')
const workflows = Object.fromEntries(
  readdirSync(dirWorkflows)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => [f, readFileSync(join(dirWorkflows, f), 'utf8').replace(/\r\n/g, '\n')]),
)
const nombres = Object.keys(workflows)

// Workflows que no usan ninguna accion de terceros (solo `run:`). Las pruebas de
// «accion fijada por SHA» y «checkout sin credenciales» exigen al menos una accion
// por fichero para no pasar en vacio, asi que estos quedan fuera de ellas; una
// prueba aparte comprueba que de verdad no usan ninguna, para que esta excepcion
// no pueda esconder una accion sin fijar.
const SIN_ACCIONES = ['publicacion-programada.yml']
const conAcciones = nombres.filter((f) => !SIN_ACCIONES.includes(f))

/**
 * Pruebas de los workflows de GitHub Actions.
 *
 * Fijan lo que es facil de deshacer sin querer en una edicion de YAML y que nadie
 * mira despues: que las acciones sigan fijadas por SHA, que el token tenga permisos
 * minimos y que el checkout no deje credenciales en disco. No sustituyen a ejecutar
 * el workflow en GitHub; evitan que una regresion de seguridad pase sin ruido.
 *
 * No se usa un parser de YAML (seria una dependencia solo para esto): los ficheros
 * tienen una forma muy regular y se leen por lineas.
 */
describe('workflows', () => {
  it('hay los cuatro esperados', () => {
    expect(nombres.sort()).toEqual([
      'codeql.yml',
      'publicacion-programada.yml',
      'revision-dependencias.yml',
      'verificar.yml',
    ])
  })

  it.each(conAcciones)('%s: toda accion esta fijada por SHA de 40 caracteres, con la version en el comentario', (f) => {
    const usos = [...workflows[f].matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)]
    expect(usos.length).toBeGreaterThan(0)
    for (const [, accion, resto] of usos) {
      expect(accion, `${f}: ${accion}`).toMatch(/@[0-9a-f]{40}$/)
      expect(resto, `${f}: ${accion} sin version en el comentario`).toMatch(/#\s*v\d+\.\d+\.\d+/)
    }
  })

  it.each(nombres)('%s: declara permisos a nivel de workflow y solo de lectura', (f) => {
    const m = /^permissions:\n((?:  .+\n)+)/m.exec(workflows[f])
    expect(m, `${f} sin permissions: de primer nivel`).toBeTruthy()
    expect(m[1]).toMatch(/contents:\s*read/)
    expect(m[1]).not.toMatch(/:\s*write/)
  })

  it.each(conAcciones)('%s: ningun checkout deja las credenciales en disco', (f) => {
    const bloques = workflows[f].split(/(?=\n\s*(?:-\s+)?(?:name:.*\n\s*)?uses: actions\/checkout)/)
    const checkouts = bloques.filter((b) => /uses:\s*actions\/checkout@/.test(b))
    expect(checkouts.length).toBeGreaterThan(0)
    for (const b of checkouts) expect(b).toMatch(/persist-credentials:\s*false/)
  })

  it.each(nombres)('%s: no hay tabuladores, que el YAML no admite', (f) => {
    expect(workflows[f]).not.toMatch(/\t/)
  })

  it.each(SIN_ACCIONES)('%s: no usa ninguna accion de terceros', (f) => {
    expect(workflows[f]).not.toMatch(/^\s*(?:-\s+)?uses:/m)
  })

  it('publicacion-programada.yml dispara el build el 9/12 despues de la hora del articulo y no expone el secreto', () => {
    const w = workflows['publicacion-programada.yml']
    // 07:15 UTC, despues de `date: 2026-12-09T07:00:00.000Z` del articulo programado.
    expect(w).toMatch(/cron:\s*'15 7 9 12 \*'/)
    // Respaldo dos horas despues: un cron anual descartado no tiene «proximo».
    expect(w).toMatch(/cron:\s*'15 9 9 12 \*'/)
    // Reintentos del curl ante fallos transitorios del hook.
    expect(w).toMatch(/curl\b[^\n]*--retry\s+3\b/)
    expect(w).toMatch(/workflow_dispatch:/)
    // El secreto solo entra por `secrets.` y se consume como variable de entorno.
    expect(w).toMatch(/NETLIFY_BUILD_HOOK:\s*\$\{\{\s*secrets\.NETLIFY_BUILD_HOOK\s*\}\}/)
    expect(w).not.toMatch(/api\.netlify\.com\/build_hooks\/[0-9a-f]/i)
    expect(w).toMatch(/curl\b[^\n]*"\$NETLIFY_BUILD_HOOK"/)
  })

  it('solo codeql.yml pide escribir en security-events, y solo a nivel de job', () => {
    for (const f of nombres) {
      const pide = /security-events:\s*write/.test(workflows[f])
      expect(pide, f).toBe(f === 'codeql.yml')
    }
    expect(workflows['codeql.yml']).not.toMatch(/^permissions:\n(?:  .+\n)*  security-events/m)
  })

  it('verificar.yml comprueba la antiguedad y audita produccion tras instalar y antes del build', () => {
    const v = workflows['verificar.yml']
    const i = (s) => v.indexOf(s)
    expect(i('pnpm install --frozen-lockfile')).toBeGreaterThan(-1)
    expect(i('pnpm check:age')).toBeGreaterThan(i('pnpm install --frozen-lockfile'))
    expect(i('pnpm audit --prod --audit-level=high')).toBeGreaterThan(i('pnpm check:age'))
    expect(i('pnpm audit --prod --audit-level=high')).toBeLessThan(i('pnpm build'))
  })

  it('verificar.yml cachea las imagenes con clave exacta, sin restore-keys, antes de los tipos', () => {
    const v = workflows['verificar.yml']
    const bloque = /- name: Cache de imagenes procesadas\n((?:        .+\n|\n)+)/.exec(v)
    expect(bloque, 'falta el paso de cache de imagenes').toBeTruthy()
    // Una cache parcial de otra version publicaria imagenes que no corresponden.
    expect(bloque[1]).not.toMatch(/restore-keys/)
    expect(bloque[1]).toMatch(/hashFiles\('site\/assets\/images\/\*\*'/)
    expect(bloque[1]).toMatch(/site\/\.cache\/images/)
    expect(v.indexOf('Cache de imagenes procesadas')).toBeLessThan(v.indexOf('run: pnpm typecheck'))
  })

  it('el workflow de revision de dependencias falla desde gravedad alta', () => {
    expect(workflows['revision-dependencias.yml']).toMatch(/fail-on-severity:\s*high/)
  })

  it('se usa la misma version de checkout en todos los workflows', () => {
    const versiones = new Set(
      nombres.flatMap((f) => [...workflows[f].matchAll(/actions\/checkout@([0-9a-f]{40})/g)].map((m) => m[1])),
    )
    expect(versiones.size).toBe(1)
  })
})
