/**
 * Rutas de los <script src> de /_next/static que ejecuta un navegador moderno.
 *
 * Los que llevan `noModule` son el bundle de polyfills y solo los descargan los
 * navegadores antiguos, asi que no cuentan para el presupuesto. Las etiquetas se
 * buscan sin distinguir mayusculas (el HTML las admite en cualquier caso); Next
 * las escribe en minuscula, pero no hay motivo para que el verificador dependa
 * de eso.
 *
 * @param {string} html
 * @returns {string[]}
 */
export function scriptsConSrc(html) {
  const recursos = new Set()
  for (const coincidencia of html.matchAll(/<script\b[^>]*>/gi)) {
    const etiqueta = coincidencia[0]
    const src = /src="(\/_next\/static\/[^"]+\.js)"/.exec(etiqueta)?.[1]
    if (!src || /\bnoModule\b/i.test(etiqueta)) continue
    recursos.add(src)
  }
  return [...recursos]
}
