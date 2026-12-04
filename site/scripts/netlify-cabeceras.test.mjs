import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Lineas de `netlify.toml` que no son comentario: el fichero explica el porque citando las cabeceras. */
const toml = readFileSync(join(root, 'netlify.toml'), 'utf8')
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n')

const valorDe = (cabecera) => {
  const m = new RegExp(`^\\s*${cabecera}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'm').exec(toml)
  return m?.[1]
}

const directivas = (politica) =>
  Object.fromEntries(
    politica.split(';').map((d) => {
      const [nombre, ...valores] = d.trim().split(/\s+/)
      return [nombre, valores.join(' ')]
    }),
  )

describe('CSP en bloqueo', () => {
  const politica = valorDe('Content-Security-Policy')

  it('existe', () => {
    expect(politica).toBeTruthy()
  })

  it('lleva exactamente las cuatro directivas que no dependen de medir trafico', () => {
    expect(directivas(politica)).toEqual({
      'object-src': "'none'",
      'base-uri': "'self'",
      'frame-ancestors': "'none'",
      'form-action': "'self'",
    })
  })

  it('no lleva directivas de carga de recursos: esas siguen en Report-Only', () => {
    for (const prohibida of ['default-src', 'script-src', 'connect-src', 'img-src', 'style-src', 'frame-src', 'font-src']) {
      expect(politica).not.toContain(prohibida)
    }
  })

  it('no abre nada: ni comodines ni hosts ni unsafe-*', () => {
    expect(politica).not.toMatch(/\*|https?:|unsafe-/)
  })
})

describe('CSP en modo informe', () => {
  const informe = valorDe('Content-Security-Policy-Report-Only')

  it('sigue completa y con sumidero', () => {
    const d = directivas(informe)
    expect(d['default-src']).toBe("'self'")
    expect(d['script-src']).toBeDefined()
    expect(d['report-uri']).toBe('/api/csp-report')
    expect(d['report-to']).toBe('csp')
  })

  it('el grupo de informes esta declarado', () => {
    expect(valorDe('Reporting-Endpoints')).toContain('/api/csp-report')
  })

  it('frame-ancestors coincide con el de la politica en bloqueo', () => {
    const enBloqueo = directivas(valorDe('Content-Security-Policy'))
    expect(directivas(informe)['frame-ancestors']).toBe(enBloqueo['frame-ancestors'])
  })
})

describe('X-Frame-Options', () => {
  it('se mantiene en DENY para los navegadores que no entienden la CSP', () => {
    expect(valorDe('X-Frame-Options')).toBe('DENY')
  })
})
