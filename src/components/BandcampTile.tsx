import React from 'react';
import EmbedTile from './EmbedTile';

export interface BandcampEmbed { type: 'album' | 'track'; id: number }

// Bandcamp's own embeddable player: a strip with play, the track and prev/next. Its numeric id comes from the
// page (utils/linkMeta.ts), which is why an older drop looks it up the first time it is shown.
const playerHtml = (e: BandcampEmbed) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;background:#f1e9cf}iframe{border:0;width:100%;height:120px;display:block}</style></head>
<body><iframe seamless src="https://bandcamp.com/EmbeddedPlayer/${e.type}=${e.id}/size=large/bgcol=f1e9cf/linkcol=a82a5a/tracklist=false/artwork=small/transparent=true/"></iframe></body></html>`;

export default function BandcampTile({ embed, title, thumbnail, url }: { embed: BandcampEmbed; title: string; thumbnail?: string; url: string }) {
  return (
    <EmbedTile
      thumb={thumbnail}
      title={title}
      html={playerHtml(embed)}
      frame={{ height: 120 }}
      openUrl={url}
      openLabel="Open in Bandcamp"
      playLabel={`Play ${title}`}
    />
  );
}
