# XKT Viewer avec Next.js et xeokit

Projet Next.js prêt à visualiser des fichiers `.xkt` dans le navigateur avec `@xeokit/xeokit-sdk`.

Fonctionnalités incluses :

- chargement local par sélection de fichier ou glisser-déposer
- assemblage local de plusieurs fichiers `.xkt` lorsqu'ils composent un seul projet
- chargement distant par URL `.xkt` ou manifest `.json`
- recentrage caméra et vidage de la scène
- interface App Router client-only pour éviter les problèmes SSR avec WebGL

## Lancer le projet

```bash
npm install
npm run dev
```

Puis ouvrir `http://localhost:3000`.

## Vérification

```bash
npm run lint
npm run build
```

## Notes techniques

- Le viewer xeokit est rendu uniquement côté client à travers un composant `use client` avec un shell statique avant montage pour éviter les erreurs d’hydratation.
- Les fichiers locaux `.xkt` sont lus en `ArrayBuffer` puis injectés dans `XKTLoaderPlugin` via l’option `xkt`.
- Quand plusieurs `.xkt` locaux sont sélectionnés en une fois, l'application construit un manifest xeokit en mémoire pour les charger comme un seul projet.
- Les URLs distantes qui se terminent par `.json` sont traitées comme des manifests XKT.

## Attention licence

Le package `@xeokit/xeokit-sdk` installé dans ce projet est publié sous licence `AGPL-3.0`. Vérifie que cette licence est compatible avec l’usage prévu.
