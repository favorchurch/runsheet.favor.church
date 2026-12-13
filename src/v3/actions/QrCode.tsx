import { useMemo } from 'react';
import { encodeQr, type QrEccLevel } from './qr';

/** Light border around the symbol, in modules (the standard asks for four; three keeps the sheet compact). */
const QUIET_ZONE = 3;

/** One path of horizontal runs: far smaller than a rect per module. */
function pathOf(modules: boolean[][]): string {
  const parts: string[] = [];
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < row.length && row[end + 1]) end += 1;
      parts.push(`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h${end - x + 1}v1h-${end - x + 1}z`);
      x = end;
    }
  });
  return parts.join('');
}

/** A QR code as inline SVG, drawn in the ink colour on the surface colour. Renders nothing when the text cannot be encoded. */
export function QrCode({ text, label, ecc = 'H', className }: { text: string; label: string; ecc?: QrEccLevel; className?: string }) {
  const code = useMemo(() => {
    try {
      return encodeQr(text, ecc);
    } catch {
      return null;
    }
  }, [text, ecc]);
  if (!code) return null;
  const size = code.size + QUIET_ZONE * 2;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges">
      <rect className="v3-act-qr-bg" width={size} height={size} />
      <path className="v3-act-qr-fg" d={pathOf(code.modules)} />
    </svg>
  );
}
