import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as graphe from '../lib/controles/graphe.mjs';

function git(d, ...args) {
  const r = spawnSync('git', args, { cwd: d, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

function ecrire(d, chemin, texte) {
  mkdirSync(join(d, chemin, '..'), { recursive: true });
  writeFileSync(join(d, chemin), texte);
}

function depot() {
  const d = mkdtempSync(join(tmpdir(), 'vigie-graphe-'));
  git(d, 'init', '-q');
  git(d, 'config', 'user.email', 'test@example.org');
  git(d, 'config', 'user.name', 'test');
  ecrire(d, 'src/a.ts', 'export const a = 1\n');
  ecrire(d, 'graphify-out/graph.json', '{}');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'départ');
  return d;
}

test('graphe : périmé quand du code change après le dernier commit du graphe, pas pour des données', () => {
  const d = depot();
  assert.deepEqual(graphe.changes(d), []);
  ecrire(d, 'data/x.json', '{"a":1}');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'données');
  assert.equal(graphe.lancer(d, {}, 'verifier').ok, true);
  ecrire(d, 'src/b.tsx', 'export const B = () => null\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'code');
  assert.deepEqual(graphe.changes(d), ['src/b.tsx']);
  assert.equal(graphe.lancer(d, {}, 'verifier').ok, false);
  // Un commit qui touche un autre fichier du dossier ne rend pas le graphe frais.
  ecrire(d, 'graphify-out/GRAPH_REPORT.md', 'x');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'autre fichier du dossier');
  assert.equal(graphe.lancer(d, {}, 'verifier').ok, false);
});

test('graphe : jamais commité, il est périmé', () => {
  const d = mkdtempSync(join(tmpdir(), 'vigie-graphe-'));
  git(d, 'init', '-q');
  git(d, 'config', 'user.email', 'test@example.org');
  git(d, 'config', 'user.name', 'test');
  ecrire(d, 'a.py', 'x = 1\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'départ');
  assert.equal(graphe.changes(d), null);
  assert.equal(graphe.lancer(d, {}, 'verifier').ok, false);
});

test('graphe : sans Graphify ou avec une autre version, le pre-push avertit sans bloquer ni commiter', () => {
  const d = depot();
  ecrire(d, 'src/b.ts', 'export const b = 2\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'code');
  const avant = git(d, 'rev-parse', 'HEAD');
  const ancien = process.env.GRAPHIFY_PYTHON;
  process.env.GRAPHIFY_PYTHON = 'python-introuvable-vigie';
  try {
    const res = graphe.lancer(d, {}, 'pre-push');
    assert.equal(res.ok, true);
    assert.match(res.lignes.join('\n'), /pip install "graphifyy\[sql\]==/);
  } finally {
    if (ancien === undefined) delete process.env.GRAPHIFY_PYTHON;
    else process.env.GRAPHIFY_PYTHON = ancien;
  }
  const res = graphe.lancer(d, { version: '0.0.0-autre' }, 'pre-push');
  assert.equal(res.ok, true);
  assert.equal(git(d, 'rev-parse', 'HEAD'), avant);
});

test('graphe : module SQL exigé seulement si le dépôt suit un .sql', () => {
  const sansSql = { py: 'python', version: graphe.VERSION, sql: false };
  const avecSql = { ...sansSql, sql: true };
  const d = depot();
  // Pas de .sql suivi : une machine sans le module reconstruit.
  assert.equal(graphe.suitSql(d), false);
  assert.equal(graphe.refus(d, sansSql), null);
  // Un .sql pas encore suivi ne compte pas.
  ecrire(d, 'supabase/migrations/001_init.sql', 'create table t (id int);\n');
  assert.equal(graphe.refus(d, sansSql), null);
  // Suivi : module absent = refus, avec la commande d'installation ; module présent = accord.
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'sql');
  assert.equal(graphe.suitSql(d), true);
  const non = graphe.refus(d, sansSql);
  assert.match(non, /tree_sitter_sql/);
  assert.match(non, /pip install "graphifyy\[sql\]==0\.9\.129"/);
  assert.equal(graphe.refus(d, avecSql), null);
  // Les autres refus passent avant : absent, puis mauvaise version.
  assert.match(graphe.refus(d, null), /n'est pas installé/);
  assert.match(graphe.refus(d, { ...avecSql, version: '0.0.0' }), /0\.0\.0 installé/);
});

test('graphe : après un commit sans code, rien ne se lance', () => {
  const d = depot();
  ecrire(d, 'README.md', 'x\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'doc');
  assert.deepEqual(graphe.lancer(d, {}, 'apres-commit').lignes, []);
});

// Avec la version épinglée de Graphify installée : reconstruction réelle, commit du graphe seul,
// fichiers et fonctions supprimés retirés. Sauté sinon.
const g = graphe.graphify();
test('graphe : pre-push reconstruit, commite le graphe seul, puis le dit à jour', { skip: g?.version !== graphe.VERSION && `Graphify ${graphe.VERSION} absent` }, () => {
  const d = depot();
  ecrire(d, 'src/b.ts', "import { a } from './a'\nexport function b() { return a }\nexport function vieille() { return 0 }\n");
  ecrire(d, 'src/c.ts', 'export const c = 3\n');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'code');
  ecrire(d, 'src/brouillon.ts', 'export const pasCommite = 1\n');
  const res = graphe.lancer(d, {}, 'pre-push');
  assert.equal(res.ok, false, res.lignes.join('\n'));
  assert.deepEqual(git(d, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), graphe.COMMITES.slice().sort());
  assert.equal(graphe.lancer(d, {}, 'verifier').ok, true);
  assert.doesNotMatch(git(d, 'show', 'HEAD:graphify-out/graph.json'), /brouillon|pasCommite/);
  assert.equal(git(d, 'worktree', 'list').split('\n').length, 1);
  // Suppression d'un fichier et d'une fonction : le graphe suivant ne les garde pas.
  git(d, 'rm', '-q', 'src/c.ts');
  ecrire(d, 'src/b.ts', "import { a } from './a'\nexport function b() { return a }\n");
  git(d, 'commit', '-qam', 'ménage');
  assert.equal(graphe.lancer(d, {}, 'pre-push').ok, false);
  const json = git(d, 'show', 'HEAD:graphify-out/graph.json');
  assert.doesNotMatch(json, /vieille|src\/c\.ts/);
  assert.match(json, /src\/b\.ts/);
});

test('graphe : un nom de graphe qui remonte (graphe.nom ou nom de package.json) ne sort pas de la copie et ne supprime rien', () => {
  const bac = mkdtempSync(join(tmpdir(), 'vigie-bac-'));
  const victime = join(bac, 'victime');
  ecrire(victime, 'garde.txt', 'ne pas supprimer');
  const d = depot();
  const ancien = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  const tmp = join(bac, 'tmp');
  mkdirSync(tmp);
  Object.assign(process.env, { TEMP: tmp, TMP: tmp, TMPDIR: tmp });
  try {
    graphe.construire(d, { nom: '../../victime/sous', silencieux: true }, { silencieux: true });
  } finally {
    for (const [k, v] of Object.entries(ancien)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
  assert.equal(existsSync(join(victime, 'garde.txt')), true, 'le dossier hors de la copie a été supprimé');
});
