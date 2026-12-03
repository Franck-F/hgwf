// Poids déclaré par le client, en kilos (champ `poidsKg` de la demande, depuis
// le 03/12/2026).
//
// Le formulaire du site envoie un nombre, ou null quand le champ est vide ; une
// chaîne « 12,5 » ou « 1 200 » est admise pour les appels faits à la main.
// Absent, illisible ou hors bornes, il vaut undefined et rien n'est écrit. Le
// champ est facultatif, sauf en fret aérien (voir estAerien et creerDemande).
//
// Mêmes bornes que le formulaire (apps/web/src/components/devis/DevisWizard.tsx).
export const POIDS_MAX_KG = 100_000;

export function lirePoids(valeur) {
  let n;
  if (typeof valeur === 'number') n = valeur;
  else if (typeof valeur === 'string') {
    const t = valeur.replace(/[\s  ]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
    n = Number(t);
  } else return undefined;
  if (!Number.isFinite(n)) return undefined;
  const arrondi = Math.round(n * 10) / 10;
  return arrondi > 0 && arrondi <= POIDS_MAX_KG ? arrondi : undefined;
}

// Fret aérien (« Fret aérien », « Air freight ») : le prix se fait au kilo, le
// poids y est obligatoire. Même reconnaissance que le formulaire (estAerien
// dans DevisWizard.tsx) : les types viennent du Studio, d'où les mots-clés.
export function estAerien(typeEnvoi) {
  return /a[ée]rien|\bair\b/i.test(String(typeEnvoi ?? ''));
}

// Règle appliquée par l'API (depuis le 03/12/2026) : une demande du formulaire
// de devis — reconnue au volume qu'elle envoie toujours — en fret aérien doit
// porter un poids lisible, sinon 422. Le formulaire de contact passe par la
// même route sans champ poids : il n'est pas concerné, même si un sujet saisi
// dans le Studio évoquait l'aérien.
export function poidsExigeManquant(corps) {
  const duFormulaireDevis = corps?.volume !== undefined;
  return duFormulaireDevis && estAerien(corps?.typeEnvoi) && lirePoids(corps?.poids) === undefined;
}

/** « 1 250 kg », « 12,5 kg » : séparateur de milliers et virgule à la française. */
export function formaterPoids(kg) {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(kg)} kg`;
}
