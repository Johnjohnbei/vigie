// Réglages d'un site : vigie.config.json à sa racine. Tout est facultatif : un contrôle sans
// réglage est sauté (et le bilan le dit), jamais deviné.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FICHIER = 'vigie.config.json';

export function lireConfig(racine = process.cwd()) {
  const chemin = join(racine, FICHIER);
  if (!existsSync(chemin)) return {};
  return JSON.parse(readFileSync(chemin, 'utf8'));
}
