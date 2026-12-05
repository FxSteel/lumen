'use client'

/**
 * Hoja lateral «Salidas» (diseño Nova Consola): Principales · Escenario · Señales NDI ·
 * Detectadas sin asignar. Sin la app nativa, ofrece abrir ventanas del navegador por monitor.
 *
 * Solo muestra controles que el nativo soporta hoy: asignar/cerrar pantalla, NDI
 * (Letras/Fondo/Logo) y la configuración de escenario (Hora/Mensajes, común a todas).
 */

import type { ReactNode } from 'react'
import { AppWindow, Mic, MonitorUp, Plus, Projector, Radio, Trash2, X } from 'lucide-react'
import type { LumenScreen } from '@/lib/lumen-bridge'
import type { OutputsApi, Role } from './useOutputs'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ACCENT, MUTE, RED, REDT, STAGE_BG, overline, tint } from './tokens'

interface OutputsSheetProps {
  open: boolean
  onClose: () => void
  outputs: OutputsApi
  connected: boolean
  nativeVersion?: string
  ndiAvailable?: boolean
  nativeScreens: LumenScreen[]
  liveText: string
  clockText: string
  clockOn: boolean
  stageShowMessage: boolean
  onToggleClock: () => void
  onToggleStageMessages: () => void
  notify: (message: string) => void
}

export default function OutputsSheet(props: OutputsSheetProps) {
  const { open, onClose, outputs, connected, nativeScreens, notify } = props

  const byRole = (role: Role) => nativeScreens.filter((s) => outputs.roleOf(s.id) === role)
  const unassigned = nativeScreens.filter((s) => outputs.roleOf(s.id) === 'none' && !s.isPrimary)
  const operatorScreen = nativeScreens.find((s) => s.isPrimary && outputs.roleOf(s.id) === 'none')

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 30,
          background: 'color-mix(in srgb, #0b0c14 55%, transparent)',
          transition: 'opacity .2s',
          opacity: open ? 1 : 0,
          pointerEvents: open ? 'auto' : 'none',
        }}
      />
      <div
        aria-hidden={!open}
        style={{
          position: 'fixed',
          zIndex: 31,
          top: 0,
          right: 0,
          bottom: 0,
          width: 'min(460px, 100vw)',
          background: 'var(--color-bg)',
          // Sin el anillo claro de --shadow-lg: solo sombra y un divisor sutil.
          borderLeft: '1px solid var(--color-divider)',
          boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
          display: 'flex',
          flexDirection: 'column',
          transition: 'transform .28s cubic-bezier(.2,.8,.2,1)',
          transform: open ? 'translateX(0)' : 'translateX(105%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px 12px' }}>
          <div style={{ flex: 1 }}>
            <div className="font-heading" style={{ fontSize: 20, fontWeight: 600 }}>Salidas</div>
            <div style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: 'color-mix(in srgb, var(--color-text) 62%, transparent)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: connected ? 'var(--ok)' : MUTE }} />
              {connected
                ? `Lumen Display conectado · localhost:9877${props.nativeVersion ? ` · v${props.nativeVersion}` : ''}`
                : 'Lumen Display no conectado'}
            </div>
          </div>
          <div className="hov" onClick={onClose} style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 8, cursor: 'pointer' }}>
            <X size={16} />
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '4px 18px 18px', display: 'flex', flexDirection: 'column', gap: 20 }}>
          {connected ? (
            <>
              <Group icon={<Projector size={15} />} title="Principales" sub="congregación" count={countLabel(byRole('main').length)}>
                {byRole('main').map((s) => (
                  <ScreenRow key={s.id} screen={s} thumb={props.liveText} onOff={() => outputs.assign(s.id, 'none')} />
                ))}
                {byRole('main').length === 0 && <Empty>Asigna un monitor desde «Detectadas sin asignar».</Empty>}
              </Group>

              <Group icon={<Mic size={15} />} title="Escenario" sub="músicos y voces" count={countLabel(byRole('stage').length)}>
                {byRole('stage').map((s) => (
                  <ScreenRow
                    key={s.id}
                    screen={s}
                    thumb={[props.clockOn ? props.clockText : '', props.liveText].filter(Boolean).join('\n')}
                    onOff={() => outputs.assign(s.id, 'none')}
                  />
                ))}
                {byRole('stage').length === 0 && <Empty>Asigna un monitor desde «Detectadas sin asignar».</Empty>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, color: MUTE }}>
                  En todas las de escenario:
                  <Chip on={props.clockOn} onClick={props.onToggleClock}>
                    Hora
                  </Chip>
                  <Chip on={props.stageShowMessage} onClick={props.onToggleStageMessages}>
                    Mensajes
                  </Chip>
                </div>
              </Group>

              <Group
                icon={<Radio size={15} />}
                title="Señales NDI"
                sub="OBS · red"
                count={`${outputs.ndi.filter((n) => n.enabled).length} de ${outputs.ndi.length} activas`}
              >
                {props.ndiAvailable === false && (
                  <Empty tone="warn">NDI no disponible en el equipo de pantallas: instala NDI Tools. Las señales no se emitirán hasta entonces.</Empty>
                )}
                {outputs.ndi.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '96px minmax(0, 1fr) auto',
                      gap: 12,
                      alignItems: 'center',
                      padding: 8,
                      borderRadius: 10,
                      background: 'var(--color-surface)',
                      opacity: n.enabled ? 1 : 0.6,
                    }}
                  >
                    <Thumb on={n.enabled} text={n.enabled ? [n.sendLyrics ? props.liveText : '', n.sendLogo ? '◆' : ''].filter(Boolean).join('\n') || '—' : 'apagada'} />
                    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <input
                        value={n.name}
                        onChange={(e) => outputs.patchNdi(n.id, { name: e.target.value })}
                        placeholder="Nombre del stream"
                        style={{ fontSize: 13.5, border: 0, padding: 0, background: 'transparent', color: 'var(--color-text)', font: 'inherit', outline: 'none', minWidth: 0 }}
                      />
                      <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>NDI · stream en la red local</div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <Chip on={n.sendLyrics} onClick={() => outputs.patchNdi(n.id, { sendLyrics: !n.sendLyrics })}>
                          Letras
                        </Chip>
                        <Chip on={n.sendBackground} onClick={() => outputs.patchNdi(n.id, { sendBackground: !n.sendBackground })}>
                          Fondo
                        </Chip>
                        <Chip on={n.sendLogo} onClick={() => outputs.patchNdi(n.id, { sendLogo: !n.sendLogo })}>
                          Logo
                        </Chip>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <div
                        className="hov-danger"
                        title="Eliminar señal"
                        onClick={() => {
                          outputs.removeNdi(n.id)
                          notify('Señal NDI eliminada')
                        }}
                        style={{ width: 28, height: 28, display: 'grid', placeItems: 'center', borderRadius: 6, cursor: 'pointer', color: REDT }}
                      >
                        <Trash2 size={14} />
                      </div>
                      <Toggle on={n.enabled} onClick={() => outputs.patchNdi(n.id, { enabled: !n.enabled })} />
                    </div>
                  </div>
                ))}
                <AddLink
                  onClick={() => {
                    outputs.addNdi()
                    notify('Señal NDI creada')
                  }}
                >
                  Nueva señal NDI
                </AddLink>
              </Group>

              {(unassigned.length > 0 || operatorScreen) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={overline}>Detectadas sin asignar</div>
                  {unassigned.map((s) => (
                    <UnassignedRow
                      key={s.id}
                      name={s.name}
                      meta={`${s.width}×${s.height}`}
                      onMain={() => {
                        outputs.assign(s.id, 'main')
                        notify(`«${s.name}» asignada a Principal`)
                      }}
                      onStage={() => {
                        outputs.assign(s.id, 'stage')
                        notify(`«${s.name}» asignada a Escenario`)
                      }}
                    />
                  ))}
                  {operatorScreen && (
                    <div style={{ fontSize: 12, color: MUTE, padding: '0 2px' }}>
                      «{operatorScreen.name}» es la pantalla del operador ({operatorScreen.width}×{operatorScreen.height}).
                    </div>
                  )}
                </div>
              )}
              {nativeScreens.length === 0 && <Empty>Detectando pantallas…</Empty>}
            </>
          ) : (
            <BrowserFallback outputs={outputs} notify={notify} />
          )}

          <div style={{ fontSize: 11.5, lineHeight: 1.55, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>
            Sin Lumen Display, las principales y de escenario se abren como ventanas del navegador; NDI requiere la app.
          </div>
        </div>
      </div>
    </>
  )
}

function BrowserFallback({ outputs, notify }: { outputs: OutputsApi; notify: (m: string) => void }) {
  const { browserState, browserScreens } = outputs
  return (
    <>
      <Group icon={<AppWindow size={15} />} title="Ventanas del navegador" sub="sin la app nativa" count="">
        {browserState === 'idle' && (
          <Empty>
            Detecta los monitores conectados para abrir la salida en cada uno.{' '}
            <span onClick={outputs.detectBrowserScreens} style={{ color: ACCENT, cursor: 'pointer' }}>
              Detectar monitores
            </span>
          </Empty>
        )}
        {browserState === 'loading' && <Empty>Detectando monitores…</Empty>}
        {browserState === 'unsupported' && <Empty tone="warn">Este navegador no permite elegir monitor (requiere Chrome/Edge 100+). Puedes abrir ventanas sueltas.</Empty>}
        {browserState === 'denied' && (
          <Empty tone="warn">
            Permiso de pantallas denegado. Habilítalo en el candado de la barra de direcciones y{' '}
            <span onClick={outputs.detectBrowserScreens} style={{ color: ACCENT, cursor: 'pointer' }}>
              vuelve a intentar
            </span>
            .
          </Empty>
        )}
        {browserState === 'ready' &&
          browserScreens.map((sc) => {
            const role = outputs.browserAssign[sc.id] ?? 'none'
            return (
              <div
                key={sc.id}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, background: 'var(--color-surface)', opacity: sc.isOperator ? 0.6 : 1 }}
              >
                <MonitorUp size={18} style={{ color: 'color-mix(in srgb, var(--color-text) 65%, transparent)' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13 }}>{sc.label}</div>
                  <div style={{ fontSize: 11, color: MUTE }}>
                    {sc.width && sc.height ? `${sc.width}×${sc.height}` : 'Resolución no disponible'}
                  </div>
                </div>
                {sc.isOperator ? (
                  <span title="Aquí está abierta la consola; no se puede proyectar en este monitor." style={{ fontSize: 11, color: MUTE, whiteSpace: 'nowrap' }}>
                    Pantalla del operador
                  </span>
                ) : (
                  <RoleSelect value={role} onChange={(r) => outputs.assignBrowser(sc.id, r)} />
                )}
              </div>
            )
          })}
        {browserState === 'ready' && (
          <div
            className="hov-accent"
            onClick={() => {
              const n = outputs.openBrowserWindows()
              notify(n ? `Se abrieron ${n} ${n === 1 ? 'ventana' : 'ventanas'}` : 'Asigna al menos un monitor')
            }}
            style={{ alignSelf: 'flex-start', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--color-accent)', color: ACCENT, cursor: 'pointer' }}
          >
            Abrir pantallas
          </div>
        )}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12, color: MUTE, alignItems: 'center' }}>
          Ventana suelta:
          <Chip on={false} onClick={() => outputs.openWindow('main')}>
            Principal
          </Chip>
          <Chip on={false} onClick={() => outputs.openWindow('stage')}>
            Escenario
          </Chip>
        </div>
      </Group>
      <Group icon={<Radio size={15} />} title="Señales NDI" sub="OBS · red" count="">
        <Empty>NDI requiere Lumen Display en el equipo de pantallas. Ábrelo y esta sección se activará sola.</Empty>
      </Group>
    </>
  )
}

/* ── Piezas ─────────────────────────────────────────────────────────────── */

const countLabel = (n: number) => `${n} ${n === 1 ? 'activa' : 'activas'}`

function Group({ icon, title, sub, count, children }: { icon: ReactNode; title: string; sub: string; count: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ color: ACCENT, alignSelf: 'center', display: 'flex' }}>{icon}</span>
        <div style={{ fontSize: 14, fontWeight: 500 }}>{title}</div>
        <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>{sub}</div>
        <div style={{ marginLeft: 'auto', fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 62%, transparent)' }}>{count}</div>
      </div>
      {children}
    </div>
  )
}

function ScreenRow({ screen, thumb, onOff }: { screen: LumenScreen; thumb: string; onOff: () => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr) auto', gap: 12, alignItems: 'center', padding: 8, borderRadius: 10, background: 'var(--color-surface)' }}>
      <Thumb on text={thumb || '—'} />
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{screen.name}</div>
        <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>
          {screen.width}×{screen.height}
        </div>
      </div>
      <Toggle on onClick={onOff} title="Apagar (cierra la ventana en ese monitor)" />
    </div>
  )
}

function UnassignedRow({ name, meta, onMain, onStage }: { name: string; meta: string; onMain: () => void; onStage: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, border: '1px dashed var(--color-divider)' }}>
      <MonitorUp size={18} style={{ color: 'color-mix(in srgb, var(--color-text) 65%, transparent)' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13 }}>{name}</div>
        <div style={{ fontSize: 11, color: 'color-mix(in srgb, var(--color-text) 58%, transparent)' }}>{meta}</div>
      </div>
      <RoleSelect value="none" onChange={(r) => (r === 'main' ? onMain() : r === 'stage' ? onStage() : undefined)} />
    </div>
  )
}

const ROLE_OPTIONS: { value: Role | 'none'; label: string }[] = [
  { value: 'none', label: 'Sin asignar' },
  { value: 'main', label: 'Pantalla principal' },
  { value: 'stage', label: 'Pantalla de escenario' },
]

/** Selector de rol (shadcn Select, patrón ReUI c-select-1) con colores de marca. */
function RoleSelect({ value, onChange }: { value: Role | 'none'; onChange: (role: Role | 'none') => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role | 'none')}>
      <SelectTrigger
        aria-label="Asignar como"
        className="h-8 w-[178px] flex-none border-[color-mix(in_srgb,#F4F0E8_16%,transparent)] bg-[#0B0D12] text-[12.5px] text-[#F4F0E8] shadow-none focus:ring-1 focus:ring-[#9385FF] data-[placeholder]:text-[#F4F0E8]/60"
      >
        <SelectValue />
      </SelectTrigger>
      {/* El contenido va en un portal fuera de .nocturne: colores de marca explícitos. */}
      <SelectContent className="z-[60] border-[color-mix(in_srgb,#F4F0E8_14%,transparent)] bg-[#1A1E26] text-[#F4F0E8]">
        <SelectGroup>
          {ROLE_OPTIONS.map((o) => (
            <SelectItem
              key={o.value}
              value={o.value}
              className="text-[13px] focus:bg-[#9385FF]/15 focus:text-[#F4F0E8] data-[state=checked]:text-[#E8B96B]"
            >
              {o.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function Thumb({ on, text }: { on: boolean; text: string }) {
  return (
    <div
      style={{
        aspectRatio: '16 / 9',
        borderRadius: 5,
        background: STAGE_BG,
        color: '#ecebf3',
        display: 'grid',
        placeItems: 'center',
        textAlign: 'center',
        fontSize: 6.5,
        fontWeight: 600,
        lineHeight: 1.3,
        padding: 4,
        whiteSpace: 'pre-line',
        overflow: 'hidden',
        boxShadow: on ? `0 0 0 1px ${RED}` : 'none',
      }}
    >
      {text}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <span
      onClick={onClick}
      style={{
        fontSize: 10.5,
        padding: '1px 7px',
        borderRadius: 5,
        cursor: 'pointer',
        border: `1px solid ${on ? 'var(--color-accent)' : 'var(--color-divider)'}`,
        color: on ? 'var(--color-accent-200)' : MUTE,
        background: on ? tint('var(--color-accent)') : 'transparent',
      }}
    >
      {children}
    </span>
  )
}

function Toggle({ on, onClick, title }: { on: boolean; onClick: () => void; title?: string }) {
  return (
    <div
      onClick={onClick}
      title={title}
      role="switch"
      aria-checked={on}
      style={{
        width: 32,
        height: 18,
        borderRadius: 9,
        position: 'relative',
        cursor: 'pointer',
        flex: 'none',
        transition: 'background .15s',
        background: on ? 'var(--color-accent)' : 'color-mix(in srgb, var(--color-text) 20%, transparent)',
      }}
    >
      <span style={{ position: 'absolute', top: 2, width: 14, height: 14, borderRadius: '50%', background: 'var(--color-text)', transition: 'left .15s', left: on ? 16 : 2 }} />
    </div>
  )
}

function AddLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <div
      className="hov-accent"
      onClick={onClick}
      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 8px', borderRadius: 8, fontSize: 12.5, color: ACCENT, cursor: 'pointer', alignSelf: 'flex-start' }}
    >
      <Plus size={13} />
      {children}
    </div>
  )
}

function Empty({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 10,
        border: `1px dashed ${tone === 'warn' ? 'oklch(0.8 0.13 85 / .5)' : 'var(--color-divider)'}`,
        fontSize: 12.5,
        lineHeight: 1.5,
        color: tone === 'warn' ? 'oklch(0.85 0.1 85)' : MUTE,
      }}
    >
      {children}
    </div>
  )
}
