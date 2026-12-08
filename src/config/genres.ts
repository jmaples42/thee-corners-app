// The genres people pick at sign-up and on their profile. profile.genres stores the slug.
export const GENRES = [
  { slug: 'metal', label: 'Metal', adj: 'unrelenting' },
  { slug: 'doom', label: 'Doom', adj: 'glacial' },
  { slug: 'shoegaze', label: 'Shoegaze', adj: 'oceanic' },
  { slug: 'alt-country', label: 'Alt-Country', adj: 'lonesome' },
  { slug: 'punk', label: 'Punk', adj: 'refusal' },
  { slug: 'psych', label: 'Psych', adj: 'dissolving' },
  { slug: 'americana', label: 'Americana', adj: 'worn-in' },
  { slug: 'noise', label: 'Noise', adj: 'brutal' },
];

export const genreLabel = (slug: string) => GENRES.find(g => g.slug === slug)?.label ?? slug;
