import { createWorker } from 'tesseract.js'

/**
 * Serviço de OCR para Reconhecimento Óptico de Folhas de Gabarito
 * Processa imagens/scans e extrai as alternativas marcadas (A-E)
 */
export async function processGabaritoImage(imageSource, onProgress = null) {
  let worker = null
  try {
    if (onProgress) onProgress({ status: 'Inicializando motor OCR...', progress: 0.1 })
    
    worker = await createWorker('por', 1, {
      logger: (m) => {
        if (onProgress && m.status === 'recognizing text') {
          onProgress({
            status: 'Reconhecendo respostas na imagem...',
            progress: Math.min(0.95, 0.2 + (m.progress || 0) * 0.75)
          })
        }
      }
    })

    // Configura parâmetros de reconhecimento para focar em letras de gabarito e números
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789ABCDEabcde -:.)\n\r\t',
    })

    if (onProgress) onProgress({ status: 'Processando caracteres...', progress: 0.5 })

    const ret = await worker.recognize(imageSource)
    const rawText = ret.data.text || ''

    if (onProgress) onProgress({ status: 'Interpretando gabarito...', progress: 0.95 })

    const parsed = parseGabaritoText(rawText)

    if (onProgress) onProgress({ status: 'Concluído!', progress: 1.0 })

    return {
      success: true,
      rawText,
      confidence: ret.data.confidence,
      ...parsed
    }
  } catch (error) {
    console.error('Erro no OCR do gabarito:', error)
    return {
      success: false,
      error: error.message || 'Falha ao processar imagem via OCR'
    }
  } finally {
    if (worker) {
      try {
        await worker.terminate()
      } catch (e) {
        console.warn('Erro ao encerrar worker tesseract:', e)
      }
    }
  }
}

/**
 * Analisador inteligente de texto para extrair números de questões e alternativas (A, B, C, D, E)
 */
export function parseGabaritoText(text) {
  if (!text || typeof text !== 'string') {
    return { gabarito: [], detectedPairs: [], totalDetected: 0 }
  }

  const cleaned = text.toUpperCase()
  const detectedMap = new Map()

  // 1. Tentar casar padrões explícitos como: "1 - A", "1: B", "01. C", "1) D", "Q1 E", "1 A"
  const numberedRegex = /(?:Q(?:UESTÃO)?)?\s*(\d{1,3})\s*[.:\-) \s]\s*([A-E])\b/g
  let match

  while ((match = numberedRegex.exec(cleaned)) !== null) {
    const qNum = parseInt(match[1], 10)
    const letter = match[2]
    if (qNum > 0 && qNum <= 120 && !detectedMap.has(qNum)) {
      detectedMap.set(qNum, letter)
    }
  }

  // 2. Se encontrou questões numeradas com consistência
  if (detectedMap.size >= 3) {
    const maxQ = Math.max(...Array.from(detectedMap.keys()))
    const gabarito = []
    const detectedPairs = []

    for (let i = 1; i <= maxQ; i++) {
      const letter = detectedMap.get(i) || 'A' // Padrão se omitido
      const index = letter.charCodeAt(0) - 65
      gabarito.push(Math.max(0, Math.min(4, index)))
      detectedPairs.push({
        numero: i,
        letra: detectedMap.has(i) ? letter : '?',
        confiavel: detectedMap.has(i)
      })
    }

    return {
      gabarito,
      detectedPairs,
      totalDetected: detectedMap.size,
      metodo: 'numerado'
    }
  }

  // 3. Fallback: extração sequencial direta de letras [A-E]
  const sequentialMatches = cleaned.match(/[A-E]/g) || []
  const gabarito = sequentialMatches.map(l => l.charCodeAt(0) - 65)
  const detectedPairs = sequentialMatches.map((letter, idx) => ({
    numero: idx + 1,
    letra: letter,
    confiavel: true
  }))

  return {
    gabarito,
    detectedPairs,
    totalDetected: sequentialMatches.length,
    metodo: 'sequencial'
  }
}
