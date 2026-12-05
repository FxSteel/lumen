'use client'

/**
 * Avatar de la barra superior de la consola + menú de cuenta.
 * Reemplaza al sidebar antiguo: abre Configuración (Perfil / Workspace) y cierra sesión.
 */

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, Settings, User } from 'lucide-react'
import { useAuth } from '@/lib/auth-provider'
import { useWorkspace } from '@/lib/workspace-provider'

function initialsFor(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name || email || 'Lumen').trim()
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

const itemStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  padding: '8px 12px',
  fontSize: 13,
  background: 'transparent',
  border: 'none',
  color: 'var(--color-text)',
  cursor: 'pointer',
  textAlign: 'left',
}

export default function UserMenu({ onOpenSettings }: { onOpenSettings: (section: 'profile' | 'workspace') => void }) {
  const { user, signOut } = useAuth()
  const { workspace, clearWorkspace } = useWorkspace()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const fullName = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null

  const openSettings = (section: 'profile' | 'workspace') => {
    setOpen(false)
    onOpenSettings(section)
  }

  const handleSignOut = async () => {
    setOpen(false)
    clearWorkspace()
    await signOut()
    router.replace('/auth/login')
  }

  return (
    <div ref={ref} style={{ position: 'relative', flex: 'none' }}>
      <button
        type="button"
        title={fullName || user?.email || 'Cuenta'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 30,
          height: 30,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontSize: 11.5,
          fontWeight: 500,
          cursor: 'pointer',
          border: 'none',
          background: 'var(--color-accent-800)',
          color: 'var(--color-accent-200)',
          boxShadow: '0 0 0 1px var(--color-accent-700)',
        }}
      >
        {initialsFor(fullName, user?.email)}
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            minWidth: 220,
            zIndex: 50,
            borderRadius: 10,
            overflow: 'hidden',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-divider)',
            boxShadow: '0 12px 32px rgba(0,0,0,.45)',
          }}
        >
          <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-divider)' }}>
            <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {fullName || user?.email}
            </div>
            <div style={{ fontSize: 12, opacity: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {workspace?.name}{workspace?.role ? ` · ${workspace.role}` : ''}
            </div>
          </div>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => openSettings('profile')}>
            <User size={15} /> Perfil
          </button>
          <button type="button" role="menuitem" style={itemStyle} onClick={() => openSettings('workspace')}>
            <Settings size={15} /> Workspace
          </button>
          <button
            type="button"
            role="menuitem"
            style={{ ...itemStyle, color: 'var(--color-danger, #f87171)', borderTop: '1px solid var(--color-divider)' }}
            onClick={handleSignOut}
          >
            <LogOut size={15} /> Cerrar sesión
          </button>
        </div>
      )}
    </div>
  )
}
