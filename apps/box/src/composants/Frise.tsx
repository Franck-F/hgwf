import Link from 'next/link';
import type { ContratParc } from '@/lib/parc';
import { JOURS_BIENTOT, ajouterJours, ecartJours, segments } from '@/lib/disponibilite';
import { dateCourte } from '@/lib/charte';

/**
 * Frise d'occupation : une ligne par box, une barre par contrat, sur quelques
 * semaines. On y voit d'un coup d'œil les trous où placer un client, ce qu'un
 * tableau de dates ne montre pas.
 *
 * Couleur des barres, relative à aujourd'hui (pas à la date affichée) :
 * gris pour un contrat en cours, orange s'il se termine sous 30 jours, bleu
 * s'il n'a pas commencé. Le fond vert de la piste, c'est le box libre.
 */

export type LigneFrise = {
  id: string;
  libelle: string;
  href?: string;
  contrats: ContratParc[];
  horsService: boolean;
};

export type GroupeFrise = { titre?: string; lignes: LigneFrise[] };

function classeBarre(c: ContratParc, aujourdhui: string): string {
  if (c.debut > aujourdhui) return 'etat-reserve';
  if (c.fin !== null && c.fin > aujourdhui && ecartJours(aujourdhui, c.fin) <= JOURS_BIENTOT) return 'etat-bientot';
  return '';
}

function reperesMois(debut: string, fin: string): { gauche: number; libelle: string }[] {
  const total = ecartJours(debut, fin);
  const reperes: { gauche: number; libelle: string }[] = [];
  const [a, m] = debut.split('-').map(Number);
  let annee = a ?? 1970;
  let mois = m ?? 1;
  // Le mois de départ est nommé à gauche s'il reste assez de place avant le suivant.
  for (let garde = 0; garde < 24; garde += 1) {
    const premier = `${annee}-${String(mois).padStart(2, '0')}-01`;
    if (premier >= fin) break;
    const position = premier <= debut ? 0 : ecartJours(debut, premier) / total;
    const jours = new Date(Date.UTC(annee, mois - 1, 1));
    const libelle = jours.toLocaleDateString('fr-FR', {
      month: 'short',
      ...(mois === 1 ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
    reperes.push({ gauche: position, libelle: libelle.charAt(0).toUpperCase() + libelle.slice(1) });
    mois += 1;
    if (mois > 12) {
      mois = 1;
      annee += 1;
    }
  }
  // Retire le libellé de départ s'il chevauche le premier vrai changement de mois.
  if (reperes.length > 1 && reperes[0]!.gauche === 0 && reperes[1]!.gauche < 0.07) reperes.shift();
  return reperes;
}

export default function Frise({
  groupes,
  debut,
  jours,
  repere,
  aujourdhui,
}: {
  groupes: GroupeFrise[];
  debut: string;
  jours: number;
  /** Le jour marqué d'un trait rouge : la date affichée. */
  repere: string;
  aujourdhui: string;
}) {
  const fin = ajouterJours(debut, jours);
  const positionRepere = repere >= debut && repere < fin ? ecartJours(debut, repere) / jours : null;
  const trait =
    positionRepere === null ? null : (
      <span className="frise-aujourdhui" style={{ left: `${positionRepere * 100}%` }} aria-hidden="true" />
    );

  return (
    <div className="frise" role="region" aria-label={`Occupation du ${dateCourte(debut)} au ${dateCourte(fin)}`} tabIndex={0}>
      <div className="frise-grille">
        <div className="frise-ligne" aria-hidden="true">
          <span />
          <div className="frise-mois">
            {reperesMois(debut, fin).map((r) => (
              <span key={r.libelle} style={{ left: `${r.gauche * 100}%` }}>
                {r.libelle}
              </span>
            ))}
          </div>
        </div>

        {groupes.map((g, i) => (
          <div key={g.titre ?? i}>
            {g.titre ? <div className="frise-groupe">{g.titre}</div> : null}
            {g.lignes.map((l) => (
              <div className="frise-ligne" key={l.id}>
                <span className="frise-etiquette">{l.href ? <Link href={l.href}>{l.libelle}</Link> : l.libelle}</span>
                <div className={`frise-piste${l.horsService ? ' hors' : ''}`}>
                  {trait}
                  {segments(l.contrats, debut, fin).map((s) => {
                    const c = s.contrat as ContratParc;
                    const periode = `du ${dateCourte(c.debut)} ${c.fin ? `au ${dateCourte(c.fin)}` : 'sans date de fin'}`;
                    return (
                      <span
                        key={c.id}
                        className={[
                          'frise-barre',
                          classeBarre(c, aujourdhui),
                          s.coupeAvant ? 'coupe-avant' : '',
                          s.coupeApres ? 'coupe-apres' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        style={{ left: `${s.gauche * 100}%`, width: `${s.largeur * 100}%` }}
                        title={`${c.client_nom}, ${periode}`}
                      >
                        {c.client_nom}
                        <span className="masque">, {periode}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
