import { useState, useEffect, createContext, useContext, useCallback } from 'react'
import { supabase } from './lib/supabase'
import LoginScreen from './components/LoginScreen'
import Dashboard from './components/Dashboard'
import SimuladosList from './components/SimuladosList'
import ExamScreen from './components/ExamScreen'
import ExamResults from './components/ExamResults'
import RewardsStore from './components/RewardsStore'
import ContentViewer from './components/ContentViewer'
import AdminPanel from './components/AdminPanel'
import ProfileScreen from './components/ProfileScreen'
import Navbar from './components/Navbar'
import LevelUpModal from './components/LevelUpModal'
import ErrorBoundary from './components/ErrorBoundary'

// Parser seguro para roteamento baseado em hash (#view?params)
function parseHashState() {
  if (typeof window === 'undefined') return { view: 'dashboard', params: null }
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim()
  if (!rawHash) return { view: 'dashboard', params: null }

  const [view, queryString] = rawHash.split('?')
  const params = {}
  if (queryString) {
    const usp = new URLSearchParams(queryString)
    for (const [k, v] of usp.entries()) {
      params[k] = v
    }
  }
  return { view: view || 'dashboard', params: Object.keys(params).length > 0 ? params : null }
}

// Context global
export const AppContext = createContext(null)

export function useApp() {
  return useContext(AppContext)
}

export default function App() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  
  // Inicialização resiliente a partir do hash da URL
  const initialHash = parseHashState()
  const [currentView, setCurrentView] = useState(initialHash.view)
  const [viewParams, setViewParams] = useState(initialHash.params)
  const [levelUpData, setLevelUpData] = useState(null)

  // Sessão: só vale o login do Supabase Auth (e-mail + senha)
  const [recuperandoSenha, setRecuperandoSenha] = useState(false)
  const [erroPerfil, setErroPerfil] = useState('')

  const loadProfile = useCallback(async (authUser) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', authUser.id)
        .maybeSingle()

      if (error) throw error

      if (!data) {
        // Conta de login sem perfil no jogo: só o admin pode vincular
        setErroPerfil('Sua conta ainda não está liberada no sistema. Fale com o administrador.')
        setProfile(null)
        setSession(null)
        await supabase.auth.signOut().catch(() => {})
        return
      }

      setErroPerfil('')
      setProfile(data)
    } catch (err) {
      console.error('Error loading profile:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Remove a sessão antiga (login sem senha) que ficava salva no navegador
    localStorage.removeItem('concurseiro_session')

    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        setSession(session)
        if (session) {
          loadProfile(session.user)
        } else {
          setLoading(false)
        }
      })
      .catch((e) => {
        console.warn('Supabase auth getSession error:', e)
        setLoading(false)
      })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecuperandoSenha(true)
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setSession(session)
        // Evita chamar o Supabase dentro do callback (recomendação da biblioteca)
        if (event === 'SIGNED_IN' && session) setTimeout(() => loadProfile(session.user), 0)
      }
      if (event === 'SIGNED_OUT') {
        setSession(null)
        setProfile(null)
        setRecuperandoSenha(false)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [loadProfile])

  const refreshProfile = useCallback(async () => {
    const profileId = profile?.id
    if (!profileId) return

    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', profileId)
        .single()

      if (data) {
        if (profile && data.nivel > profile.nivel) {
          setLevelUpData({ oldLevel: profile.nivel, newLevel: data.nivel })
        }
        setProfile(data)
      }
    } catch (err) {
      console.error('Error refreshing profile:', err)
    }
  }, [profile])

  const navigate = useCallback((view, params = null) => {
    setCurrentView(view)
    setViewParams(params)

    try {
      if (!view || view === 'dashboard') {
        if (window.location.hash) {
          window.history.replaceState(null, '', window.location.pathname)
        }
      } else {
        let hash = `#${view}`
        if (params && Object.keys(params).length > 0) {
          const usp = new URLSearchParams(params)
          hash += `?${usp.toString()}`
        }
        if (window.location.hash !== hash) {
          window.location.hash = hash
        }
      }
    } catch (_) {}
  }, [])

  // Sincronização bidirecional com o histórico e hash da URL
  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseHashState()
      setCurrentView(parsed.view)
      setViewParams(parsed.params)
    }

    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const handleLogout = async () => {
    await supabase.auth.signOut().catch(() => {})
    setProfile(null)
    setSession(null)
    setCurrentView('dashboard')
    setViewParams(null)
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070a12] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 border-4 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
          <p className="text-cyan-400 font-medium animate-pulse">Carregando sistema...</p>
        </div>
      </div>
    )
  }

  if (recuperandoSenha) {
    return <LoginScreen modo="nova_senha" onSenhaDefinida={() => setRecuperandoSenha(false)} />
  }

  if (!session || !profile) {
    return <LoginScreen avisoInicial={erroPerfil} />
  }

  const renderView = () => {
    switch (currentView) {
      case 'dashboard':
        return <Dashboard />
      case 'simulados':
        return <SimuladosList />
      case 'exam':
        return <ExamScreen simuladoId={viewParams?.simuladoId} attemptId={viewParams?.attemptId} />
      case 'results':
        return <ExamResults attemptId={viewParams?.attemptId} />
      case 'rewards':
        return <RewardsStore />
      case 'content':
        return <ContentViewer simuladoId={viewParams?.simuladoId} conteudoId={viewParams?.conteudoId} />
      case 'admin':
        return <AdminPanel />
      case 'profile':
        return <ProfileScreen />
      default:
        return <Dashboard />
    }
  }

  return (
    <AppContext.Provider value={{
      session,
      profile,
      refreshProfile,
      navigate,
      currentView,
      viewParams,
      handleLogout
    }}>
      <div className="min-h-screen bg-[#070a12] text-slate-100">
        <Navbar />
        <main className="pt-20 pb-8 px-4 max-w-7xl mx-auto">
          <ErrorBoundary>
            {renderView()}
          </ErrorBoundary>
        </main>
        {levelUpData && (
          <LevelUpModal
            oldLevel={levelUpData.oldLevel}
            newLevel={levelUpData.newLevel}
            onClose={() => setLevelUpData(null)}
          />
        )}
      </div>
    </AppContext.Provider>
  )
}
