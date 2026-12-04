import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PEOR_CASO_MS, PRESUPUESTO_MS, reiniciarCacheToken } from '../_correo.ts'
import { avisoContacto } from '../_plantillas/aviso-contacto.ts'
import handler from '../contact.ts'

/**
 * Pruebas de `POST /api/contact`.
 *
 * Microsoft no se llama de verdad: se sustituye `fetch`. Lo que se comprueba no
 * es que Entra o Graph funcionen -eso es cosa suya- sino las tres cosas que
 * dependen de nosotros y que, si se rompen, se rompen en silencio:
 *
 * 1. Que sin claves NO se envía y se dice (`delivery: 'skipped'`).
 * 2. Que si Microsoft falla NO se responde «recibido».
 * 3. Que ni el asunto ni las trazas llevan datos personales.
 */

const SUBMISSION_ID = '550e8400-e29b-41d4-a716-446655440000'

/** Envío válido, con el tiempo del antispam ya superado. */
const cuerpoValido = () => ({
  schemaVersion: '1.0',
  submissionId: SUBMISSION_ID,
  type: 'contact',
  locale: 'es',
  createdAt: '2026-07-30T10:00:00.000Z',
  privacy: { acknowledged: true, noticeVersion: '2026-07-28' },
  marketing: { optIn: false, textVersion: '2026-07-28' },
  contact: {
    firstName: 'María José',
    lastName: 'García Pérez',
    company: 'Acme Industrial S.A.',
    email: 'maria@acme.example',
    phone: '+34 600 000 000',
    title: 'CISO',
  },
  data: { need: 'MSSP OT', message: 'Tenemos dos plantas con PLC antiguos.' },
  antispam: { honeypot: '', renderedAt: Date.now() - 10_000 },
})

const peticion = (cuerpo: unknown) =>
  new Request('https://www.secnorthlabs.eu/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify(cuerpo),
  })

const TENANT = '11111111-2222-3333-4444-555555555555'
const URL_TOKEN = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`
const URL_ENVIO = 'https://graph.microsoft.com/v1.0/users/web%40secnorthlabs.eu/sendMail'

const tokenOk = () =>
  new Response(JSON.stringify({ access_token: 'tok-1', expires_in: 3599 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

/** Respuesta de Graph cuando acepta el envío: 202 y sin cuerpo. */
const graphOk = () => new Response(null, { status: 202 })

/**
 * `fetch` falso: contesta el token a la llamada de Entra y, a la de Graph, lo que
 * se le diga, en orden (la última se repite).
 */
const servidor = (...envio: Response[]) => {
  const cola = envio.length > 0 ? [...envio] : [graphOk()]
  return vi.fn(async (url: string) => {
    if (url === URL_TOKEN) return tokenOk()
    const siguiente = cola.length > 1 ? cola.shift() : cola[0]
    return (siguiente as Response).clone()
  })
}

type Llamada = ReturnType<typeof vi.fn>

/** Las llamadas que fueron a Graph, sin contar la del token. */
const aGraph = (llamada: Llamada) => llamada.mock.calls.filter((c) => c[0] === URL_ENVIO)

/** El cuerpo, ya parseado, del primer envío a Graph. */
const enviado = (llamada: Llamada) => {
  const [, opciones] = aGraph(llamada)[0] as unknown as [string, RequestInit]
  return JSON.parse(opciones.body as string) as {
    message: {
      subject: string
      body: { content: string }
      toRecipients: { emailAddress: { address: string } }[]
      replyTo: { emailAddress: { address: string } }[]
    }
  }
}

let traza: string[]

beforeEach(() => {
  traza = []
  vi.spyOn(console, 'log').mockImplementation((linea: unknown) => {
    traza.push(String(linea))
  })
  reiniciarCacheToken()
  process.env.MS_TENANT_ID = TENANT
  process.env.MS_CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  process.env.MS_CLIENT_SECRET = 'secreto-de-prueba-no-real'
  process.env.MS_SENDER = 'web@secnorthlabs.eu'
  process.env.CONTACT_MAILBOX_TO = 'operaciones@secnorthlabs.eu'
  process.env.MAIL_ENVIRONMENT = 'production'
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const nombre of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SENDER']) {
    delete process.env[nombre]
  }
  delete process.env.CONTACT_MAILBOX_TO
  delete process.env.MAIL_ENVIRONMENT
})

describe('contact', () => {
  it('envía por Graph y responde delivery: sent', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))
    const datos = (await respuesta.json()) as Record<string, unknown>

    expect(respuesta.status).toBe(200)
    expect(datos.delivery).toBe('sent')
    expect(datos.reference).toBe('550E8400')
    // Una al token y otra al envío.
    expect(llamada).toHaveBeenCalledTimes(2)
    expect(aGraph(llamada)).toHaveLength(1)

    const cuerpo = enviado(llamada)
    // El destinatario sale del entorno, nunca del cuerpo de la petición.
    expect(cuerpo.message.toRecipients).toEqual([
      { emailAddress: { address: 'operaciones@secnorthlabs.eu' } },
    ])
    // Responder al aviso escribe a la persona, no al buzón.
    expect(cuerpo.message.replyTo).toEqual([{ emailAddress: { address: 'maria@acme.example' } }])
  })

  it('el destinatario es siempre CONTACT_MAILBOX_TO aunque el cuerpo intente otro', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    // El esquema es `.strict()`: un `to` o un `recipient` es un 400, y nada sale.
    const respuesta = await handler(
      peticion({ ...cuerpoValido(), to: 'victima@example.com', recipient: 'victima@example.com' }),
    )

    expect(respuesta.status).toBe(400)
    expect(llamada).not.toHaveBeenCalled()
  })

  it('no pone datos personales en el asunto', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    await handler(peticion(cuerpoValido()))

    const { subject } = enviado(llamada).message

    for (const dato of ['María', 'García', 'maria@acme.example', '600 000 000', 'Acme']) {
      expect(subject).not.toContain(dato)
    }
    expect(subject).toContain('MSSP OT')
    expect(subject).toContain('550E8400')
    expect(subject).not.toMatch(/\p{Cc}/u)
  })

  it('escapa el HTML del mensaje', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    const cuerpo = cuerpoValido()
    cuerpo.data.message = '<img src=x onerror="alert(1)">'
    await handler(peticion(cuerpo))

    const html = enviado(llamada).message.body.content

    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x')
  })

  it('compone el aviso en inglés cuando el envío es en inglés', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    const cuerpo = cuerpoValido()
    cuerpo.locale = 'en'
    await handler(peticion(cuerpo))

    const { message } = enviado(llamada)

    expect(message.subject).toContain('Website contact')
    expect(message.body.content).toContain('New website enquiry')
  })

  it('responde 503 y no dice «recibido» si Graph falla', async () => {
    const llamada = servidor(new Response('', { status: 500 }))
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))
    const datos = (await respuesta.json()) as Record<string, unknown>

    expect(respuesta.status).toBe(503)
    expect(datos.ok).toBe(false)
    expect(datos.error).toBe('unavailable')
    // Un 500 sin más NO se reintenta: el mensaje pudo encolarse antes del error y
    // repetirlo mandaría el aviso dos veces.
    expect(aGraph(llamada)).toHaveLength(1)
  })

  it('un 503 con Retry-After corto se reintenta una vez y el visitante ve el éxito', async () => {
    let envios = 0
    const llamada = vi.fn(async (url: string) => {
      if (url === URL_TOKEN) return tokenOk()
      envios += 1
      return envios === 1
        ? new Response('', { status: 503, headers: { 'Retry-After': '1' } })
        : new Response(null, { status: 202 })
    })
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))

    expect(respuesta.status).toBe(200)
    expect(aGraph(llamada)).toHaveLength(2)
  })

  it('un fallo de Graph con código se registra con ese código y sin el cuerpo', async () => {
    const llamada = servidor(
      new Response(
        JSON.stringify({ error: { code: 'ErrorAccessDenied', message: 'sin acceso a web@secnorthlabs.eu' } }),
        { status: 403 },
      ),
    )
    vi.stubGlobal('fetch', llamada)

    await handler(peticion(cuerpoValido()))

    expect(traza).toHaveLength(1)
    expect(traza[0]).toContain('fallo_correo_403_ErrorAccessDenied')
    expect(traza[0]).not.toContain('sin acceso')
  })

  it('con el secreto caducado registra el código AADSTS, que no es el secreto', async () => {
    const llamada = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error_codes: [7000222], error_description: 'AADSTS7000222: secreto-de-prueba-no-real' }),
          { status: 401 },
        ),
    )
    vi.stubGlobal('fetch', llamada)

    await handler(peticion(cuerpoValido()))

    expect(traza[0]).toContain('fallo_correo_401_AADSTS7000222')
    expect(traza[0]).not.toContain('secreto-de-prueba-no-real')
  })

  it('responde 503 si Entra rechaza el secreto, con traza fallo_correo_401 sin el cuerpo', async () => {
    const llamada = vi.fn(
      async () =>
        new Response(JSON.stringify({ error_description: 'AADSTS7000222: secreto-de-prueba-no-real' }), {
          status: 401,
        }),
    )
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))

    expect(respuesta.status).toBe(503)
    expect(llamada).toHaveBeenCalledTimes(1)
    expect(traza).toHaveLength(1)
    expect(traza[0]).toContain('fallo_correo_401')
    expect(traza[0]).not.toContain('AADSTS')
    expect(traza[0]).not.toContain('secreto-de-prueba-no-real')
  })

  it('no reintenta un 4xx de Graph', async () => {
    const llamada = servidor(new Response('', { status: 403 }))
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))

    expect(respuesta.status).toBe(503)
    expect(aGraph(llamada)).toHaveLength(1)
  })

  it('no reintenta un timeout del envío: podría haberse aceptado y duplicarse', async () => {
    const llamada = vi.fn(async (url: string) => {
      if (url === URL_TOKEN) return tokenOk()
      throw new DOMException('timeout', 'AbortError')
    })
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))

    expect(respuesta.status).toBe(503)
    expect(aGraph(llamada)).toHaveLength(1)
  })

  it('sin NADA configurado entra en modo prueba, no llama a Microsoft y lo registra', async () => {
    for (const nombre of ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SENDER']) {
      delete process.env[nombre]
    }
    delete process.env.CONTACT_MAILBOX_TO
    const llamada = vi.fn()
    vi.stubGlobal('fetch', llamada)

    const respuesta = await handler(peticion(cuerpoValido()))
    const datos = (await respuesta.json()) as Record<string, unknown>

    expect(respuesta.status).toBe(200)
    expect(datos.delivery).toBe('skipped')
    expect(llamada).not.toHaveBeenCalled()
    expect(traza.join('\n')).toContain('"estado":"modo_prueba"')
  })

  it.each([
    ['sin buzón de destino', () => delete process.env.CONTACT_MAILBOX_TO],
    ['sin el secreto de cliente', () => delete process.env.MS_CLIENT_SECRET],
    ['con un tenant que no es un GUID', () => (process.env.MS_TENANT_ID = 'contoso.onmicrosoft.com')],
    ['con un destino con coma', () => (process.env.CONTACT_MAILBOX_TO = 'a@secnorthlabs.eu, b@secnorthlabs.eu')],
  ])(
    'configuración a medias o mal formada (%s): 503, traza config_invalida y no llama a Microsoft',
    async (_caso, estropear) => {
      estropear()
      const llamada = vi.fn()
      vi.stubGlobal('fetch', llamada)

      const respuesta = await handler(peticion(cuerpoValido()))

      // No es un modo prueba: responder `ok` perdería la consulta en silencio.
      expect(respuesta.status).toBe(503)
      expect(llamada).not.toHaveBeenCalled()
      const registro = traza.join('\n')
      expect(registro).toContain('"estado":"config_invalida"')
      expect(registro).not.toContain('modo_prueba')
      // La traza nunca lleva el valor de las variables.
      for (const valor of ['contoso.onmicrosoft.com', 'secreto-de-prueba-no-real', 'b@secnorthlabs.eu']) {
        expect(registro).not.toContain(valor)
      }
    },
  )

  it('descarta el bot en silencio, sin enviar nada', async () => {
    const llamada = vi.fn()
    vi.stubGlobal('fetch', llamada)

    const cuerpo = cuerpoValido()
    cuerpo.antispam.honeypot = 'https://spam.example'
    const respuesta = await handler(peticion(cuerpo))
    const datos = (await respuesta.json()) as Record<string, unknown>

    // La respuesta es indistinguible de la buena: al bot no se le avisa.
    expect(respuesta.status).toBe(200)
    expect(datos.ok).toBe(true)
    expect(llamada).not.toHaveBeenCalled()
  })

  it('no registra ningún dato personal', async () => {
    vi.stubGlobal('fetch', servidor())

    await handler(peticion(cuerpoValido()))

    expect(traza).toHaveLength(1)
    const linea = traza[0] as string
    for (const dato of [
      'María',
      'García',
      'maria@acme.example',
      '600 000 000',
      'Acme',
      'PLC',
      'MSSP OT',
      'secreto-de-prueba-no-real',
      'tok-1',
    ]) {
      expect(linea).not.toContain(dato)
    }
    expect(linea).toContain(SUBMISSION_ID)
    expect(linea).toContain('enviado')
  })

  it('acepta un envío sin apellidos', async () => {
    vi.stubGlobal('fetch', servidor())

    const cuerpo = cuerpoValido()
    cuerpo.contact.lastName = ''
    const respuesta = await handler(peticion(cuerpo))
    const datos = (await respuesta.json()) as Record<string, unknown>

    expect(respuesta.status).toBe(200)
    expect(datos.delivery).toBe('sent')
  })

  it('el aviso no deja un espacio colgando si no hay apellidos', () => {
    // El correo ya no lleva alternativa en texto plano (Graph no la admite), pero
    // la plantilla sigue generándola para `correos:preview`, y es donde mejor se
    // ve el espacio sobrante.
    const aviso = avisoContacto({
      referencia: '550E8400',
      submissionId: SUBMISSION_ID,
      locale: 'es',
      createdAt: '2026-07-30T10:00:00.000Z',
      entorno: 'production',
      contacto: {
        firstName: 'María José',
        lastName: '',
        company: 'Acme Industrial S.A.',
        email: 'maria@acme.example',
      },
      datos: { need: 'MSSP OT' },
      privacidad: { noticeVersion: '2026-07-28' },
      marketing: { optIn: false, textVersion: '2026-07-28' },
    })

    expect(aviso.texto).toContain('Nombre: María José\n')
  })

  it('rechaza una necesidad que no esté en el desplegable', async () => {
    const llamada = vi.fn()
    vi.stubGlobal('fetch', llamada)

    const cuerpo = cuerpoValido()
    cuerpo.data.need = 'Compre criptomonedas en ejemplo.com'
    const respuesta = await handler(peticion(cuerpo))
    const datos = (await respuesta.json()) as Record<string, unknown>

    expect(respuesta.status).toBe(400)
    expect((datos.fields as Record<string, string>)['data.need']).toBe('need')
    expect(llamada).not.toHaveBeenCalled()
  })

  it('rechaza un salto de línea en un campo de una sola línea', async () => {
    const llamada = vi.fn()
    vi.stubGlobal('fetch', llamada)

    // Inyección de cabeceras: si esto pasara, el `\n` cerraría el asunto y lo
    // que va detrás se convertiría en una cabecera nueva del correo.
    const cuerpo = cuerpoValido()
    cuerpo.contact.company = 'Acme\r\nBcc: victima@example.com'
    const respuesta = await handler(peticion(cuerpo))

    expect(respuesta.status).toBe(400)
    expect(llamada).not.toHaveBeenCalled()
  })

  it('conserva los saltos de línea del mensaje, que sí es multilínea', async () => {
    const llamada = servidor()
    vi.stubGlobal('fetch', llamada)

    const cuerpo = cuerpoValido()
    cuerpo.data.message = 'Primera línea.\r\n\r\nSegunda línea.'
    const respuesta = await handler(peticion(cuerpo))

    expect(respuesta.status).toBe(200)
    expect(enviado(llamada).message.body.content).toContain('Primera línea.<br /><br />Segunda línea.')
  })

  it('rechaza un campo que el esquema no admite', async () => {
    vi.stubGlobal('fetch', vi.fn())

    const cuerpo = { ...cuerpoValido(), total: 840 }
    const respuesta = await handler(peticion(cuerpo))

    expect(respuesta.status).toBe(400)
  })

  it('los reintentos caben en el presupuesto de la funcion', () => {
    // ═════════════════════════════════════════════════════════════════════════
    // Esto no prueba comportamiento, prueba una CUENTA, y hace falta.
    //
    // Una Netlify Function sincrona dura 10 s y aqui hay el token, el envio y un
    // segundo intento del envio. Si alguien sube un tiempo, la plataforma mata la
    // funcion antes del segundo intento y el visitante recibe un 502 en lugar del
    // 503 que este fichero comprueba con tanto cuidado unas pruebas mas arriba.
    //
    // El fallo no lo cazaria nada porque los numeros viven en otro fichero y
    // nadie los suma. Ahora se suman aqui.
    // ═════════════════════════════════════════════════════════════════════════
    expect(PEOR_CASO_MS).toBeLessThan(PRESUPUESTO_MS)

    // Y con margen para validar, componer la plantilla y responder: apurar el
    // limite hasta el ultimo milisegundo es no tener presupuesto.
    expect(PRESUPUESTO_MS - PEOR_CASO_MS).toBeGreaterThanOrEqual(2000)
  })
})
