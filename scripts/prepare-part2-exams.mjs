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

async function extractPagesText(pdfBuf, maxPage = 4) {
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
  for (let pageNo = 1; pageNo <= Math.min(maxPage, doc.numPages); pageNo++) {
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
  // Pattern 1: <qNo> <①..⑤> <score>
  for (const m of txt.matchAll(/\b([1-9]|[1-4][0-9]|50)\s+([①②③④⑤])\s+([123])\b/g)) {
    map[Number(m[1])] = { answer: circleToNum[m[2]], points: Number(m[3]) };
  }
  // Pattern 2 (numeric table like Round 73): <qNo> <1..5> <score>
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

function isPart2AncientQuestion(q, part1Ids) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (part1Ids.has(qid)) return false;
  // In 한능검 심화, Ancient (삼국·가야·남북국) questions live in Q2~Q12
  if (q.qitemNo < 2 || q.qitemNo > 13) return false;
  if (q.eraName === '선사~삼국' || q.eraName === '남북국') return true;

  // Exclude Goryeo markers if eraName is ambiguous
  const goryeoMarkers = [
    '왕건',
    '후삼국을 통일',
    '고려',
    '광종',
    '성종',
    '최승로',
    '시무 28조',
    '노비안검법',
    '쌍기',
    '서희',
    '강감찬',
    '별무반',
    '묘청',
    '무신 정변',
    '삼별초',
    '공민왕',
    '직지심체요절',
    '팔만대장경',
  ];
  const ancientMarkers = [
    '고구려',
    '백제',
    '신라',
    '가야',
    '발해',
    '통일 신라',
    '광개토',
    '장수왕',
    '소수림왕',
    '미천왕',
    '고국천왕',
    '을지문덕',
    '연개소문',
    '근초고왕',
    '무령왕',
    '성왕',
    '의자왕',
    '내물',
    '지증왕',
    '법흥왕',
    '진흥왕',
    '선덕',
    '김춘추',
    '문무왕',
    '신문왕',
    '성덕왕',
    '경덕왕',
    '원성왕',
    '장보고',
    '최치원',
    '원효',
    '의상',
    '혜초',
    '대조영',
    '무왕',
    '문왕',
    '선왕',
    '해동성국',
    '주자감',
    '정효공주',
    '금관가야',
    '대가야',
    '불국사',
    '석굴암',
    '미륵사지',
    '금동 대향로',
    '천마총',
    '안동도호부',
    '부흥 운동',
    '검모잠',
    '복신',
    '흑치상지',
    '녹읍',
    '정전',
    '골품',
    '화백',
    '화랑도',
    '독서삼품과',
    '원종과 애노',
    '김헌창',
  ];
  const firstPart = q.explanation.slice(0, 140);
  if (goryeoMarkers.some((m) => firstPart.includes(m))) return false;
  return ancientMarkers.some((m) => firstPart.includes(m));
}

async function main() {
  const part1Questions = JSON.parse(
    await fs.readFile('src/data/questions/era-1-prehistoric.json', 'utf8')
  );
  const part1Ids = new Set(part1Questions.map((q) => q.id));

  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );

  // Target the 7 clean vector-text PDF rounds across 2024~2026 (Rounds 80, 77, 76, 75, 72, 71, 70)
  // plus test if cMapUrl also unlocks Round 79 or 78!
  const targetRounds = [80, 79, 78, 77, 76, 75, 72, 71, 70];
  const pagesDir = path.join(RAW_EXAMS_DIR, 'pages1to3-texts');
  await fs.mkdir(pagesDir, { recursive: true });

  const answerMaps = {};
  for (const round of targetRounds) {
    const m = manifest.find((x) => x.round === round);
    if (!m) continue;

    // Fetch official answer key PDF
    const ansMap = await fetchOfficialAnswerMap(m.pstUnqNo);
    if (ansMap) {
      answerMaps[round] = ansMap;
      console.log(`Round ${round}: verified official answer key (${Object.keys(ansMap).length} items)`);
    }

    const txtPath = path.join(pagesDir, `round-${round}.txt`);
    let txt = '';
    try {
      txt = await fs.readFile(txtPath, 'utf8');
    } catch {
      if (m.examPdf?.url) {
        console.log(`Streaming Round ${round} exam PDF (pages 1~3)...`);
        const res = await fetch(m.examPdf.url, {
          headers: { 'User-Agent': UA, Referer: 'https://www.historyexam.go.kr/web/qbank/res' },
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          txt = await extractPagesText(buf, 3);
          await fs.writeFile(txtPath, txt, 'utf8');
        }
      }
    }
    console.log(`  Round ${round} extracted text length: ${txt.length}`);
  }

  const candidates = [];
  for (const round of targetRounds) {
    const qData = JSON.parse(
      await fs.readFile(path.join(RAW_EXAMS_DIR, 'qitems', `round-${round}.json`), 'utf8')
    );
    const txt = await fs
      .readFile(path.join(pagesDir, `round-${round}.txt`), 'utf8')
      .catch(() => '');
    if (txt.length < 500) continue; // Only use rounds with 100% clean vector text extraction!

    for (const q of qData.qitems) {
      const item = {
        round,
        year: Number(String(qData.examDate).slice(0, 4)),
        examDate: qData.examDate,
        ...q,
      };
      if (!isPart2AncientQuestion(item, part1Ids)) continue;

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

      // Download & convert WebP crop
      const roundDir = path.join(CROPS_OUT_DIR, `round-${round}`);
      await fs.mkdir(roundDir, { recursive: true });
      const relWebp = `exam-crops/round-${round}/q${String(q.qitemNo).padStart(2, '0')}.webp`;
      const outWebp = path.join(CROPS_OUT_DIR, `round-${round}`, `q${String(q.qitemNo).padStart(2, '0')}.webp`);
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
        eraId: 'era-2-ancient',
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
    path.join(RAW_EXAMS_DIR, 'part2-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 2 (Ancient) questions ready: ${candidates.length}`);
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
