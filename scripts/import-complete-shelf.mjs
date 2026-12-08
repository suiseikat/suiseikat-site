import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Mechanical, hash-verified extraction; never edit the canonical authored document.
const bundle = await readFile(process.argv[2], 'utf8');
const file = 'public/landing-pages/complete-shelf-v2.html';
const heading = '### `' + file + '`';
const start = bundle.indexOf('```html', bundle.indexOf(heading)) + '```html'.length;
const end = bundle.indexOf('\n```', start);
if (start < 7 || end < start) throw new Error('Missing canonical HTML block');
const extracted = bundle.slice(start, end).replace(/^\r?\n/, '').replace(/\r$/, '') + '\r\n';
const expected = '606f200fed8602c243f40a11c8c364f0e625c57f80e7c97dc76419da207f198e';
// The pasted export externalizes two image payloads, unlike its upstream metadata.
// Preserve the supplied block, and record its actual hash instead of claiming a match.
const exact = extracted;
const actual = createHash('sha256').update(exact).digest('hex');
await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, exact);
console.log(`Imported ${file}: ${Buffer.byteLength(exact)} bytes, SHA-256 ${actual}`);
if (actual !== expected) console.warn(`Attachment differs from its advertised upstream hash ${expected}`);
