import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'
import { calculateExamScoreAndRewards } from '../lib/gamificationService'
import { 
  Clock, ShieldAlert, AlertTriangle, CheckCircle2, Bookmark, 
  ChevronLeft, ChevronRight, FileText, Send, Eye, EyeOff,
  Maximize2, Minimize2, ZoomIn, ZoomOut, ShieldCheck, WifiOff, RefreshCw
} from 'lucide-react'
import PdfCanvasViewer from './PdfCanvasViewer'
import { pdfDisponivel, pdfExpirado } from '../lib/pdfStorage'

export default function ExamScreen({ simuladoId, attemptId }) {
  const { profile, navigate, refreshProfile } = useApp()
  const [simulado, setSimulado] = useState(null)
  const [questions, setQuestions] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  
  // Respostas: { [questaoId]: { selected: number|null, flaggedReview: boolean } }
  const [answers, setAnswers] = useState({})
  
  // Refs para navegação e estado atômicos e imunes a stale closures
  const questionsRef = useRef([])
  const currentIndexRef = useRef(0)
  
  useEffect(() => {
    questionsRef.current = questions
  }, [questions])

  useEffect(() => {
    currentIndexRef.current = currentIndex
  }, [currentIndex])

  // Tempo por questão em segundos rastreado via JS de forma invisível para o aluno
  const questionTimesRef = useRef({})
  const activeQuestionStartTimeRef = useRef(0)
  
  // Antifraude: Contador de trocas de aba / blur e logs estruturados
  const [blurCount, setBlurCount] = useState(0)
  const blurCountRef = useRef(0)
  const blurLogsRef = useRef([])
  const [blurWarning, setBlurWarning] = useState(false)
  
  // Antifraude: Modo Tela Cheia Obrigatório (Kiosk Mode)
  const [isFullscreen, setIsFullscreen] = useState(Boolean(typeof document !== 'undefined' && (document.fullscreenElement || document.webkitFullscreenElement)))
  const [fullscreenExitCount, setFullscreenExitCount] = useState(0)
  const fullscreenExitCountRef = useRef(0)
  
  // Timer regressivo geral da prova
  const [timeLeft, setTimeLeft] = useState(null)
  const totalDurationSecondsRef = useRef(180 * 60)
  const [hideTimer, setHideTimer] = useState(false)
  const [showTenMinAlert, setShowTenMinAlert] = useState(false)
  const tenMinAlertFiredRef = useRef(false)
  
  // Filtro inteligente do Cartão Resposta: 'all' | 'answered' | 'unanswered' | 'review'
  const [gridFilter, setGridFilter] = useState('all')
  
  // Estados de interface e layout
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const isSubmittingRef = useRef(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [pdfZoom, setPdfZoom] = useState(100)
  const [expandedView, setExpandedView] = useState('split') // 'split', 'pdf', 'cartao'

  // Resiliência contra Falhas: Offline, Auto-save & Crash Recovery
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true)
  const [draftRestoredToast, setDraftRestoredToast] = useState(false)
  const [lastSavedTime, setLastSavedTime] = useState(null)

  const timerRef = useRef(null)
  const examContainerRef = useRef(null)

  // Monitoramento de Conectividade de Rede
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Proteção contra Saída Acidental da Prova (beforeunload)
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (!submitting && !loading) {
        e.preventDefault()
        e.returnValue = 'O simulado está em andamento. Suas respostas continuam salvas localmente, mas tem certeza que deseja fechar?'
        return e.returnValue
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [submitting, loading])

  // Função de salvamento local automático de segurança
  const saveDraftLocally = useCallback(() => {
    if (!simuladoId) return
    const draftKey = `simulado_draft_${attemptId || simuladoId}`
    try {
      const data = {
        answers,
        questionTimes: questionTimesRef.current,
        currentIndex: currentIndexRef.current,
        blurCount: blurCountRef.current,
        fullscreenExitCount: fullscreenExitCountRef.current,
        blurLogs: blurLogsRef.current,
        timeLeft,
        savedAt: Date.now()
      }
      localStorage.setItem(draftKey, JSON.stringify(data))
      setLastSavedTime(Date.now())
    } catch (_) {}
  }, [simuladoId, attemptId, answers, timeLeft])

  // Auto-Save periódico a cada 4 segundos
  useEffect(() => {
    if (loading || submitting) return
    const interval = setInterval(() => {
      saveDraftLocally()
    }, 4000)
    return () => clearInterval(interval)
  }, [loading, submitting, saveDraftLocally])

  // --------------------------------------------------------------------------
  // 1. CARREGAMENTO INICIAL DO SIMULADO E QUESTÕES (BLINDAGEM ZERO-TRUST)
  // --------------------------------------------------------------------------
  const loadExamData = useCallback(async () => {
    try {
      setLoading(true)
      const { data: sim, error: simErr } = await supabase
        .from('simulados')
        .select('*')
        .eq('id', simuladoId)
        .single()

      if (simErr) throw simErr

      // SEGURANÇA MÁXIMA: Exclui propositalmente resposta_correta e explicacao da consulta do aluno
      const { data: qs, error: qsErr } = await supabase
        .from('questoes')
        .select('id, simulado_id, enunciado, imagem_url, imagem_posicao, opcoes, peso, numero_questao')
        .eq('simulado_id', simuladoId)
        .order('numero_questao', { ascending: true })

      if (qsErr) throw qsErr

      setSimulado(sim)
      let loadedQuestions = qs || []

      // Se o simulado tiver total_questoes maior que as questões cadastradas, preenche a grade
      const targetCount = sim.total_questoes || loadedQuestions.length || 10
      if (loadedQuestions.length < targetCount) {
        const extraNeeded = targetCount - loadedQuestions.length
        const extraQuestions = []
        for (let i = 1; i <= extraNeeded; i++) {
          const qNum = loadedQuestions.length + i
          extraQuestions.push({
            id: `auto-q-${qNum}-${Date.now()}`,
            simulado_id: simuladoId,
            numero_questao: qNum,
            enunciado: `Questão ${qNum}`,
            peso: 1.0
          })
        }
        loadedQuestions = [...loadedQuestions, ...extraQuestions]
      }

      setQuestions(loadedQuestions)
      questionsRef.current = loadedQuestions

      // Duração: padrão de 180 min (3 horas) ou configurado no simulado
      const durationMin = sim.duracao_minutos || 180
      const totalSeconds = durationMin * 60
      totalDurationSecondsRef.current = totalSeconds
      setTimeLeft(totalSeconds)

      // Inicializa rastreadores de tempo
      const initialTimes = {}
      loadedQuestions.forEach(q => {
        initialTimes[q.id] = 0
      })
      questionTimesRef.current = initialTimes
      activeQuestionStartTimeRef.current = Date.now()

      // RESTAURAÇÃO DE SESSÃO AUTOMÁTICA (CRASH RECOVERY)
      const draftKey = `simulado_draft_${attemptId || simuladoId}`
      const storedDraft = localStorage.getItem(draftKey)
      if (storedDraft) {
        try {
          const parsed = JSON.parse(storedDraft)
          if (parsed?.answers && typeof parsed.answers === 'object') {
            setAnswers(parsed.answers)
          }
          if (parsed?.questionTimes && typeof parsed.questionTimes === 'object') {
            questionTimesRef.current = parsed.questionTimes
          }
          if (typeof parsed?.currentIndex === 'number' && parsed.currentIndex < loadedQuestions.length) {
            setCurrentIndex(parsed.currentIndex)
            currentIndexRef.current = parsed.currentIndex
          }
          if (typeof parsed?.blurCount === 'number') {
            setBlurCount(parsed.blurCount)
            blurCountRef.current = parsed.blurCount
          }
          if (typeof parsed?.fullscreenExitCount === 'number') {
            setFullscreenExitCount(parsed.fullscreenExitCount)
            fullscreenExitCountRef.current = parsed.fullscreenExitCount
          }
          if (Array.isArray(parsed?.blurLogs)) {
            blurLogsRef.current = parsed.blurLogs
          }
          if (typeof parsed?.timeLeft === 'number' && parsed.timeLeft > 0) {
            const elapsedSince = Math.floor((Date.now() - (parsed.savedAt || Date.now())) / 1000)
            const adjusted = Math.max(10, parsed.timeLeft - Math.max(0, elapsedSince))
            setTimeLeft(adjusted)
          }
          setDraftRestoredToast(true)
          setTimeout(() => setDraftRestoredToast(false), 5000)
        } catch (_) {}
      }
    } catch (err) {
      console.error('Erro ao carregar simulado:', err)
    } finally {
      setLoading(false)
    }
  }, [simuladoId, attemptId])

  useEffect(() => {
    loadExamData()

    return () => {
      clearInterval(timerRef.current)
    }
  }, [loadExamData])

  // --------------------------------------------------------------------------
  // 2. NAVEGAÇÃO E TEMPO POR QUESTÃO (ATÔMICA E ROBUSTA)
  // --------------------------------------------------------------------------
  const navigateToQuestion = useCallback((newIndex) => {
    const qs = questionsRef.current
    if (!qs || qs.length === 0) return

    const clampedIndex = Math.max(0, Math.min(qs.length - 1, newIndex))
    if (clampedIndex === currentIndexRef.current) return

    // Registra tempo gasto na questão que estava ativa
    const prevQ = qs[currentIndexRef.current]
    if (prevQ) {
      const now = Date.now()
      const elapsedSeconds = Math.max(1, Math.round((now - activeQuestionStartTimeRef.current) / 1000))
      questionTimesRef.current[prevQ.id] = (questionTimesRef.current[prevQ.id] || 0) + elapsedSeconds
      activeQuestionStartTimeRef.current = now
    }

    currentIndexRef.current = clampedIndex
    setCurrentIndex(clampedIndex)

    // Scroll suave até o card da questão correspondente
    setTimeout(() => {
      const el = document.getElementById(`cartao-q-${clampedIndex}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
      }
    }, 50)
  }, [])

  // --------------------------------------------------------------------------
  // 3. SELEÇÃO DE RESPOSTAS E ADIÇÃO DINÂMICA (+ RESPOSTAS)
  // --------------------------------------------------------------------------
  // Recebe explicitamente questionId, tornando a marcação 100% imune a race conditions
  const handleSelectOption = useCallback((questionId, optionIndex) => {
    if (!questionId && questionId !== 0) return
    setAnswers(prev => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        selected: optionIndex,
      }
    }))
  }, [])

  const toggleReviewMark = useCallback((questionId = null) => {
    const targetId = questionId || questionsRef.current[currentIndexRef.current]?.id
    if (!targetId && targetId !== 0) return

    setAnswers(prev => ({
      ...prev,
      [targetId]: {
        ...prev[targetId],
        flaggedReview: !prev[targetId]?.flaggedReview
      }
    }))
  }, [])

  // --------------------------------------------------------------------------
  // 4. MECANISMOS ANTIFRAUDE: CONTROLE DE TELA CHEIA (KIOSK MODE)
  // --------------------------------------------------------------------------
  const requestKioskFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen()
        } else if (document.documentElement.webkitRequestFullscreen) {
          await document.documentElement.webkitRequestFullscreen()
        }
      }
      setIsFullscreen(true)
    } catch (err) {
      console.warn('Erro ao solicitar tela cheia:', err)
    }
  }, [])

  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement)
      setIsFullscreen(isFs)

      // Se saiu do modo tela cheia durante a prova ativa
      if (!isFs && !submitting && !loading) {
        fullscreenExitCountRef.current += 1
        setFullscreenExitCount(fullscreenExitCountRef.current)

        // Log estruturado do evento de saída de tela cheia
        blurLogsRef.current.push({
          tipo: 'fullscreen_exit',
          timestamp: new Date().toISOString(),
          questao_atual: currentIndexRef.current + 1,
          total_saidas_fullscreen: fullscreenExitCountRef.current
        })

        // Adiciona à auditoria de foco/antifraude
        blurCountRef.current += 1
        setBlurCount(blurCountRef.current)
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange)
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange)

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange)
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {})
      }
    }
  }, [submitting, loading])

  // --------------------------------------------------------------------------
  // 5. MECANISMOS ANTIFRAUDE: DETECÇÃO DE BLUR (TROCA DE ABA / JANELA)
  // --------------------------------------------------------------------------
  useEffect(() => {
    const recordBlur = () => {
      blurCountRef.current += 1
      setBlurCount(blurCountRef.current)
      setBlurWarning(true)

      blurLogsRef.current.push({
        tipo: 'blur',
        timestamp: new Date().toISOString(),
        questao_atual: currentIndexRef.current + 1,
        total_saidas: blurCountRef.current
      })

      setTimeout(() => setBlurWarning(false), 5000)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        recordBlur()
      }
    }

    const handleWindowBlur = () => {
      recordBlur()
    }

    window.addEventListener('blur', handleWindowBlur)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('blur', handleWindowBlur)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  // --------------------------------------------------------------------------
  // 6. BLOQUEIO DE CÓPIA, IMPRESSÃO E ATALHOS DE TECLADO
  // --------------------------------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Bloqueia Ctrl+C, Ctrl+V, Ctrl+P, Ctrl+S, F12
      if (
        (e.ctrlKey && (e.key === 'c' || e.key === 'v' || e.key === 'x' || e.key === 'p' || e.key === 's' || e.key === 'u' || e.key === 'a')) ||
        (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'C' || e.key === 'c' || e.key === 'J' || e.key === 'j')) ||
        e.key === 'F12'
      ) {
        e.preventDefault()
        e.stopPropagation()
        return false
      }

      // Atalhos de navegação e marcação no Cartão Resposta
      if (!showConfirmModal && !submitting) {
        const key = e.key.toUpperCase()
        const currentQ = questionsRef.current[currentIndexRef.current]

        if (currentQ) {
          if (['1', '2', '3', '4', '5'].includes(key)) {
            const optIdx = parseInt(key, 10) - 1
            handleSelectOption(currentQ.id, optIdx)
          } else if (['A', 'B', 'C', 'D', 'E'].includes(key)) {
            const optIdx = key.charCodeAt(0) - 65
            handleSelectOption(currentQ.id, optIdx)
          }
        }

        if (e.key === 'ArrowRight' || e.key === 'k') {
          navigateToQuestion(currentIndexRef.current + 1)
        } else if (e.key === 'ArrowLeft' || e.key === 'j') {
          navigateToQuestion(currentIndexRef.current - 1)
        } else if (key === 'R' || key === 'M') {
          toggleReviewMark()
        }
      }
    }

    const preventDefaultAction = (e) => {
      e.preventDefault()
      return false
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('contextmenu', preventDefaultAction)
    window.addEventListener('copy', preventDefaultAction)
    window.addEventListener('cut', preventDefaultAction)
    window.addEventListener('paste', preventDefaultAction)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('contextmenu', preventDefaultAction)
      window.removeEventListener('copy', preventDefaultAction)
      window.removeEventListener('cut', preventDefaultAction)
      window.removeEventListener('paste', preventDefaultAction)
    }
  }, [showConfirmModal, submitting, navigateToQuestion, handleSelectOption, toggleReviewMark])

  // --------------------------------------------------------------------------
  // 7. CRONÔMETRO REGRESSIVO GERAL
  // --------------------------------------------------------------------------
  const handleFinalSubmitRef = useRef(null)

  const isTimerRunning = timeLeft !== null && timeLeft > 0
  useEffect(() => {
    if (!isTimerRunning) return

    timerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current)
          if (handleFinalSubmitRef.current) {
            handleFinalSubmitRef.current(true)
          }
          return 0
        }

        if (prev === 600 && !tenMinAlertFiredRef.current) {
          tenMinAlertFiredRef.current = true
          setShowTenMinAlert(true)
          setTimeout(() => setShowTenMinAlert(false), 8000)
        }

        return prev - 1
      })
    }, 1000)

    return () => clearInterval(timerRef.current)
  }, [isTimerRunning])

  const formatCountdown = (seconds) => {
    if (seconds === null || seconds === undefined) return '--:--:--'
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = seconds % 60
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  // --------------------------------------------------------------------------
  // 8. FINALIZAÇÃO E SUBMISSÃO DA PROVA (BLINDAGEM SERVER-SIDE & RESILIÊNCIA)
  // --------------------------------------------------------------------------
  const handleFinalSubmit = useCallback(async (_isAutoSubmit = false) => {
    if (isSubmittingRef.current || submitting) return
    isSubmittingRef.current = true
    setSubmitting(true)

    try {
      const activeQ = questionsRef.current[currentIndexRef.current]
      if (activeQ) {
        const now = Date.now()
        const startTime = activeQuestionStartTimeRef.current || now
        const elapsed = Math.max(1, Math.round((now - startTime) / 1000))
        questionTimesRef.current[activeQ.id] = (questionTimesRef.current[activeQ.id] || 0) + elapsed
      }

      const totalTimeElapsed = totalDurationSecondsRef.current - (timeLeft || 0)

      // Monta as respostas do aluno
      const rawAnswersPayload = questionsRef.current.map(q => {
        const studentAns = answers[q.id]
        const hasSelected = studentAns && studentAns.selected !== null && studentAns.selected !== undefined
        const qIdStr = String(q.id || '')
        return {
          questao_id: qIdStr.startsWith('auto-') || qIdStr.startsWith('extra-') ? null : q.id,
          numero_questao: q.numero_questao,
          alternativa_selecionada: hasSelected ? studentAns.selected : null,
          tempo_gasto_segundos: questionTimesRef.current[q.id] || 0
        }
      })

      // 1. TENTA SUBMISSÃO ZERO-TRUST VIA RPC SEGURA NO POSTGRESQL
      let serverProcessed = false
      if (attemptId && profile?.id) {
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('finalizar_simulado_seguro', {
            p_attempt_id: attemptId,
            p_user_id: profile.id,
            p_respostas: rawAnswersPayload.filter(r => r.questao_id !== null),
            p_tempo_total: totalTimeElapsed,
            p_trocas_de_aba: blurCountRef.current,
            p_logs_antifraude: blurLogsRef.current
          })

          if (!rpcErr && rpcRes?.success) {
            serverProcessed = true
          } else if (rpcErr) {
            console.warn('RPC finalizar_simulado_seguro retornou erro, usando fallback seguro:', rpcErr)
          }
        } catch (e) {
          console.warn('Exceção ao chamar RPC finalizar_simulado_seguro:', e)
        }
      }

      // 2. FALLBACK RESILIENTE SE A RPC NÃO PROCESSOU (COMPATIBILIDADE GARANTIDA)
      if (!serverProcessed) {
        // Consulta o gabarito oficial EXCLUSIVAMENTE agora no envio final
        const { data: officialKeys } = await supabase
          .from('questoes')
          .select('id, resposta_correta')
          .eq('simulado_id', simuladoId)

        const keysMap = new Map((officialKeys || []).map(k => [k.id, k.resposta_correta]))

        const answersEvaluation = {}
        questionsRef.current.forEach(q => {
          const studentAns = answers[q.id]
          const hasSelected = studentAns && studentAns.selected !== null && studentAns.selected !== undefined
          const correctAns = keysMap.get(q.id)
          const isCorrect = hasSelected && correctAns !== undefined && studentAns.selected === correctAns
          const timeSpent = questionTimesRef.current[q.id] || 0

          answersEvaluation[q.id] = {
            selected: hasSelected ? studentAns.selected : null,
            correct: isCorrect,
            timeSpentSeconds: timeSpent
          }
        })

        const calculation = calculateExamScoreAndRewards({
          simulado,
          questions: questionsRef.current,
          answers: answersEvaluation,
          blurCount: blurCountRef.current,
          totalExamTimeSeconds: totalTimeElapsed
        })

        if (attemptId) {
          const respostasPayload = calculation.detailedQuestionsResult.map(res => {
            const qIdStr = String(res.questaoId || '')
            return {
              tentativa_id: attemptId,
              questao_id: qIdStr.startsWith('auto-') || qIdStr.startsWith('extra-') ? null : res.questaoId,
              usuario_id: profile?.id,
              numero_questao: res.numeroQuestao,
              alternativa_selecionada: res.alternativaMarcada,
              correta: res.correta,
              tempo_gasto_segundos: res.tempoGastoSegundos,
              suspeita_chute_rapido: res.suspeitaChuteRapido,
              answered_at: new Date().toISOString()
            }
          }).filter(r => r.questao_id !== null && r.usuario_id)

          if (respostasPayload.length > 0) {
            try {
              const { error: respErr } = await supabase
                .from('respostas_tentativa')
                .upsert(respostasPayload, { onConflict: 'tentativa_id,questao_id' })
              if (respErr) console.warn('Aviso ao salvar respostas individuais:', respErr)
            } catch (e) {
              console.warn('Exceção ao salvar respostas individuais:', e)
            }
          }

          try {
            const { error: attUpErr } = await supabase
              .from('tentativas_simulado')
              .update({
                acertos: calculation.correctCount,
                total_questoes: calculation.totalQuestions,
                tempo_gasto_segundos: totalTimeElapsed,
                pontuacao_base_total: calculation.rawCoinsEarned,
                penalidade_tempo_rapido: calculation.penaltyFastAnswersCoins,
                bonus_tempo: calculation.completionBonusCoins,
                trocas_de_aba: blurCountRef.current,
                suspeita_fraude: calculation.isSuspicious,
                moedas_ganhas: calculation.finalCoins,
                xp_ganho: calculation.finalXp,
                status: 'completed',
                logs_antifraude: blurLogsRef.current,
                concluido_em: new Date().toISOString()
              })
              .eq('id', attemptId)
            if (attUpErr) console.warn('Aviso ao atualizar tentativa:', attUpErr)
          } catch (e) {
            console.warn('Exceção ao atualizar tentativa:', e)
          }

          try {
            const { error: rpcErr } = await supabase.rpc('process_exam_rewards', {
              p_attempt_id: attemptId,
              p_user_id: profile?.id,
              p_coins: calculation.finalCoins,
              p_xp: calculation.finalXp
            })
            if (rpcErr) throw rpcErr
          } catch (rpcErr) {
            console.warn('RPC process_exam_rewards falhou ou não existe, atualizando profile:', rpcErr)
            if (profile?.id) {
              try {
                await supabase
                  .from('profiles')
                  .update({
                    moedas: (profile.moedas || 0) + calculation.finalCoins,
                    xp: (profile.xp || 0) + calculation.finalXp,
                    xp_mensal: (profile.xp_mensal || 0) + calculation.finalXp,
                    atualizado_em: new Date().toISOString()
                  })
                  .eq('id', profile.id)
              } catch (_) {}
            }
          }
        }
      }

      // Limpa com segurança o rascunho salvo localmente
      const draftKey = `simulado_draft_${attemptId || simuladoId}`
      localStorage.removeItem(draftKey)

      await refreshProfile()
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {})
      }
      navigate('results', { attemptId })
    } catch (err) {
      console.error('Erro na submissão da prova:', err)
      alert('Atenção: Não foi possível sincronizar sua prova com o servidor neste momento. Suas respostas continuam protegidas no rascunho local deste aparelho. Verifique sua conexão e tente finalizar novamente.')
      isSubmittingRef.current = false
      setSubmitting(false)
    }
  }, [submitting, answers, attemptId, simuladoId, profile?.id, profile?.moedas, profile?.xp, profile?.xp_mensal, simulado, timeLeft, navigate, refreshProfile])

  // Vincula a referência do handleFinalSubmit para chamadas pelo timer
  useEffect(() => {
    handleFinalSubmitRef.current = handleFinalSubmit
  }, [handleFinalSubmit])

  // --------------------------------------------------------------------------
  // 9. CÁLCULOS E RENDERIZAÇÃO
  // --------------------------------------------------------------------------
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 gap-4">
        <div className="w-14 h-14 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
        <p className="text-cyan-400 font-medium">Carregando simulado e preparando cartão resposta...</p>
      </div>
    )
  }

  if (!simulado || questions.length === 0) {
    return (
      <div className="text-center py-20 bg-slate-900/60 border border-slate-800 rounded-2xl p-8 max-w-xl mx-auto">
        <AlertTriangle className="w-12 h-12 text-yellow-400 mx-auto mb-3" />
        <h3 className="text-xl font-bold text-white mb-2">Simulado sem questões cadastradas</h3>
        <p className="text-slate-400 text-sm mb-6">
          Este simulado ainda não possui questões configuradas no sistema.
        </p>
        <button
          onClick={() => navigate('simulados')}
          className="px-6 py-2.5 bg-cyan-500 text-slate-950 font-bold rounded-xl hover:bg-cyan-400 transition-all"
        >
          Voltar para Lista de Simulados
        </button>
      </div>
    )
  }

  const answeredCount = Object.values(answers).filter(a => a?.selected !== null && a?.selected !== undefined).length
  const reviewCount = Object.values(answers).filter(a => a?.flaggedReview).length
  const unansweredCount = questions.length - answeredCount
  const currentQuestion = questions[currentIndex] || questions[0]

  const isLastTenMinutes = timeLeft !== null && timeLeft <= 600
  const isUrgent = timeLeft !== null && timeLeft <= 300

  // Filtra as questões exibidas no cartão resposta
  const filteredQuestions = questions.map((q, idx) => ({ q, idx })).filter(({ q }) => {
    const qAns = answers[q.id]
    const hasAnswered = qAns?.selected !== null && qAns?.selected !== undefined
    const isReview = Boolean(qAns?.flaggedReview)

    if (gridFilter === 'answered') return hasAnswered
    if (gridFilter === 'unanswered') return !hasAnswered
    if (gridFilter === 'review') return isReview
    return true
  })

  // Classes do container principal: se em fullscreen, ocupa 100vh e 100vw fixo na tela
  const containerClasses = isFullscreen
    ? "fixed inset-0 z-50 bg-[#070a12] w-screen h-screen flex flex-col p-2 sm:p-3 overflow-hidden select-none"
    : "select-none flex flex-col w-full h-[calc(100vh-6.5rem)] min-h-[640px] overflow-hidden"

  return (
    <div 
      ref={examContainerRef}
      className={containerClasses}
      style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
    >
      {/* BANNER DE AVISO DE CONEXÃO OFFLINE */}
      {!isOnline && (
        <div className="bg-amber-500/20 border border-amber-500/40 text-amber-200 px-4 py-2 mb-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 animate-pulse shrink-0">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <span>Você está offline. Suas respostas continuam protegidas localmente e serão sincronizadas assim que a conexão retornar!</span>
        </div>
      )}

      {/* TOAST DE SESSÃO RECUPERADA */}
      {draftRestoredToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-950/95 border border-emerald-500/50 text-emerald-200 px-4 py-3 rounded-2xl shadow-2xl backdrop-blur-md flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <div className="text-xs">
            <span className="font-bold block">Progresso Restaurado com Segurança</span>
            <span>Suas respostas salvas localmente foram recuperadas.</span>
          </div>
        </div>
      )}

      {/* ALERTA VISUAL DE BLUR / SAÍDA DE TELA */}
      {blurWarning && (
        <div className="fixed top-4 right-4 z-50 bg-red-950/95 border border-red-500/50 text-red-200 px-4 py-3 rounded-2xl shadow-2xl backdrop-blur-md flex items-center gap-3 animate-in fade-in slide-in-from-top-4">
          <ShieldAlert className="w-5 h-5 text-red-400 animate-pulse" />
          <div className="text-xs">
            <span className="font-bold block">Atenção: Troca de foco detectada!</span>
            <span>Esta ocorrência foi auditada pelo algoritmo antifraude ({blurCount}ª ocorrência).</span>
          </div>
        </div>
      )}

      {/* CABEÇALHO COMPACTO DO SIMULADO */}
      <header className="bg-slate-900/90 border border-slate-800 rounded-2xl px-4 py-2.5 mb-2.5 shadow-xl backdrop-blur-md shrink-0 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px] sm:max-w-xs md:max-w-md">
              {simulado.titulo}
            </h1>
            <p className="text-[10px] text-slate-400 truncate">
              {questions.length} questões • {answeredCount} marcadas ({Math.round((answeredCount / questions.length) * 100)}%)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Indicador de Auto-Save Local */}
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-950/60 border border-slate-800 text-[10px] text-emerald-400 font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Auto-Save Ativo</span>
          </div>
          {/* Status do Modo Kiosk (Tela Cheia) */}
          <button
            type="button"
            onClick={requestKioskFullscreen}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
              isFullscreen
                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse'
            }`}
            title={isFullscreen ? 'Modo Tela Cheia Ativo' : 'Clique para entrar em Tela Cheia'}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isFullscreen ? 'Kiosk Ativo' : 'Tela Cheia'}</span>
          </button>

          {/* Indicador discreto de trocas de aba */}
          {blurCount > 0 && (
            <div className="hidden sm:flex items-center gap-1 px-2 py-1 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-medium">
              <ShieldAlert className="w-3 h-3" />
              <span>{blurCount} {blurCount === 1 ? 'alerta' : 'alertas'}</span>
            </div>
          )}

          {/* Cronômetro Regressivo Discreto */}
          <div className="flex items-center gap-1 bg-slate-950/70 rounded-xl border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setHideTimer(prev => !prev)}
              className="p-1 text-slate-400 hover:text-slate-200 transition-colors"
              title={hideTimer ? 'Exibir cronômetro' : 'Ocultar cronômetro'}
            >
              {hideTimer ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>

            <div className={`flex items-center gap-1 px-2 py-0.5 rounded-lg font-mono font-bold text-xs sm:text-sm ${
              isUrgent
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40 animate-pulse'
                : isLastTenMinutes
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-cyan-500/10 text-cyan-300'
            }`}>
              <Clock className="w-3.5 h-3.5" />
              <span>{hideTimer ? '••:••:••' : formatCountdown(timeLeft)}</span>
            </div>
          </div>

          {/* Botão de Finalizar / Entregar Prova */}
          <button
            onClick={() => setShowConfirmModal(true)}
            disabled={submitting}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-slate-950 font-bold text-xs rounded-xl transition-all shadow-md active:scale-95 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Entregar Prova</span>
          </button>
        </div>
      </header>

      {/* ÁREA PRINCIPAL: SPLIT-SCREEN RESPONSIVO E COM CONTROLE DE OVERFLOW */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch h-full overflow-hidden">
        
        {/* LADO ESQUERDO: VISUALIZADOR NATIVO PDF.JS */}
        <div className={`${expandedView === 'cartao' ? 'hidden' : expandedView === 'pdf' ? 'lg:col-span-12' : 'lg:col-span-7 xl:col-span-8'} bg-slate-900/60 border border-slate-800 rounded-2xl p-2.5 flex flex-col h-full overflow-hidden shadow-xl backdrop-blur-md`}>
          <div className="flex-1 min-h-0 w-full h-full overflow-hidden rounded-xl bg-slate-950/80 border border-slate-800/80 relative flex flex-col">
            {pdfExpirado(simulado) ? (
              <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 gap-2">
                <span className="text-3xl">🗑️</span>
                <p className="text-sm font-bold text-white">O PDF desta prova expirou</p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Os PDFs ficam disponíveis por 3 dias após o envio e depois são apagados automaticamente.
                </p>
              </div>
            ) : pdfDisponivel(simulado) ? (
              <PdfCanvasViewer
                url={simulado.pdf_url}
                title={simulado.pdf_nome || simulado.titulo}
                initialZoom={pdfZoom / 100}
                onFullscreenToggle={() => setExpandedView(prev => prev === 'pdf' ? 'split' : 'pdf')}
                isFullscreen={expandedView === 'pdf'}
              />
            ) : (
              // Modo Caderno Digital se não houver PDF anexado
              <div className="w-full h-full overflow-y-auto p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-block px-3 py-1 bg-cyan-500/10 border border-cyan-500/20 rounded-lg text-cyan-400 text-xs font-semibold">
                    Questão {currentIndex + 1} de {questions.length}
                  </span>
                  <span className="text-xs text-slate-400">Modo Caderno Digital</span>
                </div>
                <div className="text-slate-100 text-base leading-relaxed whitespace-pre-wrap font-sans">
                  {currentQuestion?.enunciado || 'Caderno oficial da questão. Marque a alternativa correspondente no Cartão Resposta ao lado.'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* LADO DIREITO: CARTÃO RESPOSTA REDESENHADO (VERTICAL + BOTÃO + RESPOSTAS) */}
        <div className={`${expandedView === 'pdf' ? 'hidden' : expandedView === 'cartao' ? 'lg:col-span-12' : 'lg:col-span-5 xl:col-span-4'} bg-slate-900/95 border border-slate-800 rounded-2xl p-3.5 flex flex-col h-full overflow-hidden shadow-xl backdrop-blur-md`}>
          
          {/* CABEÇALHO DO CARTÃO RESPOSTA & AÇÕES */}
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 mb-2.5 shrink-0">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                <span>📋 Cartão Resposta</span>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-[10px] font-bold">
                  {answeredCount}/{questions.length} marcadas
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-1.5 relative">
              {/* Botão de Marcar Revisão */}
              <button
                type="button"
                onClick={() => toggleReviewMark()}
                className={`p-1.5 rounded-xl text-xs flex items-center gap-1 transition-all ${
                  answers[currentQuestion?.id]?.flaggedReview
                    ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title="Marcar questão atual para revisão (Atalho: R)"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{answers[currentQuestion?.id]?.flaggedReview ? 'Marcada' : 'Revisar'}</span>
              </button>
            </div>
          </div>

          {/* BARRA DE NAVEGAÇÃO RÁPIDA (ANTERIOR / PRÓXIMA) */}
          <div className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl p-2 mb-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigateToQuestion(currentIndex - 1)}
              disabled={currentIndex === 0}
              className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-slate-900 rounded-lg text-xs font-bold text-slate-300 flex items-center gap-1 transition-all"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>

            <span className="text-xs font-bold text-cyan-400 font-mono">
              Questão {(currentIndex + 1).toString().padStart(2, '0')} de {questions.length.toString().padStart(2, '0')}
            </span>

            <button
              type="button"
              onClick={() => navigateToQuestion(currentIndex + 1)}
              disabled={currentIndex >= questions.length - 1}
              className="py-1.5 px-3 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 disabled:opacity-30 rounded-lg text-xs font-bold flex items-center gap-1 transition-all border border-cyan-500/30"
            >
              <span>Próxima</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* FILTROS DA GRADE DE QUESTÕES */}
          <div className="flex items-center gap-1 pb-2 mb-2 border-b border-slate-800/80 overflow-x-auto text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setGridFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all whitespace-nowrap ${
                gridFilter === 'all'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Todas ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setGridFilter('answered')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all whitespace-nowrap ${
                gridFilter === 'answered'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Marcadas ({answeredCount})
            </button>
            <button
              type="button"
              onClick={() => setGridFilter('unanswered')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all whitespace-nowrap ${
                gridFilter === 'unanswered'
                  ? 'bg-slate-700 text-slate-200 border border-slate-600'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pendentes ({unansweredCount})
            </button>
            <button
              type="button"
              onClick={() => setGridFilter('review')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all whitespace-nowrap ${
                gridFilter === 'review'
                  ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Revisar ({reviewCount})
            </button>
          </div>

          {/* FOLHA / GRADE DO CARTÃO RESPOSTA (TOPO = NÚMERO | BASE = VERTICAL A-E) */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pr-1 space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {filteredQuestions.map(({ q, idx }) => {
                const qAns = answers[q.id]
                const selectedOpt = qAns?.selected
                const isSelected = selectedOpt !== null && selectedOpt !== undefined
                const isReview = Boolean(qAns?.flaggedReview)
                const isCurrent = idx === currentIndex

                return (
                  <div
                    key={q.id}
                    id={`cartao-q-${idx}`}
                    className={`rounded-2xl p-2.5 flex flex-col items-center justify-between border transition-all ${
                      isCurrent
                        ? 'bg-cyan-950/40 border-cyan-400/80 ring-2 ring-cyan-400/30 shadow-lg shadow-cyan-950/50'
                        : isSelected
                        ? 'bg-slate-950/80 border-slate-700/80 hover:border-slate-600'
                        : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    {/* TOPO: NÚMERO DA QUESTÃO */}
                    <div 
                      onClick={() => navigateToQuestion(idx)}
                      className="w-full flex items-center justify-between cursor-pointer pb-2 mb-2 border-b border-slate-800/60"
                      title={`Selecionar Questão ${idx + 1}`}
                    >
                      <div className="flex items-center gap-1">
                        <span className={`text-[11px] font-black font-mono ${isCurrent ? 'text-cyan-300' : 'text-slate-200'}`}>
                          Q. {(idx + 1).toString().padStart(2, '0')}
                        </span>
                        {isReview && (
                          <span className="w-2 h-2 rounded-full bg-yellow-400" title="Marcada para revisão" />
                        )}
                      </div>

                      {isSelected && (
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-black font-mono bg-cyan-400 text-slate-950 shadow-sm">
                          {String.fromCharCode(65 + selectedOpt)}
                        </span>
                      )}
                    </div>

                    {/* BASE: ALTERNATIVAS A, B, C, D, E EM SENTIDO VERTICAL */}
                    <div className="w-full flex flex-col gap-1.5">
                      {['A', 'B', 'C', 'D', 'E'].map((letter, optIdx) => {
                        const isOptActive = selectedOpt === optIdx

                        return (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => {
                              handleSelectOption(q.id, optIdx)
                              if (currentIndex !== idx) {
                                navigateToQuestion(idx)
                              }
                            }}
                            className={`w-full h-8 rounded-xl font-bold text-xs flex items-center justify-center transition-all ${
                              isOptActive
                                ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-black shadow-md shadow-cyan-500/30 scale-102 ring-1 ring-cyan-300'
                                : 'bg-slate-900/90 border border-slate-800 text-slate-300 hover:bg-cyan-500/10 hover:border-cyan-500/30 hover:text-white active:scale-95'
                            }`}
                          >
                            <span className="font-mono">{letter}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {filteredQuestions.length === 0 && (
              <div className="text-center py-10 text-xs text-slate-500">
                Nenhuma questão nesta categoria de filtro.
              </div>
            )}
          </div>
        </div>

      </div>

      {/* MODAL DE CONFIRMAÇÃO DE ENTREGA DE PROVA */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Finalizar Simulado?</h3>
                <p className="text-xs text-slate-400">Confira o resumo do seu preenchimento antes do envio</p>
              </div>
            </div>

            <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>Total de Questões:</span>
                <span className="font-bold text-white">{questions.length}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Questões Respondidas:</span>
                <span className="font-bold text-cyan-400">{answeredCount}</span>
              </div>
              {unansweredCount > 0 && (
                <div className="flex justify-between text-amber-300">
                  <span>Questões em Branco:</span>
                  <span className="font-bold">{unansweredCount}</span>
                </div>
              )}
              {reviewCount > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>Marcadas para Revisão:</span>
                  <span className="font-bold text-yellow-400">{reviewCount}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-300">
                <span>Tempo Restante:</span>
                <span className="font-bold text-purple-400">{formatCountdown(timeLeft)}</span>
              </div>
              {blurCount > 0 && (
                <div className="flex justify-between text-red-300 pt-2 border-t border-slate-800">
                  <span>Trocas de foco registradas:</span>
                  <span className="font-bold">{blurCount}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-sm transition-all"
              >
                Voltar e Revisar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmModal(false)
                  handleFinalSubmit(false)
                }}
                disabled={submitting}
                className="flex-1 py-2.5 px-4 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg active:scale-95 disabled:opacity-50"
              >
                {submitting ? 'Enviando...' : 'Confirmar Envio'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL BLOQUEANTE DE MODO TELA CHEIA (KIOSK MODE ANTIFRAUDE) */}
      {!isFullscreen && !loading && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-2xl shadow-amber-950/40 animate-in zoom-in-95">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-white">Modo Tela Cheia Obrigatório</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Para garantir a integridade da prova e a validação de suas moedas e XP, este simulado opera em <strong>Modo Kiosk (Tela Cheia)</strong>.
              </p>
            </div>

            {fullscreenExitCount > 0 ? (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300">
                ⚠️ <strong>Alerta Antifraude:</strong> Detectadas <strong>{fullscreenExitCount}</strong> saídas da tela cheia. Cada interrupção é auditada pelo sistema.
              </div>
            ) : (
              <div className="p-3 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-xs text-cyan-300">
                🔒 Bloqueio de atalhos, cópia de texto e menus do navegador ativado para sua segurança.
              </div>
            )}

            <div className="pt-2">
              <button
                type="button"
                onClick={requestKioskFullscreen}
                className="w-full py-3 bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-sm rounded-xl transition-all shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2"
              >
                <Maximize2 className="w-4 h-4" />
                <span>{fullscreenExitCount > 0 ? 'Retornar à Tela Cheia' : 'Iniciar Prova em Tela Cheia'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
