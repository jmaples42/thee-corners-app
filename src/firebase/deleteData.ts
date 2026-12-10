import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from './config';

// Asks the server (the deleteMyData function in /functions) to delete the signed-in person's own data.
//   'content': what they made (posts, comments, reviews, collection...), keeping the account
//   'account': all of it and the account itself, including the sign-in
// The server decides who "own" is from their sign-in; nothing here names a person.
export type DeleteMode = 'content' | 'account';

export async function deleteMyData(mode: DeleteMode): Promise<void> {
  const call = httpsCallable<{ mode: DeleteMode }, { ok: boolean }>(getFunctions(app), 'deleteMyData');
  const res = await call({ mode });
  if (!res.data?.ok) throw new Error('delete failed');
}
