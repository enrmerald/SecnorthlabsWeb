// React serializa el titulo escapando estos cinco caracteres. Se deshace para
// poder comparar contra el mensaje tal cual esta escrito en messages/*.json.
//
// Una sola pasada con tabla, y no cinco `.replace` encadenados: con `&amp;`
// decodificado el primero, `&amp;lt;` (el texto literal «&lt;») acababa como «<»,
// porque el segundo reemplazo volvia a procesar lo que acababa de producir el
// primero. Reordenar los reemplazos tambien lo arreglaba, pero deja una trampa
// que rompe la siguiente persona que los ordene «alfabeticamente».
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" }

export const decodificar = (texto) =>
  texto.replace(/&(amp|lt|gt|quot|#x27);/g, (_, nombre) => ENTIDADES[nombre])
