import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import { isUsernameAvailable, USERNAME_RE } from '../firebase/profiles';
import { generateHandle } from '../utils/handleGenerator';

// One way to choose a handle, used at sign-up and when changing it: we offer a generated one,
// the person can shuffle for another or type their own, and every candidate is checked against
// the handle reservations as they go so duplicates are caught before saving.
export type HandleStatus = 'checking' | 'available' | 'taken' | 'invalid' | 'same' | 'error';

export function useHandleChoice(currentHandle?: string) {
  const [username, setUsername] = useState(() => generateHandle());
  const [typed, setTyped] = useState(false); // true once the person has edited it themselves
  const [status, setStatus] = useState<HandleStatus>('checking');

  useEffect(() => {
    if (!USERNAME_RE.test(username)) { setStatus('invalid'); return; }
    if (currentHandle && username === currentHandle) { setStatus('same'); return; }
    setStatus('checking');
    let live = true;
    const t = setTimeout(async () => {
      try {
        const free = await isUsernameAvailable(db, username);
        if (!live) return;
        if (free) setStatus('available');
        else if (!typed) setUsername(generateHandle()); // a taken suggestion is quietly replaced
        else setStatus('taken');
      } catch {
        if (live) setStatus('error');
      }
    }, typed ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [username, typed, currentHandle]);

  return {
    username,
    typed,
    status,
    // Saving is allowed once it checked out; if the check itself failed the save re-checks.
    canSave: status === 'available' || status === 'error',
    onChangeText: (t: string) => { setUsername(t.toLowerCase().replace(/[^a-z0-9_]/g, '')); setTyped(true); },
    shuffle: () => { setUsername(generateHandle()); setTyped(false); },
  };
}

export type HandleChoice = ReturnType<typeof useHandleChoice>;

export function HandleField({ choice, disabled }: { choice: HandleChoice; disabled?: boolean }) {
  const { username, status } = choice;
  const note: { text: string; color: string } | null =
    status === 'checking' ? { text: 'Checking…', color: Colors.mutedText }
    : status === 'available' ? { text: '✓ Available', color: Colors.olive }
    : status === 'taken' ? { text: 'That handle is taken. Try another, or shuffle.', color: Colors.rust }
    : status === 'same' ? { text: "That's your current handle.", color: Colors.mutedText }
    : status === 'error' ? { text: "Couldn't check that one. You can still try it.", color: Colors.mutedText }
    : username.length > 0 ? { text: '3-20 characters: lowercase letters, numbers, underscore.', color: Colors.rust }
    : null;

  return (
    <View>
      <View style={s.inputRow}>
        <Text style={s.at}>@</Text>
        <TextInput
          style={s.input}
          value={username}
          onChangeText={choice.onChangeText}
          placeholder="your_handle"
          placeholderTextColor={Colors.mutedText}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={20}
          selectTextOnFocus
          editable={!disabled}
        />
      </View>
      <Text style={[s.note, note && { color: note.color }]} accessibilityLiveRegion="polite">{note?.text ?? ' '}</Text>
      <TouchableOpacity style={s.shuffle} onPress={choice.shuffle} disabled={disabled} accessibilityLabel="Shuffle handle">
        <Ionicons name="shuffle" size={18} color={Colors.rust} />
        <Text style={s.shuffleText}>SHUFFLE</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  inputRow: {
    flexDirection: 'row', alignItems: 'center',
    borderBottomWidth: 1, borderBottomColor: Colors.border, marginBottom: 8,
  },
  at: { fontFamily: Font.label, fontSize: 20, color: Colors.mutedText, marginRight: 4, paddingBottom: 12 },
  input: { flex: 1, fontFamily: Font.label, fontSize: 22, color: Colors.cream, paddingBottom: 12 },
  note: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, minHeight: 22, marginBottom: 12 },
  shuffle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1, borderColor: Colors.rust, paddingVertical: 14,
  },
  shuffleText: { fontFamily: Font.label, fontSize: 14, color: Colors.rust, letterSpacing: 1 },
});
