// Edge Function: o administrador cria, vincula, redefine senha e exclui contas.
// Só aceita chamadas de quem está logado com um perfil de role 'admin'.
// Publicada com "Verify JWT" LIGADO (padrão).
//
// Corpo da requisição (JSON):
//   { acao: 'criar', email, senha, nome, role, moedas, xp, nivel, ofensiva }
//   { acao: 'criar', email, senha, perfil_id }      -> dá acesso a um perfil que já existe
//   { acao: 'definir_senha', perfil_id, senha }
//   { acao: 'excluir', perfil_id }
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const emailValido = (e: unknown) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)
const senhaValida = (s: unknown) => typeof s === 'string' && s.length >= 8

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405)

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    )

    // 1. Quem está chamando precisa ser admin
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: { user } } = await admin.auth.getUser(token)
    if (!user) return json({ erro: 'Faça login novamente.' }, 401)

    const { data: quemChama } = await admin
      .from('profiles').select('id, role').eq('user_id', user.id).maybeSingle()
    if (quemChama?.role !== 'admin') {
      return json({ erro: 'Apenas o administrador pode gerenciar contas.' }, 403)
    }

    const body = await req.json()

    // 2. Ações
    if (body.acao === 'criar') {
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!emailValido(email)) return json({ erro: 'Informe um e-mail válido.' }, 400)
      if (!senhaValida(body.senha)) return json({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400)

      // Perfil existente que vai ganhar acesso (precisa estar sem login)
      if (body.perfil_id) {
        const { data: alvo } = await admin
          .from('profiles').select('id, user_id').eq('id', body.perfil_id).maybeSingle()
        if (!alvo) return json({ erro: 'Perfil não encontrado.' }, 404)
        if (alvo.user_id) return json({ erro: 'Este perfil já tem acesso.' }, 409)
      }

      const { data: criado, error: criarErr } = await admin.auth.admin.createUser({
        email,
        password: body.senha,
        email_confirm: true,
      })
      if (criarErr || !criado.user) {
        const jaExiste = /already|registered|exists/i.test(criarErr?.message ?? '')
        return json({ erro: jaExiste ? 'Já existe uma conta com este e-mail.' : (criarErr?.message ?? 'Erro ao criar conta.') }, 400)
      }

      const role = body.role === 'admin' ? 'admin' : 'estudante'
      const resultado = body.perfil_id
        ? await admin.from('profiles')
            .update({ user_id: criado.user.id, email })
            .eq('id', body.perfil_id).is('user_id', null)
            .select('id, nome, email').single()
        : await admin.from('profiles')
            .insert({
              user_id: criado.user.id,
              email,
              nome: String(body.nome ?? '').trim() || email.split('@')[0],
              role,
              moedas: Math.max(0, parseInt(body.moedas) || 0),
              xp: Math.max(0, parseInt(body.xp) || 0),
              xp_mensal: Math.max(0, parseInt(body.xp) || 0),
              nivel: Math.max(1, parseInt(body.nivel) || 1),
              ofensiva: Math.max(1, parseInt(body.ofensiva) || 1),
            })
            .select('id, nome, email').single()

      if (resultado.error) {
        // Desfaz a conta de login para não ficar solta
        await admin.auth.admin.deleteUser(criado.user.id)
        return json({ erro: resultado.error.message }, 400)
      }
      return json({ ok: true, perfil: resultado.data })
    }

    if (body.acao === 'definir_senha') {
      if (!senhaValida(body.senha)) return json({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400)
      const { data: alvo } = await admin
        .from('profiles').select('user_id').eq('id', body.perfil_id).maybeSingle()
      if (!alvo?.user_id) return json({ erro: 'Este perfil ainda não tem acesso.' }, 400)
      const { error } = await admin.auth.admin.updateUserById(alvo.user_id, { password: body.senha })
      if (error) return json({ erro: error.message }, 400)
      return json({ ok: true })
    }

    if (body.acao === 'excluir') {
      if (body.perfil_id === quemChama.id) return json({ erro: 'Você não pode excluir a sua própria conta.' }, 400)
      const { data: alvo } = await admin
        .from('profiles').select('id, user_id').eq('id', body.perfil_id).maybeSingle()
      if (!alvo) return json({ erro: 'Perfil não encontrado.' }, 404)

      const { error: delErr } = await admin.from('profiles').delete().eq('id', alvo.id)
      if (delErr) return json({ erro: delErr.message }, 400)
      if (alvo.user_id) await admin.auth.admin.deleteUser(alvo.user_id)
      return json({ ok: true })
    }

    return json({ erro: 'Ação desconhecida.' }, 400)
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 500)
  }
})
