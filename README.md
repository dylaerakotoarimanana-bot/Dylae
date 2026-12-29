# UNETIME — étape 1 (version web)

## Lancer
Installer Node.js 22.13 ou plus récent, puis dans ce dossier :

    npm start

Ouvrir http://localhost:3000. Aucun `npm install` n'est nécessaire. Tests : `npm test`.

## Ce qui fonctionne
Comptes (double authentification, code de secours, désactivation, suppression, export), profils publics ou privés
avec photo, couverture et lien, amis et abonnements, blocage et signalement, messages avec photos, réponses et
suppression, groupes avec discussion, publications (jusqu'à 4 photos, lieu, hashtags, mentions, partage,
enregistrement), stories de 24 h avec vues et réponses, recherche, tendances, notifications dans l'application,
administration (suspension, badge, signalements), mode sombre.

## Administrateur
Créer un compte, puis lancer le serveur avec la variable ADMIN égale à son identifiant :
Linux/macOS : `ADMIN=monpseudo npm start` · Windows PowerShell : `$env:ADMIN="monpseudo"; npm start`

## Pas encore fait
Vidéos et Reels, messages vocaux, fichiers, appels, lives, notifications push, événements et sondages,
vérification par e-mail ou SMS, connexion Google/Apple, paiements et monétisation, détection automatique
de contenus, langues autres que le français, application iOS.

## Écarts avec le cahier des charges
Node sans NestJS, SQLite au lieu de PostgreSQL/Redis, SSE au lieu de WebSocket, web au lieu de React Native/Next.js.

## Avant toute mise en ligne
HTTPS (variable SECURE_COOKIE=1), vérification des comptes, limitation de requêtes persistante,
sauvegardes, modération, politique de confidentialité (RGPD) et audit de sécurité.
