import fs from 'node:fs/promises';
import path from 'node:path';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function classifyVideo(video) {
  const title = video.title.replace(/^\[심화별개념9\]\s*/, '').split('｜')[0].trim();
  const lecMatch = title.match(/^_?(\d+)(?:-(\d+))?\s*(.+)$/);
  if (video.index === 1 || title.includes('우리는 왜 역사를 공부하는가')) {
    return {
      ...video,
      cleanTitle: '1강 오리엔테이션: 우리는 왜 역사를 공부하는가',
      chapterNo: 1,
      subNo: 0,
      isLecture: false,
      eraId: null,
    };
  }

  let chapterNo = 0;
  let subNo = 0;
  let cleanTitle = title;
  if (lecMatch) {
    chapterNo = Number(lecMatch[1]);
    subNo = Number(lecMatch[2] || 1);
    cleanTitle = `${chapterNo}-${subNo} ${lecMatch[3].split('/')[0].trim()}`;
  }

  let eraId = 'era-1-prehistoric';
  if (chapterNo >= 2 && chapterNo <= 3) eraId = 'era-1-prehistoric';
  else if (chapterNo >= 4 && chapterNo <= 9) eraId = 'era-2-ancient';
  else if (chapterNo >= 10 && chapterNo <= 15) eraId = 'era-3-goryeo';
  else if (chapterNo >= 16 && chapterNo <= 21) eraId = 'era-4-joseon-early';
  else if (chapterNo >= 22 && chapterNo <= 27) eraId = 'era-5-joseon-late';
  else if (chapterNo >= 28 && chapterNo <= 33) eraId = 'era-6-modern-open';
  else if (chapterNo >= 34 && chapterNo <= 37) eraId = 'era-7-colonial';
  else if (chapterNo >= 38) eraId = 'era-8-contemporary';

  return {
    ...video,
    cleanTitle,
    chapterNo,
    subNo,
    isLecture: true,
    eraId,
  };
}

function decodeHtmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n+/g, ' ')
    .trim();
}

async function fetchTranscript(videoId) {
  const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=ko`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9' },
  });
  const html = await watchRes.text();
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];

  const clients = [
    {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 34,
      ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    },
    {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
    },
  ];

  let subText = '';
  let chosen = null;
  let usedUa = UA;

  for (const c of clients) {
    if (!apiKey) break;
    const playerRes = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${apiKey}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': c.ua,
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: c.clientName,
              clientVersion: c.clientVersion,
              ...(c.androidSdkVersion ? { androidSdkVersion: c.androidSdkVersion } : {}),
              hl: 'ko',
              gl: 'KR',
            },
          },
          videoId,
        }),
      }
    );
    const playerJson = await playerRes.json();
    const tracks = playerJson?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (tracks && tracks.length) {
      const koManual = tracks.find((t) => t.languageCode === 'ko' && t.kind !== 'asr');
      const koAny = tracks.find((t) => t.languageCode?.startsWith('ko')) || tracks[0];
      chosen = koManual || koAny;
      usedUa = c.ua;

      const rawRes = await fetch(chosen.baseUrl, { headers: { 'User-Agent': usedUa } });
      subText = await rawRes.text();
      if (subText && subText.length > 50) break;
    }
  }

  if (!chosen || !subText) {
    throw new Error(`Failed to fetch non-empty captions for ${videoId}`);
  }

  let segments = [];
  if (subText.trim().startsWith('{')) {
    const json3 = JSON.parse(subText);
    for (const ev of json3.events || []) {
      if (!ev.segs) continue;
      const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      segments.push({
        startSec: Math.round((ev.tStartMs || 0) / 1000),
        text,
      });
    }
  } else {
    // Handle both <p t="1230" d="...">...</p> (srv3) and <text start="1.23">...</text> (srv1)
    const pRegex = /<p\s+[^>]*t="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
    let m;
    while ((m = pRegex.exec(subText)) !== null) {
      const clean = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
      if (clean) {
        segments.push({ startSec: Math.round(Number(m[1]) / 1000), text: clean });
      }
    }
    if (segments.length === 0) {
      const tRegex = /<text\s+start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
      while ((m = tRegex.exec(subText)) !== null) {
        const clean = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
        if (clean) {
          segments.push({ startSec: Math.round(Number(m[1])), text: clean });
        }
      }
    }
  }

  return {
    videoId,
    languageCode: chosen.languageCode,
    isManualCaption: chosen.kind !== 'asr',
    trackName: chosen.name?.simpleText || chosen.name?.runs?.[0]?.text || '',
    segmentCount: segments.length,
    segments,
  };
}

async function main() {
  const targetEra = process.argv[2] || 'era-1-prehistoric';
  const raw = JSON.parse(await fs.readFile('data/raw/playlist-raw.json', 'utf8'));
  const classified = raw.videos.map(classifyVideo);

  const summary = {};
  for (const v of classified) {
    const k = v.isLecture ? v.eraId : 'non-lecture (OT)';
    summary[k] = (summary[k] || 0) + 1;
  }
  console.log('8-Era Classification Summary:', summary);

  await fs.writeFile(
    'data/raw/playlist-index.json',
    JSON.stringify({ ...raw, videos: classified }, null, 2),
    'utf8'
  );
  await fs.mkdir('src/data', { recursive: true });
  await fs.writeFile(
    'src/data/playlist-curriculum.json',
    JSON.stringify(classified, null, 2),
    'utf8'
  );

  const eraVideos =
    targetEra === 'all'
      ? classified.filter((v) => v.isLecture)
      : classified.filter((v) => v.eraId === targetEra);

  await fs.mkdir('data/raw/transcripts', { recursive: true });
  for (const v of eraVideos) {
    console.log(`Fetching transcript for [${v.index}] ${v.cleanTitle} (${v.videoId})...`);
    const tr = await fetchTranscript(v.videoId);
    await fs.writeFile(
      `data/raw/transcripts/${v.videoId}.json`,
      JSON.stringify({ video: v, ...tr }, null, 2),
      'utf8'
    );
    const lines = tr.segments.map(
      (s) => `[${Math.floor(s.startSec / 60)}:${String(s.startSec % 60).padStart(2, '0')}] ${s.text}`
    );
    await fs.writeFile(`data/raw/transcripts/${v.videoId}.txt`, lines.join('\n'), 'utf8');
    console.log(
      `  -> Saved ${tr.segmentCount} segments (manual=${tr.isManualCaption}, lang=${tr.languageCode})`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
