// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { bureauChoisir, bureauMode, bureauQuitter } from "./transport.ts";

/** Une fausse passerelle Tauri, qui note les commandes reçues. */
const passerelle = (reponses: Record<string, unknown>) => {
  const recues: { commande: string; args?: Record<string, unknown> }[] = [];
  (globalThis as { __TAURI__?: unknown }).__TAURI__ = {
    core: {
      invoke: async (commande: string, args?: Record<string, unknown>) => {
        recues.push(args === undefined ? { commande } : { commande, args });
        return reponses[commande] ?? null;
      },
    },
  };
  return recues;
};

test("ordinateur : hors de l'appli, aucun choix d'ouverture n'est proposé", async () => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  assert.equal(await bureauMode(), null);
});

test("ordinateur : l'appli dit si elle s'ouvre dans le navigateur ou une fenêtre ; sur téléphone, rien", async () => {
  passerelle({ bureau_mode: "onglet" });
  assert.equal(await bureauMode(), "onglet");
  passerelle({ bureau_mode: "fenetre" });
  assert.equal(await bureauMode(), "fenetre");
  // Sur téléphone, la passerelle répond une chaîne vide : la section « Sur l'ordinateur » ne s'affiche pas.
  passerelle({ bureau_mode: "" });
  assert.equal(await bureauMode(), null);
  passerelle({ bureau_mode: "autre" });
  assert.equal(await bureauMode(), null);
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
});

test("ordinateur : choisir le mode et quitter passent par la passerelle", async () => {
  const recues = passerelle({});
  await bureauChoisir("fenetre");
  await bureauQuitter();
  assert.deepEqual(recues, [{ commande: "bureau_choisir", args: { mode: "fenetre" } }, { commande: "bureau_quitter" }]);
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
});
