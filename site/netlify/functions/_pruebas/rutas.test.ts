import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as contact from '../contact.ts'
import * as cspReport from '../csp-report.ts'
import * as quote from '../quote.ts'

/**
 * Ruta pública y límites de las funciones.
 *
 * Existen por un hueco concreto: el límite de peticiones colgaba de la redirección
 * `/api/contact` de `netlify.toml`, que reescribía a `/.netlify/functions/contact`.
 * Llamando a esa URL directamente no pasaba por la regla, y con ella se esquivaba
 * el único freno al volumen de correos. Con `config.path`, Netlify sirve la
 * función solo en la ruta pública y el límite va en el propio código.
 *
 * Si alguien devuelve las redirecciones, o quita el `path` o el `rateLimit` de una
 * función, el CI falla aquí y no se descubre en producción.
 */

const funciones = join(import.meta.dirname, '..')
const toml = readFileSync(join(funciones, '..', '..', 'netlify.toml'), 'utf8')

describe('ruta pública de cada función', () => {
  it('contact responde solo en /api/contact', () => {
    expect(contact.config.path).toBe('/api/contact')
  })

  it('quote responde solo en /api/quote', () => {
    expect(quote.config.path).toBe('/api/quote')
  })

  it('csp-report responde solo en /api/csp-report', () => {
    expect(cspReport.config.path).toBe('/api/csp-report')
  })

  it('toda función declara su path: sin él quedaría solo en la URL por defecto, sin límite', () => {
    const nombres = readdirSync(funciones)
      .filter((f) => f.endsWith('.ts') && !f.startsWith('_'))
      .map((f) => f.slice(0, -3))
      .sort()
    expect(nombres).toEqual(['contact', 'csp-report', 'quote'])
  })
})

describe('límite de peticiones', () => {
  it('contact: 20 por minuto, por IP y dominio', () => {
    expect(contact.config.rateLimit).toEqual({
      windowLimit: 20,
      windowSize: 60,
      aggregateBy: ['ip', 'domain'],
    })
  })

  it('csp-report: 60 por minuto, por IP y dominio', () => {
    expect(cspReport.config.rateLimit).toEqual({
      windowLimit: 60,
      windowSize: 60,
      aggregateBy: ['ip', 'domain'],
    })
  })

  it('nunca solo por dominio: es de Enterprise y cortaría a todos los visitantes a la vez', () => {
    for (const { config } of [contact, cspReport]) {
      expect(config.rateLimit.aggregateBy).toContain('ip')
    }
  })

  it('la ventana cabe en el máximo de Netlify (180 s)', () => {
    for (const { config } of [contact, cspReport]) {
      expect(config.rateLimit.windowSize).toBeGreaterThanOrEqual(1)
      expect(config.rateLimit.windowSize).toBeLessThanOrEqual(180)
    }
  })
})

describe('netlify.toml', () => {
  // Se miran solo las líneas que no son comentario: el fichero explica el porqué
  // citando precisamente estas URLs.
  const lineas = toml
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n')

  it('ninguna redirección apunta a la URL por defecto de una función', () => {
    expect(lineas).not.toMatch(/\.netlify\/functions/)
  })

  it('no hay redirección /api/*: la ruta pública es de la propia función', () => {
    expect(lineas).not.toMatch(/from\s*=\s*"\/api\//)
  })

  it('no hay límites en el toml: Netlify no los admite para funciones', () => {
    expect(lineas).not.toMatch(/rate_limit/)
  })
})
