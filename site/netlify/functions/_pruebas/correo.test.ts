import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enviarCorreo, reiniciarCacheToken, type CorreoSaliente } from '../_correo.ts'

/**
 * Pruebas del transporte de correo con Microsoft Graph.
 *
 * Ni Entra ni Graph se llaman de verdad: se sustituye `fetch`. Lo que se
 * comprueba no es que Microsoft funcione, sino lo que depende de nosotros y se
 * rompe en silencio: a quién se escribe, qué se registra, cuándo se reintenta
 * (y cuándo NO, porque Graph no tiene idempotencia) y que el token no se pide
 * dos veces.
 */

const TENANT = '11111111-2222-3333-4444-555555555555'
const CLIENTE = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const SECRETO = 'secreto-de-prueba-no-real'
const REMITENTE = 'web@secnorthlabs.eu'
const URL_TOKEN = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`
const URL_ENVIO = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(REMITENTE)}/sendMail`

const correo = (extra: Partial<CorreoSaliente> = {}): CorreoSaliente => ({
  para: 'operaciones@secnorthlabs.eu',
  asunto: 'Consulta web · MSSP OT · ref. 550E8400',
  html: '<p>Hola</p>',
  responderA: 'maria@acme.example',
  cabeceras: {
    'X-ISNLabs-Submission': '550e8400-e29b-41d4-a716-446655440000',
    'X-ISNLabs-Type': 'contact',
    'X-ISNLabs-Environment': 'production',
  },
  ...extra,
})

const tokenOk = (expiresIn: number | string = 3599) =>
  new Response(JSON.stringify({ access_token: 'tok-1', expires_in: expiresIn, token_type: 'Bearer' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

const aceptado = () => new Response(null, { status: 202, headers: { 'request-id': 'req-1' } })

/** `fetch` falso que responde por URL con la lista de respuestas, en orden. */
function simular(respuestas: { token?: Response[]; envio?: (Response | Error)[] }) {
  const token = [...(respuestas.token ?? [tokenOk()])]
  const envio = [...(respuestas.envio ?? [aceptado()])]
  return vi.fn(async (url: string) => {
    const cola = url === URL_TOKEN ? token : envio
    const siguiente = cola.length > 1 ? cola.shift() : cola[0]
    if (siguiente instanceof Error) throw siguiente
    return (siguiente as Response).clone()
  })
}

const llamadasA = (llamada: ReturnType<typeof vi.fn>, url: string) =>
  llamada.mock.calls.filter((c) => c[0] === url)

let registro: unknown[][]

beforeEach(() => {
  reiniciarCacheToken()
  registro = []
  for (const metodo of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, metodo).mockImplementation((...args: unknown[]) => {
      registro.push(args)
    })
  }
  process.env.MS_TENANT_ID = TENANT
  process.env.MS_CLIENT_ID = CLIENTE
  process.env.MS_CLIENT_SECRET = SECRETO
  process.env.MS_SENDER = REMITENTE
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  for (const nombre of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SENDER']) {
    delete process.env[nombre]
  }
})

describe('enviarCorreo · camino feliz', () => {
  it('pide token, envía y devuelve ok con el id de Microsoft', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: true, id: 'req-1' })
    expect(llamada).toHaveBeenCalledTimes(2)
    expect(llamada.mock.calls[0]?.[0]).toBe(URL_TOKEN)
    expect(llamada.mock.calls[1]?.[0]).toBe(URL_ENVIO)
  })

  it('pide el token con client_credentials y el ámbito de Graph', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())

    const [, opciones] = llamada.mock.calls[0] as unknown as [string, RequestInit]
    const cuerpo = new URLSearchParams(String(opciones.body))
    expect(cuerpo.get('grant_type')).toBe('client_credentials')
    expect(cuerpo.get('client_id')).toBe(CLIENTE)
    expect(cuerpo.get('client_secret')).toBe(SECRETO)
    expect(cuerpo.get('scope')).toBe('https://graph.microsoft.com/.default')
  })

  it('el destinatario sale del correo recibido y el envío lleva el token', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())

    const [, opciones] = llamada.mock.calls[1] as unknown as [string, RequestInit]
    expect((opciones.headers as Record<string, string>).Authorization).toBe('Bearer tok-1')
    const enviado = JSON.parse(opciones.body as string)
    expect(enviado.message.toRecipients).toEqual([
      { emailAddress: { address: 'operaciones@secnorthlabs.eu' } },
    ])
    expect(enviado.message.replyTo).toEqual([{ emailAddress: { address: 'maria@acme.example' } }])
    expect(enviado.message.body).toEqual({ contentType: 'HTML', content: '<p>Hola</p>' })
    expect(enviado.saveToSentItems).toBe(false)
  })

  it('el remitente va codificado en la URL', async () => {
    process.env.MS_SENDER = 'web+ops@secnorthlabs.eu'
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())

    expect(llamada.mock.calls[1]?.[0]).toBe(
      'https://graph.microsoft.com/v1.0/users/web%2Bops%40secnorthlabs.eu/sendMail',
    )
  })

  it('limpia los caracteres de control del asunto y del Reply-To', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo({ asunto: 'Consulta\r\nBcc: x@y.example', responderA: 'a@b.example\n' }))

    const enviado = JSON.parse((llamada.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)
    expect(enviado.message.subject).not.toMatch(/[\r\n]/)
    expect(enviado.message.replyTo[0].emailAddress.address).toBe('a@b.example')
  })

  it('solo envía las tres cabeceras permitidas, todas X-', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(
      correo({
        cabeceras: {
          'X-ISNLabs-Schema': '1.0',
          'X-ISNLabs-Submission': 'abc',
          'X-ISNLabs-Type': 'contact',
          'X-ISNLabs-Environment': 'production',
          'X-Entity-Ref-ID': 'abc',
          Bcc: 'victima@example.com',
        },
      }),
    )

    const enviado = JSON.parse((llamada.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)
    const nombres = (enviado.message.internetMessageHeaders as { name: string }[]).map((h) => h.name)
    expect(nombres).toEqual(['X-ISNLabs-Submission', 'X-ISNLabs-Type', 'X-ISNLabs-Environment'])
    expect(nombres.length).toBeLessThanOrEqual(5)
    expect(nombres.every((n) => n.startsWith('X-'))).toBe(true)
  })
})

describe('enviarCorreo · token', () => {
  it('no vuelve a pedir token en el segundo envío', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())
    await enviarCorreo(correo())

    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(1)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('dos envíos simultáneos comparten una sola petición de token', async () => {
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    const [a, b] = await Promise.all([enviarCorreo(correo()), enviarCorreo(correo())])

    expect(a.ok && b.ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(1)
  })

  it('pide otro token cuando el anterior está a menos de cinco minutos de caducar', async () => {
    // expires_in = 200 s: ya dentro del margen de 300 s, así que no se reutiliza.
    const llamada = simular({ token: [tokenOk(200)] })
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())
    await enviarCorreo(correo())

    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
  })

  it('el token que falla no se cachea', async () => {
    const llamada = simular({
      token: [new Response('{}', { status: 401 }), tokenOk()],
    })
    vi.stubGlobal('fetch', llamada)

    const primero = await enviarCorreo(correo())
    const segundo = await enviarCorreo(correo())

    expect(primero).toEqual({ ok: false, codigo: 401 })
    expect(segundo.ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
  })

  it('token 401 (secreto caducado): falla con 401 y no llega a enviar', async () => {
    const llamada = simular({
      token: [
        new Response(JSON.stringify({ error: 'invalid_client', error_description: 'AADSTS7000222: ...' }), {
          status: 401,
        }),
      ],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 401 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(0)
  })

  it('una respuesta de token sin access_token es un fallo, no un envío con «undefined»', async () => {
    const llamada = simular({ token: [new Response(JSON.stringify({ expires_in: 3599 }), { status: 200 })] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(false)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(0)
  })

  it('un timeout al pedir el token no se reintenta', async () => {
    const llamada = vi.fn().mockRejectedValue(new DOMException('timeout', 'AbortError'))
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 0 })
    expect(llamada).toHaveBeenCalledTimes(1)
  })
})

describe('enviarCorreo · errores del envío', () => {
  it('403 (buzón fuera del ámbito): falla y no reintenta', async () => {
    const llamada = simular({ envio: [new Response('{}', { status: 403 })] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 403 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
  })

  it('503 con Retry-After corto y luego 202: reintenta una vez y llega a enviar', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 503, headers: { 'Retry-After': '1' } }), aceptado()],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('503 con Retry-After siempre: dos intentos y no más', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 503, headers: { 'Retry-After': '0' } })],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 503 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it.each([500, 502, 503, 504])(
    '%i sin Retry-After NO se reintenta: el mensaje pudo encolarse y duplicarse',
    async (estado) => {
      const llamada = simular({ envio: [new Response('', { status: estado }), aceptado()] })
      vi.stubGlobal('fetch', llamada)

      const resultado = await enviarCorreo(correo())

      expect(resultado).toEqual({ ok: false, codigo: estado })
      expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
    },
  )

  it('503 con Retry-After largo: no reintenta, no cabe en el presupuesto', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 503, headers: { 'Retry-After': '30' } }), aceptado()],
    })
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())

    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
  })

  it('429 con Retry-After de un segundo: reintenta, cabe', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 429, headers: { 'Retry-After': '1' } }), aceptado()],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('429 con Retry-After: no reintenta', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 429, headers: { 'Retry-After': '30' } })],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 429 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
  })

  it('429 sin Retry-After: reintenta una vez', async () => {
    const llamada = simular({ envio: [new Response('', { status: 429 }), aceptado()] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('un timeout del envío NO se reintenta: podría haberse aceptado y duplicarse', async () => {
    const llamada = simular({ envio: [new DOMException('timeout', 'AbortError') as unknown as Error] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 0 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
  })

  it('un 200 en lugar de 202 no se da por enviado', async () => {
    const llamada = simular({ envio: [new Response('{}', { status: 200 })] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 200 })
  })

  it('un 401 en el envío pide otro token y reintenta una vez: no procesó nada', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 401 }), aceptado()],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('un segundo 401 no se reintenta: las credenciales no valen', async () => {
    const llamada = simular({ envio: [new Response('', { status: 401 })] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 401 })
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('un 401 tardío no descarta un token más nuevo que ya está en caché', async () => {
    // Un envío sigue en vuelo con un token viejo mientras otro ya ha renovado el
    // token. Si el 401 del primero vaciara la caché sin mirar, tiraría el token
    // bueno y el siguiente envío pagaría una petición a Entra que no hacía falta.
    const tokenCon = (valor: string, expiresIn: number) =>
      new Response(JSON.stringify({ access_token: valor, expires_in: expiresIn }), { status: 200 })
    const tokens = [tokenCon('tok-viejo', 0), tokenCon('tok-nuevo', 3599)]
    let rechazarViejo!: (r: Response) => void
    const envioViejo = new Promise<Response>((r) => (rechazarViejo = r))

    const llamada = vi.fn(async (url: string, init: RequestInit) => {
      if (url === URL_TOKEN) return tokens.shift() as Response
      const autorizacion = (init.headers as Record<string, string>).Authorization
      return autorizacion === 'Bearer tok-viejo' ? envioViejo : aceptado()
    })
    vi.stubGlobal('fetch', llamada)

    const enVuelo = enviarCorreo(correo())
    await vi.waitFor(() => expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1))

    // `expires_in: 0` deja el token viejo caducado al instante: este envío pide otro.
    expect((await enviarCorreo(correo())).ok).toBe(true)

    // El 401 tardío reintenta, pero con el token nuevo que ya estaba en caché, no
    // con uno pedido a Entra: la caché no se vacía ni se paga otra petición.
    rechazarViejo(new Response('', { status: 401 }))
    expect((await enVuelo).ok).toBe(true)

    expect((await enviarCorreo(correo())).ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
  })
})

describe('enviarCorreo · tiempos y plazo', () => {
  it('pide 2 s al token y 5 s al envío: Exchange tarda más de 2,5 s', async () => {
    const tiempos = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal('fetch', simular({}))

    await enviarCorreo(correo())

    expect(tiempos.mock.calls.map((c) => c[0])).toEqual([2000, 5000])
  })

  it('no empieza un segundo intento si el primero ya gastó el plazo', async () => {
    let ahora = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => ahora)
    const llamada = vi.fn(async (url: string) => {
      if (url === URL_TOKEN) return tokenOk()
      // El primer envío tarda 7 s en responder 429: quedan 1 s, y un segundo
      // intento no puede terminar a tiempo.
      ahora += 7000
      return new Response('', { status: 429 })
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 429 })
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
  })

  it('recorta el tiempo del envío a lo que queda del plazo', async () => {
    let ahora = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => ahora)
    const tiempos = vi.spyOn(AbortSignal, 'timeout')
    const llamada = vi.fn(async (url: string) => {
      if (url === URL_TOKEN) {
        ahora += 4000 // un Entra lento
        return tokenOk()
      }
      return aceptado()
    })
    vi.stubGlobal('fetch', llamada)

    await enviarCorreo(correo())

    // Quedan 8000 - 4000 = 4000 ms, menos que los 5000 del envío.
    expect(tiempos.mock.calls.map((c) => c[0])).toEqual([2000, 4000])
  })

  /**
   * Las esperas entre intentos (≤ 1 s) se ejecutan al instante y se anotan; los
   * temporizadores largos, como el del plazo del token, siguen siendo reales.
   */
  function anotarEsperas() {
    const esperas: number[] = []
    const real = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
      ...resto: unknown[]
    ) => {
      if (ms !== undefined && ms <= 1000) {
        esperas.push(ms)
        fn()
        return 0 as unknown as ReturnType<typeof setTimeout>
      }
      return real(fn, ms, ...(resto as []))
    }) as typeof setTimeout)
    return esperas
  }

  it('429 con Retry-After de 1 s espera 1000 ms antes del segundo intento', async () => {
    const esperas = anotarEsperas()
    vi.stubGlobal(
      'fetch',
      simular({ envio: [new Response('', { status: 429, headers: { 'Retry-After': '1' } }), aceptado()] }),
    )

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(esperas).toEqual([1000])
  })

  it('429 sin Retry-After espera solo los 400 ms de base', async () => {
    const esperas = anotarEsperas()
    vi.stubGlobal('fetch', simular({ envio: [new Response('', { status: 429 }), aceptado()] }))

    await enviarCorreo(correo())

    expect(esperas).toEqual([400])
  })

  it('503 con Retry-After: 0 no espera menos de los 400 ms de base', async () => {
    const esperas = anotarEsperas()
    vi.stubGlobal(
      'fetch',
      simular({ envio: [new Response('', { status: 503, headers: { 'Retry-After': '0' } }), aceptado()] }),
    )

    await enviarCorreo(correo())

    expect(esperas).toEqual([400])
  })

  it('un token que no contesta no deja colgado al envío más allá de su plazo', async () => {
    vi.useFakeTimers()
    // La petición compartida no responde nunca (ni siquiera aborta): quien espera
    // el token debe soltarse a los 2 s por su cuenta.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    )

    const envio = enviarCorreo(correo())
    await vi.advanceTimersByTimeAsync(2001)

    expect(await envio).toEqual({ ok: false, codigo: 0 })
  })
})

describe('enviarCorreo · diagnóstico sin fugas', () => {
  it('token 401: devuelve el código AADSTS, no el cuerpo', async () => {
    const llamada = simular({
      token: [
        new Response(
          JSON.stringify({
            error: 'invalid_client',
            error_codes: [7000222],
            error_description: `AADSTS7000222: ${SECRETO}`,
          }),
          { status: 401 },
        ),
      ],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 401, detalle: 'AADSTS7000222' })
    expect(JSON.stringify(resultado)).not.toContain(SECRETO)
  })

  it('ignora un error_codes que no es un número entero positivo', async () => {
    const llamada = simular({
      token: [new Response(JSON.stringify({ error_codes: ['<script>', -1] }), { status: 400 })],
    })
    vi.stubGlobal('fetch', llamada)

    expect(await enviarCorreo(correo())).toEqual({ ok: false, codigo: 400 })
  })

  it('403 de Graph: devuelve el error.code, no el mensaje con el buzón', async () => {
    const llamada = simular({
      envio: [
        new Response(
          JSON.stringify({ error: { code: 'ErrorAccessDenied', message: `sin acceso a ${REMITENTE}` } }),
          { status: 403 },
        ),
      ],
    })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 403, detalle: 'ErrorAccessDenied' })
    expect(JSON.stringify(resultado)).not.toContain(REMITENTE)
  })

  it('descarta un error.code que no es una palabra corta', async () => {
    const llamada = simular({
      envio: [new Response(JSON.stringify({ error: { code: `a b ${REMITENTE}` } }), { status: 403 })],
    })
    vi.stubGlobal('fetch', llamada)

    expect(await enviarCorreo(correo())).toEqual({ ok: false, codigo: 403 })
  })
})

describe('enviarCorreo · variables con espacios', () => {
  it('quita los espacios y saltos de línea que se cuelan al pegar las variables', async () => {
    process.env.MS_TENANT_ID = `  ${TENANT}\n`
    process.env.MS_CLIENT_ID = `${CLIENTE} `
    process.env.MS_CLIENT_SECRET = ` ${SECRETO}\r\n`
    process.env.MS_SENDER = ` ${REMITENTE} `
    const llamada = simular({})
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(1)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(1)
    const peticionToken = (llamada.mock.calls[0] as unknown[])[1] as { body: URLSearchParams }
    expect(peticionToken.body.get('client_secret')).toBe(SECRETO)
    expect(peticionToken.body.get('client_id')).toBe(CLIENTE)
  })
})

describe('enviarCorreo · sin configuración y sin fugas', () => {
  it.each(['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SENDER'])(
    'sin %s no llama a nadie',
    async (nombre) => {
      delete process.env[nombre]
      const llamada = vi.fn()
      vi.stubGlobal('fetch', llamada)

      const resultado = await enviarCorreo(correo())

      expect(resultado).toEqual({ ok: false, codigo: 0 })
      expect(llamada).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['MS_TENANT_ID', '../otro-tenant'],
    ['MS_TENANT_ID', 'contoso.onmicrosoft.com'],
    ['MS_CLIENT_ID', 'no-es-un-guid'],
    ['MS_SENDER', 'a/b@secnorthlabs.eu'],
    ['MS_SENDER', 'sin-arroba'],
  ])('con %s mal formado (%s) no llama a nadie: ni a Entra ni a Graph', async (nombre, valor) => {
    process.env[nombre] = valor
    const llamada = vi.fn()
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 0 })
    expect(llamada).not.toHaveBeenCalled()
  })

  it('no escribe nada en la consola, ni siquiera cuando falla', async () => {
    vi.stubGlobal(
      'fetch',
      simular({
        token: [new Response(JSON.stringify({ error_description: SECRETO }), { status: 401 })],
      }),
    )
    await enviarCorreo(correo())

    reiniciarCacheToken()
    vi.stubGlobal('fetch', simular({ envio: [new Response(`{"detalle":"${SECRETO}"}`, { status: 500 })] }))
    await enviarCorreo(correo())

    expect(registro).toEqual([])
  })
})
