'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAppStore, Song, SongSlide } from '@/lib/store'
import { useWorkspace } from '@/lib/workspace-provider'
import { db } from '@/lib/db/client'
import LiveOutputPanel from '@/components/operator/LiveOutputPanel'
import BibleBrowser from '@/components/operator/BibleBrowser'
import MultimediaPanel from '@/components/operator/MultimediaPanel'
import EscenaConsole, { type ConsoleTab } from '@/components/console/EscenaConsole'

export default function OperatorPage() {
  const router = useRouter()
  const { activeWorkspaceId, status } = useWorkspace()
  const { selectedSong, setSelectedSong } = useAppStore()
  const [activeTab, setActiveTab] = useState<ConsoleTab>('escena')
  const [songs, setSongs] = useState<Song[]>([])
  const [slides, setSlides] = useState<SongSlide[]>([])
  const [pageLoading, setPageLoading] = useState(true)
  const [slidesLoading, setSlidesLoading] = useState(false)
  const [error, setError] = useState('')

  // Fetch songs when workspace is available
  useEffect(() => {
    // Only fetch if we have a workspace and status is OK
    if (!activeWorkspaceId || status !== 'ready') {
      setPageLoading(true)
      return
    }

    const fetchSongs = async () => {
      try {
        setPageLoading(true)
        setError('')
        
        const { data, error: err } = await db
          .from('songs')
          .select('*')
          .eq('workspace_id', activeWorkspaceId)
          .order('created_at', { ascending: false })

        if (err) throw err
        setSongs(data || [])
      } catch (err: any) {
        console.error('[OPERATOR] Error loading songs:', err)
        setError(err.message || 'Error loading songs')
      } finally {
        setPageLoading(false)
      }
    }

    fetchSongs()
  }, [activeWorkspaceId, status])

  useEffect(() => {
    if (!selectedSong) {
      setSlides([])
      setSlidesLoading(false)
      return
    }

    setSlidesLoading(true)
    const fetchSlides = async () => {
      try {
        console.log('===== FETCHING SLIDES =====')
        console.log('[FETCH] Song ID:', selectedSong.id)
        
        const { data, error: err } = await db
          .from('song_slides')
          .select('*')
          .eq('song_id', selectedSong.id)
          .order('position', { ascending: true })

        console.log('[FETCH] Query error:', err)
        console.log('[FETCH] Fetched', data?.length || 0, 'slides')
        
        if (err) throw err
        
        // Log font sizes when loading
        if (data) {
          console.log('[FETCH] Font sizes from database:')
          data.forEach(slide => {
            console.log('[FETCH]   Slide', slide.id, '→ font_size:', slide.font_size, '(type:', typeof slide.font_size + ')')
          })
        }
        
        setSlides(data || [])
      } catch (err: any) {
        console.error('Error loading slides:', err)
      } finally {
        setSlidesLoading(false)
      }
    }

    fetchSlides()
  }, [selectedSong])

  const handleSongSelect = (song: Song | null) => {
    setSelectedSong(song)
  }

  const handleSongSaved = (song: Song, savedSlides: SongSlide[], isNew: boolean) => {
    setSongs((previousSongs) =>
      isNew ? [song, ...previousSongs] : previousSongs.map((songItem) => (songItem.id === song.id ? song : songItem))
    )
    if (selectedSong?.id === song.id) {
      setSelectedSong(song)
      setSlides(savedSlides)
    }
  }

  const handleSongDeleted = (songId: string) => {
    setSongs((previousSongs) => previousSongs.filter((songItem) => songItem.id !== songId))
    if (selectedSong?.id === songId) {
      setSelectedSong(null)
    }
  }

  const handleVerseAdd = (slide: SongSlide) => {
    setSlides((previousSlides) => [...previousSlides, slide].sort((a, b) => a.position - b.position))
  }

  // Show loading skeleton while workspace is loading
  if (pageLoading && !activeWorkspaceId) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="inline-block p-3 mb-4">
            <div className="w-12 h-12 border-4 border-[#7C6FD8] border-t-transparent rounded-full animate-spin" />
          </div>
          <p className="text-gray-400 mb-1">Preparando workspace...</p>
          <p className="text-sm text-gray-500">Esto puede tomar unos segundos</p>
        </div>
      </div>
    )
  }

  // No workspace found after loading
  if (!activeWorkspaceId) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center max-w-md">
          <div className="inline-block p-3 bg-red-900/20 border border-red-800 rounded-full mb-4">
            <svg className="w-8 h-8 text-red-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
            </svg>
          </div>
          <p className="text-gray-300 mb-2 font-medium text-lg">No se pudo cargar el workspace</p>
          <p className="text-sm text-gray-400 mb-4">
            Estamos trabajando en preparar tu espacio. Por favor intenta recargar la página.
          </p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="inline-block bg-[#7C6FD8] hover:bg-[#6C5FC8] text-white font-medium py-2 px-6 rounded transition-colors"
            >
              Recargar
            </button>
            <button
              onClick={() => router.push('/auth/login')}
              className="inline-block bg-[#333] hover:bg-[#444] text-white font-medium py-2 px-6 rounded transition-colors"
            >
              Volver a Login
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Escena / Canciones → consola nueva "Lumen" (barra superior y pestañas propias).
  // Biblia / Multimedia siguen con el layout anterior hasta portarlas al diseño.
  if (activeTab === 'escena' || activeTab === 'canciones') {
    return (
      <EscenaConsole
        songs={songs}
        slides={slides}
        slidesLoading={slidesLoading}
        selectedSong={selectedSong}
        onSelectSong={handleSongSelect}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onSongSaved={handleSongSaved}
        onSongDeleted={handleSongDeleted}
      />
    )
  }

  return (
    <>
      {/* This component is wrapped by layout-app through app/operator/layout.tsx */}
      <div className="flex flex-col h-full p-4">
        {/* Tab Navigation */}
        <div className="flex border-b border-[#333] mb-4">
          <button
            onClick={() => setActiveTab('escena')}
            className="px-6 py-3 text-sm font-medium border-b-2 transition-colors border-transparent text-gray-400 hover:text-gray-300"
          >
            Escena
          </button>
          <button
            onClick={() => setActiveTab('canciones')}
            className="px-6 py-3 text-sm font-medium border-b-2 transition-colors border-transparent text-gray-400 hover:text-gray-300"
          >
            Canciones
          </button>
          <button
            onClick={() => setActiveTab('bible')}
            className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'bible'
                ? 'border-[#7C6FD8] text-[#7C6FD8]'
                : 'border-transparent text-gray-400 hover:text-gray-300'
            }`}
          >
            Biblias
          </button>
          <button
            onClick={() => setActiveTab('multimedia')}
            className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'multimedia'
                ? 'border-[#7C6FD8] text-[#7C6FD8]'
                : 'border-transparent text-gray-400 hover:text-gray-300'
            }`}
          >
            Multimedia
          </button>
        </div>

        {/* Main 3-Column Layout */}
        <div className="flex-1 flex gap-4 overflow-hidden">
          {activeTab === 'multimedia' ? (
          <>
            <MultimediaPanel workspaceId={activeWorkspaceId} />
            <div className="w-96 bg-[#1a1a1a] rounded-lg border border-[#333] overflow-hidden flex flex-col">
              <LiveOutputPanel song={selectedSong} slides={slides} />
            </div>
          </>
        ) : (
            <>
              {/* Bible Tab: BibleBrowser expands to 2 panels */}
              <BibleBrowser
                onVerseAdd={handleVerseAdd}
              />

              {/* Column C: Live Output Panel */}
              <div className="w-96 bg-[#1a1a1a] rounded-lg border border-[#333] overflow-hidden flex flex-col">
                <LiveOutputPanel song={selectedSong} slides={slides} />
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
