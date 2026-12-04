// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { accueillirRelais, invoquerParLeRelais, jetonDuRelais, lireFragment } from "./relais.ts";
import { ErreurNextcloud } from "./transport.ts";

const J = "0123456789abcdef".repeat(4);
const stockage = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
};

test("relais : l'onglet garde le jeton et la connexion de l'appli, jamais un mot de passe", () => {
  const s = stockage();
  const gardees: unknown[] = [];
  const hash = `#jeton=${J}&adresse=https%3A%2F%2Fcloud.exemple.test&utilisateur=alix&dossier=Brassage&motDePasse=secret`;
  assert.deepEqual(lireFragment(hash), { jeton: J, connexion: { adresse: "https://cloud.exemple.test", utilisateur: "alix", dossier: "Brassage" } });
  assert.equal(accueillirRelais(s, hash, (c) => gardees.push(c), null), true);
  assert.equal(jetonDuRelais(s), J);
  assert.deepEqual(gardees, [{ adresse: "https://cloud.exemple.test", utilisateur: "alix", dossier: "Brassage" }]);
  assert.ok(![...s.m.values()].some((v) => v.includes("secret")));
  // Une connexion déjà gardée dans l'onglet n'est pas remplacée ; un jeton mal formé est ignoré.
  assert.equal(accueillirRelais(s, hash, (c) => gardees.push(c), { adresse: "x", utilisateur: "y", dossier: "" }), true);
  assert.equal(gardees.length, 1);
  assert.equal(accueillirRelais(stockage(), "#jeton=court", () => {}, null), false);
  assert.equal(jetonDuRelais(stockage()), null);
});

test("relais : une commande part en JSON avec le jeton ; ses erreurs reviennent comme celles de l'appli", async () => {
  const envois: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
  const repond = (status: number, corps: unknown) => async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    envois.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => corps };
  };
  assert.deepEqual(await invoquerParLeRelais(repond(200, { ok: { statut: 207 } }), J, "nextcloud_requete", { requete: { methode: "PROPFIND" } }), { statut: 207 });
  assert.equal(envois[0]!.url, "/api/nextcloud_requete");
  assert.equal(envois[0]!.init.method, "POST");
  assert.deepEqual(envois[0]!.init.headers, { "Content-Type": "application/json", "X-Densitron-Jeton": J });
  assert.deepEqual(JSON.parse(envois[0]!.init.body), { requete: { methode: "PROPFIND" } });
  await assert.rejects(invoquerParLeRelais(repond(200, { erreur: "reseau: coupé" }), J, "nextcloud_requete"), (e) => e === "reseau: coupé");
  await assert.rejects(invoquerParLeRelais(repond(401, "jeton"), J, "x"), (e) => e instanceof ErreurNextcloud && /rouvrez-le/.test(e.message));
  await assert.rejects(invoquerParLeRelais(async () => { throw new TypeError("Failed to fetch"); }, J, "x"), (e) => e instanceof ErreurNextcloud && e.code === "reseau" && /appli Densitron est fermée/.test(e.message));
});
