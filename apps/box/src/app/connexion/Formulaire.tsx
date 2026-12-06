'use client';

/**
 * Connexion en deux volets : le récit à gauche sur le marine, le formulaire à
 * droite sur blanc.
 *
 * Voie principale : adresse et mot de passe. C'est ce qui ouvre le plus vite,
 * et ça ne dépend pas du quota d'envoi d'e-mails.
 *
 * Voie de secours : un lien reçu par e-mail, qui sert aussi de « mot de passe
 * oublié ». Repliée par défaut pour ne pas encombrer l'écran courant.
 *
 * Dans les deux cas, l'écran ne dit jamais si une adresse existe : sinon ce
 * formulaire devient un moyen de savoir qui travaille ici. Les comptes
 * s'ouvrent depuis le tableau de bord Supabase, jamais d'ici.
 */
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { navigateur } from '@/lib/supabase-navigateur';

export default function FormulaireConnexion() {
  const router = useRouter();
  const parametres = useSearchParams();
  const suite = parametres.get('suite') ?? '/';

  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [visible, setVisible] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [lienEnvoye, setLienEnvoye] = useState(false);
  const [secoursOuvert, setSecoursOuvert] = useState(false);

  async function connecter(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setLienEnvoye(false);
    setOccupe(true);

    const { error } = await navigateur().auth.signInWithPassword({
      email: email.trim(),
      password: motDePasse,
    });

    if (error) {
      // Supabase répond « Invalid login credentials » sans distinguer une
      // adresse inconnue d'un mauvais mot de passe. On garde cette indistinction.
      setErreur(
        /invalid login credentials/i.test(error.message)
          ? 'Adresse ou mot de passe incorrect.'
          : error.message,
      );
      setOccupe(false);
      return;
    }

    // refresh() force le proxy à relire la session fraîchement posée en cookie,
    // sans quoi la page d'arrivée redirigerait aussitôt vers la connexion.
    router.replace(suite.startsWith('/') && !suite.startsWith('//') ? suite : '/');
    router.refresh();
  }

  async function envoyerLien() {
    setErreur(null);
    setOccupe(true);

    const { error } = await navigateur().auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirmation?suite=${encodeURIComponent(suite)}`,
        shouldCreateUser: false,
      },
    });

    if (error && !/user not found|signups not allowed/i.test(error.message)) {
      setErreur(error.message);
      setOccupe(false);
      return;
    }
    setOccupe(false);
    setLienEnvoye(true);
  }

  return (
    <main className="connexion-scene">
      <section className="connexion-carte" aria-labelledby="titre-connexion">
        <span className="connexion-icone" aria-hidden="true">
          <i className="ph-fill ph-warehouse" />
        </span>
        <h1 className="connexion-titre" id="titre-connexion">
          Box de stockage
        </h1>
        <p className="connexion-sous">Connectez-vous avec votre compte HGWF Cargo.</p>

        <form onSubmit={connecter} className="connexion-formulaire">
          <div className="liste liste-champs">
            <label className="champ-ligne">
              <span className="masque">Adresse e-mail</span>
              <input
                id="email"
                className="champ champ-nu"
                type="email"
                required
                autoFocus
                autoComplete="username"
                placeholder="Adresse e-mail"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="champ-ligne">
              <span className="masque">Mot de passe</span>
              <input
                id="mdp"
                className="champ champ-nu"
                type={visible ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="Mot de passe"
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                className="bouton-texte champ-ligne-action"
                aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              >
                <i className={`ph ${visible ? 'ph-eye-slash' : 'ph-eye'}`} aria-hidden="true" />
              </button>
            </label>
          </div>

          {erreur ? (
            <p role="alert" className="retour retour-erreur connexion-retour">
              {erreur}
            </p>
          ) : null}
          {lienEnvoye ? (
            <p role="status" className="retour retour-ok connexion-retour">
              Si cette adresse a un accès, un lien de connexion vient d’y être envoyé. Il est valable une heure.
            </p>
          ) : null}

          <button type="submit" className="bouton bouton-grand connexion-bouton" disabled={occupe}>
            {occupe ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>

        <div className="connexion-pied">
          {secoursOuvert ? (
            <>
              <p className="aide">
                Saisissez votre adresse ci-dessus, puis demandez un lien : il ouvre la session sans mot de passe.
              </p>
              <button
                type="button"
                className="bouton bouton-gris"
                onClick={envoyerLien}
                disabled={occupe || !email.trim()}
              >
                <i className="ph ph-envelope-simple" aria-hidden="true" /> Recevoir un lien
              </button>
            </>
          ) : (
            <button type="button" className="bouton-texte" onClick={() => setSecoursOuvert(true)}>
              Mot de passe oublié ou pas encore défini ?
            </button>
          )}
          <p className="aide">Les accès sont ouverts par l’administrateur, pas depuis cet écran.</p>
        </div>
      </section>
    </main>
  );
}
