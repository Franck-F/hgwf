// Poids déclaré dans le formulaire de devis : lecture bornée, jamais bloquante.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POIDS_MAX_KG, formaterPoids, lirePoids } from '../src/poids.js';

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

test('affichage en kilos, à la française', () => {
  assert.equal(formaterPoids(12.5), '12,5 kg');
  assert.match(formaterPoids(1250), /^1\s250 kg$/u);
});
