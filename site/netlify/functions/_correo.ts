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
 * Tiempos de cada llamada y plazo global de la función.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Una Netlify Function síncrona tiene **10 s**, y aquí hay dos llamadas
 * encadenadas -el token y el envío- más, como mucho, un segundo intento del
 * envío. En lugar de sumar tiempos por llamada y confiar en que nadie los
 * toque, `enviarCorreo` abre un **plazo global de 8 s** y recorta el tiempo de
 * cada llamada a lo que quede de él:
 *
 *     token 2000 ms + envío 5000 ms = 7000 ms sin reintento
 *
 * Quedan 2 s para validar, componer la plantilla y responder. Un segundo intento
 * solo empieza si tras la espera quedan al menos 1,5 s de plazo; si no, devolver
 * 503 enseguida es más honesto que arrancar una llamada que no puede terminar a
 * tiempo (y que haría que la plataforma devolviera un 502 en lugar del 503 que
 * `contact.ts` se toma el trabajo de dar).
 *
 * **El envío tiene 5 s y no 2,5 s por una razón medida, no por costumbre.**
 * `sendMail` pasa por Exchange Online y puede tardar varios segundos: ewala.es
 * lo comprobó en producción -2,8 s hacía fallar envíos normales-. Y un timeout
 * del envío no se reintenta (Graph no tiene idempotencia), así que quedarse corto
 * no solo da un 503 falso: el aviso puede haber salido y el visitante, al
 * reintentarlo, lo duplica.
 *
 * El token no se reintenta: si Entra no contesta en 2 s, un segundo intento no
 * cabe en el presupuesto.
 * ═══════════════════════════════════════════════════════════════════════════
 */
const TOKEN_MS = 2000
const ENVIO_MS = 5000

/** Plazo global de `enviarCorreo`: token, envíos y esperas incluidos. */
const PLAZO_MS = 8000

/**
 * Presupuesto total de la función, para que la cuenta de arriba no se rompa en
 * silencio si alguien sube el tiempo por llamada. Lo comprueba `contact.test.ts`.
 */
export const PRESUPUESTO_MS = 10_000

/** Intentos totales del envío, no reintentos: el primero cuenta. */
const INTENTOS = 2

/** Espera entre el primer intento y el segundo. */
const ESPERA_MS = 400

/** Un segundo intento no empieza si quedan menos de 1,5 s de plazo. */
const INTENTO_MIN_MS = 1500

/** Con un `Retry-After` mayor que esto no se espera: no cabe en el presupuesto. */
const MAX_RETRY_AFTER_S = 1

/**
 * Peor caso de tiempo de esta función: el plazo global, porque cada llamada se
 * recorta a lo que queda de él. Lo comprueba `contact.test.ts` contra
 * `PRESUPUESTO_MS`.
 */
export const PEOR_CASO_MS = PLAZO_MS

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

/**
 * `codigo` es el estado HTTP de Microsoft, o 0 si no se llegó a hablar con ella.
 *
 * `detalle` es, si lo hay, el código corto con que Microsoft explica el fallo:
 * `AADSTSnnnnnnn` en Entra (7000215 secreto incorrecto, 7000222 secreto caducado)
 * o el `error.code` de Graph (`ErrorAccessDenied`...). Distingue «el secreto
 * caducó» de «el tenant está mal» con un 401 y un 400 iguales por fuera. Solo se
 * admiten esas dos formas, de modo que nunca es texto libre del cuerpo.
 */
export type ResultadoEnvio =
  | { ok: true; id: string }
  | { ok: false; codigo: number; detalle?: string }

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CORREO = /^[^\s@/\\?#%]+@[^\s@/\\?#%]+\.[^\s@/\\?#%]+$/

/**
 * Variables de Microsoft sin los espacios que se cuelan al pegarlas, o `null` si
 * falta alguna o tiene un formato que no sea el esperado.
 *
 * `trim` porque un espacio o un salto de línea pegado en el panel de Netlify es
 * el error más corriente, y no se ve. El formato se comprueba, y no solo que
 * existan, porque tenant y remitente se pegan en la ruta de las URL de Entra y de
 * Graph: un valor con `/` o `..` cambiaría a qué recurso se llama.
 */
function leerConfiguracionMicrosoft() {
  const tenant = (process.env.MS_TENANT_ID ?? '').trim()
  const cliente = (process.env.MS_CLIENT_ID ?? '').trim()
  const secreto = (process.env.MS_CLIENT_SECRET ?? '').trim()
  const remitente = (process.env.MS_SENDER ?? '').trim()
  if (!GUID.test(tenant) || !GUID.test(cliente) || secreto === '' || !CORREO.test(remitente)) {
    return null
  }
  return { tenant, cliente, secreto, remitente }
}

/** ¿Están las cuatro variables de Microsoft y con formato válido? Una sola fuente de la regla. */
export const configuracionMicrosoftValida = (): boolean => leerConfiguracionMicrosoft() !== null

/** Interno: `caducaEn` es el instante (ms) a partir del cual no hay que usarlo. */
type ResultadoToken =
  | { ok: true; valor: string; caducaEn: number }
  | { ok: false; codigo: number; detalle?: string }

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

  // La petición lleva siempre `TOKEN_MS`, no lo que le quede de plazo a quien la
  // abre: la promesa se comparte con los envíos simultáneos, y si heredaran el
  // recorte del primero, un plazo casi gastado de ese primero haría fallar a
  // otros que aún tienen margen. Cada llamador acota SU espera con `conPlazo`.
  const entrada = {
    promesa: pedirToken(tenant, cliente, secreto, TOKEN_MS),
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

async function pedirToken(
  tenant: string,
  cliente: string,
  secreto: string,
  tiempoMs: number,
): Promise<ResultadoToken> {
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
      signal: AbortSignal.timeout(tiempoMs),
    })
  } catch {
    // Red, DNS o timeout. No se registra el error: puede llevar la URL o el
    // cuerpo de la petición, y en el cuerpo va el secreto.
    return { ok: false, codigo: 0 }
  }

  // Del cuerpo de un error de Entra solo se saca el número de `error_codes`: el
  // resto describe el fallo con identificadores del tenant y ni hace falta ni se
  // debe registrar. El número sí, porque con el estado solo no se distingue un
  // secreto caducado de uno incorrecto.
  if (!respuesta.ok) {
    let detalle: string | undefined
    try {
      const fallo = (await respuesta.json()) as { error_codes?: unknown }
      const primero = Array.isArray(fallo.error_codes) ? fallo.error_codes[0] : undefined
      if (typeof primero === 'number' && Number.isInteger(primero) && primero > 0) {
        detalle = `AADSTS${primero}`
      }
    } catch {
      // Cuerpo que no es JSON: se queda solo con el estado.
    }
    return { ok: false, codigo: respuesta.status, ...(detalle ? { detalle } : {}) }
  }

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
 * ¿Se puede repetir el `POST` sin riesgo de duplicar el correo?
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Graph no tiene clave de idempotencia, así que solo se repite cuando todo
 * indica que **no** procesó el mensaje: un 429 (el límite se aplica antes de
 * procesar) o un 503 con `Retry-After` explícito. Con un `Retry-After` mayor de
 * un segundo no se espera, porque no cabe en el presupuesto.
 *
 * No se repite tras un 500, 502 o 504 sin más: un intermediario de Microsoft
 * puede haber respondido con error **después** de encolar el mensaje, y repetir
 * mandaría el aviso dos veces. Tampoco tras un timeout o un error de red (estado
 * 0), por lo mismo. Es preferible un 503 que alguien reintenta a mano que un
 * duplicado que nadie ve.
 *
 * `retryAfter` es `null` si la cabecera falta o no es un número de segundos.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export function esSeguroReintentar(estado: number, retryAfter: number | null): boolean {
  if (retryAfter !== null && retryAfter > MAX_RETRY_AFTER_S) return false
  if (estado === 429) return true
  return estado === 503 && retryAfter !== null
}

/**
 * Manda un correo. Devuelve el resultado en lugar de lanzar: quien llama tiene
 * que poder distinguir «no se ha registrado» de «no se ha podido avisar», y esa
 * decisión no es de esta capa.
 */
export async function enviarCorreo(correo: CorreoSaliente): Promise<ResultadoEnvio> {
  // Se valida aquí y no solo en quien llama: tenant y remitente van en la ruta de
  // las URL, y esta es la capa que las construye. Un segundo llamador (la entrega
  // del lead) no puede saltarse la comprobación por olvido.
  const configuracion = leerConfiguracionMicrosoft()
  if (!configuracion) return { ok: false, codigo: 0 }
  const { tenant, cliente, secreto, remitente } = configuracion

  const plazo = Date.now() + PLAZO_MS
  const restante = () => plazo - Date.now()

  let promesaToken = obtenerToken(tenant, cliente, secreto)
  let token = await conPlazo(promesaToken, Math.min(TOKEN_MS, restante()))
  if (!token.ok) return fallo(token)

  const cabeceras = Object.entries(correo.cabeceras ?? {})
    .filter(([nombre]) => CABECERAS_PERMITIDAS.has(nombre))
    .map(([name, valor]) => ({ name, value: unaLinea(valor) }))

  const cuerpo = JSON.stringify({
    message: {
      subject: unaLinea(correo.asunto),
      body: { contentType: 'HTML', content: correo.html },
      toRecipients: [{ emailAddress: { address: unaLinea(correo.para) } }],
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
  let ultimo: IntentoFallido = { ok: false, codigo: 0, retryAfter: null }

  for (let intento = 0; intento < INTENTOS; intento++) {
    const resultado = await intentar(url, cuerpo, token.valor, Math.min(ENVIO_MS, restante()))
    if (resultado.ok) return resultado
    ultimo = resultado

    // Un 401 en el envío significa «no autenticado»: Graph no procesó nada, así
    // que repetir con otro token no puede duplicar el aviso. Es el caso de un
    // secreto rotado o un token revocado con otro aún en caché.
    //
    // La caché solo se vacía si sigue siendo ESTE token. Con envíos simultáneos,
    // otro pudo renovarlo mientras este seguía en vuelo, y el 401 tardío tiraría
    // un token bueno y costaría una petición a Entra que no hacía falta.
    const sinAutenticar = resultado.codigo === 401
    if (sinAutenticar && cacheToken?.promesa === promesaToken) cacheToken = null

    const repetible = sinAutenticar || esSeguroReintentar(resultado.codigo, resultado.retryAfter)
    if (!repetible || intento === INTENTOS - 1) break

    // Se espera lo que pida `Retry-After` (como mucho `MAX_RETRY_AFTER_S`, que es
    // lo que cabe en el plazo) y nunca menos de `ESPERA_MS`. Reintentar antes de
    // lo que Microsoft dijo solo provoca otro 429. En un 401 no hay cabecera.
    const espera = Math.max(ESPERA_MS, (resultado.retryAfter ?? 0) * 1000)
    await new Promise((listo) => setTimeout(listo, espera))
    if (restante() < INTENTO_MIN_MS) break

    if (sinAutenticar) {
      promesaToken = obtenerToken(tenant, cliente, secreto)
      token = await conPlazo(promesaToken, Math.min(TOKEN_MS, restante()))
      if (!token.ok) return fallo(token)
      if (restante() < INTENTO_MIN_MS) break
    }
  }

  return fallo(ultimo)
}

/**
 * Espera una promesa de token como mucho `ms`; pasado ese tiempo devuelve un
 * fallo de red (`codigo: 0`) sin cancelar la petición compartida, que otros
 * envíos pueden seguir esperando.
 */
function conPlazo(promesa: Promise<ResultadoToken>, ms: number): Promise<ResultadoToken> {
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const limite = new Promise<ResultadoToken>((resolver) => {
    temporizador = setTimeout(() => resolver({ ok: false, codigo: 0 }), Math.max(ms, 0))
  })
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador))
}

/** Resultado de fallo sin los campos internos, y sin `detalle` si no lo hay. */
function fallo(origen: { codigo: number; detalle?: string }): ResultadoEnvio {
  return {
    ok: false,
    codigo: origen.codigo,
    ...(origen.detalle ? { detalle: origen.detalle } : {}),
  }
}

type IntentoFallido = { ok: false; codigo: number; detalle?: string; retryAfter: number | null }

async function intentar(
  url: string,
  cuerpo: string,
  token: string,
  tiempoMs: number,
): Promise<{ ok: true; id: string } | IntentoFallido> {
  let respuesta: Response
  try {
    respuesta = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: cuerpo,
      signal: AbortSignal.timeout(tiempoMs),
    })
  } catch {
    // Red, DNS o timeout: **no repetible**. Graph no tiene clave de
    // idempotencia, y un timeout no dice si el correo llegó a aceptarse; repetir
    // podría mandar el aviso dos veces.
    // Tampoco se registra el error: puede llevar la URL con el buzón.
    return { ok: false, codigo: 0, retryAfter: null }
  }

  // Éxito es 202 y solo 202: Graph acepta el mensaje y lo entrega después, y no
  // devuelve cuerpo. Cualquier otro estado es «no consta que se haya aceptado».
  if (respuesta.status === 202) {
    return { ok: true, id: respuesta.headers.get('request-id') ?? 'graph' }
  }

  // `null` si falta o no es un número de segundos (puede ser una fecha HTTP).
  const cabecera = respuesta.headers.get('Retry-After')
  const segundos = cabecera === null || cabecera.trim() === '' ? Number.NaN : Number(cabecera)
  const retryAfter = Number.isFinite(segundos) && segundos >= 0 ? segundos : null

  // Del cuerpo solo se admite `error.code`, y solo si es una palabra corta: es un
  // identificador de Graph (`ErrorAccessDenied`), no el mensaje, que puede llevar
  // el buzón o el tenant.
  let detalle: string | undefined
  try {
    const fallo = (await respuesta.json()) as { error?: { code?: unknown } }
    const codigo = fallo.error?.code
    if (typeof codigo === 'string' && /^[A-Za-z]{1,64}$/.test(codigo)) detalle = codigo
  } catch {
    // Cuerpo que no es JSON: se queda solo con el estado.
  }

  return { ok: false, codigo: respuesta.status, retryAfter, ...(detalle ? { detalle } : {}) }
}
