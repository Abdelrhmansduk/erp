-- ==============================================================================
-- Migration: FCM Push Notification Tokens, ERP Notifications & Google OAuth Sync
-- Date: 2026-09-27
-- Description:
-- 1. Creates `user_push_tokens` to store FCM device tokens from Flutter Android & Web.
-- 2. Creates `erp_notifications` to log and dispatch in-app and push alerts.
-- 3. Automatic user synchronization trigger for Google OAuth logins with Supabase.
-- ==============================================================================

-- 1. FCM Device Tokens Table
CREATE TABLE IF NOT EXISTS public.user_push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    fcm_token TEXT NOT NULL UNIQUE,
    device_type TEXT NOT NULL DEFAULT 'android' CHECK (device_type IN ('android', 'web', 'ios')),
    device_name TEXT,
    app_version TEXT,
    is_active BOOLEAN DEFAULT true,
    last_seen_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Index for speedy lookup by user
CREATE INDEX IF NOT EXISTS idx_user_push_tokens_user_id ON public.user_push_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_user_push_tokens_fcm_token ON public.user_push_tokens(fcm_token);

-- Enable RLS
ALTER TABLE public.user_push_tokens ENABLE ROW LEVEL SECURITY;

-- Allow read & write for tokens
CREATE POLICY "Allow public insert and update tokens" 
ON public.user_push_tokens FOR ALL 
USING (true) 
WITH CHECK (true);

-- 2. ERP Notifications Table
CREATE TABLE IF NOT EXISTS public.erp_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT, -- NULL means broadcast to all users
    company_id TEXT DEFAULT 'ALL',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'general' CHECK (type IN ('general', 'contract', 'visa', 'finance', 'shelter', 'system', 'ats')),
    priority TEXT DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    data JSONB DEFAULT '{}'::jsonb,
    is_read BOOLEAN DEFAULT false,
    fcm_sent BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Indexes for notifications
CREATE INDEX IF NOT EXISTS idx_erp_notifications_user_id ON public.erp_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_created ON public.erp_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_read ON public.erp_notifications(is_read);

-- Enable RLS
ALTER TABLE public.erp_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow full access to erp_notifications"
ON public.erp_notifications FOR ALL
USING (true)
WITH CHECK (true);

-- 3. Automatic Trigger for Google OAuth users to system_users
CREATE OR REPLACE FUNCTION public.handle_oauth_user_sync()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.system_users (
        id,
        username,
        full_name,
        email,
        role,
        branch,
        status,
        created_at
    )
    VALUES (
        NEW.id::text,
        COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', 'مستخدم قوقل المعتمد'),
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'role', 'مسؤول نظام'),
        'الفرع الرئيسي',
        'نشط',
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        status = 'نشط';
    RETURN NEW;
EXCEPTION WHEN OTHERS THEN
    -- Prevent OAuth failure if system_users schema differs
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Bind trigger to auth.users if available
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
        DROP TRIGGER IF EXISTS on_auth_user_created_sync_system_users ON auth.users;
        CREATE TRIGGER on_auth_user_created_sync_system_users
            AFTER INSERT ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.handle_oauth_user_sync();
    END IF;
END $$;
