import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as carte from '../lib/controles/carte.mjs';
import * as taille from '../lib/controles/taille.mjs';
import * as tiret from '../lib/controles/tiret.mjs';
import { correspond } from '../lib/fichiers.mjs';

function depot(fichiers) {
  const d = mkdtempSync(join(tmpdir(), 'vigie-'));
  for (const [chemin, texte] of Object.entries(fichiers)) {
    mkdirSync(join(d, chemin, '..'), { recursive: true });
    writeFileSync(join(d, chemin), texte);
  }
  return d;
}
const lignes = (n) => 'x\n'.repeat(n);

test('motifs', () => {
  assert.ok(correspond('src/components/ui/a.tsx', 'src/components/ui/'));
  assert.ok(correspond('src/a.test.ts', '*.test.ts'));
  assert.ok(correspond('src/pages/x/y.tsx', 'src/pages/**'));
  assert.ok(!correspond('src/a.ts', '*.test.ts'));
});

test('taille : un nouveau fichier trop long bloque, un fichier listé peut rétrécir, pas grossir', () => {
  const d = depot({ 'src/a.ts': lignes(12), 'src/b.ts': lignes(5), 'src/b.test.ts': lignes(50) });
  const config = { plafond: 10, liste: 'liste.json' };
  assert.equal(taille.controler(d, config).ok, false);
  taille.controler(d, config, { ecrire: true });
  assert.equal(taille.controler(d, config).ok, true);
  writeFileSync(join(d, 'src/a.ts'), lignes(13));
  assert.equal(taille.controler(d, config).ok, false);
  writeFileSync(join(d, 'src/a.ts'), lignes(11));
  const res = taille.controler(d, config);
  assert.equal(res.ok, true);
  assert.match(res.lignes.join('\n'), /était 12/);
});

test('taille stricte : un fichier listé qui rétrécit ou disparaît bloque jusqu’au recalage', () => {
  const d = depot({ 'src/a.ts': lignes(12), 'src/b.ts': lignes(14) });
  const config = { plafond: 10, liste: 'liste.json', strict: true };
  taille.controler(d, config, { ecrire: true });
  assert.equal(taille.controler(d, config).ok, true);
  writeFileSync(join(d, 'src/a.ts'), lignes(11));
  const res = taille.controler(d, config);
  assert.equal(res.ok, false);
  assert.match(res.lignes.join('\n'), /src\/a.ts : 11 lignes, la liste en garde 12/);
  writeFileSync(join(d, 'liste.json'), JSON.stringify({ 'src/a.ts': 11, 'src/b.ts': 14, 'src/c.ts': 20 }));
  assert.match(taille.controler(d, config).lignes.join('\n'), /src\/c.ts : listé mais absent ou exclu/);
  taille.controler(d, config, { ecrire: true });
  assert.equal(taille.controler(d, config).ok, true);
});

test('taille : plafond par règle', () => {
  const d = depot({ 'src/pages/p.tsx': lignes(8), 'src/u.ts': lignes(8) });
  const res = taille.controler(d, { plafond: 10, regles: [{ motif: 'src/pages/**', plafond: 5 }], liste: 'l.json' });
  assert.equal(res.ok, false);
  assert.match(res.lignes[0], /src\/pages\/p.tsx : 8 lignes \(plafond 5\)/);
});

test('carte : chemin cité disparu, chemin court d’un sous-projet, motifs ignorés', () => {
  const d = depot({
    'AGENTS.md': [
      '| `src/a.ts` | `src/disparu.ts` | `src/i18n/<zone>.ts` | `dist/x.js` |',
      '| `native/moteur/` | `ffi/` puis `include/voix.h`, `src/lib.rs` |',
      '`render.yaml`',
    ].join('\n'),
    'src/a.ts': '',
    'native/moteur/ffi/include/voix.h': '',
    'native/moteur/src/lib.rs': '',
  });
  const res = carte.controler(d, { sousProjets: ['native/'], fichiersRacine: true });
  assert.doesNotMatch(carte.controler(d, { sousProjets: ['native/'] }).lignes.join('\n'), /render.yaml/);
  assert.equal(res.ok, false);
  const texte = res.lignes.join('\n');
  assert.match(texte, /src\/disparu.ts/);
  assert.match(texte, /render.yaml/);
  assert.doesNotMatch(texte, /voix.h|lib.rs|zone|dist/);
});

test('carte : notes et index', () => {
  const d = depot({
    'AGENTS.md': '',
    'docs/notes/a.md': '',
    'docs/notes/b.md': '',
    'docs/README.md': '- notes :\n  - `a.md` : une note\n  - `c.md` : disparue\n',
  });
  const res = carte.controler(d, { notes: { dossier: 'docs/notes', index: 'docs/README.md' } });
  const texte = res.lignes.join('\n');
  assert.match(texte, /b.md absente/);
  assert.match(texte, /c.md, qui n'existe pas/);
});

test('tiret long', () => {
  const d = depot({ 'src/a.tsx': 'ok\nun — deux\ncitation — vigie-tiret-ok\n', 'src/b.ts': 'rien\n' });
  const res = tiret.controler(d, { inclure: ['src/'] });
  assert.equal(res.ok, false);
  assert.deepEqual(res.lignes, ['✗ tiret long « — » : src/a.tsx:2']);
});

test('config non fiable : niveau d\'audit hors liste et chemins hors du dépôt refusés', async () => {
  const { niveauAudit } = await import('../lib/controles/outils.mjs');
  const { sous } = await import('../lib/fichiers.mjs');
  assert.equal(niveauAudit({}), 'high');
  assert.equal(niveauAudit({ audit: { niveau: 'critical' } }), 'critical');
  assert.throws(() => niveauAudit({ audit: { niveau: 'high & echo x' } }), /invalide/);
  assert.throws(() => sous('/depot', '../../etc/passwd'), /hors du dépôt/);
  assert.throws(() => sous('/depot', '/etc/passwd'), /hors du dépôt/);
  assert.match(sous('/depot', 'rust/app'), /rust[\\/]app$/);
});
