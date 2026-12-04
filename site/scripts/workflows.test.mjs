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
  it('hay los tres esperados', () => {
    expect(nombres.sort()).toEqual(['codeql.yml', 'revision-dependencias.yml', 'verificar.yml'])
  })

  it.each(nombres)('%s: toda accion esta fijada por SHA de 40 caracteres, con la version en el comentario', (f) => {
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

  it.each(nombres)('%s: ningun checkout deja las credenciales en disco', (f) => {
    const bloques = workflows[f].split(/(?=\n\s*(?:-\s+)?(?:name:.*\n\s*)?uses: actions\/checkout)/)
    const checkouts = bloques.filter((b) => /uses:\s*actions\/checkout@/.test(b))
    expect(checkouts.length).toBeGreaterThan(0)
    for (const b of checkouts) expect(b).toMatch(/persist-credentials:\s*false/)
  })

  it.each(nombres)('%s: no hay tabuladores, que el YAML no admite', (f) => {
    expect(workflows[f]).not.toMatch(/\t/)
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
