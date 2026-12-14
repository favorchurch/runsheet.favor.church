import {
  addEccAndInterleave,
  encodeDataCodewords,
  encodeQr,
  gfMultiply,
  maskBit,
  numDataCodewords,
  numRawCodewords,
  rsDivisor,
  rsRemainder,
  type QrCode,
  type QrEccLevel,
} from '../qr';

/** ISO/IEC 18004 data capacities in codewords, versions 1 to 10. */
const ISO_DATA_CODEWORDS: Record<QrEccLevel, number[]> = {
  M: [16, 28, 44, 64, 86, 108, 124, 154, 182, 216],
  H: [9, 16, 26, 36, 46, 60, 66, 86, 100, 122],
};
const ISO_RAW_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];

describe('QR tables', () => {
  it.each(['M', 'H'] as const)('match the ISO data capacities at level %s', (ecc) => {
    ISO_DATA_CODEWORDS[ecc].forEach((capacity, index) => {
      expect(numRawCodewords(index + 1)).toBe(ISO_RAW_CODEWORDS[index]);
      expect(numDataCodewords(index + 1, ecc)).toBe(capacity);
    });
  });
});

describe('Reed-Solomon', () => {
  it('multiplies in GF(256) with polynomial 0x11D', () => {
    expect(gfMultiply(0x57, 0x01)).toBe(0x57);
    expect(gfMultiply(0x02, 0x80)).toBe(0x1d);
    expect(gfMultiply(0, 0xff)).toBe(0);
  });

  it('produces the ISO 18004 example error correction for 01234567 at version 1-M', () => {
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(rsRemainder(data, rsDivisor(10))).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });
});

/** Evaluates the codeword polynomial at alpha^i: zero for every i below the parity length when valid. */
function syndromes(block: number[], parityLength: number): number[] {
  const result: number[] = [];
  let root = 1;
  for (let i = 0; i < parityLength; i += 1) {
    let acc = 0;
    for (const coefficient of block) acc = gfMultiply(acc, root) ^ coefficient;
    result.push(acc);
    root = gfMultiply(root, 2);
  }
  return result;
}

/** Reads the symbol back: format bits, unmask, zigzag read, de-interleave, check parity, decode. */
function decode(code: QrCode): string {
  const { modules, size, version, ecc } = code;
  const cell = (x: number, y: number) => (modules[y][x] ? 1 : 0);

  // Format information, first copy: BCH(15,5) with mask 0x5412.
  let format = 0;
  for (let i = 0; i <= 5; i += 1) format |= cell(8, i) << i;
  format |= cell(8, 7) << 6;
  format |= cell(8, 8) << 7;
  format |= cell(7, 8) << 8;
  for (let i = 9; i < 15; i += 1) format |= cell(14 - i, 8) << i;
  // Second copy must agree.
  let second = 0;
  for (let i = 0; i < 8; i += 1) second |= cell(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i += 1) second |= cell(8, size - 15 + i) << i;
  expect(second).toBe(format);
  const raw = format ^ 0x5412;
  let rem = raw >>> 10;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  expect(rem & 0x3ff).toBe(raw & 0x3ff);
  expect(raw >>> 13).toBe(ecc === 'M' ? 0 : 2);
  const mask = (raw >>> 10) & 7;
  expect(mask).toBe(code.mask);

  return readData(code, mask, version);
}

function functionMap(version: number, size: number): boolean[][] {
  const map = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const mark = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y += 1) for (let x = x0; x < x0 + w; x += 1) if (x >= 0 && y >= 0 && x < size && y < size) map[y][x] = true;
  };
  mark(0, 0, 9, 9);
  mark(size - 8, 0, 8, 9);
  mark(0, size - 8, 9, 8);
  for (let i = 0; i < size; i += 1) {
    map[6][i] = true;
    map[i][6] = true;
  }
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    const step = Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
    const positions = [6];
    for (let pos = size - 7; positions.length < numAlign; pos -= step) positions.splice(1, 0, pos);
    positions.forEach((x, i) =>
      positions.forEach((y, j) => {
        const corner = (i === 0 && j === 0) || (i === 0 && j === positions.length - 1) || (i === positions.length - 1 && j === 0);
        if (!corner) mark(x - 2, y - 2, 5, 5);
      }),
    );
  }
  if (version >= 7) {
    mark(size - 11, 0, 3, 6);
    mark(0, size - 11, 6, 3);
  }
  return map;
}

function readData(code: QrCode, mask: number, version: number): string {
  const { modules, size, ecc } = code;
  const isFunction = functionMap(version, size);
  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFunction[y][x]) continue;
        bits.push(modules[y][x] !== maskBit(mask, x, y) ? 1 : 0);
      }
    }
  }
  const raw = numRawCodewords(version);
  const codewords: number[] = [];
  for (let i = 0; i < raw; i += 1) codewords.push(parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));

  // De-interleave into blocks.
  const eccTable = { M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28] }[ecc];
  const blocksTable = { M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5], H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8] }[ecc];
  const blockCount = blocksTable[version - 1];
  const parity = eccTable[version - 1];
  const shortCount = blockCount - (raw % blockCount);
  const shortLen = Math.floor(raw / blockCount);
  const blocks: number[][] = Array.from({ length: blockCount }, () => []);
  let k = 0;
  for (let i = 0; i < shortLen - parity + 1; i += 1) {
    for (let j = 0; j < blockCount; j += 1) {
      if (i === shortLen - parity && j < shortCount) continue;
      blocks[j].push(codewords[k++]);
    }
  }
  for (let i = 0; i < parity; i += 1) for (let j = 0; j < blockCount; j += 1) blocks[j].push(codewords[k++]);
  expect(k).toBe(raw);
  for (const block of blocks) expect(syndromes(block, parity)).toEqual(new Array(parity).fill(0));

  const data = blocks.flatMap((block) => block.slice(0, block.length - parity));
  const stream = data.map((byte) => byte.toString(2).padStart(8, '0')).join('');
  expect(stream.slice(0, 4)).toBe('0100');
  const lengthBits = version <= 9 ? 8 : 16;
  const length = parseInt(stream.slice(4, 4 + lengthBits), 2);
  const out: number[] = [];
  for (let i = 0; i < length; i += 1) out.push(parseInt(stream.slice(4 + lengthBits + i * 8, 4 + lengthBits + i * 8 + 8), 2));
  return new TextDecoder().decode(Uint8Array.from(out));
}

describe('encodeQr', () => {
  const urls = [
    'https://runsheet.favor.church/services/2291',
    'https://runsheet.favor.church/services/123456789',
    'a',
    'https://runsheet.favor.church/services/2291?from=share&view=lighting&utm_source=qr&utm_medium=share-sheet',
    'Ünïcode ✓ 日本語',
    'x'.repeat(110),
  ];

  it.each(urls.flatMap((url) => (['M', 'H'] as const).map((ecc) => [url, ecc] as const)))(
    'round-trips %s at level %s',
    (url, ecc) => {
      const code = encodeQr(url, ecc);
      expect(code.size).toBe(code.version * 4 + 17);
      expect(decode(code)).toBe(url);
    },
  );

  it('draws the three finder patterns, the timing pattern and the dark module', () => {
    const { modules, size } = encodeQr('https://runsheet.favor.church/services/2291', 'H');
    const finder = (x0: number, y0: number) => {
      for (let y = 0; y < 7; y += 1) {
        for (let x = 0; x < 7; x += 1) {
          const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
          expect(modules[y0 + y][x0 + x]).toBe(ring !== 2);
        }
      }
    };
    finder(0, 0);
    finder(size - 7, 0);
    finder(0, size - 7);
    for (let i = 8; i < size - 8; i += 1) {
      expect(modules[6][i]).toBe(i % 2 === 0);
      expect(modules[i][6]).toBe(i % 2 === 0);
    }
    expect(modules[size - 8][8]).toBe(true);
  });

  it.each([2, 3, 4, 5, 6])('draws the alignment pattern of version %i at its fixed place', (version) => {
    const bytes = { 2: 20, 3: 40, 4: 60, 5: 80, 6: 100 }[version as 2 | 3 | 4 | 5 | 6];
    const { modules, size, version: got } = encodeQr('x'.repeat(bytes), 'M');
    expect(got).toBe(version);
    const centre = size - 7;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        expect(modules[centre + dy][centre + dx]).toBe(Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  });

  it('writes valid version information, twice, from version 7', () => {
    const { modules, size, version } = encodeQr('x'.repeat(120), 'M');
    expect(version).toBe(7);
    for (const transpose of [false, true]) {
      let bits = 0;
      for (let i = 0; i < 18; i += 1) {
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        if ((transpose ? modules[a][b] : modules[b][a]) === true) bits |= 1 << i;
      }
      expect(bits >>> 12).toBe(version);
      let rem = bits >>> 12;
      for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      expect(rem & 0xfff).toBe(bits & 0xfff);
    }
  });

  it('picks the smallest version that fits and grows with the text', () => {
    expect(encodeQr('a', 'M').version).toBe(1);
    expect(encodeQr('x'.repeat(14), 'M').version).toBe(1);
    expect(encodeQr('x'.repeat(15), 'M').version).toBe(2);
    expect(encodeQr('x'.repeat(26), 'M').version).toBe(2);
    expect(encodeQr('x'.repeat(27), 'M').version).toBe(3);
    // Level H holds less per version.
    expect(encodeQr('x'.repeat(14), 'H').version).toBeGreaterThan(1);
  });

  it('pads the data to capacity with 0xEC and 0x11', () => {
    const data = encodeDataCodewords([0x61], 1, 'M');
    expect(data).toHaveLength(16);
    expect(data.slice(0, 3)).toEqual([0x40, 0x16, 0x10]);
    expect(data.slice(3, 7)).toEqual([0xec, 0x11, 0xec, 0x11]);
    expect(addEccAndInterleave(data, 1, 'M')).toHaveLength(26);
  });

  it('rejects text that does not fit version 10', () => {
    expect(() => encodeQr('x'.repeat(300), 'M')).toThrow(RangeError);
    // Version 10 holds 216 data codewords: 4 mode bits and a 16-bit length leave 213 bytes at level M.
    expect(() => encodeQr('x'.repeat(213), 'M')).not.toThrow();
    expect(() => encodeQr('x'.repeat(214), 'M')).toThrow(RangeError);
  });

  it('is deterministic', () => {
    expect(encodeQr('https://runsheet.favor.church/services/2291')).toEqual(encodeQr('https://runsheet.favor.church/services/2291'));
  });
});
