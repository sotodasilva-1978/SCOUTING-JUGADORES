import { useEffect, useRef, useState } from 'react';
import type { GamePhase } from './matchAnalysis';

type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: { length: number; [index: number]: SpeechResult } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function useTacticalDictation(context: string, enabled: boolean, onTranscript: (phase: GamePhase, text: string) => void) {
  const [listening, setListening] = useState<GamePhase | null>(null);
  const [error, setError] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const callback = useRef(onTranscript);
  callback.current = onTranscript;

  useEffect(() => {
    setListening(null);
    setError('');
    return () => {
      const current = recognition.current;
      recognition.current = null;
      if (current) {
        current.onend = null;
        current.onerror = null;
        current.onresult = null;
        current.abort();
      }
    };
  }, [context, enabled]);

  const toggle = (phase: GamePhase) => {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    if (!enabled) return;
    const speechWindow = window as SpeechWindow;
    const Constructor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Constructor) {
      setError('Este navegador no permite dictado. Usa Chrome o Edge con permiso de micrófono, o escribe las notas.');
      return;
    }
    setError('');
    try {
      const current = new Constructor();
      current.lang = 'es-ES';
      current.continuous = true;
      current.interimResults = false;
      current.onresult = event => {
        if (recognition.current !== current) return;
        for (let index = event.resultIndex; index < event.results.length; index++) {
          if (event.results[index].isFinal) callback.current(phase, event.results[index][0].transcript);
        }
      };
      current.onerror = event => {
        if (recognition.current !== current || event.error === 'aborted') return;
        console.error('Error en dictado táctico:', event.error);
        setError(`No se pudo completar el dictado (${event.error}). Comprueba el micrófono y sus permisos; puedes escribir o reintentar.`);
        recognition.current = null;
        setListening(null);
        current.abort();
      };
      current.onend = () => {
        if (recognition.current === current) {
          recognition.current = null;
          setListening(null);
        }
      };
      recognition.current = current;
      setListening(phase);
      current.start();
    } catch (error) {
      recognition.current = null;
      setListening(null);
      console.error('No se pudo iniciar el dictado:', error);
      setError('No se pudo iniciar el dictado. Comprueba el permiso del micrófono y vuelve a intentarlo.');
    }
  };
  return { listening, speechError: error, toggle };
}
