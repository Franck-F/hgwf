// Disponibilité des box : les cas qui se posent au téléphone.
// Lancé par `node --test` : Node lit le TypeScript directement (suppression des types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ajouterJours,
  disponibilite,
  ecartJours,
  libreSurPeriode,
  premierJourLibre,
  segments,
} from '../src/lib/disponibilite.ts';

const BOX = { id: 'b1', statut: 'disponible' };
const AUJ = '2026-12-05';
const c = (id, debut, fin = null) => ({ id, box_id: 'b1', debut, fin });

test('dates : ajout et écart en jours, mois et années traversés', () => {
  assert.equal(ajouterJours('2026-12-30', 3), '2027-01-02');
  assert.equal(ajouterJours('2028-02-28', 1), '2028-02-29');
  assert.equal(ecartJours('2026-12-05', '2027-01-04'), 30);
  assert.equal(ecartJours('2026-12-05', '2026-12-01'), -4);
});

test('sans contrat : libre, sans limite', () => {
  const d = disponibilite(BOX, [], AUJ);
  assert.equal(d.etat, 'libre');
  assert.equal(d.libreJusquAu, null);
  assert.equal(d.enCours, null);
});

test('contrat sans date de sortie : occupé, pas de date de libération', () => {
  const d = disponibilite(BOX, [c('k1', '2026-01-10')], AUJ);
  assert.equal(d.etat, 'occupe');
  assert.equal(d.libreLe, null);
  assert.equal(d.enCours?.id, 'k1');
});

test('sortie sous 30 jours : se libère bientôt, avec la date', () => {
  const d = disponibilite(BOX, [c('k1', '2026-01-10', '2026-12-20')], AUJ);
  assert.equal(d.etat, 'bientot');
  assert.equal(d.libreLe, '2026-12-20');
});

test('sortie lointaine : occupé, mais la date est connue', () => {
  const d = disponibilite(BOX, [c('k1', '2026-01-10', '2027-03-01')], AUJ);
  assert.equal(d.etat, 'occupe');
  assert.equal(d.libreLe, '2027-03-01');
});

test('le jour de sortie, le box est de nouveau louable', () => {
  const d = disponibilite(BOX, [c('k1', '2026-01-10', AUJ)], AUJ);
  assert.equal(d.etat, 'libre');
});

test('un contrat qui commence bientôt rend le box réservé, pas occupé', () => {
  const d = disponibilite(BOX, [c('k1', '2026-12-12')], AUJ);
  assert.equal(d.etat, 'reserve');
  assert.equal(d.libreJusquAu, '2026-12-12');
  assert.equal(d.prochain?.id, 'k1');
});

test('un contrat lointain laisse le box libre, jusqu’à une date', () => {
  const d = disponibilite(BOX, [c('k1', '2027-02-15')], AUJ);
  assert.equal(d.etat, 'libre');
  assert.equal(d.libreJusquAu, '2027-02-15');
});

test('contrats enchaînés le même jour : jamais libre entre les deux', () => {
  const contrats = [c('k1', '2026-06-01', '2026-12-10'), c('k2', '2026-12-10', '2027-04-01')];
  const d = disponibilite(BOX, contrats, AUJ);
  assert.equal(d.etat, 'occupe');
  assert.equal(d.libreLe, '2027-04-01');
  assert.equal(premierJourLibre(contrats, AUJ), '2027-04-01');
});

test('en maintenance : hors service, même sans contrat', () => {
  const d = disponibilite({ id: 'b1', statut: 'maintenance' }, [], AUJ);
  assert.equal(d.etat, 'hors_service');
});

test('période libre : bornes [début, fin) comme la base', () => {
  const contrats = [c('k1', '2026-12-01', '2026-12-20')];
  assert.equal(libreSurPeriode(contrats, '2026-12-20', null), true);
  assert.equal(libreSurPeriode(contrats, '2026-11-01', '2026-12-01'), true);
  assert.equal(libreSurPeriode(contrats, '2026-11-01', '2026-12-02'), false);
  assert.equal(libreSurPeriode([c('k2', '2027-01-01')], '2026-12-10', null), false);
  assert.equal(libreSurPeriode([c('k2', '2027-01-01')], '2026-12-10', '2027-01-01'), true);
});

test('frise : positions en fractions, débordements signalés', () => {
  const s = segments([c('k1', '2026-11-01', '2026-12-15'), c('k2', '2026-12-25')], '2026-12-05', '2027-01-04');
  assert.equal(s.length, 2);
  assert.equal(s[0].gauche, 0);
  assert.equal(s[0].largeur, 10 / 30);
  assert.equal(s[0].coupeAvant, true);
  assert.equal(s[0].coupeApres, false);
  assert.equal(s[1].gauche, 20 / 30);
  assert.equal(s[1].coupeApres, true);
});
