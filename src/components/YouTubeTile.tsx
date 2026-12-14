import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { LinkMeta } from '../firebase/firestore';
import { youtubeThumbnail, youtubeWatchUrl } from '../utils/youtube';

// A thumbnail that becomes the player in place when tapped. The WebView only mounts on tap,
// so a long chat doesn't load a player per post.
function playerHtml(videoId: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
<body><iframe src="https://www.youtube.com/embed/${videoId}?playsinline=1&autoplay=1&rel=0&modestbranding=1"
allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen
referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`;
}

// "Artist - Title" is usually already in the video's title; the channel only adds something when it isn't.
const cleanChannel = (c?: string) => (c ?? '').replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '').trim();

// Resting, a YouTube drop is a small square thumbnail with its title beside it, like an album in the feed;
// tapping play opens it out to the full width of the feed and starts the video, with a way to fold it back.
export default function YouTubeTile({ videoId, meta }: { videoId: string; meta: LinkMeta }) {
  const [playing, setPlaying] = useState(false);
  const thumb = meta.thumbnail || youtubeThumbnail(videoId);
  const channel = cleanChannel(meta.channel);
  const showChannel = !!channel && !meta.title.toLowerCase().includes(channel.toLowerCase());
  const openInYouTube = () => Linking.openURL(meta.url || youtubeWatchUrl(videoId));

  if (!playing) {
    return (
      <TouchableOpacity
        style={s.row}
        activeOpacity={0.8}
        onPress={() => setPlaying(true)}
        accessibilityRole="button"
        accessibilityLabel={`Play ${meta.title}`}
      >
        <View style={s.thumb}>
          {/* hqdefault is 4:3 with the 16:9 picture letterboxed inside black bars: enlarge it so the picture fills
              the square and the bars fall outside it. A 16:9 thumbnail just needs cropping to a square. */}
          <Image source={{ uri: thumb }} style={thumb.includes('hqdefault') ? s.thumbLetterboxed : s.thumbImg} resizeMode="cover" />
          <View style={s.thumbPlay} pointerEvents="none">
            <Ionicons name="play" size={16} color={Colors.cream} style={{ marginLeft: 2 }} />
          </View>
        </View>
        <View style={s.rowText}>
          <Text style={s.title} numberOfLines={2}>{meta.title}</Text>
          {showChannel ? <Text style={s.channel} numberOfLines={1}>{channel}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={s.wrap}>
      <View style={s.frame}>
        <WebView
          style={s.fill}
          // A real origin: YouTube refuses embeds that have none (error 153).
          source={{ html: playerHtml(videoId), baseUrl: 'https://corners.thefanlab.com' }}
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
          <Text style={s.title} numberOfLines={2}>{meta.title}</Text>
          {showChannel ? <Text style={s.channel} numberOfLines={1}>{channel}</Text> : null}
        </View>
        {/* Some videos refuse to play outside YouTube even when the search says embeddable. */}
        <TouchableOpacity onPress={openInYouTube} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Open in YouTube">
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
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  fill: { width: '100%', height: '100%' },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12 },
  captionText: { flex: 1 },
  title: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 23 },
  channel: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 2 },
});
