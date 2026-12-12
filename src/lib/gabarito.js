import { supabase } from './supabase'

// O aluno não lê a coluna resposta_correta direto da tabela de questões.
// O gabarito vem da função gabarito_simulado, que só responde ao admin ou a
// quem já terminou aquele simulado.
export async function carregarGabarito(simuladoId) {
  if (!simuladoId) return []
  const { data, error } = await supabase.rpc('gabarito_simulado', { p_simulado_id: simuladoId })
  if (error) {
    console.warn('Gabarito indisponível:', error.message)
    return []
  }
  return data || []
}

// Junta a resposta certa em cada resposta do aluno (campo questoes.resposta_correta),
// no mesmo formato que as telas já usavam.
export async function juntarGabarito(respostas, simuladoId) {
  const gabarito = await carregarGabarito(simuladoId)
  const porQuestao = new Map(gabarito.map(g => [g.questao_id, g]))
  return respostas.map(r => {
    const g = porQuestao.get(r.questao_id)
    return {
      ...r,
      questoes: {
        ...(r.questoes || {}),
        ...(g ? { resposta_correta: g.resposta_correta, explicacao: g.explicacao } : {})
      }
    }
  })
}
