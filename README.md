# UNETIME — étape 1 (version web)

## Lancer
Installer Node.js 22.13 ou plus récent, puis dans ce dossier :

    npm start

Ouvrir http://localhost:3000. Aucun `npm install` n'est nécessaire. Tests : `npm test`.

## Ce qui fonctionne
Inscription (e-mail ou téléphone, non vérifiés), connexion, sessions et déconnexion de tous les appareils,
changement de mot de passe, recherche, demandes d'amitié, messages texte en temps réel (SSE),
publications texte et photo entre amis avec « j'aime », commentaires et modification, stories de 24 h,
blocage, export des données, suppression et désactivation du compte, double authentification,
réinitialisation du mot de passe par code de secours, profil, mode sombre.

## Pas encore fait
Vérification par e-mail ou SMS, connexion Google/Apple, vidéos, fichiers, photos dans les messages, groupes, appels,
chiffrement de bout en bout, notifications push, Wallet, mini-apps, administration, autres langues,
application iOS.

## APK Android
Voir `android/LISEZMOI.md`. L'APK est une coquille qui affiche le serveur : il faut que celui-ci tourne.

## Écarts avec le cahier des charges
Node sans NestJS, SQLite au lieu de PostgreSQL/Redis, SSE au lieu de WebSocket, web au lieu de React Native/Next.js.

## Avant toute mise en ligne
HTTPS (variable SECURE_COOKIE=1), vérification des comptes, limitation de requêtes persistante,
sauvegardes, modération, politique de confidentialité (RGPD) et audit de sécurité.
