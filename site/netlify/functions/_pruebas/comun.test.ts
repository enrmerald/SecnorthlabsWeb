import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buzonContacto,
  buzonIngestion,
  correoSinConfigurar,
  puedeEnviarCorreo,
  validarPeticion,
} from '../_comun.ts'

/**
 * Pruebas de `puedeEnviarCorreo`.
 *
 * Lo que no puede romperse en silencio: que sin las cuatro variables de
 * Microsoft la función entre en modo prueba, y que un tenant o un remitente con
 * forma de ruta no pase, porque van pegados en la URL de Entra y de Graph.
 */

const VARIABLES = [
  'MS_TENANT_ID',
  'MS_CLIENT_ID',
  'MS_CLIENT_SECRET',
  'MS_SENDER',
] as const

const BUZON = 'operaciones@secnorthlabs.eu'

const definirMicrosoft = () => {
  process.env.MS_TENANT_ID = '11111111-2222-3333-4444-555555555555'
  process.env.MS_CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  process.env.MS_CLIENT_SECRET = 'secreto-de-prueba'
  process.env.MS_SENDER = 'web@secnorthlabs.eu'
}

beforeEach(() => {
  for (const nombre of VARIABLES) delete process.env[nombre]
})

afterEach(() => {
  for (const nombre of VARIABLES) delete process.env[nombre]
})

describe('puedeEnviarCorreo', () => {
  it('con las cuatro variables válidas y buzón, sí', () => {
    definirMicrosoft()
    expect(puedeEnviarCorreo(BUZON)).toBe(true)
  })

  it('sin buzón de destino, no', () => {
    definirMicrosoft()
    expect(puedeEnviarCorreo(undefined)).toBe(false)
    expect(puedeEnviarCorreo('')).toBe(false)
  })

  it('sin ninguna variable, no', () => {
    expect(puedeEnviarCorreo(BUZON)).toBe(false)
  })

  it.each(['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SENDER'])(
    'sin %s, no',
    (nombre) => {
      definirMicrosoft()
      delete process.env[nombre]
      expect(puedeEnviarCorreo(BUZON)).toBe(false)
    },
  )

  it.each([
    ['MS_TENANT_ID', 'no-es-un-guid'],
    ['MS_TENANT_ID', '../common'],
    ['MS_TENANT_ID', '11111111-2222-3333-4444-5555 55555555'],
    ['MS_CLIENT_ID', '1234'],
    ['MS_CLIENT_SECRET', ''],
    ['MS_SENDER', 'sin-arroba'],
    ['MS_SENDER', 'web@secnorthlabs.eu/../admin'],
    ['MS_SENDER', 'web@secnorthlabs.eu?x=1'],
    ['MS_SENDER', 'web\\admin@secnorthlabs.eu'],
    ['MS_SENDER', 'web noreply@secnorthlabs.eu'],
    ['MS_SENDER', 'web@secnorthlabs'],
  ])('%s con formato inválido (%j), no', (nombre, valor) => {
    definirMicrosoft()
    process.env[nombre] = valor
    expect(puedeEnviarCorreo(BUZON)).toBe(false)
  })

  it('los espacios y saltos de línea al pegar las variables no la dejan en modo prueba', () => {
    definirMicrosoft()
    process.env.MS_TENANT_ID = ` ${process.env.MS_TENANT_ID}\n`
    process.env.MS_CLIENT_ID = `${process.env.MS_CLIENT_ID} `
    process.env.MS_CLIENT_SECRET = ` ${process.env.MS_CLIENT_SECRET}\r\n`
    process.env.MS_SENDER = ` ${process.env.MS_SENDER}`
    expect(puedeEnviarCorreo(BUZON)).toBe(true)
  })

  it('un secreto que solo son espacios no cuenta', () => {
    definirMicrosoft()
    process.env.MS_CLIENT_SECRET = '   '
    expect(puedeEnviarCorreo(BUZON)).toBe(false)
  })

  it.each([
    'operaciones@secnorthlabs.eu, info@secnorthlabs.eu',
    'operaciones@secnorthlabs.eu;info@secnorthlabs.eu',
    'Operaciones <operaciones@secnorthlabs.eu>',
    'operaciones@secnorthlabs',
    'sin-arroba',
  ])('un destino que no es un único correo (%j) deja el modo prueba a la vista', (destino) => {
    definirMicrosoft()
    expect(puedeEnviarCorreo(destino)).toBe(false)
  })

  describe('correoSinConfigurar', () => {
    it('es true solo cuando no hay nada: ni buzón ni ninguna variable', () => {
      expect(correoSinConfigurar(undefined)).toBe(true)
      expect(correoSinConfigurar('')).toBe(true)
      process.env.MS_SENDER = '   '
      expect(correoSinConfigurar('  ')).toBe(true)
    })

    it.each([...VARIABLES])('es false si solo está %s: configuración a medias', (nombre) => {
      process.env[nombre] = 'algo'
      expect(correoSinConfigurar(undefined)).toBe(false)
    })

    it('es false si solo hay buzón de destino', () => {
      expect(correoSinConfigurar(BUZON)).toBe(false)
    })

    it('es false con todo configurado: lo decide puedeEnviarCorreo', () => {
      definirMicrosoft()
      expect(correoSinConfigurar(BUZON)).toBe(false)
      expect(puedeEnviarCorreo(BUZON)).toBe(true)
    })
  })

  it('buzonContacto y buzonIngestion quitan los espacios del valor', () => {
    process.env.CONTACT_MAILBOX_TO = '  operaciones@secnorthlabs.eu\n'
    process.env.LEAD_MAILBOX_TO = ' leads-ingest@secnorthlabs.eu '
    try {
      expect(buzonContacto()).toBe('operaciones@secnorthlabs.eu')
      expect(buzonIngestion()).toBe('leads-ingest@secnorthlabs.eu')
    } finally {
      delete process.env.CONTACT_MAILBOX_TO
      delete process.env.LEAD_MAILBOX_TO
    }
  })
})

/**
 * Tope de cuerpo de `validarPeticion` (32 KB, en BYTES).
 *
 * Antes se leia el cuerpo entero y se comparaba `texto.length`, que cuenta
 * caracteres: un cuerpo de dos bytes por caracter podia doblar el tope sin que
 * nada lo notara.
 */
describe('validarPeticion: tope de cuerpo', () => {
  const TOPE = 32 * 1024

  const post = (cuerpo: BodyInit | null, cabeceras: Record<string, string> = {}) =>
    new Request('https://www.secnorthlabs.eu/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabeceras },
      body: cuerpo,
    })

  /** JSON valido de exactamente `bytes` bytes, con relleno de `ñ` (2 bytes cada una). */
  const jsonDe = (bytes: number) => {
    const base = new TextEncoder().encode('{"x":""}').byteLength
    const relleno = Math.floor((bytes - base) / 2)
    const cuerpo = JSON.stringify({ x: 'ñ'.repeat(relleno) })
    return cuerpo
  }

  it('acepta un cuerpo justo en el tope', async () => {
    const cuerpo = jsonDe(TOPE)
    expect(new TextEncoder().encode(cuerpo).byteLength).toBeLessThanOrEqual(TOPE)

    const resultado = await validarPeticion(post(cuerpo))

    expect('cuerpo' in resultado).toBe(true)
  })

  it('rechaza con 413 un cuerpo multibyte que pasa del tope en bytes aunque no en caracteres', async () => {
    // 20 000 caracteres de dos bytes: 20 000 < 32 768 caracteres, 40 000 > 32 768 bytes.
    const cuerpo = JSON.stringify({ x: 'ñ'.repeat(20_000) })
    expect(cuerpo.length).toBeLessThan(TOPE)
    expect(new TextEncoder().encode(cuerpo).byteLength).toBeGreaterThan(TOPE)

    const resultado = await validarPeticion(post(cuerpo))

    expect('rechazo' in resultado && resultado.rechazo.status).toBe(413)
  })

  it('rechaza por Content-Length declarado sin leer el cuerpo', async () => {
    const solicitud = post('{}', { 'Content-Length': String(TOPE + 1) })
    const leer = vi.spyOn(solicitud.body as ReadableStream, 'getReader')

    const resultado = await validarPeticion(solicitud)

    expect('rechazo' in resultado && resultado.rechazo.status).toBe(413)
    expect(leer).not.toHaveBeenCalled()
  })

  it('corta la lectura de un cuerpo sin Content-Length que pasa del tope', async () => {
    let enviados = 0
    const flujo = new ReadableStream<Uint8Array>({
      pull(control) {
        if (enviados >= 200) return control.close()
        enviados++
        control.enqueue(new TextEncoder().encode('x'.repeat(1024)))
      },
    })
    const solicitud = new Request('https://www.secnorthlabs.eu/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: flujo,
      duplex: 'half',
    } as RequestInit)

    const resultado = await validarPeticion(solicitud)

    expect('rechazo' in resultado && resultado.rechazo.status).toBe(413)
    // 200 KB en total: la lectura se paro muy por debajo.
    expect(enviados).toBeLessThan(60)
  })

  it('un cuerpo que no es JSON sigue dando 400, no 413', async () => {
    const resultado = await validarPeticion(post('no es json'))

    expect('rechazo' in resultado && resultado.rechazo.status).toBe(400)
  })
})
