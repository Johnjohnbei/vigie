// Graphe du code (Graphify) commité dans graphify-out/ et tenu à jour.
//
// Règle : le graphe est commité pour que tout clone (et toute session d'agent) le lise sans
// rien installer. Il est périmé quand un fichier de code a changé dans un commit postérieur au
// dernier commit de graphify-out/graph.json : décidé par l'historique git, jamais par les dates
// des fichiers. On ne commite que graph.json et GRAPH_REPORT.md : manifest.json garde des
// chemins et des dates propres à la machine (bruit à chaque reconstruction).
//
// Une seule version de Graphify pour toutes les machines (VERSION, réglable par
// graphe.version) : deux versions produisent deux graphes différents, et le graphe ferait
// des allers-retours entre le PC et le cloud. Avec une autre version, on avertit et on ne
// reconstruit pas.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const WIN = process.platform === 'win32';
export const VERSION = '0.9.129';
export const DOSSIER = 'graphify-out';
export const COMMITES = [`${DOSSIER}/graph.json`, `${DOSSIER}/GRAPH_REPORT.md`];
// Ce qui rend le graphe périmé : le code. Pas les données (.json, .yaml) ni le style, que
// Graphify lit aussi mais qui changent souvent sans rien changer à la structure du code.
export const EXTENSIONS = [
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro',
  'py', 'rs', 'go', 'swift', 'kt', 'java', 'rb', 'php', 'cs', 'c', 'cpp', 'h', 'sql', 'sh', 'ps1',
];

function git(racine, args) {
  const r = spawnSync('git', args, { cwd: racine, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Fichiers de code changés depuis le dernier commit du graphe ; null si le graphe n'a jamais été commité. */
export function changes(racine, c = {}) {
  // Le dernier commit de graph.json lui-même : retirer un autre fichier du dossier (manifest.json)
  // ne rafraîchit rien.
  const dernier = git(racine, ['log', '-1', '--format=%H', '--', COMMITES[0]]);
  if (!dernier) return null;
  const motifs = (c.extensions ?? EXTENSIONS).map((e) => `*.${e}`);
  const exclus = [DOSSIER, ...(c.exclus ?? [])].map((d) => `:!${d}`);
  const sortie = git(racine, ['diff', '--name-only', dernier, 'HEAD', '--', ...motifs, ...exclus]);
  return sortie ? sortie.split('\n') : [];
}

/** Le Python qui a Graphify, et sa version ; null si introuvable. */
export function graphify() {
  const candidats = process.env.GRAPHIFY_PYTHON ? [process.env.GRAPHIFY_PYTHON] : WIN ? ['py', 'python', 'python3'] : ['python3', 'python'];
  // Sans shell, même sous Windows (py.exe, python.exe) : avec shell, Node colle les arguments sans
  // guillemets et cmd coupe le code passé à -c, d'où « Graphify n'est pas installé » à tort.
  for (const py of candidats) {
    const r = spawnSync(py, ['-c', "import importlib.metadata as m; print(m.version('graphifyy'))"], { encoding: 'utf8' });
    if (r.status === 0) return { py, version: r.stdout.trim() };
  }
  return null;
}

function nomPaquet(racine) {
  try {
    return JSON.parse(readFileSync(join(racine, 'package.json'), 'utf8')).name?.replace(/^@.*\//, '') || null;
  } catch {
    return null;
  }
}

const installer = (v) => `pip install graphifyy==${v}`;

/**
 * Reconstruit graph.json et GRAPH_REPORT.md (sans IA, par l'analyse du code) à partir du dernier
 * commit, dans une copie à part (git worktree) : un fichier pas encore commité n'entre jamais
 * dans le graphe. Renvoie un message d'erreur ou null.
 */
export function construire(racine, c = {}, { silencieux = false } = {}) {
  const voulue = c.version ?? VERSION;
  const g = graphify();
  if (!g) return `Graphify n'est pas installé (${installer(voulue)}) : graphe non reconstruit.`;
  if (g.version !== voulue)
    return `Graphify ${g.version} installé, ${voulue} attendu (${installer(voulue)}) : graphe non reconstruit, pour ne pas le faire changer d'une machine à l'autre.`;
  // Le nom du dossier donne le titre de GRAPH_REPORT.md : il doit être le même sur toutes les
  // machines (le clone local peut s'appeler Coeurdar ici, coeurdar ailleurs). graphe.nom, sinon
  // le nom de package.json, sinon celui du dossier.
  const nom = c.nom ?? nomPaquet(racine) ?? basename(racine);
  const copie = join(mkdtempSync(join(tmpdir(), 'vigie-graphe-')), nom);
  if (git(racine, ['worktree', 'add', '--detach', '-q', copie, 'HEAD']) === null) return 'Copie du dernier commit impossible (git worktree).';
  try {
    // --force : la reconstruction complète retire les fichiers et les fonctions supprimés ; sans
    // lui, Graphify refuse d'écrire un graphe qui a moins de nœuds que le précédent.
    const r = spawnSync(g.py, ['-m', 'graphify', 'update', '.', '--force'], {
      cwd: copie,
      stdio: silencieux ? 'ignore' : ['ignore', 'inherit', 'inherit'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    if (r.status !== 0) return 'La reconstruction du graphe a échoué.';
    mkdirSync(join(racine, DOSSIER), { recursive: true });
    for (const f of COMMITES) copyFileSync(join(copie, f), join(racine, f));
    return null;
  } finally {
    git(racine, ['worktree', 'remove', '--force', copie]);
    rmSync(join(copie, '..'), { recursive: true, force: true });
  }
}

function resume(liste) {
  return `${liste.length} fichier(s) de code changé(s) depuis le dernier graphe, dont ${liste[0]}`;
}

/**
 * Modes :
 *   verifier       code 1 si le graphe est périmé (ne change rien)
 *   construire     reconstruit graphify-out/ (ne commite rien)
 *   pre-push       s'il est périmé : reconstruit, commite graph.json et GRAPH_REPORT.md seuls, puis
 *                  bloque ce push une fois (git ne peut pas ajouter un commit à un push en cours) ;
 *                  sans Graphify (ou une autre version) : avertit, ne bloque pas
 *   apres-commit   si le dernier commit touche du code : reconstruit en arrière-plan, sans
 *                  attendre ni commiter (le graphe local reste frais entre deux envois)
 */
export function lancer(racine, c = {}, mode = 'verifier') {
  const lignes = [];
  if (mode === 'construire') {
    const err = construire(racine, c);
    if (err) lignes.push(err);
    return { ok: !err, lignes };
  }
  if (mode === 'apres-commit') {
    if (!existsSync(join(racine, DOSSIER, 'graph.json'))) return { ok: true, lignes };
    const touche = git(racine, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']) ?? '';
    const ext = new Set(c.extensions ?? EXTENSIONS);
    if (!touche.split('\n').some((f) => ext.has(f.split('.').pop()))) return { ok: true, lignes };
    const enfant = spawn(process.execPath, [process.argv[1], 'graphe', '--construire'], { cwd: racine, detached: true, stdio: 'ignore' });
    enfant.unref();
    lignes.push('Graphe en reconstruction en arrière-plan.');
    return { ok: true, lignes };
  }
  const liste = changes(racine, c);
  if (liste && liste.length === 0) {
    lignes.push('Graphe à jour.');
    return { ok: true, lignes };
  }
  const pourquoi = liste ? resume(liste) : 'graphe jamais commité';
  if (mode === 'verifier') {
    lignes.push(`Graphe périmé : ${pourquoi}.`);
    return { ok: false, lignes };
  }
  // pre-push
  const err = construire(racine, c);
  if (err) {
    lignes.push(`Attention, ${pourquoi}. ${err} Le push continue avec un graphe périmé.`);
    return { ok: true, lignes };
  }
  spawnSync('git', ['add', '--', ...COMMITES], { cwd: racine });
  if (spawnSync('git', ['diff', '--cached', '--quiet', '--', ...COMMITES], { cwd: racine }).status === 0) {
    lignes.push('Graphe reconstruit, identique au graphe commité.');
    return { ok: true, lignes };
  }
  const n = liste ? liste.length : 'tous les';
  const message = `chore(graphify): graphe mis à jour (${n} fichier(s) de code changé(s) depuis le précédent)`;
  const r = spawnSync('git', ['commit', '-q', '--no-verify', '-m', message, '--', ...COMMITES], { cwd: racine });
  if (r.status !== 0) {
    lignes.push('Le commit du graphe a échoué : le push continue avec un graphe périmé.');
    return { ok: true, lignes };
  }
  lignes.push('Le graphe était périmé : il est reconstruit et commité (graph.json, GRAPH_REPORT.md). Relance git push.');
  return { ok: false, lignes };
}

/** Pour le bilan : rapport « à lire » si le graphe est périmé. */
export const controler = (racine, c) => lancer(racine, c, 'verifier');
