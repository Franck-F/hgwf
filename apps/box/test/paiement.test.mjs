// État de paiement : d'un loyer, puis d'un client (le pire de ses loyers),
// et les déclencheurs du point quotidien envoyé à l'équipe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  JOURS_ALERTE,
  JOURS_RETARD_GRAVE,
  etatLoyer,
  evenementsDuJour,
  estLundi,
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

test('les phrases redisent l’état en toutes lettres', () => {
  const retard = suiviPaiement([loyer('2026-11-30')], AUJ, true);
  assert.match(phrasePaiement(retard, AUJ), /^1 loyer impayé · reste 79,00\s€ · échu depuis 8 jours · pas encore relancé$/);
  const proche = suiviPaiement([loyer('2026-12-09')], AUJ, true);
  assert.match(phrasePaiement(proche, AUJ), /à régler avant le 9 déc\. \(demain\)$/);
  assert.equal(phrasePaiement(suiviPaiement([], AUJ, false), AUJ), 'Aucun contrat en cours, rien à régler');
});

test('point du jour : seuls les changements du jour déclenchent un envoi hors lundi', () => {
  const ev = evenementsDuJour(
    [
      loyer('2026-12-07'), // passe en retard aujourd'hui
      loyer('2026-11-07'), // passe en retard important aujourd'hui (31 j)
      loyer('2026-12-15'), // entre dans la fenêtre d'alerte (J-7)
      loyer('2026-12-06'), // déjà en retard hier : rien de neuf
      loyer('2026-12-07', 'payee'), // réglé : ignoré
    ],
    AUJ,
  );
  assert.deepEqual(ev, { passesEnRetard: 1, passesEnRetardGrave: 1, entresEnAlerte: 1 });
});

test('lundi, d’après la date parisienne et non le fuseau du serveur', () => {
  assert.equal(estLundi('2026-12-07'), true);
  assert.equal(estLundi('2026-12-08'), false);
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
  assert.match(phrasePaiement(s, AUJ), /^1 loyer impayé · reste 39,00\s€ · 40,00\s€ déjà reçus · échu depuis 8 jours/);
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
