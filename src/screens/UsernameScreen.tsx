import React from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  SafeAreaView, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { HandleField, useHandleChoice } from '../components/HandlePicker';

interface Props {
  onSubmit: (username: string) => void;
}

// New accounts start with a generated handle (already checked for availability) so nobody has to
// invent one; they can keep it, shuffle, or type their own.
export default function UsernameScreen({ onSubmit }: Props) {
  const choice = useHandleChoice();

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

        <HandleField choice={choice} />

        <TouchableOpacity
          style={[s.btn, !choice.canSave && s.btnDisabled]}
          onPress={() => onSubmit(choice.username)}
          disabled={!choice.canSave}
        >
          {choice.status === 'checking'
            ? <ActivityIndicator color={Colors.onRust} />
            : <Text style={s.btnText}>{choice.typed ? 'CONTINUE' : 'USE THIS HANDLE'}</Text>}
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
  btn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  btnDisabled: { opacity: 0.4 },
  btnText: { fontFamily: Font.label, fontSize: 14, color: Colors.onRust, letterSpacing: 1 },
});
