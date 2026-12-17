import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeBox({ value, size = 140, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!value) {
      setDataUrl('');
      return;
    }

    const renderWidth = Math.max(160, Math.round(size * 2));
    QRCode.toDataURL(value, {
      width: renderWidth,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#3A261D',
        light: '#FFFDF7',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setDataUrl('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  return (
    <div className="mp-qr-card">
      <div className="mp-qr-frame">
        {dataUrl && !failed ? (
          <img
            src={dataUrl}
            alt={label ?? `Mã QR cho ${value}`}
            width={size}
            height={size}
            className="mp-qr-img"
            draggable={false}
          />
        ) : (
          <div
            className="mp-qr-placeholder"
            style={{ width: `${size}px`, height: `${size}px` }}
          >
            {failed ? 'Không tạo được QR' : 'Đang tạo QR...'}
          </div>
        )}
      </div>
      {label && <span className="mp-qr-label">{label}</span>}
    </div>
  );
}

export default QrCodeBox;
