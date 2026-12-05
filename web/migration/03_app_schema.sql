-- ============================================================================
-- Lumen · Esquema de app sobre PostgreSQL plano (Dokploy) — sin Supabase
-- Archivo 3/3: workspaces, membresías, settings, media, perfiles y AUTH propio.
--
-- Requiere 01_schema.sql aplicado (enum slide_type + set_updated_at()).
-- Columnas copiadas del esquema original de Supabase (information_schema, 2026-09-26).
-- Reemplaza:
--   * auth.users / auth.sessions de Supabase  -> app_users / app_sessions
--   * RLS por workspace_members               -> control de acceso en /api/db (servidor)
-- Idempotente: se puede correr más de una vez.
-- ============================================================================

BEGIN;

-- 1) Enums ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('admin', 'operator');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'theme_mode') THEN
    CREATE TYPE public.theme_mode AS ENUM ('system', 'dark', 'light');
  END IF;
END $$;

-- La app crea diapositivas de Biblia con type = 'bible_verse' (lib/bible-slides.ts).
ALTER TYPE public.slide_type ADD VALUE IF NOT EXISTS 'bible_verse';

-- 2) Auth propio ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  user_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS app_users_email_key ON public.app_users (lower(email));

-- token_hash = sha256 del token de la cookie; el token en claro nunca se guarda.
CREATE TABLE IF NOT EXISTS public.app_sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_sessions_user_id_idx ON public.app_sessions (user_id);

-- 3) Perfiles ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id         uuid PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE,
  email      text,
  full_name  text,
  role       public.user_role NOT NULL DEFAULT 'operator',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Usada por /settings (display_name editable por el usuario).
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id      uuid PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE,
  display_name text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- 4) Workspaces ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspaces (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  slug       text UNIQUE,
  owner_id   uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  role         public.user_role NOT NULL DEFAULT 'operator',
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user_id_idx ON public.workspace_members (user_id);

CREATE TABLE IF NOT EXISTS public.workspace_settings (
  workspace_id        uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  language            text NOT NULL DEFAULT 'es',
  theme               public.theme_mode NOT NULL DEFAULT 'dark',
  logo_url            text,
  background_url      text,
  announcement_url    text,
  stage_show_time     boolean DEFAULT true,
  stage_show_message  boolean DEFAULT true,
  stage_element_order jsonb,
  bible_font_size     integer,
  transition_type     text NOT NULL DEFAULT 'fade',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_media (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  uploaded_by  uuid NOT NULL,
  name         text NOT NULL,
  file_path    text NOT NULL,
  file_type    text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint,
  created_at   timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_media_workspace_id_idx ON public.workspace_media (workspace_id);

-- 5) Cada workspace nuevo nace con su fila de settings ---------------------------
CREATE OR REPLACE FUNCTION public.create_workspace_settings()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
begin
  insert into public.workspace_settings (workspace_id) values (new.id)
  on conflict (workspace_id) do nothing;
  return new;
end;
$function$;

DROP TRIGGER IF EXISTS trg_workspaces_settings ON public.workspaces;
CREATE TRIGGER trg_workspaces_settings
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.create_workspace_settings();

-- 6) updated_at ----------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_app_users_updated_at ON public.app_users;
CREATE TRIGGER trg_app_users_updated_at BEFORE UPDATE ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_workspaces_updated_at ON public.workspaces;
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_workspace_settings_updated_at ON public.workspace_settings;
CREATE TRIGGER trg_workspace_settings_updated_at BEFORE UPDATE ON public.workspace_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMIT;
