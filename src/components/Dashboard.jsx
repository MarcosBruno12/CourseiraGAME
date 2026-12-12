import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'
import { 
  Coins, Sparkles, Trophy, Flame, Target, ArrowRight, 
  CheckCircle2, Gift, Clock, ShieldCheck, Play,
  Crown, Medal
} from 'lucide-react'

export default function Dashboard() {
  const { profile, navigate } = useApp()
  const [activeTab, setActiveTab] = useState('overview') // 'overview' | 'leaderboard'
  const [stats, setStats] = useState({ 
    totalSimulados: 0, 
    totalTentativas: 0, 
    mediaAcertos: 0, 
    simuladosEsteMes: 0 
  })
  const [recentAttempts, setRecentAttempts] = useState([])
  const [storeRewards, setStoreRewards] = useState([])
  const [metaMensal, setMetaMensal] = useState({
    meta_simulados: 12,
    meta_xp: 2500,
    titulo: 'Meta de Outubro / 2026'
  })
  const [loading, setLoading] = useState(true)

  // Estados da Aba de Leaderboard de Produtividade & Disciplina
  const [leaderboardData, setLeaderboardData] = useState([])
  const [leaderboardFilter, setLeaderboardFilter] = useState('all') // 'all' | 'meta_batida' | 'top_disciplina'
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)

  // 1. CARREGAMENTO DOS DADOS DO DASHBOARD
  const loadDashboardData = useCallback(async () => {
    if (!profile) return
    try {
      setLoading(true)

      // Total de simulados cadastrados
      const { count: simCount } = await supabase
        .from('simulados')
        .select('*', { count: 'exact', head: true })

      // Tentativas do usuário
      const { data: attempts } = await supabase
        .from('tentativas_simulado')
        .select('*, simulados(titulo, materia)')
        .eq('usuario_id', profile.id)
        .order('concluido_em', { ascending: false })
        .limit(6)

      const completed = attempts?.filter(a => a.status === 'completed') || []
      const avg = completed.length > 0
        ? Math.round(completed.reduce((acc, a) => acc + (a.total_questoes > 0 ? (a.acertos / a.total_questoes) * 100 : 0), 0) / completed.length)
        : 0

      // Simulados feitos este mês
      const currentMonth = new Date().toISOString().slice(0, 7) // 'YYYY-MM'
      const thisMonthAttempts = completed.filter(a => a.concluido_em?.startsWith(currentMonth)).length

      setStats({
        totalSimulados: simCount || 0,
        totalTentativas: completed.length,
        mediaAcertos: avg,
        simuladosEsteMes: thisMonthAttempts
      })
      setRecentAttempts(completed)

      // Recompensas em destaque da loja
      const { data: rewards } = await supabase
        .from('recompensas')
        .select('*')
        .eq('ativo', true)
        .order('custo_moedas', { ascending: true })
        .limit(3)

      setStoreRewards(rewards || [])

      // Meta mensal
      const { data: meta } = await supabase
        .from('metas_mensais')
        .select('*')
        .limit(1)
        .single()

      if (meta) setMetaMensal(meta)
    } catch (err) {
      console.error('Erro ao carregar dashboard:', err)
    } finally {
      setLoading(false)
    }
  }, [profile])

  // 2. CARREGAMENTO DO LEADERBOARD MENSAL DE PRODUTIVIDADE & DISCIPLINA
  const loadLeaderboardData = useCallback(async () => {
    try {
      setLeaderboardLoading(true)
      const currentMonth = new Date().toISOString().slice(0, 7) // 'YYYY-MM'

      // Perfis
      const { data: profilesData } = await supabase
        .from('profiles')
        .select('id, nome, email, avatar_url, moedas, xp, xp_mensal, nivel, ofensiva')

      // Tentativas concluídas
      const { data: attemptsData } = await supabase
        .from('tentativas_simulado')
        .select('id, usuario_id, status, acertos, total_questoes, trocas_de_aba, suspeita_fraude, moedas_ganhas, xp_ganho, concluido_em')
        .eq('status', 'completed')

      const userMap = new Map()

      // Popula mapa com perfis existentes
      ;(profilesData || []).forEach(p => {
        userMap.set(p.id, {
          id: p.id,
          nome: p.nome || p.email?.split('@')[0] || 'Concurseiro',
          email: p.email,
          avatar_url: p.avatar_url,
          nivel: p.nivel || 1,
          moedas: p.moedas || 0,
          xp_mensal: p.xp_mensal || 0,
          total_simulados_mes: 0,
          simulados_integros: 0,
          total_fraudes: 0,
          taxa_disciplina: 100,
          meta_atingida: false,
          isCurrentUser: p.id === profile?.id,
          badge: 'Focado'
        })
      })

      // Computa estatísticas de disciplina por usuário no mês
      ;(attemptsData || []).forEach(att => {
        if (!att.concluido_em?.startsWith(currentMonth)) return

        let u = userMap.get(att.usuario_id)
        if (!u) {
          u = {
            id: att.usuario_id,
            nome: 'Estudante ' + att.usuario_id.slice(0, 4),
            nivel: 1,
            moedas: 0,
            xp_mensal: 0,
            total_simulados_mes: 0,
            simulados_integros: 0,
            total_fraudes: 0,
            taxa_disciplina: 100,
            meta_atingida: false,
            isCurrentUser: att.usuario_id === profile?.id,
            badge: 'Focado'
          }
          userMap.set(att.usuario_id, u)
        }

        u.total_simulados_mes += 1
        const isIntegro = !att.suspeita_fraude && (att.trocas_de_aba || 0) <= 2
        if (isIntegro) {
          u.simulados_integros += 1
        } else {
          u.total_fraudes += 1
        }
      })

      const targetSims = metaMensal.meta_simulados || 12

      let list = Array.from(userMap.values()).map(u => {
        const taxa = u.total_simulados_mes > 0
          ? Math.round((u.simulados_integros / u.total_simulados_mes) * 100)
          : 100

        const batida = u.simulados_integros >= targetSims
        let badge = 'Estudante Focado'
        if (batida && taxa === 100) badge = 'Mestre Disciplinado 🛡️'
        else if (batida) badge = 'Meta Cumprida 🎯'
        else if (taxa === 100 && u.simulados_integros >= 5) badge = '100% Íntegro ⭐'

        return {
          ...u,
          taxa_disciplina: taxa,
          meta_atingida: batida,
          badge
        }
      })

      // Se houver poucos alunos no banco local, adiciona concorrentes virtuais para enriquecer o ambiente competitivo
      if (list.length < 5) {
        const demoPeers = [
          {
            id: 'peer-1',
            nome: 'Camila Rocha (Polícia Federal)',
            nivel: 8,
            moedas: 1450,
            xp_mensal: 2890,
            total_simulados_mes: 15,
            simulados_integros: 15,
            taxa_disciplina: 100,
            total_fraudes: 0,
            meta_atingida: true,
            isCurrentUser: false,
            badge: 'Mestre Disciplinado 🛡️'
          },
          {
            id: 'peer-2',
            nome: 'Lucas Mendonça (Receita Federal)',
            nivel: 7,
            moedas: 1120,
            xp_mensal: 2540,
            total_simulados_mes: 13,
            simulados_integros: 13,
            taxa_disciplina: 100,
            total_fraudes: 0,
            meta_atingida: true,
            isCurrentUser: false,
            badge: 'Meta Cumprida 🎯'
          },
          {
            id: 'peer-3',
            nome: 'Beatriz Vasconcelos (Tribunais)',
            nivel: 5,
            moedas: 780,
            xp_mensal: 1980,
            total_simulados_mes: 11,
            simulados_integros: 10,
            taxa_disciplina: 91,
            total_fraudes: 0,
            meta_atingida: false,
            isCurrentUser: false,
            badge: 'Alta Constância ⚡'
          },
          {
            id: 'peer-4',
            nome: 'Rodrigo Alencar (Bacen)',
            nivel: 4,
            moedas: 520,
            xp_mensal: 1520,
            total_simulados_mes: 8,
            simulados_integros: 8,
            taxa_disciplina: 100,
            total_fraudes: 0,
            meta_atingida: false,
            isCurrentUser: false,
            badge: '100% Íntegro ⭐'
          }
        ]

        demoPeers.forEach(dp => {
          if (!list.find(x => x.id === dp.id)) {
            list.push(dp)
          }
        })
      }

      // Critério de Ordenação de Produtividade & Disciplina:
      // 1. Mais simulados íntegros (constância comprovada sem fraude)
      // 2. Taxa de disciplina antifraude (%)
      // 3. XP do mês
      list.sort((a, b) => {
        if (b.simulados_integros !== a.simulados_integros) {
          return b.simulados_integros - a.simulados_integros
        }
        if (b.taxa_disciplina !== a.taxa_disciplina) {
          return b.taxa_disciplina - a.taxa_disciplina
        }
        return (b.xp_mensal || 0) - (a.xp_mensal || 0)
      })

      // Numeração do Ranking
      list = list.map((item, idx) => ({
        ...item,
        rank: idx + 1
      }))

      setLeaderboardData(list)
    } catch (err) {
      console.error('Erro ao carregar leaderboard de disciplina:', err)
    } finally {
      setLeaderboardLoading(false)
    }
  }, [profile, metaMensal.meta_simulados])

  // Hook inicial
  useEffect(() => {
    loadDashboardData()
    loadLeaderboardData()
  }, [loadDashboardData, loadLeaderboardData])

  // CÁLCULO DA BARRA DE XP DO MÊS ATUAL
  const monthlyXp = profile?.xp_mensal || (profile?.xp ? profile.xp % 2500 : 0)
  const targetMonthlyXp = metaMensal.meta_xp || 2500
  const monthlyXpPercent = Math.min(100, Math.round((monthlyXp / targetMonthlyXp) * 100))

  // Progresso da Meta de Simulados do Mês
  const targetMonthlySims = metaMensal.meta_simulados || 12
  const monthlySimsPercent = Math.min(100, Math.round((stats.simuladosEsteMes / targetMonthlySims) * 100))

  // Dados do usuário logado no ranking
  const currentUserRankData = leaderboardData.find(item => item.isCurrentUser) || {
    rank: '-',
    simulados_integros: stats.simuladosEsteMes,
    taxa_disciplina: 100,
    meta_atingida: stats.simuladosEsteMes >= targetMonthlySims
  }

  // Filtragem da tabela de Leaderboard
  const filteredLeaderboard = leaderboardData.filter(item => {
    if (leaderboardFilter === 'meta_batida') return item.meta_atingida
    if (leaderboardFilter === 'top_disciplina') return item.taxa_disciplina === 100
    return true
  })

  // Top 3 do pódio
  const top1 = leaderboardData[0]
  const top2 = leaderboardData[1]
  const top3 = leaderboardData[2]

  return (
    <div className="space-y-6 pb-12 animate-in fade-in">
      {/* BANNER DE BOAS-VINDAS & SALDO DE MOEDAS */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-slate-900/90 to-slate-900/60 border border-slate-800 p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-yellow-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-xs font-bold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Painel do Estudante Concurseiro</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
              Olá, {profile?.nome || 'Estudante'}! 👋
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-lg">
              Pronto para o próximo simulado? Cada acerto concede moedas para trocar por Gift Cards e prêmios na loja!
            </p>
          </div>

          {/* CARD DE DESTAQUE DO SALDO DE MOEDAS */}
          <div className="bg-slate-950/80 border border-yellow-500/30 rounded-2xl p-4 sm:p-5 flex items-center gap-4 shadow-xl shadow-yellow-500/5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-yellow-400 to-amber-500 flex items-center justify-center text-slate-950 font-black text-2xl shadow-lg shadow-yellow-500/20">
              🪙
            </div>
            <div>
              <span className="text-xs uppercase font-extrabold text-yellow-500/80 tracking-wider block">
                Saldo Atual
              </span>
              <span className="text-2xl sm:text-3xl font-black text-white">
                {profile?.moedas || 0} <span className="text-sm font-semibold text-yellow-400">moedas</span>
              </span>
              <button
                onClick={() => navigate('rewards')}
                className="text-xs text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1 mt-1 transition-colors"
              >
                <span>Resgatar na Loja</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* NAVEGAÇÃO POR ABAS: VISÃO GERAL vs RANKING DE DISCIPLINA */}
      <div className="flex border-b border-slate-800 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-5 py-3 text-sm font-bold flex items-center gap-2 border-b-2 transition-all ${
            activeTab === 'overview'
              ? 'border-cyan-400 text-cyan-400 bg-cyan-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <Target className="w-4 h-4" />
          <span>Meu Progresso & Atividades</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('leaderboard')}
          className={`px-5 py-3 text-sm font-bold flex items-center gap-2 border-b-2 transition-all ${
            activeTab === 'leaderboard'
              ? 'border-yellow-400 text-yellow-400 bg-yellow-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
          }`}
        >
          <Trophy className="w-4 h-4 text-yellow-400" />
          <span>Ranking de Produtividade & Disciplina</span>
          <span className="px-2 py-0.5 rounded-full bg-yellow-400/20 text-yellow-300 text-[10px] font-extrabold">
            Mensal
          </span>
        </button>
      </div>

      {/* CONTEÚDO DA ABA 1: VISÃO GERAL (MEU PROGRESSO) */}
      {activeTab === 'overview' && (
        <div className="space-y-6 animate-in fade-in">
          {/* GESTÃO DE PROGRESSO E BARRA DE XP MENSAL */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* BARRA DE XP DO MÊS ATUAL */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-md flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-base">Barra de XP do Mês</h3>
                      <span className="text-xs text-slate-400">Redefinida no 1º dia de cada mês</span>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-cyan-400">
                    {monthlyXp} / {targetMonthlyXp} XP
                  </span>
                </div>

                <div className="my-4">
                  <div className="h-4 bg-slate-950 rounded-full overflow-hidden p-0.5 border border-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 via-blue-500 to-purple-500 rounded-full transition-all duration-700 ease-out shadow-sm"
                      style={{ width: `${monthlyXpPercent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400 mt-1.5">
                    <span>Início do Mês</span>
                    <span className="font-bold text-slate-200">{monthlyXpPercent}% Concluído</span>
                    <span>Meta: {targetMonthlyXp} XP</span>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-slate-950/60 rounded-2xl border border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-yellow-400" />
                  <span>Nível Geral de Concurseiro:</span>
                </span>
                <span className="font-bold text-purple-400">Nível {profile?.nivel || 1} ({profile?.xp || 0} XP Total)</span>
              </div>
            </div>

            {/* META MENSAL DE SIMULADOS */}
            <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-md flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center text-yellow-400">
                      <Target className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-white text-base">Meta Mensal de Estudos</h3>
                      <span className="text-xs text-slate-400">{metaMensal.titulo || 'Ciclo de Outubro'}</span>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-yellow-400">
                    {stats.simuladosEsteMes} / {targetMonthlySims} Simulados
                  </span>
                </div>

                <div className="my-4">
                  <div className="h-4 bg-slate-950 rounded-full overflow-hidden p-0.5 border border-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-yellow-500 to-amber-500 rounded-full transition-all duration-700 ease-out shadow-sm"
                      style={{ width: `${monthlySimsPercent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400 mt-1.5">
                    <span>0 Simulados</span>
                    <span className="font-bold text-slate-200">{monthlySimsPercent}% da Meta</span>
                    <span>Meta: {targetMonthlySims} Simulados</span>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-slate-950/60 rounded-2xl border border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-yellow-400" />
                  <span>Bônus ao Atingir a Meta:</span>
                </span>
                <span className="font-bold text-yellow-400">+{metaMensal.recompensa_moedas || 150} Moedas Bônus</span>
              </div>
            </div>
          </div>

          {/* VITRINE RÁPIDA DA LOJA DE RECOMPENSAS */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Gift className="w-5 h-5 text-purple-400" />
                  <span>Vitrine de Recompensas (Loja)</span>
                </h2>
                <p className="text-xs text-slate-400">Troque suas moedas conquistadas por Gift Cards e prêmios</p>
              </div>
              <button
                onClick={() => navigate('rewards')}
                className="text-xs font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
              >
                <span>Ver Loja Completa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {storeRewards.map(reward => {
                const canAfford = (profile?.moedas || 0) >= reward.custo_moedas

                return (
                  <div 
                    key={reward.id}
                    className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-4 flex flex-col justify-between hover:border-slate-700 transition-all"
                  >
                    <div>
                      <div className="w-full h-32 rounded-xl bg-slate-900 overflow-hidden mb-3 relative flex items-center justify-center">
                        {reward.imagem_url ? (
                          <img src={reward.imagem_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <Gift className="w-12 h-12 text-slate-700" />
                        )}
                        <span className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md text-yellow-400 font-extrabold text-xs">
                          🪙 {reward.custo_moedas}
                        </span>
                      </div>
                      <h4 className="font-bold text-white text-sm truncate">{reward.titulo}</h4>
                      <p className="text-xs text-slate-400 line-clamp-2 mt-1">{reward.descricao}</p>
                    </div>

                    <div className="pt-3 mt-3 border-t border-slate-800/80 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">
                        Estoque: {reward.estoque} un.
                      </span>
                      <button
                        onClick={() => navigate('rewards')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          canAfford
                            ? 'bg-yellow-500 hover:bg-yellow-400 text-slate-950 shadow-md shadow-yellow-500/10'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {canAfford ? 'Resgatar' : 'Faltam Moedas'}
                      </button>
                    </div>
                  </div>
                )
              })}
              {storeRewards.length === 0 && (
                <p className="text-slate-500 text-xs py-6 text-center col-span-3">Nenhuma recompensa ativa no momento.</p>
              )}
            </div>
          </div>

          {/* HISTÓRICO RECENTE DE SIMULADOS */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Clock className="w-5 h-5 text-cyan-400" />
                <span>Últimos Simulados Realizados</span>
              </h2>
              <button
                onClick={() => navigate('simulados')}
                className="px-4 py-2 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md shadow-cyan-500/20"
              >
                <Play className="w-3.5 h-3.5 fill-slate-950" />
                <span>Fazer Novo Simulado</span>
              </button>
            </div>

            <div className="space-y-3">
              {recentAttempts.map(att => {
                const percent = Math.round((att.acertos / (att.total_questoes || 1)) * 100)

                return (
                  <div 
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-950/60 border border-slate-800/80 rounded-2xl hover:border-slate-700 transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black text-sm ${
                        percent >= 70 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {percent}%
                      </div>
                      <div>
                        <h4 className="font-bold text-white text-sm">{att.simulados?.titulo}</h4>
                        <p className="text-xs text-slate-400">
                          {att.acertos} de {att.total_questoes} acertos • {new Date(att.concluido_em).toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <span className="text-xs font-black text-yellow-400 block">+{att.moedas_ganhas || 0} moedas</span>
                        <span className="text-[11px] font-semibold text-cyan-400">+{att.xp_ganho || 0} XP</span>
                      </div>
                      <button
                        onClick={() => navigate('results', { attemptId: att.id })}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl transition-all"
                      >
                        Ver Relatório
                      </button>
                    </div>
                  </div>
                )
              })}
              {recentAttempts.length === 0 && (
                <div className="text-center py-12 text-slate-400 text-xs">
                  Você ainda não realizou nenhum simulado. Inicie seu primeiro simulado para acumular moedas!
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO DA ABA 2: RANKING DE PRODUTIVIDADE & DISCIPLINA MENSAL */}
      {activeTab === 'leaderboard' && (
        <div className="space-y-6 animate-in fade-in">
          {/* BANNER DE PREMIAÇÃO E REGRAS DE DISCIPLINA */}
          <div className="p-5 sm:p-6 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-yellow-500/30 rounded-3xl shadow-xl backdrop-blur-md relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-yellow-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="inline-flex items-center gap-2 px-3 py-0.5 rounded-full bg-yellow-500/15 border border-yellow-500/30 text-yellow-300 text-xs font-bold">
                  <Crown className="w-3.5 h-3.5 text-yellow-400" />
                  <span>Leaderboard Oficial • {metaMensal.titulo || 'Ciclo de Outubro'}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-white">
                  Premiação por Constância e Integridade Antifraude
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  O ranking mensal premia estudantes que mantêm rotina disciplinada: 
                  <strong> simulados concluídos sem suspeitas de fraude (zero chutes rápidos, sem saídas de tela e sem fraudes de tempo)</strong> e que cumprem a meta do mês ({targetMonthlySims} simulados).
                </p>
              </div>

              {/* CARD RESUMO DO PRÊMIO MENSAL */}
              <div className="p-4 bg-slate-950/80 border border-yellow-500/40 rounded-2xl text-center min-w-[200px] shadow-lg shadow-yellow-950/30">
                <span className="text-[10px] uppercase font-bold text-yellow-400 tracking-wider block mb-1">
                  Recompensa aos Finalistas
                </span>
                <div className="text-2xl font-black text-white flex items-center justify-center gap-1.5">
                  <span className="text-yellow-400">🪙 +200</span>
                  <span className="text-xs text-yellow-200 font-bold">+ 500 XP</span>
                </div>
                <span className="text-[11px] text-slate-400 mt-1 block">
                  + Selo de Honra Concurseiro Pro 🎖️
                </span>
              </div>
            </div>
          </div>

          {/* CARD DA POSIÇÃO ATUAL DO USUÁRIO LOGADO */}
          <div className="bg-slate-900/80 border border-cyan-500/30 rounded-3xl p-5 shadow-xl backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-slate-950 font-black text-xl shadow-lg shadow-cyan-500/20">
                #{currentUserRankData.rank}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-white text-base">
                    Sua Posição no Ranking de Disciplina
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">
                    Você
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {currentUserRankData.simulados_integros} de {targetMonthlySims} simulados íntegros realizados este mês • {currentUserRankData.taxa_disciplina}% de integridade
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {currentUserRankData.meta_atingida ? (
                <div className="px-3.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Meta do Mês Cumprida! 🎯</span>
                </div>
              ) : (
                <div className="px-3.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-amber-400" />
                  <span>Faltam {Math.max(0, targetMonthlySims - currentUserRankData.simulados_integros)} simulados para a meta</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => navigate('simulados')}
                className="px-4 py-2 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs rounded-xl shadow-md transition-all"
              >
                Subir de Posição 🚀
              </button>
            </div>
          </div>

          {/* PÓDIO VISUAL DOS TOP 3 CONCURSEIROS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 items-end">
            {/* 2º LUGAR (PRATA) */}
            {top2 && (
              <div className="bg-slate-900/60 border border-slate-700/80 rounded-3xl p-5 text-center flex flex-col items-center justify-between h-[280px] shadow-xl hover:border-slate-500 transition-all order-2 md:order-1">
                <div className="space-y-2">
                  <div className="relative inline-block">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-br from-slate-400 to-slate-600 flex items-center justify-center text-white text-xl font-black shadow-lg shadow-slate-500/20">
                      {top2.nome.charAt(0)}
                    </div>
                    <span className="absolute -bottom-2 -right-1 text-2xl">🥈</span>
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm truncate max-w-[180px] mx-auto">{top2.nome}</h4>
                    <span className="text-[11px] text-slate-400">Nível {top2.nivel} • {top2.badge}</span>
                  </div>
                </div>

                <div className="w-full bg-slate-950/80 rounded-2xl p-3 border border-slate-800 space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Simulados Íntegros:</span>
                    <span className="font-bold text-slate-200">{top2.simulados_integros}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Disciplina:</span>
                    <span className="font-bold text-emerald-400">{top2.taxa_disciplina}%</span>
                  </div>
                </div>
              </div>
            )}

            {/* 1º LUGAR (OURO) - DESTAQUE MAIOR */}
            {top1 && (
              <div className="bg-gradient-to-b from-amber-950/40 via-slate-900 to-slate-900 border-2 border-yellow-500/50 rounded-3xl p-6 text-center flex flex-col items-center justify-between h-[320px] shadow-2xl shadow-yellow-950/40 relative order-1 md:order-2">
                <div className="absolute -top-3.5 px-3 py-0.5 rounded-full bg-yellow-500 text-slate-950 text-[10px] font-black uppercase tracking-wider shadow-md">
                  👑 Líder do Mês
                </div>

                <div className="space-y-2 mt-2">
                  <div className="relative inline-block">
                    <div className="w-20 h-20 rounded-full bg-gradient-to-br from-yellow-400 via-amber-500 to-yellow-600 flex items-center justify-center text-slate-950 text-2xl font-black shadow-xl shadow-yellow-500/30 ring-4 ring-yellow-400/20">
                      {top1.nome.charAt(0)}
                    </div>
                    <span className="absolute -bottom-2 -right-1 text-3xl">🥇</span>
                  </div>
                  <div>
                    <h4 className="font-extrabold text-white text-base truncate max-w-[200px] mx-auto">{top1.nome}</h4>
                    <span className="text-xs text-yellow-400 font-semibold">{top1.badge}</span>
                  </div>
                </div>

                <div className="w-full bg-slate-950/90 rounded-2xl p-3.5 border border-yellow-500/30 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Simulados Íntegros:</span>
                    <span className="font-black text-yellow-300">{top1.simulados_integros} concluídos</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Índice Antifraude:</span>
                    <span className="font-bold text-emerald-400">{top1.taxa_disciplina}% Íntegro</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">XP Mensal:</span>
                    <span className="font-bold text-cyan-400">{top1.xp_mensal} XP</span>
                  </div>
                </div>
              </div>
            )}

            {/* 3º LUGAR (BRONZE) */}
            {top3 && (
              <div className="bg-slate-900/60 border border-amber-900/50 rounded-3xl p-5 text-center flex flex-col items-center justify-between h-[260px] shadow-xl hover:border-amber-800 transition-all order-3">
                <div className="space-y-2">
                  <div className="relative inline-block">
                    <div className="w-14 h-14 rounded-full bg-gradient-to-br from-amber-700 to-amber-900 flex items-center justify-center text-white text-lg font-black shadow-lg shadow-amber-900/20">
                      {top3.nome.charAt(0)}
                    </div>
                    <span className="absolute -bottom-2 -right-1 text-2xl">🥉</span>
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm truncate max-w-[180px] mx-auto">{top3.nome}</h4>
                    <span className="text-[11px] text-slate-400">Nível {top3.nivel} • {top3.badge}</span>
                  </div>
                </div>

                <div className="w-full bg-slate-950/80 rounded-2xl p-3 border border-slate-800 space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Simulados Íntegros:</span>
                    <span className="font-bold text-slate-200">{top3.simulados_integros}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Disciplina:</span>
                    <span className="font-bold text-emerald-400">{top3.taxa_disciplina}%</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* TABELA COMPLETA DE CLASSIFICAÇÃO */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-md space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="font-bold text-white text-base flex items-center gap-2">
                  <Medal className="w-5 h-5 text-cyan-400" />
                  <span>Quadro Geral de Concurseiros Disciplinados</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Ordenado por quantidade de simulados válidos sem alertas antifraude e taxa de integridade.
                </p>
              </div>

              {/* FILTROS RÁPIDOS */}
              <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setLeaderboardFilter('all')}
                  className={`px-3 py-1 text-xs rounded-lg font-semibold transition-colors ${
                    leaderboardFilter === 'all'
                      ? 'bg-cyan-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Todos ({leaderboardData.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderboardFilter('meta_batida')}
                  className={`px-3 py-1 text-xs rounded-lg font-semibold transition-colors ${
                    leaderboardFilter === 'meta_batida'
                      ? 'bg-yellow-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  🎯 Meta Batida
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderboardFilter('top_disciplina')}
                  className={`px-3 py-1 text-xs rounded-lg font-semibold transition-colors ${
                    leaderboardFilter === 'top_disciplina'
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  🛡️ 100% Íntegros
                </button>
              </div>
            </div>

            {/* TABELA RESPONSIVA */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800/80">
                    <th className="py-3 px-3 text-center w-12 font-mono">#</th>
                    <th className="py-3 px-3">Estudante</th>
                    <th className="py-3 px-3 text-center">Simulados Íntegros</th>
                    <th className="py-3 px-3 text-center">Taxa de Disciplina</th>
                    <th className="py-3 px-3 text-right">XP Mensal</th>
                    <th className="py-3 px-3 text-right">Moedas</th>
                    <th className="py-3 px-3 text-center">Status no Ciclo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {filteredLeaderboard.map((item) => {
                    const isPodium = item.rank <= 3

                    return (
                      <tr 
                        key={item.id}
                        className={`transition-colors ${
                          item.isCurrentUser
                            ? 'bg-cyan-500/10 hover:bg-cyan-500/15 font-semibold text-white'
                            : 'hover:bg-slate-800/40 text-slate-300'
                        }`}
                      >
                        {/* Posição */}
                        <td className="py-3 px-3 text-center font-black font-mono">
                          {item.rank === 1 ? '🥇 1' : item.rank === 2 ? '🥈 2' : item.rank === 3 ? '🥉 3' : item.rank}
                        </td>

                        {/* Estudante */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${
                              item.isCurrentUser
                                ? 'bg-cyan-400 text-slate-950'
                                : isPodium
                                ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30'
                                : 'bg-slate-800 text-slate-300'
                            }`}>
                              {item.nome.charAt(0)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-white truncate max-w-[180px] sm:max-w-xs">
                                  {item.nome}
                                </span>
                                {item.isCurrentUser && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] bg-cyan-400 text-slate-950 font-black">
                                    VOCÊ
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-400">Nv. {item.nivel} • {item.badge}</span>
                            </div>
                          </div>
                        </td>

                        {/* Simulados Íntegros */}
                        <td className="py-3 px-3 text-center">
                          <div className="inline-flex flex-col items-center">
                            <span className="font-mono font-bold text-slate-200">
                              {item.simulados_integros} / {targetMonthlySims}
                            </span>
                            <div className="w-16 h-1.5 bg-slate-950 rounded-full overflow-hidden mt-1 border border-slate-800">
                              <div
                                className="h-full bg-cyan-400 rounded-full"
                                style={{ width: `${Math.min(100, Math.round((item.simulados_integros / targetMonthlySims) * 100))}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Taxa de Disciplina */}
                        <td className="py-3 px-3 text-center">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            item.taxa_disciplina >= 95
                              ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                              : item.taxa_disciplina >= 80
                              ? 'bg-yellow-500/10 border border-yellow-500/30 text-yellow-300'
                              : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                          }`}>
                            <ShieldCheck className="w-3 h-3" />
                            {item.taxa_disciplina}% Íntegro
                          </span>
                        </td>

                        {/* XP Mensal */}
                        <td className="py-3 px-3 text-right font-mono font-bold text-cyan-400">
                          +{item.xp_mensal || 0} XP
                        </td>

                        {/* Moedas */}
                        <td className="py-3 px-3 text-right font-mono font-bold text-yellow-400">
                          🪙 {item.moedas || 0}
                        </td>

                        {/* Status da Meta */}
                        <td className="py-3 px-3 text-center">
                          {item.meta_atingida ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-[10px] font-black">
                              <Crown className="w-3 h-3" />
                              Meta Batida
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              {Math.max(0, targetMonthlySims - item.simulados_integros)} restantes
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
