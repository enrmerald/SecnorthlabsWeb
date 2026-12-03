import { describe, expect, it } from 'vitest'
import {
  MINIMO_MINUTOS,
  estaExcepcionado,
  evaluar,
  extraerPaquetes,
  leerAjustes,
  urlRegistro,
} from './check-age.mjs'

const DIA = 86_400_000
const ahora = Date.parse('2026-10-29T12:00:00Z')
const hace = (dias) => new Date(ahora - dias * DIA).toISOString()

describe('urlRegistro', () => {
  it('codifica la barra de un paquete con scope', () => {
    expect(urlRegistro('@types/node')).toBe('https://registry.npmjs.org/%40types%2Fnode')
  })

  it('deja intacto un paquete sin scope', () => {
    expect(urlRegistro('next')).toBe('https://registry.npmjs.org/next')
  })

  it('codifica todas las barras, no solo la primera', () => {
    expect(urlRegistro('a/b/c')).toBe('https://registry.npmjs.org/a%2Fb%2Fc')
  })
})

describe('extraerPaquetes', () => {
  const lock = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      next:
        specifier: 16.2.12
        version: 16.2.12

packages:

  '@babel/core@7.29.7':
    resolution: {integrity: sha512-aaa}
    engines: {node: '>=6.9.0'}

  next@16.2.12:
    resolution: {integrity: sha512-bbb}

  externo@1.0.0:
    resolution: {tarball: https://ejemplo.invalid/externo-1.0.0.tgz}

  desde-git@2.0.0:
    resolution: {type: git, repo: https://ejemplo.invalid/x.git, commit: abc}

snapshots:

  'solo-snapshot@9.9.9':
    dependencies: {}
`

  it('lee nombres con y sin scope y no cruza a snapshots', () => {
    expect(extraerPaquetes(lock)).toEqual(['@babel/core@7.29.7', 'next@16.2.12'])
  })

  it('omite lo que no viene del registro', () => {
    const ids = extraerPaquetes(lock)
    expect(ids).not.toContain('externo@1.0.0')
    expect(ids).not.toContain('desde-git@2.0.0')
  })

  it('lee los packages de TODOS los documentos del lockfile (pnpm 12 escribe dos)', () => {
    const dosDocumentos = `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.6.0
        version: 12.6.0

packages:

  '@pnpm/exe@12.6.0':
    resolution: {integrity: sha512-ccc}

snapshots:

  '@pnpm/exe@12.6.0': {}

---
${lock}`
    expect(extraerPaquetes(dosDocumentos)).toEqual([
      '@babel/core@7.29.7',
      '@pnpm/exe@12.6.0',
      'next@16.2.12',
    ])
  })

  it('devuelve vacio si no hay seccion packages', () => {
    expect(extraerPaquetes("lockfileVersion: '9.0'\n")).toEqual([])
  })
})

describe('leerAjustes', () => {
  it('lee el minimo, el modo estricto y las excepciones', () => {
    const yaml = `packages:
  - '.'
minimumReleaseAge: 10080 # siete dias
minimumReleaseAgeStrict: true
minimumReleaseAgeExclude:
  # motivo
  - next@16.4.1
  - 'zod'
engineStrict: true
`
    expect(leerAjustes(yaml)).toEqual({
      minutos: 10080,
      estricto: true,
      excepciones: ['next@16.4.1', 'zod'],
    })
  })

  it('un comentario en columna 0 dentro de la lista no la corta', () => {
    const yaml = `minimumReleaseAge: 10080
minimumReleaseAgeExclude:
# motivo de la primera, alta 2026-10-01, retirada 2026-10-15
  - next@16.4.1
# motivo de la segunda
  - 'zod'
engineStrict: true
`
    expect(leerAjustes(yaml).excepciones).toEqual(['next@16.4.1', 'zod'])
  })

  it('una clave posterior en columna 0 sigue cortando la lista', () => {
    const yaml = `minimumReleaseAgeExclude:
  - next@16.4.1
# comentario suelto
overrides:
  - falso@1.0.0
`
    expect(leerAjustes(yaml).excepciones).toEqual(['next@16.4.1'])
  })

  it('una lista vacia en una linea no inventa excepciones', () => {
    const yaml = 'minimumReleaseAge: 10080\nminimumReleaseAgeExclude: []\nengineStrict: true\n'
    expect(leerAjustes(yaml).excepciones).toEqual([])
  })

  it('sin las claves, no hay minimo ni modo estricto', () => {
    expect(leerAjustes('engineStrict: true\n')).toEqual({
      minutos: undefined,
      estricto: false,
      excepciones: [],
    })
  })
})

describe('estaExcepcionado', () => {
  it('un nombre solo cubre cualquier version', () => {
    expect(estaExcepcionado('zod', '4.6.6', ['zod'])).toBe(true)
  })

  it('nombre@version cubre solo esa version', () => {
    expect(estaExcepcionado('next', '16.4.1', ['next@16.4.1'])).toBe(true)
    expect(estaExcepcionado('next', '16.4.2', ['next@16.4.1'])).toBe(false)
  })

  it('admite varias versiones separadas por ||', () => {
    expect(estaExcepcionado('next', '16.4.2', ['next@16.4.1 || 16.4.2'])).toBe(true)
  })

  it('no confunde paquetes con scope ni nombres parecidos', () => {
    expect(estaExcepcionado('@babel/core', '7.0.0', ['@babel/core@7.0.0'])).toBe(true)
    expect(estaExcepcionado('next-intl', '4.0.0', ['next'])).toBe(false)
  })
})

describe('evaluar', () => {
  const base = { ahora, minutos: MINIMO_MINUTOS, excepciones: [] }

  it('acepta lo que tiene mas de 7 dias', () => {
    const r = evaluar({ ...base, paquetes: ['a@1.0.0'], tiempos: { 'a@1.0.0': hace(8) } })
    expect(r.incumplen).toEqual([])
    expect(r.sinFecha).toEqual([])
  })

  it('rechaza lo que tiene menos de 7 dias', () => {
    const r = evaluar({ ...base, paquetes: ['a@1.0.0'], tiempos: { 'a@1.0.0': hace(2) } })
    expect(r.incumplen.map((x) => x.id)).toEqual(['a@1.0.0'])
  })

  it('el limite exacto de 7 dias ya se acepta', () => {
    const r = evaluar({ ...base, paquetes: ['a@1.0.0'], tiempos: { 'a@1.0.0': hace(7) } })
    expect(r.incumplen).toEqual([])
  })

  it('una excepcion escrita deja pasar la version reciente', () => {
    const r = evaluar({
      ...base,
      excepciones: ['a@1.0.0'],
      paquetes: ['a@1.0.0'],
      tiempos: { 'a@1.0.0': hace(1) },
    })
    expect(r.incumplen).toEqual([])
  })

  it('la excepcion de una version no cubre otra', () => {
    const r = evaluar({
      ...base,
      excepciones: ['a@1.0.0'],
      paquetes: ['a@1.0.1'],
      tiempos: { 'a@1.0.1': hace(1) },
    })
    expect(r.incumplen.map((x) => x.id)).toEqual(['a@1.0.1'])
  })

  it('sin fecha de publicacion es un incumplimiento, no un pase', () => {
    const r = evaluar({ ...base, paquetes: ['a@1.0.0'], tiempos: {} })
    expect(r.sinFecha).toEqual(['a@1.0.0'])
  })

  it('una fecha ilegible tampoco pasa', () => {
    const r = evaluar({ ...base, paquetes: ['a@1.0.0'], tiempos: { 'a@1.0.0': 'ayer' } })
    expect(r.sinFecha).toEqual(['a@1.0.0'])
  })

  it('avisa de las excepciones que ya cumplen la antiguedad', () => {
    const r = evaluar({
      ...base,
      excepciones: ['a@1.0.0'],
      paquetes: ['a@1.0.0'],
      tiempos: { 'a@1.0.0': hace(30) },
    })
    expect(r.obsoletas).toEqual(['a@1.0.0'])
    expect(r.incumplen).toEqual([])
  })

  it('no avisa de una excepcion que todavia hace falta', () => {
    const r = evaluar({
      ...base,
      excepciones: ['a@1.0.0'],
      paquetes: ['a@1.0.0'],
      tiempos: { 'a@1.0.0': hace(1) },
    })
    expect(r.obsoletas).toEqual([])
  })
})

describe('MINIMO_MINUTOS', () => {
  it('son 7 dias', () => {
    expect(MINIMO_MINUTOS).toBe(10080)
  })
})
