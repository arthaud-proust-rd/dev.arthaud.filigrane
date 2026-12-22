const form = document.getElementById("f");
const out = document.getElementById("out");
const status = document.getElementById("status");
const buttons = ["regen", "dl", "print"].map((id) =>
  document.getElementById(id),
);
let pages = []; // canvases sources (une par page)
let results = []; // { blob, url }
let seed = newSeed();

form.until.valueAsDate = new Date(Date.now() + 30 * 864e5);

function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

// PRNG déterministe pour une graine donnée : motif non périodique mais reproductible pendant un rendu
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Courbe y(x) : somme de trois sinusoïdes aux fréquences et phases tirées au hasard
function wave(rnd, y0, amp, span) {
  const k = [0, 1, 2].map((i) => ({
    a: amp * (0.6 - i * 0.2) * (0.5 + rnd()),
    f: ((0.5 + rnd() * 2.5) * (i + 1) * 2 * Math.PI) / span,
    p: rnd() * 2 * Math.PI,
  }));
  return (x) => k.reduce((y, c) => y + c.a * Math.sin(x * c.f + c.p), y0);
}

// Pose le texte lettre par lettre en suivant la courbe ; renvoie l'avance horizontale
function textOnCurve(g, text, x0, curve) {
  let x = x0;
  for (const ch of text) {
    const w = g.measureText(ch).width;
    const angle = Math.atan(curve(x + w / 2 + 1) - curve(x + w / 2));
    g.save();
    g.translate(x + w / 2, curve(x + w / 2));
    g.rotate(angle);
    g.fillText(ch, -w / 2, 0);
    g.restore();
    x += w * Math.cos(angle);
  }
  return x - x0;
}

// Dessine le masque du filigrane (alpha = force locale) : texte ondulé multi-tailles + guilloches
function drawMask(W, H, text, rnd) {
  const m = new OffscreenCanvas(W, H);
  const g = m.getContext("2d");
  const diag = Math.hypot(W, H);
  const base = Math.max(W, H) / 38;
  g.fillStyle = g.strokeStyle = "#000";

  // deux passes croisées, angles légèrement aléatoires
  for (const [angle, scale, alphaMax] of [
    [-0.6 - rnd() * 0.25, 1, 1],
    [0.5 + rnd() * 0.25, 0.7, 0.6],
  ]) {
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(angle);
    for (let y = -diag / 2; y < diag / 2; ) {
      const size = base * scale * (0.55 + rnd() * 1.2);
      g.font = `${rnd() < 0.5 ? 700 : 400} ${size}px system-ui, sans-serif`;
      // ligne de base ondulée propre à chaque rangée : aucune droite ni période commune à détecter
      const curve = wave(rnd, y, size * (0.4 + rnd() * 1.2), diag);
      for (let x = -diag / 2 - rnd() * size * 20; x < diag / 2; ) {
        g.globalAlpha = alphaMax * (0.3 + rnd() * 0.7);
        x += textOnCurve(g, text, x, curve);
        // écarts calés sur la taille de base : les petits textes ne se tassent pas
        x += base * scale * (3 + rnd() * 4);
      }
      y += size + base * scale * (2.5 + rnd() * 2);
    }
    g.restore();
  }

  // guilloches : courbes sinusoïdales qui traversent tout le document (et donc les zones importantes)
  g.lineWidth = Math.max(1, base / 14);
  for (let i = 0, n = 6 + Math.floor(rnd() * 5); i < n; i++) {
    const vertical = rnd() < 0.5,
      L = vertical ? H : W,
      S = vertical ? W : H;
    const p0 = rnd() * S,
      a1 = S * (0.03 + rnd() * 0.08),
      a2 = S * rnd() * 0.04;
    const f1 = ((1 + rnd() * 4) * 2 * Math.PI) / L,
      f2 = ((5 + rnd() * 12) * 2 * Math.PI) / L,
      ph = rnd() * 6.3;
    g.globalAlpha = 0.25 + rnd() * 0.5;
    g.beginPath();
    for (let t = 0; t <= L; t += 4) {
      const p = p0 + a1 * Math.sin(t * f1 + ph) + a2 * Math.sin(t * f2);
      vertical ? g.lineTo(p, t) : g.lineTo(t, p);
    }
    g.stroke();
  }
  return g.getImageData(0, 0, W, H).data;
}

// Fusion dans les pixels : on module la luminance du document lui-même (pas de couleur unie
// sélectionnable), avec un bruit local, pour qu'aucune couche ne puisse être retirée telle quelle.
function watermark(src, text, strength, seed) {
  const W = src.width,
    H = src.height;
  const rnd = mulberry32(seed);
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext("2d");
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, W, H),
    d = img.data;
  const mask = drawMask(W, H, text, rnd);
  for (let i = 0; i < d.length; i += 4) {
    const a = (mask[i + 3] / 255) * strength;
    const r = d[i],
      gr = d[i + 1],
      b = d[i + 2];
    const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
    const noise = (rnd() - 0.5) * (6 + 70 * a); // grain partout, plus fort sous le filigrane
    // fond clair -> on assombrit, fond sombre -> on éclaircit : lisible partout
    const k = lum > 110 ? -0.75 * a : 0.75 * a;
    for (let j = 0; j < 3; j++) {
      const v = d[i + j];
      d[i + j] = v + (k < 0 ? v * k : (255 - v) * k) + noise;
    }
  }
  g.putImageData(img, 0, 0);
  return c.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}

function label() {
  const to = form.to.value.trim(),
    use = form.use.value.trim(),
    until = form.until.value;
  if (!to || !use || !until) return null;
  const date = new Date(until + "T00:00").toLocaleDateString("fr-FR");
  return `${to.toUpperCase()} - ${use} - valable jusqu'au ${date} `;
}

async function loadFile(file) {
  if (file.type === "application/pdf") {
    status.textContent = "Lecture du PDF...";
    // seule dépendance, chargée uniquement pour les PDF
    // build "legacy" de pdf.js : il fixe le plancher des navigateurs pris en charge (Safari 16.4, Chrome 103)
    const pdfjs = await import(
      /* @vite-ignore */ "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs"
    );
    pdfjs.GlobalWorkerOptions.workerSrc =
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.worker.min.mjs";
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() })
      .promise;
    const list = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 2 }); // ~144 dpi
      const cv = document.createElement("canvas");
      cv.width = vp.width;
      cv.height = vp.height;
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      list.push(cv);
    }
    return list;
  }
  return [await createImageBitmap(file)];
}

let running = 0;
async function render() {
  const text = label();
  document.getElementById("sv").textContent =
    Math.round(form.strength.value * 100) + " %";
  if (!text || !pages.length) return;
  const id = ++running;
  status.textContent = "Application du filigrane...";
  const blobs = [];
  for (const [n, p] of pages.entries())
    blobs.push(await watermark(p, text, +form.strength.value, seed + n));
  if (id !== running) return; // un rendu plus récent a été lancé
  results.forEach((r) => URL.revokeObjectURL(r.url));
  results = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
  out.replaceChildren(
    ...results.map((r, n) =>
      Object.assign(new Image(), {
        className:
          "mx-auto mb-5 block max-w-full border border-slate-300 print:m-0 print:max-h-screen print:break-after-page print:border-0",
        src: r.url,
        alt: `Page ${n + 1} filigranée`,
      }),
    ),
  );
  buttons.forEach((b) => (b.disabled = false));
  status.textContent =
    results.length > 1 ? `${results.length} pages prêtes.` : "Page prête.";
}

let timer;
form.addEventListener("input", (e) => {
  if (e.target.name === "file") return;
  clearTimeout(timer);
  timer = setTimeout(render, 250);
});
form.file.addEventListener("change", async () => {
  const file = form.file.files[0];
  if (!file) return;
  try {
    pages = await loadFile(file);
    seed = newSeed();
    await render();
    if (!label())
      status.textContent = "Il manque le destinataire, l'usage ou la date.";
  } catch (err) {
    status.textContent = "Impossible de lire ce fichier : " + err.message;
  }
});

// charge l'image fictive de public/ comme si l'utilisateur l'avait choisie
document.getElementById("sample").onclick = async () => {
  const blob = await (await fetch("./document-test.png")).blob();
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "document-test.png", { type: "image/png" }));
  form.file.files = dt.files;
  if (!form.to.value) form.to.value = "Agence Exemple";
  if (!form.use.value) form.use.value = "Dossier de location";
  form.file.dispatchEvent(new Event("change"));
};

buttons[0].onclick = () => {
  seed = newSeed();
  render();
};
buttons[1].onclick = () => {
  const base = (form.file.files[0]?.name || "document").replace(/\.[^.]+$/, "");
  results.forEach((r, n) =>
    Object.assign(document.createElement("a"), {
      href: r.url,
      download: `${base}-filigrane${results.length > 1 ? "-p" + (n + 1) : ""}.jpg`,
    }).click(),
  );
};
buttons[2].onclick = () => window.print();
document.querySelectorAll("[data-open]").forEach((b) => {
  b.onclick = () => document.getElementById(b.dataset.open).showModal();
});
// clic sur le fond : le clic arrive sur le <dialog> lui-même, mais hors de son rectangle
// (closedby="any" ferait pareil, mais Safari ne le gère pas encore)
document.querySelectorAll("dialog").forEach((d) => {
  d.addEventListener("click", (e) => {
    const r = d.getBoundingClientRect();
    const inside =
      e.clientX >= r.left &&
      e.clientX <= r.right &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom;
    if (e.target === d && !inside) d.close();
  });
});
render();
