import { readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const TOUJOURS_IGNORES = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'graphify-out', 'storybook-static']);

/** Fichiers sous `dossier`, chemins relatifs à `racine` avec des « / ». */
export function* parcourir(racine, dossier) {
  let entrees;
  try {
    entrees = readdirSync(join(racine, dossier), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entrees) {
    if (TOUJOURS_IGNORES.has(e.name)) continue;
    const rel = dossier ? `${dossier}/${e.name}` : e.name;
    if (e.isDirectory()) yield* parcourir(racine, rel);
    else yield relative(racine, join(racine, rel)).split('\\').join('/');
  }
}

/** Motif simple : « dossier/ » (préfixe), « *.ext » (fin), « **\/x/** » ou nom exact. */
export function correspond(chemin, motif) {
  if (motif.endsWith('/')) return chemin.startsWith(motif) || chemin.includes(`/${motif}`);
  if (motif.startsWith('*.')) return chemin.endsWith(motif.slice(1));
  const re = new RegExp(
    `^${motif
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '\u0001')
      .replace(/\*\*/g, '\u0002')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0001/g, '(?:.*/)?')
      .replace(/\u0002/g, '.*')}$`
  );
  return re.test(chemin);
}

/** Chemin absolu de `rel` sous `racine`; refuse tout ce qui en sort (réglage venu du dépôt, non fiable). */
export function sous(racine, rel) {
  const chemin = resolve(racine, String(rel));
  const r = relative(resolve(racine), chemin);
  if (r.startsWith('..') || isAbsolute(r)) throw new Error(`Chemin hors du dépôt refusé : ${rel}`);
  return chemin;
}
