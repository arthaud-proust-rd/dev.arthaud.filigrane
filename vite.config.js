import tailwindcss from "@tailwindcss/vite";

export default {
  // chemins relatifs : le dossier dist/ marche à n'importe quel endroit d'un hébergeur
  base: "./",
  plugins: [tailwindcss()],
  // plancher commun à pdf.js (build legacy) et Tailwind 4, à garder aligné avec la modale "Appareils"
  build: { target: ["chrome111", "edge111", "firefox128", "safari16.4"] },
};
