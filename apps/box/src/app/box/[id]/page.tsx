/**
 * Fiche d'un box : son état en une phrase, ses dates utiles, son calendrier,
 * ses contrats et son journal. C'est ici qu'on répond à « et le B-04, il se
 * libère quand ? », et qu'on le loue ou le met en maintenance.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Cadre from '@/composants/Cadre';
import Frise from '@/composants/Frise';
import BasculeMaintenance from '@/composants/BasculeMaintenance';
import { chargerParc, contratParId, etatDuParc } from '@/lib/parc';
import { ajouterJours, premierJourLibre } from '@/lib/disponibilite';
import { ETATS, SITUATIONS, etatCourt, phraseEtat, situationContrat } from '@/lib/etats';
import { aujourdhuiIso } from '@/lib/echeances';
import { serveur } from '@/lib/supabase-serveur';
import { dateCourte, dateMoyenne, euros } from '@/lib/charte';
import { chargerLoyers, suivisDuParc } from '@/lib/suivi';
import { PAIEMENTS, phrasePaiement } from '@/lib/paiement';
import PastillePaiement from '@/composants/PastillePaiement';

export const dynamic = 'force-dynamic';

const ICONES_MOUVEMENT: Record<string, string> = {
  entree: 'ph-sign-in',
  sortie: 'ph-sign-out',
  changement: 'ph-arrows-left-right',
  incident: 'ph-warning',
  maintenance: 'ph-wrench',
  note: 'ph-note-pencil',
};

type Mouvement = { id: number; survenu_le: string; type: string; detail: string };

export default async function FicheBox({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const aujourdhui = aujourdhuiIso();
  const dateLue = typeof sp.date === 'string' ? sp.date : undefined;
  const date = dateLue && /^\d{4}-\d{2}-\d{2}$/.test(dateLue) ? dateLue : aujourdhui;

  const parc = await chargerParc();
  const box = etatDuParc(parc, date).find((b) => b.id === id);
  if (!box) notFound();

  const client = await serveur();
  const { data: journal } = await client
    .from('mouvement')
    .select('id, survenu_le, type, detail')
    .eq('box_id', id)
    .order('survenu_le', { ascending: false })
    .limit(30);
  const mouvements = (journal ?? []) as Mouvement[];
  const { loyers } = await chargerLoyers(client);
  const { parContrat } = suivisDuParc(parc, loyers, aujourdhui);

  const { dispo } = box;
  const etat = ETATS[dispo.etat];
  const horsService = dispo.etat === 'hors_service';
  const enCours = contratParId(box.contrats, dispo.enCours?.id);
  const prochain = contratParId(box.contrats, dispo.prochain?.id);
  const libreDes = premierJourLibre(box.contrats, date);
  const contrats = [...box.contrats].sort((a, b) => (a.debut < b.debut ? 1 : -1));
  // Le paiement se lit au jour d'aujourd'hui, quelle que soit la date affichée.
  const occupantDuJour = contratParId(box.contrats, etatDuParc(parc, aujourdhui).find((b) => b.id === id)?.dispo.enCours?.id);
  const paiement = occupantDuJour ? parContrat.get(occupantDuJour.id) : undefined;

  const lienLouer = `/contrats/nouveau?box=${box.id}${libreDes && libreDes !== aujourdhui ? `&debut=${libreDes}` : ''}`;
  const retour = date === aujourdhui ? '/' : `/?date=${date}`;

  return (
    <Cadre actif="/">
      <Link className="fil" href={retour}>
        <i className="ph ph-caret-left" aria-hidden="true" />
        Disponibilité
      </Link>

      <header className="entete-page">
        <div>
          <span className="surtitre">{[box.site_nom, box.etage].filter(Boolean).join(' · ')}</span>
          <h1 className="titre-page">Box {box.code}</h1>
          <p className="sous-titre">
            {box.categorie_nom}
            {box.tarif_cents !== null ? ` · ${euros(box.tarif_cents)} / mois` : ' · sans tarif'}
          </p>
        </div>
        <div className="actions-page">
          {!horsService ? (
            <Link className="bouton" href={lienLouer}>
              <i className="ph ph-key" aria-hidden="true" />
              Louer ce box
            </Link>
          ) : null}
          <BasculeMaintenance boxId={box.id} code={box.code} enMaintenance={box.statut === 'maintenance'} />
        </div>
      </header>

      <section className="carte fiche-etat" aria-label="État">
        <div className={`porte porte-grande etat-${dispo.etat}`} aria-hidden="true">
          {paiement && (paiement.etat === 'retard' || paiement.etat === 'retard_grave' || paiement.etat === 'proche') ? (
            <span className={`porte-paiement ${PAIEMENTS[paiement.etat].classe}`}>
              <i className={`ph ${paiement.etat === 'proche' ? 'ph-clock' : 'ph-exclamation-mark'}`} />
            </span>
          ) : null}
          <span className="porte-rideau" />
          <span className="porte-corps">
            <span className="porte-code">{box.code}</span>
            <span className="porte-etat">
              <i className={`ph-fill ${etat.icone}`} />
              {etatCourt(dispo)}
            </span>
          </span>
        </div>
        <div className="fiche-etat-texte">
          <span className={`pastille etat-${dispo.etat}`}>{etat.libelle}</span>
          <p className="phrase-etat">{phraseEtat(dispo, date, box.statut)}</p>
          {date !== aujourdhui ? <p className="aide">État au {dateMoyenne(date)}.</p> : null}
          <dl className="faits">
            <div>
              <dt>Louable à partir du</dt>
              <dd>{horsService ? 'Après maintenance' : libreDes ? dateMoyenne(libreDes) : 'Pas de date'}</dd>
            </div>
            <div>
              <dt>{enCours ? 'Client actuel' : 'Prochain client'}</dt>
              <dd>
                {enCours ? (
                  <Link href={`/clients/${enCours.client_id}`}>{enCours.client_nom}</Link>
                ) : prochain ? (
                  `${prochain.client_nom}, le ${dateCourte(prochain.debut)}`
                ) : (
                  'Aucun'
                )}
              </dd>
            </div>
            {paiement && occupantDuJour ? (
              <div>
                <dt>Paiement</dt>
                <dd className="fait-paiement">
                  <PastillePaiement etat={paiement.etat} />
                  {phrasePaiement(paiement) ? <span className="fait-texte">{phrasePaiement(paiement)}</span> : null}
                  <Link href={`/clients/${occupantDuJour.client_id}#titre-paiements`}>Historique</Link>
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Loyer {enCours ? 'en cours' : 'au tarif'}</dt>
              <dd>{euros(enCours ? enCours.loyer_mensuel_cents : box.tarif_cents)} / mois</dd>
            </div>
            {box.note ? (
              <div>
                <dt>Note</dt>
                <dd className="fait-texte">{box.note}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </section>

      <section className="section" aria-labelledby="titre-calendrier">
        <div className="section-entete">
          <h2 className="section-titre" id="titre-calendrier">
            Calendrier
          </h2>
        </div>
        <Frise
          groupes={[
            {
              lignes: [
                { id: box.id, libelle: box.code, contrats: box.contrats, horsService },
              ],
            },
          ]}
          debut={ajouterJours(date, -30)}
          jours={182}
          repere={date}
          aujourdhui={aujourdhui}
        />
      </section>

      <div className="colonnes section">
        <section aria-labelledby="titre-contrats">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-contrats">
              Contrats
            </h2>
          </div>
          <ul className="liste">
            {contrats.length === 0 ? (
              <li className="liste-vide">Jamais loué pour l’instant.</li>
            ) : (
              contrats.map((c) => {
                const situation = situationContrat(c, aujourdhui);
                const s = SITUATIONS[situation];
                const p = parContrat.get(c.id);
                const montrer = p && p.etat !== 'sans_loyer' && !(situation === 'termine' && p.etat === 'a_jour');
                return (
                  <li className="rangee" key={c.id} data-paiement={montrer ? p.etat : undefined}>
                    <span>
                      <span className="rangee-titre">
                        <Link className="lien-fiche" href={`/clients/${c.client_id}`}>
                          {c.client_nom}
                        </Link>
                      </span>
                      <span className="rangee-detail">
                        {c.reference} · {dateCourte(c.debut)} → {c.fin ? dateCourte(c.fin) : 'sans fin'} ·{' '}
                        {euros(c.loyer_mensuel_cents)} / mois
                      </span>
                    </span>
                    <span className="rangee-fin rangee-fin-pile">
                      <span className={`pastille ${s.classe}`}>{s.libelle}</span>
                      {montrer ? <PastillePaiement etat={p.etat} mini /> : null}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        </section>

        <section aria-labelledby="titre-journal">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-journal">
              Journal
            </h2>
          </div>
          <ul className="liste">
            {mouvements.length === 0 ? (
              <li className="liste-vide">Aucun mouvement enregistré.</li>
            ) : (
              mouvements.map((m) => (
                <li className="rangee rangee-avec-icone" key={m.id}>
                  <span className="rangee-debut">
                    <span className="rangee-icone" style={{ background: 'var(--remplissage)', color: 'var(--texte-2)' }}>
                      <i className={`ph ${ICONES_MOUVEMENT[m.type] ?? 'ph-dot'}`} aria-hidden="true" />
                    </span>
                    <span>
                      <span className="rangee-titre">{m.detail}</span>
                      <span className="rangee-detail">
                        {new Date(m.survenu_le).toLocaleString('fr-FR', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Europe/Paris',
                        })}
                      </span>
                    </span>
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
    </Cadre>
  );
}
