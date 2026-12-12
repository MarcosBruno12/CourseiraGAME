import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Tela de acesso com o login do Supabase (e-mail + senha).
// As contas são criadas apenas pelo administrador, no painel Admin.
// modo: 'entrar' (padrão), 'esqueci' ou 'nova_senha' (depois do link de recuperação)
export default function LoginScreen({ modo: modoInicial = 'entrar', avisoInicial = '', onSenhaDefinida }) {
  const [modo, setModo] = useState(modoInicial)
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(avisoInicial)
  const [success, setSuccess] = useState('')

  const trocarModo = (novo) => {
    setModo(novo)
    setError('')
    setSuccess('')
    setSenha('')
    setConfirmacao('')
  }

  const handleEntrar = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password: senha,
      })
      if (authErr) {
        // Mensagem genérica: não revela se o e-mail existe
        throw new Error(authErr.status === 429
          ? 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'
          : 'E-mail ou senha incorretos.')
      }
      // O App recebe o evento de login e carrega o perfil
    } catch (err) {
      setError(err.message)
      setLoading(false)
    }
  }

  const handleEsqueci = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setSuccess('')
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: window.location.origin,
      })
      if (resetErr && resetErr.status === 429) {
        throw new Error('Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo.')
      }
      // Mesma resposta exista ou não a conta
      setSuccess('Se este e-mail tiver uma conta, você vai receber um link para criar uma nova senha.')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleNovaSenha = async (e) => {
    e.preventDefault()
    setError('')
    if (senha.length < 8) {
      setError('A senha precisa ter pelo menos 8 caracteres.')
      return
    }
    if (senha !== confirmacao) {
      setError('As duas senhas não são iguais.')
      return
    }
    setLoading(true)
    try {
      const { error: updErr } = await supabase.auth.updateUser({ password: senha })
      if (updErr) throw updErr
      setSuccess('Senha alterada! Entrando no sistema...')
      if (onSenhaDefinida) setTimeout(onSenhaDefinida, 800)
    } catch (err) {
      setError('Não foi possível alterar a senha: ' + (err.message || ''))
    } finally {
      setLoading(false)
    }
  }

  const titulo = {
    entrar: 'Acesso ao Sistema',
    esqueci: 'Recuperar Senha',
    nova_senha: 'Criar Nova Senha',
  }[modo]

  const inputClass = 'w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:border-cyan-500 transition-colors'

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
            <h2 className="text-lg font-bold text-white">{titulo}</h2>
            <span className="px-2.5 py-1 bg-cyan-500/10 text-cyan-400 text-xs rounded-full border border-cyan-500/20 font-bold">
              🔒 Acesso Seguro
            </span>
          </div>

          <form
            onSubmit={modo === 'entrar' ? handleEntrar : modo === 'esqueci' ? handleEsqueci : handleNovaSenha}
            className="space-y-3.5"
          >
            {modo !== 'nova_senha' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">E-mail</label>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  placeholder="seu@email.com"
                  required
                />
              </div>
            )}

            {modo !== 'esqueci' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {modo === 'nova_senha' ? 'Nova senha' : 'Senha'}
                </label>
                <input
                  type="password"
                  autoComplete={modo === 'nova_senha' ? 'new-password' : 'current-password'}
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className={inputClass}
                  placeholder="••••••••"
                  minLength={modo === 'nova_senha' ? 8 : undefined}
                  required
                />
              </div>
            )}

            {modo === 'nova_senha' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Repita a nova senha</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmacao}
                  onChange={(e) => setConfirmacao(e.target.value)}
                  className={inputClass}
                  placeholder="••••••••"
                  required
                />
              </div>
            )}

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
              {loading
                ? 'Aguarde...'
                : modo === 'entrar' ? 'Entrar no Sistema'
                : modo === 'esqueci' ? 'Enviar link de recuperação'
                : 'Salvar nova senha'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-800 text-center space-y-2">
            {modo === 'entrar' && (
              <>
                <button
                  onClick={() => trocarModo('esqueci')}
                  className="text-xs text-slate-400 hover:text-cyan-400 transition-colors"
                >
                  Esqueci minha senha
                </button>
                <p className="text-[11px] text-slate-500">
                  Ainda não tem acesso? As contas são criadas pelo administrador.
                </p>
              </>
            )}
            {modo === 'esqueci' && (
              <button
                onClick={() => trocarModo('entrar')}
                className="text-xs text-slate-400 hover:text-cyan-400 transition-colors"
              >
                ← Voltar para o login
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
