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
      .replace(/\s*(?:\d+\s+)*능력검정시.*$/g, '')
      .replace(/\s*심화\s*\).*$/g, '')
      .replace(/\s+\d+(?:\s+\d+)*\s*$/g, '')
      .trim();
    choices.push(cText);
  }
  const isPhotoChoice = choices.every((c) => c.length === 0);
  return { rawBlock: block, choices, isPhotoChoice };
}

function isPart7ColonialQuestion(q, existingIds) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (existingIds.has(qid)) return { ok: false, reason: 'already_used' };
  if (q.qitemNo < 31 || q.qitemNo > 45) return { ok: false, reason: 'out_of_range' };

  const firstSent = q.explanation.split(/[.다]\s/)[0] || q.explanation.slice(0, 140);
  const lead = q.explanation.slice(0, 240);

  // Reserve Post-1945 Contemporary Era (Part 8)
  const contemporaryMarkers = [
    '모스크바 3국',
    '모스크바 3상',
    '미소 공동',
    '좌우 합작',
    '남북 협상',
    '제헌 국회',
    '제헌 헌법',
    '반민족 행위',
    '반민 특위',
    '농지 개혁',
    '6·25 전쟁',
    '6‧25 전쟁',
    '애치슨',
    '발췌 개헌',
    '사사오입',
    '4·19 혁명',
    '4‧19 혁명',
    '5·16 군사',
    '박정희 정부',
    '이승만 정부',
    '장면 내각',
    '유신 헌법',
    '5·18 민주화',
    '5‧18 민주화',
    '6월 민주 항쟁',
    '전두환 정부',
    '노태우 정부',
    '김영삼 정부',
    '김대중 정부',
    '노무현 정부',
    '7·4 남북',
    '남북 기본 합의서',
    '6·15 남북',
    '10·4 남북',
    '10‧4 남북',
    'IMF',
    '외환 위기',
  ];

  if (contemporaryMarkers.some((m) => firstSent.includes(m) || lead.includes(m))) {
    // Exception: only exclude if primary subject is post-1945 (e.g. R80 Q41 경평축구 had distractors mentioning 박정희/노무현)
    if (!firstSent.includes('일제 강점기') && !firstSent.includes('일제강점기')) {
      return { ok: false, reason: 'contemporary_part8' };
    }
  }

  if (
    q.eraName === '일제강점기' ||
    lead.includes('대조선 국민 군단') ||
    lead.includes('대조선 국민군단')
  ) {
    return { ok: true, reason: 'colonial_matched' };
  }

  return { ok: false, reason: `era=${q.eraName}` };
}

async function main() {
  const usedFiles = [
    'era-1-prehistoric.json',
    'era-2-ancient.json',
    'era-3-goryeo.json',
    'era-4-joseon-early.json',
    'era-5-joseon-late.json',
    'era-6-modern-open.json',
  ];
  const existingIds = new Set();
  for (const f of usedFiles) {
    const arr = JSON.parse(await fs.readFile(path.join('src/data/questions', f), 'utf8'));
    for (const q of arr) existingIds.add(q.id);
  }

  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );

  const targetRounds = [80, 77, 76, 75, 72, 71, 70];
  const pages4to8Dir = path.join(RAW_EXAMS_DIR, 'pages4to8-texts');
  const pages8to12Dir = path.join(RAW_EXAMS_DIR, 'pages8to12-texts');

  const answerMaps = {};
  for (const round of targetRounds) {
    const m = manifest.find((x) => x.round === round);
    if (!m) continue;
    const ansMap = await fetchOfficialAnswerMap(m.pstUnqNo);
    if (ansMap) answerMaps[round] = ansMap;
  }

  const candidates = [];
  const missed = [];

  for (const round of targetRounds) {
    const qData = JSON.parse(
      await fs.readFile(path.join(RAW_EXAMS_DIR, 'qitems', `round-${round}.json`), 'utf8')
    );
    const txt4to8 = await fs
      .readFile(path.join(pages4to8Dir, `round-${round}.txt`), 'utf8')
      .catch(() => '');
    const txt8to12 = await fs
      .readFile(path.join(pages8to12Dir, `round-${round}.txt`), 'utf8')
      .catch(() => '');

    for (const q of qData.qitems) {
      const item = {
        round,
        year: Number(String(qData.examDate).slice(0, 4)),
        examDate: qData.examDate,
        ...q,
      };
      const check = isPart7ColonialQuestion(item, existingIds);
      if (!check.ok) {
        if (check.reason !== 'already_used' && q.qitemNo >= 32 && q.qitemNo <= 44) {
          console.log(
            `  [SKIP R${round} Q${q.qitemNo}] (${q.eraName} / ${check.reason}) ${q.explanation.slice(0, 58).replace(/\s+/g, ' ')}...`
          );
        }
        continue;
      }

      const parsed =
        parseQuestionBlock(txt8to12, q.qitemNo) || parseQuestionBlock(txt4to8, q.qitemNo);
      if (!parsed) {
        missed.push(`R${round} Q${q.qitemNo}: not found in text`);
        continue;
      }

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
      if (choices.length !== 5 || choices.some((c) => !c)) {
        missed.push(`R${round} Q${q.qitemNo}: choices incomplete (${JSON.stringify(choices)})`);
        continue;
      }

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
        eraId: 'era-7-colonial',
        imageUrl: relWebp,
        questionText: q.qitemTitle.trim(),
        choices,
        isPhotoChoice: parsed.isPhotoChoice,
        answer: verifiedAnswer,
        officialExplanation: q.explanation.trim(),
        rawStimulusBlock: parsed.rawBlock.slice(0, 1100),
      });
    }
  }

  candidates.sort((a, b) => b.examRound - a.examRound || a.questionNumber - b.questionNumber);
  await fs.writeFile(
    path.join(RAW_EXAMS_DIR, 'part7-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 7 (Colonial Era) questions ready: ${candidates.length}`);
  if (missed.length) console.log('Missed:', missed);
  for (const c of candidates) {
    console.log(
      `  [${c.id}] (${c.examYear}) ${c.questionText} | photo=${c.isPhotoChoice} | ans=${c.answer} (${c.points}점) | ${c.officialExplanation
        .slice(0, 58)
        .replace(/\s+/g, ' ')}...`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
