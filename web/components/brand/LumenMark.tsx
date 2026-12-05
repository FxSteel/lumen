/**
 * Marca Lumen (guía de marca): lámpara iluminada + haz de luz que se abre hacia la derecha.
 * - tone="dark": lámpara ivory con brillo cálido (para fondos Charcoal/Graphite).
 * - tone="light": lámpara charcoal (para fondos Ivory).
 */

import { useId } from 'react'

interface LumenMarkProps {
  size?: number
  tone?: 'dark' | 'light'
  title?: string
}

export function LumenMark({ size = 18, tone = 'dark', title }: LumenMarkProps) {
  const id = useId().replace(/:/g, '')
  const lamp = tone === 'dark' ? '#F4F0E8' : '#0B0D12'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      style={{ flex: 'none', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={`beam-${id}`} x1="24" y1="32" x2="62" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#F4F0E8" stopOpacity={tone === 'dark' ? 0.75 : 0.9} />
          <stop offset="0.45" stopColor="#E8B96B" stopOpacity="0.32" />
          <stop offset="1" stopColor="#E8B96B" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`glow-${id}`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(19 32) scale(16 26)">
          <stop offset="0" stopColor="#E8B96B" stopOpacity="0.55" />
          <stop offset="1" stopColor="#E8B96B" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* haz */}
      <path d="M24 22 L62 8 L62 56 L24 42 Z" fill={`url(#beam-${id})`} />
      {/* brillo cálido detrás de la lámpara (solo versión oscura) */}
      {tone === 'dark' && <ellipse cx="19" cy="32" rx="16" ry="26" fill={`url(#glow-${id})`} />}
      {/* lámpara: borde izquierdo recto, derecho inclinado */}
      <path d="M12 12.5C12 10.6 13.8 9.4 15.6 10.1L23.4 13.2C24.4 13.6 25 14.5 25 15.6V48.4C25 49.5 24.4 50.4 23.4 50.8L15.6 53.9C13.8 54.6 12 53.4 12 51.5V12.5Z" fill={lamp} />
    </svg>
  )
}

/** Logo horizontal: marca + «LUMEN» (Manrope, espaciado amplio). */
export function LumenLogo({ size = 16, tone = 'dark' }: { size?: number; tone?: 'dark' | 'light' }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.5 }}>
      <LumenMark size={size * 1.35} tone={tone} />
      <span
        style={{
          fontFamily: 'var(--font-manrope), var(--font-heading, system-ui), sans-serif',
          fontWeight: 600,
          fontSize: size * 0.82,
          letterSpacing: '0.32em',
          marginRight: '-0.32em',
          color: tone === 'dark' ? '#F4F0E8' : '#0B0D12',
          lineHeight: 1,
        }}
      >
        LUMEN
      </span>
    </span>
  )
}
