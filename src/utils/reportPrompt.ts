import { Alert } from 'react-native';
import type { ReportReason } from '../firebase/reports';

// "Why are you reporting this?": three answers, then it is sent. The caller sends it and the
// result is thanked here, so every report reads the same. `subject` is what is being reported
// ("review", "message", "person"); `hides` says whether it disappears for the reporter afterwards
// (a person's profile doesn't).
export function promptReport(
  send: (reason: ReportReason) => Promise<void>,
  { subject = 'review', hides = true }: { subject?: string; hides?: boolean } = {},
) {
  const go = (reason: ReportReason) => () => {
    send(reason)
      .then(() => Alert.alert(
        'Thanks for telling us',
        hides ? "It's hidden for you now, and we'll take a look." : "We'll take a look.",
      ))
      .catch(() => Alert.alert("Couldn't send that", 'Check your connection and try again.'));
  };
  Alert.alert(`Report this ${subject}?`, 'Why are you reporting it?', [
    { text: 'Spam', onPress: go('spam') },
    { text: 'Harassment or hate', onPress: go('abuse') },
    { text: 'Something else', onPress: go('other') },
    { text: 'Cancel', style: 'cancel' },
  ]);
}
