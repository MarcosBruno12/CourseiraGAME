// Datas do ciclo mensal no horário de Brasília (o mesmo que o banco usa
// para zerar o XP do mês e contar a ofensiva).
const FUSO = 'America/Sao_Paulo'

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]

// 'YYYY-MM' de uma data (padrão: agora)
export function mesDe(data = new Date()) {
  const d = data instanceof Date ? data : new Date(data)
  if (Number.isNaN(d.getTime())) return ''
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit' })
    .formatToParts(d)
  const ano = partes.find(p => p.type === 'year')?.value
  const mes = partes.find(p => p.type === 'month')?.value
  return `${ano}-${mes}`
}

export function mesAtual() {
  return mesDe(new Date())
}

// 'YYYY-MM' -> 'Dezembro / 2026'
export function nomeDoMes(mesAno = mesAtual()) {
  const [ano, mes] = String(mesAno).split('-')
  return `${MESES[Number(mes) - 1] || ''} / ${ano}`
}

// Meta do mês atual; se o admin ainda não cadastrou, usa os números da
// última meta salva, com o título do mês atual.
export function metaDoMes(metas) {
  const atual = mesAtual()
  const lista = metas || []
  const doMes = lista.find(m => m.mes_ano === atual)
  if (doMes) return { ...doMes, titulo: doMes.titulo || `Meta de ${nomeDoMes(atual)}` }
  const ultima = [...lista].sort((a, b) => String(b.mes_ano).localeCompare(String(a.mes_ano)))[0]
  return {
    meta_simulados: ultima?.meta_simulados ?? 12,
    meta_xp: ultima?.meta_xp ?? 2500,
    recompensa_moedas: ultima?.recompensa_moedas ?? 150,
    recompensa_xp: ultima?.recompensa_xp ?? 0,
    mes_ano: atual,
    titulo: `Meta de ${nomeDoMes(atual)}`
  }
}
