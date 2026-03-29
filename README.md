# XKT Viewer avec Next.js et xeokit

Projet Next.js prêt à visualiser des fichiers `.xkt` dans le navigateur avec `@xeokit/xeokit-sdk`.

Fonctionnalités incluses :

- chargement local par sélection de fichier ou glisser-déposer
- création automatique d'un projet persistant pour chaque import local
- assemblage local de plusieurs fichiers `.xkt` lorsqu'ils composent un seul projet
- persistance PostgreSQL des objets indexés par projet
- stockage des binaires `.xkt` sur volume local
- réouverture de projets importés depuis l'interface
- filtrage backend par objet, niveau, type IFC et propriété métier
- chargement distant par URL `.xkt` ou manifest `.json`
- recentrage caméra et vidage de la scène
- interface App Router client-only pour éviter les problèmes SSR avec WebGL

## Lancer le projet

```bash
npm install
npm run docker:up
npm run db:generate
npm run db:push
npm run dev
```

Puis ouvrir `http://localhost:3000`.

Le PostgreSQL local est exposé sur `localhost:5433` par `docker-compose.yml` pour éviter les collisions avec une autre instance éventuelle sur `5432`.

## Vérification

```bash
npm run lint
npm run build
```

## Notes techniques

- Le viewer xeokit est rendu uniquement côté client à travers un composant `use client` avec un shell statique avant montage pour éviter les erreurs d’hydratation.
- Les fichiers locaux `.xkt` sont lus en `ArrayBuffer` puis injectés dans `XKTLoaderPlugin` via l’option `xkt`.
- Quand plusieurs `.xkt` locaux sont sélectionnés en une fois, l'application construit un manifest xeokit en mémoire pour les charger comme un seul projet.
- Après chargement d'un projet local, l'application crée un projet backend puis indexe les `metaObjects` xeokit dans PostgreSQL.
- Les binaires `.xkt` sont servis ensuite par les Route Handlers Next.js, ce qui permet de recharger une maquette persistée sans repasser par l'upload initial.
- Les URLs distantes qui se terminent par `.json` sont traitées comme des manifests XKT.

## Variables d'environnement

Le projet utilise les variables suivantes :

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/xkt_viewer?schema=public"
XKT_STORAGE_ROOT="storage/xkt-projects"
```

Des exemples sont fournis dans `.env.example`, et une configuration locale par défaut est présente dans `.env` et `.env.local`.

## Backend ajouté

Routes App Router exposées :

- `GET /api/projects` : liste les projets persistés
- `POST /api/projects` : crée un projet à partir d'un upload `.xkt`
- `GET /api/projects/[projectId]` : récupère le détail d'un projet
- `DELETE /api/projects/[projectId]` : supprime un projet et ses fichiers
- `POST /api/projects/[projectId]/index` : persiste l'index des objets du viewer
- `GET /api/projects/[projectId]/facets` : retourne niveaux et types disponibles
- `GET /api/projects/[projectId]/objects` : applique les filtres backend
- `GET /api/projects/[projectId]/files/[fileId]` : sert un binaire `.xkt`

## Modèle de données

- `Project` : une maquette métier persistée
- `ProjectFile` : un fichier `.xkt` appartenant à une maquette
- `ImportJob` : suivi de l'état d'indexation
- `ProjectObject` : objet indexé pour le filtrage

L'index objet conserve `objectId`, parent, type IFC, storey, et un JSON de propriétés, plus un index texte simplifié pour les requêtes de filtre.

## Attention licence

Le package `@xeokit/xeokit-sdk` installé dans ce projet est publié sous licence `AGPL-3.0`. Vérifie que cette licence est compatible avec l’usage prévu.
