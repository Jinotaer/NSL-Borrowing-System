import fs from 'fs';
import zlib from 'zlib';

/**
 * Small dependency-free PDF writer for the official BukSU inventory forms. It
 * supports the five base-14 fonts, filled/stroked rectangles, lines, truecolour
 * PNG images and multiple pages; that is everything the forms need.
 */

export type PdfFont = 'regular' | 'bold' | 'serif' | 'serifBold' | 'serifItalic';

const FONT_RESOURCES: Record<PdfFont, { ref: string; base: string }> = {
  regular: { ref: 'F1', base: 'Helvetica' },
  bold: { ref: 'F2', base: 'Helvetica-Bold' },
  serif: { ref: 'F3', base: 'Times-Roman' },
  serifBold: { ref: 'F4', base: 'Times-Bold' },
  serifItalic: { ref: 'F5', base: 'Times-Italic' },
};

// Helvetica advance widths (1/1000 em) for ASCII 32-126. Times is slightly
// narrower; a per-font factor is enough for wrapping and alignment here.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const FONT_SCALE: Record<PdfFont, number> = {
  regular: 1,
  bold: 1.06,
  serif: 0.92,
  serifBold: 0.98,
  serifItalic: 0.92,
};

const WIN_ANSI: Record<number, number> = {
  0x2013: 0x96, // en dash
  0x2014: 0x97, // em dash
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2026: 0x85,
  0x00b0: 0xb0,
  0x00b1: 0xb1,
  0x00b5: 0xb5,
  0x00d7: 0xd7,
  0x00f7: 0xf7,
};

export function measureText(text: string, font: PdfFont, size: number): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 32;
    units += code >= 32 && code <= 126 ? HELVETICA[code - 32] : 556;
  }
  return (units / 1000) * size * FONT_SCALE[font];
}

/** Break text into lines that fit `maxWidth`, preserving whole words. */
export function wrapText(text: string, maxWidth: number, font: PdfFont, size: number): string[] {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return [''];
  const lines: string[] = [];
  let line = '';

  const pushWord = (word: string) => {
    const next = line ? `${line} ${word}` : word;
    if (measureText(next, font, size) <= maxWidth) {
      line = next;
      return;
    }
    if (line) lines.push(line);
    if (measureText(word, font, size) <= maxWidth) {
      line = word;
      return;
    }
    // A single very long token: split it by characters.
    let chunk = '';
    for (const ch of word) {
      if (measureText(chunk + ch, font, size) > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    line = chunk;
  };

  for (const word of value.split(' ')) pushWord(word);
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function encodeText(value: string): string {
  let out = '';
  for (const ch of value) {
    let code = ch.codePointAt(0) ?? 63;
    code = WIN_ANSI[code] ?? code;
    if (code < 32 || code > 255) code = 63;
    if (code === 40 || code === 41 || code === 92) out += `\\${String.fromCharCode(code)}`;
    else out += String.fromCharCode(code);
  }
  return out;
}

const fmt = (value: number) => (Math.round(value * 100) / 100).toFixed(2);

interface TextOptions {
  font?: PdfFont;
  size?: number;
  align?: 'left' | 'center' | 'right';
  color?: [number, number, number];
}

interface RectOptions {
  fill?: [number, number, number];
  stroke?: boolean;
  lineWidth?: number;
}

interface PngImage {
  width: number;
  height: number;
  data: Buffer;
}

function readPng(path: string): PngImage | null {
  const buf = fs.readFileSync(path);
  if (buf.length < 8 || buf.toString('hex', 0, 8) !== '89504e470d0a1a0a') return null;

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Buffer[] = [];

  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) return null; // interlaced PNGs are not used here
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + length;
  }

  if (!width || !height || bitDepth !== 8 || colorType !== 2 || idat.length === 0) return null;

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 3;
  if (raw.length < (stride + 1) * height) return null;

  const out = Buffer.alloc(stride * height);
  let src = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[src];
    src += 1;
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    for (let x = 0; x < stride; x += 1) {
      const rawByte = raw[src + x];
      const a = x >= 3 ? out[rowStart + x - 3] : 0;
      const b = y > 0 ? out[prevStart + x] : 0;
      const c = y > 0 && x >= 3 ? out[prevStart + x - 3] : 0;
      let value = rawByte;
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) {
        return null;
      }
      out[rowStart + x] = value & 0xff;
    }
    src += stride;
  }

  return { width, height, data: out };
}

export class PdfPage {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly commands: string[],
  ) {}

  /** Draw text with `y` measured from the top edge of the page (baseline). */
  text(x: number, y: number, value: string, options: TextOptions = {}): number {
    const font = options.font ?? 'regular';
    const size = options.size ?? 9;
    const align = options.align ?? 'left';
    const color = options.color ?? [0, 0, 0];
    const textWidth = measureText(value, font, size);
    let drawX = x;
    if (align === 'center') drawX -= textWidth / 2;
    else if (align === 'right') drawX -= textWidth;

    this.commands.push(
      `BT ${color.join(' ')} rg /${FONT_RESOURCES[font].ref} ${fmt(size)} Tf ` +
      `1 0 0 1 ${fmt(drawX)} ${fmt(this.height - y)} Tm (${encodeText(value)}) Tj ET`,
    );
    return textWidth;
  }

  /** Rectangle whose `top` is measured from the page's top edge. */
  rect(x: number, top: number, w: number, h: number, options: RectOptions = {}) {
    const lineWidth = options.lineWidth ?? 0.5;
    const bottom = this.height - top - h;
    const path = `${fmt(x)} ${fmt(bottom)} ${fmt(w)} ${fmt(h)} re`;
    if (options.fill) {
      this.commands.push(
        `${options.fill.join(' ')} rg ${fmt(lineWidth)} w 0 0 0 RG ${path} ` +
        `${options.stroke === false ? 'f' : 'B'}`,
      );
    } else if (options.stroke !== false) {
      this.commands.push(`${fmt(lineWidth)} w 0 0 0 RG ${path} S`);
    }
  }

  /** Line coordinates use the same top-left origin as text and rectangles. */
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5) {
    this.commands.push(
      `${fmt(width)} w 0 0 0 RG ${fmt(x1)} ${fmt(this.height - y1)} m ` +
      `${fmt(x2)} ${fmt(this.height - y2)} l S`,
    );
  }

  image(name: string, x: number, top: number, w: number, h: number) {
    this.commands.push(
      `q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(x)} ${fmt(this.height - top - h)} cm /${name} Do Q`,
    );
  }
}

interface RegisteredImage {
  name: string;
  image: PngImage;
}

export class PdfWriter {
  readonly width = 595.28; // A4 portrait
  readonly height = 841.89;
  readonly pages: PdfPage[] = [];
  private readonly images: RegisteredImage[] = [];
  private imageCount = 0;

  addPage(): PdfPage {
    const page = new PdfPage(this.width, this.height, []);
    this.pages.push(page);
    return page;
  }

  /** Returns false when the file is missing or not a supported RGB PNG. */
  addImageFile(path: string): string | null {
    try {
      const image = readPng(path);
      if (!image) return null;
      this.imageCount += 1;
      const name = `Im${this.imageCount}`;
      this.images.push({ name, image });
      return name;
    } catch {
      return null;
    }
  }

  build(): Buffer {
    const objects: (string | Buffer)[] = [];
    const add = (body: string | Buffer) => {
      objects.push(body);
      return objects.length;
    };

    const catalogId = add('');
    const pagesId = add('');

    const fontIds = new Map<PdfFont, number>();
    for (const [font, resource] of Object.entries(FONT_RESOURCES) as [PdfFont, typeof FONT_RESOURCES[PdfFont]][]) {
      fontIds.set(
        font,
        add(
          `<< /Type /Font /Subtype /Type1 /BaseFont /${resource.base} /Encoding /WinAnsiEncoding >>`,
        ),
      );
    }

    const imageIds = new Map<string, number>();
    for (const { name, image } of this.images) {
      const compressed = zlib.deflateSync(image.data);
      const header =
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode ` +
        `/Length ${compressed.length} >>\nstream\n`;
      imageIds.set(
        name,
        add(Buffer.concat([Buffer.from(header, 'latin1'), compressed, Buffer.from('\nendstream')])),
      );
    }

    const fontDict = [...fontIds.entries()]
      .map(([font, id]) => `/${FONT_RESOURCES[font].ref} ${id} 0 R`)
      .join(' ');
    const imageDict = [...imageIds.entries()]
      .map(([name, id]) => `/${name} ${id} 0 R`)
      .join(' ');

    const pageIds = this.pages.map((page) => {
      const content = page.commands.join('\n');
      const contentId = add(
        `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
      );
      return add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${fmt(this.width)} ${fmt(this.height)}] ` +
        `/Resources << /Font << ${fontDict} >> /XObject << ${imageDict} >> >> ` +
        `/Contents ${contentId} 0 R >>`,
      );
    });

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] =
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] ` +
      `/Count ${pageIds.length} >>`;

    const chunks: Buffer[] = [];
    let length = 0;
    const push = (value: string | Buffer) => {
      const buf = Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1');
      chunks.push(buf);
      length += buf.length;
    };

    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const offsets: number[] = [];
    objects.forEach((body, index) => {
      offsets.push(length);
      push(`${index + 1} 0 obj\n`);
      push(body);
      push('\nendobj\n');
    });

    const xrefOffset = length;
    push(`xref\n0 ${objects.length + 1}\n`);
    push('0000000000 65535 f \n');
    for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
    push(
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`,
    );

    return Buffer.concat(chunks);
  }
}
