import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, AccessibilityInfo, TouchableWithoutFeedback } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';

// Read out like a podcast transcript: the words already said in full ink, the word being said on a
// rose block, the rest faded. Every word is laid out from the start (only colors change), so nothing
// jumps as it plays. It loops: each take plays, holds, then the next (or the same one again) begins.
// With Reduce Motion on, the whole quote shows at once.

const START_MS = 500;
const WORD_MS = 200;          // about 5 words a second, a quick podcast pace
const PER_CHAR_MS = 14;       // longer words take a little longer
const COMMA_MS = 180;         // a breath after , ; :
const STOP_MS = 340;          // and a longer one after . ! ?
const HOLD_MS = 2800;         // once finished, before it plays again (or the next take does)
const FADE_MS = 280;

// Shorter takes get bigger type.
const sizeFor = (text: string) => (text.length <= 70 ? 32 : text.length <= 130 ? 28 : 24);

// ink at a quarter strength, for words not said yet
const faded = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}40` : 'rgba(26,18,14,0.25)');

function pauseAfter(word: string) {
  let ms = WORD_MS + word.length * PER_CHAR_MS;
  if (/[.!?]["”')\]]*$/.test(word)) ms += STOP_MS;
  else if (/[,;:—-]["”')\]]*$/.test(word)) ms += COMMA_MS;
  return ms;
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

interface Props {
  // The quote's words, in order; the caller shows who said it underneath.
  texts: string[];
  // Which take is showing, so the caller can match its attribution.
  onIndex?: (i: number) => void;
}

export default function HotTakePlayer({ texts, onIndex }: Props) {
  const reduce = useReduceMotion();
  const [take, setTake] = useState(0);
  const [word, setWord] = useState(-1);   // index into words; -1 = not started, words.length = done
  const [run, setRun] = useState(0);      // bumped to play the same take again
  const opacity = useRef(new Animated.Value(1)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const text = texts[take % Math.max(texts.length, 1)] ?? '';
  // Words with the spaces after them kept on, so the layout is the plain sentence.
  const words = useMemo(() => text.match(/\S+\s*/g) ?? [], [text]);
  const textsKey = texts.join('\u0000');

  useEffect(() => { setTake(0); }, [textsKey]);
  useEffect(() => { onIndex?.(take % Math.max(texts.length, 1)); }, [take, texts.length, onIndex]);

  useEffect(() => {
    const clear = () => { if (timer.current) clearTimeout(timer.current); };
    clear();
    if (!words.length) return clear;
    if (reduce) {
      setWord(words.length);
      if (texts.length > 1) timer.current = setTimeout(() => setTake(t => t + 1), HOLD_MS * 2);
      return clear;
    }
    setWord(-1);
    let i = -1;
    const step = () => {
      i += 1;
      setWord(i);
      if (i < words.length) {
        timer.current = setTimeout(step, pauseAfter(words[i]));
      } else {
        // Done: hold, fade out, then the next take (or this one again, if it's the only one) fades in.
        timer.current = setTimeout(() => {
          Animated.timing(opacity, { toValue: 0, duration: FADE_MS, useNativeDriver: true }).start(() => {
            if (texts.length > 1) setTake(t => t + 1); else setRun(r => r + 1);
            Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
          });
        }, HOLD_MS);
      }
    };
    timer.current = setTimeout(step, START_MS);
    return clear;
  }, [words, reduce, texts.length, opacity, run]);

  // Tap to hear it again from the top.
  const replay = () => { if (!reduce) setRun(r => r + 1); };

  const size = sizeFor(text);
  return (
    <TouchableWithoutFeedback onPress={replay} accessible accessibilityRole="text" accessibilityLabel={`“${text}”`} accessibilityHint="Plays the take again">
      <Animated.View style={{ opacity }}>
        <Text style={[s.quote, { fontSize: size, lineHeight: Math.round(size * 1.18) }]}>
          {words.map((w, i) => {
            const said = reduce || i < word;
            const now = !reduce && i === word;
            const bare = w.trimEnd();
            const space = w.slice(bare.length);
            return (
              <Text key={i}>
                <Text style={now ? s.now : said ? s.said : s.ahead}>{bare}</Text>
                <Text style={said || now ? s.said : s.ahead}>{space}</Text>
              </Text>
            );
          })}
        </Text>
      </Animated.View>
    </TouchableWithoutFeedback>
  );
}

const s = StyleSheet.create({
  quote: { fontFamily: Font.display, color: Colors.cream, letterSpacing: -0.5 },
  said: { color: Colors.cream },
  now: { color: Colors.onRust, backgroundColor: Colors.rust },
  ahead: { color: faded(Colors.cream) },
});
