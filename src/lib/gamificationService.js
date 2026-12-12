/**
 * ============================================================================
 * SERVIÇO DE GAMIFICAÇÃO & ALGORITMO INTELIGENTE ANTIFRAUDE
 * ============================================================================
 * 
 * Regras de Negócio e Cálculos:
 * 1. RENDIMENTO / PONTUAÇÃO BASE:
 *    - A recompensa base de moedas e XP é proporcional à taxa de acertos do aluno.
 *    - Se o simulado concede 100 moedas e tem 10 questões, cada acerto vale 10 moedas base.
 * 
 * 2. RECOMPENSA POR TEMPO VS. PRECISÃO (DETECÇÃO DE CHUTE / GABARITO EXTERNO):
 *    - O sistema registra o tempo EXATO que o aluno passou focado em cada questão.
 *    - SE uma questão for respondida em MENOS DE 15 SEGUNDOS (tempo insuficiente para
 *      leitura e interpretação de uma questão real) E a resposta estiver CORRETA:
 *      -> O algoritmo classifica como "Suspeita de Chute Rápido ou Consulta de Gabarito".
 *      -> Aplica uma PENALIDADE severa sobre a pontuação daquela questão (-60% das moedas).
 *    - SE o tempo estiver na faixa saudável (20s a 240s por questão) e correta:
 *      -> Mantém a pontuação cheia e concede um bônus de foco/engajamento.
 * 
 * 3. BÔNUS DE CONCLUSÃO RAZOÁVEL:
 *    - Simulados concluídos com boa taxa de acerto (>= 70%) e dentro de um tempo global
 *      coerente com a extensão da prova recebem um bônus final de +25% de moedas e XP.
 * 
 * 4. DETECÇÃO DE TROCAS DE ABA / JANELA (BLUR DETECTION):
 *    - Cada vez que o aluno sai da aba ou minimiza a janela durante a prova, o evento é logado.
 *    - Até 2 trocas: tolerância para notificações eventuais do sistema operacional.
 *    - 3 a 5 trocas: alerta amarelo e dedução de 15% das moedas.
 *    - Mais de 5 trocas: alerta vermelho de suspeita de fraude e perda de 40% das moedas.
 * ============================================================================
 */

import { supabase } from './supabase'

/**
 * Calcula a pontuação, moedas, XP e auditoria antifraude de uma tentativa de simulado.
 * 
 * @param {Object} params
 * @param {Object} params.simulado - Dados do simulado (moedas_recompensa, xp_recompensa, total_questoes, duracao_minutos)
 * @param {Array} params.questions - Lista de questões cadastradas
 * @param {Object} params.answers - Respostas fornecidas pelo aluno { [questaoId]: { selected, correct, timeSpentSeconds } }
 * @param {number} params.blurCount - Total de vezes que a aba perdeu o foco (blur/visibility change)
 * @param {number} params.totalExamTimeSeconds - Tempo total decorrido na prova
 * @returns {Object} Detalhamento completo do cálculo e métricas antifraude
 */
export function calculateExamScoreAndRewards({
  simulado,
  questions = [],
  answers = {},
  blurCount = 0,
  totalExamTimeSeconds = 0,
}) {
  const totalQuestions = questions.length || simulado?.total_questoes || 1
  const baseCoinsPool = simulado?.moedas_recompensa ?? 100
  const baseXpPool = simulado?.xp_recompensa ?? 300
  const durationMinutes = simulado?.duracao_minutos ?? 180
  const totalDurationSeconds = durationMinutes * 60

  const coinsPerQuestion = baseCoinsPool / totalQuestions
  const xpPerQuestion = baseXpPool / totalQuestions

  let correctCount = 0
  let wrongCount = 0
  let blankCount = 0
  let rapidGuessesCount = 0
  let deepThinkingCount = 0
  let penaltyFastAnswersCoins = 0
  let penaltyFastAnswersXp = 0
  let bonusFocusCoins = 0
  let bonusFocusXp = 0

  const detailedQuestionsResult = []

  // Análise individual de cada questão e seu tempo
  questions.forEach((q, index) => {
    const qAnswer = answers[q.id]
    const hasAnswered = qAnswer && qAnswer.selected !== null && qAnswer.selected !== undefined
    const isCorrect = Boolean(qAnswer?.correct)
    const timeSpent = Math.max(1, qAnswer?.timeSpentSeconds || 0)

    let isRapidGuess = false
    let isDeepThinking = false
    let questionCoinsEarned = 0
    let questionXpEarned = 0
    let penaltyApplied = 0

    if (hasAnswered) {
      if (isCorrect) {
        correctCount++

        // REGRA ANTIFRAUDE: Tempo muito rápido (< 15 segundos) com acerto
        if (timeSpent < 15) {
          isRapidGuess = true
          rapidGuessesCount++
          // Penalidade de 60% por suspeita de consulta rápida de gabarito ou chute sem leitura
          penaltyApplied = Math.round(coinsPerQuestion * 0.6)
          penaltyFastAnswersCoins += penaltyApplied
          penaltyFastAnswersXp += Math.round(xpPerQuestion * 0.5)

          questionCoinsEarned = Math.max(0, Math.round(coinsPerQuestion - penaltyApplied))
          questionXpEarned = Math.max(5, Math.round(xpPerQuestion * 0.5))
        } else {
          // Tempo saudável de resolução: ganha valor integral
          questionCoinsEarned = Math.round(coinsPerQuestion)
          questionXpEarned = Math.round(xpPerQuestion)

          // Bônus de reflexão/concentração (entre 40s e 240s de raciocínio profundo)
          if (timeSpent >= 40 && timeSpent <= 240) {
            isDeepThinking = true
            deepThinkingCount++
            const focusBonusCoins = Math.max(1, Math.round(coinsPerQuestion * 0.15))
            const focusBonusXp = Math.max(2, Math.round(xpPerQuestion * 0.15))
            bonusFocusCoins += focusBonusCoins
            bonusFocusXp += focusBonusXp
            questionCoinsEarned += focusBonusCoins
            questionXpEarned += focusBonusXp
          }
        }
      } else {
        wrongCount++
        // Erro: não ganha moedas base, mas ganha um pequeno XP de participação se tentou ler
        if (timeSpent >= 15) {
          questionXpEarned = Math.max(2, Math.round(xpPerQuestion * 0.1))
        }
      }
    } else {
      blankCount++
      wrongCount++
    }

    detailedQuestionsResult.push({
      questaoId: q.id,
      numeroQuestao: q.numero_questao || (index + 1),
      alternativaMarcada: qAnswer?.selected ?? null,
      gabaritoOficial: q.resposta_correta,
      correta: isCorrect,
      tempoGastoSegundos: timeSpent,
      suspeitaChuteRapido: isRapidGuess,
      raciocinioAprofundado: isDeepThinking,
      penalidadeMoedas: penaltyApplied,
      moedasGanhas: questionCoinsEarned,
      xpGanho: questionXpEarned,
    })
  })

  // Taxa de acerto global (%)
  const accuracyPercent = Math.round((correctCount / totalQuestions) * 100)

  // Subtotal base
  const rawCoinsEarned = detailedQuestionsResult.reduce((sum, item) => sum + item.moedasGanhas, 0)
  const rawXpEarned = detailedQuestionsResult.reduce((sum, item) => sum + item.xpGanho, 0)

  // 1. CHECAGEM DE FRAUDE GLOBAL POR TEMPO ABSURDAMENTE CURTO
  // Exemplo: Simulado concluído em < 120 segundos para 5+ questões, OU média < 14s por questão com acerto >= 60%
  const avgTimePerQuestion = totalExamTimeSeconds / Math.max(1, totalQuestions)
  const isAbsurdlyFast = (totalQuestions >= 5 && totalExamTimeSeconds < 120) || (avgTimePerQuestion < 14 && accuracyPercent >= 60)
  const hasTooManyRapidGuesses = rapidGuessesCount >= Math.max(2, Math.floor(totalQuestions * 0.35))
  const isSevereFraud = isAbsurdlyFast || (hasTooManyRapidGuesses && accuracyPercent >= 70)

  // 2. BÔNUS DE TEMPO IDEAL & RENDIMENTO GLOBAL
  // Janela saudável: média de pelo menos 25s por questão, sem estouro de tempo e acerto >= 70%
  let completionBonusCoins = 0
  let completionBonusXp = 0
  const isHealthyTimeWindow = !isSevereFraud && avgTimePerQuestion >= 25 && totalExamTimeSeconds <= totalDurationSeconds

  if (accuracyPercent >= 70 && isHealthyTimeWindow && rawCoinsEarned > 0) {
    completionBonusCoins = Math.round(rawCoinsEarned * 0.25)
    completionBonusXp = Math.round(rawXpEarned * 0.25)
  }

  // 3. PENALIDADE POR TROCAS DE ABA (BLUR / VISIBILITY CHANGE)
  let blurPenaltyCoins = 0
  let blurRiskLevel = 'Baixo'
  if (blurCount > 2 && blurCount <= 5) {
    blurRiskLevel = 'Médio'
    blurPenaltyCoins = Math.round((rawCoinsEarned + completionBonusCoins) * 0.15)
  } else if (blurCount > 5) {
    blurRiskLevel = 'Alto'
    blurPenaltyCoins = Math.round((rawCoinsEarned + completionBonusCoins) * 0.40)
  }

  // 4. CÁLCULO FINAL DE MOEDAS E XP
  let finalCoins = 0
  let finalXp = 0

  if (isSevereFraud) {
    // PENALIDADE SEVERA: Zera as moedas por suspeita de consulta externa de gabarito
    finalCoins = 0
    finalXp = Math.max(10, Math.round(rawXpEarned * 0.2)) // Apenas XP simbólico de participação
  } else {
    finalCoins = Math.max(0, rawCoinsEarned + completionBonusCoins - blurPenaltyCoins)
    finalXp = Math.max(15, rawXpEarned + completionBonusXp)
  }

  // Suspeita geral para auditoria
  const isSuspicious = isSevereFraud || blurCount > 5 || hasTooManyRapidGuesses

  let fraudReason = null
  if (isSevereFraud) {
    fraudReason = 'Prova concluída em tempo incompatível com a leitura (<15s/questão ou total <2 min) com taxa de acertos suspeita. Moedas zeradas por proteção antifraude.'
  } else if (blurCount > 5) {
    fraudReason = `Detectadas ${blurCount} saídas de foco da tela (trocas de aba). Penalidade de 40% nas moedas aplicada.`
  } else if (hasTooManyRapidGuesses) {
    fraudReason = `${rapidGuessesCount} questões respondidas em menos de 15 segundos. Penalidade de chute rápido aplicada.`
  }

  return {
    totalQuestions,
    correctCount,
    wrongCount,
    blankCount,
    accuracyPercent,
    rawCoinsEarned,
    rawXpEarned,
    rapidGuessesCount,
    deepThinkingCount,
    penaltyFastAnswersCoins,
    bonusFocusCoins,
    bonusFocusXp,
    completionBonusCoins,
    completionBonusXp,
    isHealthyTimeWindow,
    blurCount,
    blurRiskLevel,
    blurPenaltyCoins,
    finalCoins,
    finalXp,
    isSevereFraud,
    isSuspicious,
    fraudReason,
    detailedQuestionsResult,
    totalExamTimeSeconds,
    avgTimePerQuestion: Math.round(avgTimePerQuestion),
  }
}

/**
 * Registra uma movimentação no histórico de moedas (auditoria manual do admin ou automática).
 */
export async function recordCoinTransaction({
  userId,
  amount,
  type = 'admin_manual',
  reason = '',
  executedBy = 'Admin'
}) {
  try {
    const { error } = await supabase.from('historico_moedas').insert({
      usuario_id: userId,
      quantidade: amount,
      tipo: type,
      motivo: reason,
      executado_por: executedBy,
    })
    if (error) {
      console.warn('historico_moedas table not available or error:', error.message)
    }
  } catch (err) {
    console.warn('Could not record coin transaction:', err)
  }
}

/**
 * Ajusta manualmente o saldo de moedas de um usuário (adicionar ou remover).
 */
export async function adjustUserCoins({
  userId,
  deltaCoins,
  reason,
  adminName = 'Administrador'
}) {
  // 1. Busca saldo atual
  const { data: user, error: fetchErr } = await supabase
    .from('profiles')
    .select('id, moedas, nome')
    .eq('id', userId)
    .single()

  if (fetchErr || !user) {
    throw new Error('Usuário não encontrado.')
  }

  const newCoins = Math.max(0, (user.moedas || 0) + deltaCoins)

  // 2. Atualiza perfil
  const { error: updateErr } = await supabase
    .from('profiles')
    .update({
      moedas: newCoins,
      atualizado_em: new Date().toISOString()
    })
    .eq('id', userId)

  if (updateErr) {
    throw updateErr
  }

  // 3. Registra no histórico
  await recordCoinTransaction({
    userId,
    amount: deltaCoins,
    type: 'admin_manual',
    reason: reason || (deltaCoins > 0 ? 'Bônus manual concedido pelo Admin' : 'Dedução manual aplicada pelo Admin'),
    executedBy: adminName
  })

  return { oldCoins: user.moedas, newCoins, user }
}

/**
 * Verifica e aplica o reset mensal da barra de XP (redefinida no 1º dia de cada mês).
 * Preserva o XP histórico geral e reseta o `xp_mensal` do ciclo.
 */
export function getMonthlyCycleKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}
