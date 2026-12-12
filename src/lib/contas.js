import { supabase } from './supabase'

// Chama a Edge Function "gerenciar-usuarios" (só funciona para o admin).
// Devolve o corpo da resposta ou lança um Error com a mensagem do servidor.
export async function gerenciarUsuarios(body) {
  const { data, error } = await supabase.functions.invoke('gerenciar-usuarios', { body })
  if (error) {
    let mensagem = error.message
    try {
      const detalhe = await error.context?.json?.()
      if (detalhe?.erro) mensagem = detalhe.erro
    } catch (_) { /* resposta sem JSON */ }
    throw new Error(mensagem)
  }
  if (data?.erro) throw new Error(data.erro)
  return data
}
