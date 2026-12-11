// Rapports d'outils existants. Jamais bloquants, sauf l'audit npm si le site le demande.
// Rien n'est envoyé ailleurs : knip et jscpd lisent le disque ; npm audit / outdated et
// cargo audit lisent les registres publics (versions, base des failles) ; gitleaks lit le
// dépôt ; osv-scanner télécharge sa base puis travaille hors ligne (--offline).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sous } from '../fichiers.mjs';

const WIN = process.platform === 'win32';
// Versions épinglées des images : un changement passe par une nouvelle version de vigie.
export const IMAGES = {
  gitleaks: 'zricethezav/gitleaks:v8.30.1',
  osv: 'ghcr.io/google/osv-scanner:v2.7.1',
};

// Sous Windows, npm et npx sont des scripts .cmd : seuls eux passent par un shell. Les autres
// (docker, cargo) sont de vrais exécutables, lancés sans shell : rien de ce qui vient de la
// config du dépôt n'est jamais interprété par cmd.
const shell = (cmd) => WIN && (cmd === 'npm' || cmd === 'npx');
const NIVEAUX = ['info', 'low', 'moderate', 'high', 'critical'];
export function niveauAudit(c) {
  const n = c.audit?.niveau ?? 'high';
  if (!NIVEAUX.includes(n)) throw new Error(`audit.niveau invalide : ${n} (${NIVEAUX.join(', ')})`);
  return n;
}

export function lancer(cmd, args, { cwd } = {}) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: shell(cmd) });
  return r.error ? null : r.status;
}

function present(cmd, args) {
  return spawnSync(cmd, args, { stdio: 'ignore', shell: shell(cmd) }).status === 0;
}

const dockerPret = () => present('docker', ['info']);

/** Chaque entrée : { nom, quand(racine, config) → raison de sauter ou null, faire(racine, config) → code de sortie }. */
export const OUTILS = [
  {
    nom: 'Code mort (knip)',
    quand: (r) => (['knip.json', 'knip.jsonc', '.knip.json'].some((f) => existsSync(join(r, f))) ? null : 'pas de knip.json'),
    faire: (r) => lancer('npx', ['knip', '--reporter', 'compact', '--no-exit-code'], { cwd: r }),
  },
  {
    nom: 'Copier-coller (jscpd)',
    quand: (r) => (existsSync(join(r, '.jscpd.json')) ? null : 'pas de .jscpd.json'),
    faire: (r) => lancer('npx', ['jscpd'], { cwd: r }),
  },
  {
    nom: 'Failles connues (npm audit)',
    quand: (r) => (existsSync(join(r, 'package-lock.json')) ? null : 'pas de package-lock.json'),
    faire: (r, c) => lancer('npm', ['audit', '--omit=dev', `--audit-level=${niveauAudit(c)}`], { cwd: r }),
    bloquant: (c) => c.audit?.bloquant === true,
  },
  {
    nom: 'Dépendances en retard (npm outdated)',
    quand: (r) => (existsSync(join(r, 'package.json')) ? null : 'pas de package.json'),
    faire: (r) => (lancer('npm', ['outdated'], { cwd: r }) === null ? null : 0),
  },
  {
    nom: 'Rust : failles (cargo audit)',
    pourChaque: (c) => c.rust ?? [],
    quand: (r, c, d) => (!existsSync(join(sous(r, d), 'Cargo.toml')) ? `pas de ${d}` : present('cargo', ['audit', '--version']) ? null : 'non installé (cargo install --locked cargo-audit)'),
    faire: (r, c, d) => lancer('cargo', ['audit'], { cwd: sous(r, d) }),
  },
  {
    nom: 'Rust : licences et sources (cargo deny)',
    pourChaque: (c) => c.rust ?? [],
    quand: (r, c, d) => (!existsSync(join(sous(r, d), 'Cargo.toml')) ? `pas de ${d}` : present('cargo', ['deny', '--version']) ? null : 'non installé (cargo install --locked cargo-deny)'),
    faire: (r, c, d) => lancer('cargo', ['deny', 'check'], { cwd: sous(r, d) }),
  },
  {
    nom: 'Secrets oubliés (gitleaks, par Docker)',
    quand: () => (dockerPret() ? null : 'Docker absent ou arrêté'),
    faire: (r) => lancer('docker', ['run', '--rm', '-v', `${r}:/depot:ro`, IMAGES.gitleaks, 'git', '/depot', '--no-banner', '--redact']),
  },
  {
    nom: 'Failles toutes langues (OSV-Scanner hors ligne, par Docker)',
    quand: () => (dockerPret() ? null : 'Docker absent ou arrêté'),
    faire: (r) =>
      lancer('docker', ['run', '--rm', '-v', `${r}:/depot:ro`, IMAGES.osv, 'scan', 'source', '--recursive', '/depot', '--offline', '--download-offline-databases']),
  },
];
