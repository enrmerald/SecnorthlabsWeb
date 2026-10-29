/**
 * Envío de correo con Microsoft Graph, desde el buzón compartido del tenant.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Se llama a las APIs REST con `fetch` y no con los SDK de Azure
 * (`@azure/identity`, `@microsoft/microsoft-graph-client`). Motivo: arrastran
 * decenas de dependencias para dos `POST`, y estas funciones las empaqueta
 * Netlify por su cuenta -cuanto menos haya que empaquetar, menos hay que
 * auditar-. Las dos llamadas son estables y están versionadas por URL.
 *
 * La autenticación es la de **aplicación** (`client_credentials`): una app
 * registrada en Entra ID con su secreto de cliente. El remitente es un buzón
 * compartido, que no tiene contraseña ni puede iniciar sesión; lo que limita a
 * la app a ese único buzón no está aquí sino en Exchange (RBAC for
 * Applications). Sin esa restricción, `Mail.Send` serviría para cualquier buzón
 * del tenant.
 *
 * Nada de lo que hay aquí acepta destinatario, remitente, asunto ni plantilla
 * del navegador: todo sale de variables de entorno o de las plantillas del
 * repositorio (MIG-02 §4.2).
 * ═══════════════════════════════════════════════════════════════════════════
 */

/**
 * Deja un valor apto para una cabecera de correo.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * **Segunda barrera, a sabiendas de que hay una primera.** Los esquemas de
 * `_comun.ts` ya rechazan los caracteres de control en todo lo que llega del
 * formulario, así que en teoría aquí no puede entrar un salto de línea.
 *
 * Se limpia igualmente porque esta función no sabe de dónde viene lo que le
 * pasan, y el día que alguien componga un asunto a partir de un campo nuevo sin
 * acordarse de validarlo, la inyección de cabeceras se para aquí. Una defensa
 * que depende de que todos los que llamen hayan hecho los deberes no es una
 * defensa.
 * ═══════════════════════════════════════════════════════════════════════════
 */
const unaLinea = (valor: string) => valor.replace(/[\p{Cc}]+/gu, ' ').trim()

/**
 * Corta cada llamada antes de que Netlify corte la función entera.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Una Netlify Function síncrona tiene **10 s**, y aquí hay dos llamadas
 * encadenadas -el token y el envío- más, como mucho, un segundo intento del
 * envío. La cuenta, en el peor caso:
 *
 *     2000 (token) + 2 × 2500 (envío) + 400 (espera) = 7400 ms
 *
 * Quedan ~2,6 s para validar, componer la plantilla y responder. Con más tiempo
 * por llamada, la plataforma mataría la función antes del segundo intento y
 * quien envía el formulario recibiría un 502 de Netlify en lugar del 503 que
 * `contact.ts` se toma el trabajo de devolver: el caso que el código maneja con
 * más cuidado -«el correo no ha salido, dilo»- no llegaría a ocurrir.
 *
 * El token no se reintenta: si Entra no contesta en 2 s, un segundo intento no
 * cabe en el presupuesto y devolver 503 enseguida es más honesto.
 * ═══════════════════════════════════════════════════════════════════════════
 */
const TOKEN_MS = 2000
const ENVIO_MS = 2500

/**
 * Presupuesto total de la función, para que la cuenta de arriba no se rompa en
 * silencio si alguien sube el tiempo por llamada. Lo comprueba `contact.test.ts`.
 */
export const PRESUPUESTO_MS = 10_000

/** Intentos totales del envío, no reintentos: el primero cuenta. */
const INTENTOS = 2

/** Espera entre el primer intento y el segundo. */
const ESPERA_MS = 400

/**
 * Peor caso de tiempo de esta función.
 *
 * Se calcula en lugar de escribirse para que subir un tiempo o añadir un
 * intento no pueda desbordar el presupuesto sin que nadie lo note: lo comprueba
 * `contact.test.ts`.
 */
export const PEOR_CASO_MS = TOKEN_MS + INTENTOS * ENVIO_MS + (INTENTOS - 1) * ESPERA_MS

/**
 * Margen que se pide al token antes de que caduque, para no usar uno que
 * caduque a mitad de la llamada.
 */
const MARGEN_TOKEN_S = 300

/**
 * Cabeceras propias que se envían de verdad.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Graph solo acepta cabeceras que empiecen por `X-` y limita su número -hay
 * constancia pública de un máximo de 5-. Se dejan tres, sin datos personales
 * (MIG-02 §10.4), y se filtra aquí y no en quien llama para que añadir una
 * cuarta cabecera en `contact.ts` no rompa el envío con un 400 en producción.
 * ═══════════════════════════════════════════════════════════════════════════
 */
const CABECERAS_PERMITIDAS = new Set([
  'X-ISNLabs-Submission',
  'X-ISNLabs-Type',
  'X-ISNLabs-Environment',
])

export interface CorreoSaliente {
  /** Buzón de destino. Siempre de una variable de entorno, nunca del cliente. */
  para: string
  asunto: string
  html: string
  /** A dónde responde quien lee el correo. Aquí sí va el correo del visitante. */
  responderA?: string
  /** Cabeceras propias. Solo datos no personales; se envían las de `CABECERAS_PERMITIDAS`. */
  cabeceras?: Record<string, string>
}

export type ResultadoEnvio =
  | { ok: true; id: string }
  /** `codigo` es el estado HTTP de Microsoft, o 0 si no se llegó a hablar con ella. */
  | { ok: false; codigo: number }

/** Interno: `caducaEn` es el instante (ms) a partir del cual no hay que usarlo. */
type ResultadoToken = { ok: true; valor: string; caducaEn: number } | { ok: false; codigo: number }

/**
 * Token en caché, o la promesa de uno que está pidiéndose.
 *
 * Se guarda la **promesa** y no solo el valor para que dos envíos simultáneos en
 * la misma instancia compartan una sola petición a Entra en lugar de pedir un
 * token cada uno. `caducaEn` es `Infinity` mientras la promesa está pendiente.
 */
let cacheToken: { promesa: Promise<ResultadoToken>; caducaEn: number } | null = null

/** Solo para las pruebas: cada caso empieza sin token. */
export function reiniciarCacheToken(): void {
  cacheToken = null
}

function obtenerToken(tenant: string, cliente: string, secreto: string): Promise<ResultadoToken> {
  if (cacheToken && Date.now() < cacheToken.caducaEn) return cacheToken.promesa

  const entrada = {
    promesa: pedirToken(tenant, cliente, secreto),
    caducaEn: Number.POSITIVE_INFINITY,
  }
  cacheToken = entrada

  void entrada.promesa.then((resultado) => {
    // Un fallo no se cachea: el siguiente envío lo vuelve a intentar.
    if (!resultado.ok) {
      if (cacheToken === entrada) cacheToken = null
      return
    }
    entrada.caducaEn = resultado.caducaEn
  })

  return entrada.promesa
}

async function pedirToken(tenant: string, cliente: string, secreto: string): Promise<ResultadoToken> {
  let respuesta: Response
  try {
    respuesta = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: cliente,
        client_secret: secreto,
        scope: 'https://graph.microsoft.com/.default',
      }),
      signal: AbortSignal.timeout(TOKEN_MS),
    })
  } catch {
    // Red, DNS o timeout. No se registra el error: puede llevar la URL o el
    // cuerpo de la petición, y en el cuerpo va el secreto.
    return { ok: false, codigo: 0 }
  }

  // Del cuerpo de un error de Entra no se lee nada: describe el fallo con
  // identificadores del tenant y no hace falta para decidir. El estado basta
  // (401 = secreto o aplicación mal, 400 = tenant mal).
  if (!respuesta.ok) return { ok: false, codigo: respuesta.status }

  try {
    const datos = (await respuesta.json()) as { access_token?: unknown; expires_in?: unknown }
    // Sin un token que sea texto no hay constancia de que Entra lo haya dado, y
    // seguir adelante con `undefined` produciría un 401 más adelante que
    // señalaría al sitio equivocado.
    if (typeof datos.access_token !== 'string' || datos.access_token === '') {
      return { ok: false, codigo: respuesta.status }
    }
    const segundos = typeof datos.expires_in === 'number' ? datos.expires_in : 0
    return {
      ok: true,
      valor: datos.access_token,
      caducaEn: Date.now() + Math.max(segundos - MARGEN_TOKEN_S, 0) * 1000,
    }
  } catch {
    return { ok: false, codigo: respuesta.status }
  }
}

/**
 * Manda un correo. Devuelve el resultado en lugar de lanzar: quien llama tiene
 * que poder distinguir «no se ha registrado» de «no se ha podido avisar», y esa
 * decisión no es de esta capa.
 */
export async function enviarCorreo(correo: CorreoSaliente): Promise<ResultadoEnvio> {
  const tenant = process.env.MS_TENANT_ID
  const cliente = process.env.MS_CLIENT_ID
  const secreto = process.env.MS_CLIENT_SECRET
  const remitente = process.env.MS_SENDER
  if (!tenant || !cliente || !secreto || !remitente) return { ok: false, codigo: 0 }

  const promesaToken = obtenerToken(tenant, cliente, secreto)
  const token = await promesaToken
  if (!token.ok) return { ok: false, codigo: token.codigo }

  const cabeceras = Object.entries(correo.cabeceras ?? {})
    .filter(([nombre]) => CABECERAS_PERMITIDAS.has(nombre))
    .map(([name, valor]) => ({ name, value: unaLinea(valor) }))

  const cuerpo = JSON.stringify({
    message: {
      subject: unaLinea(correo.asunto),
      body: { contentType: 'HTML', content: correo.html },
      toRecipients: [{ emailAddress: { address: correo.para } }],
      ...(correo.responderA
        ? { replyTo: [{ emailAddress: { address: unaLinea(correo.responderA) } }] }
        : {}),
      ...(cabeceras.length > 0 ? { internetMessageHeaders: cabeceras } : {}),
    },
    // Sin copia en «Elementos enviados»: sería una segunda copia de datos
    // personales en un buzón que nadie lee.
    saveToSentItems: false,
  })

  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(remitente)}/sendMail`

  // Dos intentos y no más. Una Netlify Function no es un worker: si Microsoft
  // está caída, se responde 503 y quien envía el formulario lo reintenta viendo
  // el error, que es más honesto que dejarle esperando (MIG-02 §21.1).
  let ultimo: IntentoFallido = { ok: false, codigo: 0, reintentable: false }

  for (let intento = 0; intento < INTENTOS; intento++) {
    const resultado = await intentar(url, cuerpo, token.valor)
    if (resultado.ok) return resultado
    ultimo = resultado

    // El token no valía: se descarta para que el siguiente envío pida otro, pero
    // no se reintenta aquí, porque otro token más otro envío no caben en 10 s.
    //
    // Solo si en la caché sigue siendo ESTE token. Con envíos simultáneos, otro
    // pudo renovarlo mientras este seguía en vuelo, y el 401 tardío tiraría un
    // token bueno y costaría una petición a Entra que no hacía falta.
    if (resultado.codigo === 401 && cacheToken?.promesa === promesaToken) cacheToken = null

    if (!resultado.reintentable) break
    if (intento === 0) await new Promise((listo) => setTimeout(listo, ESPERA_MS))
  }

  return { ok: false, codigo: ultimo.codigo }
}

type IntentoFallido = { ok: false; codigo: number; reintentable: boolean }

async function intentar(
  url: string,
  cuerpo: string,
  token: string,
): Promise<{ ok: true; id: string } | IntentoFallido> {
  let respuesta: Response
  try {
    respuesta = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: cuerpo,
      signal: AbortSignal.timeout(ENVIO_MS),
    })
  } catch {
    // Red, DNS o timeout: **no reintentable**. Graph no tiene clave de
    // idempotencia, y un timeout no dice si el correo llegó a aceptarse; repetir
    // podría mandar el aviso dos veces. Es preferible un 503 que se pueda
    // reintentar a mano que un duplicado que nadie ve.
    // Tampoco se registra el error: puede llevar la URL con el buzón.
    return { ok: false, codigo: 0, reintentable: false }
  }

  // Éxito es 202 y solo 202: Graph acepta el mensaje y lo entrega después, y no
  // devuelve cuerpo. Cualquier otro estado es «no consta que se haya aceptado».
  if (respuesta.status === 202) {
    return { ok: true, id: respuesta.headers.get('request-id') ?? 'graph' }
  }

  // 5xx y 429 pueden ser transitorios; el resto (400, 401, 403, 404...) no mejora
  // repitiéndolo. Con `Retry-After` se respeta que no hay que reintentar: esperar
  // lo que pide Microsoft, mínimo un segundo, rompería el presupuesto.
  const reintentable =
    respuesta.status >= 500 || (respuesta.status === 429 && !respuesta.headers.has('retry-after'))
  return { ok: false, codigo: respuesta.status, reintentable }
}
