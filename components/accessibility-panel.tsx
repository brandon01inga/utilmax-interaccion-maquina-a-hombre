'use client'

import { useEffect, useState } from 'react'
import { Accessibility, BookOpen, Volume2, VolumeX } from 'lucide-react'

const SPEECH_LANGUAGE = 'es-PE'

function speak(text: string) {
  if (!('speechSynthesis' in window) || !text.trim()) return
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = SPEECH_LANGUAGE
  utterance.rate = 0.95
  window.speechSynthesis.speak(utterance)
}

function stopSpeaking() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

function readableLabel(element: HTMLElement) {
  const label =
    element.getAttribute('aria-label') ||
    (element as HTMLInputElement).labels?.[0]?.textContent ||
    element.innerText ||
    element.title
  return label.trim()
}

export default function AccessibilityPanel() {
  const [open, setOpen] = useState(false)
  const [talkback, setTalkback] = useState(false)
  const [readingMode, setReadingMode] = useState(false)

  useEffect(() => {
    if (!talkback) return

    const handleFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) speak(readableLabel(event.target))
    }

    document.addEventListener('focusin', handleFocus)
    speak('Talkback activado')
    return () => {
      document.removeEventListener('focusin', handleFocus)
      stopSpeaking()
    }
  }, [talkback])

  useEffect(() => {
    document.documentElement.classList.toggle('reading-mode', readingMode)
    return () => document.documentElement.classList.remove('reading-mode')
  }, [readingMode])

  const readScreen = () => {
    speak(document.querySelector('main')?.innerText ?? '')
  }

  return (
    <div className="a11y-dock">
      {open && (
        <section id="a11y-menu" className="a11y-menu" aria-labelledby="a11y-title">
          <h2 id="a11y-title">Accesibilidad</h2>
          <button
            type="button"
            className="a11y-option"
            aria-pressed={talkback}
            onClick={() => setTalkback((value) => !value)}
          >
            <Volume2 aria-hidden="true" />
            <span>Talkback: leer al enfocar</span>
            <b>{talkback ? 'Activado' : 'Desactivado'}</b>
          </button>
          <button
            type="button"
            className="a11y-option"
            aria-pressed={readingMode}
            onClick={() => setReadingMode((value) => !value)}
          >
            <BookOpen aria-hidden="true" />
            <span>Modo lectura</span>
            <b>{readingMode ? 'Activado' : 'Desactivado'}</b>
          </button>
          <button type="button" className="a11y-option" onClick={readScreen}>
            <Volume2 aria-hidden="true" />
            <span>Leer pantalla</span>
          </button>
          <button type="button" className="a11y-option" onClick={stopSpeaking}>
            <VolumeX aria-hidden="true" />
            <span>Detener voz</span>
          </button>
        </section>
      )}
      <button
        type="button"
        className="a11y-toggle"
        aria-expanded={open}
        aria-controls="a11y-menu"
        aria-label="Opciones de accesibilidad"
        onClick={() => setOpen((value) => !value)}
      >
        <Accessibility aria-hidden="true" />
      </button>
    </div>
  )
}
