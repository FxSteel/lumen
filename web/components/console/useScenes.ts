'use client'

/**
 * useScenes — escenas (setlists con nombre) del workspace, persistidas en Postgres
 * (tablas scenes / scene_items, ver migration/04_scenes.sql).
 *
 * La escena activa se recuerda por workspace en localStorage (preferencia del operador).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db } from '@/lib/db/client'

export interface Scene {
  id: string
  name: string
  created_at: string
}

export interface SceneItem {
  id: string
  scene_id: string
  position: number
  song_id: string
}

const activeKey = (workspaceId: string) => `lumen:activeScene:${workspaceId}`

function readActive(workspaceId: string | null): string | null {
  if (!workspaceId) return null
  try {
    return localStorage.getItem(activeKey(workspaceId))
  } catch {
    return null
  }
}

export interface ScenesApi {
  loading: boolean
  error: string | null
  scenes: Scene[]
  /** Todos los elementos de todas las escenas (para contar usos en la biblioteca). */
  allItems: SceneItem[]
  activeScene: Scene | null
  /** Elementos de la escena activa, en orden. */
  items: SceneItem[]
  itemCount: (sceneId: string) => number
  selectScene: (sceneId: string) => void
  createScene: (name: string) => Promise<Scene | null>
  renameScene: (sceneId: string, name: string) => Promise<boolean>
  deleteScene: (sceneId: string) => Promise<boolean>
  addSong: (songId: string) => Promise<SceneItem | null>
  removeItem: (itemId: string) => Promise<boolean>
  moveItem: (itemId: string, toIndex: number) => Promise<void>
  /** Una canción borrada sale de todas las escenas (la BD lo hace en cascada). */
  forgetSong: (songId: string) => void
}

export function useScenes(workspaceId: string | null, onError?: (message: string) => void): ScenesApi {
  const [scenes, setScenes] = useState<Scene[]>([])
  const [allItems, setAllItems] = useState<SceneItem[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setErrorState] = useState<string | null>(null)
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onErrorRef.current = onError
  })
  const setError = useCallback((message: string | null) => {
    setErrorState(message)
    if (message) onErrorRef.current?.(message)
  }, [])

  useEffect(() => {
    if (!workspaceId) return
    let cancelled = false
    const load = async () => {
      setLoading(true)
      const [scenesRes, itemsRes] = await Promise.all([
        db.from<Scene[]>('scenes').select('id, name, created_at').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
        // El servidor ya limita scene_items a escenas de los workspaces del usuario.
        db.from<SceneItem[]>('scene_items').select('id, scene_id, position, song_id').order('position', { ascending: true }),
      ])
      if (cancelled) return
      if (scenesRes.error || itemsRes.error) {
        setError((scenesRes.error ?? itemsRes.error)!.message)
        setLoading(false)
        return
      }
      const loaded = scenesRes.data ?? []
      const sceneIds = new Set(loaded.map((s) => s.id))
      setScenes(loaded)
      setAllItems((itemsRes.data ?? []).filter((it) => sceneIds.has(it.scene_id)))
      const remembered = readActive(workspaceId)
      setActiveId(loaded.some((s) => s.id === remembered) ? remembered : loaded[0]?.id ?? null)
      setError(null)
      setLoading(false)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [workspaceId, setError])

  const rememberActive = useCallback(
    (id: string | null) => {
      setActiveId(id)
      if (!workspaceId) return
      try {
        if (id) localStorage.setItem(activeKey(workspaceId), id)
        else localStorage.removeItem(activeKey(workspaceId))
      } catch {
        /* preferencia local: si falla no pasa nada */
      }
    },
    [workspaceId],
  )

  const activeScene = scenes.find((s) => s.id === activeId) ?? null
  const items = useMemo(
    () => allItems.filter((it) => it.scene_id === activeId).sort((a, b) => a.position - b.position),
    [allItems, activeId],
  )

  const itemCount = useCallback((sceneId: string) => allItems.filter((it) => it.scene_id === sceneId).length, [allItems])

  const createScene = useCallback(
    async (name: string) => {
      if (!workspaceId || !name.trim()) return null
      const { data, error: err } = await db
        .from('scenes')
        .insert({ workspace_id: workspaceId, name: name.trim() })
        .select('id, name, created_at')
        .single()
      if (err || !data) {
        setError(err?.message ?? 'No se pudo crear la escena')
        return null
      }
      setScenes((prev) => [...prev, data as Scene])
      rememberActive((data as Scene).id)
      return data as Scene
    },
    [workspaceId, rememberActive, setError],
  )

  const renameScene = useCallback(async (sceneId: string, name: string) => {
    if (!name.trim()) return false
    const { error: err } = await db.from('scenes').update({ name: name.trim() }).eq('id', sceneId)
    if (err) {
      setError(err.message)
      return false
    }
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? { ...s, name: name.trim() } : s)))
    return true
  }, [setError])

  const deleteScene = useCallback(
    async (sceneId: string) => {
      const { error: err } = await db.from('scenes').delete().eq('id', sceneId)
      if (err) {
        setError(err.message)
        return false
      }
      const rest = scenes.filter((s) => s.id !== sceneId)
      setScenes(rest)
      setAllItems((prev) => prev.filter((it) => it.scene_id !== sceneId))
      if (activeId === sceneId) rememberActive(rest[0]?.id ?? null)
      return true
    },
    [scenes, activeId, rememberActive, setError],
  )

  const addSong = useCallback(
    async (songId: string) => {
      if (!activeId) return null
      const position = items.length ? Math.max(...items.map((it) => it.position)) + 1 : 0
      const { data, error: err } = await db
        .from('scene_items')
        .insert({ scene_id: activeId, song_id: songId, item_type: 'song', position })
        .select('id, scene_id, position, song_id')
        .single()
      if (err || !data) {
        setError(err?.message ?? 'No se pudo agregar a la escena')
        return null
      }
      setAllItems((prev) => [...prev, data as SceneItem])
      return data as SceneItem
    },
    [activeId, items, setError],
  )

  const removeItem = useCallback(async (itemId: string) => {
    const { error: err } = await db.from('scene_items').delete().eq('id', itemId)
    if (err) {
      setError(err.message)
      return false
    }
    setAllItems((prev) => prev.filter((it) => it.id !== itemId))
    return true
  }, [setError])

  const moveItem = useCallback(
    async (itemId: string, toIndex: number) => {
      const from = items.findIndex((it) => it.id === itemId)
      if (from < 0 || toIndex < 0 || toIndex >= items.length || from === toIndex) return
      const reordered = [...items]
      const [moved] = reordered.splice(from, 1)
      reordered.splice(toIndex, 0, moved)
      const next = reordered.map((it, i) => ({ ...it, position: i }))
      // Optimista: la lista se reordena al instante y se persiste por detrás.
      setAllItems((prev) => [...prev.filter((it) => it.scene_id !== activeId), ...next])
      const changed = next.filter((it) => items.find((o) => o.id === it.id)?.position !== it.position)
      const results = await Promise.all(
        changed.map((it) => db.from('scene_items').update({ position: it.position }).eq('id', it.id)),
      )
      const failed = results.find((r) => r.error)
      if (failed?.error) setError(failed.error.message)
    },
    [items, activeId, setError],
  )

  const forgetSong = useCallback((songId: string) => {
    setAllItems((prev) => prev.filter((it) => it.song_id !== songId))
  }, [])

  return {
    loading,
    error,
    scenes,
    allItems,
    activeScene,
    items,
    itemCount,
    selectScene: rememberActive,
    createScene,
    renameScene,
    deleteScene,
    addSong,
    removeItem,
    moveItem,
    forgetSong,
  }
}
