// Tiret long « — » interdit dans les textes montrés aux gens (règle de style maison).
//
// Réglages (vigie.config.json › tiret) :
//   inclure  motifs des fichiers à lire (["src/"])
//   exclure  motifs ignorés
//   extensions ([".ts", ".tsx", ".md", ".mdx", ".json", ".html"])
// Une ligne qui porte « vigie-tiret-ok » est acceptée (citation, nom propre).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { correspond, parcourir } from '../fichiers.mjs';

export function trouver(texte) {
  return texte
    .split('\n')
    .map((l, i) => [i + 1, l])
    .filter(([, l]) => l.includes('—') && !l.includes('vigie-tiret-ok'));
}

export function controler(racine, config = {}) {
  const inclure = config.inclure ?? ['src/'];
  const exclure = config.exclure ?? [];
  const extensions = config.extensions ?? ['.ts', '.tsx', '.md', '.mdx', '.json', '.html'];
  const trouves = [];
  const dossiers = [...new Set(inclure.map((m) => m.split('/')[0]))];
  for (const d of dossiers) {
    for (const f of parcourir(racine, d)) {
      if (!extensions.some((e) => f.endsWith(e))) continue;
      if (!inclure.some((m) => correspond(f, m)) || exclure.some((m) => correspond(f, m))) continue;
      for (const [n] of trouver(readFileSync(join(racine, f), 'utf8'))) trouves.push(`${f}:${n}`);
    }
  }
  return {
    ok: trouves.length === 0,
    lignes: trouves.length
      ? [...trouves.slice(0, 30).map((t) => `✗ tiret long « — » : ${t}`), ...(trouves.length > 30 ? [`… et ${trouves.length - 30} autres`] : [])]
      : ['✓ Aucun tiret long.'],
  };
}
