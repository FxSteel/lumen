'use client'

/**
 * Configuración en un diálogo grande estilo Notion (reemplaza la página /settings).
 * Navegación a la izquierda: Perfil · Workspace. Los cambios simples se guardan solos
 * (al salir del campo o al elegir); email y contraseña llevan botón explícito.
 */

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Building2, ImagePlus, Trash2, User, X } from 'lucide-react'
import { db } from '@/lib/db/client'
import { useAuth } from '@/lib/auth-provider'
import { useWorkspace } from '@/lib/workspace-provider'
import { ACCENT, AMBER, MUTE, REDT, overline, tint } from './tokens'

export type SettingsSection = 'profile' | 'workspace'

interface SettingsDialogProps {
  initialSection: SettingsSection
  onClose: () => void
  notify: (message: string) => void
  /** Logo/anuncio cambiaron: la consola debe usar las URLs nuevas en ⌘L / ⌘A. */
  onAssetsChanged: (assets: { logoUrl: string | null; announcementUrl: string | null }) => void
}

const ASSET_BUCKET = 'workspace-assets'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MIN_PASSWORD = 8

const inputStyle = {
  width: '100%',
  height: 34,
  padding: '0 10px',
  border: '1px solid var(--color-divider)',
  borderRadius: 8,
  background: 'var(--color-bg)',
  color: 'var(--color-text)',
  font: 'inherit',
  fontSize: 14,
  outline: 'none',
  userSelect: 'text' as const,
}

export default function SettingsDialog({ initialSection, onClose, notify, onAssetsChanged }: SettingsDialogProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const nav: { id: SettingsSection; label: string; icon: ReactNode }[] = [
    { id: 'profile', label: 'Perfil', icon: <User size={15} /> },
    { id: 'workspace', label: 'Workspace', icon: <Building2 size={15} /> },
  ]

  return (
    <div
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 45, display: 'grid', placeItems: 'center', padding: 24, background: 'color-mix(in srgb, #0b0c14 62%, transparent)' }}
    >
      <div
        role="dialog"
        aria-label="Configuración"
        style={{
          width: 'min(1000px, 100%)',
          height: 'min(680px, calc(100vh - 48px))',
          display: 'grid',
          gridTemplateColumns: '220px minmax(0, 1fr)',
          borderRadius: 14,
          background: 'var(--color-surface)',
          boxShadow: 'var(--shadow-lg)',
          overflow: 'hidden',
        }}
      >
        <nav style={{ padding: '18px 10px', borderRight: '1px solid var(--color-divider)', background: 'color-mix(in srgb, var(--color-bg) 55%, transparent)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ ...overline, padding: '0 10px 8px' }}>Configuración</div>
          {nav.map((n) => (
            <div
              key={n.id}
              className="hov"
              onClick={() => setSection(n.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '7px 10px',
                borderRadius: 7,
                fontSize: 13.5,
                cursor: 'pointer',
                color: section === n.id ? 'var(--color-text)' : 'color-mix(in srgb, var(--color-text) 75%, transparent)',
                background: section === n.id ? 'color-mix(in srgb, var(--color-text) 9%, transparent)' : 'transparent',
              }}
            >
              <span style={{ color: section === n.id ? AMBER : 'inherit', display: 'flex' }}>{n.icon}</span>
              {n.label}
            </div>
          ))}
        </nav>

        <div style={{ position: 'relative', minHeight: 0, overflow: 'auto', userSelect: 'text' }}>
          <div
            className="hov"
            onClick={onClose}
            title="Cerrar (Esc)"
            style={{ position: 'absolute', top: 14, right: 14, width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 8, cursor: 'pointer' }}
          >
            <X size={16} />
          </div>
          <div style={{ maxWidth: 680, padding: '28px 40px 40px' }}>
            {section === 'profile' ? <ProfileSection notify={notify} /> : <WorkspaceSection notify={notify} onAssetsChanged={onAssetsChanged} />}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── Perfil ─────────────────────────────────────────────────────────────── */

function ProfileSection({ notify }: { notify: (m: string) => void }) {
  const { user } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const savedName = useRef('')
  const [email, setEmail] = useState(user?.email ?? '')
  const [savingEmail, setSavingEmail] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  useEffect(() => {
    if (!user) return
    db.from('user_profiles')
      .select('display_name')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        const name = data?.display_name ?? (typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '')
        savedName.current = name
        setDisplayName(name)
      })
  }, [user])

  const saveName = async () => {
    const name = displayName.trim()
    if (!user || name === savedName.current) return
    if (!name) {
      setDisplayName(savedName.current)
      return notify('El nombre no puede quedar vacío')
    }
    const { error } = await db.from('user_profiles').upsert({ user_id: user.id, display_name: name })
    if (error) return notify(`No se pudo guardar: ${error.message}`)
    savedName.current = name
    notify('Nombre actualizado')
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const emailChanged = !!user && email.trim().toLowerCase() !== user.email.toLowerCase()

  const saveEmail = async () => {
    if (!emailValid) return notify('El email no es válido')
    setSavingEmail(true)
    const { error } = await db.auth.updateUser({ email: email.trim() })
    setSavingEmail(false)
    notify(error ? `No se pudo cambiar: ${error.message}` : 'Email actualizado')
  }

  const passwordError =
    password && password.length < MIN_PASSWORD
      ? `Mínimo ${MIN_PASSWORD} caracteres`
      : confirm && password !== confirm
      ? 'Las contraseñas no coinciden'
      : null

  const savePassword = async () => {
    if (!password || passwordError || password !== confirm) return
    setSavingPassword(true)
    const { error } = await db.auth.updateUser({ password })
    setSavingPassword(false)
    if (error) return notify(`No se pudo cambiar: ${error.message}`)
    setPassword('')
    setConfirm('')
    notify('Contraseña actualizada · se cerraron las otras sesiones')
  }

  return (
    <>
      <PageTitle title="Perfil" subtitle="Tu cuenta en Lumen." />

      <SectionTitle>Cuenta</SectionTitle>
      <Row label="Nombre" hint="Cómo te ven los demás en el workspace.">
        <input
          value={displayName}
          maxLength={100}
          onChange={(e) => setDisplayName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder="Tu nombre"
          style={inputStyle}
        />
      </Row>
      <Row label="Email" hint="Con este email inicias sesión.">
        <div style={{ display: 'flex', gap: 8 }}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" style={inputStyle} />
          {emailChanged && (
            <ActionButton onClick={saveEmail} disabled={savingEmail || !emailValid}>
              {savingEmail ? 'Guardando…' : 'Cambiar'}
            </ActionButton>
          )}
        </div>
      </Row>

      <SectionTitle>Seguridad</SectionTitle>
      <Row label="Nueva contraseña" hint={`Mínimo ${MIN_PASSWORD} caracteres. Al cambiarla se cierran tus otras sesiones.`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Nueva contraseña" autoComplete="new-password" style={inputStyle} />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repite la contraseña"
            autoComplete="new-password"
            style={{ ...inputStyle, borderColor: passwordError && confirm ? REDT : 'var(--color-divider)' }}
          />
          {passwordError && <div style={{ fontSize: 12, color: REDT }}>{passwordError}</div>}
          {password && (
            <div>
              <ActionButton onClick={savePassword} disabled={savingPassword || !!passwordError || password !== confirm}>
                {savingPassword ? 'Guardando…' : 'Cambiar contraseña'}
              </ActionButton>
            </div>
          )}
        </div>
      </Row>
    </>
  )
}

/* ── Workspace ──────────────────────────────────────────────────────────── */

function WorkspaceSection({
  notify,
  onAssetsChanged,
}: {
  notify: (m: string) => void
  onAssetsChanged: SettingsDialogProps['onAssetsChanged']
}) {
  const { workspace, setWorkspace } = useWorkspace()
  const [name, setName] = useState(workspace?.name ?? '')
  const [language, setLanguage] = useState('es')
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [announcementUrl, setAnnouncementUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState<'logo' | 'announcement' | null>(null)

  useEffect(() => {
    if (!workspace) return
    db.from('workspace_settings')
      .select('language, logo_url, announcement_url')
      .eq('workspace_id', workspace.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return
        if (data.language) setLanguage(data.language)
        setLogoUrl(data.logo_url ?? null)
        setAnnouncementUrl(data.announcement_url ?? null)
      })
  }, [workspace])

  if (!workspace) return null
  const canEdit = workspace.role === 'admin'

  const saveName = async () => {
    const next = name.trim()
    if (next === workspace.name) return
    if (!next) {
      setName(workspace.name)
      return notify('El nombre no puede quedar vacío')
    }
    const { error } = await db.from('workspaces').update({ name: next }).eq('id', workspace.id)
    if (error) return notify(`No se pudo guardar: ${error.message}`)
    setWorkspace({ ...workspace, name: next })
    notify('Nombre del workspace actualizado')
  }

  const saveLanguage = async (value: string) => {
    setLanguage(value)
    const { error } = await db.from('workspace_settings').update({ language: value }).eq('workspace_id', workspace.id)
    notify(error ? `No se pudo guardar: ${error.message}` : 'Idioma actualizado')
  }

  const pathFromUrl = (url: string) => url.split(`/${ASSET_BUCKET}/`)[1]?.split('?')[0]

  const uploadAsset = async (kind: 'logo' | 'announcement', file: File) => {
    if (file.size > MAX_IMAGE_BYTES) return notify('La imagen no debe superar 5 MB')
    if (!IMAGE_TYPES.includes(file.type)) return notify('Solo PNG, JPG, GIF o WebP')
    setBusy(kind)
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
      const path = `${workspace.id}/${kind}-${Date.now()}.${ext}`
      const { error: upErr } = await db.storage.from(ASSET_BUCKET).upload(path, file, { upsert: true })
      if (upErr) throw new Error(upErr.message)
      const url = db.storage.from(ASSET_BUCKET).getPublicUrl(path).data.publicUrl
      const column = kind === 'logo' ? 'logo_url' : 'announcement_url'
      const { error } = await db.from('workspace_settings').update({ [column]: url }).eq('workspace_id', workspace.id)
      if (error) throw new Error(error.message)
      // La imagen anterior ya no se usa: se borra del almacenamiento.
      const previous = kind === 'logo' ? logoUrl : announcementUrl
      const prevPath = previous && pathFromUrl(previous)
      if (prevPath) await db.storage.from(ASSET_BUCKET).remove([prevPath])
      const next = { logoUrl: kind === 'logo' ? url : logoUrl, announcementUrl: kind === 'announcement' ? url : announcementUrl }
      setLogoUrl(next.logoUrl)
      setAnnouncementUrl(next.announcementUrl)
      onAssetsChanged(next)
      notify(kind === 'logo' ? 'Logo actualizado' : 'Anuncio actualizado')
    } catch (err) {
      notify(`No se pudo subir: ${err instanceof Error ? err.message : 'error'}`)
    } finally {
      setBusy(null)
    }
  }

  const removeAsset = async (kind: 'logo' | 'announcement') => {
    const current = kind === 'logo' ? logoUrl : announcementUrl
    if (!current) return
    setBusy(kind)
    const column = kind === 'logo' ? 'logo_url' : 'announcement_url'
    const { error } = await db.from('workspace_settings').update({ [column]: null }).eq('workspace_id', workspace.id)
    if (!error) {
      const path = pathFromUrl(current)
      if (path) await db.storage.from(ASSET_BUCKET).remove([path])
      const next = { logoUrl: kind === 'logo' ? null : logoUrl, announcementUrl: kind === 'announcement' ? null : announcementUrl }
      setLogoUrl(next.logoUrl)
      setAnnouncementUrl(next.announcementUrl)
      onAssetsChanged(next)
    }
    setBusy(null)
    notify(error ? `No se pudo quitar: ${error.message}` : kind === 'logo' ? 'Logo quitado' : 'Anuncio quitado')
  }

  return (
    <>
      <PageTitle title="Workspace" subtitle={canEdit ? 'Ajustes compartidos por todo el equipo.' : 'Solo un administrador puede cambiar estos ajustes.'} />

      <SectionTitle>General</SectionTitle>
      <Row label="Nombre" hint="Se muestra en la consola y en el menú de cuenta.">
        <input
          value={name}
          disabled={!canEdit}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          style={inputStyle}
        />
      </Row>
      <Row label="Idioma" hint="Idioma preferido de la interfaz.">
        <select value={language} disabled={!canEdit} onChange={(e) => saveLanguage(e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
          <option value="es">Español</option>
          <option value="en">English</option>
        </select>
      </Row>

      <SectionTitle>Pantallas</SectionTitle>
      <Row label="Logo" hint="Se proyecta con el botón Logo (⌘L), centrado sobre fondo negro.">
        <AssetPicker url={logoUrl} spec="PNG transparente · 1000×1000 px" busy={busy === 'logo'} disabled={!canEdit} onPick={(f) => uploadAsset('logo', f)} onRemove={() => removeAsset('logo')} />
      </Row>
      <Row label="Anuncio" hint="Se proyecta con el botón Anuncio (⌘A) a pantalla completa.">
        <AssetPicker
          url={announcementUrl}
          spec="1920×1080 px (16:9) · PNG o JPG"
          busy={busy === 'announcement'}
          disabled={!canEdit}
          onPick={(f) => uploadAsset('announcement', f)}
          onRemove={() => removeAsset('announcement')}
        />
      </Row>
    </>
  )
}

/* ── Piezas ─────────────────────────────────────────────────────────────── */

function PageTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div className="font-heading" style={{ fontSize: 22, fontWeight: 600 }}>{title}</div>
      <div style={{ fontSize: 13, color: MUTE }}>{subtitle}</div>
    </div>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div style={{ marginTop: 26, paddingBottom: 8, borderBottom: '1px solid var(--color-divider)', fontSize: 13.5, fontWeight: 500 }}>
      {children}
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)',
        gap: 24,
        alignItems: 'start',
        padding: '14px 0',
        borderBottom: '1px solid color-mix(in srgb, var(--color-text) 6%, transparent)',
      }}
    >
      <div>
        <div style={{ fontSize: 14 }}>{label}</div>
        <div style={{ fontSize: 12, lineHeight: 1.45, color: MUTE, marginTop: 2 }}>{hint}</div>
      </div>
      <div>{children}</div>
    </div>
  )
}

function ActionButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      className="hov-accent"
      onClick={onClick}
      disabled={disabled}
      style={{
        flex: 'none',
        height: 34,
        padding: '0 12px',
        borderRadius: 8,
        border: '1px solid var(--color-accent)',
        background: 'transparent',
        color: ACCENT,
        font: 'inherit',
        fontSize: 13,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </button>
  )
}

function AssetPicker({
  url,
  spec,
  busy,
  disabled,
  onPick,
  onRemove,
}: {
  url: string | null
  /** Medida recomendada; se muestra dentro del recuadro vacío o bajo la miniatura. */
  spec: string
  busy: boolean
  disabled: boolean
  onPick: (file: File) => void
  onRemove: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div
        onClick={() => !disabled && !busy && inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files?.[0]
          if (file && !disabled && !busy) onPick(file)
        }}
        title={disabled ? undefined : 'Clic o arrastra una imagen'}
        style={{
          position: 'relative',
          flex: 'none',
          width: 160,
          aspectRatio: '16 / 9',
          borderRadius: 8,
          display: 'grid',
          placeItems: 'center',
          overflow: 'hidden',
          cursor: disabled || busy ? 'default' : 'pointer',
          background: url ? '#0d0e16' : tint('var(--color-accent)'),
          border: url ? '1px solid var(--color-divider)' : '1px dashed color-mix(in srgb, var(--color-accent) 60%, transparent)',
          color: ACCENT,
          fontSize: 12,
        }}
      >
        {busy ? (
          <span style={{ color: MUTE }}>Subiendo…</span>
        ) : url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', padding: 6 }} />
        ) : (
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, textAlign: 'center', padding: '0 8px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ImagePlus size={15} />
              Subir imagen
            </span>
            <span style={{ fontSize: 10.5, lineHeight: 1.3, color: MUTE }}>{spec}</span>
            <span style={{ fontSize: 10.5, lineHeight: 1.3, color: MUTE }}>máx. 5 MB</span>
          </span>
        )}
      </div>
      {url && !disabled && !busy && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="hov" onClick={() => inputRef.current?.click()} style={{ fontSize: 12.5, padding: '4px 8px', borderRadius: 6, cursor: 'pointer' }}>
            Cambiar
          </span>
          <span
            className="hov-danger"
            onClick={onRemove}
            style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', color: REDT }}
          >
            <Trash2 size={12} />
            Quitar
          </span>
          <span style={{ fontSize: 10.5, lineHeight: 1.3, padding: '2px 8px 0', color: MUTE }}>{spec}</span>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onPick(file)
          e.target.value = ''
        }}
      />
    </div>
  )
}
