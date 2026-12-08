import 'server-only';

/**
 * Point des loyers envoyé à l'équipe (EMAIL_INTERNE) par la tâche du matin :
 * qui est en retard, qui arrive à échéance, ce qui a changé depuis la veille.
 *
 * Il ne part pas tous les jours (voir `evenementsDuJour`) : le lundi pour le
 * point de la semaine, et les autres jours seulement s'il y a du nouveau. Un
 * message quotidien qui ne dit rien finit filtré — et le jour où il dira
 * quelque chose, personne ne le lira.
 *
 * Message interne : il nomme les clients et donne leur téléphone, pour
 * pouvoir appeler sans ouvrir l'application. Il ne part jamais vers un client.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { envoiConfigure, envoyerEmail, gabaritHtml } from './email';
import { aujourdhuiIso } from './echeances';
import {
  JOURS_ALERTE,
  estLundi,
  evenementsDuJour,
  phrasePaiement,
  suiviPaiement,
  type LoyerPourSuivi,
  type SuiviPaiement,
} from './paiement';
import type { Bilan } from './relances';
import { avecTranches, chargerTranches } from './suivi';

export const ADRESSE_APP = process.env.BOX_URL ?? 'https://box.hgwf-cargo.fr';

/** Au-delà, la liste renvoie à l'application : un e-mail n'est pas un tableau de bord. */
const MAX_PAR_SECTION = 20;

export type BilanPoint = { envoye: boolean; message: string };

type LigneLoyer = LoyerPourSuivi & {
  contrat: {
    client_id: string;
    box: { code: string } | null;
    client: { nom: string; raison_sociale: string | null; type: string; telephone: string | null } | null;
  } | null;
};

type Contrat = { client_id: string; debut: string; fin_effective: string | null; fin_prevue: string | null };

const euro = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function dateDuJour(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export async function envoyerPointDuJour(sanity: SupabaseClient, relances: Bilan | null): Promise<BilanPoint> {
  const destinataire = process.env.EMAIL_INTERNE?.trim();
  if (!envoiConfigure() || !destinataire) {
    return { envoye: false, message: 'Envoi non configuré (EMAIL_INTERNE ou Resend absent).' };
  }

  const aujourdhui = aujourdhuiIso();

  const [loyersRep, contratsRep, tranches] = await Promise.all([
    sanity
      .from('echeance')
      .select(
        'id, contrat_id, periode_debut, periode_fin, montant_cents, statut, relance_envoyee_le, paye_le, contrat(client_id, box(code), client(nom, raison_sociale, type, telephone))',
      )
      .neq('statut', 'annulee'),
    sanity.from('contrat').select('client_id, debut, fin_effective, fin_prevue'),
    chargerTranches(sanity),
  ]);

  if (loyersRep.error) return { envoye: false, message: loyersRep.error.message };
  if (contratsRep.error) return { envoye: false, message: contratsRep.error.message };

  const loyers = avecTranches((loyersRep.data ?? []) as unknown as LigneLoyer[], tranches);
  const contrats = (contratsRep.data ?? []) as Contrat[];

  const actifs = new Set(
    contrats
      .filter((c) => {
        const fin = c.fin_effective ?? c.fin_prevue;
        return c.debut <= aujourdhui && (fin === null || fin > aujourdhui);
      })
      .map((c) => c.client_id),
  );

  // Un client, tous ses loyers, tous ses box : l'état est le pire de l'ensemble.
  const parClient = new Map<string, { loyers: LigneLoyer[]; box: Set<string>; fiche: NonNullable<LigneLoyer['contrat']>['client'] }>();
  for (const l of loyers) {
    const id = l.contrat?.client_id;
    if (!id) continue;
    const g = parClient.get(id) ?? { loyers: [], box: new Set<string>(), fiche: l.contrat?.client ?? null };
    g.loyers.push(l);
    if (l.contrat?.box?.code) g.box.add(l.contrat.box.code);
    parClient.set(id, g);
  }

  type Ligne = { id: string; nom: string; box: string[]; tel: string | null; s: SuiviPaiement };
  const lignes: Ligne[] = [...parClient].map(([id, g]) => ({
    id,
    nom: g.fiche ? (g.fiche.type === 'societe' ? (g.fiche.raison_sociale ?? g.fiche.nom) : g.fiche.nom) : 'Client inconnu',
    box: [...g.box].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })),
    tel: g.fiche?.telephone ?? null,
    s: suiviPaiement(g.loyers, aujourdhui, actifs.has(id)),
  }));

  const enRetard = lignes
    .filter((l) => l.s.etat === 'retard' || l.s.etat === 'retard_grave')
    .sort((a, b) => b.s.joursRetardMax - a.s.joursRetardMax);
  const graves = enRetard.filter((l) => l.s.etat === 'retard_grave').length;
  const proches = lignes.filter((l) => l.s.etat === 'proche').sort((a, b) => (a.s.prochaine! < b.s.prochaine! ? -1 : 1));
  // À jour : un box en cours et rien d'échu ni de proche. Un client actif dont
  // aucun loyer n'est encore émis compte aussi comme à jour.
  const etatParClient = new Map(lignes.map((l) => [l.id, l.s.etat]));
  const aJour = [...actifs].filter((id) => (etatParClient.get(id) ?? 'a_jour') === 'a_jour').length;

  const ev = evenementsDuJour(loyers, aujourdhui);
  const envoyees = relances?.envoyees ?? 0;
  const echecs = relances?.echecs ?? 0;
  const changements = ev.passesEnRetard + ev.passesEnRetardGrave + ev.entresEnAlerte + envoyees + echecs;
  const lundi = estLundi(aujourdhui);

  if (changements === 0 && !(lundi && (actifs.size > 0 || enRetard.length > 0))) {
    return { envoye: false, message: 'Rien de neuf aujourd’hui : pas de point envoyé.' };
  }

  const retardCents = enRetard.reduce((n, l) => n + l.s.retardCents, 0);
  const procheCents = proches.reduce((n, l) => n + l.s.procheCents, 0);

  const resume =
    enRetard.length === 0 && proches.length === 0
      ? `Tous les clients sont à jour (${pluriel(aJour, 'client')} avec un box en cours).`
      : [
          enRetard.length
            ? `${pluriel(enRetard.length, 'client')} en retard (${euro(retardCents)})${graves ? `, dont ${graves} depuis plus de 30 jours` : ''}.`
            : 'Aucun retard.',
          proches.length
            ? `${pluriel(proches.length, 'client')} avec une échéance dans les ${JOURS_ALERTE} jours (${euro(procheCents)}).`
            : '',
          `${pluriel(aJour, 'client')} à jour.`,
        ]
          .filter(Boolean)
          .join(' ');

  const nouveautes = [
    ev.passesEnRetard ? `${pluriel(ev.passesEnRetard, 'loyer')} passé${ev.passesEnRetard > 1 ? 's' : ''} en retard` : '',
    ev.passesEnRetardGrave
      ? `${pluriel(ev.passesEnRetardGrave, 'loyer')} en retard depuis plus de 30 jours`
      : '',
    ev.entresEnAlerte ? `${pluriel(ev.entresEnAlerte, 'échéance')} à ${JOURS_ALERTE} jours` : '',
    envoyees ? `${pluriel(envoyees, 'relance')} envoyée${envoyees > 1 ? 's' : ''} aux clients` : '',
    echecs ? `${pluriel(echecs, 'relance')} en échec` : '',
    relances?.sansAdresse ? `${pluriel(relances.sansAdresse, 'loyer')} en retard sans adresse e-mail (à relancer par téléphone)` : '',
  ].filter(Boolean);

  const decrire = (l: Ligne) =>
    `• ${l.nom}${l.box.length ? ` (box ${l.box.join(', ')})` : ''} — ${phrasePaiement(l.s, aujourdhui)}${l.tel ? ` · ${l.tel}` : ''}`;

  const section = (titre: string, liste: Ligne[]) =>
    liste.length
      ? [
          `${titre} :`,
          ...liste.slice(0, MAX_PAR_SECTION).map(decrire),
          ...(liste.length > MAX_PAR_SECTION ? [`… et ${liste.length - MAX_PAR_SECTION} autres, dans l’application.`] : []),
        ]
      : [];

  const paragraphes = [
    resume,
    ...(nouveautes.length ? [`Depuis hier : ${nouveautes.join(' ; ')}.`] : []),
    ...section('En retard', enRetard),
    ...section(`Échéance dans les ${JOURS_ALERTE} jours`, proches),
  ];

  const tableau: [string, string][] = [
    ['En retard', enRetard.length ? `${pluriel(enRetard.length, 'client')} · ${euro(retardCents)}` : 'Aucun'],
    [`Échéance sous ${JOURS_ALERTE} jours`, proches.length ? `${pluriel(proches.length, 'client')} · ${euro(procheCents)}` : 'Aucune'],
    ['À jour', pluriel(aJour, 'client')],
  ];

  const sujet =
    enRetard.length === 0 && proches.length === 0
      ? `Loyers · tout le monde est à jour — ${dateDuJour(aujourdhui)}`
      : `Loyers · ${[
          enRetard.length ? `${enRetard.length} en retard` : '',
          proches.length ? `${proches.length} échéance${proches.length > 1 ? 's' : ''} proche${proches.length > 1 ? 's' : ''}` : '',
        ]
          .filter(Boolean)
          .join(' · ')} — ${dateDuJour(aujourdhui)}`;

  const lien = `${ADRESSE_APP}/clients${enRetard.length ? '?paiement=retard' : proches.length ? '?paiement=proche' : ''}`;

  const resultat = await envoyerEmail({
    to: destinataire,
    subject: sujet,
    text: `${paragraphes.join('\n\n')}\n\n${tableau.map(([c, v]) => `${c} : ${v}`).join('\n')}\n\nSuivi des clients : ${lien}`,
    html: gabaritHtml({
      titre: `Point loyers du ${dateDuJour(aujourdhui)}`,
      paragraphes,
      lignes: tableau,
      bouton: { texte: 'Ouvrir le suivi des clients', url: lien },
    }),
  });

  return resultat.ok
    ? { envoye: true, message: `Point envoyé à l’équipe : ${sujet}` }
    : { envoye: false, message: `Point non envoyé : ${resultat.raison}` };
}
