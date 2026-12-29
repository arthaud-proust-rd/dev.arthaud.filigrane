const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

// Zip sans compression : les PDF ne contiennent que des JPEG, déjà compressés.
// shortcut: pas de zip64, passer à une bibliothèque au-delà de 4 Go ou 65535 fichiers
export async function zip(files) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5);
  const date =
    ((now.getFullYear() - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();
  const body = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, blob } of files) {
    const path = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    // champs communs aux deux en-têtes ; 0x800 : noms en UTF-8
    const common = new DataView(new ArrayBuffer(26));
    [20, 0x800, 0, time, date].forEach((v, i) =>
      common.setUint16(i * 2, v, true),
    );
    common.setUint32(10, crc, true);
    common.setUint32(14, blob.size, true);
    common.setUint32(18, blob.size, true);
    common.setUint16(22, path.length, true);
    const end = new DataView(new ArrayBuffer(14));
    end.setUint32(10, offset, true);
    body.push(new Uint8Array([80, 75, 3, 4]), common, path, blob);
    directory.push(new Uint8Array([80, 75, 1, 2, 20, 0]), common, end, path);
    offset += 30 + path.length + blob.size;
    directorySize += 46 + path.length;
  }
  const tail = new DataView(new ArrayBuffer(22));
  tail.setUint32(0, 0x06054b50, true);
  tail.setUint16(8, files.length, true);
  tail.setUint16(10, files.length, true);
  tail.setUint32(12, directorySize, true);
  tail.setUint32(16, offset, true);
  return new Blob([...body, ...directory, tail], { type: "application/zip" });
}
