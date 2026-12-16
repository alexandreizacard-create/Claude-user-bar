# usage-bar

Une ligne discrète au-dessus du champ de saisie de Claude Code, mise à jour en temps réel :

    Contexte 42k/200k (21%)  ·  5h : 77% restant ↻2h10  ·  7j : 92% restant ↻96h00
    ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ (fine barre : la fenêtre la plus entamée)

- **Contexte** : tokens de la conversation en cours / taille de la fenêtre du modèle.
- **5h / 7j** : part restante de tes limites d'abonnement (communes à Claude Code et claude.ai), avec le temps avant remise à zéro.
- Hors abonnement (clé API), affiche à la place le coût estimé de la session en $.
- La barre passe à l'orange à 70 % et au rouge à 90 %.

## Installation

Dans une session Claude Code (terminal, app de bureau ou session cloud depuis l'iPad), tape :

```
/plugin install usage-bar --marketplace alexandreizacard-create/Claude-user-bar
```

puis `y` pour ajouter le marketplace et choisis la portée « user ».

Depuis un shell :

```
claude plugin install usage-bar --marketplace alexandreizacard-create/Claude-user-bar
```

### Automatique dans chaque session cloud (iPad)

Ajoute cette ligne au script de configuration (setup script) de ton environnement cloud :

```
claude plugin install usage-bar --marketplace alexandreizacard-create/Claude-user-bar
```

## Mise à jour

Depuis un shell :

```
claude plugin marketplace update claude-usage-bar
claude plugin update usage-bar@claude-usage-bar
```

puis redémarre Claude Code pour charger la nouvelle version.

Dans une session Claude Code, `/plugin` ouvre le gestionnaire de plugins, d'où tu peux aussi mettre à jour.

Pour les mainteneurs : `update` ne récupère une nouvelle version que si le champ `version` de `.claude-plugin/plugin.json` a changé. Augmente-le à chaque publication.

Limite : la barre n'existe que dans Claude Code ; le chat claude.ai n'accepte pas de mods.
Les limites 5 h / 7 j sont toutefois partagées, donc l'usage du chat s'y reflète.
