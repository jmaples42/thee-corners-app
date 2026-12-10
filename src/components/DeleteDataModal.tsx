import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, Modal, TouchableOpacity, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { deleteMyData, DeleteMode } from '../firebase/deleteData';

interface Props {
  visible: boolean;
  mode: DeleteMode;
  handle: string;
  onClose: () => void;
  // Called once the server has finished; the caller refreshes or signs out.
  onDeleted: (mode: DeleteMode) => void;
}

const COPY: Record<DeleteMode, { title: string; lead: string; goes: string[]; stays: string[]; button: string }> = {
  content: {
    title: 'Delete my content',
    lead: 'This permanently deletes everything you have made in Corners, and cannot be undone.',
    goes: [
      'Your posts in corners and your comments on releases',
      'Your album reviews',
      'Your collection, suggestions, saved releases and taste picks',
      'Your reactions, and your bio and favorite artists',
    ],
    stays: ['Your account, handle and the corners you are in'],
    button: 'DELETE MY CONTENT',
  },
  account: {
    title: 'Delete my account',
    lead: 'This permanently deletes your account and everything you have made in Corners, and cannot be undone.',
    goes: [
      'Everything in "Delete my content"',
      'Your profile, handle and phone number',
      'Your invitations, join requests, blocks and reports',
      'Your place in every corner. A corner passes to its longest-standing member; one with nobody else in it is deleted.',
    ],
    stays: [],
    button: 'DELETE MY ACCOUNT',
  },
};

export default function DeleteDataModal({ visible, mode, handle, onClose, onDeleted }: Props) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (visible) { setTyped(''); setError(''); setBusy(false); } }, [visible, mode]);

  const c = COPY[mode];
  const ready = typed.trim().toLowerCase().replace(/^@/, '') === handle.toLowerCase();

  const run = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      await deleteMyData(mode);
      onDeleted(mode);
    } catch {
      setBusy(false);
      setError("That didn't finish. Nothing more was lost: check your connection and try again.");
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={s.title}>{c.title}</Text>
            <Text style={s.lead}>{c.lead}</Text>
            <Text style={s.label}>WHAT GOES</Text>
            {c.goes.map(t => <Text key={t} style={s.item}>• {t}</Text>)}
            {c.stays.length ? (
              <>
                <Text style={[s.label, { marginTop: 14 }]}>WHAT STAYS</Text>
                {c.stays.map(t => <Text key={t} style={s.item}>• {t}</Text>)}
              </>
            ) : null}
            <Text style={[s.item, { marginTop: 14 }]}>
              Other people's posts that mention you are theirs, and stay.
            </Text>
            <Text style={[s.label, { marginTop: 18 }]}>TYPE YOUR HANDLE, @{handle}, TO CONFIRM</Text>
            <TextInput
              style={s.input}
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              placeholder={`@${handle}`}
              placeholderTextColor={Colors.mutedText}
              accessibilityLabel="Type your handle to confirm"
            />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <TouchableOpacity
              style={[s.danger, (!ready || busy) && s.dangerOff]}
              onPress={run}
              disabled={!ready || busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready || busy }}
            >
              {busy ? <ActivityIndicator color={Colors.cardBg} /> : <Text style={s.dangerText}>{c.button}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={s.cancel} onPress={onClose} disabled={busy} accessibilityRole="button">
              <Text style={s.cancelText}>CANCEL</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: Colors.background, maxHeight: '90%', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 30, borderTopWidth: 2, borderTopColor: Colors.rust },
  title: { fontFamily: Font.display, fontSize: 28, color: Colors.cream, marginBottom: 8 },
  lead: { fontFamily: Font.body, fontSize: 15, color: Colors.cream, lineHeight: 22, marginBottom: 16 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 6 },
  item: { fontFamily: Font.body, fontSize: 14, color: Colors.cream, lineHeight: 20, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: Colors.border, color: Colors.cream, fontFamily: Font.body, fontSize: 16, paddingHorizontal: 12, paddingVertical: 12, marginTop: 4 },
  error: { fontFamily: Font.body, fontSize: 14, color: Colors.rust, marginTop: 10 },
  danger: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginTop: 18 },
  dangerOff: { opacity: 0.35 },
  dangerText: { fontFamily: Font.label, fontSize: 14, color: Colors.cardBg, letterSpacing: 1 },
  cancel: { paddingVertical: 16, alignItems: 'center' },
  cancelText: { fontFamily: Font.label, fontSize: 14, color: Colors.cream, letterSpacing: 1 },
});
