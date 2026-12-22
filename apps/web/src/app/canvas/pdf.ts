/**
 * Wraps one JPEG picture in a single-page PDF. A PDF can hold a JPEG as it is, so this
 * needs no library: the file is a few objects, an index of where each one starts, and a trailer.
 */
export function jpegToPdf(jpeg: Uint8Array, width: number, height: number): Uint8Array {
  // Page size in points (1/72 inch). 0.75 matches 96 px per inch; PDF viewers cap pages at 14400.
  const factor = Math.min(0.75, 14000 / Math.max(width, height));
  const pageW = Math.max(1, Math.round(width * factor));
  const pageH = Math.max(1, Math.round(height * factor));

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: Uint8Array | string, head = '', tail = '') => {
    offsets[id] = length;
    push(`${id} 0 obj\n${head}`);
    push(body);
    push(`${tail}\nendobj\n`);
  };

  push('%PDF-1.4\n');
  object(1, '', '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(
    3,
    '',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  object(
    4,
    jpeg,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    '\nendstream',
  );
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
  object(5, content, `<< /Length ${content.length} >>\nstream\n`, '\nendstream');

  const xrefAt = length;
  let xref = `xref\n0 6\n0000000000 65535 f \n`;
  for (let id = 1; id <= 5; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
