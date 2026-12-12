-- ============================================================================
-- AJUSTES NO XP E PRÊMIOS DO MÊS
--   * XP por questão certa (provas maiores valem mais XP);
--   * chute rápido (acerto em menos de 15 s) não dá XP na questão;
--   * bônus de tempo ideal (+25%) vale para moedas e XP;
--   * prova suspeita: 0 moedas e 0 XP (antes dava 20 XP);
--   * prova refeita depois de ver o gabarito: 0 moedas e 0 XP;
--   * prêmios do mês (meta batida e top 3 do ranking) pagos na virada.
-- Rodar UMA vez: o passo 1 converte o XP dos simulados existentes.
-- ============================================================================

-- 1. simulados.xp_recompensa passa a ser "XP por questão certa".
--    Converte o valor antigo (XP da prova inteira) dividindo pelo nº de questões.
UPDATE public.simulados s
   SET xp_recompensa = GREATEST(1, ROUND(COALESCE(s.xp_recompensa, 300)::numeric / GREATEST(1,
         COALESCE(NULLIF(s.total_questoes, 0),
                  (SELECT count(*) FROM public.questoes q WHERE q.simulado_id = s.id AND q.deleted_at IS NULL)))))::integer;
ALTER TABLE public.simulados ALTER COLUMN xp_recompensa SET DEFAULT 30;

-- 2. Marca de prova refeita
ALTER TABLE public.tentativas_simulado ADD COLUMN IF NOT EXISTS refeita boolean NOT NULL DEFAULT false;

-- 3. Crédito: p_atividade = false para prêmios (não conta como dia de estudo
--    nem entra no XP do mês)
DROP FUNCTION IF EXISTS public._creditar_perfil(uuid, integer, integer);
CREATE OR REPLACE FUNCTION public._creditar_perfil(p_perfil uuid, p_moedas integer, p_xp integer, p_atividade boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hoje date := public.hoje_brasil();
    v_mes text := public.mes_atual_brasil();
    v_xp integer;
    v_nivel integer := 1;
BEGIN
    PERFORM set_config('app.servidor', '1', true);

    IF p_atividade THEN
        UPDATE profiles SET
            moedas = COALESCE(moedas, 0) + COALESCE(p_moedas, 0),
            xp = COALESCE(xp, 0) + COALESCE(p_xp, 0),
            xp_mensal = CASE WHEN mes_ciclo_xp IS DISTINCT FROM v_mes THEN 0 ELSE COALESCE(xp_mensal, 0) END
                        + COALESCE(p_xp, 0),
            mes_ciclo_xp = v_mes,
            ofensiva = CASE
                WHEN ultimo_dia_estudo = v_hoje THEN GREATEST(COALESCE(ofensiva, 0), 1)
                WHEN ultimo_dia_estudo = v_hoje - 1 THEN COALESCE(ofensiva, 0) + 1
                ELSE 1
            END,
            ultimo_dia_estudo = v_hoje,
            atualizado_em = NOW()
         WHERE id = p_perfil
        RETURNING xp INTO v_xp;
    ELSE
        UPDATE profiles SET
            moedas = COALESCE(moedas, 0) + COALESCE(p_moedas, 0),
            xp = COALESCE(xp, 0) + COALESCE(p_xp, 0),
            atualizado_em = NOW()
         WHERE id = p_perfil
        RETURNING xp INTO v_xp;
    END IF;

    WHILE v_xp >= 50 * v_nivel * (v_nivel + 9) LOOP
        v_nivel := v_nivel + 1;
    END LOOP;

    UPDATE profiles SET nivel = GREATEST(COALESCE(nivel, 1), v_nivel) WHERE id = p_perfil;
END;
$$;
REVOKE EXECUTE ON FUNCTION public._creditar_perfil(uuid, integer, integer, boolean) FROM PUBLIC, anon, authenticated;

-- 4. Correção da prova com as regras novas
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
    v_xp_q integer;
    v_base numeric := 0;
    v_pen numeric := 0;
    v_bonus numeric := 0;
    v_xp_base numeric := 0;
    v_tempo_ideal boolean := false;
    v_suspeito boolean := false;
    v_refeita boolean := false;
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

    IF v_t.status = 'completed' THEN
        RETURN jsonb_build_object('success', true, 'already_completed', true,
            'acertos', v_t.acertos, 'moedas_ganhas', v_t.moedas_ganhas, 'xp_ganho', v_t.xp_ganho);
    END IF;
    IF v_t.status IS DISTINCT FROM 'in_progress' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Esta tentativa foi encerrada. Inicie o simulado novamente.');
    END IF;

    SELECT * INTO v_sim FROM simulados WHERE id = v_t.simulado_id;
    v_pool_m := COALESCE(v_sim.moedas_recompensa, 100);
    v_xp_q := COALESCE(v_sim.xp_recompensa, 30);

    -- Já terminou este simulado antes (e viu o gabarito): prova refeita
    v_refeita := EXISTS (
        SELECT 1 FROM tentativas_simulado
         WHERE usuario_id = p_user_id AND simulado_id = v_t.simulado_id
           AND status = 'completed' AND id <> p_attempt_id);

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

    -- Moedas: fração da recompensa por acerto, -60% por chute rápido
    v_base := ROUND((v_pool_m::numeric / v_total) * v_acertos);
    IF v_chutes > 0 THEN
        v_pen := ROUND(v_chutes * ((v_pool_m::numeric / v_total) * 0.60));
    END IF;
    -- XP: valor por questão certa; chute rápido não dá XP
    v_xp_base := v_xp_q * (v_acertos - v_chutes);

    -- Bônus de tempo ideal (+25% em moedas e XP)
    v_tempo_ideal := (v_acertos::numeric / v_total) >= 0.70 AND v_tempo_total >= v_total * 20;
    IF v_tempo_ideal THEN
        v_bonus := ROUND(v_base * 0.25);
    END IF;

    v_suspeito := (v_tempo_total < 120 AND v_acertos >= 5) OR COALESCE(p_trocas_de_aba, 0) >= 6;

    IF v_suspeito OR v_refeita THEN
        v_moedas := 0;
        v_xp := 0;
    ELSE
        v_moedas := GREATEST(0, ROUND(v_base + v_bonus - v_pen))::integer;
        v_xp := GREATEST(10, ROUND(v_xp_base * CASE WHEN v_tempo_ideal THEN 1.25 ELSE 1 END))::integer;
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
        refeita = v_refeita,
        moedas_ganhas = v_moedas,
        xp_ganho = v_xp,
        status = 'completed',
        reward_processed = true,
        logs_antifraude = COALESCE(p_logs_antifraude, '[]'::jsonb),
        concluido_em = NOW()
     WHERE id = p_attempt_id;

    -- Prova suspeita não conta como dia de estudo (ofensiva)
    PERFORM public._creditar_perfil(p_user_id, v_moedas, v_xp, NOT v_suspeito);

    IF v_moedas > 0 THEN
        BEGIN
            INSERT INTO historico_moedas (usuario_id, quantidade, tipo, motivo, executado_por)
            VALUES (p_user_id, v_moedas, 'ganho_simulado',
                    'Simulado: ' || COALESCE(v_sim.titulo, 'Prova') || ' (' || v_acertos || '/' || v_total || ' acertos)',
                    'sistema');
        EXCEPTION WHEN OTHERS THEN
            NULL; -- o histórico não pode impedir a correção
        END;
    END IF;

    RETURN jsonb_build_object('success', true,
        'acertos', v_acertos, 'total_questoes', v_total,
        'moedas_ganhas', v_moedas, 'xp_ganho', v_xp,
        'suspeita_fraude', v_suspeito, 'refeita', v_refeita);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.finalizar_simulado_seguro(uuid, uuid, jsonb, integer, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalizar_simulado_seguro(uuid, uuid, jsonb, integer, integer, jsonb) TO authenticated;

-- 5. Prêmios do mês
CREATE TABLE IF NOT EXISTS public.premios_mensais (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    mes_ano text NOT NULL,
    tipo text NOT NULL,            -- 'meta_mensal' | 'top3_ranking'
    posicao integer,
    moedas integer NOT NULL DEFAULT 0,
    xp integer NOT NULL DEFAULT 0,
    criado_em timestamptz NOT NULL DEFAULT NOW(),
    UNIQUE (usuario_id, mes_ano, tipo)
);
ALTER TABLE public.premios_mensais ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dono ou admin le" ON public.premios_mensais;
CREATE POLICY "dono ou admin le" ON public.premios_mensais FOR SELECT TO authenticated
    USING (usuario_id = public.meu_perfil_id() OR public.sou_admin());
REVOKE INSERT, UPDATE, DELETE ON public.premios_mensais FROM anon, authenticated;

-- Paga os prêmios de um mês já encerrado ('YYYY-MM'). Pode rodar várias
-- vezes: cada prêmio é pago uma vez só (UNIQUE acima).
CREATE OR REPLACE FUNCTION public.pagar_premios_mes(p_mes text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_meta_sim integer := 12;
    v_meta_moedas integer := 150;
    v_meta_xp integer := 0;
    v_m record;
    v_r record;
    v_n integer;
    v_pagos_meta integer := 0;
    v_pagos_top integer := 0;
    c_top_moedas constant integer := 200;
    c_top_xp constant integer := 500;
BEGIN
    IF p_mes >= public.mes_atual_brasil() THEN
        RAISE EXCEPTION 'O mês % ainda não terminou', p_mes;
    END IF;

    SELECT * INTO v_m FROM metas_mensais WHERE mes_ano <= p_mes ORDER BY mes_ano DESC LIMIT 1;
    IF FOUND THEN
        v_meta_sim := COALESCE(v_m.meta_simulados, 12);
        v_meta_moedas := COALESCE(v_m.recompensa_moedas, 150);
        v_meta_xp := COALESCE(v_m.recompensa_xp, 0);
    END IF;

    FOR v_r IN
        WITH tent AS (
            SELECT t.usuario_id, t.suspeita_fraude, t.trocas_de_aba, t.xp_ganho
              FROM tentativas_simulado t
              JOIN profiles p ON p.id = t.usuario_id
             WHERE t.status = 'completed'
               AND NOT t.refeita
               AND COALESCE(p.role, '') <> 'admin'
               AND to_char(t.concluido_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = p_mes
        ), agg AS (
            SELECT usuario_id,
                   count(*) FILTER (WHERE NOT COALESCE(suspeita_fraude, false) AND COALESCE(trocas_de_aba, 0) <= 2) AS integros,
                   count(*) AS total,
                   COALESCE(sum(xp_ganho), 0) AS xp_mes
              FROM tent GROUP BY usuario_id
        )
        SELECT usuario_id, integros,
               ROUND(integros * 100.0 / GREATEST(total, 1)) AS taxa,
               xp_mes,
               row_number() OVER (ORDER BY integros DESC, ROUND(integros * 100.0 / GREATEST(total, 1)) DESC, xp_mes DESC) AS posicao
          FROM agg
         WHERE integros >= 1
    LOOP
        -- Meta do mês batida
        IF v_r.integros >= v_meta_sim THEN
            INSERT INTO premios_mensais (usuario_id, mes_ano, tipo, moedas, xp)
            VALUES (v_r.usuario_id, p_mes, 'meta_mensal', v_meta_moedas, v_meta_xp)
            ON CONFLICT DO NOTHING;
            GET DIAGNOSTICS v_n = ROW_COUNT;
            IF v_n > 0 THEN
                PERFORM public._creditar_perfil(v_r.usuario_id, v_meta_moedas, v_meta_xp, false);
                IF v_meta_moedas > 0 THEN
                    INSERT INTO historico_moedas (usuario_id, quantidade, tipo, motivo, executado_por)
                    VALUES (v_r.usuario_id, v_meta_moedas, 'meta_mensal', 'Meta do mês ' || p_mes || ' batida', 'sistema');
                END IF;
                v_pagos_meta := v_pagos_meta + 1;
            END IF;
        END IF;

        -- Top 3 do ranking
        IF v_r.posicao <= 3 THEN
            INSERT INTO premios_mensais (usuario_id, mes_ano, tipo, posicao, moedas, xp)
            VALUES (v_r.usuario_id, p_mes, 'top3_ranking', v_r.posicao, c_top_moedas, c_top_xp)
            ON CONFLICT DO NOTHING;
            GET DIAGNOSTICS v_n = ROW_COUNT;
            IF v_n > 0 THEN
                PERFORM public._creditar_perfil(v_r.usuario_id, c_top_moedas, c_top_xp, false);
                INSERT INTO historico_moedas (usuario_id, quantidade, tipo, motivo, executado_por)
                VALUES (v_r.usuario_id, c_top_moedas, 'premio_ranking',
                        'Top 3 do ranking de ' || p_mes || ' (' || v_r.posicao || 'º lugar)', 'sistema');
                v_pagos_top := v_pagos_top + 1;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('mes', p_mes, 'premios_meta', v_pagos_meta, 'premios_top3', v_pagos_top);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.pagar_premios_mes(text) FROM PUBLIC, anon, authenticated;

-- 6. Virada diária: paga os prêmios do mês anterior antes de zerar o XP do mês
CREATE OR REPLACE FUNCTION public.virada_diaria()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hoje date := public.hoje_brasil();
    v_mes text := public.mes_atual_brasil();
    v_premios jsonb;
    v_xp integer;
    v_of integer;
BEGIN
    v_premios := public.pagar_premios_mes(to_char(v_hoje - interval '1 month', 'YYYY-MM'));

    UPDATE profiles SET xp_mensal = 0, mes_ciclo_xp = v_mes
     WHERE mes_ciclo_xp IS DISTINCT FROM v_mes;
    GET DIAGNOSTICS v_xp = ROW_COUNT;

    UPDATE profiles SET ofensiva = 0
     WHERE COALESCE(ofensiva, 0) <> 0
       AND (ultimo_dia_estudo IS NULL OR ultimo_dia_estudo < v_hoje - 1);
    GET DIAGNOSTICS v_of = ROW_COUNT;

    RETURN jsonb_build_object('mes', v_mes, 'premios', v_premios,
                              'xp_mensal_zerado', v_xp, 'ofensivas_zeradas', v_of);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.virada_diaria() FROM PUBLIC, anon, authenticated;
