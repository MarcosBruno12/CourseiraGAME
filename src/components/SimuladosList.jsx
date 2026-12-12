import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'
import { 
  FileText, Clock, Coins, Sparkles, CheckCircle2, Lock, 
  Play, AlertCircle, Info, X
} from 'lucide-react'

export default function SimuladosList() {
  const { profile, navigate } = useApp()
  const [simulados, setSimulados] = useState([])
  const [userAttempts, setUserAttempts] = useState({})
  const [loading, setLoading] = useState(true)
  const [startingExam, setStartingExam] = useState(null)
  const [error, setError] = useState('')
  const [selectedSimRulesModal, setSelectedSimRulesModal] = useState(null)

  const loadSimuladosAndAttempts = useCallback(async () => {
    try {
      setLoading(true)
      // Carrega simulados ativos
      const { data: sims, error: simErr } = await supabase
        .from('simulados')
        .select('*, questoes(id)')
        .order('created_at', { ascending: false })

      if (simErr) throw simErr

      // Carrega tentativas anteriores do usuário logado para aplicar trava de tentativa única
      let attemptsMap = {}
      if (profile?.id) {
        const { data: atts } = await supabase
          .from('tentativas_simulado')
          .select('*')
          .eq('usuario_id', profile.id)
          .order('concluido_em', { ascending: false })

        if (atts) {
          atts.forEach(a => {
            // Guarda a última tentativa de cada simulado, preferindo a concluída
            // (tentativas não terminadas não contam como prova feita)
            const atual = attemptsMap[a.simulado_id]
            if (!atual || (atual.status !== 'completed' && a.status === 'completed')) {
              attemptsMap[a.simulado_id] = a
            }
          })
        }
      }

      setSimulados(sims || [])
      setUserAttempts(attemptsMap)
    } catch (err) {
      console.error('Erro ao carregar simulados:', err)
      setError('Não foi possível carregar a lista de simulados.')
    } finally {
      setLoading(false)
    }
  }, [profile?.id])

  useEffect(() => {
    loadSimuladosAndAttempts()
  }, [loadSimuladosAndAttempts])

  const handleStartExam = async (sim) => {
    setStartingExam(sim.id)
    setError('')

    try {
      // 1. Verifica se já realizou e se não tem permissão para refazer
      const prevAttempt = userAttempts[sim.id]
      if (prevAttempt && prevAttempt.status === 'completed' && !prevAttempt.permitir_refazer) {
        setError('Você já realizou este simulado. Cada prova só pode ser realizada 1 vez (solicite ao professor/admin se precisar refazer).')
        setStartingExam(null)
        return
      }

      // 2. Cria a tentativa pelo banco, que aplica a regra de 1 tentativa
      //    (ou a liberação do admin) mesmo que alguém pule esta tela
      const { data: newAttemptId, error: createErr } = await supabase
        .rpc('iniciar_simulado', { p_simulado_id: sim.id })

      if (createErr) throw createErr

      navigate('exam', { simuladoId: sim.id, attemptId: newAttemptId })
    } catch (err) {
      console.error('Erro ao iniciar:', err)
      setError(err.message || 'Erro ao inicializar o simulado.')
    } finally {
      setStartingExam(null)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 gap-4">
        <div className="w-12 h-12 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
        <p className="text-cyan-400 font-medium text-sm">Carregando simulados disponíveis...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-12 animate-in fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">Simulados Oficiais</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Cadernos de prova com cronômetro integrado, cartão resposta digital e auditoria inteligente
          </p>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-rose-300 text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 flex-shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {simulados.map(sim => {
          const attempt = userAttempts[sim.id]
          const isCompleted = attempt && attempt.status === 'completed'
          const canRetake = attempt && attempt.permitir_refazer
          const isLocked = isCompleted && !canRetake
          const totalQ = sim.total_questoes || sim.questoes?.length || 0

          const baseCoins = sim.moedas_recompensa || 100
          const xpPorQuestao = sim.xp_recompensa || 30
          const maxPotentialCoins = Math.round(baseCoins * 1.25)
          const maxPotentialXp = Math.round(xpPorQuestao * totalQ * 1.25)

          return (
            <div 
              key={sim.id}
              className={`bg-slate-900/70 border rounded-3xl p-6 flex flex-col justify-between transition-all duration-300 hover:shadow-xl ${
                isLocked
                  ? 'border-slate-800 opacity-90'
                  : 'border-slate-800 hover:border-cyan-500/40 shadow-slate-950/50'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs px-3 py-1 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-bold">
                    {sim.materia}
                  </span>
                  <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{sim.duracao_minutos || 180} min</span>
                  </span>
                </div>

                <h3 className="font-extrabold text-white text-lg leading-snug mb-2">
                  {sim.titulo}
                </h3>
                <p className="text-xs text-slate-400 line-clamp-2 mb-4">
                  {sim.descricao || 'Simulado completo com visualizador de caderno e cartão resposta oficial.'}
                </p>

                {/* Métricas e Potencial Máximo de Ganhos (Requisito 3) */}
                <div className="bg-slate-950/70 rounded-2xl p-4 border border-slate-800/80 space-y-2.5 text-xs mb-5">
                  <div className="flex justify-between items-center text-slate-300">
                    <span>Extensão:</span>
                    <span className="font-bold text-white">{totalQ} questões</span>
                  </div>

                  <div className="flex justify-between items-center text-slate-300 pt-1 border-t border-slate-800/60">
                    <span className="flex items-center gap-1.5">
                      <span>Potencial Máximo de Moedas:</span>
                    </span>
                    <span className="font-bold text-yellow-400 font-mono text-sm">
                      🪙 até {maxPotentialCoins}
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <span>Potencial Máximo de XP:</span>
                    </span>
                    <span className="font-bold text-cyan-400 font-mono text-sm">
                      ⚡ até {maxPotentialXp} XP
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedSimRulesModal(sim)}
                    className="w-full mt-1 pt-2 border-t border-slate-800/60 text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center justify-center gap-1 font-semibold transition-colors"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>Ver detalhes do cálculo de pontuação</span>
                  </button>
                </div>

                {/* Status da tentativa anterior (Regra de 1 tentativa com liberação pelo admin) */}
                {isCompleted && (
                  <div className={`p-3 rounded-xl border text-xs mb-4 flex items-center gap-2.5 ${
                    canRetake
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800/60 border-slate-700/60 text-slate-300'
                  }`}>
                    {canRetake ? (
                      <>
                        <Sparkles className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <div>
                          <span className="font-bold block">Nova tentativa liberada!</span>
                          O administrador autorizou você a refazer esta prova.
                        </div>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <div>
                          <span className="font-bold block text-white">
                            Prova Concluída ({attempt.acertos}/{attempt.total_questoes} acertos)
                          </span>
                          <span className="text-[11px] text-slate-400">Limite de 1 tentativa aplicado.</span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Botão de Iniciar Prova */}
              <div className="pt-2">
                {isLocked ? (
                  <button
                    disabled
                    className="w-full py-3 bg-slate-800/60 text-slate-500 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 cursor-not-allowed border border-slate-800"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Prova Já Realizada</span>
                  </button>
                ) : (
                  <button
                    onClick={() => handleStartExam(sim)}
                    disabled={startingExam === sim.id}
                    className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-cyan-500/20 active:scale-98 disabled:opacity-50"
                  >
                    <Play className="w-4 h-4 fill-slate-950" />
                    <span>{startingExam === sim.id ? 'Iniciando Simulado...' : canRetake ? 'Refazer Simulado' : 'Iniciar Simulado'}</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {simulados.length === 0 && (
        <div className="text-center py-20 bg-slate-900/40 border border-slate-800 rounded-3xl p-8 max-w-md mx-auto">
          <FileText className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="font-bold text-white text-base mb-1">Nenhum simulado disponível</h3>
          <p className="text-slate-400 text-xs">
            Aguarde o administrador cadastrar novas provas no painel.
          </p>
        </div>
      )}

      {/* MODAL DE TRANSPARÊNCIA DE REGRAS E GANHOS (Requisito 3) */}
      {selectedSimRulesModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center text-yellow-400">
                  <Coins className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Regras de Ganhos & Antifraude</h3>
                  <p className="text-xs text-slate-400">{selectedSimRulesModal.titulo}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedSimRulesModal(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-300">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-cyan-300 flex justify-between">
                  <span>1. Pontuação Base Proporcional</span>
                  <span className="font-mono text-white">Até {selectedSimRulesModal.moedas_recompensa || 100} 🪙</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  Cada questão acertada concede fração proporcional das moedas (ex: 80% de acerto = 80% das moedas) e {selectedSimRulesModal.xp_recompensa || 30} XP por questão certa.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-emerald-300 flex justify-between">
                  <span>2. Bônus de Tempo Ideal (+25%)</span>
                  <span className="font-mono text-emerald-400 font-bold">+25% Moedas e XP</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  Concedido quando o aluno conclui a prova com rendimento &ge; 70% dentro de um intervalo de reflexão saudável (média de 25s a 180s por questão).
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-amber-300 flex justify-between">
                  <span>3. Penalidade por Chute Rápido</span>
                  <span className="font-mono text-amber-400">-60% moedas e sem XP na questão</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  Questões marcadas em menos de 15 segundos que forem acertadas são classificadas como chute/consulta rápida de gabarito: perdem 60% das moedas da questão e não dão XP.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-rose-300 flex justify-between">
                  <span>4. Penalidade Severa por Conclusão Instantânea</span>
                  <span className="font-mono text-rose-400">Moedas e XP zerados</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  Provas concluídas em tempo incompatível com a leitura humana (ex: menos de 2 minutos no total com alta taxa de acertos) não dão moedas nem XP por suspeita de gabarito externo.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-purple-300 flex justify-between">
                  <span>5. Auditoria de Trocas de Aba</span>
                  <span className="font-mono text-purple-400">Até 2 toleradas</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  De 3 a 5 saídas de aba, a prova não conta como simulado íntegro no ranking nem na meta do mês. Com 6 ou mais saídas, a prova é sinalizada e não dá moedas nem XP.
                </p>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1">
                <div className="font-bold text-slate-200 flex justify-between">
                  <span>6. Prova Refeita</span>
                  <span className="font-mono text-slate-300">Sem moedas e XP</span>
                </div>
                <p className="text-slate-400 text-[11px]">
                  Quem já concluiu este simulado viu o gabarito. Se o admin liberar uma nova tentativa, ela é corrigida normalmente, mas não dá moedas, XP nem conta para a meta e o ranking.
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800">
              <button
                onClick={() => setSelectedSimRulesModal(null)}
                className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs transition-all"
              >
                Entendi as Regras
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
