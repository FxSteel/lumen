-- ============================================================================
-- Lumen · Escenas (setlists con nombre de la consola nueva)
-- Archivo 4: scenes + scene_items. Requiere 01 y 03. Idempotente.
--
-- Una escena es la lista ordenada que el operador usa en una reunión.
-- Por ahora cada elemento es una canción (item_type = 'song'); la columna
-- item_type queda para sumar Biblia / multimedia sin migrar datos.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.scenes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scenes_name_not_blank CHECK (length(btrim(name)) > 0)
);
CREATE INDEX IF NOT EXISTS scenes_workspace_id_idx ON public.scenes (workspace_id);

CREATE TABLE IF NOT EXISTS public.scene_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scene_id   uuid NOT NULL REFERENCES public.scenes(id) ON DELETE CASCADE,
  position   integer NOT NULL,
  item_type  text NOT NULL DEFAULT 'song',
  -- Borrar una canción la saca de todas las escenas.
  song_id    uuid REFERENCES public.songs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scene_items_type_check CHECK (item_type IN ('song')),
  CONSTRAINT scene_items_song_required CHECK (item_type <> 'song' OR song_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS scene_items_scene_id_idx ON public.scene_items (scene_id, position);
CREATE INDEX IF NOT EXISTS scene_items_song_id_idx ON public.scene_items (song_id);

DROP TRIGGER IF EXISTS trg_scenes_updated_at ON public.scenes;
CREATE TRIGGER trg_scenes_updated_at BEFORE UPDATE ON public.scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMIT;
