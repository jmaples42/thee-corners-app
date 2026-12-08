import { createContext, useContext } from 'react';

// Who is signed in and how to open their profile, so any header can show their avatar without
// every screen passing it down.
export interface Me { uid: string; openProfile: () => void }
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);
