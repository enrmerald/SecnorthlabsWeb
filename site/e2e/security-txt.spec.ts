import { expect, test } from '@playwright/test'

/**
 * `security.txt` (RFC 9116) en el artefacto publicado.
 *
 * Se comprueba contra `out/` servido, no contra el fichero fuente: lo que importa es
 * que la carpeta `.well-known` (oculta, con punto) llegue al artefacto y se sirva, que
 * es justo lo que una herramienta de copia o un servidor puede perderse sin avisar.
 */
test('security.txt se sirve como texto plano con los campos obligatorios', async ({ request }) => {
  const respuesta = await request.get('/.well-known/security.txt')

  expect(respuesta.status()).toBe(200)
  expect(respuesta.headers()['content-type']).toMatch(/text\/plain/)

  const cuerpo = await respuesta.text()
  expect(cuerpo).toMatch(/^Contact: mailto:\S+@\S+$/m)
  expect(cuerpo).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T/m)
})
