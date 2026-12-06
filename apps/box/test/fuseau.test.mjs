// « Aujourd'hui » se lit à l'heure de Paris, quel que soit le fuseau du serveur
// (Vercel tourne en UTC). Les instants ci-dessous sont donnés en UTC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aujourdhuiIso } from '../src/lib/echeances.ts';

const a = (instantUtc) => aujourdhuiIso(new Date(instantUtc));

test('hiver (UTC+1) : la journée parisienne commence à 23 h UTC', () => {
  assert.equal(a('2026-12-06T22:59:59Z'), '2026-12-06');
  assert.equal(a('2026-12-06T23:00:00Z'), '2026-12-07');
  assert.equal(a('2026-12-06T23:30:00Z'), '2026-12-07');
});

test('été (UTC+2) : la journée parisienne commence à 22 h UTC', () => {
  assert.equal(a('2026-07-14T21:59:59Z'), '2026-07-14');
  assert.equal(a('2026-07-14T22:00:00Z'), '2026-07-15');
});

test('nouvel an : l’année bascule à minuit à Paris, pas à minuit UTC', () => {
  assert.equal(a('2026-12-31T22:59:00Z'), '2026-12-31');
  assert.equal(a('2026-12-31T23:30:00Z'), '2027-01-01');
});

test('changements d’heure de mars et d’octobre', () => {
  // Dernier dimanche de mars 2027 : 28 mars, passage à UTC+2 à 1 h UTC.
  assert.equal(a('2027-03-27T23:30:00Z'), '2027-03-28');
  assert.equal(a('2027-03-28T21:59:00Z'), '2027-03-28');
  assert.equal(a('2027-03-28T22:00:00Z'), '2027-03-29');
  // Dernier dimanche d'octobre 2026 : 25 octobre, retour à UTC+1.
  assert.equal(a('2026-10-24T22:00:00Z'), '2026-10-25');
  assert.equal(a('2026-10-25T22:59:00Z'), '2026-10-25');
  assert.equal(a('2026-10-25T23:00:00Z'), '2026-10-26');
});

test('format toujours AAAA-MM-JJ, sans argument', () => {
  assert.match(aujourdhuiIso(), /^\d{4}-\d{2}-\d{2}$/);
});
