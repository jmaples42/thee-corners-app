import { createContext, useContext } from 'react';

// Who is signed in, plus how to open profiles, so any header, post or comment can show an avatar
// and make it tappable without every screen passing it down.
export interface Me {
  uid: string;
  openProfile: () => void;
  // Open a person's profile (yours opens your own, editable one). fallbackName is the handle
  // stored on their post, shown if they have no profile record.
  openPerson: (uid: string, fallbackName?: string) => void;
}
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);
