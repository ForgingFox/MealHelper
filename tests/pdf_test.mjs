import { PDF, winAnsi, jpegSize } from './pdfdoc.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
assert.deepEqual(winAnsi('Ä–€→'), [0xC4, 0x96, 0x80, 0x2D, 0x3E]);
assert.deepEqual(winAnsi('±·ß'), [0xB1, 0xB7, 0xDF]); assert.deepEqual(winAnsi('😀'), [63]);
// kleinstes JPEG-Kopfstück: SOI, APP0, SOF0 mit 2x3 Pixel, 3 Kanäle
const jpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0, 0xFF, 0xC0, 0, 17, 8, 0, 3, 0, 2, 3]);
assert.deepEqual(jpegSize(jpg), { h: 3, w: 2, comps: 3 }); assert.equal(jpegSize(new Uint8Array([1, 2, 3])), null);
const p = new PDF();
p.text(40, 60, 'Prüfung: Ä Ö Ü ß ± – (Klammern) \\ Rückstrich', { size: 12, bold: true });
assert.ok(p.wrap('ein sehr langer Satz mit vielen Wörtern für einen schmalen Kasten', 80, 10).length > 2);
assert.ok(p.wrap('Donaudampfschifffahrtsgesellschaftskapitän', 50, 10).every(l => p.width(l, 10) <= 50));
p.addPage(); p.rect(40, 40, 100, 50, { fill: '#DDF1E9', stroke: '#C9D3D0' }); p.polyline([[40, 200], [100, 150], [160, 220]], { color: '#257DE0', width: 2, dash: [4, 2] }); p.circle(300, 300, 5);
const out = p.output({ title: 'Test (1)' });
const txt = new TextDecoder('latin1').decode(out);
assert.ok(txt.startsWith('%PDF-1.4') && txt.trimEnd().endsWith('%%EOF')); assert.ok(txt.includes('/Count 2'));
// Querverweise zeigen auf "n 0 obj"
const xref = Number(txt.match(/startxref\n(\d+)/)[1]); assert.ok(txt.slice(xref).startsWith('xref'));
for (const [, off, i] of txt.slice(xref).matchAll(/(\d{10}) 00000 n \n/g).map((m, k) => [m, m[1], k + 1])) assert.ok(txt.slice(Number(off)).startsWith(`${i} 0 obj`), 'Versatz ' + i);
writeFileSync(process.env.PDF_OUT || '/tmp/pdf_test.pdf', out);
console.log('PDF OK');
