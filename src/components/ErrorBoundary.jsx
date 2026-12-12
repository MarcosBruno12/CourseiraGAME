import React from 'react'
import { RefreshCw, Home, ShieldAlert, Bug } from 'lucide-react'

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { 
      hasError: false, 
      error: null, 
      errorInfo: null 
    }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo })
    console.error('ErrorBoundary capturou uma falha não tratada:', error, errorInfo)

    // Telemetria / Log silencioso no Supabase caso a tabela de logs exista
    try {
      const stored = localStorage.getItem('concurseiro_session')
      let userEmail = 'anon'
      if (stored) {
        const parsed = JSON.parse(stored)
        userEmail = parsed?.profile?.email || parsed?.profile?.nome || 'usuario'
      }

      // Salva no log local de emergência
      const clientLogs = JSON.parse(localStorage.getItem('client_error_reports') || '[]')
      clientLogs.push({
        timestamp: new Date().toISOString(),
        user: userEmail,
        message: error?.message || String(error),
        stack: error?.stack,
        componentStack: errorInfo?.componentStack
      })
      localStorage.setItem('client_error_reports', JSON.stringify(clientLogs.slice(-20)))
    } catch (_) {}
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null })
    if (this.props.onReset) {
      this.props.onReset()
    }
  }

  handleReload = () => {
    window.location.reload()
  }

  handleGoHome = () => {
    this.setState({ hasError: false, error: null, errorInfo: null })
    window.location.hash = ''
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback({
          error: this.state.error,
          resetErrorBoundary: this.handleReset
        })
      }

      return (
        <div className="min-h-[400px] flex items-center justify-center p-6">
          <div className="max-w-xl w-full bg-slate-900/90 border border-rose-500/30 rounded-2xl p-6 sm:p-8 backdrop-blur-xl shadow-2xl shadow-rose-950/20 text-center">
            <div className="inline-flex p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 mb-4 animate-pulse">
              <ShieldAlert className="w-10 h-10" />
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">
              Ops! Ocorreu uma instabilidade inesperada
            </h2>
            
            <p className="text-slate-300 text-sm mb-6 leading-relaxed">
              O sistema protegeu seus dados. Se você estava realizando um simulado, suas respostas e tempo continuam <strong className="text-emerald-400">seguros no cache local</strong>.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 mb-6">
              <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-sm transition-all shadow-lg shadow-cyan-600/20 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Tentar Recuperar Tela
              </button>

              <button
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm border border-slate-700 transition-all cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Recarregar Página
              </button>

              <button
                onClick={this.handleGoHome}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm border border-slate-700 transition-all cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Voltar ao Início
              </button>
            </div>

            {this.state.error && (
              <details className="text-left bg-black/40 border border-slate-800 rounded-xl p-3 text-xs text-slate-400">
                <summary className="cursor-pointer font-medium text-slate-300 flex items-center gap-2 select-none">
                  <Bug className="w-3.5 h-3.5 text-rose-400" />
                  Detalhes técnicos para suporte
                </summary>
                <div className="mt-2.5 overflow-x-auto space-y-2 font-mono text-[11px] text-rose-300">
                  <p className="font-semibold text-rose-400">{this.state.error.toString()}</p>
                  {this.state.error.stack && (
                    <pre className="text-slate-400 whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {this.state.error.stack}
                    </pre>
                  )}
                </div>
              </details>
            )}
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

export default ErrorBoundary
