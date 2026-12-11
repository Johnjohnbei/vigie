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
| Dépendances en retard | non | aucun | npm outdated |
| Rust : failles, licences, sources | non | `rust` | cargo audit, cargo deny (s'ils sont installés) |
| Secrets oubliés dans l'historique | non | aucun | gitleaks, par Docker (s'il tourne) |
| Failles toutes langues, hors ligne | non | aucun | OSV-Scanner, par Docker (s'il tourne) |
| Graphe du code commité, à jour | non dans le bilan ; le crochet pre-push le met à jour | `graphe` | Graphify (version épinglée) |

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
       "liste": "vigie-taille.json",
       "strict": true
     },
     "carte": {
       "docs": ["AGENTS.md"],
       "fichiersRacine": true,
       "notes": { "dossier": "docs/notes", "index": "docs/README.md" }
     },
     "tiret": { "inclure": ["src/", "content/"], "exclure": ["src/vendor/"] },
     "audit": { "niveau": "high", "bloquant": false },
     "rust": ["native/moteur"],
     "graphe": { "nom": "MonSite" }
   }
   ```

3. Les commandes du site (`package.json`) :

   ```json
   "maintenance": "vigie bilan",
   "maintenance:rapide": "vigie bilan --rapide",
   "taille:ecrire": "vigie taille --ecrire"
   ```

4. Au premier branchement : `npx vigie taille --ecrire` liste les fichiers déjà trop longs.
   Avec `"strict": true`, un fichier listé qui rétrécit, ou listé mais disparu, bloque aussi
   jusqu'au recalage : la liste suit la réalité au lieu de garder une marge.

5. Crochet avant envoi (husky, `.husky/pre-push`) : `npx vigie bilan --rapide`, et
   `npx vigie graphe --pre-push` si le site commite son graphe (voir plus bas).

## Commandes

```bash
npx vigie bilan            # tout : contrôles bloquants, puis rapports à lire
npx vigie bilan --rapide   # seulement les contrôles bloquants (quelques secondes)
npx vigie taille --ecrire  # recaler la liste des fichiers trop longs (une décision)
npx vigie carte
npx vigie tiret
```

## Graphe du code (Graphify)

Le graphe (`graphify-out/graph.json` et `GRAPH_REPORT.md`) est **commité** : tout clone et
toute session d'agent le lit sans rien installer. vigie le tient à jour.

- **Périmé** = un fichier de code (`.ts`, `.tsx`, `.py`, `.rs`…) a changé dans un commit
  postérieur au dernier commit de `graphify-out/graph.json`. Décidé par l'historique git, jamais
  par les dates. Les données (`.json`, `.yaml`) et le style ne le rendent pas périmé.
- **Reconstruit à partir du dernier commit**, dans une copie à part (`git worktree`) : un
  fichier pas encore commité n'entre jamais dans le graphe. Commande officielle
  `graphify update . --force`, sans IA, qui retire aussi les fichiers et fonctions supprimés.
- **Une seule version de Graphify** pour toutes les machines (`0.9.129`, constante `VERSION`
  de `lib/controles/graphe.mjs`, réglable par `graphe.version`) : deux versions donnent deux
  graphes, qui feraient des allers-retours entre le PC et le cloud. Avec une autre version, vigie
  avertit et ne reconstruit pas. Installer : `pip install "graphifyy[sql]==0.9.129"` (guillemets
  compris, pour les crochets). L'extra `sql` apporte le module `tree_sitter_sql` : sans lui,
  Graphify saute les fichiers `.sql` sans erreur. Il n'est exigé que si le dépôt suit au moins un
  `.sql` (`git ls-files '*.sql'`) ; absent dans ce cas, vigie avertit et ne reconstruit pas,
  comme pour une autre version.
- **Pas de `manifest.json` commité** : il garde des chemins et des dates propres à la machine.
  Dans `.gitignore` : `graphify-out/*` puis `!graphify-out/graph.json` et
  `!graphify-out/GRAPH_REPORT.md`.
- `graphe.nom` donne le titre du rapport (sinon le nom de `package.json`), identique partout.

Crochets (husky) :

```sh
# .husky/pre-push : périmé → reconstruit, commite le graphe seul, bloque ce push une fois
npx vigie graphe --pre-push || exit 1
# .husky/post-commit : reconstruit en arrière-plan si le commit touche du code (graphe local frais)
npx vigie graphe --apres-commit
```

Sans Graphify (ou avec une autre version), le pre-push avertit et laisse passer.
Seuil : un dépôt de moins d'une centaine de fichiers de code n'a pas besoin de graphe.

```bash
npx vigie graphe                # code 1 si le graphe est périmé
npx vigie graphe --construire   # reconstruit, ne commite rien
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
