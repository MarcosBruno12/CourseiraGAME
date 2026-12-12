-- ============================================================================
-- VIRADA DO MÊS, OFENSIVA (DIAS SEGUIDOS) E EDIÇÃO DE GABARITO SEM PERDER DADOS
-- Datas no horário de Brasília.
-- ============================================================================

-- Dia de hoje e mês atual no horário de Brasília
CREATE OR REPLACE FUNCTION public.hoje_brasil()
RETURNS date
LANGUAGE sql STABLE
AS $$ SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE OR REPLACE FUNCTION public.mes_atual_brasil()
RETURNS text
LANGUAGE sql STABLE
AS $$ SELECT to_char(NOW() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') $$;

-- Último dia em que o aluno estudou (prova ou conteúdo), para a ofensiva
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ultimo_dia_estudo date;

-- O aluno também não pode mexer no último dia de estudo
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
       OR NEW.ofensiva IS DISTINCT FROM OLD.ofensiva
       OR NEW.ultimo_dia_estudo IS DISTINCT FROM OLD.ultimo_dia_estudo THEN
        RAISE EXCEPTION 'Você não pode alterar estes dados do perfil' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

-- Crédito de moedas/XP (provas e conteúdos), agora também:
--   * zera o XP do mês quando o mês virou;
--   * soma 1 dia na ofensiva se estudou ontem, recomeça em 1 se pulou dias.
CREATE OR REPLACE FUNCTION public._creditar_perfil(p_perfil uuid, p_moedas integer, p_xp integer)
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

    WHILE v_xp >= 50 * v_nivel * (v_nivel + 9) LOOP
        v_nivel := v_nivel + 1;
    END LOOP;

    UPDATE profiles SET nivel = GREATEST(COALESCE(nivel, 1), v_nivel) WHERE id = p_perfil;
END;
$$;
REVOKE EXECUTE ON FUNCTION public._creditar_perfil(uuid, integer, integer) FROM PUBLIC, anon, authenticated;

-- Virada diária (roda 00:05 de Brasília):
--   * mês novo: zera o XP do mês de todos;
--   * quem não estudou ontem nem hoje perde a ofensiva.
CREATE OR REPLACE FUNCTION public.virada_diaria()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hoje date := public.hoje_brasil();
    v_mes text := public.mes_atual_brasil();
    v_xp integer;
    v_of integer;
BEGIN
    UPDATE profiles SET xp_mensal = 0, mes_ciclo_xp = v_mes
     WHERE mes_ciclo_xp IS DISTINCT FROM v_mes;
    GET DIAGNOSTICS v_xp = ROW_COUNT;

    UPDATE profiles SET ofensiva = 0
     WHERE COALESCE(ofensiva, 0) <> 0
       AND (ultimo_dia_estudo IS NULL OR ultimo_dia_estudo < v_hoje - 1);
    GET DIAGNOSTICS v_of = ROW_COUNT;

    RETURN jsonb_build_object('mes', v_mes, 'xp_mensal_zerado', v_xp, 'ofensivas_zeradas', v_of);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.virada_diaria() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('virada-diaria', '5 3 * * *', $$SELECT public.virada_diaria()$$);

-- ----------------------------------------------------------------------------
-- Editar gabarito sem apagar as questões: atualiza a resposta certa de cada
-- questão no lugar, cria as que faltam e só remove as que sobraram. Assim as
-- respostas e relatórios dos alunos continuam ligados às mesmas questões.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.salvar_gabarito(p_simulado_id uuid, p_gabarito integer[], p_titulo text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_n integer := COALESCE(array_length(p_gabarito, 1), 0);
    i integer;
BEGIN
    IF NOT public.sou_admin() THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;

    FOR i IN 1..v_n LOOP
        UPDATE questoes
           SET resposta_correta = p_gabarito[i], deleted_at = NULL
         WHERE simulado_id = p_simulado_id AND numero_questao = i;
        IF NOT FOUND THEN
            INSERT INTO questoes (simulado_id, numero_questao, enunciado, opcoes, resposta_correta, peso)
            VALUES (p_simulado_id, i,
                    'Questão ' || i || ' do simulado ' || COALESCE(p_titulo, '') || '. Marque a alternativa correta conforme o caderno de prova em PDF.',
                    '["A","B","C","D","E"]'::jsonb, p_gabarito[i], 1.0);
        END IF;
    END LOOP;

    DELETE FROM questoes WHERE simulado_id = p_simulado_id AND numero_questao > v_n;

    UPDATE simulados SET total_questoes = v_n WHERE id = p_simulado_id;
    RETURN v_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.salvar_gabarito(uuid, integer[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_gabarito(uuid, integer[], text) TO authenticated;

-- Primeira virada agora (o XP do mês estava parado desde outubro)
SELECT public.virada_diaria();
