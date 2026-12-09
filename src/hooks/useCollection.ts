import { useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { subscribeToCollection } from '../firebase/profiles';
import type { CollectionAlbum } from '../firebase/firestore';

// Someone's collection, newest first, kept live so an album you add shows up straight away.
// undefined = still loading. A failed read shows as an empty collection rather than an error.
export function useCollection(uid: string): CollectionAlbum[] | undefined {
  const [albums, setAlbums] = useState<CollectionAlbum[] | undefined>(undefined);
  useEffect(() => {
    setAlbums(undefined);
    return subscribeToCollection(db, uid, setAlbums, () => setAlbums([]));
  }, [uid]);
  return albums;
}
