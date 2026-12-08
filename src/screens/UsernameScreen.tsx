import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  SafeAreaView, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import { isUsernameAvailable } from '../firebase/profiles';
import { generateHandle } from '../utils/handleGenerator';

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

interface Props {
  onSubmit: (username: string) => void;
}

export default function UsernameScreen({ onSubmit }: Props) {
  // We hand people a handle so nobody has to invent one; they can keep it, shuffle, or type their own.
  const [username, setUsername] = useState(() => generateHandle());
  const [typed, setTyped] = useState(false); // true once the person has edited it themselves
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (t: string) => {
    setUsername(t.toLowerCase().replace(/[^a-z0-9_]/g, ''));
    setTyped(true);
    if (error) setError('');
  };

  const shuffle = () => {
    setUsername(generateHandle());
    setTyped(false);
    setError('');
  };

  const handleContinue = async () => {
    if (!USERNAME_RE.test(username)) {
      setError('3-20 characters: lowercase letters, numbers, underscore.');
      return;
    }
    setLoading(true);
    try {
      let chosen = username;
      if (!(await isUsernameAvailable(db, chosen))) {
        if (typed) {
          setError('That handle is taken. Try another, or shuffle for one we pick.');
          return;
        }
        // A suggestion that happens to be taken: quietly find one that is free.
        let found = false;
        for (let i = 0; i < 8 && !found; i++) {
          chosen = generateHandle();
          found = await isUsernameAvailable(db, chosen);
        }
        if (!found) {
          setError('Could not find a free handle. Try shuffling again.');
          return;
        }
        setUsername(chosen);
      }
      onSubmit(chosen);
    } catch {
      setError('Could not check that username. Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.inner}>
        <View style={s.header}>
          <Text style={s.title}>Here's your</Text>
          <Text style={s.titleItalic}>handle.</Text>
          <View style={s.rule} />
          <Text style={s.sub}>THIS IS HOW OTHERS WILL SEE YOU</Text>
          <Text style={s.hint}>Keep it, shuffle for another, or type your own.</Text>
        </View>

        <View style={s.inputRow}>
          <Text style={s.at}>@</Text>
          <TextInput
            style={s.input}
            value={username}
            onChangeText={handleChange}
            placeholder="your_handle"
            selectTextOnFocus
            placeholderTextColor={Colors.mutedText}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={20}
            onSubmitEditing={handleContinue}
          />
        </View>
        {error ? <Text style={s.error}>{error}</Text> : null}

        <TouchableOpacity style={s.shuffle} onPress={shuffle} disabled={loading} accessibilityLabel="Shuffle handle">
          <Ionicons name="shuffle" size={18} color={Colors.rust} />
          <Text style={s.shuffleText}>SHUFFLE</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.btn} onPress={handleContinue} disabled={loading}>
          {loading ? <ActivityIndicator color={Colors.onRust} /> : <Text style={s.btnText}>{typed ? 'CONTINUE' : 'USE THIS HANDLE'}</Text>}
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  inner: { flex: 1, paddingHorizontal: 32, justifyContent: 'center' },
  header: { marginBottom: 40 },
  title: { fontFamily: Font.body, fontSize: 36, color: Colors.cream },
  titleItalic: { fontFamily: Font.display, fontSize: 42, color: Colors.cream, marginTop: -8 },
  rule: { width: 80, height: 1, backgroundColor: Colors.rust, marginVertical: 14 },
  sub: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  hint: { fontFamily: Font.body, fontSize: 16, color: Colors.mutedText, marginTop: 10 },
  inputRow: {
    flexDirection: 'row', alignItems: 'center',
    borderBottomWidth: 1, borderBottomColor: Colors.border, marginBottom: 12,
  },
  at: { fontFamily: Font.label, fontSize: 20, color: Colors.mutedText, marginRight: 4, paddingBottom: 12 },
  input: {
    flex: 1, fontFamily: Font.label, fontSize: 22, color: Colors.cream, paddingBottom: 12,
  },
  error: { fontFamily: Font.body, fontSize: 15, color: Colors.rust, marginBottom: 12 },
  shuffle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1, borderColor: Colors.rust, paddingVertical: 14, marginTop: 8,
  },
  shuffleText: { fontFamily: Font.label, fontSize: 14, color: Colors.rust, letterSpacing: 1 },
  btn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginTop: 12 },
  btnText: { fontFamily: Font.label, fontSize: 14, color: Colors.onRust, letterSpacing: 1 },
});
