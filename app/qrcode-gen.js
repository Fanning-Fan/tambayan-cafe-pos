// Lightweight 100% Offline ISO/IEC 18004 QR Code SVG Generator (Versions 1-6, EC Level L)
// Generates crisp scannable SVG QR codes with zero internet dependency.

(function () {
  const VERSIONS = [
    null,
    { size: 21, totalData: 19, ecPerBlock: 7, blocks: 1, align: [] },
    { size: 25, totalData: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
    { size: 29, totalData: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
    { size: 33, totalData: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
    { size: 37, totalData: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
    { size: 41, totalData: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] }
  ];

  // GF(256) tables with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const root = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
      rem[ecLen - 1] = 0;
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  function getFormatBits(mask) {
    // EC Level L = 01
    const data = (1 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function makeMatrix(verInfo, codewords, mask) {
    const n = verInfo.size;
    const mat = Array.from({ length: n }, () => new Int8Array(n)); // 0/1
    const reserved = Array.from({ length: n }, () => new Uint8Array(n));

    function setFunc(r, c, val) {
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      mat[r][c] = val ? 1 : 0;
      reserved[r][c] = 1;
    }

    function placeFinder(row, col) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFunc(row + r, col + c, inOuter && (onBorder || inCenter));
        }
      }
    }

    placeFinder(0, 0);
    placeFinder(0, n - 7);
    placeFinder(n - 7, 0);

    // Alignment patterns
    const pos = verInfo.align;
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) {
          continue;
        }
        const cr = pos[i], cc = pos[j];
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            setFunc(cr + r, cc + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
      if (!reserved[6][i]) setFunc(6, i, i % 2 === 0);
      if (!reserved[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info areas
    setFunc(n - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!reserved[8][i]) reserved[8][i] = 1;
      if (!reserved[i][8]) reserved[i][8] = 1;
    }
    for (let i = 0; i < 8; i++) {
      reserved[8][n - 1 - i] = 1;
      reserved[n - 1 - i][8] = 1;
    }

    // Place data bits upward/downward in 2-col zigzags
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++) {
        const r = upward ? n - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!reserved[r][c]) {
            let bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            const invert =
              mask === 0 ? (r + c) % 2 === 0 :
              mask === 1 ? r % 2 === 0 :
              mask === 2 ? c % 3 === 0 :
              (r + c) % 3 === 0;
            mat[r][c] = bit ^ (invert ? 1 : 0);
          }
        }
      }
      upward = !upward;
    }

    // Place Format Bits (15 bits, MSB = bit 14, LSB = bit 0)
    const fmt = getFormatBits(mask);
    for (let i = 0; i <= 5; i++) mat[8][i] = (fmt >> (14 - i)) & 1;
    mat[8][7] = (fmt >> 8) & 1;
    mat[8][8] = (fmt >> 7) & 1;
    mat[7][8] = (fmt >> 6) & 1;
    for (let i = 9; i < 15; i++) mat[14 - i][8] = (fmt >> (14 - i)) & 1;

    for (let i = 0; i < 7; i++) mat[n - 1 - i][8] = (fmt >> (14 - i)) & 1;
    for (let i = 7; i < 15; i++) mat[8][n - 15 + i] = (fmt >> (14 - i)) & 1;

    return mat;
  }

  window.generateTambayanQRSVG = function (text, pixelSize) {
    const sizePx = pixelSize || 200;
    const bytes = new TextEncoder().encode(text);
    let ver = 1;
    while (ver <= 6 && bytes.length + 2 > VERSIONS[ver].totalData) ver++;
    if (ver > 6) {
      return '<div style="padding:16px;color:#c0392b;font-size:12px;">URL too long for offline QR (shorten link below).</div>';
    }
    const vInfo = VERSIONS[ver];

    // Bit buffer: Byte mode (0100) + 8-bit length + bytes + terminator
    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    }
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    const maxBits = vInfo.totalData * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = new Uint8Array(vInfo.totalData);
    for (let i = 0; i < bits.length / 8; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
      dataBytes[i] = b;
    }
    const pads = [0xec, 0x11];
    for (let i = bits.length / 8, p = 0; i < vInfo.totalData; i++, p++) {
      dataBytes[i] = pads[p % 2];
    }

    // Split into blocks & compute Reed-Solomon EC
    const blockDataLen = vInfo.totalData / vInfo.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < vInfo.blocks; b++) {
      const slice = dataBytes.slice(b * blockDataLen, (b + 1) * blockDataLen);
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, vInfo.ecPerBlock));
    }

    const finalCodewords = [];
    for (let i = 0; i < blockDataLen; i++) {
      for (let b = 0; b < vInfo.blocks; b++) finalCodewords.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < vInfo.ecPerBlock; i++) {
      for (let b = 0; b < vInfo.blocks; b++) finalCodewords.push(ecBlocks[b][i]);
    }

    const mat = makeMatrix(vInfo, finalCodewords, 0);
    const n = vInfo.size;
    const margin = 3;
    const total = n + margin * 2;
    let rects = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c]) {
          rects += `<rect x="${c + margin}" y="${r + margin}" width="1" height="1"/>`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><g fill="#2C1A12">${rects}</g></svg>`;
  };
})();
