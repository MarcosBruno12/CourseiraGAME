import { useState, useEffect, useRef, useCallback, memo } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import { 
  ZoomIn, ZoomOut, ChevronLeft, ChevronRight, 
  AlertTriangle, ShieldCheck, FileText,
  Maximize2, Minimize2, Scan
} from 'lucide-react'

// Configura o worker do PDF.js de forma compatível com Vite
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString()
  } catch (err) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version || '6.3.289'}/build/pdf.worker.min.mjs`
  }
}

function convertDataURIToBinary(dataURI) {
  try {
    const base64Index = dataURI.indexOf(';base64,')
    if (base64Index !== -1) {
      const raw = window.atob(dataURI.substring(base64Index + 8))
      const rawLength = raw.length
      const array = new Uint8Array(new ArrayBuffer(rawLength))
      for (let i = 0; i < rawLength; i++) {
        array[i] = raw.charCodeAt(i)
      }
      return array
    }
  } catch (e) {
    console.warn('Erro ao decodificar dataURI do PDF:', e)
  }
  return null
}

/**
 * Componente individual de página do PDF
 * Possui seu próprio canvas e ciclo de vida isolado, garantindo renderização imediata e estável
 */
const PdfPageItem = memo(function PdfPageItem({ pdfDoc, pageNum, zoomScale }) {
  const canvasRef = useRef(null)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
  const [pageLoading, setPageLoading] = useState(true)

  useEffect(() => {
    let isCancelled = false
    let renderTask = null
    let loadedPage = null

    const render = async () => {
      const canvas = canvasRef.current
      if (!pdfDoc || !canvas) return

      try {
        setPageLoading(true)
        const page = await pdfDoc.getPage(pageNum)
        loadedPage = page
        if (isCancelled) return

        // Proporção de resolução (HiDPI para nitidez de leitura)
        const pixelRatio = Math.max(window.devicePixelRatio || 1, 1.5)
        const baseViewport = page.getViewport({ scale: zoomScale })
        const renderViewport = page.getViewport({ scale: zoomScale * pixelRatio })

        // Dimensões do buffer de desenho
        canvas.width = Math.floor(renderViewport.width)
        canvas.height = Math.floor(renderViewport.height)

        // Dimensões do estilo CSS para exibição correta na tela
        const displayWidth = Math.floor(baseViewport.width)
        const displayHeight = Math.floor(baseViewport.height)
        
        canvas.style.width = `${displayWidth}px`
        canvas.style.height = `${displayHeight}px`
        setDimensions({ width: displayWidth, height: displayHeight })

        const context = canvas.getContext('2d', { alpha: false })
        renderTask = page.render({
          canvasContext: context,
          viewport: renderViewport
        })

        await renderTask.promise
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`Erro ao desenhar página ${pageNum}:`, err)
        }
      } finally {
        if (!isCancelled) setPageLoading(false)
      }
    }

    render()

    return () => {
      isCancelled = true
      if (renderTask) {
        try {
          renderTask.cancel()
        } catch (_) {}
      }
      if (loadedPage) {
        try {
          loadedPage.cleanup()
        } catch (_) {}
      }
    }
  }, [pdfDoc, pageNum, zoomScale])

  return (
    <div 
      id={`pdf-page-${pageNum}`}
      className="relative bg-white rounded-xl shadow-2xl shadow-black/80 overflow-hidden border border-slate-700/60 my-2.5 transition-all flex flex-col items-center justify-center shrink-0"
      style={{
        width: dimensions.width ? `${dimensions.width}px` : '100%',
        minHeight: dimensions.height ? `${dimensions.height}px` : '500px',
        maxWidth: '100%'
      }}
    >
      {/* Badge com numeração da página */}
      <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-slate-950/80 backdrop-blur-md text-white text-[10px] font-mono font-bold pointer-events-none z-10 shadow-md border border-slate-700/50">
        Página {pageNum}
      </div>

      {pageLoading && !dimensions.height && (
        <div className="flex flex-col items-center justify-center py-28 text-slate-500 gap-2.5">
          <div className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
          <span className="text-xs font-medium">Renderizando página {pageNum}...</span>
        </div>
      )}

      <canvas
        ref={canvasRef}
        className="block mx-auto pointer-events-none max-w-full"
        style={{ 
          maxWidth: '100%', 
          height: dimensions.height ? `${dimensions.height}px` : 'auto' 
        }}
      />
    </div>
  )
})

export default function PdfCanvasViewer({ 
  url, 
  title = 'Caderno de Prova',
  initialZoom = 1.0,
  onFullscreenToggle = null,
  isFullscreen = false
}) {
  const [pdfDoc, setPdfDoc] = useState(null)
  const [totalPages, setTotalPages] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [zoomScale, setZoomScale] = useState(initialZoom)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  
  const containerRef = useRef(null)

  // Carrega o documento PDF via PDF.js
  useEffect(() => {
    let isCancelled = false
    let currentDoc = null

    if (!url) {
      setLoading(false)
      setError('Nenhum documento PDF fornecido.')
      return
    }

    const loadPdf = async () => {
      try {
        setLoading(true)
        setError(null)

        let loadingTask
        if (url.startsWith('data:application/pdf')) {
          const binary = convertDataURIToBinary(url)
          if (binary) {
            loadingTask = pdfjsLib.getDocument({ data: binary })
          } else {
            loadingTask = pdfjsLib.getDocument(url)
          }
        } else {
          loadingTask = pdfjsLib.getDocument(url)
        }

        const doc = await loadingTask.promise
        currentDoc = doc
        if (isCancelled) {
          doc.destroy()
          return
        }

        setPdfDoc(doc)
        setTotalPages(doc.numPages)
        setCurrentPage(1)
      } catch (err) {
        if (!isCancelled) {
          console.error('Erro ao carregar PDF com PDF.js:', err)
          setError('Não foi possível renderizar este PDF no leitor nativo.')
        }
      } finally {
        if (!isCancelled) setLoading(false)
      }
    }

    loadPdf()

    return () => {
      isCancelled = true
      if (currentDoc) {
        try {
          currentDoc.destroy()
        } catch (_) {}
      }
    }
  }, [url])

  // Ajusta automaticamente a escala de acordo com a largura disponível do container
  const handleFitWidth = useCallback(() => {
    if (containerRef.current) {
      const availableWidth = containerRef.current.clientWidth - 40
      if (availableWidth > 200) {
        // Largura base típica de folha de prova A4 (~595pt)
        const calculatedScale = Math.min(2.0, Math.max(0.6, availableWidth / 620))
        setZoomScale(Math.round(calculatedScale * 10) / 10)
      }
    }
  }, [])

  // Auto-fit ao carregar documento ou redimensionar janela
  useEffect(() => {
    if (totalPages > 0) {
      handleFitWidth()
    }
  }, [totalPages, handleFitWidth, isFullscreen])

  useEffect(() => {
    const handleResize = () => {
      handleFitWidth()
    }
    window.addEventListener('resize', handleResize)
    document.addEventListener('fullscreenchange', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('fullscreenchange', handleResize)
    }
  }, [handleFitWidth])

  // Rastreamento da página visível no scroll do container
  const handleScroll = () => {
    if (!containerRef.current || totalPages <= 1) return
    const containerTop = containerRef.current.scrollTop
    
    for (let p = 1; p <= totalPages; p++) {
      const el = document.getElementById(`pdf-page-${p}`)
      if (el) {
        const offsetTop = el.offsetTop
        if (offsetTop >= containerTop - 150) {
          setCurrentPage(p)
          break
        }
      }
    }
  }

  const scrollToPage = (pageNum) => {
    const targetEl = document.getElementById(`pdf-page-${pageNum}`)
    if (targetEl && containerRef.current) {
      containerRef.current.scrollTo({
        top: targetEl.offsetTop - 12,
        behavior: 'smooth'
      })
      setCurrentPage(pageNum)
    }
  }

  const handleZoom = (delta) => {
    setZoomScale(prev => Math.min(2.5, Math.max(0.5, Math.round((prev + delta) * 10) / 10)))
  }

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none overflow-hidden rounded-xl border border-slate-800/80">
      {/* BARRA SUPERIOR DE FERRAMENTAS DO VISUALIZADOR NATIVO */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-900 border-b border-slate-800 text-xs shrink-0">
        {/* Identificação do Caderno */}
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="font-semibold text-slate-200 truncate max-w-[160px] sm:max-w-[240px]">
            {title}
          </span>
          <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-bold">
            <ShieldCheck className="w-3 h-3" />
            Nativo PDF.js
          </span>
        </div>

        {/* Controles de Navegação e Zoom */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Navegação entre páginas */}
          {totalPages > 1 && (
            <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-lg px-2 py-1 gap-1.5">
              <button
                type="button"
                onClick={() => scrollToPage(Math.max(1, currentPage - 1))}
                disabled={currentPage <= 1}
                className="hover:text-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Página Anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] text-slate-300 min-w-[50px] text-center">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => scrollToPage(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage >= totalPages}
                className="hover:text-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Próxima Página"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Zoom & Ajuste */}
          <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => handleZoom(-0.15)}
              className="p-1 hover:text-cyan-400 text-slate-400 rounded transition-colors"
              title="Reduzir Zoom"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitWidth}
              className="px-2 font-mono text-[11px] text-cyan-400 hover:underline"
              title="Ajustar à largura do painel"
            >
              {Math.round(zoomScale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => handleZoom(0.15)}
              className="p-1 hover:text-cyan-400 text-slate-400 rounded transition-colors"
              title="Aumentar Zoom"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Botão de Tela Cheia / Expandir */}
          {onFullscreenToggle && (
            <button
              type="button"
              onClick={onFullscreenToggle}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition-colors"
              title={isFullscreen ? 'Reduzir' : 'Expandir Caderno'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* ÁREA DE RENDERIZAÇÃO DO DOCUMENTO PDF COM ROLAGEM SUAVE */}
      <div 
        ref={containerRef}
        onScroll={handleScroll}
        onContextMenu={(e) => e.preventDefault()}
        className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden bg-slate-950/95 p-3 sm:p-4 relative flex flex-col items-center select-none"
      >
        {loading && (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <div className="w-10 h-10 border-3 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin" />
            <span className="text-xs text-slate-400">Carregando caderno de prova em PDF.js...</span>
          </div>
        )}

        {error && (
          <div className="flex flex-col items-center justify-center py-20 text-center max-w-sm">
            <AlertTriangle className="w-10 h-10 text-amber-400 mb-2" />
            <p className="text-sm font-semibold text-slate-300">{error}</p>
            <p className="text-xs text-slate-500 mt-1">O arquivo pode estar corrompido ou inacessível.</p>
          </div>
        )}

        {!loading && !error && totalPages > 0 && pdfDoc && (
          Array.from({ length: totalPages }).map((_, idx) => {
            const pageNum = idx + 1
            return (
              <PdfPageItem
                key={`${pdfDoc.fingerprint || 'doc'}-page-${pageNum}`}
                pdfDoc={pdfDoc}
                pageNum={pageNum}
                zoomScale={zoomScale}
              />
            )
          })
        )}
      </div>
    </div>
  )
}
