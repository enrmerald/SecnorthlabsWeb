import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const txt = readFileSync(join(root, 'public', '.well-known', 'security.txt'), 'utf8').replace(/\r\n/g, '\n')
const toml = readFileSync(join(root, 'netlify.toml'), 'utf8')
const empresa = readFileSync(join(root, 'src', 'lib', 'empresa.ts'), 'utf8')

// `\\s` y no `\s`: en una plantilla de cadena `\s` se queda en una `s` suelta, y el
// patron real era `^Contact:s*(.+)$`. Pasaba por casualidad (`.+` se comia el
// espacio y `trim` lo quitaba), pero un valor que empezara por «s» perdia esa letra
// y un tabulador tras los dos puntos no se reconocia.
const campo = (nombre, texto = txt) =>
  new RegExp(`^${nombre}:\\s*(.+)$`, 'm').exec(texto)?.[1].trim()

/**
 * Pruebas de `security.txt` (RFC 9116).
 *
 * Una `security.txt` caducada es peor que ninguna: los escaneres la dan por invalida
 * y quien quiera avisar no sabe a quien. Por eso la prueba falla cuando `Expires` ya
 * ha pasado, y tambien cuando esta a mas de un ano, que el RFC no permite.
 */
describe('campo() (el lector de campos de security.txt)', () => {
  it('no se come la primera letra de un valor que empieza por «s»', () => {
    expect(campo('Policy', 'Policy: https://secnorthlabs.eu/seguridad')).toBe('https://secnorthlabs.eu/seguridad')
    expect(campo('Preferred-Languages', 'Preferred-Languages: sv, es')).toBe('sv, es')
  })

  it('admite tabuladores y varios espacios tras los dos puntos', () => {
    expect(campo('Contact', 'Contact:\tmailto:info@secnorthlabs.eu')).toBe('mailto:info@secnorthlabs.eu')
    expect(campo('Contact', 'Contact:    mailto:info@secnorthlabs.eu')).toBe('mailto:info@secnorthlabs.eu')
  })

  it('sin el campo, devuelve undefined', () => {
    expect(campo('Expires', 'Contact: mailto:info@secnorthlabs.eu')).toBeUndefined()
  })
})

describe('security.txt', () => {
  it('tiene los campos obligatorios: Contact y Expires', () => {
    expect(campo('Contact')).toBeTruthy()
    expect(campo('Expires')).toBeTruthy()
  })

  it('Contact es un mailto al correo publico de la empresa', () => {
    const correo = /email:\s*'([^']+)'/.exec(empresa)?.[1]
    expect(correo).toBeTruthy()
    expect(campo('Contact')).toBe(`mailto:${correo}`)
  })

  it('Expires es una fecha ISO valida', () => {
    expect(campo('Expires')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/)
    expect(Number.isNaN(Date.parse(campo('Expires')))).toBe(false)
  })

  it('no ha caducado: hay que renovarla (ver SECURITY.md)', () => {
    expect(Date.parse(campo('Expires'))).toBeGreaterThan(Date.now())
  })

  it('no caduca a mas de un ano, el maximo del RFC 9116', () => {
    expect(Date.parse(campo('Expires'))).toBeLessThanOrEqual(Date.now() + 366 * 86_400_000)
  })

  it('Canonical apunta a su propia ruta en el dominio del sitio', () => {
    expect(campo('Canonical')).toBe('https://secnorthlabs.eu/.well-known/security.txt')
  })

  it('se sirve como texto plano UTF-8 y sin cache larga', () => {
    const bloque = /for = "\/\.well-known\/security\.txt"[\s\S]*?(?=\n\[\[|$)/.exec(toml)?.[0] ?? ''
    expect(bloque).toContain('Content-Type = "text/plain; charset=utf-8"')
    expect(bloque).toContain('must-revalidate')
  })
})
