#!/usr/bin/env node
// vigie : contrôles de santé d'un site, lancés depuis sa racine.
//
//   vigie bilan            tout : contrôles bloquants, puis rapports à lire
//   vigie bilan --rapide   seulement les contrôles bloquants (pour un crochet pre-push)
//   vigie taille [--ecrire]
//   vigie carte
//   vigie tiret
//   vigie graphe [--construire | --pre-push | --apres-commit]   graphe Graphify commité (voir lib/controles/graphe.mjs)
import { lireConfig } from '../lib/config.mjs';
import * as carte from '../lib/controles/carte.mjs';
import * as graphe from '../lib/controles/graphe.mjs';
import { OUTILS } from '../lib/controles/outils.mjs';
import * as taille from '../lib/controles/taille.mjs';
import * as tiret from '../lib/controles/tiret.mjs';

const racine = process.cwd();
const config = lireConfig(racine);
const [commande = 'bilan', ...options] = process.argv.slice(2);

// Contrôles internes : bloquants s'ils sont réglés (tiret : seulement si « bloquant »).
const INTERNES = [
  { nom: 'Plafond de taille', cle: 'taille', module: taille, bloquant: () => true },
  { nom: 'Carte du code', cle: 'carte', module: carte, bloquant: () => true },
  { nom: 'Tiret long', cle: 'tiret', module: tiret, bloquant: (c) => c.bloquant !== false },
  { nom: 'Graphe du code', cle: 'graphe', module: graphe, bloquant: () => false },
];

function afficher(nom, res) {
  console.log(`\n━━ ${nom} ━━`);
  for (const l of res.lignes) console.log(l);
}

function interne(i) {
  const c = config[i.cle];
  if (!c) return { nom: i.nom, etat: `sauté : pas de « ${i.cle} » dans vigie.config.json` };
  const res = i.module.controler(racine, c, { ecrire: options.includes('--ecrire') });
  afficher(i.nom, res);
  const bloquant = i.bloquant(c);
  return { nom: i.nom, etat: res.ok ? 'ok' : bloquant ? 'ÉCHEC' : 'à lire', bloquant };
}

function bilan(rapide) {
  const resultats = INTERNES.map(interne);
  if (!rapide) {
    for (const o of OUTILS) {
      for (const d of o.pourChaque ? o.pourChaque(config) : [undefined]) {
        const nom = d ? `${o.nom} › ${d}` : o.nom;
        const saut = o.quand(racine, config, d);
        if (saut) {
          resultats.push({ nom, etat: `sauté : ${saut}` });
          continue;
        }
        console.log(`\n━━ ${nom} ━━`);
        const code = o.faire(racine, config, d);
        const bloquant = o.bloquant?.(config) ?? false;
        resultats.push({ nom, etat: code === 0 ? 'ok' : bloquant ? 'ÉCHEC' : 'à lire', bloquant });
      }
    }
  }
  console.log('\n━━ Bilan ━━');
  for (const r of resultats) {
    const signe = r.etat === 'ok' ? '✓' : r.etat === 'ÉCHEC' ? '✗' : '•';
    console.log(`${signe} ${r.nom} : ${r.etat}${r.bloquant ? ' (bloquant)' : ''}`);
  }
  if (!rapide) console.log('\nLes rapports « à lire » ne bloquent rien : ce sont des pistes de ménage.');
  return resultats.some((r) => r.etat === 'ÉCHEC') ? 1 : 0;
}

const SEULS = { taille: INTERNES[0], carte: INTERNES[1], tiret: INTERNES[2] };
let code;
if (commande === 'bilan') code = bilan(options.includes('--rapide'));
else if (commande === 'graphe') {
  const mode = options.includes('--construire') ? 'construire' : options.includes('--pre-push') ? 'pre-push' : options.includes('--apres-commit') ? 'apres-commit' : 'verifier';
  const res = graphe.lancer(racine, config.graphe ?? {}, mode);
  for (const l of res.lignes) console.log(`[vigie graphe] ${l}`);
  code = res.ok ? 0 : 1;
} else if (SEULS[commande]) code = interne(SEULS[commande]).etat === 'ÉCHEC' ? 1 : 0;
else {
  console.error(`Commande inconnue : ${commande}. Commandes : bilan [--rapide], taille [--ecrire], carte, tiret, graphe [--construire|--pre-push|--apres-commit].`);
  code = 2;
}
process.exit(code);
