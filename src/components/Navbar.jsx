import { useApp } from '../App'
import { 
  LayoutDashboard, FileText, Gift, User, Settings, 
  LogOut, Coins, Sparkles, Flame, Zap
} from 'lucide-react'

export default function Navbar() {
  const { profile, navigate, currentView, handleLogout } = useApp()

  const navItems = [
    { key: 'dashboard', label: 'Início', icon: LayoutDashboard },
    { key: 'simulados', label: 'Simulados', icon: FileText },
    { key: 'rewards', label: 'Loja', icon: Gift },
    { key: 'profile', label: 'Perfil', icon: User },
  ]

  if (profile?.role === 'admin') {
    navItems.push({ key: 'admin', label: 'Admin', icon: Settings })
  }

  // XP progress for current level
  const currentLevelXp = profile ? 50 * (profile.nivel - 1) * (profile.nivel + 8) : 0
  const nextLevelXp = profile ? 50 * profile.nivel * (profile.nivel + 9) : 500
  const xpProgress = profile ? Math.min(((profile.xp - currentLevelXp) / (nextLevelXp - currentLevelXp)) * 100, 100) : 0

  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-slate-950/85 backdrop-blur-2xl border-b border-slate-800/80 shadow-2xl shadow-black/40">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-16 flex items-center justify-between gap-2">
        
        {/* LOGO & BRAND */}
        <button
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-2.5 group transition-all shrink-0 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-cyan-500/25 group-hover:scale-105 group-hover:shadow-cyan-400/40 transition-all">
            <Zap className="w-5 h-5 fill-slate-950 stroke-[2.5]" />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-base sm:text-lg font-black tracking-tight text-white group-hover:text-cyan-300 transition-colors">
              Concurseiro
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 text-[10px] font-black uppercase tracking-wider shadow-sm">
              PRO
            </span>
          </div>
        </button>

        {/* NAVEGAÇÃO CENTRAL (PILLS MODERNAS COM ÍCONES LUCIDE) */}
        <div className="flex items-center bg-slate-900/80 border border-slate-800/90 rounded-2xl p-1 gap-1 shadow-inner">
          {navItems.map(item => {
            const Icon = item.icon
            const isActive = currentView === item.key

            return (
              <button
                key={item.key}
                onClick={() => navigate(item.key)}
                className={`relative px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all duration-200 select-none ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 text-cyan-300 border border-cyan-500/40 shadow-md shadow-cyan-500/10'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 transition-transform ${isActive ? 'text-cyan-400 scale-110' : 'text-slate-400'}`} />
                <span className="hidden md:inline">{item.label}</span>
                {isActive && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-cyan-400 rounded-full shadow-sm shadow-cyan-400" />
                )}
              </button>
            )
          })}
        </div>

        {/* ÁREA DO USUÁRIO & MÉTRICAS (MOEDAS, NÍVEL, OFENSIVA, AVATAR) */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          
          {/* BADGE DE SALDO DE MOEDAS */}
          <button
            onClick={() => navigate('rewards')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gradient-to-r from-amber-500/10 to-yellow-500/10 hover:from-amber-500/20 hover:to-yellow-500/20 border border-amber-500/30 rounded-xl transition-all shadow-sm group"
            title="Seu saldo de moedas. Clique para abrir a Loja de Prêmios."
          >
            <Coins className="w-4 h-4 text-amber-400 group-hover:rotate-12 transition-transform" />
            <span className="text-xs font-black text-amber-300 font-mono">
              {profile?.moedas || 0}
            </span>
          </button>

          {/* BADGE DE NÍVEL DO ESTUDANTE */}
          <div 
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 bg-purple-500/10 border border-purple-500/30 rounded-xl text-xs"
            title={`Nível ${profile?.nivel || 1} • Progresso para o próximo nível: ${Math.round(xpProgress)}%`}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span className="text-purple-300 font-bold font-mono">
              Nv. {profile?.nivel || 1}
            </span>
          </div>

          {/* BADGE DE DIAS DE OFENSIVA (STREAK) */}
          {(profile?.ofensiva > 0 || profile?.role === 'estudante') && (
            <div 
              className="hidden lg:flex items-center gap-1 px-2.5 py-1.5 bg-orange-500/10 border border-orange-500/25 rounded-xl text-xs font-bold text-orange-400 font-mono"
              title="Dias seguidos de estudos e simulados"
            >
              <Flame className="w-3.5 h-3.5 fill-orange-400/30 text-orange-400" />
              <span>{profile?.ofensiva || 1}d</span>
            </div>
          )}

          {/* AVATAR DO USUÁRIO COM BARRA DE XP INTEGRADA */}
          <button
            onClick={() => navigate('profile')}
            className="relative flex items-center gap-2 p-1 rounded-xl hover:bg-slate-800/50 transition-all group"
            title={`Perfil de ${profile?.nome || 'Estudante'} (Clique para ver perfil completo)`}
          >
            <div className="relative">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-indigo-600 flex items-center justify-center text-slate-950 font-black text-xs shadow-md shadow-cyan-500/20 ring-2 ring-cyan-500/30 group-hover:ring-cyan-400 transition-all">
                {profile?.nome ? profile.nome.charAt(0).toUpperCase() : 'A'}
              </div>

              {/* Mini barra de XP abaixo do avatar */}
              <div className="absolute -bottom-1 left-0 right-0 h-1 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-purple-400 rounded-full transition-all duration-500"
                  style={{ width: `${xpProgress}%` }}
                />
              </div>
            </div>

            <div className="hidden xl:flex flex-col text-left">
              <span className="text-xs font-bold text-slate-200 truncate max-w-[100px] leading-tight">
                {profile?.nome || 'Estudante'}
              </span>
              <span className="text-[10px] text-cyan-400 font-semibold leading-tight">
                {profile?.role === 'admin' ? 'Administrador' : 'Concurseiro'}
              </span>
            </div>
          </button>

          {/* BOTÃO DE LOGOUT ELEGANTE */}
          <button
            onClick={handleLogout}
            className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 rounded-xl transition-all group"
            title="Encerrar sessão"
          >
            <LogOut className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          </button>

        </div>
      </div>
    </nav>
  )
}
