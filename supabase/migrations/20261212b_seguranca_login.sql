-- ============================================================================
-- SEGURANÇA: login de verdade (Supabase Auth) e banco fechado por usuário
--
-- Antes: todas as tabelas tinham a regra "Acesso total" (qualquer pessoa com a
-- chave pública lia e alterava tudo).
-- Depois:
--   * sem login, nada é acessível;
--   * aluno lê o catálogo (simulados, loja, metas) e só mexe no que é dele;
--   * só o admin cria/edita simulados, gabaritos, loja, metas e saldos alheios;
--   * ninguém (além do admin) muda o próprio papel para admin;
--   * as funções do banco (RPC) só aceitam o próprio usuário.
-- Pode ser executado mais de uma vez sem problema.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Funções de apoio usadas nas regras
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.meu_perfil_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.sou_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles WHERE user_id = auth.uid() AND role = 'admin'
    )
$$;

-- Coluna usada no ranking do painel (a falta dela gerava erro 400)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- ----------------------------------------------------------------------------
-- 2. Remove todas as regras antigas das tabelas do sistema
-- ----------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT policyname, tablename FROM pg_policies
        WHERE schemaname = 'public' AND tablename IN (
            'profiles', 'simulados', 'questoes', 'simulado_conteudos', 'progresso_conteudo',
            'tentativas_simulado', 'respostas_tentativa', 'recompensas', 'resgates',
            'historico_importacoes_pdf', 'system_settings', 'level_rewards',
            'student_level_rewards', 'historico_moedas', 'metas_mensais', 'logs_erros_cliente'
        )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Perfis
-- ----------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- Todos os membros veem os perfis (ranking); só o próprio ou o admin altera
CREATE POLICY "perfis leitura membros" ON profiles
    FOR SELECT TO authenticated USING (public.meu_perfil_id() IS NOT NULL);
CREATE POLICY "perfis altera proprio ou admin" ON profiles
    FOR UPDATE TO authenticated
    USING (id = public.meu_perfil_id() OR public.sou_admin())
    WITH CHECK (id = public.meu_perfil_id() OR public.sou_admin());
CREATE POLICY "perfis cria admin" ON profiles
    FOR INSERT TO authenticated WITH CHECK (public.sou_admin());
CREATE POLICY "perfis exclui admin" ON profiles
    FOR DELETE TO authenticated USING (public.sou_admin());

-- Aluno não pode trocar o próprio papel, login ou e-mail
CREATE OR REPLACE FUNCTION public.proteger_campos_perfil()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- auth.uid() nulo = painel do Supabase ou Edge Function com chave de serviço
    IF auth.uid() IS NULL OR public.sou_admin() THEN
        RETURN NEW;
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'Você não pode alterar estes dados do perfil' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_campos_perfil ON profiles;
CREATE TRIGGER trg_proteger_campos_perfil
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION public.proteger_campos_perfil();

-- ----------------------------------------------------------------------------
-- 4. Catálogo: membros leem, só o admin altera
-- ----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'simulados', 'questoes', 'simulado_conteudos', 'recompensas',
        'level_rewards', 'metas_mensais', 'system_settings'
    ]
    LOOP
        IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY "catalogo leitura membros" ON public.%I FOR SELECT TO authenticated USING (public.meu_perfil_id() IS NOT NULL)', t);
        EXECUTE format(
            'CREATE POLICY "catalogo gerencia admin" ON public.%I FOR ALL TO authenticated USING (public.sou_admin()) WITH CHECK (public.sou_admin())', t);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Dados de cada aluno (coluna usuario_id): o dono e o admin
-- ----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'progresso_conteudo', 'tentativas_simulado', 'respostas_tentativa', 'resgates',
        'student_level_rewards', 'historico_moedas', 'logs_erros_cliente', 'historico_importacoes_pdf'
    ]
    LOOP
        IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

        -- Leitura: o dono e o admin (tentativas: todos os membros, para o ranking)
        IF t = 'tentativas_simulado' THEN
            EXECUTE format(
                'CREATE POLICY "dono leitura" ON public.%I FOR SELECT TO authenticated USING (public.meu_perfil_id() IS NOT NULL)', t);
        ELSE
            EXECUTE format(
                'CREATE POLICY "dono leitura" ON public.%I FOR SELECT TO authenticated USING (usuario_id = public.meu_perfil_id() OR public.sou_admin())', t);
        END IF;

        -- Criação: só em nome de si mesmo (logs de erro também sem usuário)
        IF t = 'logs_erros_cliente' THEN
            EXECUTE format(
                'CREATE POLICY "dono cria" ON public.%I FOR INSERT TO authenticated WITH CHECK (usuario_id IS NULL OR usuario_id = public.meu_perfil_id() OR public.sou_admin())', t);
        ELSE
            EXECUTE format(
                'CREATE POLICY "dono cria" ON public.%I FOR INSERT TO authenticated WITH CHECK (usuario_id = public.meu_perfil_id() OR public.sou_admin())', t);
        END IF;

        -- Alteração: resgates e histórico de moedas só o admin; o resto, o dono também
        IF t IN ('resgates', 'historico_moedas') THEN
            EXECUTE format(
                'CREATE POLICY "admin altera" ON public.%I FOR UPDATE TO authenticated USING (public.sou_admin()) WITH CHECK (public.sou_admin())', t);
        ELSE
            EXECUTE format(
                'CREATE POLICY "dono altera" ON public.%I FOR UPDATE TO authenticated USING (usuario_id = public.meu_perfil_id() OR public.sou_admin()) WITH CHECK (usuario_id = public.meu_perfil_id() OR public.sou_admin())', t);
        END IF;

        EXECUTE format(
            'CREATE POLICY "admin exclui" ON public.%I FOR DELETE TO authenticated USING (public.sou_admin())', t);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Funções RPC existentes: só aceitam o próprio usuário (ou o admin)
--    Insere uma verificação no começo de cada função, sem mudar o resto.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    r record;
    def text;
    novo text;
    guarda text;
BEGIN
    FOR r IN
        SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN (
            'get_daily_attempt_count', 'start_exam_attempt', 'heartbeat_attempt',
            'abandon_attempt', 'process_exam_rewards', 'finalizar_simulado_seguro'
        )
    LOOP
        def := pg_get_functiondef(r.oid);
        CONTINUE WHEN position('-- guarda-acesso' IN def) > 0;

        IF r.args LIKE '%p_user_id %' THEN
            guarda := E'\n    -- guarda-acesso\n'
                || E'    IF p_user_id IS DISTINCT FROM public.meu_perfil_id() AND NOT public.sou_admin() THEN\n'
                || E'        RAISE EXCEPTION ''Acesso negado'' USING ERRCODE = ''42501'';\n'
                || E'    END IF;\n';
        ELSIF r.args LIKE '%p_attempt_id %' THEN
            guarda := E'\n    -- guarda-acesso\n'
                || E'    IF NOT public.sou_admin() AND NOT EXISTS (\n'
                || E'        SELECT 1 FROM public.tentativas_simulado t\n'
                || E'        WHERE t.id = p_attempt_id AND t.usuario_id = public.meu_perfil_id()\n'
                || E'    ) THEN\n'
                || E'        RAISE EXCEPTION ''Acesso negado'' USING ERRCODE = ''42501'';\n'
                || E'    END IF;\n';
        ELSE
            RAISE EXCEPTION 'Função % sem p_user_id/p_attempt_id: revise manualmente', r.proname;
        END IF;

        -- Primeiro BEGIN em linha própria = início do corpo da função
        -- (\r: algumas funções foram salvas com quebra de linha do Windows)
        novo := regexp_replace(def, E'\\nBEGIN[ \\t\\r]*\\n', E'\nBEGIN' || guarda);
        IF novo = def THEN
            RAISE EXCEPTION 'Não achei o BEGIN da função %', r.proname;
        END IF;
        EXECUTE novo;
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Resgate na loja feito inteiro no banco (antes o navegador do aluno
--    descontava as próprias moedas e baixava o estoque da loja)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resgatar_recompensa(p_recompensa_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_perfil profiles%ROWTYPE;
    v_rec recompensas%ROWTYPE;
    v_resgate_id uuid;
BEGIN
    SELECT * INTO v_perfil FROM profiles WHERE user_id = auth.uid() FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_rec FROM recompensas WHERE id = p_recompensa_id AND ativo FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Recompensa indisponível';
    END IF;
    IF v_rec.estoque <= 0 THEN
        RAISE EXCEPTION 'Recompensa sem estoque';
    END IF;
    IF v_perfil.moedas < v_rec.custo_moedas THEN
        RAISE EXCEPTION 'Moedas insuficientes';
    END IF;

    UPDATE profiles
       SET moedas = moedas - v_rec.custo_moedas, atualizado_em = NOW()
     WHERE id = v_perfil.id;

    UPDATE recompensas SET estoque = estoque - 1 WHERE id = v_rec.id;

    INSERT INTO resgates (usuario_id, usuario_nome, recompensa_id, recompensa_titulo,
                          recompensa_imagem, custo_moedas, status)
    VALUES (v_perfil.id, v_perfil.nome, v_rec.id, v_rec.titulo,
            v_rec.imagem_url, v_rec.custo_moedas, 'pending')
    RETURNING id INTO v_resgate_id;

    INSERT INTO historico_moedas (usuario_id, quantidade, tipo, motivo, executado_por)
    VALUES (v_perfil.id, -v_rec.custo_moedas, 'resgate', 'Resgate na loja: ' || v_rec.titulo, 'sistema');

    RETURN jsonb_build_object('ok', true, 'resgate_id', v_resgate_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.resgatar_recompensa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resgatar_recompensa(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. PDFs das provas: todos leem pelo link, só o admin envia ou apaga
--    (a limpeza automática usa a chave de serviço e não é afetada)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "provas envio" ON storage.objects;
CREATE POLICY "provas envio" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'provas' AND public.sou_admin());

DROP POLICY IF EXISTS "provas exclusao" ON storage.objects;
CREATE POLICY "provas exclusao" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'provas' AND public.sou_admin());
