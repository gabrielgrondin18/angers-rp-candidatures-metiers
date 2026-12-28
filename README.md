# Bot candidatures métiers — Angers RP [WL]

Panneau publié dans le salon **recrutement métiers** (le bot cherche un salon au nom proche, ex. `recrutement-metiers`, et le crée s'il n'existe pas).

## Ce que fait le bot
- **Gabriel seul** gère la configuration : ajouter un métier (nom + nombre de places), Ouvrir/Fermer les candidatures, régler les Places, choisir les **Rôles** qui peuvent donner les réponses, voir les Stats. Vérification par `OWNER_ID` (identifiant Discord de Gabriel) ou propriétaire du serveur — un rôle staff/admin ne suffit pas.
- Chaque métier a son message dans le salon recrutement métiers : état 🟢 ouvert / 🔴 fermé, places restantes, rôles autorisés, bouton **📝 Postuler** (actif seulement si ouvert et places > 0).
- **Postuler** ouvre 2 formulaires (limite Discord : 5 champs) : 1) nom, prénom, âge RP, pseudo Roblox, pseudo Discord ; 2) nom et prénom RP, motivations, défauts, qualités.
- À l'envoi : **ticket privé** visible par le candidat, Gabriel et les rôles autorisés du métier, avec récapitulatif complet.
- Dans le ticket : **✅ Accepter** (places −1, panneau mis à jour, fermeture auto à 0 place), **❌ Refuser** avec motif, **🔒 Fermer le ticket**. Seuls les rôles autorisés du métier (et Gabriel/admins) peuvent répondre.
- Statistiques (reçues/acceptées/refusées/fermées/places) à la fermeture d'un recrutement et via le bouton 📊 Stats.

## Commandes (Gabriel uniquement)
- `/panneau-metiers` : publier/rafraîchir le panneau.
- `/metier-ajouter nom places` : ajouter un métier.
- `/metier-roles metier role1…role5` : choisir les rôles qui donnent les réponses (ex. Police pour la Police, Centre Hospitalier pour le SAMU).

## Variables d'environnement (Render)
- `DISCORD_TOKEN` : token du bot (à coller par Gabriel, jamais dans le code).
- `CLIENT_ID` : Application ID Discord. `GUILD_ID` : ID du serveur Angers RP [WL].
- `OWNER_ID` : identifiant Discord de Gabriel.
- Optionnel : `PANEL_CHANNEL_ID` (salon recrutement métiers), `TICKET_CATEGORY_ID`, `LOG_CHANNEL_ID`.

## Permissions du bot (minimales, jamais Administrateur)
Voir les salons, Envoyer des messages, Intégrer des liens, Gérer les salons (créer/fermer les tickets et le salon recrutement métiers si besoin), Gérer les messages, Lire l'historique.

## Hébergement
Render, plan **Free**, service web Node : build `npm install`, start `npm start` (voir `render.yaml`).
Note : sur le plan Free, le disque est éphémère — après un redéploiement, re-créer les métiers depuis le panneau (les tickets Discord, eux, restent).
