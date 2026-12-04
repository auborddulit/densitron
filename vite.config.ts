// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Construction de l'interface. Tauri charge le résultat (dist/) dans sa fenêtre ;
// pendant le développement, il ouvre le serveur de Vite sur le port 1420.

import { defineConfig } from "vite";

// Adresse du poste de développement, donnée par Tauri quand l'appli tourne sur un téléphone.
const hote = process.env["TAURI_DEV_HOST"];

export default defineConfig({
  root: "interface",
  base: "./",
  clearScreen: false,
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
  },
  server: {
    port: 1420,
    strictPort: true,
    host: hote ?? false,
    ...(hote ? { hmr: { protocol: "ws", host: hote, port: 1421 } } : {}),
  },
});
