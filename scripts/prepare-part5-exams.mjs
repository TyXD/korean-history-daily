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

async function extractPagesText(pdfBuf, startPage = 4, endPage = 9) {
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
      .replace(/\s*(?:\d+\s+)*능력검정시.*$/g, '')
      .replace(/\s*심화\s*\).*$/g, '')
      .replace(/\s+\d+(?:\s+\d+)*\s*$/g, '')
      .trim();
    choices.push(cText);
  }
  const isPhotoChoice = choices.every((c) => c.length === 0);
  return { rawBlock: block, choices, isPhotoChoice };
}

function isPart5JoseonLateQuestion(q, existingIds) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (existingIds.has(qid)) return { ok: false, reason: 'already_used' };
  if (q.qitemNo < 18 || q.qitemNo > 30) return { ok: false, reason: 'out_of_range' };

  const firstSent = q.explanation.split(/[.다]\s/)[0] || q.explanation.slice(0, 140);
  const lead = q.explanation.slice(0, 220);

  // Part 6 (Open Port / Modern: 1863 Heungseon Daewongun onwards) or Multi-era regional history centered on earlier eras
  const openPortOrOtherMarkers = [
    '흥선 대원군',
    '경복궁 중건',
    '당백전',
    '호포제',
    '사창제',
    '서원 철폐',
    '병인박해',
    '제너럴 셔먼호',
    '병인양요',
    '오페르트',
    '신미양요',
    '척화비',
    '강화도 조약',
    '조일 수호 조규',
    '수신사',
    '통리기무아문',
    '별기군',
    '영선사',
    '보빙사',
    '임오군란',
    '제물포 조약',
    '갑신정변',
    '한성 조약',
    '톈진 조약',
    '거문도',
    '방곡령',
    '동학 농민',
    '고부 농민',
    '전주 화약',
    '집강소',
    '교정청',
    '갑오개혁',
    '군국기무처',
    '홍범 14조',
    '교육입국',
    '을미사변',
    '을미개혁',
    '단발령',
    '태양력',
    '건양',
    '아관 파천',
    '독립 협회',
    '독립신문',
    '만민 공동회',
    '대한 제국',
    '광무개혁',
    '지계',
    '원수부',
    '을사늑약',
    '통감부',
    '신민회',
    '육영 공원',
    '육영공원',
    '원산학사',
    '한성순보',
    '독립문',
    '김윤후',
    '몽골 침입 당시',
  ];

  if (openPortOrOtherMarkers.some((m) => firstSent.includes(m) || lead.slice(0, 120).includes(m))) {
    return { ok: false, reason: 'open_port_or_other' };
  }

  // Must either have eraName '조선' or explicit Late Joseon marker (in case API mislabeled eraName like R77 Q26 박제가)
  const lateJoseonMarkers = [
    '조선 후기',
    '예송',
    '환국',
    '현종',
    '숙종',
    '영조',
    '정조',
    '순조',
    '헌종',
    '철종',
    '탕평',
    '세도 정치',
    '삼정의 문란',
    '진주 농민',
    '임술 농민',
    '홍경래',
    '삼정이정청',
    '대동법',
    '영정법',
    '균역법',
    '공인',
    '도고',
    '사상',
    '만상',
    '송상',
    '경강상인',
    '덕대',
    '상평통보',
    '신해통공',
    '규장각',
    '장용영',
    '화성',
    '통신사',
    '기유약조',
    '왜관',
    '백두산 정계비',
    '백두산정계비',
    '안용복',
    '송시열',
    '실학',
    '북학파',
    '유형원',
    '이익',
    '박지원',
    '박제가',
    '북학의',
    '정약용',
    '홍대용',
    '정제두',
    '김정희',
    '김홍도',
    '신윤복',
    '정선',
    '김정호',
    '대동여지도',
    '안정복',
    '유득공',
    '신유박해',
    '천주교',
    '동학',
    '중인',
    '위항',
    '공노비',
    '내시노비',
  ];

  if (q.eraName?.includes('조선') || lateJoseonMarkers.some((m) => lead.includes(m))) {
    return { ok: true, reason: 'matched' };
  }
  return { ok: false, reason: `era=${q.eraName}` };
}

async function main() {
  const p1 = JSON.parse(await fs.readFile('src/data/questions/era-1-prehistoric.json', 'utf8'));
  const p2 = JSON.parse(await fs.readFile('src/data/questions/era-2-ancient.json', 'utf8'));
  const p3 = JSON.parse(await fs.readFile('src/data/questions/era-3-goryeo.json', 'utf8'));
  const p4 = JSON.parse(await fs.readFile('src/data/questions/era-4-joseon-early.json', 'utf8'));
  const existingIds = new Set([...p1, ...p2, ...p3, ...p4].map((q) => q.id));

  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );

  const targetRounds = [80, 77, 76, 75, 72, 71, 70];
  const pagesDir = path.join(RAW_EXAMS_DIR, 'pages4to8-texts');
  await fs.mkdir(pagesDir, { recursive: true });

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
    const txt2to6 = await fs
      .readFile(path.join(RAW_EXAMS_DIR, 'pages2to6-texts', `round-${round}.txt`), 'utf8')
      .catch(() => '');
    let txt4to8 = await fs
      .readFile(path.join(pagesDir, `round-${round}.txt`), 'utf8')
      .catch(() => '');

    for (const q of qData.qitems) {
      const item = {
        round,
        year: Number(String(qData.examDate).slice(0, 4)),
        examDate: qData.examDate,
        ...q,
      };
      const check = isPart5JoseonLateQuestion(item, existingIds);
      if (!check.ok) {
        if (check.reason !== 'already_used' && q.qitemNo <= 29) {
          console.log(
            `  [SKIP R${round} Q${q.qitemNo}] (${q.eraName} / ${check.reason}) ${q.explanation.slice(0, 58).replace(/\s+/g, ' ')}...`
          );
        }
        continue;
      }

      let parsed = parseQuestionBlock(txt4to8, q.qitemNo) || parseQuestionBlock(txt2to6, q.qitemNo);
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
        eraId: 'era-5-joseon-late',
        imageUrl: relWebp,
        questionText: q.qitemTitle.trim(),
        choices,
        isPhotoChoice: parsed.isPhotoChoice,
        answer: verifiedAnswer,
        officialExplanation: q.explanation.trim(),
        rawStimulusBlock: parsed.rawBlock.slice(0, 950),
      });
    }
  }

  candidates.sort((a, b) => b.examRound - a.examRound || a.questionNumber - b.questionNumber);
  await fs.writeFile(
    path.join(RAW_EXAMS_DIR, 'part5-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 5 (Joseon Late) questions ready: ${candidates.length}`);
  if (missed.length) {
    console.log('Missed items:', missed);
  }
  for (const c of candidates) {
    console.log(
      `  [${c.id}] (${c.examYear}) ${c.questionText} | photo=${c.isPhotoChoice} | ans=${c.answer} (${c.points}점) | ${c.officialExplanation
        .slice(0, 62)
        .replace(/\s+/g, ' ')}...`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
