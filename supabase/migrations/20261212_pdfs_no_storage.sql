-- ============================================================================
-- PDFs das provas no Supabase Storage, apagados 3 dias após o envio
-- Pode ser executado mais de uma vez sem problema.
-- ============================================================================

-- 1. Colunas novas: onde o arquivo está no Storage e quando expira
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS pdf_path TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS pdf_expira_em TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_simulados_pdf_expira_em
    ON simulados(pdf_expira_em) WHERE pdf_path IS NOT NULL;

-- 2. Bucket "provas": público para leitura, só PDF, até 50 MB por arquivo
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('provas', 'provas', true, 52428800, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
    SET public = EXCLUDED.public,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Regras de acesso ao bucket.
--    O sistema ainda não usa o login do Supabase (todos acessam com a chave
--    pública), então as regras seguem o mesmo padrão das tabelas.
DROP POLICY IF EXISTS "provas leitura" ON storage.objects;
CREATE POLICY "provas leitura" ON storage.objects
    FOR SELECT USING (bucket_id = 'provas');

DROP POLICY IF EXISTS "provas envio" ON storage.objects;
CREATE POLICY "provas envio" ON storage.objects
    FOR INSERT WITH CHECK (bucket_id = 'provas');

DROP POLICY IF EXISTS "provas exclusao" ON storage.objects;
CREATE POLICY "provas exclusao" ON storage.objects
    FOR DELETE USING (bucket_id = 'provas');

-- 4. Limpeza automática: a cada hora chama a Edge Function
--    "limpar-pdfs-expirados", que apaga os PDFs vencidos do Storage.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'limpar-pdfs-expirados';

SELECT cron.schedule(
    'limpar-pdfs-expirados',
    '0 * * * *',
    $$
    SELECT net.http_post(
        url := 'https://ahzolglnyfwtawttsvxb.supabase.co/functions/v1/limpar-pdfs-expirados',
        headers := '{"Content-Type": "application/json"}'::jsonb,
        body := '{}'::jsonb
    );
    $$
);
