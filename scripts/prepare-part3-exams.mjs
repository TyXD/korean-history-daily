import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const BASE = 'https://www.historyexam.go.kr';
const RAW_EXAMS_DIR = path.resolve('data/raw/exams');
const CROPS_OUT_DIR = path.resolve('public/exam-crops');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CMAP_URL = path.resolve('node_modules/pdfjs-dist/cmaps').replace(/\\/g, '/') + '/';
const STD_FONT_URL =
  path.resolve('node_modules/pdfjs-dist/standard_fonts').replace(/\\/g, '/') + '/';

async function extractPagesText(pdfBuf, startPage = 2, endPage = 6) {
  const data = new Uint8Array(pdfBuf);
  const doc = await pdfjsLib.getDocument({
    data,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STD_FONT_URL,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  }).promise;

  const out = [];
  for (let pageNo = startPage; pageNo <= Math.min(endPage, doc.numPages); pageNo++) {
    const page = await doc.getPage(pageNo);
    const tc = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    const midX = vp.width / 2;

    const items = tc.items
      .filter((it) => 'str' in it && it.str.trim())
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        col: it.transform[4] < midX ? 0 : 1,
      }));

    items.sort((a, b) => {
      if (a.col !== b.col) return a.col - b.col;
      if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
      return a.x - b.x;
    });

    const lines = [];
    for (const it of items) {
      const prev = lines.at(-1);
      if (prev && prev.col === it.col && Math.abs(prev.y - it.y) <= 4) {
        prev.text += (prev.text.endsWith(' ') || it.str.startsWith(' ') ? '' : ' ') + it.str;
      } else {
        lines.push({ col: it.col, y: it.y, text: it.str });
      }
    }
    out.push(lines.map((l) => l.text.replace(/\s+/g, ' ').trim()).join('\n'));
  }
  await doc.destroy();
  return out.join('\n');
}

async function fetchOfficialAnswerMap(postId) {
  const detail = await fetch(
    `${BASE}/api/site/menus/MN_0000002843/posts/${postId}`,
    { headers: { 'User-Agent': UA } }
  ).then((r) => r.json());
  const ansFile = detail.files?.find(
    (f) =>
      !f.fileName.includes('문제') &&
      !f.fileName.includes('시험') &&
      f.fileName.toLowerCase().endsWith('.pdf')
  );
  if (!ansFile) return null;

  const buf = Buffer.from(
    await (await fetch(`${BASE}${ansFile.url}`, { headers: { 'User-Agent': UA } })).arrayBuffer()
  );
  const doc = await pdfjsLib.getDocument({
    data: new Uint8Array(buf),
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    verbosity: 0,
  }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  const txt = tc.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');
  await doc.destroy();

  const circleToNum = { '①': 1, '②': 2, '③': 3, '④': 4, '⑤': 5 };
  const map = {};
  for (const m of txt.matchAll(/\b([1-9]|[1-4][0-9]|50)\s+([①②③④⑤])\s+([123])\b/g)) {
    map[Number(m[1])] = { answer: circleToNum[m[2]], points: Number(m[3]) };
  }
  if (Object.keys(map).length < 10) {
    for (const m of txt.matchAll(/\b([1-9]|[1-4][0-9]|50)\s+([1-5])\s+([123])\b/g)) {
      const qn = Number(m[1]);
      if (!map[qn]) map[qn] = { answer: Number(m[2]), points: Number(m[3]) };
    }
  }
  return Object.keys(map).length >= 40 ? map : null;
}

function parseQuestionBlock(fullText, qNo) {
  const startRe = new RegExp(`(?:^|\\n)${qNo}\\.\\s+`);
  const nextRe = new RegExp(`(?:^|\\n)${qNo + 1}\\.\\s+`);
  const startMatch = startRe.exec(fullText);
  if (!startMatch) return null;
  const afterStart = fullText.slice(startMatch.index + startMatch[0].length);
  const nextMatch = nextRe.exec(afterStart);
  const block = nextMatch ? afterStart.slice(0, nextMatch.index) : afterStart;

  const markers = ['①', '②', '③', '④', '⑤'];
  const positions = markers.map((m) => block.lastIndexOf(m));
  if (positions.some((p) => p === -1)) {
    return { rawBlock: block, choices: [], isPhotoChoice: false };
  }
  const choices = [];
  for (let i = 0; i < 5; i++) {
    const start = positions[i] + 1;
    const end = i < 4 ? positions[i + 1] : block.length;
    let cText = block
      .slice(start, end)
      .replace(/\n+/g, ' ')
      .replace(/\s*(?:\d+\s+)*제?\d+회\s*한국사.*$/g, '')
      .replace(/\s*(?:\d+\s+)*능력검정시험.*$/g, '')
      .replace(/\s*심화\s*\).*$/g, '')
      .replace(/\s+\d+(?:\s+\d+)*\s*$/g, '')
      .trim();
    choices.push(cText);
  }
  const isPhotoChoice = choices.every((c) => c.length === 0);
  return { rawBlock: block, choices, isPhotoChoice };
}

function isPart3GoryeoQuestion(q, existingIds) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (existingIds.has(qid)) return false;
  if (q.qitemNo < 8 || q.qitemNo > 21) return false;
  if (q.eraName === '고려') return true;
  if (q.eraName && q.eraName !== '고려') return false;

  const firstPart = q.explanation.slice(0, 180);
  const goryeoMarkers = [
    '고려',
    '태조 왕건',
    '왕건',
    '혜종',
    '광종',
    '성종',
    '최승로',
    '현종',
    '숙종',
    '예종',
    '인종',
    '의종',
    '명종',
    '신종',
    '고종',
    '충렬왕',
    '충선왕',
    '공민왕',
    '우왕',
    '노비안검법',
    '시무 28조',
    '서희',
    '강감찬',
    '윤관',
    '별무반',
    '이자겸',
    '묘청',
    '무신 정변',
    '정중부',
    '최충헌',
    '최우',
    '교정도감',
    '정방',
    '삼별초',
    '만적',
    '망이',
    '김사미',
    '전민변정도감',
    '신돈',
    '쌍성총관부',
    '정동행성',
    '홍건적',
    '이성계',
    '위화도',
    '의천',
    '지눌',
    '혜심',
    '요세',
    '보조국사',
    '수선사',
    '삼국사기',
    '삼국유사',
    '제왕운기',
    '동명왕편',
    '직지심체요절',
    '팔만대장경',
    '재조대장경',
    '상감 청자',
    '경천사지',
    '무량수전',
    '수덕사 대웅전',
    '벽란도',
    '해동통보',
    '은병',
    '활구',
    '전시과',
    '향·부곡·소',
    '도병마사',
    '식목도감',
    '어사대',
    '삼사',
    '5도 양계',
  ];
  return goryeoMarkers.some((m) => firstPart.includes(m));
}

async function main() {
  const p1 = JSON.parse(await fs.readFile('src/data/questions/era-1-prehistoric.json', 'utf8'));
  const p2 = JSON.parse(await fs.readFile('src/data/questions/era-2-ancient.json', 'utf8'));
  const existingIds = new Set([...p1, ...p2].map((q) => q.id));

  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );

  // Clean vector-text rounds (2024~2026)
  const targetRounds = [80, 77, 76, 75, 72, 71, 70];
  const pagesDir = path.join(RAW_EXAMS_DIR, 'pages2to6-texts');
  await fs.mkdir(pagesDir, { recursive: true });

  const answerMaps = {};
  for (const round of targetRounds) {
    const m = manifest.find((x) => x.round === round);
    if (!m) continue;

    const ansMap = await fetchOfficialAnswerMap(m.pstUnqNo);
    if (ansMap) answerMaps[round] = ansMap;

    const txtPath = path.join(pagesDir, `round-${round}.txt`);
    let txt = '';
    try {
      txt = await fs.readFile(txtPath, 'utf8');
    } catch {
      if (m.examPdf?.url) {
        console.log(`Streaming Round ${round} exam PDF (pages 2~6)...`);
        const res = await fetch(m.examPdf.url, {
          headers: { 'User-Agent': UA, Referer: 'https://www.historyexam.go.kr/web/qbank/res' },
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          txt = await extractPagesText(buf, 2, 6);
          await fs.writeFile(txtPath, txt, 'utf8');
        }
      }
    }
    console.log(`  Round ${round} pages 2~6 text length: ${txt.length}`);
  }

  const candidates = [];
  for (const round of targetRounds) {
    const qData = JSON.parse(
      await fs.readFile(path.join(RAW_EXAMS_DIR, 'qitems', `round-${round}.json`), 'utf8')
    );
    const txt = await fs
      .readFile(path.join(pagesDir, `round-${round}.txt`), 'utf8')
      .catch(() => '');
    if (txt.length < 500) continue;

    for (const q of qData.qitems) {
      const item = {
        round,
        year: Number(String(qData.examDate).slice(0, 4)),
        examDate: qData.examDate,
        ...q,
      };
      if (!isPart3GoryeoQuestion(item, existingIds)) continue;

      const parsed = parseQuestionBlock(txt, q.qitemNo);
      if (!parsed) continue;

      let choices = parsed.choices;
      if (parsed.isPhotoChoice) {
        choices = [
          '(상단 원본 이미지의 ①번 문화유산·자료)',
          '(상단 원본 이미지의 ②번 문화유산·자료)',
          '(상단 원본 이미지의 ③번 문화유산·자료)',
          '(상단 원본 이미지의 ④번 문화유산·자료)',
          '(상단 원본 이미지의 ⑤번 문화유산·자료)',
        ];
      }
      if (choices.length !== 5 || choices.some((c) => !c)) continue;

      const officialAns = answerMaps[round]?.[q.qitemNo];
      const verifiedAnswer = officialAns ? officialAns.answer : Number(q.answer);
      const verifiedPoints = officialAns ? officialAns.points : Number(q.points);

      if (officialAns && officialAns.answer !== Number(q.answer)) {
        console.log(
          `  [ANSWER FIX] R${round} Q${q.qitemNo}: API had ${q.answer}, official PDF answer key is ${officialAns.answer}!`
        );
      }

      const roundDir = path.join(CROPS_OUT_DIR, `round-${round}`);
      await fs.mkdir(roundDir, { recursive: true });
      const relWebp = `exam-crops/round-${round}/q${String(q.qitemNo).padStart(2, '0')}.webp`;
      const outWebp = path.join(roundDir, `q${String(q.qitemNo).padStart(2, '0')}.webp`);
      try {
        await fs.access(outWebp);
      } catch {
        const imgRes = await fetch(`${BASE}${q.qitemImageUrl}`, { headers: { 'User-Agent': UA } });
        if (!imgRes.ok) continue;
        const imgBuf = Buffer.from(await imgRes.arrayBuffer());
        await sharp(imgBuf).webp({ quality: 86 }).toFile(outWebp);
      }

      candidates.push({
        id: `exam-${round}-q${String(q.qitemNo).padStart(2, '0')}`,
        examRound: round,
        examYear: item.year,
        examDate: item.examDate,
        questionNumber: q.qitemNo,
        points: verifiedPoints,
        eraId: 'era-3-goryeo',
        imageUrl: relWebp,
        questionText: q.qitemTitle.trim(),
        choices,
        isPhotoChoice: parsed.isPhotoChoice,
        answer: verifiedAnswer,
        officialExplanation: q.explanation.trim(),
        rawStimulusBlock: parsed.rawBlock.slice(0, 900),
      });
    }
  }

  candidates.sort((a, b) => b.examRound - a.examRound || a.questionNumber - b.questionNumber);
  await fs.writeFile(
    path.join(RAW_EXAMS_DIR, 'part3-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 3 (Goryeo) questions ready: ${candidates.length}`);
  for (const c of candidates) {
    console.log(
      `  [${c.id}] (${c.examYear}) ${c.questionText} | ans=${c.answer} (${c.points}점) ${
        c.isPhotoChoice ? '[PHOTO-CHOICE]' : ''
      }`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
