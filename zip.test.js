import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zip } from "./zip.js";

test("le zip est relu par unzip, contenu et CRC compris", async () => {
  const dir = mkdtempSync(join(tmpdir(), "filigrane-"));
  try {
    const path = join(dir, "t.zip");
    const files = { "a-p1.jpg": "bonjour", "b.jpg": "x".repeat(70000) };
    const blob = await zip(
      Object.entries(files).map(([name, s]) => ({ name, blob: new Blob([s]) })),
    );
    writeFileSync(path, Buffer.from(await blob.arrayBuffer()));
    execFileSync("unzip", ["-t", path]);
    execFileSync("unzip", ["-q", path, "-d", dir]);
    for (const [name, s] of Object.entries(files))
      assert.equal(readFileSync(join(dir, name), "utf8"), s);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
