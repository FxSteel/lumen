/** Tokens visuales compartidos por la consola (valores del diseño Nova Consola / Nocturne). */

export const RED = 'var(--live)'
export const REDT = 'oklch(0.78 0.14 25)'
export const ACCENT = 'var(--color-accent)' // Violet: interacción
export const AMBER = 'var(--amber)' // estados activos (guía de marca)
export const MUTE = 'color-mix(in srgb, var(--color-text) 60%, transparent)'
export const STAGE_BG = '#0d0e16'
export const tint = (c: string) => `color-mix(in srgb, ${c} 12%, transparent)`
export const hoverText = 'color-mix(in srgb, var(--color-text) 7%, transparent)'
export const overline = {
  fontSize: 11,
  letterSpacing: '.08em',
  textTransform: 'uppercase' as const,
  color: 'color-mix(in srgb, var(--color-text) 60%, transparent)',
}
