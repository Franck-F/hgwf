// État de paiement : d'un loyer, puis d'un client (le pire de ses loyers),
// et les alertes affichées dans l'outil.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOURS_ALERTE,
  JOURS_RETARD_GRAVE,
  alertes,
  calendrier,
  etatLoyer,
  libelleMois,
  moisParMois,
  phrasePaiement,
  resteDu,
  suiviPaiement,
} from '../src/lib/paiement.ts';

const AUJ = '2026-12-08';

let n = 0;
const loyer = (periode_fin, statut = 'due', extra = {}) => ({
  id: `e-${(n += 1)}`,
  contrat_id: 'k-1',
  periode_debut: `${periode_fin.slice(0, 8)}01`,
  periode_fin,
  montant_cents: 7900,
  statut,
  relance_envoyee_le: null,
  paye_le: null,
  ...extra,
});

test('un loyer réglé ou annulé ne compte jamais comme dû', () => {
  assert.equal(etatLoyer(loyer('2026-10-31', 'payee'), AUJ), 'payee');
  assert.equal(etatLoyer(loyer('2026-10-31', 'annulee'), AUJ), 'annulee');
});

test('échu le dernier jour de période : en retard dès le lendemain, pas le jour même', () => {
  assert.equal(etatLoyer(loyer('2026-12-08'), AUJ), 'proche');
  assert.equal(etatLoyer(loyer('2026-12-07'), AUJ), 'retard');
});

test('fenêtre d’alerte : JOURS_ALERTE jours avant l’échéance, bornes comprises', () => {
  assert.equal(JOURS_ALERTE, 7);
  assert.equal(etatLoyer(loyer('2026-12-15'), AUJ), 'proche');
  assert.equal(etatLoyer(loyer('2026-12-16'), AUJ), 'a_echoir');
});

test('retard important au-delà de JOURS_RETARD_GRAVE jours', () => {
  assert.equal(JOURS_RETARD_GRAVE, 30);
  assert.equal(etatLoyer(loyer('2026-11-08'), AUJ), 'retard'); // 30 jours
  assert.equal(etatLoyer(loyer('2026-11-07'), AUJ), 'retard_grave'); // 31 jours
});

test('le client prend le PIRE de ses loyers : décembre réglé ne rattrape pas novembre', () => {
  const s = suiviPaiement(
    [loyer('2026-11-30'), loyer('2026-12-31', 'payee', { paye_le: '2026-12-02' })],
    AUJ,
    true,
  );
  assert.equal(s.etat, 'retard');
  assert.equal(s.enRetard, 1);
  assert.equal(s.retardCents, 7900);
  assert.equal(s.joursRetardMax, 8);
  assert.equal(s.plusAncienne, '2026-11-30');
  assert.equal(s.dernierReglement, '2026-12-02');
});

test('un retard de plus de 30 jours l’emporte sur un retard récent', () => {
  const s = suiviPaiement([loyer('2026-11-30'), loyer('2026-10-31')], AUJ, true);
  assert.equal(s.etat, 'retard_grave');
  assert.equal(s.enRetard, 2);
  assert.equal(s.retardCents, 15800);
  assert.equal(s.joursRetardMax, 38);
});

test('relances : la plus récente est retenue, les loyers jamais relancés sont comptés', () => {
  const s = suiviPaiement(
    [
      loyer('2026-10-31', 'due', { relance_envoyee_le: '2026-11-05T07:00:00Z' }),
      loyer('2026-11-30'),
    ],
    AUJ,
    true,
  );
  assert.equal(s.derniereRelance, '2026-11-05');
  assert.equal(s.nonRelances, 1);
});

test('échéance proche : montant et date de la prochaine échéance', () => {
  const s = suiviPaiement([loyer('2026-12-12'), loyer('2026-11-30', 'payee')], AUJ, true);
  assert.equal(s.etat, 'proche');
  assert.equal(s.proches, 1);
  assert.equal(s.procheCents, 7900);
  assert.equal(s.prochaine, '2026-12-12');
});

test('deux box chez le même client : les loyers d’une même échéance s’additionnent', () => {
  const s = suiviPaiement(
    [loyer('2026-12-31'), loyer('2026-12-31', 'due', { contrat_id: 'k-2', montant_cents: 12900 })],
    AUJ,
    true,
  );
  assert.equal(s.etat, 'a_jour');
  assert.equal(s.prochaine, '2026-12-31');
  assert.equal(s.prochaineCents, 20800);
});

test('à jour vs sans loyer : ce n’est pas la même chose', () => {
  assert.equal(suiviPaiement([loyer('2026-11-30', 'payee')], AUJ, true).etat, 'a_jour');
  assert.equal(suiviPaiement([loyer('2026-11-30', 'payee')], AUJ, false).etat, 'sans_loyer');
  assert.equal(suiviPaiement([], AUJ, false).etat, 'sans_loyer');
  // Un ancien client parti sans payer reste en retard, contrat terminé ou non.
  assert.equal(suiviPaiement([loyer('2026-11-30')], AUJ, false).etat, 'retard');
});

test('les phrases restent courtes, et vides quand rien n’est à faire', () => {
  const retard = suiviPaiement([loyer('2026-11-30')], AUJ, true);
  assert.match(phrasePaiement(retard), /^79,00\s€ · 8 j de retard$/);
  const relance = suiviPaiement([loyer('2026-11-30', 'due', { relance_envoyee_le: '2026-12-05T07:00:00Z' })], AUJ, true);
  assert.match(phrasePaiement(relance), /^79,00\s€ · 8 j de retard · relancé le 5 déc\.$/);
  const proche = suiviPaiement([loyer('2026-12-09')], AUJ, true);
  assert.match(phrasePaiement(proche), /^79,00\s€ avant le 9 déc\.$/);
  assert.equal(phrasePaiement(suiviPaiement([loyer('2026-11-30', 'payee')], AUJ, true)), '');
  assert.equal(phrasePaiement(suiviPaiement([], AUJ, false)), '');
});

test('alertes : un client par ligne, le plus urgent d’abord, les clients à jour absents', () => {
  const client = (id, nom) => ({ client_id: id, client_nom: nom });
  const liste = alertes(
    [
      { ...loyer('2026-12-12'), ...client('c1', 'Proche') },
      { ...loyer('2026-12-01'), ...client('c2', 'Retard') },
      { ...loyer('2026-11-30'), ...client('c2', 'Retard') },
      { ...loyer('2026-10-31'), ...client('c3', 'Grave') },
      { ...loyer('2026-11-30', 'payee'), ...client('c4', 'À jour') },
      { ...loyer('2027-01-31'), ...client('c5', 'Lointain') },
    ],
    AUJ,
  );
  assert.deepEqual(
    liste.map((a) => [a.nom, a.etat]),
    [
      ['Grave', 'retard_grave'],
      ['Retard', 'retard'],
      ['Proche', 'proche'],
    ],
  );
  assert.match(liste[1].texte, /^158,00\s€ · 8 j de retard$/);
});

test('tranches : un acompte réduit le reste dû mais ne rend pas le client à jour', () => {
  const l = loyer('2026-11-30', 'due', { regle_cents: 4000, dernier_regle_le: '2026-12-03' });
  assert.equal(resteDu(l), 3900);
  const s = suiviPaiement([l], AUJ, true);
  assert.equal(s.etat, 'retard');
  assert.equal(s.retardCents, 3900);
  assert.equal(s.partiels, 1);
  assert.equal(s.acomptesCents, 4000);
  assert.equal(s.dernierReglement, '2026-12-03');
  assert.match(phrasePaiement(s), /^39,00\s€ · 8 j de retard/);
});

test('tranches : l’échéance proche affiche ce qu’il reste, pas le loyer entier', () => {
  const s = suiviPaiement([loyer('2026-12-10', 'due', { regle_cents: 2900 })], AUJ, true);
  assert.equal(s.etat, 'proche');
  assert.equal(s.procheCents, 5000);
});

test('tranches : couvert en totalité, le loyer ne réclame plus rien même avant mise à jour du statut', () => {
  const l = loyer('2026-11-30', 'due', { regle_cents: 7900 });
  assert.equal(etatLoyer(l, AUJ), 'payee');
  assert.equal(suiviPaiement([l], AUJ, true).etat, 'a_jour');
});

test('mois par mois : du plus récent au plus ancien, le pire loyer donne l’état du mois', () => {
  const box = (b, l) => ({ ...l, box: b });
  const mois = moisParMois(
    [
      box('A-01', loyer('2026-10-31', 'payee', { periode_debut: '2026-10-01', paye_le: '2026-10-03' })),
      box('A-01', loyer('2026-11-30', 'payee', { periode_debut: '2026-11-01', paye_le: '2026-12-04' })),
      box('B-01', loyer('2026-11-30', 'due', { periode_debut: '2026-11-01', regle_cents: 2900 })),
      box('A-01', loyer('2026-12-31', 'due', { periode_debut: '2026-12-01' })),
      box('A-01', { ...loyer('2027-01-31', 'due', { periode_debut: '2027-01-01' }), prevu: true }),
    ],
    AUJ,
  );
  assert.deepEqual(
    mois.map((m) => [m.cle, m.etat]),
    [
      ['2027-01', 'prevu'],
      ['2026-12', 'a_payer'],
      ['2026-11', 'retard'],
      ['2026-10', 'paye'],
    ],
  );
  const novembre = mois[2];
  assert.equal(novembre.totalCents, 158_00);
  assert.equal(novembre.resteCents, 50_00);
  assert.equal(novembre.payeEnRetard, true);
  assert.deepEqual(
    novembre.lignes.map((l) => [l.loyer.box, l.etat, l.joursRetardPaiement]),
    [
      ['A-01', 'paye', 4],
      ['B-01', 'retard', 0],
    ],
  );
  assert.equal(mois[3].lignes[0].joursRetardPaiement, 0);
  // Un mois à venir n'est pas encore dû : il ne compte pas dans le reste.
  assert.equal(mois[0].resteCents, 0);
  assert.equal(mois[0].totalCents, 79_00);
});

test('calendrier : douze cases par année, l’année la plus récente d’abord', () => {
  const mois = moisParMois(
    [
      { ...loyer('2025-12-31', 'payee', { periode_debut: '2025-12-15' }), box: 'A-01' },
      { ...loyer('2026-02-28', 'payee', { periode_debut: '2026-02-01' }), box: 'A-01' },
    ],
    AUJ,
  );
  const cal = calendrier(mois);
  assert.deepEqual(cal.map((a) => a.annee), [2026, 2025]);
  assert.equal(cal[0].mois.length, 12);
  assert.equal(cal[0].mois[1]?.cle, '2026-02');
  assert.equal(cal[0].mois[0], null);
  assert.equal(cal[1].mois[11]?.cle, '2025-12');
  assert.deepEqual(calendrier([]), []);
  assert.equal(libelleMois('2026-11'), 'novembre 2026');
});
