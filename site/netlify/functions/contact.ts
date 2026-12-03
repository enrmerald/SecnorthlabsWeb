import { z } from 'zod'
import mensajesEn from '../../messages/en.json' with { type: 'json' }
import mensajesEs from '../../messages/es.json' with { type: 'json' }
import {
  ContactoSchema,
  SobreSchema,
  buzonContacto,
  camposConError,
  correoSinConfigurar,
  entorno,
  error,
  esProbableBot,
  puedeEnviarCorreo,
  referenciaCorta,
  registrar,
  responder,
  textoLargo,
  validarPeticion,
} from './_comun.ts'
import { enviarCorreo } from './_correo.ts'
import { avisoContacto } from './_plantillas/aviso-contacto.ts'

/**
 * `POST /api/contact` - formulario de contacto general.
 *
 * Valida y avisa por correo al buzón de atención. No consulta EspoCRM, no guarda
 * en base de datos y no acepta destinatario, plantilla ni URL de retorno del
 * cliente: el destinatario sale de `CONTACT_MAILBOX_TO` y la plantilla, del
 * repositorio.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Este flujo NO usa el sobre cifrado de MIG-02 §9, y es una decisión, no un
 * olvido. Aquel sobre existe para que un buzón que lee un programa pueda
 * alimentar EspoCRM sin que el proveedor de correo vea los datos. Aquí el
 * destinatario es un buzón que lee una persona: cifrar el contenido lo dejaría
 * ilegible justo para quien tiene que atender la consulta.
 *
 * El coste asumido: Microsoft 365 trata datos personales en claro (nombre,
 * correo, teléfono y mensaje), como encargado del tratamiento. La política de
 * privacidad tiene que reflejarlo (REQ-01 §H). Lo que sí se mantiene es la regla
 * de no poner datos personales en el asunto ni en las trazas, que es donde
 * quedarían registrados y consultables sin abrir el mensaje.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export default async function handler(request: Request): Promise<Response> {
  const inicio = Date.now()

  const previo = await validarPeticion(request)
  if ('rechazo' in previo) return previo.rechazo

  const analizado = PeticionSchema.safeParse(previo.cuerpo)
  if (!analizado.success) {
    return error('validation', 400, camposConError(analizado.error))
  }

  const peticion = analizado.data
  const referencia = referenciaCorta(peticion.submissionId)

  if (esProbableBot(peticion.antispam)) {
    registrar({
      tipo: 'contact',
      submissionId: peticion.submissionId,
      locale: peticion.locale,
      estado: 'descartado_antispam',
      ms: Date.now() - inicio,
    })
    // Éxito silencioso: al bot no se le dice que se le ha detectado.
    return responder({ ok: true, reference: referencia, delivery: 'skipped' })
  }

  const buzon = buzonContacto()
  const entornoActual = entorno()

  if (!puedeEnviarCorreo(buzon)) {
    // Sin nada configurado es el modo prueba buscado: se valida, se responde y se
    // declara que no se envió. Con la configuración a medias o mal formada NO: eso
    // es un error de despliegue, y contestar `ok` perdería en silencio cada
    // consulta real. Se responde 503, como en cualquier otro fallo de envío, y la
    // traza lo distingue sin llevar ningún valor de las variables.
    if (correoSinConfigurar(buzon)) {
      registrar({
        tipo: 'contact',
        submissionId: peticion.submissionId,
        locale: peticion.locale,
        estado: 'modo_prueba',
        ms: Date.now() - inicio,
      })
      return responder({ ok: true, reference: referencia, delivery: 'skipped' })
    }

    registrar({
      tipo: 'contact',
      submissionId: peticion.submissionId,
      locale: peticion.locale,
      estado: 'config_invalida',
      ms: Date.now() - inicio,
    })
    return error('unavailable', 503)
  }

  const aviso = avisoContacto({
    referencia,
    submissionId: peticion.submissionId,
    locale: peticion.locale,
    createdAt: peticion.createdAt,
    entorno: entornoActual,
    contacto: peticion.contact,
    datos: peticion.data,
    privacidad: peticion.privacy,
    marketing: peticion.marketing,
  })

  // Sin cast: `puedeEnviarCorreo` es un type guard, asi que aqui `buzon` ya es
  // `string`. Antes habia un `as string` que el tipo no respaldaba -si algun dia la
  // condicion dejara de comprobar el buzon, el cast lo habria tapado-.
  const envio = await enviarCorreo({
    para: buzon,
    asunto:
      entornoActual === 'production' ? aviso.asunto : `[${entornoActual.toUpperCase()}] ${aviso.asunto}`,
    html: aviso.html,
    // Responder al correo escribe a la persona, no al buzón. Es la diferencia
    // entre atender la consulta y tener que copiar la dirección a mano.
    responderA: peticion.contact.email,
    // Graph no tiene clave de idempotencia: si un envío se duplica, esta
    // cabecera es lo que permite reconocerlo en el buzón.
    cabeceras: {
      'X-ISNLabs-Submission': peticion.submissionId,
      'X-ISNLabs-Type': 'contact',
      'X-ISNLabs-Environment': entornoActual,
    },
  })

  if (!envio.ok) {
    registrar({
      tipo: 'contact',
      submissionId: peticion.submissionId,
      locale: peticion.locale,
      // El estado HTTP y, si Microsoft lo da, su código corto (`AADSTS7000222`:
      // secreto caducado; `ErrorAccessDenied`: buzón fuera del ámbito). Sin él, un
      // 401 no dice si hay que rotar el secreto o revisar el tenant. Nunca el cuerpo.
      estado: `fallo_correo_${envio.codigo}${envio.detalle ? `_${envio.detalle}` : ''}`,
      ms: Date.now() - inicio,
    })
    // 503 y no 200. Si el correo no ha salido, no hay constancia de la consulta
    // en ninguna parte: decir «lo hemos recibido» sería mentir, y la persona se
    // quedaría esperando una respuesta que nadie va a escribir (REQ-01 §F.3).
    return error('unavailable', 503)
  }

  registrar({
    tipo: 'contact',
    submissionId: peticion.submissionId,
    locale: peticion.locale,
    estado: 'enviado',
    ms: Date.now() - inicio,
  })

  return responder({ ok: true, reference: referencia, delivery: 'sent' })
}

/**
 * Ruta pública y límite de peticiones de la función.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * Con `path`, la función **solo** responde en `/api/contact`: la URL por defecto
 * (`/.netlify/functions/contact`) deja de estar activa. Antes la ruta pública era
 * una redirección de `netlify.toml` que reescribía a esa URL, y el límite colgaba
 * de la redirección: quien llamaba a la URL de la función directamente se saltaba
 * el límite, y con él el único freno al volumen de correos que salen del buzón.
 *
 * El límite vive aquí y no en `netlify.toml` porque Netlify no admite límites de
 * funciones en el fichero de configuración, y se evalúa antes de ejecutar la
 * función, así que lo que se corta no gasta ejecuciones ni cuota de Microsoft
 * Graph.
 *
 * 20 peticiones por minuto y por IP es el valor de MIG-02 §7.2. Es holgado a
 * propósito: detrás de una misma IP puede haber una oficina entera, y un límite
 * estrecho cortaría a personas reales sin decirles por qué. Lo que filtra el
 * envío automatizado no es esto sino el honeypot y la comprobación de tiempo; esto
 * solo pone un techo al volumen. `aggregateBy: ['domain']` a secas es solo de
 * Enterprise, de ahí `ip` + `domain`.
 *
 * ⚠️ El plan Free admite **2 reglas por proyecto** (5 en Pro). Esta es una, la de
 * `csp-report` es la otra. `quote` no tiene regla propia mientras la calculadora
 * siga retirada: si vuelve, hace falta un plan con más reglas o decidir cuál se
 * cede. Tiene que ser un literal: Netlify lo lee del código sin ejecutarlo.
 * ═══════════════════════════════════════════════════════════════════════════
 */
export const config = {
  path: '/api/contact',
  rateLimit: {
    windowLimit: 20,
    windowSize: 60,
    aggregateBy: ['ip', 'domain'],
  },
}

/**
 * Las necesidades admitidas, tomadas de los propios ficheros de mensajes.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * `need` era texto libre de hasta 60 caracteres, **y va en el asunto del
 * correo**. Eso permitía a cualquiera que llamase al endpoint escribir lo que
 * quisiera en la línea de asunto de un correo que llega a `operaciones@` con la marca
 * de ISN Labs: publicidad, una orden dirigida a quien lo lea, o una dirección
 * falsa a la que responder.
 *
 * Con una lista cerrada, el asunto solo puede contener uno de doce valores que
 * están en el repositorio. Se leen de `messages/*.json` en vez de copiarse aquí
 * para que añadir una opción al desplegable no obligue a acordarse de tocar
 * también la función: si se copiaran, el día que divergieran, la opción nueva
 * dejaría de funcionar en producción y en ningún sitio pondría por qué.
 *
 * Se aceptan los valores de los **dos idiomas** a la vez, no los del idioma del
 * envío: alguien puede empezar el formulario en español y cambiar de idioma
 * antes de enviarlo, y eso no es un ataque.
 * ═══════════════════════════════════════════════════════════════════════════
 */
const NECESIDADES = new Set<string>([
  ...mensajesEs.contact.form.needOptions,
  ...mensajesEn.contact.form.needOptions,
])

const PeticionSchema = SobreSchema.extend({
  type: z.literal('contact'),
  contact: ContactoSchema,
  data: z
    .object({
      // El código de error es `need`, el mismo que usa el desplegable: quien lo
      // reciba vera «Selecciona una opción», que es exactamente lo que pasa.
      need: z.string().trim().refine((v) => NECESIDADES.has(v), 'need'),
      message: textoLargo(1000).optional(),
    })
    .strict(),
}).strict()
