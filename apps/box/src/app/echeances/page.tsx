/**
 * Loyers : ce qui est en retard, ce qui arrive, ce qui est encaissé.
 *
 * Une échéance est un loyer interne, pas une facture au sens légal : elle ne
 * porte aucune numérotation fiscale et n'engage rien vis-à-vis de
 * l'administration. La facturation reste à trancher.
 *
 * L'écran s'ouvre sur ce qui demande une action (retards, puis loyers à
 * échoir) ; l'historique reste à un onglet.
 */
import Link from 'next/link';
import { serveur } from '@/lib/supabase-serveur';
import Cadre from '@/composants/Cadre';
import {
  AnnulerEcheance,
  EncaisserEcheance,
  GenererEcheances,
  LancerRelances,
  RetirerTranche,
} from '@/composants/ActionsEcheance';
import { genererEcheances } from './actions';
import { lancerRelances } from './relance';
import { DELAI_DE_GRACE } from '@/lib/relances';
import { dateCourte, euros } from '@/lib/charte';
import { aujourdhuiIso, libellePeriode } from '@/lib/echeances';
import { nomClient } from '@/lib/parc';
import { JOURS_ALERTE, JOURS_RETARD_GRAVE, etatLoyer, joursDeRetard, type EtatLoyer } from '@/lib/paiement';
import { chargerTranches } from '@/lib/suivi';

export const dynamic = 'force-dynamic';

type Echeance = {
  id: string;
  periode_debut: string;
  periode_fin: string;
  montant_cents: number;
  jours_factures: number;
  jours_periode: number;
  statut: string;
  relance_envoyee_le: string | null;
  paye_le: string | null;
  moyen_paiement: string | null;
  note: string | null;
  contrat: {
    reference: string;
    client_id: string;
    box_id?: string;
    client: { nom: string; raison_sociale: string | null; type: string } | null;
    box: { code: string } | null;
  } | null;
};

const VUES = [
  { cle: 'a_traiter', libelle: 'À traiter' },
  { cle: 'payee', libelle: 'Encaissés' },
  { cle: 'annulee', libelle: 'Annulés' },
  { cle: 'tous', libelle: 'Tous' },
] as const;

type Vue = (typeof VUES)[number]['cle'];

const PASTILLES: Record<EtatLoyer, { libelle: string; classe: string; icone: string }> = {
  retard_grave: { libelle: 'Retard important', classe: 'paiement-grave', icone: 'ph-warning-octagon' },
  retard: { libelle: 'En retard', classe: 'paiement-retard', icone: 'ph-warning-circle' },
  proche: { libelle: 'Échéance proche', classe: 'paiement-proche', icone: 'ph-clock-countdown' },
  a_echoir: { libelle: 'À échoir', classe: 'etat-teinte', icone: 'ph-calendar-blank' },
  payee: { libelle: 'Encaissé', classe: 'paiement-a-jour', icone: 'ph-check-circle' },
  annulee: { libelle: 'Annulé', classe: 'etat-occupe', icone: 'ph-prohibit' },
};

/** Ordre de « À traiter » : le plus urgent d'abord. */
const URGENCE: EtatLoyer[] = ['retard_grave', 'retard', 'proche', 'a_echoir', 'payee', 'annulee'];

const LISERE: Partial<Record<EtatLoyer, string>> = {
  retard_grave: 'retard_grave',
  retard: 'retard',
  proche: 'proche',
  payee: 'a_jour',
};

export default async function Echeances({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const lu = typeof sp.voir === 'string' ? sp.voir : 'a_traiter';
  const vue: Vue = VUES.some((v) => v.cle === lu) ? (lu as Vue) : 'a_traiter';
  const clientFiltre = typeof sp.client === 'string' ? sp.client.slice(0, 40) : undefined;

  const sanity = await serveur();
  const [{ data }, tranches] = await Promise.all([
    sanity
      .from('echeance')
      .select(
        'id, periode_debut, periode_fin, montant_cents, jours_factures, jours_periode, statut, relance_envoyee_le, paye_le, moyen_paiement, note, contrat(reference, client_id, box_id, client(nom, raison_sociale, type), box(code))',
      )
      .order('periode_debut', { ascending: false }),
    chargerTranches(sanity),
  ]);

  const toutes = (data ?? []) as unknown as Echeance[];
  const echeances = clientFiltre ? toutes.filter((e) => e.contrat?.client_id === clientFiltre) : toutes;
  const nomFiltre = clientFiltre
    ? nomClient(toutes.find((e) => e.contrat?.client_id === clientFiltre)?.contrat?.client ?? null)
    : null;
  const aujourdhui = aujourdhuiIso();

  const avecEtat = echeances.map((e) => {
    const liste = tranches.parEcheance.get(e.id) ?? [];
    const regle = liste.reduce((n, t) => n + t.montant_cents, 0);
    return {
      e,
      tranches: liste,
      regle,
      reste: Math.max(0, e.montant_cents - regle),
      etat: etatLoyer({ ...e, regle_cents: regle }, aujourdhui),
    };
  });
  type AvecEtat = (typeof avecEtat)[number];
  const de = (...etats: EtatLoyer[]) => avecEtat.filter((x) => etats.includes(x.etat));
  const reste = (liste: AvecEtat[]) => liste.reduce((n, x) => n + x.reste, 0);

  const enRetard = de('retard', 'retard_grave');
  const graves = de('retard_grave');
  const proches = de('proche');
  const aEchoir = de('a_echoir');
  const payees = de('payee');
  const annulees = de('annulee');
  const aRelancer = enRetard.filter(({ e }) => !e.relance_envoyee_le).length;
  // Encaissé : les loyers soldés, plus les tranches déjà reçues sur ceux qui restent dus.
  const encaisse =
    payees.reduce((n, { e }) => n + e.montant_cents, 0) +
    avecEtat.filter((x) => x.e.statut === 'due').reduce((n, x) => n + x.regle, 0);
  const acomptes = avecEtat.filter((x) => x.e.statut === 'due' && x.regle > 0).length;

  const compte: Record<Vue, number> = {
    a_traiter: enRetard.length + proches.length + aEchoir.length,
    payee: payees.length,
    annulee: annulees.length,
    tous: avecEtat.length,
  };

  const lienVue = (cle: Vue) => {
    const q = new URLSearchParams();
    if (cle !== 'a_traiter') q.set('voir', cle);
    if (clientFiltre) q.set('client', clientFiltre);
    const t = q.toString();
    return t ? `/echeances?${t}` : '/echeances';
  };

  const visibles = avecEtat
    .filter(({ etat }) =>
      vue === 'tous'
        ? true
        : vue === 'a_traiter'
          ? ['retard_grave', 'retard', 'proche', 'a_echoir'].includes(etat)
          : etat === vue,
    )
    .sort((x, y) => {
      // À traiter : le plus urgent d'abord, puis du plus ancien au plus récent.
      if (vue === 'a_traiter') {
        if (x.etat !== y.etat) return URGENCE.indexOf(x.etat) - URGENCE.indexOf(y.etat);
        return x.e.periode_debut < y.e.periode_debut ? -1 : 1;
      }
      return x.e.periode_debut < y.e.periode_debut ? 1 : -1;
    });

  return (
    <Cadre actif="/echeances">
      <header className="entete-page">
        <div>
          <h1 className="titre-page">Loyers</h1>
          <p className="sous-titre">
            Dus d’avance, au mois ; au prorata quand un contrat commence ou se termine en cours de mois. Ce sont des
            loyers internes, pas des factures.
          </p>
        </div>
      </header>

      {clientFiltre ? (
        <p className="filtre-actif">
          Loyers de <strong>{nomFiltre}</strong> ·{' '}
          <Link href={vue === 'a_traiter' ? '/echeances' : `/echeances?voir=${vue}`}>Voir tous les clients</Link>
        </p>
      ) : null}

      <section className="section" aria-label="Résumé">
        <div className="chiffres">
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--erreur)' }} aria-hidden="true" />
              En retard
            </span>
            <span className="chiffre-valeur" style={enRetard.length ? { color: 'var(--erreur)' } : undefined}>
              {euros(reste(enRetard))}
            </span>
            <span className="chiffre-detail">
              {enRetard.length} loyer{enRetard.length > 1 ? 's' : ''}
              {graves.length ? ` · ${graves.length} à plus de ${JOURS_RETARD_GRAVE} j` : ''}
              {aRelancer ? ` · ${aRelancer} à relancer` : ''}
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--bientot)' }} aria-hidden="true" />
              Sous {JOURS_ALERTE} jours
            </span>
            <span className="chiffre-valeur" style={proches.length ? { color: 'var(--bientot-texte)' } : undefined}>
              {euros(reste(proches))}
            </span>
            <span className="chiffre-detail">
              {proches.length} loyer{proches.length > 1 ? 's' : ''} à échéance proche
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--teinte)' }} aria-hidden="true" />À échoir
            </span>
            <span className="chiffre-valeur">{euros(reste(aEchoir))}</span>
            <span className="chiffre-detail">
              {aEchoir.length} loyer{aEchoir.length > 1 ? 's' : ''}
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--libre)' }} aria-hidden="true" />
              Encaissé
            </span>
            <span className="chiffre-valeur">{euros(encaisse)}</span>
            <span className="chiffre-detail">
              {payees.length} loyer{payees.length > 1 ? 's' : ''} soldé{payees.length > 1 ? 's' : ''}
              {acomptes ? ` · ${acomptes} acompte${acomptes > 1 ? 's' : ''}` : ''}
            </span>
          </div>
        </div>
      </section>

      <section className="section carte" aria-labelledby="titre-mois">
        <h2 className="carte-titre" id="titre-mois">
          Chaque mois
        </h2>
        <p className="section-note">
          Générez les loyers manquants de tous les contrats jusqu’à la fin du mois (relancer deux fois ne crée rien
          en double), puis relancez les retards : un e-mail par loyer, {DELAI_DE_GRACE} jours après la fin de période,
          une seule fois. Les deux se font aussi d’eux-mêmes chaque matin, et l’équipe reçoit un point des retards
          quand il y a du nouveau. Un loyer peut se régler en une ou plusieurs tranches.
        </p>
        <div className="barre-actions">
          <GenererEcheances action={genererEcheances} />
          <LancerRelances action={lancerRelances} nombreEnRetard={aRelancer} />
        </div>
      </section>

      <section className="section" aria-labelledby="titre-loyers">
        <div className="section-entete">
          <h2 className="section-titre" id="titre-loyers">
            Détail
          </h2>
          <nav className="segments" aria-label="Loyers affichés">
            {VUES.map((v) => (
              <Link
                key={v.cle}
                href={lienVue(v.cle)}
                aria-current={vue === v.cle ? 'page' : undefined}
              >
                {v.libelle}
                <span className="compte-seg">{compte[v.cle]}</span>
              </Link>
            ))}
          </nav>
        </div>

        {echeances.length === 0 ? (
          <div className="vide">
            <i className="ph ph-receipt vide-icone" aria-hidden="true" />
            <h3 className="vide-titre">Aucun loyer calculé</h3>
            <p className="vide-texte">
              Les loyers se calculent à partir des <Link href="/contrats">contrats</Link>. Une fois un contrat créé,
              utilisez « Générer les loyers manquants ».
            </p>
          </div>
        ) : (
          <ul className="liste">
            {visibles.length === 0 ? (
              <li className="liste-vide">
                {vue === 'a_traiter' ? 'Rien à traiter : tous les loyers échus sont encaissés.' : 'Aucun loyer ici.'}
              </li>
            ) : (
              visibles.map(({ e, etat, tranches: recues, regle, reste: du }) => {
                const pastille = PASTILLES[etat];
                const prorata = e.jours_factures !== e.jours_periode;
                const enRetardIci = etat === 'retard' || etat === 'retard_grave';
                const detail = [
                  e.contrat?.box?.code ? `Box ${e.contrat.box.code}` : null,
                  libellePeriode(e.periode_debut, e.periode_fin, e.jours_periode),
                  prorata ? `prorata ${e.jours_factures} j sur ${e.jours_periode}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const suite =
                  etat === 'payee'
                    ? `Encaissé le ${dateCourte(e.paye_le)}${e.moyen_paiement ? ` · ${e.moyen_paiement}` : ''}${recues.length > 1 ? ` · en ${recues.length} tranches` : ''}`
                    : enRetardIci
                      ? [
                          `Échu le ${dateCourte(e.periode_fin)}, il y a ${joursDeRetard(e, aujourdhui)} j`,
                          e.relance_envoyee_le ? `relancé le ${dateCourte(e.relance_envoyee_le)}` : 'pas encore relancé',
                        ].join(' · ')
                      : `À régler avant le ${dateCourte(e.periode_fin)}`;
                return (
                  <li className="rangee" key={e.id} data-paiement={LISERE[etat]}>
                    <span>
                      <span className="rangee-titre">
                        {e.contrat?.client_id && !clientFiltre ? (
                          <Link href={`/echeances?voir=tous&client=${e.contrat.client_id}`}>
                            {nomClient(e.contrat?.client ?? null)}
                          </Link>
                        ) : (
                          nomClient(e.contrat?.client ?? null)
                        )}
                      </span>
                      <span className="rangee-detail">{detail}</span>
                      <span className="rangee-detail">{[suite, e.note].filter(Boolean).join(' · ')}</span>
                      {recues.length > 0 ? (
                        <ul className="tranches" aria-label="Tranches reçues">
                          {recues.map((t) => (
                            <li key={t.id}>
                              <span>
                                <i className="ph ph-coins" aria-hidden="true" /> {euros(t.montant_cents)} reçus le{' '}
                                {dateCourte(t.paye_le)}
                                {t.moyen_paiement ? ` · ${t.moyen_paiement}` : ''}
                              </span>
                              {tranches.disponible ? (
                                <RetirerTranche trancheId={t.id} libelle={`${euros(t.montant_cents)} du ${dateCourte(t.paye_le)}`} />
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </span>
                    <span className="rangee-fin rangee-fin-pile">
                      {regle > 0 && e.statut === 'due' ? (
                        <>
                          <span className="rangee-valeur">Reste {euros(du)}</span>
                          <span className="rangee-detail">
                            <span
                              className="jauge-reglement"
                              role="img"
                              aria-label={`${euros(regle)} reçus sur ${euros(e.montant_cents)}`}
                            >
                              <span style={{ width: `${Math.round((regle / e.montant_cents) * 100)}%` }} />
                            </span>{' '}
                            sur {euros(e.montant_cents)}
                          </span>
                        </>
                      ) : (
                        <span className="rangee-valeur">{euros(e.montant_cents)}</span>
                      )}
                      <span className={`pastille pastille-paiement ${pastille.classe}`}>
                        <i className={`ph-fill ${pastille.icone}`} aria-hidden="true" />
                        {pastille.libelle}
                      </span>
                    </span>
                    {e.statut === 'due' ? (
                      <div className="rangee-pied rangee-actions">
                        <EncaisserEcheance echeanceId={e.id} resteCents={du} tranchesActives={tranches.disponible} />
                        <AnnulerEcheance echeanceId={e.id} />
                      </div>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        )}
      </section>
    </Cadre>
  );
}
