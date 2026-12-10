import React, { useEffect, useState } from 'react';
import { View, Text, Modal, ScrollView, TouchableOpacity, TouchableWithoutFeedback, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { Corner, subscribeToUserCorners } from '../firebase/firestore';

// "Which corner?": the corners you are in, most recently active first. Used when dropping an album
// from its page, where no corner is open yet.
export default function CornerPickerSheet({
  visible, uid, onPick, onDismiss,
}: {
  visible: boolean;
  uid: string;
  onPick: (corner: Corner) => void;
  onDismiss: () => void;
}) {
  const [corners, setCorners] = useState<Corner[] | undefined>(undefined);
  useEffect(() => {
    if (!visible) return;
    return subscribeToUserCorners(uid, list => setCorners([...list].sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))));
  }, [visible, uid]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      <TouchableWithoutFeedback onPress={onDismiss}>
        <View style={s.backdrop}>
          <TouchableWithoutFeedback>
            <View style={s.sheet} accessibilityViewIsModal>
              <View style={s.grabber} />
              <Text style={s.title} maxFontSizeMultiplier={1.3}>Drop it in which corner?</Text>
              {corners === undefined ? null : corners.length === 0 ? (
                <Text style={s.empty} maxFontSizeMultiplier={1.3}>You're not in a corner yet. Make one or accept an invitation from the Connect tab first.</Text>
              ) : (
                <ScrollView style={s.list}>
                  {corners.map(c => (
                    <TouchableOpacity key={c.id} style={s.row} onPress={() => onPick(c)} activeOpacity={0.7} accessibilityRole="button">
                      <Text style={s.rowText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{c.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <TouchableOpacity style={s.cancel} onPress={onDismiss} accessibilityRole="button">
                <Text style={s.cancelText} maxFontSizeMultiplier={1.3}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,18,14,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 36, borderTopWidth: 1, borderColor: Colors.border,
    maxHeight: '70%',
  },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 16, alignSelf: 'center' },
  title: { fontFamily: Font.display, fontSize: 22, color: Colors.cream, marginBottom: 12 },
  empty: { fontFamily: Font.body, fontSize: 15, lineHeight: 22, color: Colors.mutedText, marginVertical: 12 },
  list: { flexGrow: 0 },
  row: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: Colors.border },
  rowText: { fontFamily: Font.body, fontSize: 17, color: Colors.cream },
  cancel: { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  cancelText: { fontFamily: Font.label, fontSize: 14, color: Colors.mutedText },
});
