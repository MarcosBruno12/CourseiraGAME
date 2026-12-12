import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'

export default function RewardsStore() {
  const { profile, refreshProfile } = useApp()
  const [rewards, setRewards] = useState([])
  const [resgates, setResgates] = useState([])
  const [loading, setLoading] = useState(true)
  const [redeeming, setRedeeming] = useState(null)
  const [tab, setTab] = useState('store')

  const loadRewards = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('recompensas')
        .select('*')
        .eq('ativo', true)
        .order('custo_moedas')
      setRewards(data || [])
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadResgates = useCallback(async () => {
    if (!profile?.id) return
    const { data } = await supabase
      .from('resgates')
      .select('*')
      .eq('usuario_id', profile.id)
      .order('resgatado_em', { ascending: false })
    setResgates(data || [])
  }, [profile?.id])

  useEffect(() => {
    loadRewards()
    loadResgates()
  }, [loadRewards, loadResgates])

  const redeemReward = async (reward) => {
    if (redeeming) return
    if (profile.moedas < reward.custo_moedas) return
    if (reward.estoque <= 0) return

    setRedeeming(reward.id)
    try {
      // Create resgate
      await supabase.from('resgates').insert({
        usuario_id: profile.id,
        usuario_nome: profile.nome,
        recompensa_id: reward.id,
        recompensa_titulo: reward.titulo,
        recompensa_imagem: reward.imagem_url,
        custo_moedas: reward.custo_moedas,
        status: 'pending'
      })

      // Deduct coins
      await supabase.from('profiles').update({
        moedas: profile.moedas - reward.custo_moedas,
        atualizado_em: new Date().toISOString()
      }).eq('id', profile.id)

      // Reduce stock
      await supabase.from('recompensas').update({
        estoque: reward.estoque - 1
      }).eq('id', reward.id)

      await refreshProfile()
      await loadRewards()
      await loadResgates()
    } catch (err) {
      console.error(err)
    } finally {
      setRedeeming(null)
    }
  }

  const statusBadge = {
    pending: { label: 'Pendente', class: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20' },
    approved: { label: 'Aprovado', class: 'text-green-400 bg-green-500/10 border-green-500/20' },
    rejected: { label: 'Recusado', class: 'text-red-400 bg-red-500/10 border-red-500/20' },
    delivered: { label: 'Entregue', class: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' },
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-10 h-10 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-['Outfit'] font-bold text-white">🎁 Loja de Recompensas</h2>
          <p className="text-slate-400 text-sm mt-1">Troque suas moedas por prêmios reais</p>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 bg-yellow-500/10 border border-yellow-500/20 rounded-xl">
          <span className="text-xl">🪙</span>
          <span className="text-yellow-300 font-bold text-lg">{profile?.moedas || 0}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-800/50 p-1 rounded-xl w-fit">
        <button
          onClick={() => setTab('store')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
            tab === 'store' ? 'bg-cyan-500/20 text-cyan-400' : 'text-slate-400 hover:text-white'
          }`}
        >
          🛒 Loja
        </button>
        <button
          onClick={() => setTab('history')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
            tab === 'history' ? 'bg-cyan-500/20 text-cyan-400' : 'text-slate-400 hover:text-white'
          }`}
        >
          📜 Meus Resgates
        </button>
      </div>

      {tab === 'store' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {rewards.map(reward => {
            const canAfford = profile.moedas >= reward.custo_moedas
            const inStock = reward.estoque > 0

            return (
              <div key={reward.id} className="bg-slate-900/60 border border-slate-700/50 rounded-xl overflow-hidden hover:border-cyan-500/30 transition-all group">
                {/* Image */}
                <div className="h-40 bg-slate-800/50 overflow-hidden">
                  {reward.imagem_url ? (
                    <img
                      src={reward.imagem_url}
                      alt={reward.titulo}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-4xl">🎁</div>
                  )}
                </div>

                <div className="p-4">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="text-sm font-semibold text-white line-clamp-2">{reward.titulo}</h3>
                  </div>

                  {reward.descricao && (
                    <p className="text-xs text-slate-400 mb-3 line-clamp-2">{reward.descricao}</p>
                  )}

                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-1">
                      <span className="text-yellow-400">🪙</span>
                      <span className="text-yellow-300 font-bold">{reward.custo_moedas}</span>
                    </div>
                    <span className={`text-xs ${inStock ? 'text-slate-500' : 'text-red-400'}`}>
                      {inStock ? `${reward.estoque} em estoque` : 'Esgotado'}
                    </span>
                  </div>

                  <button
                    onClick={() => redeemReward(reward)}
                    disabled={!canAfford || !inStock || redeeming === reward.id}
                    className={`w-full py-2.5 rounded-lg text-sm font-semibold transition-all active:scale-95 ${
                      canAfford && inStock
                        ? 'bg-gradient-to-r from-yellow-500 to-orange-500 hover:from-yellow-400 hover:to-orange-400 text-black shadow-lg shadow-yellow-500/20'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {redeeming === reward.id ? '⏳' : !inStock ? 'Esgotado' : !canAfford ? `Faltam ${reward.custo_moedas - profile.moedas} moedas` : 'Resgatar 🎉'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {resgates.length === 0 ? (
            <div className="text-center py-16">
              <div className="text-5xl mb-4">📭</div>
              <p className="text-slate-400">Nenhum resgate ainda. Troque suas moedas por prêmios!</p>
            </div>
          ) : (
            resgates.map(resgate => {
              const status = statusBadge[resgate.status] || statusBadge.pending
              return (
                <div key={resgate.id} className="flex items-center gap-4 p-4 bg-slate-900/60 border border-slate-700/50 rounded-xl">
                  <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-800 flex-shrink-0">
                    {resgate.recompensa_imagem ? (
                      <img src={resgate.recompensa_imagem} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-2xl">🎁</div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-white text-sm truncate">{resgate.recompensa_titulo}</div>
                    <div className="text-xs text-slate-400">
                      {new Date(resgate.resgatado_em).toLocaleDateString('pt-BR')} • 🪙 {resgate.custo_moedas}
                    </div>
                  </div>
                  <span className={`text-xs px-2.5 py-1 rounded-full border ${status.class}`}>
                    {status.label}
                  </span>
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
