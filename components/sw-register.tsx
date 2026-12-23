'use client';
import { useEffect } from 'react';

export function SwRegister() {
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    if (localStorage.getItem('guinho-panel-mode') === '1') {
      document.body.classList.add('panel-mode');
    }
  }, []);
  return null;
}
