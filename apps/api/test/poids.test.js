// Poids déclaré dans le formulaire de devis : lecture bornée, bloquante
// seulement en fret aérien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POIDS_MAX_KG, estAerien, formaterPoids, lirePoids, poidsExigeManquant } from '../src/poids.js';

test('un nombre envoyé par le formulaire est gardé, arrondi au dixième', () => {
  assert.equal(lirePoids(120), 120);
  assert.equal(lirePoids(12.54), 12.5);
  assert.equal(lirePoids(POIDS_MAX_KG), POIDS_MAX_KG);
});

test('une saisie texte à la française est lue', () => {
  assert.equal(lirePoids('12,5'), 12.5);
  assert.equal(lirePoids('1 200'), 1200);
  assert.equal(lirePoids(' 80 '), 80);
});

test('vide, illisible ou hors bornes : rien n’est écrit', () => {
  for (const v of [null, undefined, '', '   ', 'environ 50', '-3', 0, -1, 0.01, POIDS_MAX_KG + 1, NaN, Infinity, '1e5', {}, []]) {
    assert.equal(lirePoids(v), undefined, `valeur ${JSON.stringify(v)}`);
  }
});

test('fret aérien reconnu sur les libellés du Studio, et seulement lui', () => {
  for (const t of ['Fret aérien', 'Fret aerien', 'Air freight', 'AIR']) {
    assert.equal(estAerien(t), true, t);
  }
  for (const t of ['Groupage (LCL)', 'Conteneur complet (FCL)', 'Container transport', 'Demande de devis', 'Repair', 'Fair trade', '', undefined, null]) {
    assert.equal(estAerien(t), false, String(t));
  }
});

test('devis en fret aérien sans poids lisible : refusé', () => {
  const base = { typeEnvoi: 'Fret aérien', volume: '—' };
  for (const poids of [undefined, null, '', 'environ 50', 0, -2]) {
    assert.equal(poidsExigeManquant({ ...base, poids }), true, `poids ${JSON.stringify(poids)}`);
  }
  assert.equal(poidsExigeManquant({ ...base, typeEnvoi: 'Air freight' }), true);
});

test('poids présent, autre type ou formulaire de contact : accepté', () => {
  assert.equal(poidsExigeManquant({ typeEnvoi: 'Fret aérien', volume: '—', poids: 12.5 }), false);
  assert.equal(poidsExigeManquant({ typeEnvoi: 'Fret aérien', volume: '—', poids: '1 200' }), false);
  assert.equal(poidsExigeManquant({ typeEnvoi: 'Groupage (LCL)', volume: '—', poids: null }), false);
  // Le formulaire de contact n'envoie ni volume ni poids.
  assert.equal(poidsExigeManquant({ typeEnvoi: 'Fret aérien' }), false);
  assert.equal(poidsExigeManquant(undefined), false);
});

test('affichage en kilos, à la française', () => {
  assert.equal(formaterPoids(12.5), '12,5 kg');
  assert.match(formaterPoids(1250), /^1\s250 kg$/u);
});
