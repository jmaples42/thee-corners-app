import { useEffect, useMemo, useState } from 'react';
import { Save, watchMySaves } from '../firebase/saves';

// This person's saves, live, newest first, plus their ids for quick "is this saved?" checks.
const NONE: Save[] = [];
export function useMySaves(uid: string): { saves: Save[]; ids: Set<string>; loaded: boolean } {
  const [state, setState] = useState<{ saves: Save[]; loaded: boolean }>({ saves: NONE, loaded: false });
  useEffect(() => (uid ? watchMySaves(uid, (saves, loaded) => setState({ saves, loaded })) : undefined), [uid]);
  const ids = useMemo(() => new Set(state.saves.map(s => s.id)), [state.saves]);
  return { saves: state.saves, ids, loaded: state.loaded };
}
