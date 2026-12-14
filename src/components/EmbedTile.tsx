import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';

// A playable drop (YouTube, Bandcamp). Resting, it is a small square cover with its title beside it, like an
// album in the feed. Tapping it opens the player in place, at the full width of the feed, with a way to fold it
// back. The WebView only mounts on tap, so a long chat doesn't load a player per post.
export default function EmbedTile({ thumb, letterboxed, title, subtitle, html, frame, openUrl, openLabel, playLabel }: {
  thumb?: string;
  // A 4:3 thumbnail with the 16:9 picture letterboxed inside black bars (YouTube's hqdefault).
  letterboxed?: boolean;
  title: string;
  subtitle?: string;
  html: string;
  // The player's shape once it is open: a video is 16:9, Bandcamp's is a fixed-height strip.
  frame: { aspectRatio: number } | { height: number };
  openUrl: string;
  openLabel: string;
  playLabel: string;
}) {
  const [playing, setPlaying] = useState(false);

  if (!playing) {
    return (
      <TouchableOpacity style={s.row} activeOpacity={0.8} onPress={() => setPlaying(true)} accessibilityRole="button" accessibilityLabel={playLabel}>
        <View style={s.thumb}>
          {thumb ? <Image source={{ uri: thumb }} style={letterboxed ? s.thumbLetterboxed : s.thumbImg} resizeMode="cover" /> : null}
          <View style={s.thumbPlay} pointerEvents="none">
            <Ionicons name="play" size={16} color={Colors.cream} style={{ marginLeft: 2 }} />
          </View>
        </View>
        <View style={s.rowText}>
          <Text style={s.title} numberOfLines={2}>{title}</Text>
          {subtitle ? <Text style={s.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={s.wrap}>
      <View style={[s.frame, frame]}>
        <WebView
          style={s.fill}
          // A real origin: YouTube refuses embeds that have none (error 153).
          source={{ html, baseUrl: 'https://corners.thefanlab.com' }}
          originWhitelist={['*']}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          javaScriptEnabled
          scrollEnabled={false}
        />
      </View>
      <View style={s.captionRow}>
        <View style={s.captionText}>
          <Text style={s.title} numberOfLines={2}>{title}</Text>
          {subtitle ? <Text style={s.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        {/* Some embeds refuse to play outside their own site even when they say they can. */}
        <TouchableOpacity onPress={() => Linking.openURL(openUrl)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={openLabel}>
          <Ionicons name="open-outline" size={18} color={Colors.mutedText} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setPlaying(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Close the player">
          <Ionicons name="close" size={20} color={Colors.mutedText} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  // resting: the same shape as an album drop
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.cardBg, borderLeftWidth: 2, borderLeftColor: Colors.rust, padding: 12, marginBottom: 12 },
  thumb: { width: 64, height: 64, backgroundColor: '#000', marginRight: 12, overflow: 'hidden' },
  thumbImg: { width: '100%', height: '100%' },
  // 480x360 with a 480x270 picture in the middle, scaled so that picture is 64 tall and centred in the 64 square.
  thumbLetterboxed: { position: 'absolute', width: 64 * (480 / 270), height: 64 * (360 / 270), left: -(64 * (480 / 270) - 64) / 2, top: -(64 * (360 / 270) - 64) / 2 },
  thumbPlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  // playing: full width
  wrap: { backgroundColor: Colors.cardBg, borderLeftWidth: 2, borderLeftColor: Colors.rust, marginBottom: 12 },
  frame: { width: '100%', backgroundColor: '#000' },
  fill: { width: '100%', height: '100%' },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12 },
  captionText: { flex: 1 },
  title: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 23 },
  subtitle: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 2 },
});
