/**
 * A small QR Code encoder for the Share sheet: byte mode, error correction M or H, versions 1 to 10
 * (up to 216 bytes at M). No library ships with the app and the share link is a short URL, so this
 * is all the sheet needs. Structure and tables follow ISO/IEC 18004; the algorithm is the standard
 * one (finder, timing and alignment patterns, Reed-Solomon over GF(256) with 0x11D, eight masks
 * scored by the four penalty rules). qr.test.ts decodes the result back to the input.
 */

export type QrEccLevel = 'M' | 'H';

export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 10;

/** Two-bit error correction level indicator in the format information. */
const ECC_FORMAT_BITS: Record<QrEccLevel, number> = { M: 0, H: 2 };
/** Index 0 is version 1. Both rows are checked against the ISO data capacities in qr.test.ts. */
const ECC_CODEWORDS_PER_BLOCK: Record<QrEccLevel, readonly number[]> = {
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
};
const ERROR_CORRECTION_BLOCKS: Record<QrEccLevel, readonly number[]> = {
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
};

const PENALTY_N1 = 3;
const PENALTY_N2 = 3;
const PENALTY_N3 = 40;
const PENALTY_N4 = 10;

export interface QrCode {
  version: number;
  ecc: QrEccLevel;
  mask: number;
  /** Modules per side. */
  size: number;
  /** modules[y][x] is true for a dark module. */
  modules: boolean[][];
}

function assertVersion(version: number): void {
  if (!Number.isInteger(version) || version < QR_MIN_VERSION || version > QR_MAX_VERSION) {
    throw new RangeError(`QR version must be ${QR_MIN_VERSION} to ${QR_MAX_VERSION}.`);
  }
}

/** Modules that hold data or error correction, after the function patterns are taken out. */
export function numRawDataModules(version: number): number {
  assertVersion(version);
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

export function numRawCodewords(version: number): number {
  return Math.floor(numRawDataModules(version) / 8);
}

/** Data codewords a version holds at an error correction level. */
export function numDataCodewords(version: number, ecc: QrEccLevel): number {
  assertVersion(version);
  return numRawCodewords(version) - ECC_CODEWORDS_PER_BLOCK[ecc][version - 1] * ERROR_CORRECTION_BLOCKS[ecc][version - 1];
}

function charCountBits(version: number): number {
  return version <= 9 ? 8 : 16;
}

function utf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function pushBits(bits: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
}

/** Data codewords for a byte-mode payload: mode, length, bytes, terminator and the 0xEC 0x11 pad. */
export function encodeDataCodewords(bytes: readonly number[], version: number, ecc: QrEccLevel): number[] {
  const capacityBits = numDataCodewords(version, ecc) * 8;
  const bits: number[] = [];
  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, charCountBits(version));
  for (const byte of bytes) pushBits(bits, byte, 8);
  if (bits.length > capacityBits) throw new RangeError('Text is too long for this QR version.');
  pushBits(bits, 0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; codewords.length < capacityBits / 8; pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

// ---------- Reed-Solomon over GF(256), polynomial 0x11D ----------

export function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** Coefficients of the generator polynomial of the given degree, highest term first, without the leading 1. */
export function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < result.length; j += 1) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

export function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= gfMultiply(coef, factor);
    });
  }
  return result;
}

/** Splits the data into blocks, appends each block's error correction and interleaves them. */
export function addEccAndInterleave(data: readonly number[], version: number, ecc: QrEccLevel): number[] {
  if (data.length !== numDataCodewords(version, ecc)) throw new RangeError('Wrong number of data codewords.');
  const numBlocks = ERROR_CORRECTION_BLOCKS[ecc][version - 1];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ecc][version - 1];
  const rawCodewords = numRawCodewords(version);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const blocks: number[][] = [];
  const divisor = rsDivisor(blockEccLen);
  for (let i = 0, k = 0; i < numBlocks; i += 1) {
    const block = data.slice(k, k + shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1));
    k += block.length;
    const parity = rsRemainder(block, divisor);
    if (i < numShortBlocks) block.push(0);
    blocks.push([...block, ...parity]);
  }

  const result: number[] = [];
  for (let i = 0; i < blocks[0].length; i += 1) {
    blocks.forEach((block, j) => {
      // The padding slot of a short block is skipped.
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) result.push(block[i]);
    });
  }
  return result;
}

// ---------- symbol drawing ----------

function bit(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

function alignmentPatternPositions(version: number): number[] {
  if (version === 1) return [];
  const size = version * 4 + 17;
  const numAlign = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

class Canvas {
  readonly modules: boolean[][];
  readonly isFunction: boolean[][];

  constructor(
    readonly version: number,
    readonly ecc: QrEccLevel,
    readonly size: number,
  ) {
    this.modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.isFunction = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  setFunction(x: number, y: number, dark: boolean): void {
    this.modules[y][x] = dark;
    this.isFunction[y][x] = true;
  }

  drawFunctionPatterns(): void {
    const { size, version } = this;
    for (let i = 0; i < size; i += 1) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(size - 4, 3);
    this.drawFinder(3, size - 4);
    const positions = alignmentPatternPositions(version);
    const last = positions.length - 1;
    positions.forEach((x, i) => {
      positions.forEach((y, j) => {
        const onFinder = (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
        if (!onFinder) this.drawAlignment(x, y);
      });
    });
    this.drawFormat(0);
    this.drawVersion();
  }

  private drawFinder(x: number, y: number): void {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < this.size && yy >= 0 && yy < this.size) this.setFunction(xx, yy, dist !== 2 && dist !== 4);
      }
    }
  }

  private drawAlignment(x: number, y: number): void {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) this.setFunction(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  drawFormat(mask: number): void {
    const data = (ECC_FORMAT_BITS[this.ecc] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const { size } = this;
    for (let i = 0; i <= 5; i += 1) this.setFunction(8, i, bit(bits, i));
    this.setFunction(8, 7, bit(bits, 6));
    this.setFunction(8, 8, bit(bits, 7));
    this.setFunction(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i += 1) this.setFunction(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i += 1) this.setFunction(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i += 1) this.setFunction(8, size - 15 + i, bit(bits, i));
    this.setFunction(8, size - 8, true);
  }

  private drawVersion(): void {
    if (this.version < 7) return;
    let rem = this.version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const dark = bit(bits, i);
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, dark);
      this.setFunction(b, a, dark);
    }
  }

  drawCodewords(data: readonly number[]): void {
    const { size } = this;
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!this.isFunction[y][x] && i < data.length * 8) {
            this.modules[y][x] = bit(data[i >>> 3], 7 - (i & 7));
            i += 1;
          }
        }
      }
    }
  }

  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y += 1) {
      for (let x = 0; x < this.size; x += 1) {
        if (!this.isFunction[y][x] && maskBit(mask, x, y)) this.modules[y][x] = !this.modules[y][x];
      }
    }
  }

  penalty(): number {
    const { size, modules } = this;
    let result = 0;
    for (let y = 0; y < size; y += 1) {
      result += this.runPenalty((x) => modules[y][x]);
    }
    for (let x = 0; x < size; x += 1) {
      result += this.runPenalty((y) => modules[y][x]);
    }
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const color = modules[y][x];
        if (color === modules[y][x + 1] && color === modules[y + 1][x] && color === modules[y + 1][x + 1]) result += PENALTY_N2;
      }
    }
    const dark = modules.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
    const total = size * size;
    result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * PENALTY_N4;
    return result;
  }

  /** Penalty rules 1 (runs of five or more) and 3 (finder-like patterns) along one line. */
  private runPenalty(at: (index: number) => boolean): number {
    const { size } = this;
    let result = 0;
    let runColor = false;
    let runLength = 0;
    const history = [0, 0, 0, 0, 0, 0, 0];
    // The first run of a line also counts the light border outside it.
    const addToHistory = (length: number) => {
      const adjusted = history[0] === 0 ? length + size : length;
      history.pop();
      history.unshift(adjusted);
    };
    const countPatterns = () => {
      const n = history[1];
      const core = n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
      return (core && history[0] >= n * 4 && history[6] >= n ? 1 : 0) + (core && history[6] >= n * 4 && history[0] >= n ? 1 : 0);
    };
    for (let i = 0; i < size; i += 1) {
      if (at(i) === runColor) {
        runLength += 1;
        if (runLength === 5) result += PENALTY_N1;
        else if (runLength > 5) result += 1;
      } else {
        addToHistory(runLength);
        if (!runColor) result += countPatterns() * PENALTY_N3;
        runColor = at(i);
        runLength = 1;
      }
    }
    if (runColor) {
      addToHistory(runLength);
      runLength = 0;
    }
    addToHistory(runLength + size);
    result += countPatterns() * PENALTY_N3;
    return result;
  }
}

export function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return ((((x * y) % 2) + ((x * y) % 3)) % 2) === 0;
    case 7:
      return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0;
    default:
      throw new RangeError('QR mask must be 0 to 7.');
  }
}

/** Encodes text as UTF-8 bytes in the smallest version that fits. Throws when it does not fit version 10. */
export function encodeQr(text: string, ecc: QrEccLevel = 'M'): QrCode {
  const bytes = utf8Bytes(text);
  let version = QR_MIN_VERSION;
  while (4 + charCountBits(version) + bytes.length * 8 > numDataCodewords(version, ecc) * 8) {
    if (version === QR_MAX_VERSION) throw new RangeError('Text is too long for a QR code here.');
    version += 1;
  }
  const codewords = addEccAndInterleave(encodeDataCodewords(bytes, version, ecc), version, ecc);

  const canvas = new Canvas(version, ecc, version * 4 + 17);
  canvas.drawFunctionPatterns();
  canvas.drawCodewords(codewords);

  let best = 0;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    canvas.applyMask(mask);
    canvas.drawFormat(mask);
    const penalty = canvas.penalty();
    if (penalty < bestPenalty) {
      best = mask;
      bestPenalty = penalty;
    }
    canvas.applyMask(mask);
  }
  canvas.applyMask(best);
  canvas.drawFormat(best);
  return { version, ecc, mask: best, size: canvas.size, modules: canvas.modules };
}
