import { describe, expect, it } from 'vitest'
import { decodificar } from './_entidades.mjs'
import { scriptsConSrc } from './_scripts-html.mjs'

describe('decodificar', () => {
  it('deshace las cinco entidades que escribe React', () => {
    expect(decodificar('&lt;b&gt; &quot;a&quot; &#x27;b&#x27; &amp;')).toBe(`<b> "a" 'b' &`)
  })

  it('no decodifica dos veces: &amp;lt; es el texto literal &lt;', () => {
    // Con el encadenado antiguo (&amp; primero) esto salia como "<".
    expect(decodificar('&amp;lt;')).toBe('&lt;')
    expect(decodificar('&amp;amp;')).toBe('&amp;')
  })

  it('deja intacto el texto sin entidades', () => {
    expect(decodificar('Seguridad gestionada')).toBe('Seguridad gestionada')
  })
})

describe('scriptsConSrc', () => {
  it('reconoce la etiqueta script en mayusculas', () => {
    const html = '<SCRIPT src="/_next/static/chunks/a.js"></SCRIPT>'
    expect(scriptsConSrc(html)).toEqual(['/_next/static/chunks/a.js'])
  })

  it('ignora los scripts noModule y los que no son de /_next/static', () => {
    const html = [
      '<script src="/_next/static/chunks/p.js" noModule=""></script>',
      '<script src="/analitica.js"></script>',
      '<script src="/_next/static/chunks/b.js" async=""></script>',
    ].join('')
    expect(scriptsConSrc(html)).toEqual(['/_next/static/chunks/b.js'])
  })
})
