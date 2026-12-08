// Builds a small, self-contained PDF with one simple text line per page.
// An empty line creates a blank page. Text is ASCII in these test fixtures.
export function textPdf(lines) {
  const pageIds = lines.map((_, index) => 4 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${lines.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [index, line] of lines.entries()) {
    const stream = line ? `BT /F1 12 Tf 72 600 Td (${line}) Tj ET` : "";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[index] + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let output = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const start = output.length;
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return start.toString().padStart(10, "0") + " 00000 n \n";
  });
  const xref = output.length;
  output += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.join("")}`;
  output += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(output);
}
