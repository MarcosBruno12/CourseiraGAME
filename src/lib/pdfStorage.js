import { supabase } from './supabase'

// Bucket do Supabase Storage onde ficam os PDFs das provas
export const PDF_BUCKET = 'provas'

// Quantos dias o PDF fica disponível depois do upload.
// Depois disso a limpeza automática (Edge Function "limpar-pdfs-expirados")
// apaga o arquivo do Storage e ninguém mais consegue abrir.
export const PDF_VALIDADE_DIAS = 3

// Envia o PDF para o Storage e devolve o que deve ser salvo no simulado
export async function uploadPdfProva(file) {
  const path = `${crypto.randomUUID()}.pdf`

  const { error } = await supabase.storage
    .from(PDF_BUCKET)
    .upload(path, file, { contentType: 'application/pdf', upsert: false })

  if (error) throw error

  const { data } = supabase.storage.from(PDF_BUCKET).getPublicUrl(path)
  const expiraEm = new Date(Date.now() + PDF_VALIDADE_DIAS * 24 * 60 * 60 * 1000)

  return {
    pdf_url: data.publicUrl,
    pdf_path: path,
    pdf_expira_em: expiraEm.toISOString(),
  }
}

// Apaga um PDF do Storage (ignora se já não existir)
export async function removerPdfProva(path) {
  if (!path) return
  const { error } = await supabase.storage.from(PDF_BUCKET).remove([path])
  if (error) console.error('Erro ao remover PDF do Storage:', error)
}

export function pdfExpirado(simulado) {
  if (!simulado?.pdf_expira_em) return false
  return new Date(simulado.pdf_expira_em).getTime() <= Date.now()
}

// O PDF só pode ser aberto se existir e ainda estiver no prazo
export function pdfDisponivel(simulado) {
  return Boolean(simulado?.pdf_url) && !pdfExpirado(simulado)
}

// Texto curto do tipo "expira em 2d 5h" ou "expirado"
export function textoValidadePdf(simulado) {
  if (!simulado?.pdf_expira_em) return null
  const restante = new Date(simulado.pdf_expira_em).getTime() - Date.now()
  if (restante <= 0) return 'expirado'
  const horas = Math.floor(restante / (60 * 60 * 1000))
  const dias = Math.floor(horas / 24)
  if (dias > 0) return `expira em ${dias}d ${horas % 24}h`
  if (horas > 0) return `expira em ${horas}h`
  return 'expira em menos de 1h'
}
