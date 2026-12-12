-- ============================================================================
-- PROTEÇÃO DE MOEDAS, XP, TENTATIVAS E GABARITO
-- Tudo que vale moeda ou XP passa a ser calculado e gravado só pelo banco.
-- O navegador do aluno não consegue mais:
--   * mudar o próprio saldo, XP, nível ou ofensiva;
--   * criar tentativas à vontade ou editar a nota de uma tentativa;
--   * mandar só as respostas certas para ganhar o prêmio inteiro;
--   * ler o gabarito antes de terminar a prova;
--   * criar resgates ou histórico de moedas sem pagar.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Perfil: campos de jogo só mudam pelo admin ou por funções do banco.
--    As funções do banco ligam a marca "app.servidor" só durante a operação.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.proteger_campos_perfil()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL
       OR public.sou_admin()
       OR current_setting('app.servidor', true) = '1' THEN
        RETURN NEW;
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.moedas IS DISTINCT FROM OLD.moedas
       OR NEW.moedas_reservadas IS DISTINCT FROM OLD.moedas_reservadas
       OR NEW.xp IS DISTINCT FROM OLD.xp
       OR NEW.xp_mensal IS DISTINCT FROM OLD.xp_mensal
       OR NEW.mes_ciclo_xp IS DISTINCT FROM OLD.mes_ciclo_xp
       OR NEW.nivel IS DISTINCT FROM OLD.nivel
       OR NEW.ofensiva IS DISTINCT FROM OLD.ofensiva THEN
        RAISE EXCEPTION 'Você não pode alterar estes dados do perfil' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

-- Credita moedas e XP e recalcula o nível. Uso interno das funções do banco.
-- Nível N+1 exige 50 * N * (N + 9) de XP acumulado (mesma regra do jogo).
CREATE OR REPLACE FUNCTION public._creditar_perfil(p_perfil uuid, p_moedas integer, p_xp integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_xp integer;
    v_nivel integer := 1;
BEGIN
    PERFORM set_config('app.servidor', '1', true);

    UPDATE profiles
       SET moedas = COALESCE(moedas, 0) + COALESCE(p_moedas, 0),
           xp = COALESCE(xp, 0) + COALESCE(p_xp, 0),
           xp_mensal = COALESCE(xp_mensal, 0) + COALESCE(p_xp, 0),
           atualizado_em = NOW()
     WHERE id = p_perfil
    RETURNING xp INTO v_xp;

    WHILE v_xp >= 50 * v_nivel * (v_nivel + 9) LOOP
        v_nivel := v_nivel + 1;
    END LOOP;

    UPDATE profiles SET nivel = GREATEST(COALESCE(nivel, 1), v_nivel) WHERE id = p_perfil;
END;
$$;
REVOKE EXECUTE ON FUNCTION public._creditar_perfil(uuid, integer, integer) FROM PUBLIC, anon, authenticated;

-- O resgate na loja desconta moedas: precisa da marca do servidor.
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

    PERFORM set_config('app.servidor', '1', true);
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
-- 2. Início da prova feito pelo banco: aplica a regra de 1 tentativa
--    (ou a liberação do admin) e encerra tentativas antigas não terminadas.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.iniciar_simulado(p_simulado_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_perfil uuid := public.meu_perfil_id();
    v_id uuid;
    v_total integer;
BEGIN
    IF v_perfil IS NULL THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM simulados WHERE id = p_simulado_id AND deleted_at IS NULL) THEN
        RAISE EXCEPTION 'Simulado não encontrado';
    END IF;

    -- Evita duas tentativas criadas ao mesmo tempo (clique duplo)
    PERFORM pg_advisory_xact_lock(hashtext(v_perfil::text || p_simulado_id::text));

    IF EXISTS (SELECT 1 FROM tentativas_simulado
                WHERE usuario_id = v_perfil AND simulado_id = p_simulado_id AND status = 'completed') THEN
        -- Já fez: só pode de novo se o admin liberou (a liberação é usada agora)
        UPDATE tentativas_simulado SET permitir_refazer = false
         WHERE id = (SELECT id FROM tentativas_simulado
                      WHERE usuario_id = v_perfil AND simulado_id = p_simulado_id
                        AND status = 'completed' AND permitir_refazer
                      LIMIT 1)
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Você já realizou este simulado. Cada prova só pode ser realizada 1 vez (solicite ao professor/admin se precisar refazer).';
        END IF;
    END IF;

    UPDATE tentativas_simulado
       SET status = 'abandoned', abandoned_at = NOW()
     WHERE usuario_id = v_perfil AND simulado_id = p_simulado_id AND status = 'in_progress';

    SELECT count(*) INTO v_total FROM questoes WHERE simulado_id = p_simulado_id AND deleted_at IS NULL;

    INSERT INTO tentativas_simulado (usuario_id, simulado_id, status, total_questoes, started_at)
    VALUES (v_perfil, p_simulado_id, 'in_progress', v_total, NOW())
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.iniciar_simulado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iniciar_simulado(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Correção da prova: confere TODAS as questões do simulado (não só as que
--    o aluno mandou), conta cada questão uma vez e mede o tempo pelo relógio
--    do servidor. Mesmas regras de pontuação de antes.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalizar_simulado_seguro(
    p_attempt_id uuid,
    p_user_id uuid,
    p_respostas jsonb,
    p_tempo_total integer,              -- mantido por compatibilidade; o banco mede o tempo
    p_trocas_de_aba integer DEFAULT 0,
    p_logs_antifraude jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_t tentativas_simulado%ROWTYPE;
    v_sim simulados%ROWTYPE;
    v_q record;
    v_resp jsonb;
    v_alt integer;
    v_tempo integer;
    v_acertou boolean;
    v_chute boolean;
    v_total integer;
    v_acertos integer := 0;
    v_chutes integer := 0;
    v_tempo_total integer;
    v_pool_m integer;
    v_pool_x integer;
    v_base numeric := 0;
    v_pen numeric := 0;
    v_bonus numeric := 0;
    v_suspeito boolean := false;
    v_moedas integer;
    v_xp integer;
BEGIN
    IF p_user_id IS DISTINCT FROM public.meu_perfil_id() AND NOT public.sou_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_t FROM tentativas_simulado
     WHERE id = p_attempt_id AND usuario_id = p_user_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Tentativa nao encontrada ou nao pertence ao usuario');
    END IF;

    -- Já corrigida: devolve o resultado sem pagar de novo
    IF v_t.status = 'completed' THEN
        RETURN jsonb_build_object('success', true, 'already_completed', true,
            'acertos', v_t.acertos, 'moedas_ganhas', v_t.moedas_ganhas, 'xp_ganho', v_t.xp_ganho);
    END IF;
    IF v_t.status IS DISTINCT FROM 'in_progress' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Esta tentativa foi encerrada. Inicie o simulado novamente.');
    END IF;

    SELECT * INTO v_sim FROM simulados WHERE id = v_t.simulado_id;
    v_pool_m := COALESCE(v_sim.moedas_recompensa, 100);
    v_pool_x := COALESCE(v_sim.xp_recompensa, 300);

    SELECT count(*) INTO v_total FROM questoes WHERE simulado_id = v_t.simulado_id AND deleted_at IS NULL;
    IF v_total = 0 THEN v_total := 1; END IF;

    v_tempo_total := GREATEST(0, EXTRACT(EPOCH FROM (NOW() - COALESCE(v_t.started_at, NOW())))::integer);

    FOR v_q IN
        SELECT id, numero_questao, resposta_correta
          FROM questoes
         WHERE simulado_id = v_t.simulado_id AND deleted_at IS NULL
    LOOP
        v_resp := NULL;
        SELECT e.value INTO v_resp
          FROM jsonb_array_elements(COALESCE(p_respostas, '[]'::jsonb)) AS e(value)
         WHERE e.value->>'questao_id' = v_q.id::text
         LIMIT 1;
        IF v_resp IS NULL THEN
            CONTINUE;
        END IF;

        v_alt := NULLIF(COALESCE(v_resp->>'alternativa_selecionada', v_resp->>'alternativa_marcada'), '')::integer;
        v_tempo := GREATEST(0, COALESCE((v_resp->>'tempo_gasto_segundos')::integer, 0));
        v_acertou := v_alt IS NOT NULL AND v_alt = v_q.resposta_correta;
        v_chute := v_acertou AND v_tempo < 15;
        IF v_acertou THEN
            v_acertos := v_acertos + 1;
            IF v_chute THEN v_chutes := v_chutes + 1; END IF;
        END IF;

        INSERT INTO respostas_tentativa (tentativa_id, questao_id, usuario_id, numero_questao,
            alternativa_selecionada, correta, tempo_gasto_segundos, suspeita_chute_rapido, answered_at)
        VALUES (p_attempt_id, v_q.id, p_user_id, v_q.numero_questao,
            v_alt, v_acertou, v_tempo, v_chute, NOW())
        ON CONFLICT (tentativa_id, questao_id) DO UPDATE SET
            alternativa_selecionada = EXCLUDED.alternativa_selecionada,
            correta = EXCLUDED.correta,
            tempo_gasto_segundos = EXCLUDED.tempo_gasto_segundos,
            suspeita_chute_rapido = EXCLUDED.suspeita_chute_rapido,
            answered_at = NOW();
    END LOOP;

    -- Pontuação (mesmas regras de antes)
    v_base := ROUND((v_pool_m::numeric / v_total) * v_acertos);
    IF v_chutes > 0 THEN
        v_pen := ROUND(v_chutes * ((v_pool_m::numeric / v_total) * 0.60));
    END IF;
    IF (v_acertos::numeric / v_total) >= 0.70 AND v_tempo_total >= v_total * 20 THEN
        v_bonus := ROUND(v_base * 0.25);
    END IF;

    IF (v_tempo_total < 120 AND v_acertos >= 5) OR COALESCE(p_trocas_de_aba, 0) >= 6 THEN
        v_suspeito := true;
        v_moedas := 0;
        v_xp := 20;
    ELSE
        v_moedas := GREATEST(0, ROUND(v_base + v_bonus - v_pen))::integer;
        v_xp := GREATEST(10, ROUND((v_pool_x::numeric / v_total) * v_acertos))::integer;
    END IF;

    UPDATE tentativas_simulado SET
        acertos = v_acertos,
        total_questoes = v_total,
        tempo_gasto_segundos = v_tempo_total,
        pontuacao_base_total = v_base::integer,
        penalidade_tempo_rapido = v_pen::integer,
        bonus_tempo = v_bonus::integer,
        trocas_de_aba = COALESCE(p_trocas_de_aba, 0),
        suspeita_fraude = v_suspeito,
        moedas_ganhas = v_moedas,
        xp_ganho = v_xp,
        status = 'completed',
        reward_processed = true,
        logs_antifraude = COALESCE(p_logs_antifraude, '[]'::jsonb),
        concluido_em = NOW()
     WHERE id = p_attempt_id;

    PERFORM public._creditar_perfil(p_user_id, v_moedas, v_xp);

    BEGIN
        INSERT INTO historico_moedas (usuario_id, quantidade, tipo, motivo, executado_por)
        VALUES (p_user_id, v_moedas, 'ganho_simulado',
                'Simulado: ' || COALESCE(v_sim.titulo, 'Prova') || ' (' || v_acertos || '/' || v_total || ' acertos)',
                'sistema');
    EXCEPTION WHEN OTHERS THEN
        NULL; -- o histórico não pode impedir a correção
    END;

    RETURN jsonb_build_object('success', true,
        'acertos', v_acertos, 'total_questoes', v_total,
        'moedas_ganhas', v_moedas, 'xp_ganho', v_xp, 'suspeita_fraude', v_suspeito);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalizar_simulado_seguro(uuid, uuid, jsonb, integer, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_simulado_seguro(uuid, uuid, jsonb, integer, integer, jsonb) TO authenticated;

-- Funções antigas que aceitavam valores do navegador: não podem mais ser
-- chamadas pelo app (o jogo não usa nenhuma delas).
REVOKE EXECUTE ON FUNCTION public.process_exam_rewards(uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.start_exam_attempt(uuid, uuid, integer, boolean, integer, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Conteúdo de estudo concluído: recompensa paga uma vez, pelo banco
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.concluir_conteudo(p_conteudo_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_perfil uuid := public.meu_perfil_id();
    v_c simulado_conteudos%ROWTYPE;
    v_moedas integer;
    v_xp integer;
BEGIN
    IF v_perfil IS NULL THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_c FROM simulado_conteudos WHERE id = p_conteudo_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Conteúdo não encontrado';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(v_perfil::text || p_conteudo_id::text));

    IF EXISTS (SELECT 1 FROM progresso_conteudo
                WHERE usuario_id = v_perfil AND conteudo_id = p_conteudo_id
                  AND status = 'completed' AND recompensa_concedida) THEN
        RETURN jsonb_build_object('ok', true, 'ja_concluido', true);
    END IF;

    v_moedas := CASE WHEN v_c.recompensa_ativa THEN COALESCE(v_c.moedas_recompensa, 10) ELSE 0 END;
    v_xp := CASE WHEN v_c.recompensa_ativa THEN COALESCE(v_c.xp_recompensa, 20) ELSE 0 END;

    INSERT INTO progresso_conteudo (usuario_id, conteudo_id, simulado_id, status, completed_at,
                                    xp_recebido, moedas_recebidas, recompensa_concedida)
    VALUES (v_perfil, p_conteudo_id, v_c.simulado_id, 'completed', NOW(), v_xp, v_moedas, true)
    ON CONFLICT (usuario_id, conteudo_id) DO UPDATE SET
        status = 'completed', completed_at = NOW(),
        xp_recebido = EXCLUDED.xp_recebido, moedas_recebidas = EXCLUDED.moedas_recebidas,
        recompensa_concedida = true;

    IF v_moedas > 0 OR v_xp > 0 THEN
        PERFORM public._creditar_perfil(v_perfil, v_moedas, v_xp);
    END IF;

    RETURN jsonb_build_object('ok', true, 'moedas', v_moedas, 'xp', v_xp);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.concluir_conteudo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.concluir_conteudo(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Tabelas de pontuação: o aluno só lê o que é dele; quem grava são as
--    funções do banco (e o admin).
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['tentativas_simulado', 'respostas_tentativa', 'progresso_conteudo',
                             'resgates', 'student_level_rewards', 'historico_moedas']
    LOOP
        IF to_regclass('public.' || t) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format('DROP POLICY IF EXISTS "dono cria" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "dono altera" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "admin cria" ON public.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "admin altera" ON public.%I', t);
        EXECUTE format('CREATE POLICY "admin cria" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sou_admin())', t);
        EXECUTE format('CREATE POLICY "admin altera" ON public.%I FOR UPDATE TO authenticated USING (public.sou_admin()) WITH CHECK (public.sou_admin())', t);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Gabarito: o aluno lê as questões, mas não a resposta certa nem a
--    explicação. Depois de terminar a prova, recebe o gabarito pela função.
-- ----------------------------------------------------------------------------
REVOKE SELECT ON public.questoes FROM anon, authenticated;
GRANT SELECT (id, simulado_id, enunciado, imagem_url, imagem_posicao, opcoes, created_at,
              disciplina, assunto, subassunto, dificuldade, numero_questao, peso, deleted_at)
    ON public.questoes TO authenticated;

CREATE OR REPLACE FUNCTION public.gabarito_simulado(p_simulado_id uuid)
RETURNS TABLE (questao_id uuid, numero_questao integer, resposta_correta integer, explicacao text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.sou_admin() AND NOT EXISTS (
        SELECT 1 FROM tentativas_simulado t
         WHERE t.simulado_id = p_simulado_id
           AND t.usuario_id = public.meu_perfil_id()
           AND t.status = 'completed'
    ) THEN
        RAISE EXCEPTION 'O gabarito só fica disponível depois que você termina a prova.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
        SELECT q.id, q.numero_questao, q.resposta_correta, q.explicacao
          FROM questoes q
         WHERE q.simulado_id = p_simulado_id AND q.deleted_at IS NULL
         ORDER BY q.numero_questao;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.gabarito_simulado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gabarito_simulado(uuid) TO authenticated;

-- Questões completas (com gabarito) para o painel do admin
CREATE OR REPLACE FUNCTION public.questoes_admin(p_simulado_id uuid)
RETURNS SETOF public.questoes
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.sou_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT * FROM questoes
         WHERE simulado_id = p_simulado_id AND deleted_at IS NULL
         ORDER BY numero_questao;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.questoes_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.questoes_admin(uuid) TO authenticated;
