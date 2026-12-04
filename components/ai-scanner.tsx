'use client'

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Camera, CameraOff, ImagePlus, ScanLine } from 'lucide-react'

export type CatalogItem = { id: number; name: string; price: number }

type Recognition = {
  name: string
  brand: string | null
  description: string
  useCase: string
  catalogId: number | null
  confidence: number
}

type CatalogMatch = Recognition & { catalogId: number }

const MAX_IMAGE_SIDE = 1024
const MIN_CONFIDENCE_TO_ADD = 0.6

function imageToJpegDataUrl(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

export default function AiScanner({
  catalog,
  onAddToCart,
  onViewCart,
}: {
  catalog: CatalogItem[]
  onAddToCart: (productId: number) => void
  onViewCart: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const resultsTitleRef = useRef<HTMLHeadingElement>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [photo, setPhoto] = useState('')
  const [results, setResults] = useState<Recognition[]>([])
  const [analyzed, setAnalyzed] = useState(false)
  const [scanError, setScanError] = useState('')

  const isCatalogMatch = (product: Recognition): product is CatalogMatch =>
    product.catalogId !== null &&
    product.confidence >= MIN_CONFIDENCE_TO_ADD &&
    catalog.some((item) => item.id === product.catalogId)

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

  const analyze = async (imageDataUrl: string) => {
    setAnalyzing(true)
    setScanError('')
    setAnalyzed(false)
    setPhoto(imageDataUrl)

    try {
      const response = await fetch('/api/recognize-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageDataUrl, catalog: catalog.map(({ id, name }) => ({ id, name })) }),
      })
      if (!response.ok) throw new Error(`Recognition failed with status ${response.status}`)

      const data = (await response.json()) as { products: Recognition[] }
      setResults(data.products)
      setAnalyzed(true)
      data.products.filter(isCatalogMatch).forEach((product) => onAddToCart(product.catalogId))
    } catch {
      setResults([])
      setScanError('No pudimos reconocer los productos. Intenta con otra foto.')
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

  const matchedCount = results.filter(isCatalogMatch).length
  const resultsTitle =
    results.length === 0
      ? 'No detectamos útiles en la imagen'
      : results.length === 1
        ? 'Detectamos 1 producto'
        : `Detectamos ${results.length} productos`

  return (
    <section className="page-content scanner">
      <div className="scanner-intro">
        <p className="eyebrow">Reconocimiento con IA</p>
        <h2>Apunta a tus útiles</h2>
        <p className="muted">
          Detectamos los productos de la foto, los agregamos a tu carrito y te explicamos para qué sirve cada uno.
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
          aria-label="Seleccionar una foto guardada en tu galería"
          onChange={handleFileChange}
        />
      </div>

      {cameraError && <p className="auth-error" role="alert">{cameraError}</p>}
      {scanError && <p className="auth-error" role="alert">{scanError}</p>}
      <p className="scanner-status" role="status" aria-live="polite">
        {analyzing ? 'Analizando la imagen con IA...' : ''}
      </p>

      {photo && <img className="scanner-photo" src={photo} alt="Última foto analizada" />}

      {analyzed && (
        <section className="scan-results" aria-labelledby="scan-results-title">
          <h2 id="scan-results-title" ref={resultsTitleRef} tabIndex={-1}>
            {resultsTitle}
          </h2>
          <ul>
            {results.map((product, index) => {
              const added = isCatalogMatch(product)
              return (
                <li key={`${product.name}-${index}`} className="scan-result">
                  <div>
                    <b>{product.name}</b>
                    {product.brand && <span className="scan-brand">Marca: {product.brand}</span>}
                    <p>{product.description}</p>
                    <p>
                      <strong>Para qué sirve:</strong> {product.useCase}
                    </p>
                    <small>Confianza: {Math.round(product.confidence * 100)}%</small>
                  </div>
                  <span className={`scan-status-label ${added ? '' : 'unmatched'}`}>
                    {added ? '✓ Agregado al carrito' : 'No está en el catálogo'}
                  </span>
                </li>
              )
            })}
          </ul>
          {matchedCount > 0 && (
            <button type="button" className="primary-button" onClick={onViewCart}>
              Ver mi carrito
            </button>
          )}
        </section>
      )}
    </section>
  )
}
