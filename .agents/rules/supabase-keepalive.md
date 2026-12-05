# Règle Supabase — Maintien des projets actifs

## Problème
Les projets Supabase gratuits (Free plan) se mettent automatiquement en PAUSE après 7 jours d'inactivité.

## Architecture centralisée — JS-Innov.IA Cockpit
Un seul projet Supabase central pour tous les sites :
- URL: https://rzvvwcwyaddzsaattwqt.supabase.co
- REF: rzvvwcwyaddzsaattwqt
- ANON KEY: (voir variables d'environnement — ne jamais la coller ici)
- SERVICE KEY: (secret — uniquement dans les variables d'environnement serveur, JAMAIS dans le dépôt)

## Schemas par site
- Schema oliviertrevis → oliviertrevis.be
- Schema fashionistart → fashionistartdour.be
- Schema synergiedour → synergiedour.be

## Projets actifs (2/2 Free plan)
1. js-innovia-cockpit : rzvvwcwyaddzsaattwqt.supabase.co ← TOUS LES SITES
2. Agent Agent IA : gfjpryakxzdzwnazlsfz.supabase.co ← AGENT BASE44

## Automation keepalive
Toutes les 3 jours à 08h00 — ping sur les 2 projets actifs.
Si HTTP != 200 → alerter Julien via WhatsApp immédiatement.

## Miss Et Mister Dour (mnfashlakkoonjlkhani)
Ce projet est INACTIF et migré vers js-innovia-cockpit (schema oliviertrevis).
Ne pas réactiver — données migrées.
