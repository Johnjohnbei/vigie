// Plafond de taille, en cliquet : un fichier ne dépasse pas son plafond ; ceux qui le
// dépassaient déjà au départ sont listés avec leur taille, et peuvent rétrécir, jamais grossir.
//
// Réglages (vigie.config.json › taille) :
//   plafond     lignes par défaut (500)
//   racines     dossiers surveillés (["src"])
//   extensions  ([".ts", ".tsx", ".js", ".jsx", ".mjs"])
//   exclus      motifs ignorés (« dossier/ », « *.test.ts », « src/**\/x.ts »)
//   regles      plafonds par motif, le premier qui correspond gagne : [{ "motif": "src/pages/**", "plafond": 400 }]
//   liste       fichier des dépassements acceptés ("vigie-taille.json")
//   strict      false ; true : un fichier listé qui rétrécit, ou listé mais absent, bloque aussi,
//               pour que la liste suive la réalité (« vigie taille --ecrire » la recale)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { correspond, parcourir, sous } from '../fichiers.mjs';

const DEFAUTS = {
  plafond: 500,
  racines: ['src'],
  extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs'],
  exclus: ['*.test.ts', '*.test.tsx', '*.spec.ts', '*.spec.tsx', '*.d.ts'],
  regles: [],
  liste: 'vigie-taille.json',
  strict: false,
};

export function reglages(config = {}) {
  return { ...DEFAUTS, ...config };
}

function compter(texte) {
  return texte.split('\n').length - (texte.endsWith('\n') ? 1 : 0);
}

/** { chemin: { lignes, plafond } } pour chaque fichier surveillé. */
export function mesurer(racine, r) {
  const res = {};
  for (const dossier of r.racines) {
    for (const f of parcourir(racine, dossier)) {
      if (!r.extensions.some((e) => f.endsWith(e))) continue;
      if (r.exclus.some((m) => correspond(f, m))) continue;
      const regle = r.regles.find((g) => correspond(f, g.motif));
      res[f] = { lignes: compter(readFileSync(join(racine, f), 'utf8')), plafond: regle ? regle.plafond : r.plafond };
    }
  }
  return res;
}

export function verifier(mesures, liste, strict = false) {
  const problemes = [];
  const soulages = [];
  for (const [f, { lignes, plafond }] of Object.entries(mesures).sort()) {
    const accepte = liste[f];
    if (accepte !== undefined && lignes > accepte) problemes.push(`${f} : ${lignes} lignes, il en avait ${accepte} (il peut rétrécir, jamais grossir)`);
    else if (accepte === undefined && lignes > plafond) problemes.push(`${f} : ${lignes} lignes (plafond ${plafond})`);
    else if (accepte !== undefined && lignes < accepte) {
      if (strict) problemes.push(`${f} : ${lignes} lignes, la liste en garde ${accepte} (recaler la liste)`);
      else soulages.push(`${f} : ${lignes} lignes (était ${accepte})`);
    }
  }
  if (strict) for (const f of Object.keys(liste).filter((f) => !mesures[f]).sort()) problemes.push(`${f} : listé mais absent ou exclu (recaler la liste)`);
  return { problemes, soulages };
}

export function ecrire(racine, r, mesures) {
  const trop = Object.fromEntries(
    Object.entries(mesures)
      .filter(([, m]) => m.lignes > m.plafond)
      .sort(([, a], [, b]) => b.lignes - a.lignes)
      .map(([f, m]) => [f, m.lignes])
  );
  writeFileSync(sous(racine, r.liste), `${JSON.stringify(trop, null, 2)}\n`);
  return trop;
}

export function controler(racine, config, { ecrire: recaler = false } = {}) {
  const r = reglages(config);
  const mesures = mesurer(racine, r);
  if (recaler) {
    const trop = ecrire(racine, r, mesures);
    return { ok: true, lignes: [`Liste recalée (${r.liste}) : ${Object.keys(trop).length} fichiers au-delà de leur plafond.`] };
  }
  const liste = existsSync(sous(racine, r.liste)) ? JSON.parse(readFileSync(sous(racine, r.liste), 'utf8')) : {};
  const { problemes, soulages } = verifier(mesures, liste, r.strict);
  return {
    ok: problemes.length === 0,
    lignes: [
      ...problemes.map((p) => `✗ ${p}`),
      ...soulages.map((s) => `↓ ${s} ; « vigie taille --ecrire » pour recaler`),
      problemes.length
        ? 'Découper le fichier ; relever la liste (vigie taille --ecrire) est une décision, pas un réflexe.'
        : `✓ ${Object.keys(mesures).length} fichiers mesurés, aucun ne grossit au-delà de son plafond (${Object.keys(liste).length} déjà listés).`,
    ],
  };
}
