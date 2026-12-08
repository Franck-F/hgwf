'use client';

/**
 * Un seul formulaire pour déclarer son parc : « 10 box de 6 m² à 89 € par
 * mois ». La taille et son prix se saisissent ici même, et le local aussi tant
 * qu'il n'existe pas. Les codes sont proposés d'office, avec un aperçu.
 */
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { ajouterBox } from '@/app/parametrage/actions';
import ChampAdresse from './ChampAdresse';

export type TailleProposee = { id: string; nom: string; prixCents: number | null; codes: string[] };

function decouper(code: string): { prefixe: string; numero: number } | null {
  const m = /^(.*?)(\d+)$/.exec(code);
  return m ? { prefixe: m[1] ?? '', numero: Number(m[2]) } : null;
}

/** Prochain numéro libre pour un début de code. */
function prochainNumero(codes: string[], prefixe: string): number {
  let max = 0;
  for (const c of codes) {
    const d = decouper(c);
    if (d && d.prefixe === prefixe) max = Math.max(max, d.numero);
  }
  return max + 1;
}

/** Début de code proposé : celui de la taille si elle a déjà des box, sinon la première lettre libre. */
function prefixePropose(tous: string[], taille: TailleProposee | undefined): string {
  const siens = (taille?.codes ?? []).map(decouper).filter(Boolean) as { prefixe: string }[];
  if (siens.length) {
    const compte = new Map<string, number>();
    for (const d of siens) compte.set(d.prefixe, (compte.get(d.prefixe) ?? 0) + 1);
    return [...compte.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  }
  const pris = new Set(tous.map((c) => decouper(c)?.prefixe));
  for (const l of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!pris.has(`${l}-`)) return `${l}-`;
  return 'Z-';
}

function Ajouter() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton" disabled={pending}>
      {pending ? 'Enregistrement…' : 'Ajouter les box'}
    </button>
  );
}

export default function AjoutBox({
  sites,
  tailles,
  codes,
}: {
  sites: { id: string; nom: string }[];
  tailles: TailleProposee[];
  codes: string[];
}) {
  const [resultat, envoyer] = useActionState(ajouterBox, null);
  const formulaire = useRef<HTMLFormElement>(null);
  const [tailleId, setTailleId] = useState(tailles.length ? '' : 'nouvelle');
  const taille = tailles.find((t) => t.id === tailleId);
  const [prefixe, setPrefixe] = useState(() => prefixePropose(codes, undefined));
  const [du, setDu] = useState(() => String(prochainNumero(codes, prefixePropose(codes, undefined))));
  const [nombre, setNombre] = useState('');

  // Nouvelle taille choisie, ou box ajoutés : les codes proposés suivent.
  useEffect(() => {
    const p = prefixePropose(codes, taille);
    setPrefixe(p);
    setDu(String(prochainNumero(codes, p)));
  }, [tailleId, codes]);

  useEffect(() => {
    if (!resultat?.ok) return;
    formulaire.current?.reset();
    setNombre('');
    if (tailleId === 'nouvelle' && tailles.length) setTailleId('');
  }, [resultat]);

  const apercu = useMemo(() => {
    const n = Number(nombre);
    const depart = Number(du);
    if (!prefixe || !Number.isInteger(n) || n < 1 || !Number.isInteger(depart) || depart < 0) return null;
    const largeur = Math.max(2, String(depart + n - 1).length);
    const code = (k: number) => `${prefixe}${String(k).padStart(largeur, '0')}`;
    const premier = code(depart);
    const dernier = code(depart + n - 1);
    const doublon = Array.from({ length: Math.min(n, 300) }, (_, i) => code(depart + i)).find((c) => codes.includes(c));
    return { texte: n > 1 ? `${premier} → ${dernier}` : premier, doublon };
  }, [prefixe, du, nombre, codes]);

  return (
    <form ref={formulaire} action={envoyer} className="carte ajout-box">
      <h2 className="carte-titre">Ajouter des box</h2>

      {sites.length === 0 ? (
        <fieldset className="ajout-groupe">
          <legend>Votre local</legend>
          <input type="hidden" name="site_id" value="nouveau" />
          <div className="grille-fiche">
            <label className="champ-large">
              <span className="etiquette">
                Nom du local<span className="obligatoire"> *</span>
              </span>
              <input className="champ" name="site_nom" required placeholder="Entrepôt principal" />
            </label>
            <div className="champ-large">
              <ChampAdresse nom="adresse" libelle="Adresse" obligatoire />
            </div>
            <label>
              <span className="etiquette">Code postal</span>
              <input className="champ" name="code_postal" />
            </label>
            <label>
              <span className="etiquette">Ville</span>
              <input className="champ" name="ville" />
            </label>
          </div>
        </fieldset>
      ) : sites.length === 1 ? (
        <input type="hidden" name="site_id" value={sites[0]!.id} />
      ) : null}

      <div className="grille-fiche ajout-champs">
        {sites.length > 1 ? (
          <label className="champ-large">
            <span className="etiquette">Local</span>
            <select className="champ" name="site_id" required defaultValue={sites[0]!.id}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nom}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {tailles.length ? (
          <label className="champ-large">
            <span className="etiquette">
              Taille<span className="obligatoire"> *</span>
            </span>
            <select
              className="champ"
              name="categorie_id"
              required
              value={tailleId}
              onChange={(e) => setTailleId(e.target.value)}
            >
              <option value="" disabled>
                Choisir…
              </option>
              {tailles.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                  {t.prixCents !== null ? ` · ${(t.prixCents / 100).toLocaleString('fr-FR')} € / mois` : ''}
                </option>
              ))}
              <option value="nouvelle">+ Nouvelle taille</option>
            </select>
          </label>
        ) : (
          <input type="hidden" name="categorie_id" value="nouvelle" />
        )}

        {tailleId === 'nouvelle' ? (
          <>
            <label>
              <span className="etiquette">
                {tailles.length ? 'Nouvelle taille' : 'Taille'}
                <span className="obligatoire"> *</span>
              </span>
              <input className="champ" name="taille_nom" required placeholder="6 m²" />
            </label>
            <label>
              <span className="etiquette">
                Prix par mois (€)<span className="obligatoire"> *</span>
              </span>
              <input className="champ" name="prix" required inputMode="decimal" placeholder="89" />
            </label>
          </>
        ) : null}

        <label>
          <span className="etiquette">
            Nombre de box<span className="obligatoire"> *</span>
          </span>
          <input
            className="champ"
            name="nombre"
            type="number"
            min={1}
            max={300}
            required
            placeholder="10"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </label>
        <label>
          <span className="etiquette">Étage ou zone</span>
          <input className="champ" name="etage" placeholder="Facultatif" />
        </label>
        <label>
          <span className="etiquette">Début du code</span>
          <input className="champ" name="prefixe" required value={prefixe} onChange={(e) => setPrefixe(e.target.value)} />
        </label>
        <label>
          <span className="etiquette">Premier numéro</span>
          <input
            className="champ"
            name="du"
            type="number"
            min={0}
            required
            value={du}
            onChange={(e) => setDu(e.target.value)}
          />
        </label>
      </div>

      {apercu ? (
        <p className={`ajout-apercu${apercu.doublon ? ' ajout-apercu-erreur' : ''}`} role="status">
          <i className={`ph ${apercu.doublon ? 'ph-warning-circle' : 'ph-squares-four'}`} aria-hidden="true" />
          {apercu.doublon ? `${apercu.doublon} existe déjà` : `Codes : ${apercu.texte}`}
        </p>
      ) : null}

      <div className="barre-actions">
        <Ajouter />
        {resultat ? (
          <span role="status" className={`retour ${resultat.ok ? 'retour-ok' : 'retour-erreur'}`}>
            {resultat.ok ? `✓ ${resultat.message}` : resultat.erreur}
          </span>
        ) : null}
      </div>
    </form>
  );
}
