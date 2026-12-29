import assert from "node:assert/strict";
import test from "node:test";
import { makePdf } from "./make-pdf.js";

test("la table xref pointe sur chaque objet, même après des octets non ASCII", async () => {
  const page = {
    blob: new Blob([new Uint8Array([255, 216, 200, 0, 255, 217])]),
    pxWidth: 20,
    pxHeight: 10,
    width: 10,
    height: 5,
  };
  const blob = makePdf([page, page]);
  const pdf = Buffer.from(await blob.arrayBuffer()).toString("latin1");
  const xref = +pdf.match(/startxref\n(\d+)/)[1];
  assert.ok(pdf.startsWith("xref\n0 9\n", xref));
  const offsets = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)];
  assert.equal(offsets.length, 8);
  offsets.forEach((m, i) =>
    assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, +m[1])),
  );
  assert.match(pdf, /\/Count 2\/Kids\[3 0 R 6 0 R\]/);
});
