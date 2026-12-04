// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { bureauChoisir, bureauMode, bureauQuitter, reglerLesBarres } from "./transport.ts";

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

test("barres du système : dans l'appli, le choix des icônes part à la passerelle ; un refus ne fait pas d'erreur", async () => {
  const recues = passerelle({});
  await reglerLesBarres("foncees");
  await reglerLesBarres("claires");
  assert.deepEqual(recues, [{ commande: "affichage_barres", args: { foncees: true } }, { commande: "affichage_barres", args: { foncees: false } }]);
  (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke: async () => { throw "android: module de l'affichage absent"; } } };
  await reglerLesBarres("foncees");
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
});

test("barres du système : dans un navigateur ou un onglet du relais, rien ne part et rien n'échoue", async () => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  const g = globalThis as { fetch?: unknown; localStorage?: unknown };
  const [fetchAvant, stockageAvant] = [g.fetch, g.localStorage];
  let demandes = 0;
  g.fetch = async () => { demandes += 1; throw new Error("rien ne doit partir"); };
  try {
    await reglerLesBarres("foncees");
    // Un onglet du relais : le jeton est là, mais les barres du téléphone ne le concernent pas.
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => "jeton", setItem: () => undefined, removeItem: () => undefined } });
    await reglerLesBarres("claires");
    assert.equal(demandes, 0);
  } finally {
    g.fetch = fetchAvant;
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: stockageAvant });
  }
});
