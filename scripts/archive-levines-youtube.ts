#!/usr/bin/env node
/**
 * Refresh content/levineslaw/youtube-archive.json from the public uploads playlist.
 * The videos page reads this snapshot when YouTube does not answer.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchLevinesLawYoutubeArchive, LEVINES_LAW_YOUTUBE_CHANNEL_ID } from '../src/lib/levinesLawYoutube.ts';

const videos = await fetchLevinesLawYoutubeArchive();
const file = join(process.cwd(), 'content/levineslaw/youtube-archive.json');
writeFileSync(
  file,
  JSON.stringify(
    {
      channel: 'barrylevine336',
      channelId: LEVINES_LAW_YOUTUBE_CHANNEL_ID,
      fetchedAt: new Date().toISOString(),
      videos,
    },
    null,
    2,
  ) + '\n',
);
console.log(`[levines-youtube] archived ${videos.length} videos`);
