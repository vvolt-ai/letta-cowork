import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export type DictationPhase = 'idle' | 'permission' | 'recording' | 'preparing' | 'transcribing';
export type DictationLanguage = 'en' | 'hi' | 'gu' | 'es' | 'fr' | 'de';
const maxDuration = 60_000;
const maxBytes = 4 * 1024 * 1024;

type Capture = {
  controller: AbortController;
  recorder?: MediaRecorder;
  stream?: MediaStream;
  timer?: number;
};

function releaseCapture(capture: Capture) {
  window.clearTimeout(capture.timer);
  capture.stream?.getTracks().forEach(track => track.stop());
  capture.stream = undefined;
}

export function useDictation(scope: string, language: DictationLanguage, onTranscript: (text: string) => void) {
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Capture | null>(null);
  const supported = typeof MediaRecorder !== 'undefined' && typeof OfflineAudioContext !== 'undefined' &&
    typeof Worker !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  const dispose = useCallback(() => {
    const capture = current.current;
    if (!capture) return;
    current.current = null;
    capture.controller.abort();
    if (capture.recorder?.state === 'recording') capture.recorder.stop();
    releaseCapture(capture);
  }, []);

  const cancel = useCallback(() => {
    dispose();
    setPhase('idle');
    setError(null);
  }, [dispose]);

  useLayoutEffect(() => {
    setPhase('idle');
    setError(null);
    const onVisibility = () => { if (document.hidden && current.current) cancel(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); dispose(); };
  }, [scope, cancel, dispose]);

  const toggle = async () => {
    if (!supported) return;
    if (current.current) {
      if (current.current.recorder?.state === 'recording') {
        current.current.recorder.stop();
        releaseCapture(current.current);
        setPhase('preparing');
      }
      return;
    }
    const capture: Capture = { controller: new AbortController() };
    current.current = capture;
    const stillCurrent = () => current.current === capture;
    const fail = (message: string) => {
      if (!stillCurrent()) return;
      dispose();
      setPhase('idle');
      setError(message);
    };
    setError(null);
    setPhase('permission');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      capture.stream = stream;
      if (!stillCurrent()) { releaseCapture(capture); return; }
      const recorder = new MediaRecorder(stream);
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (!stillCurrent() || !data.size) return;
        bytes += data.size;
        if (bytes > maxBytes) fail('Recording is too large. Try a shorter recording.');
        else chunks.push(data);
      };
      recorder.onerror = () => fail('Microphone recording failed.');
      recorder.onstop = async () => {
        releaseCapture(capture);
        if (!stillCurrent()) return;
        if (!bytes) { fail('No audio was recorded.'); return; }
        setPhase('preparing');
        try {
          const { decodeDictationAudio, transcribeDictation } = await import('./dictation-engine');
          if (!stillCurrent()) return;
          const samples = await decodeDictationAudio(new Blob(chunks, { type: recorder.mimeType }));
          if (!stillCurrent()) return;
          const text = await transcribeDictation(samples, language, capture.controller.signal, () => {
            if (stillCurrent()) setPhase('transcribing');
          });
          if (!stillCurrent()) return;
          if (!text) { fail('No speech was detected.'); return; }
          current.current = null;
          setPhase('idle');
          onTranscript(text);
        } catch (cause) {
          fail(cause instanceof Error && !(cause instanceof DOMException) ? cause.message : 'Could not process this recording.');
        }
      };
      recorder.start(250);
      capture.timer = window.setTimeout(() => {
        if (!stillCurrent() || recorder.state !== 'recording') return;
        recorder.stop();
        releaseCapture(capture);
        setPhase('preparing');
      }, maxDuration);
      setPhase('recording');
    } catch (cause) {
      fail(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow access in system settings and try again.'
        : 'Could not open the microphone. Check that an input device is available.');
    }
  };

  return { phase, error, supported, toggle, cancel };
}
