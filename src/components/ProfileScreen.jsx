import { useApp } from '../App'

export default function ProfileScreen() {
  const { profile } = useApp()

  if (!profile) return null

  // XP progress
  const currentLevelXp = 50 * (profile.nivel - 1) * (profile.nivel + 8)
  const nextLevelXp = 50 * profile.nivel * (profile.nivel + 9)
  const xpInLevel = profile.xp - currentLevelXp
  const xpNeeded = nextLevelXp - currentLevelXp
  const xpPercent = Math.min((xpInLevel / xpNeeded) * 100, 100)

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Profile card */}
      <div className="relative overflow-hidden bg-slate-900/60 border border-slate-700/50 rounded-2xl p-8">
        <div className="absolute -top-20 -right-20 w-60 h-60 bg-cyan-500/5 rounded-full blur-3xl" />
        <div className="absolute -bottom-20 -left-20 w-60 h-60 bg-purple-500/5 rounded-full blur-3xl" />

        <div className="relative flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-4xl font-bold mb-4 shadow-lg shadow-cyan-500/25">
            {profile.nome?.charAt(0)?.toUpperCase() || '?'}
          </div>

          <h2 className="text-2xl font-['Outfit'] font-bold text-white">{profile.nome}</h2>
          <p className="text-sm text-slate-400">{profile.email}</p>

          <div className="flex items-center gap-2 mt-2">
            <span className={`text-xs px-3 py-1 rounded-full ${
              profile.role === 'admin'
                ? 'bg-red-500/10 border border-red-500/20 text-red-400'
                : 'bg-cyan-500/10 border border-cyan-500/20 text-cyan-400'
            }`}>
              {profile.role === 'admin' ? '👑 Admin' : '📚 Estudante'}
            </span>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4 text-center">
          <div className="text-3xl mb-1">⭐</div>
          <div className="text-2xl font-bold text-white">{profile.nivel}</div>
          <div className="text-xs text-slate-400">Nível</div>
        </div>
        <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4 text-center">
          <div className="text-3xl mb-1">✨</div>
          <div className="text-2xl font-bold text-purple-400">{profile.xp}</div>
          <div className="text-xs text-slate-400">XP Total</div>
        </div>
        <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4 text-center">
          <div className="text-3xl mb-1">🪙</div>
          <div className="text-2xl font-bold text-yellow-400">{profile.moedas}</div>
          <div className="text-xs text-slate-400">Moedas</div>
        </div>
        <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4 text-center">
          <div className="text-3xl mb-1">🔥</div>
          <div className="text-2xl font-bold text-orange-400">{profile.ofensiva}</div>
          <div className="text-xs text-slate-400">Ofensiva</div>
        </div>
      </div>

      {/* XP Progress */}
      <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-5">
        <div className="flex justify-between text-sm mb-2">
          <span className="text-slate-400">Progresso para Nível {profile.nivel + 1}</span>
          <span className="text-cyan-400 font-semibold">{Math.round(xpPercent)}%</span>
        </div>
        <div className="h-3 bg-slate-700/50 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-400 via-blue-400 to-purple-500 rounded-full transition-all duration-1000"
            style={{ width: `${xpPercent}%` }}
          />
        </div>
        <div className="flex justify-between text-xs text-slate-500 mt-1">
          <span>{xpInLevel} XP</span>
          <span>{xpNeeded} XP</span>
        </div>
      </div>

      {/* Account info */}
      <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-white mb-3">📋 Informações</h3>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-400">Nome</span>
            <span className="text-white">{profile.nome}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Email</span>
            <span className="text-white">{profile.email || '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Membro desde</span>
            <span className="text-white">{new Date(profile.criado_em).toLocaleDateString('pt-BR')}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Moedas reservadas</span>
            <span className="text-yellow-400">{profile.moedas_reservadas || 0}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
