import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Image,
  SafeAreaView, KeyboardAvoidingView, Platform, ActivityIndicator, Linking,
} from 'react-native';
import { FirebaseRecaptchaVerifierModal } from 'expo-firebase-recaptcha';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { app } from '../firebase/config';
import { sendVerificationCode, confirmVerificationCode } from '../firebase/auth';
import { PRIVACY_URL, TERMS_URL } from '../config/legal';

interface Props {
  onAuthenticated: (uid: string, phoneNumber: string) => void;
}

export default function AuthScreen({ onAuthenticated }: Props) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const otpRef = useRef<TextInput>(null);
  const recaptchaVerifier = useRef<FirebaseRecaptchaVerifierModal>(null);

  useEffect(() => { track('auth_viewed'); }, []);
  const errorCode = (e: unknown) => String((e as { code?: string })?.code ?? 'unknown');

  const formatPhone = (t: string) => {
    const d = t.replace(/\D/g, '');
    if (d.length <= 3) return d;
    if (d.length <= 6) return `(${d.slice(0,3)}) ${d.slice(3)}`;
    return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6,10)}`;
  };

  const handleSend = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) { setError('Enter a valid 10-digit number'); return; }
    setError(''); setLoading(true);
    try {
      await sendVerificationCode(`+1${digits}`, recaptchaVerifier.current!);
      track('auth_code_sent');
      setStep('otp');
    } catch (e) {
      console.error('sendVerificationCode failed:', e);
      track('auth_code_failed', { reason: errorCode(e) });
      setError('Could not send code. Try again.');
    }
    finally { setLoading(false); }
  };

  const handleOtpChange = (val: string) => {
    setError('');
    setOtp(val.replace(/\D/g, '').slice(0, 6));
  };

  const handleVerify = async (code: string) => {
    if (code.length < 6) { setError('Enter the full 6-digit code'); return; }
    setError(''); setLoading(true);
    try {
      const user = await confirmVerificationCode(code);
      track('auth_verified');
      onAuthenticated(user.uid, user.phoneNumber);
    } catch (e) {
      console.error('confirmVerificationCode failed:', e);
      track('auth_verify_failed', { reason: errorCode(e) });
      setError('Invalid code. Try again.');
    }
    finally { setLoading(false); }
  };

  // iOS offers the code from Messages as a QuickType suggestion (via
  // textContentType="oneTimeCode" below) and fills it into the hidden input
  // in one shot — auto-submit as soon as all 6 digits land, from typing or
  // that autofill.
  useEffect(() => {
    if (otp.length === 6) handleVerify(otp);
  }, [otp]);

  return (
    <SafeAreaView style={s.container}>
      <FirebaseRecaptchaVerifierModal
        ref={recaptchaVerifier}
        firebaseConfig={app.options}
        attemptInvisibleVerification
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.inner}>
        <View style={s.logo}>
          <Image
            source={require('../../assets/logo-lockup.png')}
            style={s.lockup}
            accessibilityRole="image"
            accessibilityLabel="Corners"
          />
          <View style={s.rule} />
          <Text style={s.tagline}>WHERE MUSIC FINDS ITS PEOPLE</Text>
        </View>

        {step === 'phone' ? (
          <View>
            <Text style={s.label}>YOUR NUMBER</Text>
            <View style={s.phoneRow}>
              <View style={s.cc}><Text style={s.ccText}>+1</Text></View>
              <TextInput
                style={s.phoneInput}
                value={phone}
                onChangeText={t => setPhone(formatPhone(t))}
                placeholder="(555) 000-0000"
                placeholderTextColor={Colors.mutedText}
                keyboardType="phone-pad"
                maxLength={14}
                onSubmitEditing={handleSend}
              />
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <TouchableOpacity style={s.btn} onPress={handleSend} disabled={loading}>
              {loading ? <ActivityIndicator color={Colors.onRust} /> : <Text style={s.btnText}>SEND CODE</Text>}
            </TouchableOpacity>
            <Text style={s.disclaimer}>No passwords. No algorithm. Just your number.</Text>
            <Text style={s.legal}>
              By continuing you agree to the{' '}
              <Text style={s.legalLink} onPress={() => Linking.openURL(TERMS_URL).catch(() => {})} accessibilityRole="link">Terms of Service</Text>
              {' '}and the{' '}
              <Text style={s.legalLink} onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})} accessibilityRole="link">Privacy Policy</Text>
              . What you share is yours, and you are responsible for it.
            </Text>
          </View>
        ) : (
          <View>
            <Text style={s.label}>ENTER CODE</Text>
            <Text style={s.sub}>Sent to {phone}</Text>
            <View style={s.otpRow}>
              {[0, 1, 2, 3, 4, 5].map(i => (
                <View key={i} style={s.otpBox}>
                  <Text style={s.otpDigit}>{otp[i] || ''}</Text>
                </View>
              ))}
              <TextInput
                ref={otpRef}
                style={s.otpHiddenInput}
                value={otp}
                onChangeText={handleOtpChange}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                maxLength={6}
                caretHidden
                autoFocus
              />
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <TouchableOpacity style={s.btn} onPress={() => handleVerify(otp)} disabled={loading}>
              {loading ? <ActivityIndicator color={Colors.onRust} /> : <Text style={s.btnText}>VERIFY</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setStep('phone'); setOtp(''); setError(''); }}>
              <Text style={s.back}>← Back</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  legal: { fontFamily: Font.body, fontSize: 12, lineHeight: 18, color: Colors.mutedText, textAlign: 'center', marginTop: 14, paddingHorizontal: 8 },
  legalLink: { color: Colors.rust, textDecorationLine: 'underline' },
  container: { flex: 1, backgroundColor: Colors.background },
  inner: { flex: 1, paddingHorizontal: 32, justifyContent: 'center' },
  logo: { alignItems: 'center', marginBottom: 56 },
  // logo-lockup.png is 3.83:1; @2x/@3x files are picked automatically
  lockup: { width: 215, height: 56, marginBottom: 4 },
  rule: { width: 120, height: 1, backgroundColor: Colors.rust, marginVertical: 12 },
  tagline: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 12 },
  sub: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginBottom: 20, marginTop: -8 },
  phoneRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: Colors.border, marginBottom: 24 },
  cc: { paddingBottom: 12, marginRight: 12, borderRightWidth: 1, borderRightColor: Colors.border, paddingRight: 12, justifyContent: 'center' },
  ccText: { fontFamily: Font.label, fontSize: 16, color: Colors.cream },
  phoneInput: { flex: 1, fontFamily: Font.label, fontSize: 20, color: Colors.cream, paddingBottom: 12 },
  otpRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 24, position: 'relative' },
  otpBox: { width: 44, height: 56, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg, alignItems: 'center', justifyContent: 'center' },
  otpDigit: { fontFamily: Font.label, fontSize: 24, color: Colors.cream },
  otpHiddenInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  btn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginBottom: 24 },
  btnText: { fontFamily: Font.label, fontSize: 14, color: Colors.onRust, letterSpacing: 1 },
  disclaimer: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, textAlign: 'center', lineHeight: 21 },
  back: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, textAlign: 'center', letterSpacing: 1 },
  error: { fontFamily: Font.body, fontSize: 15, color: Colors.rust, marginBottom: 12 },
});
