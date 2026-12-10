import type { LinkMeta } from '../firebase/firestore';
import type { AlbumSeed } from '../screens/CatalogAlbumScreen';

// A drop of a catalog album: no streaming link yet, so the link is an in-app address and the card
// opens the album's page. (Firestore refuses undefined fields, so a missing cover is left out.)
export function catalogDrop(album: AlbumSeed): { link: string; linkMeta: LinkMeta } {
  const link = `corners://album/${album.id}`;
  return {
    link,
    linkMeta: {
      source: 'corners',
      title: album.title,
      channel: album.artist,
      url: link,
      albumId: album.id,
      ...(album.cover ? { thumbnail: album.cover } : {}),
    },
  };
}
