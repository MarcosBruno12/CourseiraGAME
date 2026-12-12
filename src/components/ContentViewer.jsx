import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useApp } from '../App'

export default function ContentViewer({ simuladoId, conteudoId }) {
  const { profile, navigate, refreshProfile } = useApp()
  const [conteudo, setConteudo] = useState(null)
  const [currentSection, setCurrentSection] = useState(0)
  const [loading, setLoading] = useState(true)
  const [completing, setCompleting] = useState(false)
  const [completed, setCompleted] = useState(false)

  const loadContent = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('simulado_conteudos')
        .select('*')
        .eq('id', conteudoId)
        .single()

      setConteudo(data)

      // Check if already completed
      if (profile) {
        const { data: progresso } = await supabase
          .from('progresso_conteudo')
          .select('*')
          .eq('usuario_id', profile.id)
          .eq('conteudo_id', conteudoId)
          .single()

        if (progresso?.status === 'completed') {
          setCompleted(true)
        }
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [conteudoId, profile])

  useEffect(() => {
    loadContent()
  }, [loadContent])

  const completeContent = async () => {
    if (completed || completing) return
    setCompleting(true)

    try {
      // Upsert progress
      await supabase.from('progresso_conteudo').upsert({
        usuario_id: profile.id,
        conteudo_id: conteudoId,
        simulado_id: simuladoId,
        status: 'completed',
        completed_at: new Date().toISOString(),
        xp_recebido: conteudo.xp_recompensa || 20,
        moedas_recebidas: conteudo.moedas_recompensa || 10,
        recompensa_concedida: true
      }, { onConflict: 'usuario_id,conteudo_id' })

      // Give rewards
      if (conteudo.recompensa_ativa) {
        await supabase.from('profiles').update({
          moedas: profile.moedas + (conteudo.moedas_recompensa || 10),
          xp: profile.xp + (conteudo.xp_recompensa || 20),
          atualizado_em: new Date().toISOString()
        }).eq('id', profile.id)
      }

      setCompleted(true)
      await refreshProfile()
    } catch (err) {
      console.error(err)
    } finally {
      setCompleting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-10 h-10 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
      </div>
    )
  }

  if (!conteudo) {
    return (
      <div className="text-center py-20">
        <p className="text-slate-400">Conteúdo não encontrado.</p>
        <button onClick={() => navigate('simulados')} className="mt-4 text-cyan-400">Voltar</button>
      </div>
    )
  }

  const sections = conteudo.secoes || []
  const section = sections[currentSection]
  const isLastSection = currentSection === sections.length - 1
  const progress = sections.length > 0 ? ((currentSection + 1) / sections.length) * 100 : 0

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('simulados')}
          className="text-sm text-slate-400 hover:text-cyan-400 transition-colors"
        >
          ← Voltar aos simulados
        </button>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>📖 {currentSection + 1}/{sections.length}</span>
          {conteudo.tempo_estimado_minutos && (
            <span>• ⏱️ ~{conteudo.tempo_estimado_minutos} min</span>
          )}
        </div>
      </div>

      {/* Progress */}
      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-emerald-400 to-cyan-500 rounded-full transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Title */}
      <div className="bg-slate-900/60 border border-slate-700/50 rounded-2xl p-6">
        <h2 className="text-xl font-['Outfit'] font-bold text-white mb-2">📖 {conteudo.titulo}</h2>
        {conteudo.descricao && (
          <p className="text-sm text-slate-400">{conteudo.descricao}</p>
        )}
        {conteudo.recompensa_ativa && !completed && (
          <div className="flex items-center gap-3 mt-3 text-xs">
            <span className="px-2 py-1 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-yellow-400">
              🪙 +{conteudo.moedas_recompensa || 10} moedas
            </span>
            <span className="px-2 py-1 bg-purple-500/10 border border-purple-500/20 rounded-lg text-purple-400">
              ✨ +{conteudo.xp_recompensa || 20} XP
            </span>
          </div>
        )}
      </div>

      {/* Content section */}
      {section && (
        <div className="bg-slate-900/60 border border-slate-700/50 rounded-2xl p-6">
          {section.titulo && (
            <h3 className="text-lg font-semibold text-white mb-4">{section.titulo}</h3>
          )}
          <div className="prose prose-invert prose-sm max-w-none">
            <div className="text-slate-300 leading-relaxed whitespace-pre-wrap">
              {section.conteudo || section.texto || section.content || ''}
            </div>
          </div>
        </div>
      )}

      {sections.length === 0 && (
        <div className="text-center py-10 text-slate-400">
          <p>Nenhuma seção de conteúdo disponível.</p>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => setCurrentSection(Math.max(0, currentSection - 1))}
          disabled={currentSection === 0}
          className="px-4 py-2.5 bg-slate-800/80 border border-slate-600/50 text-slate-300 rounded-xl text-sm font-medium hover:bg-slate-700 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
        >
          ← Anterior
        </button>

        {isLastSection ? (
          completed ? (
            <div className="flex items-center gap-2 text-green-400 text-sm">
              <span>✅ Conteúdo concluído!</span>
              <button
                onClick={() => navigate('simulados')}
                className="px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white rounded-xl text-sm font-semibold shadow-lg shadow-cyan-500/20 transition-all"
              >
                Iniciar Prova →
              </button>
            </div>
          ) : (
            <button
              onClick={completeContent}
              disabled={completing}
              className="px-6 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-white rounded-xl text-sm font-semibold shadow-lg shadow-green-500/20 transition-all active:scale-95 disabled:opacity-50"
            >
              {completing ? '⏳ Salvando...' : '✅ Concluir Leitura'}
            </button>
          )
        ) : (
          <button
            onClick={() => setCurrentSection(Math.min(sections.length - 1, currentSection + 1))}
            className="px-6 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white rounded-xl text-sm font-semibold shadow-lg shadow-cyan-500/20 transition-all active:scale-95"
          >
            Próxima →
          </button>
        )}
      </div>

      {/* Section nav dots */}
      {sections.length > 1 && (
        <div className="flex justify-center gap-2">
          {sections.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentSection(i)}
              className={`w-2.5 h-2.5 rounded-full transition-all ${
                i === currentSection ? 'bg-cyan-400 scale-125' :
                i < currentSection ? 'bg-emerald-500/50' : 'bg-slate-700'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
