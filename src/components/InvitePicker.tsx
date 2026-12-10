import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native';
import * as Contacts from 'expo-contacts';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { normalizePhone, formatPhone, phoneOptions } from '../utils/phone';
import { APP_INVITE_URL } from '../config/invite';

export interface Invitee {
  phone: string; // E.164
  name?: string; // from the contact, if picked from contacts
}

// A text message that tells people to look for their invitation (it needs no contacts permission:
// the iOS picker only hands over the one contact that is tapped).
export function sendInviteText(username: string, cornerName: string, phones: string[]) {
  const body = `${username} invited you to "${cornerName}" on Corners. Tap to join: ${APP_INVITE_URL}`;
  Linking.openURL(`sms:${phones.join(',')}&body=${encodeURIComponent(body)}`).catch(console.error);
}

interface Props {
  invitees: Invitee[];
  onChange: (invitees: Invitee[]) => void;
  // How many people can still be added in this go.
  max: number;
  // Numbers that can't be added again: you, and anyone already invited.
  blockedPhones?: string[];
}

// Add people by contact or phone number: the list of chips plus the two ways to add one.
export default function InvitePicker({ invitees, onChange, max, blockedPhones = [] }: Props) {
  const [numberInput, setNumberInput] = useState('');
  const [numberError, setNumberError] = useState('');
  const atLimit = invitees.length >= max;

  const addInvitee = (invitee: Invitee) => {
    if (blockedPhones.includes(invitee.phone)) {
      Alert.alert('Already covered', 'That person is already in this corner, or already invited.');
      return;
    }
    if (invitees.some(i => i.phone === invitee.phone) || invitees.length >= max) return;
    onChange([...invitees, invitee]);
  };

  const addTypedNumber = () => {
    const phone = normalizePhone(numberInput);
    if (!phone) {
      setNumberError('Enter a valid US or Canadian phone number.');
      return;
    }
    setNumberError('');
    addInvitee({ phone });
    setNumberInput('');
  };

  const addFromContacts = async () => {
    try {
      const contact = await Contacts.presentContactPickerAsync();
      if (!contact) return;
      const contactName =
        contact.name || [contact.firstName, contact.lastName].filter(Boolean).join(' ') || 'Contact';
      const options = phoneOptions(contact.phoneNumbers);
      if (options.length === 0) {
        Alert.alert('No usable number', `${contactName} doesn't have a US or Canadian phone number saved.`);
      } else if (options.length === 1) {
        addInvitee({ phone: options[0].phone, name: contactName });
      } else {
        Alert.alert(
          `Which number for ${contactName}?`,
          'Use the one they sign in to Corners with.',
          [
            ...options.slice(0, 4).map(o => ({
              text: `${o.label} · ${formatPhone(o.phone)}`,
              onPress: () => addInvitee({ phone: o.phone, name: contactName }),
            })),
            { text: 'Cancel', style: 'cancel' as const },
          ]
        );
      }
    } catch (e) {
      console.error(e);
      Alert.alert("Couldn't open contacts", 'You can still enter a phone number below.');
    }
  };

  return (
    <View>
      {invitees.map(i => (
        <View key={i.phone} style={s.chip}>
          <View style={{ flex: 1 }}>
            <Text style={s.chipName}>{i.name ?? formatPhone(i.phone)}</Text>
            {i.name ? <Text style={s.chipPhone}>{formatPhone(i.phone)}</Text> : null}
          </View>
          <TouchableOpacity
            onPress={() => onChange(invitees.filter(x => x.phone !== i.phone))}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Remove"
          >
            <Ionicons name="close" size={18} color={Colors.mutedText} />
          </TouchableOpacity>
        </View>
      ))}

      <TouchableOpacity
        style={[s.contactsBtn, atLimit && s.contactsBtnDisabled]}
        onPress={addFromContacts}
        disabled={atLimit}
        activeOpacity={0.8}
      >
        <Ionicons name="person-add-outline" size={16} color={atLimit ? Colors.mutedText : Colors.rust} />
        <Text style={[s.contactsBtnText, atLimit && { color: Colors.mutedText }]}>
          {atLimit ? (max > 0 ? 'THAT’S THE MOST AT ONCE' : 'CORNER IS FULL') : 'ADD FROM CONTACTS'}
        </Text>
      </TouchableOpacity>

      {!atLimit && (
        <>
          <Text style={s.orText}>or enter a number</Text>
          <View style={s.numberRow}>
            <TextInput
              style={s.phoneInput}
              value={numberInput}
              onChangeText={t => { setNumberInput(t); if (numberError) setNumberError(''); }}
              placeholder="(555) 123-4567"
              placeholderTextColor={Colors.mutedText}
              keyboardType="phone-pad"
              onSubmitEditing={addTypedNumber}
            />
            <TouchableOpacity
              style={[s.addBtn, !numberInput.trim() && s.addBtnDisabled]}
              onPress={addTypedNumber}
              disabled={!numberInput.trim()}
            >
              <Text style={s.addBtnText}>ADD</Text>
            </TouchableOpacity>
          </View>
          {numberError ? <Text style={s.errorText}>{numberError}</Text> : null}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  phoneInput: {
    flex: 1,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
    padding: 14, fontFamily: Font.body, fontSize: 16, color: Colors.cream,
  },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
    paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8,
  },
  chipName: { fontFamily: Font.strong, fontSize: 16, color: Colors.cream },
  chipPhone: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, marginTop: 2, letterSpacing: 0.5 },
  contactsBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    borderWidth: 1, borderColor: Colors.rust, paddingVertical: 14, marginTop: 4,
  },
  contactsBtnDisabled: { borderColor: Colors.border },
  contactsBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  orText: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, textAlign: 'center', marginVertical: 14 },
  numberRow: { flexDirection: 'row', gap: 8 },
  addBtn: { backgroundColor: Colors.rust, paddingHorizontal: 18, justifyContent: 'center' },
  addBtnDisabled: { opacity: 0.4 },
  addBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  errorText: { fontFamily: Font.body, fontSize: 14, color: Colors.rust, marginTop: 8 },
});
