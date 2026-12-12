import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function LoginScreen({ onLoginSuccess }) {
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('admin')
  const [isSignUp, setIsSignUp] = useState(false)
  const [fullName, setFullName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Preenchimento e login instantâneo para os 3 perfis do sistema
  const handleQuickLoginAs = async (roleType, defaultName, userLogin) => {
    setLoading(true)
    setError('')
    try {
      const email = `${userLogin}@concurseiro.pro`

      // 1. Procura perfil existente pelo email ou role
      let query = supabase.from('profiles').select('*')
      if (roleType === 'admin') {
        query = query.eq('role', 'admin')
      } else {
        query = query.eq('email', email)
      }

      const { data: existing, error: qErr } = await query.limit(1).single()

      if (existing) {
        if (onLoginSuccess) onLoginSuccess(existing)
        return
      }

      // 2. Se não existir, cria o perfil automaticamente
      const { data: newProfile, error: cErr } = await supabase
        .from('profiles')
        .insert({
          nome: defaultName,
          email: email,
          role: roleType,
          moedas: roleType === 'admin' ? 9999 : 250,
          xp: roleType === 'admin' ? 5000 : 350,
          xp_mensal: roleType === 'admin' ? 0 : 350,
          nivel: roleType === 'admin' ? 10 : 2,
          ofensiva: 3
        })
        .select()
        .single()

      if (cErr) throw cErr
      if (newProfile && onLoginSuccess) onLoginSuccess(newProfile)
    } catch (err) {
      console.error('Quick login error:', err)
      setError('Erro no login rápido: ' + err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setSuccess('')

    const cleanUser = username.trim()

    try {
      // 1. Verificação direta de conta ADMIN
      const isAdminAttempt =
        (cleanUser.toLowerCase() === 'admin' ||
         cleanUser.toLowerCase() === 'admin@admin.com' ||
         cleanUser.toLowerCase() === 'admin@concurseiro.pro') &&
        password === 'admin'

      if (isAdminAttempt) {
        await handleQuickLoginAs('admin', 'Administrador', 'admin')
        return
      }

      // 2. Fluxo de Cadastro
      if (isSignUp) {
        const emailToUse = cleanUser.includes('@') ? cleanUser : `${cleanUser}@concurseiro.pro`
        const { data: newStudent, error: studentErr } = await supabase
          .from('profiles')
          .insert({
            nome: fullName.trim() || cleanUser,
            email: emailToUse,
            role: 'estudante',
            moedas: 100,
            xp: 0,
            xp_mensal: 0,
            nivel: 1,
            ofensiva: 1
          })
          .select()
          .single()

        if (studentErr) {
          throw studentErr
        } else if (newStudent && onLoginSuccess) {
          onLoginSuccess(newStudent)
          return
        }
      } else {
        // 3. Fluxo de Login Aluno
        const emailToUse = cleanUser.includes('@') ? cleanUser : `${cleanUser}@concurseiro.pro`
        const { data: existingProf, error: findErr } = await supabase
          .from('profiles')
          .select('*')
          .or(`email.eq.${emailToUse},nome.ilike.${cleanUser}`)
          .limit(1)
          .single()

        if (existingProf && onLoginSuccess) {
          onLoginSuccess(existingProf)
          return
        }

        throw new Error('Usuário ou senha incorretos. Utilize os botões de acesso rápido abaixo para testar.')
      }
    } catch (err) {
      setError(err.message || 'Erro ao realizar login')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#070a12] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background glow futurista */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-1/2 -left-1/2 w-full h-full bg-gradient-to-br from-cyan-500/10 via-transparent to-transparent rounded-full blur-3xl animate-pulse" />
        <div className="absolute -bottom-1/2 -right-1/2 w-full h-full bg-gradient-to-tl from-purple-500/10 via-transparent to-transparent rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
      </div>

      <div className="relative z-10 w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 mb-3 shadow-lg shadow-cyan-500/25">
            <span className="text-3xl">⚡</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold bg-gradient-to-r from-cyan-400 via-blue-400 to-purple-400 bg-clip-text text-transparent">
            Concurseiro Pro
          </h1>
          <p className="text-slate-400 text-xs mt-1">Sistema de Simulados Gamificado com Auditoria Antifraude</p>
        </div>

        {/* Card */}
        <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-3xl p-7 shadow-2xl">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-lg font-bold text-white">
              {isSignUp ? 'Criar Conta' : 'Acesso ao Sistema'}
            </h2>
            <span className="px-2.5 py-1 bg-cyan-500/10 text-cyan-400 text-xs rounded-full border border-cyan-500/20 font-bold">
              v2.0 Gamificada
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {isSignUp && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Nome Completo</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:border-cyan-500 transition-colors"
                  placeholder="Seu nome"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Usuário ou Email</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:border-cyan-500 transition-colors"
                placeholder="admin, isaac, marcos..."
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Senha</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:border-cyan-500 transition-colors"
                placeholder="••••••••"
                required
              />
            </div>

            {error && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-start gap-2">
                <span>⚠️</span>
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-start gap-2">
                <span>✅</span>
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold rounded-xl text-sm transition-all shadow-lg shadow-cyan-500/20 active:scale-98 disabled:opacity-50"
            >
              {loading ? 'Entrando...' : isSignUp ? 'Criar Conta' : 'Entrar no Sistema'}
            </button>
          </form>

          {/* ACESSO RÁPIDO PARA OS 2 A 3 USUÁRIOS DO SISTEMA */}
          <div className="mt-6 pt-5 border-t border-slate-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5 text-center">
              Acesso Rápido com 1 Clique (2 a 3 Usuários)
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleQuickLoginAs('admin', 'Administrador', 'admin')}
                className="p-2.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-xl text-xs font-bold text-center transition-all active:scale-95 flex flex-col items-center gap-1"
              >
                <span>👑</span>
                <span className="text-[11px]">Admin</span>
              </button>
              <button
                type="button"
                onClick={() => handleQuickLoginAs('estudante', 'Isaac Aluno', 'isaac')}
                className="p-2.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 rounded-xl text-xs font-bold text-center transition-all active:scale-95 flex flex-col items-center gap-1"
              >
                <span>🎓</span>
                <span className="text-[11px]">Aluno Isaac</span>
              </button>
              <button
                type="button"
                onClick={() => handleQuickLoginAs('estudante', 'Marcos Aluno', 'marcos')}
                className="p-2.5 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-xl text-xs font-bold text-center transition-all active:scale-95 flex flex-col items-center gap-1"
              >
                <span>🎓</span>
                <span className="text-[11px]">Aluno Marcos</span>
              </button>
            </div>
          </div>

          <div className="mt-4 text-center">
            <button
              onClick={() => { setIsSignUp(!isSignUp); setError(''); setSuccess('') }}
              className="text-xs text-slate-400 hover:text-cyan-400 transition-colors"
            >
              {isSignUp ? '← Já tem conta? Entrar' : 'Cadastrar outro aluno'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
