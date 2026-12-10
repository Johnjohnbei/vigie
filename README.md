# vigie

Contrôles de santé communs à plusieurs sites, lancés par une seule commande, avec les
mêmes outils partout. Chaque site garde ses réglages (`vigie.config.json`) ; vigie garde
les outils et leurs versions.

**Rien n'est envoyé ailleurs** : vigie lit le disque. Seuls `npm audit`, `npm outdated`,
`cargo audit` et OSV-Scanner téléchargent des listes publiques (versions, failles connues) ;
aucun ne transmet le code du site.

## Ce que vigie contrôle

| Contrôle | Bloquant ? | Réglage | Outil |
|---|---|---|---|
| Plafond de taille (cliquet : un fichier trop long peut rétrécir, jamais grossir) | oui | `taille` | vigie |
| Carte du code (la doc ne cite pas de fichier disparu ; notes et index d'accord) | oui | `carte` | vigie |
| Tiret long « — » dans les textes | oui (ou `"bloquant": false`) | `tiret` | vigie |
| Code mort | non | `knip.json` présent | knip |
| Copier-coller | non | `.jscpd.json` présent | jscpd |
| Failles connues des dépendances livrées | si `audit.bloquant` | `audit` | npm audit |
| Dépendances en retard | non | – | npm outdated |
| Rust : failles, licences, sources | non | `rust` | cargo audit, cargo deny (s'ils sont installés) |
| Secrets oubliés dans l'historique | non | – | gitleaks, par Docker (s'il tourne) |
| Failles toutes langues, hors ligne | non | – | OSV-Scanner, par Docker (s'il tourne) |

Un contrôle sans réglage, ou dont l'outil manque, est **sauté** et le bilan le dit : il
n'échoue jamais pour une raison d'installation.

## Brancher un site

1. Ajouter vigie, épinglée sur une étiquette (`#v0.1.0`) ou un commit (`#<empreinte>`) :

   ```bash
   npm install --save-dev github:Johnjohnbei/vigie#v0.1.0
   ```

   Le dépôt doit être **public** : un hébergeur (Render, Vercel) installe les dépendances
   sans accès aux dépôts privés.

2. Écrire `vigie.config.json` à la racine (tout est facultatif) :

   ```json
   {
     "taille": {
       "plafond": 500,
       "racines": ["src"],
       "exclus": ["src/components/ui/", "*.test.ts"],
       "regles": [{ "motif": "src/pages/**", "plafond": 400 }],
       "liste": "vigie-taille.json"
     },
     "carte": {
       "docs": ["AGENTS.md"],
       "fichiersRacine": true,
       "notes": { "dossier": "docs/notes", "index": "docs/README.md" }
     },
     "tiret": { "inclure": ["src/", "content/"], "exclure": ["src/vendor/"] },
     "audit": { "niveau": "high", "bloquant": false },
     "rust": ["native/moteur"]
   }
   ```

3. Les commandes du site (`package.json`) :

   ```json
   "maintenance": "vigie bilan",
   "maintenance:rapide": "vigie bilan --rapide",
   "taille:ecrire": "vigie taille --ecrire"
   ```

4. Au premier branchement : `npx vigie taille --ecrire` liste les fichiers déjà trop longs.

5. Crochet avant envoi (husky, `.husky/pre-push`) : `npx vigie bilan --rapide`.

## Commandes

```bash
npx vigie bilan            # tout : contrôles bloquants, puis rapports à lire
npx vigie bilan --rapide   # seulement les contrôles bloquants (quelques secondes)
npx vigie taille --ecrire  # recaler la liste des fichiers trop longs (une décision)
npx vigie carte
npx vigie tiret
```

## Mettre vigie à jour

- Dans vigie : changer un outil ou un contrôle, `npm test`, nouvelle étiquette (`v0.2.0`).
  Dependabot propose les nouvelles versions de knip, jscpd et des actions.
- Dans un site : changer l'étiquette dans `package.json` (Dependabot ne suit pas les
  dépendances `github:` : la montée se fait à la main, une ligne).

## Choix et limites

- Une seule source par contrôle : un site ne réécrit pas sa propre version du plafond de
  taille ou de la carte du code ; il règle celle de vigie.
- Les contrôles métier (contenu d'un site, base de données) restent dans le site.
- Docker n'est pas obligatoire : sans lui, gitleaks et OSV-Scanner sont sautés.
- v0.1.0 : les deux contrôles par Docker n'ont pas encore été essayés sur une machine où
  Docker tourne (à vérifier au premier bilan qui les lance).

Licence : MIT.
