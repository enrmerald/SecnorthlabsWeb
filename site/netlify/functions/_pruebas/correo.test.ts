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

  it('503 y luego 202: reintenta una vez y llega a enviar', async () => {
    const llamada = simular({ envio: [new Response('', { status: 503 }), aceptado()] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado.ok).toBe(true)
    expect(llamadasA(llamada, URL_ENVIO)).toHaveLength(2)
  })

  it('503 siempre: dos intentos y no más', async () => {
    const llamada = simular({ envio: [new Response('', { status: 503 })] })
    vi.stubGlobal('fetch', llamada)

    const resultado = await enviarCorreo(correo())

    expect(resultado).toEqual({ ok: false, codigo: 503 })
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

  it('un 401 en el envío descarta el token para el siguiente', async () => {
    const llamada = simular({
      envio: [new Response('', { status: 401 }), aceptado()],
    })
    vi.stubGlobal('fetch', llamada)

    const primero = await enviarCorreo(correo())
    const segundo = await enviarCorreo(correo())

    expect(primero).toEqual({ ok: false, codigo: 401 })
    // En el primero no se reintenta (no cabe otro token en el presupuesto) y el
    // segundo envío, con token nuevo, sí sale.
    expect(segundo.ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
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

    rechazarViejo(new Response('', { status: 401 }))
    expect(await enVuelo).toEqual({ ok: false, codigo: 401 })

    expect((await enviarCorreo(correo())).ok).toBe(true)
    expect(llamadasA(llamada, URL_TOKEN)).toHaveLength(2)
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
