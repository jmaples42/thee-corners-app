import React from 'react';
import { LinkMeta } from '../firebase/firestore';
import { youtubeThumbnail, youtubeWatchUrl } from '../utils/youtube';
import EmbedTile from './EmbedTile';

function playerHtml(videoId: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
<body><iframe src="https://www.youtube.com/embed/${videoId}?playsinline=1&autoplay=1&rel=0&modestbranding=1"
allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen
referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`;
}

// "Artist - Title" is usually already in the video's title; the channel only adds something when it isn't.
const cleanChannel = (c?: string) => (c ?? '').replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '').trim();

export default function YouTubeTile({ videoId, meta }: { videoId: string; meta: LinkMeta }) {
  const thumb = meta.thumbnail || youtubeThumbnail(videoId);
  const channel = cleanChannel(meta.channel);
  const showChannel = !!channel && !meta.title.toLowerCase().includes(channel.toLowerCase());
  return (
    <EmbedTile
      thumb={thumb}
      letterboxed={thumb.includes('hqdefault')}
      title={meta.title}
      subtitle={showChannel ? channel : undefined}
      html={playerHtml(videoId)}
      frame={{ aspectRatio: 16 / 9 }}
      openUrl={meta.url || youtubeWatchUrl(videoId)}
      openLabel="Open in YouTube"
      playLabel={`Play ${meta.title}`}
    />
  );
}
