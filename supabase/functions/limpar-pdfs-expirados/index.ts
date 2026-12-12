// Edge Function: apaga do Storage os PDFs de provas com mais de 3 dias.
// É chamada de hora em hora pelo pg_cron (ver supabase/migrations).
// Publicada com "Verify JWT" desligado: só apaga o que já venceu,
// então chamá-la a mais não causa nenhum dano.
import { createClient } from 'npm:@supabase/supabase-js@2'

const BUCKET = 'provas'

Deno.serve(async () => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  const { data: vencidos, error } = await supabase
    .from('simulados')
    .select('id, pdf_path')
    .not('pdf_path', 'is', null)
    .lte('pdf_expira_em', new Date().toISOString())

  if (error) {
    return Response.json({ ok: false, erro: error.message }, { status: 500 })
  }

  if (!vencidos || vencidos.length === 0) {
    return Response.json({ ok: true, removidos: 0 })
  }

  const { error: rmErr } = await supabase.storage
    .from(BUCKET)
    .remove(vencidos.map((s) => s.pdf_path))

  if (rmErr) {
    return Response.json({ ok: false, erro: rmErr.message }, { status: 500 })
  }

  const { error: upErr } = await supabase
    .from('simulados')
    .update({ pdf_url: null, pdf_path: null })
    .in('id', vencidos.map((s) => s.id))

  if (upErr) {
    return Response.json({ ok: false, erro: upErr.message }, { status: 500 })
  }

  return Response.json({ ok: true, removidos: vencidos.length })
})
