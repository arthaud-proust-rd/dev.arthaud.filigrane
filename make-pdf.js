// Assemble des JPEG RVB en un PDF, une image plein cadre par page.
// pages : { blob, pxWidth, pxHeight, width, height }, les deux derniers en points
export function makePdf(pages) {
  const parts = [];
  const offsets = [];
  let size = 0;
  const add = (part) => {
    parts.push(part);
    size += part.size ?? part.length; // le texte ajouté est toujours en ASCII
  };
  const object = (...content) => {
    offsets.push(size);
    add(`${offsets.length} 0 obj\n`);
    content.forEach(add);
    add("\nendobj\n");
  };

  add("%PDF-1.4\n");
  object("<</Type/Catalog/Pages 2 0 R>>");
  // trois objets par page à partir du n° 3 : page, contenu, image
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  object(`<</Type/Pages/Count ${pages.length}/Kids[${kids}]>>`);
  for (const { blob, pxWidth, pxHeight, width, height } of pages) {
    const id = offsets.length + 1;
    const w = width.toFixed(2);
    const h = height.toFixed(2);
    const draw = `${w} 0 0 ${h} 0 0 cm /I Do`;
    object(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Contents ${id + 1} 0 R/Resources<</XObject<</I ${id + 2} 0 R>>>>>>`,
    );
    object(`<</Length ${draw.length}>>stream\n${draw}\nendstream`);
    object(
      `<</Type/XObject/Subtype/Image/Width ${pxWidth}/Height ${pxHeight}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${blob.size}>>stream\n`,
      blob,
      "\nendstream",
    );
  }
  const start = size;
  const count = offsets.length + 1;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  offsets.forEach((o) => add(`${String(o).padStart(10, "0")} 00000 n \n`));
  add(`trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
