# Box de stockage

Système de gestion des box, indépendant du site et du back-office fret.

Plan de construction et découpage en phases :
`~/Documents/Taylor/scale-up/specs/box-developpement.md`.

## État

**Phase 1 en cours** — inventaire et occupation. La base de données existe et ses
règles sont éprouvées ; l'interface reste à écrire.

## Base de données

| | |
|---|---|
| Hébergeur | Supabase |
| Projet | `hgwf-box` |
| Référence | `mgzuujkhjjdypgutgoss` |
| Région | `eu-west-3` (Paris) |
| En ligne | https://box.hgwf-cargo.fr |
| Coût | 0 €/mois (offre gratuite) |

Les fichiers de `db/` sont la source de vérité du schéma. Ils ont été appliqués
dans l'ordre numérique. Toute évolution passe par un nouveau fichier numéroté,
jamais par une modification d'un fichier existant ni par la console.

### Deux règles vérifiées, pas seulement écrites

Testées le 18/09/2026 dans une transaction annulée :

- **un box ne peut pas être loué deux fois sur des périodes qui se chevauchent** —
  la base refuse l'insertion, l'interface n'a pas à y penser ;
- **le journal des mouvements ne se modifie pas** — toute mise à jour ou
  suppression lève une exception.

### Sauvegardes

L'offre gratuite de Supabase ne fait aucune sauvegarde automatique. Décision du
18/09/2026 : on reste sur l'offre gratuite et `.github/workflows/sauvegarde-box.yml`
exporte la base chaque nuit à 03h20 UTC — schéma `public` complet, archive déposée
en pièce jointe du run, 90 jours de rétention.

Non couvert : les comptes d'accès, gérés par Supabase Auth dans le schéma `auth`.
Ils se recréent en quelques minutes ; des contrats, non.

Le workflow a besoin du secret GitHub `BOX_DB_URL` : la chaîne de connexion
**Session pooler** affichée par le bouton *Connect* du tableau de bord Supabase.
Le pooler de session est indispensable — la connexion directe n'est joignable qu'en
IPv6, et les machines GitHub n'ont que de l'IPv4.

### Restaurer

Éprouvé le 19/09/2026 sur un projet jetable, avec la vraie archive de
production. Deux obstacles ont été trouvés à cette occasion, et le workflow
les corrige désormais dans le fichier lui-même.

```
-- 1. Repartir d'un schéma vide, sur le projet CIBLE
drop schema public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
```

```
# 2. Rejouer la sauvegarde
gunzip -c box.sql.gz | psql "<URI Session pooler du projet cible>"
```

Le dump est produit avec `--no-owner --no-privileges --inserts` : il ne dépend
pas des rôles du projet d'origine, et ses données sont en `INSERT`, donc
rejouables par un autre outil que `psql`.

> **Ce qu'il ne faut pas faire : supprimer `public` sans le recréer.** Sans ce
> schéma, PostgREST ne redémarre pas et la base devient injoignable par l'API —
> y compris pour la restauration elle-même.

Résultat du test du 19/09/2026, sur l'archive réelle restaurée dans un projet
vide : 1 local, 2 gabarits, 2 tarifs, 30 box — identiques à la production. Et
surtout les garde-fous sont revenus avec : la contrainte d'exclusion des
contrats, l'index partiel des échéances, les deux déclencheurs d'immuabilité et
les 9 politiques de sécurité. **Une sauvegarde qui restaurerait les données sans
les règles ne vaudrait rien** : elle rendrait possible, après incident, tout ce
que le système interdit en temps normal.

> **Ne jamais restaurer par-dessus la base en service sans l'avoir exportée
> d'abord.** Le dump contient des `CREATE TABLE` : sur une base déjà peuplée, il
> échoue table par table et laisse un état partiel, ni l'ancien ni le nouveau.
> Restaurer se fait sur un projet vide, puis on bascule.

### Facturation

**Le système n'émet aucune facture**, et n'en émettra pas en phase 2 : il produit des
échéances de loyer internes, ce qui est autre chose.

Le raccordement à Henrri, envisagé le 18/09/2026, est **écarté pour le moment**
(décision du 19/09/2026). Qui facturera, et par quelle plateforme agréée à partir du
1er septembre 2027, reste à trancher — voir `scale-up/specs/box-developpement.md`,
section 5. La date est un butoir pour facturer une entreprise ; un particulier peut
être facturé sans.

## L'application

Next.js 16, rendu serveur, port 3002 en développement (`pnpm --filter box dev`).

| Écran | Rôle |
|---|---|
| `/connexion` | e-mail et mot de passe, lien de connexion par e-mail en secours |
| `/` | **Disponibilité** : plan des portes ou calendrier, pour aujourd'hui ou n'importe quelle date |
| `/box/[id]` | fiche d'un box : état en une phrase, calendrier, contrats, journal, maintenance |
| `/contrats` | contrats en cours, à venir, terminés ; sortie (date future possible) |
| `/contrats/nouveau` | nouveau contrat en partant de la date : seuls les box libres sur la période sont proposés |
| `/clients` | liste des clients, recherche, box loués |
| `/clients/[id]` | **fiche client** : coordonnées modifiables, box loués, paiements mois par mois |
| `/echeances` | loyers : à traiter, encaissés, annulés ; génération et relances |
| `/parametrage` | **Parc** : un bloc par entrepôt avec ses box, leurs prix et leur ajout |

L'interface suit les conventions des applications Apple : police système,
couleurs sémantiques claires et sombres, barre latérale sur ordinateur, barre
d'onglets en bas sur téléphone, cibles de 44 px, mouvements coupés si
l'utilisateur le demande. Une couleur n'y porte jamais l'information seule :
chaque état est aussi écrit, avec une icône.

### Disponibilité

L'état d'un box se **déduit des dates de ses contrats** (`src/lib/disponibilite.ts`,
testé par `pnpm --filter box test`), pas du statut enregistré sur le box :

- un contrat occupe l'intervalle `[début, fin)`, `fin` étant la sortie
  effective si elle est saisie, sinon la fin prévue — la même règle que la
  contrainte d'exclusion de la base ;
- **libre**, **réservé** (un contrat commence sous 30 jours), **se libère
  bientôt** (sortie sous 30 jours), **occupé**, **hors service** ;
- le statut du box ne sert plus qu'à l'état physique : maintenance ou retrait.

« Aujourd'hui » se lit **à l'heure de Paris** (`aujourdhuiIso`, dans
`src/lib/echeances.ts`), jamais sur l'horloge du serveur : Vercel tourne en
UTC, et la journée y commencerait à 1 h du matin en hiver, 2 h en été.

Conséquence voulue : un contrat signé pour le mois prochain ne bloque pas le
box aujourd'hui, et une sortie annoncée (préavis reçu) se saisit tout de suite
sans libérer le box avant le jour dit.

### Mode démo (développement uniquement)

`BOX_DEMO=1 pnpm --filter box dev` remplace Supabase par un parc fictif calculé
autour de la date du jour (`src/lib/demo.ts`) : 24 box, clients « Client démo… »,
contrats passés, en cours et à venir. Rien n'y est jamais écrit, la connexion
est sautée. Le mode ne s'active que sous `next dev` : en production, la variable
est ignorée.

**Aucune valeur du parc n'est écrite dans le code.** Tout se saisit depuis le
paramétrage et se corrige ensuite : le fichier `db/seed-parc.exemple.sql` ne
sert plus que de secours pour une reprise en masse.

### Parc : entrepôt par entrepôt

Les box sont dans des entrepôts, et l'écran Parc suit cette logique : un bloc
par entrepôt, avec ses box taille par taille, leur prix, et son propre
« Ajouter des box ». La taille se choisit, ou se crée avec son prix par mois
dans le même formulaire ; le début du code et le premier numéro libre sont
proposés, et l'aperçu (« Codes : B-09 → B-13 ») signale un code déjà pris dans
l'entrepôt avant l'envoi. « Ajouter un entrepôt » crée l'entrepôt et ses
premières box d'un seul envoi. Tout est vérifié avant la première écriture :
un refus ne laisse ni entrepôt ni taille créés à moitié.

Le prix d'une taille se change sur sa ligne (« Changer le prix ») : un
nouveau tarif part du jour même, l'ancien reste dans l'historique. Deux
changements le même jour corrigent le tarif du jour au lieu d'en empiler un
second. Une taille et son prix valent pour tous les entrepôts.

### Deux aides à la saisie

**Décrire le parc en une phrase** (Gemini, `GEMINI_API_KEY`). L'utilisateur écrit
son entrepôt en français, l'assistance en tire une proposition structurée —
locaux, gabarits, tarifs, séries de box. Deux règles la gouvernent :

- elle **propose, elle n'écrit jamais**. La proposition s'affiche dans un tableau
  modifiable, et rien ne part en base sans un second clic ;
- tout ce qu'elle renvoie est **revalidé côté serveur** comme une saisie
  ordinaire. Une réponse de modèle n'est pas une source de confiance.

Un tarif absent du texte reste vide et surligné, jamais deviné. À l'application,
un code de box déjà pris est sauté, jamais écrasé. Sans clé configurée,
l'encart disparaît et le reste de l'application fonctionne à l'identique.

**Adresse complétée** par la Base Adresse Nationale (api-adresse.data.gouv.fr),
service public, gratuit, sans clé. Choisir une suggestion remplit aussi le code
postal et la ville. Volontairement pas d'IA ici : une adresse est un fait, et
une base officielle ne peut pas inventer une rue.

### Ouvrir un accès

Les comptes ne se créent pas depuis l'écran de connexion — sinon n'importe qui
s'inscrirait. Ajouter une personne : tableau de bord Supabase →
*Authentication* → *Users* → *Add user* → *Auto confirm user*.

L'envoi des liens passe par le serveur d'e-mail par défaut de Supabase, dont le
quota horaire est bas. Quand l'équipe dépassera quelques connexions par jour, le
brancher sur Resend, déjà en service pour le fret.

## Loyers dus (phase 2)

Le loyer est dû **d'avance** : le mois en cours est émis en entier dès son
premier jour, au prorata seulement si le contrat commence ou se termine dedans.

Le prorata se calcule sur les **jours réels du mois**, pas sur une base 30 : un
février entamé le 20 ne se facture pas comme un juillet entamé le 20. C'est de
là que vient l'essentiel des litiges sur une facture de self-stockage. Les jours
facturés sont stockés avec le montant — sans eux, un client qui conteste n'a
rien à vérifier.

Le calcul vit dans `src/lib/echeances.ts`, sans base ni horloge, pour rester
vérifiable à la main.

Trois règles tenues par la base :

- **un seul loyer vivant par période et par contrat** : relancer la génération
  ne crée jamais de doublon ;
- **un loyer émis ne se modifie plus** — on l'annule avec un motif écrit, et on
  régénère. L'index d'unicité est partiel pour que cette régénération soit
  possible ;
- **l'annulation laisse une trace** : rien n'est effacé.

Une échéance est un loyer **interne**, pas une facture au sens légal.

### Relance des impayés

Une relance part **5 jours après la fin de période**, **une seule fois par
loyer**, et uniquement sur un loyer encore dû. Un loyer encaissé ou annulé ne
relance personne. Un loyer réglé en partie est relancé pour son **reste**, et
le message dit ce qui a déjà été reçu.

L'horodatage est posé **même quand l'envoi échoue** : sinon une adresse qui
rejette nos messages serait relancée tous les jours, et c'est ainsi qu'on finit
en liste noire.

Le texte est procédural — une échéance qui est passée, pas une offre. C'est ce
qui le maintient du côté transactionnel plutôt que prospection.

### Règlement en une ou plusieurs tranches

Un loyer se règle en une fois ou par tranches (`db/006_reglements_en_tranches.sql`).
Chaque tranche est une ligne de `reglement` : montant, date, moyen de paiement.
La base tient trois règles :

- une tranche ne dépasse jamais le reste à régler, et ne se pose que sur un
  loyer encore dû ;
- la tranche qui solde le loyer le passe à « payé » ; une tranche retirée le
  repasse à « dû » ;
- une tranche ne se modifie pas : on la retire (trace dans le journal), puis on
  la ressaisit.

Les loyers payés avant la migration n'ont pas de tranche : ils restent payés en
totalité. La migration 006 est appliquée en production depuis le 08/12/2026
(SQL Editor) ; sur une base qui ne l'a pas, l'application n'accepte qu'un
règlement en totalité.

Migration vérifiée le 08/12/2026 sur un Postgres local (PGlite) : solde
automatique, refus du dépassement, du loyer payé ou annulé, retrait qui rouvre le
loyer, modification impossible, aucun accès anonyme.

### Suivi des paiements

Chaque client, contrat et box a un état de paiement, calculé dans
`src/lib/paiement.ts` (pur, testé dans `test/paiement.test.mjs`) :

| État | Couleur | Règle |
|---|---|---|
| Retard important | rouge sombre | un loyer échu depuis plus de 30 jours |
| En retard | rouge | un loyer échu (lendemain de la fin de période) et non soldé |
| Échéance proche | orange | un loyer à régler dans les 7 jours |
| À jour | vert | rien d'échu impayé |
| Sans loyer en cours | gris | aucun contrat en cours, rien à régler |

L'état d'un client est le **pire** de ses loyers : avoir réglé décembre ne
rattrape pas novembre. Les montants affichés sont toujours le **reste** à
régler, tranches déduites.

La couleur ne porte jamais l'information seule : une icône et un libellé la
répètent. La phrase à côté de la pastille reste courte (« 158 € · 38 j de
retard · relancé le 5 déc. ») et n'apparaît que s'il y a quelque chose à faire.
On retrouve l'état partout :

- **Alertes** : une cloche, en haut de la barre latérale (en haut à droite sur
  téléphone), sur chaque écran. Elle compte les clients en retard ou dus dans
  les 7 jours et ouvre leur liste, le plus urgent d'abord ; chaque ligne mène
  à la fiche du client. Calculée à chaque affichage (`chargerAlertes` dans
  `src/lib/suivi.ts`), elle n'a rien à marquer comme lu : une alerte disparaît
  quand le loyer est réglé ;
- **Disponibilité** : une marque ronde sur la porte d'un box occupé en retard
  (rouge) ou à échéance proche (orange) ;
- **Clients** : compteurs qui filtrent la liste (`?paiement=retard`), liseré de
  couleur, phrase et lien vers l'historique du client ; les retards remontent en
  tête ;
- **Fiche client** : l'état en tête, quatre chiffres (en retard, prochain
  loyer, loyer mensuel, encaissé), puis les paiements mois par mois (voir
  ci-dessous) ;
- **Contrats** et **fiche d'un box** : la même pastille, au niveau du contrat ;
- **Loyers** : cinq états, filtre par client (`?client=`), tranches reçues avec
  leur jauge.

L'équipe n'est pas prévenue par e-mail : les alertes vivent dans l'outil.

### Historique mois par mois

Le loyer étant mensuel, la fiche client le suit **par mois**
(`moisParMois` dans `src/lib/paiement.ts`, testé) :

- un calendrier, une ligne par année et une case par mois, colorée selon
  l'état du mois ; un point signale un mois payé en retard ;
- sous le calendrier, chaque mois avec ses loyers (un par box), le moyen et la
  date de paiement, les tranches et le bouton d'encaissement si le loyer est
  dû ;
- les **trois mois à venir** sont projetés depuis les contrats en cours, avec la
  même règle que la génération ; ils apparaissent « À venir », en pointillé,
  et deviennent de vrais loyers le premier jour du mois ;
- par défaut, les 12 derniers mois ; « Voir les N mois précédents » affiche
  tout.

Un mois prend l'état de son pire loyer, comme le client.

### Tâche du matin

`/api/relances`, appelée chaque jour à 7 h UTC (`vercel.json`) et protégée par
`CRON_SECRET`, enchaîne deux étapes ; l'échec de la première n'empêche pas la
seconde :

1. **génère les loyers manquants** du mois — sans elle, un mois oublié ne
   laisserait aucun loyer à suivre et le client paraîtrait à jour à tort ;
2. **relance les clients** en retard (règles ci-dessus).

Les boutons de l'écran Loyers (générer, relancer) appellent le même code.

## Reste à faire

1. Trancher qui facture, et par quelle plateforme agréée avant le 01/09/2027.
2. Activer la protection contre les mots de passe compromis dans Supabase
   (*Authentication → Policies*) — signalée par le linter depuis le passage au
   mot de passe.
