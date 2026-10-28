import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { puedeEnviarCorreo } from '../_comun.ts'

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
  'RESEND_API_KEY',
  'RESEND_FROM',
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
    ['MS_TENANT_ID', ' 11111111-2222-3333-4444-555555555555'],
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

  it('las variables de Resend ya no autorizan nada', () => {
    process.env.RESEND_API_KEY = 're_prueba'
    process.env.RESEND_FROM = 'ISN Labs Web <web@secnorthlabs.eu>'
    expect(puedeEnviarCorreo(BUZON)).toBe(false)
  })
})
