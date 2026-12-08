/**
 * Fiche client : qui il est, ce qu'il loue, et où il en est de ses paiements,
 * mois par mois — l'historique comme les mois à venir. On y encaisse un loyer,
 * on y corrige ses coordonnées, on l'appelle d'un geste.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Cadre from '@/composants/Cadre';
import PastillePaiement from '@/composants/PastillePaiement';
import ModifierClient from '@/composants/ModifierClient';
import SortieContrat from '@/composants/SortieContrat';
import { EncaisserEcheance } from '@/composants/ActionsEcheance';
import { serveur } from '@/lib/supabase-serveur';
import { chargerHistorique } from '@/lib/suivi';
import { aujourdhuiIso, finDuMois } from '@/lib/echeances';
import { SITUATIONS, situationContrat } from '@/lib/etats';
import { dateCourte, dateMoyenne, euros, initiales, pluriel } from '@/lib/charte';
import {
  ETATS_MOIS,
  ORDRE_MOIS,
  calendrier,
  libelleMois,
  phrasePaiement,
  type LigneMois,
  type Mois,
} from '@/lib/paiement';

export const dynamic = 'force-dynamic';

/** Mois d'historique montrés d'emblée ; les plus anciens restent à un clic. */
const MOIS_RECENTS = 12;

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function cleDecalee(cle: string, n: number): string {
  const [a, m] = cle.split('-').map(Number);
  const total = (a ?? 1970) * 12 + ((m ?? 1) - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Ce qu'on dit d'un loyer, en une ligne. */
function detailLoyer(l: LigneMois, aujourdhui: string): string {
  const e = l.loyer;
  const regle = e.regle_cents ?? 0;
  switch (l.etat) {
    case 'paye':
      return [
        l.payeLe ? `Payé le ${dateCourte(l.payeLe)}` : 'Payé',
        l.joursRetardPaiement > 0 ? `${l.joursRetardPaiement} j de retard` : '',
        e.moyen_paiement ?? '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'retard':
    case 'retard_grave': {
      const jours = Math.max(0, Math.round((Date.parse(aujourdhui) - Date.parse(e.periode_fin.slice(0, 10))) / 86_400_000));
      return [
        regle > 0 ? `${euros(regle)} reçus, reste ${euros(l.reste)}` : '',
        `${jours} j de retard`,
        e.relance_envoyee_le ? `relancé le ${dateCourte(e.relance_envoyee_le)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'proche':
    case 'a_payer':
    case 'prevu':
      return [
        `À régler avant le ${dateCourte(e.periode_fin)}`,
        regle > 0 ? `${euros(regle)} reçus, reste ${euros(l.reste)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'annule':
      return 'Annulé';
  }
}

function libelleLigne(l: LigneMois): string {
  const e = l.loyer;
  const complet = e.periode_debut.slice(8, 10) === '01' && e.periode_fin.slice(0, 10) === finDuMois(e.periode_debut);
  return complet
    ? `Box ${e.box}`
    : `Box ${e.box} · du ${Number(e.periode_debut.slice(8, 10))} au ${Number(e.periode_fin.slice(8, 10))}`;
}

export default async function FicheClient({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tout = sp.tout === '1';
  const aujourdhui = aujourdhuiIso();

  const historique = await chargerHistorique(await serveur(), id.slice(0, 40));
  if (!historique) notFound();
  const { client, contrats, mois, suivi, tranches } = historique;

  const societe = client.type === 'societe';
  const nom = societe ? (client.raison_sociale ?? client.nom) : client.nom;
  const archive = client.archive_le !== null;

  // Contrats : ceux en cours d'abord, puis à venir, puis terminés.
  const RANG = { en_cours: 0, sortie_prevue: 0, a_venir: 1, termine: 2 } as const;
  const lesContrats = contrats
    .map((c) => ({ c, s: situationContrat({ debut: c.debut, fin: c.fin_effective ?? c.fin_prevue }, aujourdhui) }))
    .sort((a, b) => RANG[a.s] - RANG[b.s] || (a.c.debut < b.c.debut ? 1 : -1));
  const enLocation = lesContrats.filter((x) => x.s === 'en_cours' || x.s === 'sortie_prevue');
  const loyerMensuel = enLocation.reduce((n, x) => n + x.c.loyer_mensuel_cents, 0);

  // Chiffres de la fiche.
  const lignes = mois.flatMap((m) => m.lignes);
  const encaisse = lignes.reduce(
    (n, l) => n + (l.etat === 'paye' ? l.loyer.montant_cents : l.etat === 'annule' || l.etat === 'prevu' ? 0 : (l.loyer.regle_cents ?? 0)),
    0,
  );
  const aVenir = lignes
    .filter((l) => l.etat === 'proche' || l.etat === 'a_payer' || l.etat === 'prevu')
    .sort((a, b) => (a.loyer.periode_fin < b.loyer.periode_fin ? -1 : 1));
  const prochaineDate = aVenir[0]?.loyer.periode_fin.slice(0, 10);
  const prochainCents = aVenir
    .filter((l) => l.loyer.periode_fin.slice(0, 10) === prochaineDate)
    .reduce((n, l) => n + (l.etat === 'prevu' ? l.loyer.montant_cents : l.reste), 0);
  const premierMois = mois.length ? mois[mois.length - 1]!.cle : null;

  // Historique : les mois à venir et les douze derniers d'emblée.
  const moisCourant = aujourdhui.slice(0, 7);
  const limite = cleDecalee(moisCourant, -(MOIS_RECENTS - 1));
  const visibles = tout ? mois : mois.filter((m) => m.cle >= limite);
  const caches = mois.length - visibles.length;
  const lienMois = (m: Mois) => (tout || m.cle >= limite ? `#mois-${m.cle}` : `?tout=1#mois-${m.cle}`);
  const annees = calendrier(mois);
  const etatsPresents = ORDRE_MOIS.filter((e) => mois.some((m) => m.etat === e));
  const phrase = phrasePaiement(suivi);

  return (
    <Cadre actif="/clients">
      <Link className="fil" href="/clients">
        <i className="ph ph-caret-left" aria-hidden="true" />
        Clients
      </Link>

      <header className="entete-page fiche-entete">
        <div className="fiche-identite">
          <span className={`avatar avatar-grand${societe ? ' avatar-societe' : ''}`} aria-hidden="true">
            {societe ? <i className="ph ph-buildings" /> : initiales(client.nom)}
          </span>
          <div>
            <h1 className="titre-page">{nom}</h1>
            <p className="fiche-sous">
              {societe ? `Société · contact ${client.nom}` : 'Particulier'}
              {premierMois ? ` · client depuis ${libelleMois(premierMois)}` : ''}
            </p>
            <p className="fiche-etat-paiement">
              {archive ? (
                <span className="pastille paiement-neutre">Archivé</span>
              ) : (
                <PastillePaiement etat={suivi.etat} />
              )}
              {phrase ? <span>{phrase}</span> : null}
            </p>
          </div>
        </div>
        <div className="actions-page">
          {client.telephone ? (
            <a className="bouton bouton-gris" href={`tel:${client.telephone.replace(/[^\d+]/g, '')}`}>
              <i className="ph ph-phone" aria-hidden="true" /> Appeler
            </a>
          ) : null}
          {client.email ? (
            <a className="bouton bouton-gris" href={`mailto:${client.email}`}>
              <i className="ph ph-envelope-simple" aria-hidden="true" /> Écrire
            </a>
          ) : null}
          {!archive ? (
            <Link className="bouton" href={`/contrats/nouveau?client=${client.id}`}>
              <i className="ph ph-plus" aria-hidden="true" /> Louer un box
            </Link>
          ) : null}
        </div>
      </header>

      <section className="section" aria-label="Résumé">
        <div className="chiffres">
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--erreur)' }} aria-hidden="true" />
              En retard
            </span>
            <span className="chiffre-valeur" style={suivi.retardCents ? { color: 'var(--erreur)' } : undefined}>
              {euros(suivi.retardCents)}
            </span>
            <span className="chiffre-detail">{suivi.enRetard ? pluriel(suivi.enRetard, 'loyer') : 'Rien en retard'}</span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--bientot)' }} aria-hidden="true" />
              Prochain loyer
            </span>
            <span className="chiffre-valeur">{prochaineDate ? euros(prochainCents) : '—'}</span>
            <span className="chiffre-detail">{prochaineDate ? `avant le ${dateCourte(prochaineDate)}` : 'Aucun'}</span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--teinte)' }} aria-hidden="true" />
              Loyer mensuel
            </span>
            <span className="chiffre-valeur">{euros(loyerMensuel)}</span>
            <span className="chiffre-detail">
              {enLocation.length ? enLocation.map((x) => x.c.box?.code ?? '—').join(', ') : 'Aucun box en location'}
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--libre)' }} aria-hidden="true" />
              Encaissé
            </span>
            <span className="chiffre-valeur">{euros(encaisse)}</span>
            <span className="chiffre-detail">{premierMois ? `depuis ${libelleMois(premierMois)}` : 'Rien encore'}</span>
          </div>
        </div>
      </section>

      <div className="fiche-colonnes">
        <section className="section" aria-labelledby="titre-paiements">
          <div className="section-entete">
            <h2 className="section-titre" id="titre-paiements">
              Paiements mois par mois
            </h2>
          </div>

          {mois.length === 0 ? (
            <div className="vide">
              <i className="ph ph-calendar-blank vide-icone" aria-hidden="true" />
              <h3 className="vide-titre">Aucun loyer</h3>
            </div>
          ) : (
            <>
              <div className="carte calendrier-paiements">
                {annees.map((a) => (
                  <div className="cal-annee" key={a.annee}>
                    <span className="cal-annee-libelle">{a.annee}</span>
                    <ol className="cal-mois">
                      {a.mois.map((m, i) => {
                        const abrege = majuscule(libelleMois(`${a.annee}-${String(i + 1).padStart(2, '0')}`, 'short')).replace('.', '');
                        if (!m) {
                          return (
                            <li key={i}>
                              <span className="cal-case cal-vide">{abrege}</span>
                            </li>
                          );
                        }
                        const etat = ETATS_MOIS[m.etat];
                        return (
                          <li key={i}>
                            <a
                              href={lienMois(m)}
                              className={`cal-case ${etat.classe}${m.cle === moisCourant ? ' cal-courant' : ''}`}
                              aria-label={`${libelleMois(m.cle)} : ${etat.libelle}${m.payeEnRetard ? ', payé en retard' : ''}, ${euros(m.totalCents)}`}
                              title={`${majuscule(libelleMois(m.cle))} · ${etat.libelle}${m.payeEnRetard ? ' (en retard)' : ''} · ${euros(m.totalCents)}`}
                            >
                              {abrege}
                              <i className={`ph-fill ${etat.icone}`} aria-hidden="true" />
                              {m.payeEnRetard && m.etat === 'paye' ? <span className="cal-tardif" aria-hidden="true" /> : null}
                            </a>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
                <ul className="legende cal-legende" aria-label="Légende">
                  {etatsPresents.map((e) => (
                    <li key={e}>
                      <span className={`legende-case ${ETATS_MOIS[e].classe}`} aria-hidden="true" />
                      {ETATS_MOIS[e].libelle}
                    </li>
                  ))}
                  {mois.some((m) => m.payeEnRetard && m.etat === 'paye') ? (
                    <li>
                      <span className="legende-case mois-paye" aria-hidden="true">
                        <span className="cal-tardif" />
                      </span>
                      Payé en retard
                    </li>
                  ) : null}
                </ul>
              </div>

              <ol className="mois-liste">
                {visibles.map((m) => {
                  const etat = ETATS_MOIS[m.etat];
                  return (
                    <li key={m.cle} id={`mois-${m.cle}`} className="mois-bloc" data-etat={m.etat}>
                      <div className="mois-tete">
                        <h3 className="mois-titre">
                          {majuscule(libelleMois(m.cle))}
                          {m.cle === moisCourant ? <span className="mois-courant">ce mois-ci</span> : null}
                        </h3>
                        <span className={`pastille ${etat.classe}`}>
                          <i className={`ph-fill ${etat.icone}`} aria-hidden="true" />
                          {etat.libelle}
                        </span>
                        <span className="mois-total">{euros(m.totalCents)}</span>
                      </div>
                      <ul className="mois-loyers">
                        {m.lignes.map((l) => {
                          const recues = tranches.parEcheance.get(l.loyer.id) ?? [];
                          const encaissable = !l.loyer.prevu && l.etat !== 'paye' && l.etat !== 'annule';
                          return (
                            <li key={l.loyer.id}>
                              <span className="mois-ligne">
                                <span className="mois-box">{libelleLigne(l)}</span>
                                <span className="mois-detail">{detailLoyer(l, aujourdhui)}</span>
                                {recues.length > 1 || (recues.length === 1 && l.etat !== 'paye') ? (
                                  <span className="mois-tranches">
                                    {recues.map((t) => `${euros(t.montant_cents)} le ${dateCourte(t.paye_le)}`).join(' · ')}
                                  </span>
                                ) : null}
                              </span>
                              <span className="mois-montant">{euros(l.loyer.montant_cents)}</span>
                              {encaissable && !archive ? (
                                <span className="mois-action">
                                  <EncaisserEcheance
                                    echeanceId={l.loyer.id}
                                    resteCents={l.reste}
                                    tranchesActives={tranches.disponible}
                                  />
                                </span>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ol>
              {caches > 0 ? (
                <p className="mois-plus">
                  <Link className="bouton bouton-gris" href={`?tout=1#mois-${cleDecalee(limite, -1)}`}>
                    Voir les {pluriel(caches, 'mois précédent', 'mois précédents')}
                  </Link>
                </p>
              ) : null}
            </>
          )}
        </section>

        <aside className="fiche-cote">
          <ModifierClient
            client={{
              id: client.id,
              type: client.type,
              nom: client.nom,
              raison_sociale: client.raison_sociale,
              siret: client.siret,
              email: client.email,
              telephone: client.telephone,
              adresse: client.adresse,
              code_postal: client.code_postal,
              ville: client.ville,
              note: client.note,
            }}
          >
            <dl className="coordonnees">
              <div>
                <dt>
                  <i className="ph ph-phone" aria-hidden="true" />
                  <span className="masque">Téléphone</span>
                </dt>
                <dd>{client.telephone ? <a href={`tel:${client.telephone.replace(/[^\d+]/g, '')}`}>{client.telephone}</a> : <span className="manquant">Pas de téléphone</span>}</dd>
              </div>
              <div>
                <dt>
                  <i className="ph ph-envelope-simple" aria-hidden="true" />
                  <span className="masque">E-mail</span>
                </dt>
                <dd>{client.email ? <a href={`mailto:${client.email}`}>{client.email}</a> : <span className="manquant">Pas d’e-mail</span>}</dd>
              </div>
              <div>
                <dt>
                  <i className="ph ph-map-pin" aria-hidden="true" />
                  <span className="masque">Adresse</span>
                </dt>
                <dd>
                  {client.adresse || client.ville ? (
                    <>
                      {client.adresse ? <span className="bloc">{client.adresse}</span> : null}
                      {[client.code_postal, client.ville].filter(Boolean).join(' ')}
                    </>
                  ) : (
                    <span className="manquant">Pas d’adresse</span>
                  )}
                </dd>
              </div>
              {societe ? (
                <div>
                  <dt>
                    <i className="ph ph-identification-card" aria-hidden="true" />
                    <span className="masque">SIRET</span>
                  </dt>
                  <dd>{client.siret ? `SIRET ${client.siret}` : <span className="manquant">SIRET manquant</span>}</dd>
                </div>
              ) : null}
              {client.note ? (
                <div>
                  <dt>
                    <i className="ph ph-note-pencil" aria-hidden="true" />
                    <span className="masque">Note interne</span>
                  </dt>
                  <dd className="coordonnees-note">{client.note}</dd>
                </div>
              ) : null}
            </dl>
          </ModifierClient>

          <section className="carte" aria-labelledby="titre-contrats">
            <h2 className="carte-titre" id="titre-contrats">
              Box loués
            </h2>
            {lesContrats.length === 0 ? (
              <p className="manquant fiche-vide">Aucun contrat.</p>
            ) : (
              <ul className="fiche-contrats">
                {lesContrats.map(({ c, s }) => {
                  const fin = c.fin_effective ?? c.fin_prevue;
                  const sortiePossible = !archive && c.statut === 'actif' && c.fin_effective === null && s !== 'termine';
                  return (
                    <li key={c.id}>
                      <div className="fiche-contrat-tete">
                        <Link className="fiche-contrat-box" href={`/box/${c.box_id}`}>
                          <i className="ph ph-warehouse" aria-hidden="true" />
                          {c.box?.code ?? '—'}
                        </Link>
                        <span className={`pastille ${SITUATIONS[s].classe}`}>{SITUATIONS[s].libelle}</span>
                        <span className="fiche-contrat-loyer">{euros(c.loyer_mensuel_cents)} / mois</span>
                      </div>
                      <p className="fiche-contrat-detail">
                        {s === 'a_venir' ? `Entrée le ${dateMoyenne(c.debut)}` : `Depuis le ${dateMoyenne(c.debut)}`}
                        {fin ? ` · ${s === 'termine' ? 'sorti' : 'sortie'} le ${dateMoyenne(fin)}` : ''}
                        {c.depot_garantie_cents > 0 ? ` · dépôt ${euros(c.depot_garantie_cents)}` : ''}
                      </p>
                      {sortiePossible ? (
                        <SortieContrat
                          contratId={c.id}
                          reference={c.reference}
                          codeBox={c.box?.code ?? '?'}
                          debut={c.debut}
                          finPrevue={c.fin_prevue}
                          aujourdhui={aujourdhui}
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </Cadre>
  );
}
