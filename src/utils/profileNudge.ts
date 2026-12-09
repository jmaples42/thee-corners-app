import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PublicProfile } from '../firebase/firestore';

const key = (uid: string) => `nudge:finishProfileSheet:${uid}`;

// The one-time sheet after a drop. It appears at most once per person per device, and only if
// there's something to finish (no bio or no chosen avatar). Deciding is also what spends the
// one showing, so a failed read or a dismissed sheet never brings it back.
export async function shouldOfferFinishProfile(profile: PublicProfile): Promise<boolean> {
  const complete = !!profile.bio?.trim() && !!profile.avatar?.emoji;
  try {
    if (await AsyncStorage.getItem(key(profile.uid))) return false;
    await AsyncStorage.setItem(key(profile.uid), String(Date.now()));
  } catch {
    return false;
  }
  return !complete;
}
