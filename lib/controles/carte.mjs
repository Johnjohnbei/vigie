// Carte du code : la documentation ne cite pas de fichier qui n'existe plus.
//  1. Chaque chemin cité entre backquotes dans les documents (`docs`) existe. Un chemin n'est
//     vérifié que s'il commence par un dossier de la racine du dépôt (ou de `racines`), ou,
//     avec `fichiersRacine: true`, si c'est un nom de fichier seul (README.md, render.yaml…),
//     lu depuis la racine. Sans ce réglage, un nom seul n'est pas vérifié : il peut désigner
//     un fichier rangé ailleurs (`quality.yml` pour `.github/workflows/quality.yml`). Les motifs (<…>, *, …) et les
//     dossiers produits (dist/, node_modules/) sont ignorés. Sur une ligne qui cite un dossier
//     de `sousProjets` (ex. « native/ »), un chemin court se lit depuis ce dossier ou depuis un
//     sous-dossier cité sur la même ligne.
//  2. Avec `notes` : chaque note du dossier est citée dans l'index, et chaque note citée existe.
//
// Réglages (vigie.config.json › carte) :
//   docs        ["AGENTS.md"]
//   racines     dossiers toujours vérifiés même s'ils n'existent pas (sinon : ceux de la racine)
//   sousProjets ["native/"]
//   fichiersRacine false
//   notes       { "dossier": "docs/notes", "index": "docs/README.md" }
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FICHIER_RACINE = /^[A-Za-z0-9_-]+\.(md|json|ya?ml|toml)$|^\.nvmrc$/;
const MOTIF = /[<>*…{}[\]()=\s:|@#]/;
const PRODUITS = new Set(['dist', 'build', 'node_modules', 'coverage']);

export function dossiersRacine(racine) {
  return readdirSync(racine).filter((n) => !PRODUITS.has(n) && n !== '.git' && statSync(join(racine, n)).isDirectory());
}

/** Chemins cités entre backquotes, avec les dossiers depuis lesquels un chemin court se lit. */
export function cheminsCites(texte, { racines, sousProjets = [], fichiersRacine = false }) {
  const cites = [];
  for (const ligne of texte.split('\n')) {
    const jetons = [...ligne.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim());
    const sous = jetons.find((j) => sousProjets.some((p) => j.startsWith(p) && /^[^/]+\/[^/]+\/?$/.test(j)))?.replace(/\/?$/, '/');
    const bases = sous ? [sous, ...jetons.filter((j) => /^[\w.-]+\/$/.test(j)).map((d) => sous + d)] : [];
    for (const j of jetons) {
      if (!j || MOTIF.test(j)) continue;
      const estChemin = (j.includes('/') && racines.includes(j.split('/')[0])) || (fichiersRacine && FICHIER_RACINE.test(j));
      const court = sous && !sousProjets.some((p) => j.startsWith(p)) && (j.includes('/') || /\.(rs|sh|toml|h|swift|java|kt)$/.test(j));
      if (estChemin || court) cites.push({ chemin: j, bases: court ? bases : [] });
    }
  }
  return cites;
}

export function manquants(texte, racine, options) {
  return cheminsCites(texte, options)
    .filter(({ chemin, bases }) => !existsSync(join(racine, chemin)) && !bases.some((b) => existsSync(join(racine, b, chemin))))
    .map(({ chemin, bases }) => (bases.length ? `${chemin} (depuis ${bases[0]})` : chemin));
}

export function ecartsNotes(index, notes) {
  const puces = index.split('\n').filter((l) => /^\s+- /.test(l)).join('\n');
  const citees = new Set([...puces.matchAll(/`([A-Za-z0-9_-]+\.md)`/g)].map((m) => m[1]));
  return [
    ...notes.filter((n) => !citees.has(n)).map((n) => `note ${n} absente de l'index`),
    ...[...citees].filter((n) => !notes.includes(n)).map((n) => `l'index cite ${n}, qui n'existe pas`),
  ];
}

export function controler(racine, config = {}) {
  const docs = config.docs ?? ['AGENTS.md'];
  const options = { racines: [...new Set([...dossiersRacine(racine), ...(config.racines ?? [])])], sousProjets: config.sousProjets ?? [], fichiersRacine: config.fichiersRacine === true };
  const problemes = [];
  let total = 0;
  for (const doc of docs) {
    if (!existsSync(join(racine, doc))) {
      problemes.push(`${doc} n'existe pas`);
      continue;
    }
    const texte = readFileSync(join(racine, doc), 'utf8');
    total += cheminsCites(texte, options).length;
    problemes.push(...manquants(texte, racine, options).map((c) => `${doc} cite \`${c}\`, qui n'existe pas`));
  }
  if (config.notes) {
    const { dossier, index } = config.notes;
    const notes = readdirSync(join(racine, dossier)).filter((f) => f.endsWith('.md'));
    problemes.push(...ecartsNotes(readFileSync(join(racine, index), 'utf8'), notes).map((p) => `${dossier} : ${p} (${index})`));
  }
  return {
    ok: problemes.length === 0,
    lignes: problemes.length
      ? [...problemes.map((p) => `✗ ${p}`), 'Mettre la documentation à jour dans le même commit que le renommage ou la suppression.']
      : [`✓ ${total} chemins cités trouvés${config.notes ? ', notes et index d’accord' : ''}.`],
  };
}
