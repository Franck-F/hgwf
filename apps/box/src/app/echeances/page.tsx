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
} from '@/composants/ActionsEcheance';
import { genererEcheances } from './actions';
import { lancerRelances } from './relance';
import { DELAI_DE_GRACE } from '@/lib/relances';
import { dateCourte, euros } from '@/lib/charte';
import { aujourdhuiIso, libellePeriode } from '@/lib/echeances';
import { nomClient } from '@/lib/parc';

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
    box_id?: string;
    client: { nom: string; raison_sociale: string | null; type: string } | null;
    box: { code: string } | null;
  } | null;
};

type Etat = 'retard' | 'a_echoir' | 'payee' | 'annulee';

const VUES = [
  { cle: 'a_traiter', libelle: 'À traiter' },
  { cle: 'payee', libelle: 'Encaissés' },
  { cle: 'annulee', libelle: 'Annulés' },
  { cle: 'tous', libelle: 'Tous' },
] as const;

type Vue = (typeof VUES)[number]['cle'];

const PASTILLES: Record<Etat, { libelle: string; classe: string }> = {
  retard: { libelle: 'En retard', classe: 'etat-erreur' },
  a_echoir: { libelle: 'À échoir', classe: 'etat-teinte' },
  payee: { libelle: 'Encaissé', classe: 'etat-libre' },
  annulee: { libelle: 'Annulé', classe: 'etat-occupe' },
};

export default async function Echeances({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const lu = typeof sp.voir === 'string' ? sp.voir : 'a_traiter';
  const vue: Vue = VUES.some((v) => v.cle === lu) ? (lu as Vue) : 'a_traiter';

  const sanity = await serveur();
  const { data } = await sanity
    .from('echeance')
    .select(
      'id, periode_debut, periode_fin, montant_cents, jours_factures, jours_periode, statut, relance_envoyee_le, paye_le, moyen_paiement, note, contrat(reference, box_id, client(nom, raison_sociale, type), box(code))',
    )
    .order('periode_debut', { ascending: false });

  const echeances = (data ?? []) as unknown as Echeance[];
  const aujourdhui = aujourdhuiIso();

  const etatDe = (e: Echeance): Etat =>
    e.statut === 'payee' ? 'payee' : e.statut === 'annulee' ? 'annulee' : e.periode_fin < aujourdhui ? 'retard' : 'a_echoir';

  const avecEtat = echeances.map((e) => ({ e, etat: etatDe(e) }));
  const de = (etat: Etat) => avecEtat.filter((x) => x.etat === etat);
  const somme = (liste: { e: Echeance }[]) => liste.reduce((n, { e }) => n + e.montant_cents, 0);

  const enRetard = de('retard');
  const aEchoir = de('a_echoir');
  const payees = de('payee');
  const annulees = de('annulee');
  const aRelancer = enRetard.filter(({ e }) => !e.relance_envoyee_le).length;

  const compte: Record<Vue, number> = {
    a_traiter: enRetard.length + aEchoir.length,
    payee: payees.length,
    annulee: annulees.length,
    tous: avecEtat.length,
  };

  const visibles = avecEtat
    .filter(({ etat }) =>
      vue === 'tous' ? true : vue === 'a_traiter' ? etat === 'retard' || etat === 'a_echoir' : etat === vue,
    )
    .sort((x, y) => {
      // À traiter : les retards d'abord, du plus ancien au plus récent.
      if (vue === 'a_traiter') {
        if (x.etat !== y.etat) return x.etat === 'retard' ? -1 : 1;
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

      <section className="section" aria-label="Résumé">
        <div className="chiffres">
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--erreur)' }} aria-hidden="true" />
              En retard
            </span>
            <span className="chiffre-valeur" style={enRetard.length ? { color: 'var(--erreur)' } : undefined}>
              {euros(somme(enRetard))}
            </span>
            <span className="chiffre-detail">
              {enRetard.length} loyer{enRetard.length > 1 ? 's' : ''}
              {aRelancer ? ` · ${aRelancer} à relancer` : ''}
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--teinte)' }} aria-hidden="true" />À échoir
            </span>
            <span className="chiffre-valeur">{euros(somme(aEchoir))}</span>
            <span className="chiffre-detail">
              {aEchoir.length} loyer{aEchoir.length > 1 ? 's' : ''}
            </span>
          </div>
          <div className="chiffre">
            <span className="chiffre-tete">
              <span className="chiffre-point" style={{ background: 'var(--libre)' }} aria-hidden="true" />
              Encaissé
            </span>
            <span className="chiffre-valeur">{euros(somme(payees))}</span>
            <span className="chiffre-detail">
              {payees.length} loyer{payees.length > 1 ? 's' : ''}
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
          une seule fois.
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
                href={v.cle === 'a_traiter' ? '/echeances' : `/echeances?voir=${v.cle}`}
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
                {vue === 'a_traiter' ? 'Rien à traiter : tous les loyers dus sont encaissés.' : 'Aucun loyer ici.'}
              </li>
            ) : (
              visibles.map(({ e, etat }) => {
                const pastille = PASTILLES[etat];
                const prorata = e.jours_factures !== e.jours_periode;
                const detail = [
                  e.contrat?.box?.code ? `Box ${e.contrat.box.code}` : null,
                  libellePeriode(e.periode_debut, e.periode_fin, e.jours_periode),
                  prorata ? `prorata ${e.jours_factures} j sur ${e.jours_periode}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const suite =
                  etat === 'payee'
                    ? `Encaissé le ${dateCourte(e.paye_le)}${e.moyen_paiement ? ` · ${e.moyen_paiement}` : ''}`
                    : etat === 'retard' && e.relance_envoyee_le
                      ? `Relancé le ${dateCourte(e.relance_envoyee_le)}`
                      : etat === 'retard'
                        ? `Échu le ${dateCourte(e.periode_fin)}`
                        : null;
                return (
                  <li className="rangee" key={e.id}>
                    <span>
                      <span className="rangee-titre">{nomClient(e.contrat?.client ?? null)}</span>
                      <span className="rangee-detail">{detail}</span>
                      {suite || e.note ? (
                        <span className="rangee-detail">{[suite, e.note].filter(Boolean).join(' · ')}</span>
                      ) : null}
                    </span>
                    <span className="rangee-fin rangee-fin-pile">
                      <span className="rangee-valeur">{euros(e.montant_cents)}</span>
                      <span className={`pastille ${pastille.classe}`}>{pastille.libelle}</span>
                    </span>
                    {e.statut === 'due' ? (
                      <div className="rangee-pied rangee-actions">
                        <EncaisserEcheance echeanceId={e.id} />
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
