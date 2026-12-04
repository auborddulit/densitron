// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { telecharger } from "./telecharger.ts";
import { enregistrerParLAppli } from "./nextcloud/transport.ts";

test("télécharger : sur Android, l'appli enregistre dans Téléchargements ; ailleurs, la page télécharge par un lien", async () => {
  const liens: string[] = [];
  const lien = (nom: string) => { liens.push(nom); return true; };
  assert.deepEqual(
    await telecharger("saison.md", "# Saison", "text/markdown", { appli: async () => ({ par: "appli", dossier: "Téléchargements/Densitron" }), lien }),
    { texte: "saison.md enregistré dans Téléchargements/Densitron.", alerte: false },
  );
  assert.deepEqual(liens, [], "l'appli a enregistré : pas de lien en plus");
  assert.deepEqual(await telecharger("saison.md", "# Saison", "text/markdown", { appli: async () => ({ par: "page" }), lien }), { texte: "saison.md téléchargé.", alerte: false });
  assert.deepEqual(liens, ["saison.md"]);
  assert.deepEqual(await telecharger("saison.md", "", "text/markdown", { appli: async () => ({ par: "page" }), lien: () => false }), { texte: "Téléchargement refusé.", alerte: true });
  const refus = await telecharger("saison.md", "", "text/markdown", { appli: async () => { throw new Error("il faut Android 10 ou plus récent pour enregistrer dans Téléchargements."); }, lien });
  assert.equal(refus.alerte, true);
  assert.match(refus.texte, /Android 10/);
});

test("télécharger : hors de l'appli, rien ne part vers la passerelle ; dans l'appli, le nom et le texte seulement", async () => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  assert.deepEqual(await enregistrerParLAppli("a.md", "x"), { par: "page" });
  const recues: unknown[] = [];
  (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke: async (c: string, a: unknown) => { recues.push([c, a]); if (c === "fichier_telecharger") throw "android: refusé"; return null; } } };
  await assert.rejects(enregistrerParLAppli("a.md", "x"), (e) => e instanceof Error && e.message === "refusé");
  assert.deepEqual(recues, [["fichier_telecharger", { nom: "a.md", texte: "x" }]]);
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
});
