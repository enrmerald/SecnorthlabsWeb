import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MINIMO_MINUTOS } from './check-age.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const texto = readFileSync(join(root, '..', '.github', 'dependabot.yml'), 'utf8').replace(/\r\n/g, '\n')

/**
 * Pruebas de `.github/dependabot.yml`.
 *
 * No se usa un parser de YAML: seria una dependencia solo para esto. El fichero
 * tiene una forma muy regular -una entrada por ecosistema, con sus claves a la
 * misma sangria- y se trocea por `- package-ecosystem:`.
 *
 * Lo que fijan: que Dependabot siga cubriendo `/site` (donde estan package.json y
 * el lockfile; apuntar a `/` no encontraria nada) y que su cooldown no baje de la
 * antiguedad que exige pnpm. Si bajara, Dependabot abriria PR de versiones que
 * pnpm rechaza al instalar, y la gente acabaria desactivando la barrera.
 */
const entradas = texto
  .split(/\n(?=  - package-ecosystem:)/)
  .slice(1)
  .map((bloque) => ({
    ecosistema: /package-ecosystem:\s*(\S+)/.exec(bloque)?.[1],
    directorio: /directory:\s*(\S+)/.exec(bloque)?.[1],
    cooldown: Object.fromEntries(
      [...bloque.matchAll(/^\s{6}([a-z-]+-days):\s*(\d+)/gm)].map((m) => [m[1], Number(m[2])]),
    ),
    bloque,
  }))

const MINIMO_DIAS = MINIMO_MINUTOS / 1440

describe('dependabot.yml', () => {
  it('declara los dos ecosistemas', () => {
    expect(entradas.map((e) => e.ecosistema)).toEqual(['npm', 'github-actions'])
  })

  it('npm apunta a /site, donde estan package.json y el lockfile', () => {
    expect(entradas.find((e) => e.ecosistema === 'npm')?.directorio).toBe('/site')
  })

  it('github-actions apunta a la raiz, donde esta .github/workflows', () => {
    expect(entradas.find((e) => e.ecosistema === 'github-actions')?.directorio).toBe('/')
  })

  it.each(['npm', 'github-actions'])('%s: el cooldown no baja de la antiguedad que exige pnpm', (eco) => {
    const { cooldown } = entradas.find((e) => e.ecosistema === eco)
    expect(cooldown['default-days']).toBeGreaterThanOrEqual(MINIMO_DIAS)
    for (const [nivel, dias] of Object.entries(cooldown)) {
      expect(dias, nivel).toBeGreaterThanOrEqual(MINIMO_DIAS)
    }
  })

  it('npm define el cooldown de cada nivel semver', () => {
    const { cooldown } = entradas.find((e) => e.ecosistema === 'npm')
    expect(Object.keys(cooldown).sort()).toEqual([
      'default-days',
      'semver-major-days',
      'semver-minor-days',
      'semver-patch-days',
    ])
  })

  it('los commits llevan el prefijo del repositorio', () => {
    expect(entradas.find((e) => e.ecosistema === 'npm').bloque).toContain("prefix: 'chore(deps)'")
    expect(entradas.find((e) => e.ecosistema === 'github-actions').bloque).toContain("prefix: 'ci(deps)'")
  })

  it('no hay tabuladores, que el YAML no admite', () => {
    expect(texto).not.toMatch(/\t/)
  })
})
