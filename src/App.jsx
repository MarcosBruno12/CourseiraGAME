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

  // Auth listener & session restore
  useEffect(() => {
    const initAuth = async () => {
      // 1. Check local session (e.g. admin or custom user)
      const stored = localStorage.getItem('concurseiro_session')
      if (stored) {
        try {
          const parsed = JSON.parse(stored)
          if (parsed?.profile?.id) {
            const { data } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', parsed.profile.id)
              .single()
            if (data) {
              setSession(parsed.session || { user: { id: data.id, email: data.email } })
              setProfile(data)
              setLoading(false)
              return
            }
          }
        } catch (e) {
          console.warn('Could not restore session from storage:', e)
        }
      }

      // 2. Fallback to Supabase Auth session
      try {
        const { data: { session } } = await supabase.auth.getSession()
        setSession(session)
        if (session) {
          await loadProfile(session.user.id)
        }
      } catch (e) {
        console.warn('Supabase auth getSession error:', e)
      } finally {
        setLoading(false)
      }
    }

    initAuth()

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setSession(session)
        loadProfile(session.user.id)
      } else {
        const stored = localStorage.getItem('concurseiro_session')
        if (!stored) {
          setProfile(null)
          setSession(null)
          setLoading(false)
        }
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  const loginWithProfile = useCallback((profileData) => {
    const userSession = {
      user: {
        id: profileData.user_id || profileData.id,
        email: profileData.email || 'admin@concurseiro.pro',
      }
    }
    setSession(userSession)
    setProfile(profileData)
    localStorage.setItem('concurseiro_session', JSON.stringify({
      session: userSession,
      profile: profileData
    }))
  }, [])

  const loadProfile = useCallback(async (userId) => {
    try {
      let { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .single()

      if (error && error.code === 'PGRST116') {
        // Profile doesn't exist, create one
        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert({
            user_id: userId,
            nome: session?.user?.email?.split('@')[0] || 'Concurseiro',
            email: session?.user?.email,
            role: 'estudante',
            moedas: 100,
            xp: 0,
            nivel: 1,
            ofensiva: 1
          })
          .select()
          .single()

        if (createError) throw createError
        data = newProfile
      } else if (error) {
        throw error
      }

      setProfile(data)
    } catch (err) {
      console.error('Error loading profile:', err)
    } finally {
      setLoading(false)
    }
  }, [session])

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
        const stored = localStorage.getItem('concurseiro_session')
        if (stored) {
          try {
            const parsed = JSON.parse(stored)
            localStorage.setItem('concurseiro_session', JSON.stringify({
              ...parsed,
              profile: data
            }))
          } catch (e) {}
        }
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
    localStorage.removeItem('concurseiro_session')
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

  if (!session) {
    return <LoginScreen onLoginSuccess={loginWithProfile} />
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
