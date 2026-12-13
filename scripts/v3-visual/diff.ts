import sharp from 'sharp';

export interface DiffMetrics {
  width: number;
  height: number;
  actualWidth: number;
  actualHeight: number;
  sizeMismatch: boolean;
  totalPixels: number;
  diffPixels: number;
  exactDiffPixels: number;
  /** Fraction of pixels whose max RGB channel delta exceeds `threshold` (0..1). */
  diffRatio: number;
  /** Mean per-channel absolute difference normalized to 0..1. */
  meanAbsDiff: number;
  maxChannelDiff: number;
}

export interface DiffResult {
  metrics: DiffMetrics;
  diffPng: Buffer;
  sideBySidePng: Buffer;
}

const DEFAULT_THRESHOLD = 16;
const SEPARATOR_WIDTH = 2;

async function toRgba(
  input: Buffer,
  targetWidth?: number,
  targetHeight?: number,
): Promise<{ data: Buffer; width: number; height: number; originalWidth: number; originalHeight: number }> {
  const image = sharp(input).ensureAlpha();
  const meta = await image.metadata();
  const originalWidth = meta.width ?? 0;
  const originalHeight = meta.height ?? 0;
  if (!originalWidth || !originalHeight) {
    throw new Error('Image has zero dimensions');
  }

  const resized =
    targetWidth && targetHeight && (originalWidth !== targetWidth || originalHeight !== targetHeight)
      ? image.resize(targetWidth, targetHeight, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
      : image;

  const { data, info } = await resized.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, originalWidth, originalHeight };
}

function isScaledAspectMatch(
  actualWidth: number,
  actualHeight: number,
  refWidth: number,
  refHeight: number,
): boolean {
  if (actualWidth === refWidth && actualHeight === refHeight) return true;
  const scaleW = actualWidth / refWidth;
  const scaleH = actualHeight / refHeight;
  return Number.isInteger(scaleW) && scaleW >= 1 && scaleW === scaleH;
}

/**
 * Compares two PNG images, producing pixel-diff metrics plus `diffPng` and a 3-panel
 * `[reference | actual | diff]` `sideBySidePng`. When `actualPng` is an integer DPR multiple
 * (e.g. 2x from Playwright), it is downsampled to the reference image's CSS pixel dimensions.
 */
export async function comparePngBuffers(
  actualPng: Buffer,
  referencePng: Buffer,
  options: { threshold?: number } = {},
): Promise<DiffResult> {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 255) {
    throw new Error(`Invalid threshold: ${threshold}`);
  }
  const ref = await toRgba(referencePng);
  const act = await toRgba(actualPng, ref.width, ref.height);

  const totalPixels = ref.width * ref.height;
  const diffRaw = Buffer.allocUnsafe(totalPixels * 4);
  let diffPixels = 0;
  let exactDiffPixels = 0;
  let sumAbsChannel = 0;
  let maxChannelDiff = 0;

  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const dr = Math.abs(act.data[o] - ref.data[o]);
    const dg = Math.abs(act.data[o + 1] - ref.data[o + 1]);
    const db = Math.abs(act.data[o + 2] - ref.data[o + 2]);
    const da = Math.abs(act.data[o + 3] - ref.data[o + 3]);
    const maxDelta = Math.max(dr, dg, db, da);

    sumAbsChannel += dr + dg + db;
    if (maxDelta > maxChannelDiff) maxChannelDiff = maxDelta;
    if (maxDelta > 0) exactDiffPixels++;

    if (maxDelta > threshold) {
      diffPixels++;
      diffRaw[o] = 235;
      diffRaw[o + 1] = 30;
      diffRaw[o + 2] = 120;
      diffRaw[o + 3] = 255;
    } else {
      // Dim unchanged reference pixels over white so diff highlights stand out.
      diffRaw[o] = Math.round(255 - (255 - ref.data[o]) * 0.25);
      diffRaw[o + 1] = Math.round(255 - (255 - ref.data[o + 1]) * 0.25);
      diffRaw[o + 2] = Math.round(255 - (255 - ref.data[o + 2]) * 0.25);
      diffRaw[o + 3] = 255;
    }
  }

  const diffPng = await sharp(diffRaw, {
    raw: { width: ref.width, height: ref.height, channels: 4 },
  })
    .png()
    .toBuffer();

  const normalizedActualPng =
    act.originalWidth === ref.width && act.originalHeight === ref.height
      ? actualPng
      : await sharp(act.data, { raw: { width: ref.width, height: ref.height, channels: 4 } })
          .png()
          .toBuffer();

  const totalWidth = ref.width * 3 + SEPARATOR_WIDTH * 2;
  const sideBySidePng = await sharp({
    create: {
      width: totalWidth,
      height: ref.height,
      channels: 4,
      background: { r: 142, g: 156, b: 136, alpha: 255 },
    },
  })
    .composite([
      { input: referencePng, left: 0, top: 0 },
      { input: normalizedActualPng, left: ref.width + SEPARATOR_WIDTH, top: 0 },
      { input: diffPng, left: (ref.width + SEPARATOR_WIDTH) * 2, top: 0 },
    ])
    .png()
    .toBuffer();

  return {
    metrics: {
      width: ref.width,
      height: ref.height,
      actualWidth: act.originalWidth,
      actualHeight: act.originalHeight,
      sizeMismatch: !isScaledAspectMatch(act.originalWidth, act.originalHeight, ref.width, ref.height),
      totalPixels,
      diffPixels,
      exactDiffPixels,
      diffRatio: totalPixels > 0 ? diffPixels / totalPixels : 0,
      meanAbsDiff: totalPixels > 0 ? sumAbsChannel / (totalPixels * 3 * 255) : 0,
      maxChannelDiff,
    },
    diffPng,
    sideBySidePng,
  };
}
