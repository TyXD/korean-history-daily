import fs from 'node:fs/promises';
import path from 'node:path';

const PLAYLIST_ID = 'PLE7ogCa1_I6uj-gATOZg56-oMAJM1jpz3';
const OUT_DIR = path.resolve('data/raw');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function parseDurationText(txt = '') {
  const parts = txt.trim().split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function collectRenderers(node, videos = [], continuations = []) {
  if (!node || typeof node !== 'object') return { videos, continuations };
  if (Array.isArray(node)) {
    for (const item of node) collectRenderers(item, videos, continuations);
    return { videos, continuations };
  }

  if (node.lockupViewModel && node.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
    const lv = node.lockupViewModel;
    const videoId = lv.contentId;
    const title =
      lv.metadata?.lockupMetadataViewModel?.title?.content ||
      lv.rendererContext?.accessibilityContext?.label ||
      '';
    const watchIdx =
      lv.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.index;
    const index = typeof watchIdx === 'number' ? watchIdx + 1 : videos.length + 1;

    let lengthText = '';
    const overlays = lv.contentImage?.thumbnailViewModel?.overlays || [];
    for (const ov of overlays) {
      const badges = ov?.thumbnailBottomOverlayViewModel?.badges || [];
      for (const b of badges) {
        const t = b?.thumbnailBadgeViewModel?.text;
        if (t && /^\d+:\d+/.test(t)) lengthText = t;
      }
    }
    videos.push({
      index,
      videoId,
      title,
      lengthText,
      durationSec: parseDurationText(lengthText),
    });
    return { videos, continuations };
  }

  if (node.playlistVideoRenderer) {
    const r = node.playlistVideoRenderer;
    const title = r.title?.runs?.map((x) => x.text).join('') || r.title?.simpleText || '';
    const index = Number(r.index?.simpleText || r.index?.runs?.[0]?.text || 0);
    const lengthText = r.lengthText?.simpleText || r.lengthText?.runs?.[0]?.text || '';
    const durationSec = Number(r.lengthSeconds || 0) || parseDurationText(lengthText);
    videos.push({
      index,
      videoId: r.videoId,
      title,
      lengthText,
      durationSec,
    });
    return { videos, continuations };
  }

  if (node.continuationItemViewModel) {
    const token =
      node.continuationItemViewModel?.continuationCommand?.innertubeCommand?.continuationCommand
        ?.token || null;
    if (token) continuations.push(token);
    return { videos, continuations };
  }

  if (node.continuationItemRenderer) {
    const ep = node.continuationItemRenderer?.continuationEndpoint;
    const token =
      ep?.continuationCommand?.token ||
      ep?.commandExecutorCommand?.commands?.find((c) => c.continuationCommand)
        ?.continuationCommand?.token ||
      null;
    if (token) continuations.push(token);
    return { videos, continuations };
  }

  for (const val of Object.values(node)) {
    collectRenderers(val, videos, continuations);
  }
  return { videos, continuations };
}

async function fetchAllPlaylistVideos() {
  const url = `https://www.youtube.com/playlist?list=${PLAYLIST_ID}&hl=ko`;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9' },
  });
  const html = await res.text();

  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const clientVersionMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
  const apiKey = apiKeyMatch?.[1];
  const clientVersion = clientVersionMatch?.[1] || '2.20250101.00.00';

  const rawJson = html.split('var ytInitialData = ')[1]?.split(';</script>')[0];
  if (!rawJson) {
    throw new Error('Failed to locate ytInitialData in playlist HTML');
  }
  const initData = JSON.parse(rawJson);
  const playlistTitle =
    initData?.metadata?.playlistMetadataRenderer?.title || '최태성 한능검 재생목록';

  let { videos, continuations } = collectRenderers(initData);
  const allVideos = [...videos];
  const seenTokens = new Set();
  let nextToken = continuations[0] || null;

  while (nextToken && apiKey && !seenTokens.has(nextToken)) {
    seenTokens.add(nextToken);
    const browseRes = await fetch(
      `https://www.youtube.com/youtubei/v1/browse?key=${apiKey}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': UA,
        },
        body: JSON.stringify({
          context: {
            client: {
              hl: 'ko',
              gl: 'KR',
              clientName: 'WEB',
              clientVersion,
            },
          },
          continuation: nextToken,
        }),
      }
    );
    const browseData = await browseRes.json();
    const parsed = collectRenderers(browseData);
    allVideos.push(...parsed.videos);
    nextToken = parsed.continuations.find((t) => !seenTokens.has(t)) || null;
  }

  const deduped = [];
  const seenIds = new Set();
  for (const v of allVideos) {
    if (!seenIds.has(v.videoId)) {
      seenIds.add(v.videoId);
      deduped.push({ ...v, index: deduped.length + 1 });
    }
  }

  return { playlistTitle, playlistId: PLAYLIST_ID, videos: deduped };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const data = await fetchAllPlaylistVideos();
  console.log(`Playlist: ${data.playlistTitle}`);
  console.log(`Total videos fetched: ${data.videos.length}`);
  for (const v of data.videos) {
    console.log(`[${String(v.index).padStart(3, '0')}] (${v.lengthText}) ${v.videoId} | ${v.title}`);
  }
  await fs.writeFile(
    path.join(OUT_DIR, 'playlist-raw.json'),
    JSON.stringify(data, null, 2),
    'utf8'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
