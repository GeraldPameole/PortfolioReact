// Applis construites en 2026 — affichées sur l'accueil et sur /realisations.
// `url` absent = projet pas encore en ligne (affiché « En développement »).
export interface Realisation {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  details: string[];
  stack: string[];
  url?: string;
  image?: string;
  /** Format de la capture : écran de téléphone (portrait) ou d'ordinateur (paysage). */
  imageShape?: 'phone' | 'desktop';
  /** Couleurs de la vignette quand il n'y a pas de capture. */
  bg: string;
  fg: string;
}

export const REALISATIONS: Realisation[] = [
  {
    slug: 'miamove',
    name: 'Miamove',
    tagline: 'Sport et nutrition',
    description: 'Une appli installable sur téléphone qui réunit les séances, les repas et le suivi, sans salle ni régime triste.',
    details: [
      'Séances guidées à la voix, adaptées au matériel et au temps disponible.',
      'Menus calculés selon l’objectif, avec une version antillaise.',
      'Courbe de poids qui réajuste les calories chaque semaine, compteur de pas, mensurations.',
      'Fonctionne hors ligne, sans compte : les données restent sur le téléphone.',
    ],
    stack: ['JavaScript', 'PWA', 'Service worker', 'Vercel'],
    url: 'https://cap92.vercel.app/accueil.html',
    image: '/images/realisations/miamove.webp',
    bg: '#FF8A1F',
    fg: '#14213D',
  },
  {
    slug: 'pianimo',
    name: 'Pianimo',
    tagline: 'Apprendre le piano',
    description: 'Apprendre le piano à deux mains en 12 mois, un morceau à la fois, avec un vrai piano ou un clavier MIDI.',
    details: [
      'L’appli écoute le jeu, au micro ou en MIDI, et montre où poser les doigts.',
      '67 morceaux, 10 minutes par jour.',
      'Gratuit, sans compte et sans publicité.',
    ],
    stack: ['JavaScript', 'Web Audio', 'Web MIDI', 'PWA', 'Vercel'],
    url: 'https://pianimo.vercel.app',
    image: '/images/realisations/pianimo.webp',
    bg: '#1E1B4B',
    fg: '#E9D5FF',
  },
  {
    slug: 'marginalia',
    name: 'Marginalia',
    tagline: 'Bibliothèque sociale',
    description: 'Une bibliothèque numérique et communautaire : on scanne ses livres, on les range, on suit d’autres lecteurs.',
    details: [
      'Catalogue par scan du code-barres, étagères personnelles.',
      'Défis de lecture et fil des lecteurs suivis.',
      'Revente de livres d’occasion entre membres.',
    ],
    stack: ['Expo (iOS, Android)', 'Next.js', 'Supabase', 'TypeScript'],
    image: '/images/realisations/marginalia.webp',
    imageShape: 'desktop',
    bg: '#D9502E',
    fg: '#FBF8F3',
  },
  {
    slug: 'sitebuilder',
    name: 'SiteBuilder',
    tagline: 'Sites pour indépendants',
    description: 'Un constructeur de sites par blocs : choisir un modèle, glisser-déposer, publier.',
    details: [
      'Éditeur glisser-déposer à partir de modèles.',
      'Génération d’un premier site et réécriture des sections par l’IA (Claude).',
      'Envoi d’images et publication en un clic.',
    ],
    stack: ['Next.js', 'Supabase', 'Puck', 'Claude'],
    image: '/images/realisations/sitebuilder.webp',
    imageShape: 'desktop',
    bg: '#1F1D1A',
    fg: '#F6F1E7',
  },
];
