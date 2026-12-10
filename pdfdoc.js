// Kleiner PDF-Erzeuger (PDF 1.4) ohne Bibliothek: Text (Helvetica), Linien, Flächen, JPEG-Bilder.
// Koordinaten in Punkt, Ursprung oben links. Seitenformat A4.
export const PAGE = { w: 595.28, h: 841.89 };
const SPECIAL = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‰': 0x89, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
// Zeichen, die Helvetica (WinAnsi) nicht kennt, ersetzen
export const clean = s => String(s ?? '').replace(/→/g, '->').replace(/←/g, '<-').replace(/−/g, '-').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[  ]/g, ' ').replace(/[\r\n\t]+/g, ' ');
export function winAnsi(s) {
  const out = [];
  for (const ch of clean(s)) {
    const c = ch.codePointAt(0);
    if (SPECIAL[ch]) out.push(SPECIAL[ch]);
    else if (c >= 32 && c < 127 || c >= 160 && c <= 255) out.push(c);
    else out.push(63); // ?
  }
  return out;
}
const hex = s => '<' + winAnsi(s).map(b => b.toString(16).padStart(2, '0')).join('') + '>';
const n = v => (Math.round(v * 100) / 100).toString();
function rgb(c) { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '#000000'); return m ? [1, 2, 3].map(i => n(parseInt(m[i], 16) / 255)).join(' ') : '0 0 0'; }

export function jpegSize(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if ((m >= 0xC0 && m <= 0xC3) || (m >= 0xC5 && m <= 0xC7) || (m >= 0xC9 && m <= 0xCB) || (m >= 0xCD && m <= 0xCF)) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    i += 2 + len;
  }
  return null;
}

export class PDF {
  // measure(text, size, bold) -> Breite in pt; ohne Angabe grob geschätzt
  constructor(measure) { this.measure = measure || ((t, s, b) => t.length * s * (b ? 0.58 : 0.52)); this.pages = []; this.images = []; this.addPage(); }
  addPage() { this.cur = []; this.pages.push(this.cur); return this.pages.length - 1; }
  width(t, size = 10, bold = false) { return this.measure(clean(t), size, bold); }
  text(x, y, t, { size = 10, bold = false, color = '#14231F', align = 'left' } = {}) {
    const w = this.width(t, size, bold);
    if (align === 'right') x -= w; else if (align === 'center') x -= w / 2;
    this.cur.push(`BT /${bold ? 'F2' : 'F1'} ${n(size)} Tf ${rgb(color)} rg ${n(x)} ${n(PAGE.h - y)} Td ${hex(t)} Tj ET`);
    return w;
  }
  // Zeilenumbruch nach Wörtern; überlange Wörter werden geteilt
  wrap(t, maxW, size = 10, bold = false) {
    const words = clean(t).split(' ').filter(Boolean), lines = []; let line = '';
    const fits = s => this.width(s, size, bold) <= maxW;
    for (let w of words) {
      while (!fits(w)) { let k = w.length - 1; while (k > 1 && !fits(w.slice(0, k) + '-')) k--; if (line) { lines.push(line); line = ''; } lines.push(w.slice(0, k) + '-'); w = w.slice(k); }
      const next = line ? line + ' ' + w : w;
      if (fits(next)) line = next; else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }
  line(x1, y1, x2, y2, { color = '#000000', width = 0.5, dash = null } = {}) {
    this.cur.push(`q ${rgb(color)} RG ${n(width)} w ${dash ? `[${dash.join(' ')}] 0 d ` : ''}${n(x1)} ${n(PAGE.h - y1)} m ${n(x2)} ${n(PAGE.h - y2)} l S Q`);
  }
  polyline(pts, { color = '#000000', width = 1, dash = null } = {}) {
    if (pts.length < 2) return;
    this.cur.push(`q ${rgb(color)} RG ${n(width)} w 1 J 1 j ${dash ? `[${dash.join(' ')}] 0 d ` : ''}${pts.map(([x, y], i) => `${n(x)} ${n(PAGE.h - y)} ${i ? 'l' : 'm'}`).join(' ')} S Q`);
  }
  rect(x, y, w, h, { fill = null, stroke = null, width = 0.5 } = {}) {
    const ops = [`${n(x)} ${n(PAGE.h - y - h)} ${n(w)} ${n(h)} re`];
    this.cur.push(`q ${fill ? rgb(fill) + ' rg ' : ''}${stroke ? rgb(stroke) + ' RG ' + n(width) + ' w ' : ''}${ops[0]} ${fill && stroke ? 'B' : fill ? 'f' : 'S'} Q`);
  }
  circle(x, y, r, { fill = '#000000' } = {}) { // Näherung mit vier Bézierkurven
    const k = 0.5523 * r, Y = PAGE.h - y;
    this.cur.push(`q ${rgb(fill)} rg ${n(x + r)} ${n(Y)} m ${n(x + r)} ${n(Y + k)} ${n(x + k)} ${n(Y + r)} ${n(x)} ${n(Y + r)} c ${n(x - k)} ${n(Y + r)} ${n(x - r)} ${n(Y + k)} ${n(x - r)} ${n(Y)} c ${n(x - r)} ${n(Y - k)} ${n(x - k)} ${n(Y - r)} ${n(x)} ${n(Y - r)} c ${n(x + k)} ${n(Y - r)} ${n(x + r)} ${n(Y - k)} ${n(x + r)} ${n(Y)} c f Q`);
  }
  // JPEG-Bytes einbetten; gibt false zurück, wenn das Bild nicht lesbar ist
  image(bytes, x, y, w, h, { fit = false } = {}) {
    const s = jpegSize(bytes);
    if (!s || (s.comps !== 3 && s.comps !== 1)) return false;
    if (fit) { const k = Math.min(w / s.w, h / s.h), nw = s.w * k, nh = s.h * k; x += (w - nw) / 2; y += (h - nh) / 2; w = nw; h = nh; }
    let i = this.images.findIndex(im => im.bytes === bytes);
    if (i < 0) { this.images.push({ bytes, ...s }); i = this.images.length - 1; }
    this.cur.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(PAGE.h - y - h)} cm /Im${i} Do Q`);
    return true;
  }
  output(meta = {}) {
    const chunks = [], offsets = []; let pos = 0;
    const enc = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
    const push = b => { chunks.push(b); pos += b.length; };
    const obj = (id, body) => { offsets[id] = pos; push(enc(`${id} 0 obj\n`)); for (const b of [].concat(body)) push(typeof b === 'string' ? enc(b) : b); push(enc('\nendobj\n')); };
    push(enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
    const imgBase = 5, pageBase = imgBase + this.images.length, P = this.pages.length;
    const pageIds = this.pages.map((_, i) => pageBase + i * 2);
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${P} /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    this.images.forEach((im, i) => obj(imgBase + i, [`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`, im.bytes, '\nendstream']));
    const xobj = this.images.length ? `/XObject << ${this.images.map((_, i) => `/Im${i} ${imgBase + i} 0 R`).join(' ')} >> ` : '';
    this.pages.forEach((ops, i) => {
      const content = ops.join('\n');
      obj(pageIds[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xobj}>> /Contents ${pageIds[i] + 1} 0 R >>`);
      obj(pageIds[i] + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    const infoId = pageBase + P * 2;
    obj(infoId, `<< /Producer (MealHelper) /Title ${hex(meta.title || 'Bericht')} /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`);
    const xref = pos, size = infoId + 1;
    let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let id = 1; id < size; id++) x += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
    push(enc(x + `trailer\n<< /Size ${size} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const out = new Uint8Array(pos); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}
