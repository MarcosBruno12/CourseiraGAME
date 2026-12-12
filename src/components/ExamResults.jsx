import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { juntarGabarito } from '../lib/gabarito'
import { useApp } from '../App'
import { 
  Trophy, CheckCircle2, XCircle, Clock, ShieldAlert, 
  Coins, Sparkles, AlertTriangle, ArrowRight, RotateCcw,
  Check, X, Award, ShieldCheck, Zap, Info, Filter
} from 'lucide-react'

export default function ExamResults({ attemptId }) {
  const { navigate } = useApp()
  const [attempt, setAttempt] = useState(null)
  const [detailedAnswers, setDetailedAnswers] = useState([])
  const [loading, setLoading] = useState(true)
  const [questionFilter, setQuestionFilter] = useState('all') // 'all', 'correct', 'wrong'

  useEffect(() => {
    loadResults()
  }, [attemptId])

  const loadResults = async () => {
    try {
      setLoading(true)
      const { data: att, error: attErr } = await supabase
        .from('tentativas_simulado')
        .select('*, simulados(titulo, materia, duracao_minutos, moedas_recompensa, xp_recompensa)')
        .eq('id', attemptId)
        .single()

      if (attErr) throw attErr

      const { data: ans, error: ansErr } = await supabase
        .from('respostas_tentativa')
        .select('*, questoes(numero_questao, enunciado)')
        .eq('tentativa_id', attemptId)
        .order('numero_questao', { ascending: true })

      if (ansErr) throw ansErr
      setAttempt(att)
      setDetailedAnswers(await juntarGabarito(ans || [], att?.simulado_id))
    } catch (err) {
      console.error('Erro ao carregar resultados:', err)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 gap-4">
        <div className="w-14 h-14 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
        <p className="text-cyan-400 font-medium">Calculando gabarito, recompensas e relatório antifraude...</p>
      </div>
    )
  }

  if (!attempt) {
    return (
      <div className="text-center py-20 bg-slate-900/60 border border-slate-800 rounded-2xl p-8 max-w-md mx-auto">
        <p className="text-slate-400 mb-4">Resultado da prova não encontrado.</p>
        <button 
          onClick={() => navigate('dashboard')} 
          className="px-6 py-2.5 bg-cyan-500 text-slate-950 font-bold rounded-xl"
        >
          Voltar ao Início
        </button>
      </div>
    )
  }

  const percent = attempt.total_questoes > 0
    ? Math.round((attempt.acertos / attempt.total_questoes) * 100)
    : 0

  const grade = percent >= 80 ? 'A' : percent >= 60 ? 'B' : percent >= 40 ? 'C' : 'D'
  const gradeColor = {
    'A': 'from-emerald-400 to-green-500 text-emerald-400',
    'B': 'from-blue-400 to-cyan-500 text-cyan-400',
    'C': 'from-yellow-400 to-orange-500 text-yellow-400',
    'D': 'from-rose-500 to-red-500 text-rose-400',
  }

  const formatSeconds = (s) => {
    if (!s) return '0s'
    const m = Math.floor(s / 60)
    const sec = s % 60
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`
  }

  const avgSecondsPerQ = Math.round((attempt.tempo_gasto_segundos || 0) / (attempt.total_questoes || 1))
  const isSuspicious = attempt.suspeita_fraude || (attempt.trocas_de_aba > 5)

  // Filtragem das questões na tabela
  const filteredQuestions = detailedAnswers.filter(ans => {
    if (questionFilter === 'correct') return ans.correta
    if (questionFilter === 'wrong') return !ans.correta
    return true
  })

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in pb-16">
      
      {/* CARD PRINCIPAL DE RESULTADO & NOTA */}
      <div className="relative overflow-hidden bg-slate-900/80 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center shadow-2xl backdrop-blur-xl">
        <div className="absolute -top-32 -right-32 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-32 w-80 h-80 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <div className="inline-flex p-4 rounded-2xl bg-slate-800/80 border border-slate-700/60 mb-3 shadow-inner">
            <Trophy className="w-10 h-10 text-yellow-400" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-white mb-1">
            {attempt.simulados?.titulo || 'Resultado do Simulado'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mb-6">
            {attempt.simulados?.materia} • Concluído com correção automática imediata
          </p>

          <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-10 mb-2">
            {/* Círculo com nota conceitual e percentual */}
            <div className="inline-flex items-center justify-center w-32 h-32 rounded-full bg-slate-950/80 border-4 border-slate-800 shadow-inner">
              <div className="text-center">
                <span className={`text-4xl font-black bg-gradient-to-r ${gradeColor[grade]} bg-clip-text text-transparent block leading-none`}>
                  {grade}
                </span>
                <span className="text-xs font-semibold text-slate-400 mt-1 block font-mono">{percent}%</span>
              </div>
            </div>

            {/* Resumo das métricas */}
            <div className="text-left space-y-2">
              <div className="text-sm text-slate-300">
                Desempenho: <strong className="text-white text-base font-bold">{attempt.acertos} de {attempt.total_questoes}</strong> acertos
              </div>
              <div className="text-sm text-slate-400">
                Tempo total: <strong className="text-cyan-300 font-mono">{formatSeconds(attempt.tempo_gasto_segundos)}</strong>
                <span className="text-xs text-slate-500 ml-1.5">(Média: {avgSecondsPerQ}s/questão)</span>
              </div>

              {/* Status de Auditoria Antifraude */}
              <div className="pt-1">
                {attempt.refeita && (
                  <div className="inline-flex items-center gap-2 px-3 py-1 mb-2 rounded-xl bg-slate-700/40 border border-slate-600/60 text-slate-300 text-xs font-semibold">
                    <Info className="w-4 h-4 text-slate-300" />
                    <span>Prova refeita: corrigida normalmente, sem moedas, XP, meta ou ranking</span>
                  </div>
                )}
                {isSuspicious ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span>Auditoria: Sinalizado por comportamento anômalo</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Auditoria: Simulado verificado e aprovado</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CARDS DE RESUMO DE PONTUAÇÃO & RECOMPENSAS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 text-center">
          <div className="text-2xl mb-1">🪙</div>
          <div className="text-2xl font-black text-yellow-400 font-mono">+{attempt.moedas_ganhas || 0}</div>
          <div className="text-xs text-slate-400 mt-0.5">Moedas Creditadas</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 text-center">
          <div className="text-2xl mb-1">⚡</div>
          <div className="text-2xl font-black text-cyan-400 font-mono">+{attempt.xp_ganho || 0}</div>
          <div className="text-xs text-slate-400 mt-0.5">XP Concedido</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 text-center">
          <div className="text-2xl mb-1">🎯</div>
          <div className="text-2xl font-black text-emerald-400 font-mono">{percent}%</div>
          <div className="text-xs text-slate-400 mt-0.5">Taxa de Acertos</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 text-center">
          <div className="text-2xl mb-1">⏱️</div>
          <div className="text-2xl font-black text-purple-400 font-mono">{formatSeconds(avgSecondsPerQ)}</div>
          <div className="text-xs text-slate-400 mt-0.5">Média / Questão</div>
        </div>
      </div>

      {/* EXTRATO TRANSPARENTE DE CÁLCULO DE GANHOS (TRANSPARÊNCIA TOTAL) */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-xl backdrop-blur-md space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <Sparkles className="w-5 h-5 text-yellow-400" />
          <h2 className="text-base font-bold text-white">Extrato Transparente de Ganhos</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5 space-y-2">
            <div className="font-semibold text-slate-200 flex justify-between">
              <span>Pontuação Base (Proporcional aos acertos):</span>
              <span className="font-mono text-white font-bold">{attempt.pontuacao_base_total || 0} moedas</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Calculada com base na razão de acertos sobre o total de questões.
            </p>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5 space-y-2">
            <div className="font-semibold text-slate-200 flex justify-between">
              <span>Bônus de Tempo Ideal & Rendimento:</span>
              <span className="font-mono text-emerald-400 font-bold">+{attempt.bonus_tempo || 0} moedas</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              {attempt.bonus_tempo > 0
                ? 'Concedido por concluir em janela de tempo saudável com acertos >= 70%.'
                : 'Não atingiu taxa de acerto >= 70% ou janela de tempo qualificada.'}
            </p>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5 space-y-2">
            <div className="font-semibold text-slate-200 flex justify-between">
              <span>Penalidade por Chutes Rápidos (&lt;15s):</span>
              <span className={`font-mono font-bold ${attempt.penalidade_tempo_rapido > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                -{attempt.penalidade_tempo_rapido || 0} moedas
              </span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Questões com acerto respondidas em menos de 15 segundos têm moedas reduzidas por suspeita de chute ou consulta rápida.
            </p>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5 space-y-2">
            <div className="font-semibold text-slate-200 flex justify-between">
              <span>Trocas de Aba (Blur):</span>
              <span className={`font-mono font-bold ${attempt.trocas_de_aba > 2 ? 'text-rose-400' : 'text-slate-400'}`}>
                {attempt.trocas_de_aba || 0} saída(s)
              </span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              {attempt.trocas_de_aba > 5
                ? 'Alerta alto: dedução de 40% das moedas por múltiplas saídas da prova.'
                : attempt.trocas_de_aba > 2
                ? 'Alerta moderado: dedução de 15% das moedas aplicada.'
                : 'Dentro da tolerância saudável do navegador.'}
            </p>
          </div>
        </div>
      </div>

      {/* RELATÓRIO DETALHADO QUESTÃO POR QUESTÃO */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 shadow-xl backdrop-blur-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold text-white">Detalhamento Questão por Questão</h3>
            <p className="text-xs text-slate-400">Confira a alternativa oficial cadastrada versus sua resposta</p>
          </div>

          {/* Filtro de Questões */}
          <div className="flex items-center gap-1.5 bg-slate-950/70 border border-slate-800 p-1 rounded-xl text-xs">
            <button
              onClick={() => setQuestionFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                questionFilter === 'all' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              Todas ({detailedAnswers.length})
            </button>
            <button
              onClick={() => setQuestionFilter('correct')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                questionFilter === 'correct' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              Acertos ({attempt.acertos})
            </button>
            <button
              onClick={() => setQuestionFilter('wrong')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                questionFilter === 'wrong' ? 'bg-rose-500/20 text-rose-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              Erros ({attempt.total_questoes - attempt.acertos})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400 uppercase">
                <th className="pb-3 pr-4">Questão</th>
                <th className="pb-3 pr-4">Sua Resposta</th>
                <th className="pb-3 pr-4">Gabarito Oficial</th>
                <th className="pb-3 pr-4">Resultado</th>
                <th className="pb-3 pr-4">Tempo Gasto</th>
                <th className="pb-3">Auditoria</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredQuestions.map((ans, idx) => {
                const qNum = ans.numero_questao || ans.questoes?.numero_questao || (idx + 1)
                const markedLetter = ans.alternativa_selecionada !== null && ans.alternativa_selecionada !== undefined
                  ? String.fromCharCode(65 + ans.alternativa_selecionada)
                  : '-'
                const correctLetter = ans.questoes?.resposta_correta !== undefined
                  ? String.fromCharCode(65 + ans.questoes.resposta_correta)
                  : '?'
                const isCorrect = ans.correta
                const isTooFast = (ans.tempo_gasto_segundos || 0) < 15 && isCorrect

                return (
                  <tr key={ans.id || idx} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 pr-4 font-bold text-slate-200">
                      Questão {qNum}
                    </td>
                    <td className="py-3.5 pr-4 font-mono font-bold text-cyan-300">
                      {markedLetter}
                    </td>
                    <td className="py-3.5 pr-4 font-mono font-bold text-slate-300">
                      {correctLetter}
                    </td>
                    <td className="py-3.5 pr-4">
                      {isCorrect ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Correta
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-lg">
                          <XCircle className="w-3.5 h-3.5" /> Incorreta
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-xs font-mono text-slate-300">
                      {formatSeconds(ans.tempo_gasto_segundos)}
                    </td>
                    <td className="py-3.5 text-xs">
                      {isTooFast ? (
                        <span className="inline-flex items-center gap-1 text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" /> Chute rápido (&lt;15s)
                        </span>
                      ) : (ans.tempo_gasto_segundos >= 40 && isCorrect) ? (
                        <span className="inline-flex items-center gap-1 text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded-lg font-medium">
                          <Sparkles className="w-3.5 h-3.5" /> Raciocínio Profundo
                        </span>
                      ) : (
                        <span className="text-slate-500">Normal</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filteredQuestions.length === 0 && (
            <div className="text-center py-8 text-xs text-slate-500">
              Nenhuma questão encontrada com o filtro selecionado.
            </div>
          )}
        </div>
      </div>

      {/* BOTÕES DE NAVEGAÇÃO FINAL */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          onClick={() => navigate('simulados')}
          className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl text-xs sm:text-sm transition-all"
        >
          Ver Mais Simulados
        </button>
        <button
          onClick={() => navigate('dashboard')}
          className="px-6 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold rounded-xl text-xs sm:text-sm transition-all shadow-lg shadow-cyan-500/20"
        >
          Ir para o Dashboard
        </button>
      </div>
    </div>
  )
}
