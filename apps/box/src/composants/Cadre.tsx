import Link from 'next/link';
import { redirect } from 'next/navigation';
import { serveur } from '@/lib/supabase-serveur';
import { chargerAlertes } from '@/lib/suivi';
import Cloche from './Cloche';

/**
 * Structure commune, à la manière d'une app Apple :
 *   - sur ordinateur, une barre latérale translucide, toujours visible, avec
 *     une icône ET un libellé par rubrique ;
 *   - sur téléphone, une barre d'onglets en bas, à portée du pouce, dont
 *     l'onglet actif passe en icône pleine.
 *
 * Les rubriques portent le nom de ce qu'elles contiennent (« Disponibilité »,
 * « Loyers ») plutôt qu'un « Accueil » qui ne dit rien. La sortie vit avec le
 * compte : en bas de la barre latérale, et en pied de page sur téléphone.
 *
 * La cloche (en haut de la barre latérale, en haut à droite sur téléphone)
 * porte le nombre de clients en retard ou dus dans la semaine, sur chaque
 * écran : le rappel est visible sans avoir à aller le chercher.
 */

const ONGLETS = [
  { href: '/', libelle: 'Disponibilité', icone: 'ph-squares-four' },
  { href: '/contrats', libelle: 'Contrats', icone: 'ph-file-text' },
  { href: '/clients', libelle: 'Clients', icone: 'ph-users' },
  { href: '/echeances', libelle: 'Loyers', icone: 'ph-receipt' },
  { href: '/parametrage', libelle: 'Parc', icone: 'ph-warehouse' },
];

async function seDeconnecter() {
  'use server';
  const client = await serveur();
  await client.auth.signOut();
  redirect('/connexion');
}

export default async function Cadre({
  actif,
  children,
}: {
  actif: string;
  children: React.ReactNode;
}) {
  const client = await serveur();
  const [
    {
      data: { user },
    },
    alertes,
  ] = await Promise.all([client.auth.getUser(), chargerAlertes(client)]);

  return (
    <div className="app">
      <aside className="laterale">
        <div className="laterale-tete">
          <Link href="/" className="marque">
            <span className="marque-icone" aria-hidden="true">
              <i className="ph-fill ph-warehouse" />
            </span>
            <span>
              <span className="marque-nom">Box de stockage</span>
              <span className="marque-sous">HGWF Cargo</span>
            </span>
          </Link>
          <Cloche id="alertes-laterale" alertes={alertes} />
        </div>

        <nav aria-label="Rubriques">
          <ul className="nav">
            {ONGLETS.map((o) => (
              <li key={o.href}>
                <Link href={o.href} aria-current={actif === o.href ? 'page' : undefined}>
                  <i className={`ph ${o.icone}`} aria-hidden="true" />
                  {o.libelle}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="nav-compte">
          <span className="nav-compte-email" title={user?.email ?? undefined}>
            {user?.email}
          </span>
          <form action={seDeconnecter}>
            <button className="bouton-texte" type="submit">
              Se déconnecter
            </button>
          </form>
        </div>
      </aside>

      <main className="contenu">
        <div className="cloche-mobile">
          <Cloche id="alertes-mobile" alertes={alertes} />
        </div>
        <div className="contenu-interieur">
          {children}

          <div className="compte-mobile">
            <span className="nav-compte-email">{user?.email}</span>
            <form action={seDeconnecter}>
              <button className="bouton-texte" type="submit">
                Se déconnecter
              </button>
            </form>
          </div>
        </div>
      </main>

      <nav className="onglets" aria-label="Rubriques">
        {ONGLETS.map((o) => {
          const courant = actif === o.href;
          return (
            <Link key={o.href} href={o.href} aria-current={courant ? 'page' : undefined}>
              <i className={`${courant ? 'ph-fill' : 'ph'} ${o.icone}`} aria-hidden="true" />
              {o.libelle}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
