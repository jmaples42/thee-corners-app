import { Alert } from 'react-native';
import type { ReportReason } from '../firebase/reports';

// "Why are you reporting this?": three answers, then it is sent. The caller sends it and the
// result is thanked here, so every report reads the same.
export function promptReport(send: (reason: ReportReason) => Promise<void>) {
  const go = (reason: ReportReason) => () => {
    send(reason)
      .then(() => Alert.alert('Thanks for telling us', "It's hidden for you now, and we'll take a look."))
      .catch(() => Alert.alert("Couldn't send that", 'Check your connection and try again.'));
  };
  Alert.alert('Report this review?', 'Why are you reporting it?', [
    { text: 'Spam', onPress: go('spam') },
    { text: 'Harassment or hate', onPress: go('abuse') },
    { text: 'Something else', onPress: go('other') },
    { text: 'Cancel', style: 'cancel' },
  ]);
}
