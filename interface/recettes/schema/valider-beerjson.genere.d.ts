// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les types du validateur fabriqué par outils/generer-validateur.ts.

export interface ErreurAjv {
  instancePath: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
}

declare const validate: ((donnees: unknown) => boolean) & { errors?: ErreurAjv[] | null };
export default validate;
export { validate };
