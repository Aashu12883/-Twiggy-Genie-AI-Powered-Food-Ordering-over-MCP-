import { useCallback, useEffect, useRef, useState } from 'react';

// Voice ordering (bonus): speech-to-text with the browser's SpeechRecognition API (Chrome/Edge) and
// text-to-speech with speechSynthesis. en-IN recognises Indian English and most Hinglish.
const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

export function useSpeechInput(onFinal) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const recRef = useRef(null);
  const cb = useRef(onFinal);
  cb.current = onFinal;

  const start = useCallback(() => {
    if (!Recognition || listening) return;
    const rec = new Recognition();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let text = '';
      for (const r of e.results) text += r[0].transcript;
      setInterim(text);
      if (e.results[e.results.length - 1].isFinal) cb.current(text.trim());
    };
    rec.onend = () => {
      setListening(false);
      setInterim('');
    };
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  }, [listening]);

  const stop = useCallback(() => recRef.current?.stop(), []);
  useEffect(() => () => recRef.current?.abort(), []);
  return { supported: !!Recognition, listening, interim, start, stop };
}

export function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  const plain = text.replace(/[*_#`>]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/₹/g, 'rupees ');
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(plain);
  u.lang = 'en-IN';
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
