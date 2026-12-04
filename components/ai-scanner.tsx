'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import Fuse from 'fuse.js'
import { createWorker } from 'tesseract.js'
import { Camera, CameraOff, ImagePlus, ScanLine } from 'lucide-react'

export type CatalogItem = { id: number; name: string; price: number }
export type CartAddition = { productId: number; quantity: number }

type Recognition = {
  name: string
  quantity: number
  brand: string | null
  description: string
  useCase: string
  catalogId: number | null
  confidence: number
}

type Suggestion = Recognition & { productId: number | null }

type RecognitionResponse = { transcript: string; items: Recognition[] }

const MAX_IMAGE_SIDE = 1600
const JPEG_QUALITY = 0.85
const MIN_CONFIDENCE_TO_SUGGEST = 0.5
const CATALOG_MATCH_THRESHOLD = 0.3

function imageToJpegDataUrl(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
}

export default function AiScanner({
  catalog,
  onAddItems,
  onViewCart,
}: {
  catalog: CatalogItem[]
  onAddItems: (additions: CartAddition[]) => void
  onViewCart: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const resultsTitleRef = useRef<HTMLHeadingElement>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [photo, setPhoto] = useState('')
  const [transcript, setTranscript] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [analyzed, setAnalyzed] = useState(false)
  const [added, setAdded] = useState(false)
  const [scanError, setScanError] = useState('')
  const [manualMode, setManualMode] = useState(false)
  const [manualText, setManualText] = useState('')

  const catalogSearch = useMemo(
    () => new Fuse(catalog, { keys: ['name'], threshold: CATALOG_MATCH_THRESHOLD }),
    [catalog],
  )

  const resolveProductId = (item: Recognition): number | null => {
    if (item.catalogId !== null && catalog.some((product) => product.id === item.catalogId)) return item.catalogId
    return catalogSearch.search(item.name)[0]?.item.id ?? null
  }

  useEffect(() => {
    if (!cameraOn) return
    let active = true
    let stream: MediaStream | null = null

    Promise.resolve()
      .then(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }))
      .then((mediaStream) => {
        if (!active) {
          mediaStream.getTracks().forEach((track) => track.stop())
          return
        }
        stream = mediaStream
        if (videoRef.current) videoRef.current.srcObject = mediaStream
      })
      .catch(() => {
        if (!active) return
        setCameraError('No pudimos acceder a la cámara. Revisa los permisos del navegador o sube una foto.')
        setCameraOn(false)
      })

    return () => {
      active = false
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [cameraOn])

  useEffect(() => {
    if (analyzed) resultsTitleRef.current?.focus()
  }, [analyzed])

  const createLocalSuggestions = (text: string): Suggestion[] => {
    const lines = text.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean)
    const matches = lines.flatMap((line) => {
      const quantity = Number(line.match(/(?:^|\s|x)(\d+)(?=\s|$)/i)?.[1] ?? 1)
      const name = line.replace(/(?:^|\s|x)\d+(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim()
      const product = catalogSearch.search(name)[0]?.item
      return product ? [{ name: product.name, quantity: Math.max(1, quantity), brand: null, description: 'Coincidencia encontrada en el catálogo.', useCase: '', catalogId: product.id, confidence: 0.8, productId: product.id }] : []
    })
    return matches.length ? matches : catalog.filter((product) => text.toLowerCase().includes(product.name.toLowerCase())).map((product) => ({ name: product.name, quantity: 1, brand: null, description: 'Coincidencia encontrada en el catálogo.', useCase: '', catalogId: product.id, confidence: 0.8, productId: product.id }))
  }

  const showSuggestions = (text: string, message = '') => {
    const nextSuggestions = createLocalSuggestions(text)
    setTranscript(text)
    setSuggestions(nextSuggestions)
    setSelected(new Set(nextSuggestions.map((_, index) => index)))
    setAnalyzed(true)
    setScanError(nextSuggestions.length ? message : 'No encontramos coincidencias. Revisa el texto y prueba otra imagen.')
  }

  const analyzeWithOcr = async (imageDataUrl: string) => {
    setAnalyzing(true)
    setScanError('')
    setPhoto(imageDataUrl)
    try {
      const worker = await createWorker('spa', 1, { logger: (message) => setScanError(message.status === 'recognizing text' ? `Leyendo imagen sin IA... ${Math.round(message.progress * 100)}%` : '') })
      const { data } = await worker.recognize(imageDataUrl)
      await worker.terminate()
      showSuggestions(data.text, 'La imagen fue leída localmente. Confirma las coincidencias antes de agregarlas.')
    } catch {
      setManualMode(true)
      setScanError('No se pudo leer la imagen localmente. Puedes escribir la lista para buscarla en el catálogo.')
    } finally {
      setAnalyzing(false)
    }
  }

  const analyzeManually = () => showSuggestions(manualText)

  const analyze = async (imageDataUrl: string) => {
    setAnalyzing(true)
    setScanError('')
    setAnalyzed(false)
    setAdded(false)
    setPhoto(imageDataUrl)

    try {
      const response = await fetch('/api/recognize-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageDataUrl, catalog: catalog.map(({ id, name }) => ({ id, name })) }),
      })
      if (!response.ok) {
        if (response.status === 413) throw new Error('La imagen pesa demasiado. Prueba con una foto más cercana o con menos resolución.')
        if (response.status === 400) throw new Error('La imagen no tiene un formato compatible. Usa JPG, PNG o WebP.')
        throw new Error('El servicio de IA no está disponible en este momento.')
      }

      const data = (await response.json()) as RecognitionResponse
      const nextSuggestions: Suggestion[] = data.items.map((item) => ({
        ...item,
        productId: item.confidence >= MIN_CONFIDENCE_TO_SUGGEST ? resolveProductId(item) : null,
      }))
      setTranscript(data.transcript)
      setSuggestions(nextSuggestions)
      setSelected(new Set(nextSuggestions.flatMap((item, index) => (item.productId !== null ? [index] : []))))
      setAnalyzed(true)
    } catch (error) {
      setScanError(error instanceof Error ? `${error.message} Intentaremos leerla localmente.` : 'La IA no está disponible. Intentaremos leer la imagen localmente.')
      await analyzeWithOcr(imageDataUrl)
    } finally {
      setAnalyzing(false)
    }
  }

  const captureFromCamera = () => {
    const video = videoRef.current
    if (!video?.videoWidth) {
      setScanError('La cámara todavía se está iniciando. Intenta de nuevo en un momento.')
      return
    }
    void analyze(imageToJpegDataUrl(video, video.videoWidth, video.videoHeight))
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setScanError('Selecciona una imagen (JPG, PNG o WebP).')
      return
    }

    try {
      const bitmap = await createImageBitmap(file)
      const dataUrl = imageToJpegDataUrl(bitmap, bitmap.width, bitmap.height)
      bitmap.close()
      void analyze(dataUrl)
    } catch {
      setScanError('No pudimos leer esa imagen. Intenta con otra foto.')
    }
  }

  const toggleSuggestion = (index: number) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })

  const addSelectedToCart = () => {
    const additions = suggestions.flatMap((item, index) =>
      item.productId !== null && selected.has(index) ? [{ productId: item.productId, quantity: item.quantity }] : [],
    )
    if (!additions.length) return
    onAddItems(additions)
    setAdded(true)
  }

  const selectableCount = suggestions.filter((item) => item.productId !== null).length
  const selectedCount = suggestions.filter((item, index) => item.productId !== null && selected.has(index)).length
  const resultsTitle =
    suggestions.length === 0
      ? 'No detectamos productos en la imagen'
      : suggestions.length === 1
        ? 'Detectamos 1 producto'
        : `Detectamos ${suggestions.length} productos`

  return (
    <section className="page-content scanner">
      <div className="scanner-intro">
        <p className="eyebrow">Reconocimiento con IA</p>
        <h2>Apunta a tus útiles</h2>
        <p className="muted">
          Toma una foto de tu lista o de tus productos. Transcribimos el texto, te sugerimos qué agregar y tú decides.
        </p>
      </div>

      <div className="scanner-view">
        {cameraOn ? (
          <>
            <video
              ref={videoRef}
              className="scanner-video"
              autoPlay
              muted
              playsInline
              aria-label="Vista de la cámara para escanear productos"
            />
            <span className="scanner-frame" aria-hidden="true" />
          </>
        ) : (
          <div className="scanner-placeholder">
            <ScanLine aria-hidden="true" />
            <p>La cámara está apagada</p>
          </div>
        )}
      </div>

      <div className="scanner-actions">
        <button type="button" className="primary-button" onClick={() => setCameraOn((on) => !on)} aria-pressed={cameraOn}>
          {cameraOn ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}
          {cameraOn ? 'Apagar cámara' : 'Encender cámara'}
        </button>
        {cameraOn && (
          <button type="button" className="primary-button" onClick={captureFromCamera} disabled={analyzing}>
            <ScanLine aria-hidden="true" />
            Detectar productos
          </button>
        )}
        <button
          type="button"
          className="secondary-button"
          onClick={() => fileInputRef.current?.click()}
          disabled={analyzing}
        >
          <ImagePlus aria-hidden="true" />
          Subir foto desde galería
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Seleccionar una foto de tu lista o de tus productos"
          onChange={handleFileChange}
        />
      </div>

      {cameraError && <p className="auth-error" role="alert">{cameraError}</p>}
      {scanError && <p className="auth-error" role="alert">{scanError}</p>}
      <p className="scanner-status" role="status" aria-live="polite">
        {analyzing ? 'Analizando la imagen...' : ''}
      </p>

      <div className="manual-scanner">
        <button type="button" className="secondary-button" onClick={() => setManualMode((mode) => !mode)}>
          {manualMode ? 'Ocultar búsqueda manual' : 'Escribir lista manualmente'}
        </button>
        {manualMode && (
          <div className="manual-scanner-form">
            <label htmlFor="manual-scan-text">Escribe tu lista o los productos</label>
            <textarea id="manual-scan-text" value={manualText} onChange={(event) => setManualText(event.target.value)} placeholder="Ej.: 2 cuadernos espiral A4\ncolores largos x12" rows={4} />
            <button type="button" className="primary-button" onClick={analyzeManually} disabled={!manualText.trim()}>
              Buscar en el catálogo
            </button>
          </div>
        )}
      </div>

      {photo && <img className="scanner-photo" src={photo} alt="Última foto analizada" />}

      {analyzed && (
        <section className="scan-results" aria-labelledby="scan-results-title">
          <h2 id="scan-results-title" ref={resultsTitleRef} tabIndex={-1}>
            {resultsTitle}
          </h2>

          {transcript && (
            <details className="scan-transcript">
              <summary>Ver texto transcrito</summary>
              <pre>{transcript}</pre>
            </details>
          )}

          {suggestions.length > 0 && (
            <>
              <p className="muted">Marca los productos que quieres agregar a tu carrito.</p>
              <ul className="scan-suggestions">
                {suggestions.map((item, index) => {
                  const product = catalog.find((candidate) => candidate.id === item.productId)
                  const isChecked = selected.has(index)
                  const inputId = `scan-item-${index}`
                  return (
                    <li key={`${item.name}-${index}`} className="scan-result">
                      <div>
                        <b>
                          {item.quantity} × {item.name}
                        </b>
                        {item.brand && <span className="scan-brand">Marca: {item.brand}</span>}
                        {product ? (
                          <p>
                            Catálogo: {product.name} · S/ {product.price.toFixed(2)}
                          </p>
                        ) : (
                          <p>No está en el catálogo</p>
                        )}
                        <p>{item.description}</p>
                        <small>Confianza: {Math.round(item.confidence * 100)}%</small>
                      </div>
                      <label className="scan-toggle" htmlFor={inputId}>
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={isChecked}
                          disabled={!product || added}
                          onChange={() => toggleSuggestion(index)}
                        />
                        <span>{product ? (isChecked ? 'Agregar al carrito' : 'No agregar') : 'No disponible'}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>

              {added ? (
                <>
                  <p className="scan-added" role="status">
                    Productos agregados a tu carrito.
                  </p>
                  <button type="button" className="primary-button" onClick={onViewCart}>
                    Ver mi carrito
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="primary-button"
                  onClick={addSelectedToCart}
                  disabled={selectedCount === 0}
                >
                  {selectedCount === 0
                    ? `Selecciona productos (${selectableCount} disponibles)`
                    : `Agregar ${selectedCount} ${selectedCount === 1 ? 'producto' : 'productos'} al carrito`}
                </button>
              )}
            </>
          )}
        </section>
      )}
    </section>
  )
}
