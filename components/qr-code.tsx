'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * QR Code real gerado no aparelho (biblioteca qrcode, SVG local — nenhum
 * serviço externo recebe o link do cliente).
 */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(value, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: '#101112', light: '#ffffff' },
    })
      .then((markup) => {
        if (!cancelled) setSvg(markup);
      })
      .catch(() => {
        if (!cancelled) setSvg('');
      });
    return () => {
      cancelled = true;
    };
  }, [value]);

  return (
    <div
      className="qr-box"
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
      // SVG gerado localmente pela biblioteca a partir do link (sem HTML externo).
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
