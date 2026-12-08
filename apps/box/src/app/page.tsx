/**
 * Disponibilité du parc.
 *
 * La question posée vingt fois par jour au téléphone — « il vous reste un
 * box ? », « et pour le mois prochain ? » — doit se lire sans cliquer, pour
 * aujourd'hui comme pour n'importe quelle date. Les états viennent des dates
 * des contrats (lib/disponibilite.ts), pas d'un statut cliqué à la main.
 *
 * Les paiements s'affichent en tête (combien de clients en retard, combien
 * d'échéances proches) et sur les portes du plan : un box occupé dont le loyer
 * est en retard porte une marque rouge, une échéance proche une marque orange.
 */
import Link from 'next/link';
import Cadre from '@/composants/Cadre';
import Frise, { type GroupeFrise } from '@/composants/Frise';
import Porte from '@/composants/Porte';
import { chargerParc, contratParId, etatDuParc, type BoxDispo } from '@/lib/parc';
import { JOURS_RESERVE, ajouterJours, ecartJours, type EtatBox } from '@/lib/disponibilite';
import { ETATS, ORDRE_ETATS, estEtat } from '@/lib/etats';
import { aujourdhuiIso } from '@/lib/echeances';
import { dateCourte, dateLongue, delaiRelatif, euros, pluriel } from '@/lib/charte';
import { serveur } from '@/lib/supabase-serveur';
import { chargerLoyers, suivisDuParc } from '@/lib/suivi';
import { ORDRE_PAIEMENTS, PAIEMENTS, phrasePaiement, type EtatPaiement } from '@/lib/paiement';

export const dynamic = 'force-dynamic';

type Filtres = { date?: string; taille?: string; etat?: string; vue?: string };

const RACCOURCIS = [
  { jours: 0, libelle: 'Aujourd’hui' },
  { jours: 7, libelle: 'Dans 7 jours' },
  { jours: 30, libelle: 'Dans 1 mois' },
  { jours: 90, libelle: 'Dans 3 mois' },
];

/** Fenêtre de la frise : une semaine avant la date affichée, quinze après. */
const FRISE_AVANT = 7;
const FRISE_JOURS = 112;

const DETAIL_ETAT: Record<EtatBox, string> = {
  libre: 'à louer maintenant',
  bientot: `sortie sous ${JOURS_RESERVE} jours`,
  reserve: `arrivée sous ${JOURS_RESERVE} jours`,
  occupe: 'loués',
  hors_service: 'en maintenance',
};

function lire(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v || undefined;
}

function lien(actuels: Filtres, changement: Partial<Filtres>): string {
  const q = new URLSearchParams();
  for (const [cle, valeur] of Object.entries({ ...actuels, ...changement })) {
    if (valeur) q.set(cle, valeur);
  }
  const texte = q.toString();
  return texte ? `/?${texte}` : '/';
}

function grouperParZone(box: BoxDispo[]): { titre: string; box: BoxDispo[] }[] {
  const zones = new Map<string, BoxDispo[]>();
  const tries = [...box].sort(
    (a, b) =>
      a.site_nom.localeCompare(b.site_nom, 'fr') ||
      (a.etage ?? '').localeCompare(b.etage ?? '', 'fr', { numeric: true }) ||
      a.code.localeCompare(b.code, 'fr', { numeric: true }),
  );
  const plusieursSites = new Set(box.map((b) => b.site_nom)).size > 1;
  for (const b of tries) {
    const titre = [plusieursSites ? b.site_nom : null, b.etage ?? (plusieursSites ? null : 'Sans étage')]
      .filter(Boolean)
      .join(' · ');
    const liste = zones.get(titre) ?? [];
    liste.push(b);
    zones.set(titre, liste);
  }
  // Les zones suivent l'ordre des codes sur les portes (A avant C), pas
  // l'alphabet de leur nom : « Rez-de-chaussée » passe avant « Étage 1 ».
  return [...zones]
    .map(([titre, liste]) => ({ titre, box: liste }))
    .sort(
      (a, b) =>
        a.box[0]!.site_nom.localeCompare(b.box[0]!.site_nom, 'fr') ||
        a.box[0]!.code.localeCompare(b.box[0]!.code, 'fr', { numeric: true }),
    );
}

export default async function Disponibilite({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const aujourdhui = aujourdhuiIso();
  const dateLue = lire(sp.date);
  const date = dateLue && /^\d{4}-\d{2}-\d{2}$/.test(dateLue) ? dateLue : aujourdhui;
  const etatLu = lire(sp.etat);
  const etatFiltre = estEtat(etatLu) ? etatLu : undefined;
  const vue = lire(sp.vue) === 'calendrier' ? 'calendrier' : 'plan';

  const parc = await chargerParc();
  const tailleLue = lire(sp.taille);
  const tailleFiltre = parc.categories.some((c) => c.id === tailleLue) ? tailleLue : undefined;

  const filtres: Filtres = {
    date: date === aujourdhui ? undefined : date,
    taille: tailleFiltre,
    etat: etatFiltre,
    vue: vue === 'plan' ? undefined : vue,
  };

  if (parc.box.length === 0) {
    return (
      <Cadre actif="/">
        <header className="entete-page">
          <div>
            <h1 className="titre-page">Disponibilité</h1>
            <p className="sous-titre">{dateLongue(aujourdhui)}</p>
          </div>
        </header>
        <ParcVide sites={parc.sites} tailles={parc.categories.length} tarifs={parc.tarifs} />
      </Cadre>
    );
  }

  const { loyers: loyersDus } = await chargerLoyers(await serveur());
  const { parContrat, parClient } = suivisDuParc(parc, loyersDus, aujourdhui);

  // Paiements : par client, à la date du jour (le paiement n'a pas de « date
  // affichée » — on doit ce qu'on doit aujourd'hui).
  const clientsParEtat = Object.fromEntries(ORDRE_PAIEMENTS.map((e) => [e, 0])) as Record<EtatPaiement, number>;
  let retardCents = 0;
  let procheCents = 0;
  for (const s of parClient.values()) {
    clientsParEtat[s.etat] += 1;
    retardCents += s.retardCents;
    if (s.etat === 'proche') procheCents += s.procheCents;
  }
  const suiviActif = clientsParEtat.a_jour + clientsParEtat.proche + clientsParEtat.retard + clientsParEtat.retard_grave > 0;
  const paiementDuBox = (b: BoxDispo) => {
    if (date !== aujourdhui || !b.dispo.enCours) return undefined;
    const s = parContrat.get(b.dispo.enCours.id);
    return s ? { etat: s.etat, phrase: phrasePaiement(s, aujourdhui) } : undefined;
  };

  const tous = etatDuParc(parc, date);
  const dansLaTaille = tailleFiltre ? tous.filter((b) => b.categorie_id === tailleFiltre) : tous;
  const visibles = etatFiltre ? dansLaTaille.filter((b) => b.dispo.etat === etatFiltre) : dansLaTaille;

  const compte = Object.fromEntries(ORDRE_ETATS.map((e) => [e, 0])) as Record<EtatBox, number>;
  for (const b of dansLaTaille) compte[b.dispo.etat] += 1;

  const louables = dansLaTaille.filter((b) => b.dispo.etat !== 'hors_service');
  const occupes = louables.filter((b) => b.dispo.enCours);
  const taux = louables.length ? Math.round((occupes.length / louables.length) * 100) : 0;
  const loyers = occupes.reduce(
    (s, b) => s + (contratParId(b.contrats, b.dispo.enCours?.id)?.loyer_mensuel_cents ?? 0),
    0,
  );
  const aLouer = dansLaTaille
    .filter((b) => b.dispo.etat === 'libre' || b.dispo.etat === 'reserve')
    .reduce((s, b) => s + (b.tarif_cents ?? 0), 0);

  const ecart = ecartJours(aujourdhui, date);
  const sousTitre =
    ecart === 0 ? `Aujourd’hui, ${dateLongue(date).toLowerCase()}` : `${dateLongue(date)} · ${delaiRelatif(ecart)}`;

  const sortiesProches = dansLaTaille
    .filter((b) => b.dispo.etat === 'bientot' && b.dispo.libreLe)
    .sort((a, b) => (a.dispo.libreLe! < b.dispo.libreLe! ? -1 : 1))
    .slice(0, 8);

  const limiteArrivees = ajouterJours(date, JOURS_RESERVE);
  const arrivees = dansLaTaille
    .flatMap((b) => b.contrats.filter((c) => c.debut > date && c.debut <= limiteArrivees).map((c) => ({ b, c })))
    .sort((x, y) => (x.c.debut < y.c.debut ? -1 : 1))
    .slice(0, 8);

  const zones = grouperParZone(visibles);
  const debutFrise = ajouterJours(date, -FRISE_AVANT);
  const groupesFrise: GroupeFrise[] = zones.map((z) => ({
    titre: zones.length > 1 ? z.titre : undefined,
    lignes: z.box.map((b) => ({
      id: b.id,
      libelle: b.code,
      href: `/box/${b.id}`,
      contrats: b.contrats,
      horsService: b.dispo.etat === 'hors_service',
    })),
  }));

  const libresParTaille = new Map<string, number>();
  for (const b of tous) {
    if (b.dispo.etat === 'libre') libresParTaille.set(b.categorie_id, (libresParTaille.get(b.categorie_id) ?? 0) + 1);
  }

  return (
    <Cadre actif="/">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Disponibilité</h1>
          <p className="sous-titre">{sousTitre}</p>
        </div>
        <div className="actions-page">
          <Link className="bouton" href={`/contrats/nouveau${date === aujourdhui ? '' : `?debut=${date}`}`}>
            <i className="ph ph-plus" aria-hidden="true" />
            Louer un box
          </Link>
        </div>
      </header>

      {suiviActif ? (
        <section className="section" aria-labelledby="titre-paiements">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-paiements">
              Paiements des clients
            </h2>
            <Link className="bouton-texte" href="/echeances">
              Voir les loyers
            </Link>
          </div>
          <div className="chiffres">
            {(['retard_grave', 'retard', 'proche', 'a_jour'] as const)
              .filter((e) => e !== 'retard_grave' || clientsParEtat.retard_grave > 0)
              .map((e) => {
                const n = clientsParEtat[e];
                const probleme = e !== 'a_jour' && n > 0;
                const detail =
                  e === 'a_jour'
                    ? 'rien d’échu impayé'
                    : e === 'proche'
                      ? n
                        ? `${euros(procheCents)} à régler sous 7 jours`
                        : 'aucune échéance sous 7 jours'
                      : e === 'retard'
                        ? n || clientsParEtat.retard_grave
                          ? `${euros(retardCents)} échus impayés au total`
                          : 'aucun loyer échu impayé'
                        : 'impayé depuis plus de 30 jours';
                return (
                  <Link
                    key={e}
                    className="chiffre chiffre-alerte"
                    href={`/clients?paiement=${e}`}
                    style={probleme ? ({ '--couleur-chiffre': PAIEMENTS[e].couleur } as React.CSSProperties) : undefined}
                  >
                    <span className="chiffre-tete">
                      <i className={`ph-fill ${PAIEMENTS[e].icone}`} style={{ color: PAIEMENTS[e].couleur }} aria-hidden="true" />
                      {PAIEMENTS[e].pluriel}
                    </span>
                    <span className="chiffre-valeur">{pluriel(n, 'client')}</span>
                    <span className="chiffre-detail">{detail}</span>
                  </Link>
                );
              })}
          </div>
        </section>
      ) : null}

      <div className="barre-outils">
        <nav className="segments" aria-label="Date affichée">
          {RACCOURCIS.map((r) => {
            const jour = ajouterJours(aujourdhui, r.jours);
            return (
              <Link
                key={r.jours}
                href={lien(filtres, { date: r.jours === 0 ? undefined : jour })}
                aria-current={date === jour ? 'page' : undefined}
              >
                {r.libelle}
              </Link>
            );
          })}
        </nav>
        <form className="barre-outils-groupe" action="/" method="get">
          {filtres.taille ? <input type="hidden" name="taille" value={filtres.taille} /> : null}
          {filtres.etat ? <input type="hidden" name="etat" value={filtres.etat} /> : null}
          {filtres.vue ? <input type="hidden" name="vue" value={filtres.vue} /> : null}
          <label className="etiquette-en-ligne" htmlFor="date-vue">
            Autre date
          </label>
          <input id="date-vue" className="champ champ-compact" type="date" name="date" defaultValue={date} required />
          <button className="bouton bouton-gris" type="submit">
            Afficher
          </button>
        </form>
      </div>

      <section className="section" aria-label="Résumé">
        <div className="chiffres">
          {ORDRE_ETATS.filter((e) => e !== 'hors_service' || compte.hors_service > 0).map((e) => {
            const choisi = etatFiltre === e;
            return (
              <Link
                key={e}
                className="chiffre"
                href={lien(filtres, { etat: choisi ? undefined : e })}
                aria-current={choisi ? 'true' : undefined}
                title={choisi ? 'Afficher tous les box' : `N’afficher que : ${ETATS[e].pluriel.toLowerCase()}`}
              >
                <span className="chiffre-tete">
                  <span className="chiffre-point" style={{ background: ETATS[e].couleur }} aria-hidden="true" />
                  {ETATS[e].pluriel}
                </span>
                <span className="chiffre-valeur">{compte[e]}</span>
                <span className="chiffre-detail">
                  {e === 'libre' && aLouer > 0 ? `${euros(aLouer)} / mois à louer` : DETAIL_ETAT[e]}
                </span>
              </Link>
            );
          })}
          <div className="chiffre">
            <span className="chiffre-tete">Occupation</span>
            <span className="chiffre-valeur">{taux} %</span>
            <span className="jauge" role="img" aria-label={`${taux} % des box louables sont occupés`}>
              <span style={{ width: `${taux}%`, background: 'var(--teinte)' }} />
            </span>
            <span className="chiffre-detail">{euros(loyers)} de loyers / mois</span>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="titre-parc">
        <div className="section-entete">
          <h2 className="section-titre" id="titre-parc">
            {etatFiltre ? `${ETATS[etatFiltre].pluriel}` : 'Le parc'}
            <span className="section-compte">{pluriel(visibles.length, 'box', 'box')}</span>
          </h2>
          <nav className="segments" aria-label="Affichage">
            <Link href={lien(filtres, { vue: undefined })} aria-current={vue === 'plan' ? 'page' : undefined}>
              <i className="ph ph-squares-four" aria-hidden="true" /> Plan
            </Link>
            <Link href={lien(filtres, { vue: 'calendrier' })} aria-current={vue === 'calendrier' ? 'page' : undefined}>
              <i className="ph ph-calendar-blank" aria-hidden="true" /> Calendrier
            </Link>
          </nav>
        </div>

        {parc.categories.length > 1 ? (
          <nav className="segments segments-defilants" aria-label="Taille">
            <Link href={lien(filtres, { taille: undefined })} aria-current={!tailleFiltre ? 'page' : undefined}>
              Toutes les tailles
            </Link>
            {parc.categories.map((c) => (
              <Link
                key={c.id}
                href={lien(filtres, { taille: c.id })}
                aria-current={tailleFiltre === c.id ? 'page' : undefined}
              >
                {c.nom}
                <span className="compte-seg">{libresParTaille.get(c.id) ?? 0} libre{(libresParTaille.get(c.id) ?? 0) > 1 ? 's' : ''}</span>
              </Link>
            ))}
          </nav>
        ) : null}

        {vue === 'plan' ? (
          <ul className="legende" aria-label="Légende">
            {ORDRE_ETATS.map((e) => (
              <li key={e}>
                <span className="legende-point" style={{ background: ETATS[e].couleur }} aria-hidden="true" />
                {ETATS[e].libelle}
              </li>
            ))}
            {date === aujourdhui && suiviActif ? (
              <>
                <li>
                  <span className="legende-marque paiement-retard porte-paiement-legende" aria-hidden="true">
                    <i className="ph ph-exclamation-mark" />
                  </span>
                  Loyer en retard
                </li>
                <li>
                  <span className="legende-marque paiement-proche porte-paiement-legende" aria-hidden="true">
                    <i className="ph ph-clock" />
                  </span>
                  Échéance sous 7 jours
                </li>
              </>
            ) : null}
          </ul>
        ) : (
          <ul className="legende" aria-label="Légende">
            <li>
              <span className="legende-point" style={{ background: 'var(--libre-fond)', boxShadow: 'inset 0 0 0 1px var(--libre)' }} aria-hidden="true" />
              Libre
            </li>
            <li>
              <span className="legende-point" style={{ background: 'var(--occupe)' }} aria-hidden="true" />
              Loué
            </li>
            <li>
              <span className="legende-point" style={{ background: 'var(--bientot)' }} aria-hidden="true" />
              Sortie sous {JOURS_RESERVE} jours
            </li>
            <li>
              <span className="legende-point" style={{ background: 'var(--reserve)' }} aria-hidden="true" />
              Contrat à venir
            </li>
            <li>
              <span className="legende-point" style={{ background: 'var(--erreur)', width: 3 }} aria-hidden="true" />
              {date === aujourdhui ? 'Aujourd’hui' : dateCourte(date)}
            </li>
          </ul>
        )}

        <div className="espace-legende">
          {visibles.length === 0 ? (
            <div className="liste">
              <p className="liste-vide">
                Aucun box {etatFiltre ? `« ${ETATS[etatFiltre].libelle.toLowerCase()} »` : ''} pour ce filtre.{' '}
                <Link href={lien(filtres, { etat: undefined, taille: undefined })}>Tout afficher</Link>
              </p>
            </div>
          ) : vue === 'plan' ? (
            zones.map((z) => {
              const libres = z.box.filter((b) => b.dispo.etat === 'libre').length;
              return (
                <div className="zone" key={z.titre}>
                  <h3 className="zone-titre">
                    {z.titre}
                    <span>
                      · {libres} libre{libres > 1 ? 's' : ''} sur {z.box.length}
                    </span>
                  </h3>
                  <div className="plan">
                    {z.box.map((b) => (
                      <Porte key={b.id} box={b} date={date} aujourdhui={aujourdhui} paiement={paiementDuBox(b)} />
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <Frise groupes={groupesFrise} debut={debutFrise} jours={FRISE_JOURS} repere={date} aujourdhui={aujourdhui} />
          )}
        </div>
      </section>

      <div className="colonnes section">
        <section aria-labelledby="titre-sorties">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-sorties">
              Se libèrent bientôt
            </h2>
          </div>
          <ul className="liste">
            {sortiesProches.length === 0 ? (
              <li className="liste-vide">Aucune sortie prévue dans les {JOURS_RESERVE} jours.</li>
            ) : (
              sortiesProches.map((b) => {
                const contrat = contratParId(b.contrats, b.dispo.enCours?.id);
                return (
                  <li key={b.id}>
                    <Link className="rangee" href={`/box/${b.id}`}>
                      <span>
                        <span className="rangee-titre">
                          {b.code} · {b.categorie_nom}
                        </span>
                        <span className="rangee-detail">{contrat?.client_nom ?? 'Client'} part le {dateCourte(b.dispo.libreLe)}</span>
                      </span>
                      <span className="rangee-fin">
                        <span className="pastille etat-bientot">{delaiRelatif(ecartJours(date, b.dispo.libreLe!))}</span>
                        <i className="ph ph-caret-right chevron" aria-hidden="true" />
                      </span>
                    </Link>
                  </li>
                );
              })
            )}
          </ul>
        </section>

        <section aria-labelledby="titre-arrivees">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-arrivees">
              Arrivées prévues
            </h2>
          </div>
          <ul className="liste">
            {arrivees.length === 0 ? (
              <li className="liste-vide">Aucune arrivée prévue dans les {JOURS_RESERVE} jours.</li>
            ) : (
              arrivees.map(({ b, c }) => (
                <li key={c.id}>
                  <Link className="rangee" href={`/box/${b.id}`}>
                    <span>
                      <span className="rangee-titre">{c.client_nom}</span>
                      <span className="rangee-detail">
                        Box {b.code} · {b.categorie_nom} · le {dateCourte(c.debut)}
                      </span>
                    </span>
                    <span className="rangee-fin">
                      <span className="pastille etat-reserve">{delaiRelatif(ecartJours(date, c.debut))}</span>
                      <i className="ph ph-caret-right chevron" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
    </Cadre>
  );
}

/** Premier lancement : rien à montrer, donc on montre le chemin. */
function ParcVide({ sites, tailles, tarifs }: { sites: number; tailles: number; tarifs: number }) {
  const etapes = [
    { fait: sites > 0, texte: 'Déclarer le local (adresse de l’entrepôt)' },
    { fait: tailles > 0, texte: 'Créer les tailles de box (2 m², 4 m²…)' },
    { fait: tarifs > 0, texte: 'Fixer le loyer mensuel de chaque taille' },
    { fait: false, texte: 'Ajouter les box, avec leur code et leur étage' },
  ];
  return (
    <div className="vide">
      <i className="ph ph-warehouse vide-icone" aria-hidden="true" />
      <h2 className="vide-titre">Votre parc est vide</h2>
      <p className="vide-texte">
        Décrivez l’entrepôt une fois : ensuite, cet écran dit à tout moment quels box sont libres, aujourd’hui ou
        à n’importe quelle date.
      </p>
      <ol className="etapes">
        {etapes.map((e, i) => (
          <li key={e.texte} className={e.fait ? 'etape-faite' : undefined}>
            <span className="etape-marque" aria-hidden="true">
              {e.fait ? <i className="ph ph-check" /> : i + 1}
            </span>
            <span className="etape-texte">
              {e.texte}
              {e.fait ? <span className="masque"> (fait)</span> : null}
            </span>
          </li>
        ))}
      </ol>
      <Link className="bouton bouton-grand" href="/parametrage">
        Déclarer le parc
      </Link>
    </div>
  );
}
