-- ============================================================================
-- SCHEMA COMPLETO CONSOLIDADO (SUPABASE / POSTGRESQL)
-- Sistema Gamificado de Estudos para Concursos ("Concurseiro PRO")
-- Inclui: Tabelas, Índices, Seeds Iniciais, Funções RPC, Antifraude & RLS
-- Seguro e idempotente: pode ser executado tanto em banco novo quanto existente.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- 1. TABELAS PRINCIPAIS
-- ============================================================================

-- 1.1. Perfis de Usuário
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE,
    nome TEXT NOT NULL DEFAULT 'Concurseiro',
    email TEXT,
    role TEXT NOT NULL DEFAULT 'estudante',
    moedas INTEGER NOT NULL DEFAULT 100,
    moedas_reservadas INTEGER NOT NULL DEFAULT 0,
    xp INTEGER NOT NULL DEFAULT 0,
    xp_mensal INTEGER DEFAULT 0,
    mes_ciclo_xp TEXT DEFAULT '2026-10',
    nivel INTEGER NOT NULL DEFAULT 1,
    ofensiva INTEGER NOT NULL DEFAULT 1,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.2. Simulados
CREATE TABLE IF NOT EXISTS simulados (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo TEXT NOT NULL,
    materia TEXT NOT NULL,
    descricao TEXT,
    duracao_minutos INTEGER NOT NULL DEFAULT 180,
    has_time_limit BOOLEAN DEFAULT true,
    total_questoes INTEGER NOT NULL DEFAULT 0,
    dificuldade TEXT NOT NULL DEFAULT 'Médio',
    banca TEXT,
    orgao TEXT,
    ano INTEGER,
    hash_pdf TEXT,
    pdf_url TEXT,
    pdf_nome TEXT,
    moedas_recompensa INTEGER DEFAULT 100,
    xp_recompensa INTEGER DEFAULT 300,
    ativo BOOLEAN DEFAULT true,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.3. Questões (com suporte a Imagens, Metadados de Importação e Soft Delete)
CREATE TABLE IF NOT EXISTS questoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    simulado_id UUID NOT NULL REFERENCES simulados(id) ON DELETE CASCADE,
    numero_questao INTEGER,
    peso NUMERIC DEFAULT 1.0,
    enunciado TEXT NOT NULL,
    imagem_url TEXT,
    imagem_posicao TEXT DEFAULT 'abaixo_enunciado',
    opcoes JSONB NOT NULL,
    resposta_correta INTEGER NOT NULL,
    explicacao TEXT,
    disciplina TEXT,
    assunto TEXT,
    subassunto TEXT,
    dificuldade TEXT,
    texto_bruto_original TEXT,
    confianca_extracao INTEGER DEFAULT 100,
    flags_alerta JSONB DEFAULT '[]'::jsonb,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.4. Conteúdos Pré-Simulado (Resumo da Matéria e Seções)
CREATE TABLE IF NOT EXISTS simulado_conteudos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    simulado_id UUID NOT NULL REFERENCES simulados(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    descricao TEXT,
    tempo_estimado_minutos INTEGER DEFAULT 5,
    xp_recompensa INTEGER DEFAULT 20,
    moedas_recompensa INTEGER DEFAULT 10,
    obrigatorio BOOLEAN DEFAULT false,
    recompensa_ativa BOOLEAN DEFAULT true,
    status TEXT DEFAULT 'published', -- 'draft' | 'published'
    secoes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 1.5. Progresso e Conclusão de Leitura (1 Recompensa Única por Conteúdo)
CREATE TABLE IF NOT EXISTS progresso_conteudo (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    conteudo_id UUID NOT NULL REFERENCES simulado_conteudos(id) ON DELETE CASCADE,
    simulado_id UUID NOT NULL REFERENCES simulados(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'in_progress', -- 'in_progress' | 'completed'
    started_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    tempo_ativo_segundos INTEGER DEFAULT 0,
    xp_recebido INTEGER DEFAULT 0,
    moedas_recebidas INTEGER DEFAULT 0,
    recompensa_concedida BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_usuario_conteudo UNIQUE(usuario_id, conteudo_id)
);

-- 1.6. Tentativas de Simulado (com Timer Server-Side, Auditoria Antifraude e Idempotência)
CREATE TABLE IF NOT EXISTS tentativas_simulado (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    simulado_id UUID REFERENCES simulados(id) ON DELETE CASCADE,
    acertos INTEGER NOT NULL DEFAULT 0,
    total_questoes INTEGER NOT NULL DEFAULT 0,
    tempo_gasto_segundos INTEGER NOT NULL DEFAULT 0,
    pontuacao_base_total INTEGER NOT NULL DEFAULT 0,
    bonus_total INTEGER NOT NULL DEFAULT 0,
    pontuacao_total INTEGER NOT NULL DEFAULT 0,
    questoes_recuperadas INTEGER NOT NULL DEFAULT 0,
    moedas_ganhas INTEGER NOT NULL DEFAULT 0,
    xp_ganho INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'in_progress',
    started_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    last_heartbeat_at TIMESTAMPTZ DEFAULT NOW(),
    abandoned_at TIMESTAMPTZ,
    score_processed_at TIMESTAMPTZ,
    reward_processed BOOLEAN DEFAULT false,
    trocas_de_aba INTEGER DEFAULT 0,
    penalidade_tempo_rapido INTEGER DEFAULT 0,
    bonus_tempo INTEGER DEFAULT 0,
    suspeita_fraude BOOLEAN DEFAULT false,
    permitir_refazer BOOLEAN DEFAULT false,
    logs_antifraude JSONB DEFAULT '[]'::jsonb,
    concluido_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.7. Respostas Individuais da Tentativa
CREATE TABLE IF NOT EXISTS respostas_tentativa (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tentativa_id UUID NOT NULL REFERENCES tentativas_simulado(id) ON DELETE CASCADE,
    questao_id UUID NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
    usuario_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    numero_questao INTEGER,
    alternativa_selecionada INTEGER,
    correta BOOLEAN,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '5 minutes'),
    answered_at TIMESTAMPTZ,
    tempo_utilizado_segundos INTEGER DEFAULT 0,
    tempo_gasto_segundos INTEGER DEFAULT 0,
    suspeita_chute_rapido BOOLEAN DEFAULT false,
    pontuacao_base INTEGER DEFAULT 0,
    bonus_tempo INTEGER DEFAULT 0,
    pontuacao_total INTEGER DEFAULT 0,
    recovery_started_at TIMESTAMPTZ,
    recovery_expires_at TIMESTAMPTZ,
    recovery_answered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_tentativa_questao UNIQUE(tentativa_id, questao_id)
);

-- 1.8. Recompensas da Loja
CREATE TABLE IF NOT EXISTS recompensas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    titulo TEXT NOT NULL,
    descricao TEXT,
    categoria TEXT DEFAULT 'hardware',
    custo_moedas INTEGER NOT NULL DEFAULT 500,
    imagem_url TEXT,
    estoque INTEGER NOT NULL DEFAULT 10,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.9. Resgates de Recompensas
CREATE TABLE IF NOT EXISTS resgates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    usuario_nome TEXT NOT NULL DEFAULT 'Estudante',
    recompensa_id UUID REFERENCES recompensas(id) ON DELETE SET NULL,
    recompensa_titulo TEXT NOT NULL,
    recompensa_imagem TEXT,
    custo_moedas INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    motivo_recusa TEXT,
    processado_por TEXT,
    processado_em TIMESTAMPTZ,
    resgatado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.10. Histórico de Importações de PDF
CREATE TABLE IF NOT EXISTS historico_importacoes_pdf (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    nome_arquivo TEXT NOT NULL,
    total_paginas INTEGER DEFAULT 0,
    questoes_identificadas INTEGER DEFAULT 0,
    questoes_com_alerta INTEGER DEFAULT 0,
    questoes_erro INTEGER DEFAULT 0,
    tempo_segundos INTEGER DEFAULT 0,
    status TEXT DEFAULT 'sucesso', -- 'sucesso' | 'com_alertas' | 'erro'
    log_detalhado JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 1.11. Configurações Globais do Sistema
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 1.12. Prêmios Padrão por Nível
CREATE TABLE IF NOT EXISTS level_rewards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nivel INTEGER UNIQUE NOT NULL,
    titulo TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'moedas', -- 'moedas' | 'giftcard' | 'jogo' | 'custom'
    quantidade_moedas INTEGER DEFAULT 0,
    descricao TEXT,
    imagem_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 1.13. Prêmios Atribuídos por Aluno ao Subir de Nível
CREATE TABLE IF NOT EXISTS student_level_rewards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    nivel INTEGER NOT NULL,
    recompensa_id UUID REFERENCES level_rewards(id) ON DELETE SET NULL,
    titulo TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'custom',
    quantidade_moedas INTEGER DEFAULT 0,
    descricao TEXT,
    imagem_url TEXT,
    status TEXT DEFAULT 'unlocked', -- 'unlocked' | 'claimed'
    granted_at TIMESTAMPTZ DEFAULT NOW(),
    claimed_at TIMESTAMPTZ,
    CONSTRAINT unique_usuario_nivel UNIQUE(usuario_id, nivel)
);

-- 1.14. Histórico e Controle Manual/Automático de Moedas
CREATE TABLE IF NOT EXISTS historico_moedas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    tentativa_id UUID REFERENCES tentativas_simulado(id) ON DELETE SET NULL,
    quantidade INTEGER NOT NULL,
    tipo TEXT NOT NULL, -- 'admin_manual', 'simulado', 'ganho_simulado', 'resgate', 'meta_mensal'
    motivo TEXT,
    descricao TEXT,
    executado_por TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.15. Metas Mensais e Gamificação
CREATE TABLE IF NOT EXISTS metas_mensais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mes_ano TEXT NOT NULL UNIQUE, -- Formato 'YYYY-MM', ex: '2026-10'
    titulo TEXT NOT NULL DEFAULT 'Meta do Mês',
    meta_simulados INTEGER NOT NULL DEFAULT 12,
    meta_xp INTEGER NOT NULL DEFAULT 2500,
    recompensa_moedas INTEGER NOT NULL DEFAULT 150,
    recompensa_xp INTEGER NOT NULL DEFAULT 500,
    recompensas_niveis JSONB NOT NULL DEFAULT '[
        {"nivel": 1, "titulo": "Iniciante do Mês", "xp_requerido": 500, "moedas": 30},
        {"nivel": 2, "titulo": "Focado", "xp_requerido": 1200, "moedas": 60},
        {"nivel": 3, "titulo": "Mestre dos Simulados", "xp_requerido": 2500, "moedas": 150}
    ]'::jsonb,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.16. Telemetria e Observabilidade de Erros do Cliente
CREATE TABLE IF NOT EXISTS logs_erros_cliente (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    tipo TEXT NOT NULL DEFAULT 'react_runtime_error',
    mensagem TEXT NOT NULL,
    stack TEXT,
    component_stack TEXT,
    detalhes JSONB DEFAULT '{}'::jsonb,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. MIGRAÇÃO INCREMENTAL SEGURA (PARA BANCOS JÁ EXISTENTES)
-- ============================================================================

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS moedas_reservadas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS xp_mensal INTEGER DEFAULT 0;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS mes_ciclo_xp TEXT DEFAULT '2026-10';

ALTER TABLE simulados ADD COLUMN IF NOT EXISTS banca TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS orgao TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS ano INTEGER;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS hash_pdf TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS pdf_url TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS pdf_nome TEXT;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS has_time_limit BOOLEAN DEFAULT true;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS moedas_recompensa INTEGER DEFAULT 100;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS xp_recompensa INTEGER DEFAULT 300;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS ativo BOOLEAN DEFAULT true;
ALTER TABLE simulados ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE simulados ALTER COLUMN duracao_minutos SET DEFAULT 180;

ALTER TABLE questoes ADD COLUMN IF NOT EXISTS numero_questao INTEGER;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS peso NUMERIC DEFAULT 1.0;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS disciplina TEXT;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS assunto TEXT;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS subassunto TEXT;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS dificuldade TEXT;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS texto_bruto_original TEXT;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS confianca_extracao INTEGER DEFAULT 100;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS flags_alerta JSONB DEFAULT '[]'::jsonb;
ALTER TABLE questoes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS last_heartbeat_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS abandoned_at TIMESTAMPTZ;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS score_processed_at TIMESTAMPTZ;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS reward_processed BOOLEAN DEFAULT false;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS trocas_de_aba INTEGER DEFAULT 0;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS penalidade_tempo_rapido INTEGER DEFAULT 0;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS bonus_tempo INTEGER DEFAULT 0;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS suspeita_fraude BOOLEAN DEFAULT false;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS permitir_refazer BOOLEAN DEFAULT false;
ALTER TABLE tentativas_simulado ADD COLUMN IF NOT EXISTS logs_antifraude JSONB DEFAULT '[]'::jsonb;

ALTER TABLE respostas_tentativa ADD COLUMN IF NOT EXISTS numero_questao INTEGER;
ALTER TABLE respostas_tentativa ADD COLUMN IF NOT EXISTS tempo_gasto_segundos INTEGER DEFAULT 0;
ALTER TABLE respostas_tentativa ADD COLUMN IF NOT EXISTS suspeita_chute_rapido BOOLEAN DEFAULT false;

ALTER TABLE historico_moedas ADD COLUMN IF NOT EXISTS tentativa_id UUID REFERENCES tentativas_simulado(id) ON DELETE SET NULL;
ALTER TABLE historico_moedas ADD COLUMN IF NOT EXISTS motivo TEXT;
ALTER TABLE historico_moedas ADD COLUMN IF NOT EXISTS descricao TEXT;
ALTER TABLE historico_moedas ADD COLUMN IF NOT EXISTS executado_por TEXT;

ALTER TABLE resgates ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE resgates ADD COLUMN IF NOT EXISTS motivo_recusa TEXT;
ALTER TABLE resgates ADD COLUMN IF NOT EXISTS processado_por TEXT;
ALTER TABLE resgates ADD COLUMN IF NOT EXISTS processado_em TIMESTAMPTZ;

ALTER TABLE resgates DROP CONSTRAINT IF EXISTS resgates_recompensa_id_fkey;
ALTER TABLE resgates ADD CONSTRAINT resgates_recompensa_id_fkey
    FOREIGN KEY (recompensa_id) REFERENCES recompensas(id) ON DELETE SET NULL;

UPDATE resgates SET status = 'approved' WHERE status IS NULL OR status = 'pendente' OR status = '';
UPDATE tentativas_simulado
SET reward_processed = true
WHERE status = 'completed' AND (reward_processed IS NULL OR reward_processed = false);

-- ============================================================================
-- 3. ÍNDICES DE DESEMPENHO
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_resgates_usuario ON resgates(usuario_id);
CREATE INDEX IF NOT EXISTS idx_resgates_status ON resgates(status);
CREATE INDEX IF NOT EXISTS idx_resgates_data ON resgates(resgatado_em DESC);
CREATE INDEX IF NOT EXISTS idx_simulado_conteudos_simulado ON simulado_conteudos(simulado_id);
CREATE INDEX IF NOT EXISTS idx_progresso_conteudo_usuario ON progresso_conteudo(usuario_id);
CREATE INDEX IF NOT EXISTS idx_progresso_conteudo_conteudo ON progresso_conteudo(conteudo_id);
CREATE INDEX IF NOT EXISTS idx_simulados_hash_pdf ON simulados(hash_pdf);
CREATE INDEX IF NOT EXISTS idx_questoes_disciplina ON questoes(disciplina);
CREATE INDEX IF NOT EXISTS idx_historico_importacoes_data ON historico_importacoes_pdf(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tentativas_usuario_status ON tentativas_simulado(usuario_id, status);
CREATE INDEX IF NOT EXISTS idx_tentativas_usuario_started ON tentativas_simulado(usuario_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_erros_cliente_criado_em ON logs_erros_cliente(criado_em DESC);

-- ============================================================================
-- 4. DADOS PADRÃO (SEEDS IDEMPOTENTES)
-- ============================================================================

INSERT INTO system_settings (key, value)
VALUES
    ('daily_exam_limit', '3'::jsonb),
    ('system_timezone', '"America/Sao_Paulo"'::jsonb),
    ('offline_tolerance_seconds', '45'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO level_rewards (nivel, titulo, tipo, quantidade_moedas, descricao, imagem_url)
VALUES
    (2, '+150 Moedas de Bônus', 'moedas', 150, 'Bônus em moedas por alcançar o Nível 2!', 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?auto=format&fit=crop&w=300&q=80'),
    (3, '+300 Moedas & Vale Loja', 'moedas', 300, 'Recompensa por desbloquear o Nível 3 de Estudos!', 'https://images.unsplash.com/photo-1538481199705-c710c4e965fc?auto=format&fit=crop&w=300&q=80'),
    (4, 'Cartão Gift Steam R$ 25', 'giftcard', 0, 'Vale de R$ 25 de crédito direto na carteira Steam!', 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?auto=format&fit=crop&w=300&q=80'),
    (5, 'Jogo Específico / Cartão R$ 50', 'jogo', 0, 'Prêmio Especial do Nível 5 configurável pelo Admin!', 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=300&q=80'),
    (6, '+500 Moedas Premium', 'moedas', 500, 'Bônus massivo de moedas ao atingir o Nível 6!', 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?auto=format&fit=crop&w=300&q=80'),
    (10, 'Prêmio Lendário Concurseiro VIP', 'custom', 0, 'Super prêmio especial por atingir o Nível 10!', 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=300&q=80')
ON CONFLICT (nivel) DO NOTHING;

INSERT INTO metas_mensais (mes_ano, titulo, meta_simulados, meta_xp, recompensa_moedas, recompensa_xp)
VALUES ('2026-10', 'Meta de Outubro / 2026', 12, 2500, 150, 500)
ON CONFLICT (mes_ano) DO NOTHING;

-- ============================================================================
-- 5. FUNÇÕES RPC (SERVER-SIDE)
-- ============================================================================

-- 5.1. Conta tentativas iniciadas no dia (Timezone America/Sao_Paulo)
CREATE OR REPLACE FUNCTION get_daily_attempt_count(
    p_user_id UUID,
    p_timezone TEXT DEFAULT 'America/Sao_Paulo'
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    SELECT COUNT(*)
    INTO v_count
    FROM tentativas_simulado
    WHERE usuario_id = p_user_id
      AND (started_at AT TIME ZONE p_timezone)::date = (NOW() AT TIME ZONE p_timezone)::date;

    RETURN COALESCE(v_count, 0);
END;
$$;

-- 5.2. Inicia tentativa de prova, auto-encerra sessões fantasma e valida limite diário
CREATE OR REPLACE FUNCTION start_exam_attempt(
    p_user_id UUID,
    p_simulado_id UUID,
    p_duration_minutes INT DEFAULT 60,
    p_has_time_limit BOOLEAN DEFAULT true,
    p_daily_limit INT DEFAULT 3,
    p_timezone TEXT DEFAULT 'America/Sao_Paulo'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_used_today INT;
    v_started_at TIMESTAMPTZ := NOW();
    v_expires_at TIMESTAMPTZ := NULL;
    v_new_attempt_id UUID;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

    -- Auto-encerrar quaisquer tentativas 'in_progress' pendentes para esse usuário (fantasma/stale)
    UPDATE tentativas_simulado
    SET status = 'abandoned',
        concluido_em = NOW()
    WHERE usuario_id = p_user_id
      AND status = 'in_progress';

    -- Verificar o limite diário de provas no timezone especificado
    SELECT COUNT(*) INTO v_used_today
    FROM tentativas_simulado
    WHERE usuario_id = p_user_id
      AND (started_at AT TIME ZONE p_timezone)::date = (NOW() AT TIME ZONE p_timezone)::date;

    IF v_used_today >= p_daily_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'DAILY_LIMIT_EXCEEDED',
            'message', '⚠️ Você atingiu seu limite diário de provas. Novas provas estarão disponíveis amanhã.',
            'used_today', v_used_today,
            'daily_limit', p_daily_limit
        );
    END IF;

    IF p_has_time_limit IS TRUE AND p_duration_minutes > 0 THEN
        v_expires_at := v_started_at + (p_duration_minutes || ' minutes')::interval;
    END IF;

    INSERT INTO tentativas_simulado (
        usuario_id,
        simulado_id,
        status,
        started_at,
        expires_at,
        last_heartbeat_at
    )
    VALUES (
        p_user_id,
        p_simulado_id,
        'in_progress',
        v_started_at,
        v_expires_at,
        v_started_at
    )
    RETURNING id INTO v_new_attempt_id;

    RETURN jsonb_build_object(
        'success', true,
        'attempt_id', v_new_attempt_id,
        'started_at', v_started_at,
        'expires_at', v_expires_at,
        'used_today', v_used_today + 1,
        'daily_limit', p_daily_limit
    );
END;
$$;

-- 5.3. Heartbeat (sinal de vida da prova e expiração server-side)
CREATE OR REPLACE FUNCTION heartbeat_attempt(p_attempt_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_status TEXT;
    v_expires_at TIMESTAMPTZ;
BEGIN
    SELECT status, expires_at INTO v_status, v_expires_at
    FROM tentativas_simulado
    WHERE id = p_attempt_id;

    IF v_status IS NULL THEN
        RETURN jsonb_build_object('success', false, 'message', 'Tentativa não encontrada');
    END IF;

    IF v_status <> 'in_progress' THEN
        RETURN jsonb_build_object('success', false, 'status', v_status, 'message', 'Tentativa não está em andamento');
    END IF;

    IF v_expires_at IS NOT NULL AND NOW() > v_expires_at THEN
        UPDATE tentativas_simulado
        SET status = 'expired'
        WHERE id = p_attempt_id;

        RETURN jsonb_build_object('success', false, 'status', 'expired', 'message', 'Tempo esgotado no servidor');
    END IF;

    UPDATE tentativas_simulado
    SET last_heartbeat_at = NOW()
    WHERE id = p_attempt_id;

    RETURN jsonb_build_object('success', true, 'status', 'in_progress');
END;
$$;

-- 5.4. Registrar abandono de prova
CREATE OR REPLACE FUNCTION abandon_attempt(p_attempt_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    UPDATE tentativas_simulado
    SET status = 'abandoned',
        abandoned_at = NOW(),
        concluido_em = NOW()
    WHERE id = p_attempt_id
      AND status = 'in_progress';

    RETURN jsonb_build_object('success', true, 'status', 'abandoned');
END;
$$;

-- 5.5. Processar recompensas de prova de forma atômica e idempotente
CREATE OR REPLACE FUNCTION process_exam_rewards(
    p_attempt_id UUID,
    p_user_id UUID,
    p_coins INTEGER,
    p_xp INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_already_processed BOOLEAN;
    v_current_moedas INTEGER;
    v_current_xp INTEGER;
    v_current_nivel INTEGER;
    v_new_moedas INTEGER;
    v_new_xp INTEGER;
    v_new_nivel INTEGER;
    v_temp_level INTEGER;
BEGIN
    SELECT reward_processed INTO v_already_processed
    FROM tentativas_simulado
    WHERE id = p_attempt_id;

    IF v_already_processed IS TRUE THEN
        RETURN jsonb_build_object(
            'success', false,
            'already_processed', true,
            'message', 'Recompensa já concedida anteriormente para esta tentativa.'
        );
    END IF;

    SELECT moedas, xp, nivel INTO v_current_moedas, v_current_xp, v_current_nivel
    FROM profiles
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'message', 'Perfil de usuário não encontrado.'
        );
    END IF;

    v_new_moedas := COALESCE(v_current_moedas, 0) + COALESCE(p_coins, 0);
    v_new_xp := COALESCE(v_current_xp, 0) + COALESCE(p_xp, 0);

    -- Fórmula: XP acumulado para nível N+1 = 50 * N * (N + 9)
    v_temp_level := 1;
    WHILE v_new_xp >= (50 * v_temp_level * (v_temp_level + 9)) LOOP
        v_temp_level := v_temp_level + 1;
    END LOOP;
    v_new_nivel := v_temp_level;

    UPDATE profiles
    SET moedas = v_new_moedas,
        xp = v_new_xp,
        nivel = v_new_nivel,
        atualizado_em = NOW()
    WHERE id = p_user_id;

    UPDATE tentativas_simulado
    SET reward_processed = true,
        moedas_ganhas = COALESCE(p_coins, 0),
        xp_ganho = COALESCE(p_xp, 0),
        status = 'completed',
        concluido_em = NOW()
    WHERE id = p_attempt_id;

    RETURN jsonb_build_object(
        'success', true,
        'already_processed', false,
        'old_moedas', v_current_moedas,
        'new_moedas', v_new_moedas,
        'old_xp', v_current_xp,
        'new_xp', v_new_xp,
        'old_nivel', v_current_nivel,
        'new_nivel', v_new_nivel,
        'added_coins', p_coins,
        'added_xp', p_xp
    );
END;
$$;

-- 5.6. Finalização Zero-Trust no servidor: apura gabarito, antifraude e credita saldo
CREATE OR REPLACE FUNCTION finalizar_simulado_seguro(
    p_attempt_id UUID,
    p_user_id UUID,
    p_respostas JSONB,
    p_tempo_total INTEGER,
    p_trocas_de_aba INTEGER DEFAULT 0,
    p_logs_antifraude JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_tentativa RECORD;
    v_simulado RECORD;
    v_resp JSONB;
    v_q_id UUID;
    v_alt_marcada INTEGER;
    v_tempo_gasto INTEGER;
    v_gabarito_oficial INTEGER;
    v_acertos INTEGER := 0;
    v_total_questoes INTEGER := 0;
    v_chutes_rapidos INTEGER := 0;
    v_acertou BOOLEAN := false;
    v_suspeita_chute BOOLEAN := false;
    v_is_suspicious BOOLEAN := false;
    v_moedas_pool INTEGER := 100;
    v_xp_pool INTEGER := 300;
    v_moedas_base NUMERIC := 0;
    v_penalidade_moedas NUMERIC := 0;
    v_bonus_tempo_moedas NUMERIC := 0;
    v_final_coins INTEGER := 0;
    v_final_xp INTEGER := 0;
    v_accuracy NUMERIC := 0;
BEGIN
    SELECT * INTO v_tentativa
    FROM tentativas_simulado
    WHERE id = p_attempt_id AND usuario_id = p_user_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Tentativa nao encontrada ou nao pertence ao usuario');
    END IF;

    IF v_tentativa.status = 'completed' THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_completed', true,
            'acertos', v_tentativa.acertos,
            'moedas_ganhas', v_tentativa.moedas_ganhas,
            'xp_ganho', v_tentativa.xp_ganho
        );
    END IF;

    SELECT * INTO v_simulado FROM simulados WHERE id = v_tentativa.simulado_id;
    IF FOUND THEN
        v_moedas_pool := COALESCE(v_simulado.moedas_recompensa, 100);
        v_xp_pool := COALESCE(v_simulado.xp_recompensa, 300);
    END IF;

    v_total_questoes := jsonb_array_length(p_respostas);
    IF v_total_questoes = 0 THEN
        v_total_questoes := 1;
    END IF;

    FOR v_resp IN SELECT * FROM jsonb_array_elements(p_respostas)
    LOOP
        v_q_id := (v_resp->>'questao_id')::UUID;
        v_alt_marcada := CASE
            WHEN v_resp->>'alternativa_selecionada' IS NOT NULL THEN (v_resp->>'alternativa_selecionada')::INTEGER
            WHEN v_resp->>'alternativa_marcada' IS NOT NULL THEN (v_resp->>'alternativa_marcada')::INTEGER
            ELSE NULL
        END;
        v_tempo_gasto := COALESCE((v_resp->>'tempo_gasto_segundos')::INTEGER, 0);

        SELECT resposta_correta INTO v_gabarito_oficial FROM questoes WHERE id = v_q_id;

        IF FOUND THEN
            v_acertou := (v_alt_marcada IS NOT NULL AND v_alt_marcada = v_gabarito_oficial);
            v_suspeita_chute := (v_acertou AND v_tempo_gasto < 15);

            IF v_acertou THEN
                v_acertos := v_acertos + 1;
                IF v_suspeita_chute THEN
                    v_chutes_rapidos := v_chutes_rapidos + 1;
                END IF;
            END IF;

            INSERT INTO respostas_tentativa (
                tentativa_id,
                questao_id,
                usuario_id,
                numero_questao,
                alternativa_selecionada,
                correta,
                tempo_gasto_segundos,
                suspeita_chute_rapido,
                answered_at
            ) VALUES (
                p_attempt_id,
                v_q_id,
                p_user_id,
                COALESCE((v_resp->>'numero_questao')::INTEGER, 1),
                v_alt_marcada,
                v_acertou,
                v_tempo_gasto,
                v_suspeita_chute,
                NOW()
            )
            ON CONFLICT (tentativa_id, questao_id) DO UPDATE SET
                alternativa_selecionada = EXCLUDED.alternativa_selecionada,
                correta = EXCLUDED.correta,
                tempo_gasto_segundos = EXCLUDED.tempo_gasto_segundos,
                suspeita_chute_rapido = EXCLUDED.suspeita_chute_rapido,
                answered_at = NOW();
        END IF;
    END LOOP;

    v_accuracy := (v_acertos::NUMERIC / v_total_questoes::NUMERIC);
    v_moedas_base := ROUND((v_moedas_pool::NUMERIC / v_total_questoes::NUMERIC) * v_acertos::NUMERIC);

    IF v_chutes_rapidos > 0 THEN
        v_penalidade_moedas := ROUND(v_chutes_rapidos::NUMERIC * ((v_moedas_pool::NUMERIC / v_total_questoes::NUMERIC) * 0.60));
    END IF;

    IF v_accuracy >= 0.70 AND p_tempo_total >= (v_total_questoes * 20) THEN
        v_bonus_tempo_moedas := ROUND(v_moedas_base * 0.25);
    END IF;

    IF (p_tempo_total < 120 AND v_acertos >= 5) OR p_trocas_de_aba >= 6 THEN
        v_is_suspicious := true;
        v_final_coins := 0;
        v_final_xp := 20;
    ELSE
        v_final_coins := GREATEST(0, ROUND(v_moedas_base + v_bonus_tempo_moedas - v_penalidade_moedas)::INTEGER);
        v_final_xp := GREATEST(10, ROUND((v_xp_pool::NUMERIC / v_total_questoes::NUMERIC) * v_acertos::NUMERIC)::INTEGER);
    END IF;

    UPDATE tentativas_simulado SET
        acertos = v_acertos,
        total_questoes = v_total_questoes,
        tempo_gasto_segundos = p_tempo_total,
        pontuacao_base_total = v_moedas_base::INTEGER,
        penalidade_tempo_rapido = v_penalidade_moedas::INTEGER,
        bonus_tempo = v_bonus_tempo_moedas::INTEGER,
        trocas_de_aba = p_trocas_de_aba,
        suspeita_fraude = v_is_suspicious,
        moedas_ganhas = v_final_coins,
        xp_ganho = v_final_xp,
        status = 'completed',
        logs_antifraude = p_logs_antifraude,
        concluido_em = NOW()
    WHERE id = p_attempt_id;

    UPDATE profiles SET
        moedas = COALESCE(moedas, 0) + v_final_coins,
        xp = COALESCE(xp, 0) + v_final_xp,
        xp_mensal = COALESCE(xp_mensal, 0) + v_final_xp,
        atualizado_em = NOW()
    WHERE id = p_user_id;

    BEGIN
        INSERT INTO historico_moedas (
            usuario_id,
            tentativa_id,
            quantidade,
            tipo,
            motivo,
            descricao,
            criado_em
        ) VALUES (
            p_user_id,
            p_attempt_id,
            v_final_coins,
            'ganho_simulado',
            'Simulado: ' || COALESCE(v_simulado.titulo, 'Prova') || ' (' || v_acertos || '/' || v_total_questoes || ' acertos)',
            'Simulado: ' || COALESCE(v_simulado.titulo, 'Prova') || ' (' || v_acertos || '/' || v_total_questoes || ' acertos)',
            NOW()
        );
    EXCEPTION WHEN OTHERS THEN
        -- Não bloqueia a finalização caso ocorra falha no log auxiliar
    END;

    RETURN jsonb_build_object(
        'success', true,
        'acertos', v_acertos,
        'total_questoes', v_total_questoes,
        'moedas_ganhas', v_final_coins,
        'xp_ganho', v_final_xp,
        'suspeita_fraude', v_is_suspicious
    );
END;
$$;

-- ============================================================================
-- 6. PERMISSÕES RLS E POLÍTICAS
-- ============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulados ENABLE ROW LEVEL SECURITY;
ALTER TABLE questoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulado_conteudos ENABLE ROW LEVEL SECURITY;
ALTER TABLE progresso_conteudo ENABLE ROW LEVEL SECURITY;
ALTER TABLE tentativas_simulado ENABLE ROW LEVEL SECURITY;
ALTER TABLE respostas_tentativa ENABLE ROW LEVEL SECURITY;
ALTER TABLE recompensas ENABLE ROW LEVEL SECURITY;
ALTER TABLE resgates ENABLE ROW LEVEL SECURITY;
ALTER TABLE historico_importacoes_pdf ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE level_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_level_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE historico_moedas ENABLE ROW LEVEL SECURITY;
ALTER TABLE metas_mensais ENABLE ROW LEVEL SECURITY;
ALTER TABLE logs_erros_cliente ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acesso total profiles" ON profiles;
CREATE POLICY "Acesso total profiles" ON profiles FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total simulados" ON simulados;
CREATE POLICY "Acesso total simulados" ON simulados FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total questoes" ON questoes;
CREATE POLICY "Acesso total questoes" ON questoes FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total simulado_conteudos" ON simulado_conteudos;
CREATE POLICY "Acesso total simulado_conteudos" ON simulado_conteudos FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total progresso_conteudo" ON progresso_conteudo;
CREATE POLICY "Acesso total progresso_conteudo" ON progresso_conteudo FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total tentativas" ON tentativas_simulado;
CREATE POLICY "Acesso total tentativas" ON tentativas_simulado FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total respostas" ON respostas_tentativa;
CREATE POLICY "Acesso total respostas" ON respostas_tentativa FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total recompensas" ON recompensas;
CREATE POLICY "Acesso total recompensas" ON recompensas FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total resgates" ON resgates;
CREATE POLICY "Acesso total resgates" ON resgates FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total historico_importacoes_pdf" ON historico_importacoes_pdf;
CREATE POLICY "Acesso total historico_importacoes_pdf" ON historico_importacoes_pdf FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total system_settings" ON system_settings;
CREATE POLICY "Acesso total system_settings" ON system_settings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total level_rewards" ON level_rewards;
CREATE POLICY "Acesso total level_rewards" ON level_rewards FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total student_level_rewards" ON student_level_rewards;
CREATE POLICY "Acesso total student_level_rewards" ON student_level_rewards FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total historico_moedas" ON historico_moedas;
CREATE POLICY "Acesso total historico_moedas" ON historico_moedas FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total metas_mensais" ON metas_mensais;
CREATE POLICY "Acesso total metas_mensais" ON metas_mensais FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acesso total logs_erros_cliente" ON logs_erros_cliente;
CREATE POLICY "Acesso total logs_erros_cliente" ON logs_erros_cliente FOR ALL USING (true) WITH CHECK (true);
