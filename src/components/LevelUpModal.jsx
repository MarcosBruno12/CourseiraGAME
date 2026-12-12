import { useState, useEffect } from 'react'

export default function LevelUpModal({ oldLevel, newLevel, onClose }) {
  const [show, setShow] = useState(false)

  useEffect(() => {
    setTimeout(() => setShow(true), 100)

    // Auto-confetti effect with CSS
    const timer = setTimeout(() => {
      // Auto close after 5 seconds
    }, 5000)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div className={`fixed inset-0 z-[100] flex items-center justify-center p-4 transition-all duration-500 ${show ? 'opacity-100' : 'opacity-0'}`}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      
      <div className={`relative bg-gradient-to-b from-slate-800 to-slate-900 border border-yellow-500/30 rounded-3xl p-8 max-w-sm w-full text-center transform transition-all duration-700 ${show ? 'scale-100 translate-y-0' : 'scale-50 translate-y-20'}`}>
        {/* Glow effect */}
        <div className="absolute -inset-1 bg-gradient-to-r from-yellow-500/20 via-orange-500/20 to-yellow-500/20 rounded-3xl blur-xl" />
        
        <div className="relative">
          {/* Stars animation */}
          <div className="text-6xl mb-4 animate-bounce">🏆</div>
          
          <h2 className="text-2xl font-['Outfit'] font-bold text-yellow-400 mb-2">
            LEVEL UP!
          </h2>
          
          <div className="flex items-center justify-center gap-4 my-6">
            <div className="text-4xl font-bold text-slate-500">{oldLevel}</div>
            <div className="text-2xl text-yellow-400 animate-pulse">→</div>
            <div className="text-5xl font-bold bg-gradient-to-r from-yellow-400 to-orange-400 bg-clip-text text-transparent">
              {newLevel}
            </div>
          </div>
          
          <p className="text-slate-400 mb-6">
            Parabéns! Você subiu para o <span className="text-yellow-400 font-semibold">Nível {newLevel}</span>!
            Continue estudando para desbloquear mais recompensas!
          </p>
          
          <button
            onClick={onClose}
            className="px-8 py-3 bg-gradient-to-r from-yellow-500 to-orange-500 hover:from-yellow-400 hover:to-orange-400 text-black font-bold rounded-xl shadow-lg shadow-yellow-500/25 transition-all duration-300 active:scale-95"
          >
            Continuar! 🚀
          </button>
        </div>
      </div>
    </div>
  )
}
