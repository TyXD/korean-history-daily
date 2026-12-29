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

async function extractPagesText(pdfBuf, startPage = 4, endPage = 8) {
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

function isPart4JoseonEarlyQuestion(q, existingIds) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (existingIds.has(qid)) return false;
  if (q.qitemNo < 16 || q.qitemNo > 27) return false;
  if (q.eraName && !q.eraName.includes('조선')) return false;

  const lead = q.explanation.slice(0, 220);

  // Explicit Late Joseon (Part 5) primary topic markers -> reserve for Part 5!
  const lateJoseonMarkers = [
    '예송',
    '환국',
    '기사환국',
    '경신환국',
    '갑술환국',
    '현종',
    '숙종',
    '영조',
    '정조',
    '탕평',
    '이인좌',
    '균역법',
    '속대전',
    '장용영',
    '규장각',
    '초계문신',
    '수원 화성',
    '화성',
    '신해통공',
    '세도 정치',
    '비변사가 최고',
    '삼정의 문란',
    '홍경래',
    '임술 농민',
    '진주 농민',
    '안핵사',
    '삼정이정청',
    '영정법',
    '공인',
    '상평통보',
    '사상',
    '만상',
    '내상',
    '송상',
    '경강상인',
    '보부상',
    '덕대',
    '모내기법이 전국',
    '상품 작물',
    '공명첩',
    '납속',
    '서얼 허통',
    '실학',
    '유형원',
    '이익',
    '성호사설',
    '박지원',
    '열하일기',
    '박제가',
    '북학의',
    '정약용',
    '목민심서',
    '경세유표',
    '정제두',
    '양명학',
    '동사강목',
    '안정복',
    '유득공',
    '발해고',
    '김정호',
    '대동여지도',
    '택리지',
    '정선',
    '인왕제색도',
    '금강전도',
    '김홍도',
    '신윤복',
    '김정희',
    '세한도',
    '추사체',
    '판소리',
    '탈춤',
    '민화',
    '달항아리',
    '청화 백자',
    '천주교',
    '신유박해',
    '동학',
    '최제우',
    '백두산정계비',
    '통신사',
    '기유약조',
    '울릉도 쟁계',
    '안용복',
    '나선 정벌',
  ];

  const earlyJoseonMarkers = [
    '태조',
    '정도전',
    '정종',
    '태종',
    '호패법',
    '6조 직계제',
    '사병 혁파',
    '신문고',
    '세종',
    '집현전',
    '훈민정음',
    '의정부 서사제',
    '4군 6진',
    '최윤덕',
    '김종서',
    '쓰시마',
    '이종무',
    '계해약조',
    '3포',
    '연분9등법',
    '전분6등법',
    '농사직설',
    '칠정산',
    '삼강행실도',
    '세조',
    '계유정난',
    '직전법',
    '원각사지',
    '성종',
    '경국대전',
    '홍문관',
    '동국통감',
    '동국여지승람',
    '국조오례의',
    '악학궤범',
    '연산군',
    '무오사화',
    '갑자사화',
    '중종',
    '조광조',
    '기묘사화',
    '현량과',
    '소격서',
    '위훈 삭제',
    '비변사 설치',
    '3포 왜란',
    '백운동 서원',
    '주세붕',
    '명종',
    '을사사화',
    '을묘왜변',
    '임꺽정',
    '선조',
    '붕당',
    '동인',
    '서인',
    '이황',
    '성학십도',
    '이이',
    '성학집요',
    '임진왜란',
    '정유재란',
    '이순신',
    '한산도',
    '명량',
    '행주',
    '진주성',
    '김시민',
    '권율',
    '곽재우',
    '훈련도감',
    '제승방략',
    '진관 체제',
    '광해군',
    '강홍립',
    '중립 외교',
    '동의보감',
    '허준',
    '인조반정',
    '인조',
    '이괄의 난',
    '정묘호란',
    '병자호란',
    '남한산성',
    '삼전도',
    '척화파',
    '주화파',
    '최명길',
    '김상헌',
    '의정부',
    '승정원',
    '의금부',
    '사헌부',
    '사간원',
    '3사',
    '춘추관',
    '조선왕조실록',
    '성균관',
    '한성부',
    '유향소',
    '경재소',
    '관수관급제',
    '분청사기',
    '몽유도원도',
    '안견',
    '강희안',
    '고사관수도',
    '금오신화',
    '김시습',
    '천상열차분야지도',
    '혼일강리역대국도지도',
    '앙부일구',
    '자격루',
    '측우기',
    '향약집성방',
    '의방유취',
  ];

  // Check first sentence primarily
  const firstSent = q.explanation.split(/[.다]\s/)[0] || lead;
  if (earlyJoseonMarkers.some((m) => firstSent.includes(m))) return true;
  if (lateJoseonMarkers.some((m) => firstSent.includes(m))) return false;
  if (earlyJoseonMarkers.some((m) => lead.includes(m)) && !lateJoseonMarkers.some((m) => lead.includes(m))) {
    return true;
  }
  return false;
}

async function main() {
  const p1 = JSON.parse(await fs.readFile('src/data/questions/era-1-prehistoric.json', 'utf8'));
  const p2 = JSON.parse(await fs.readFile('src/data/questions/era-2-ancient.json', 'utf8'));
  const p3 = JSON.parse(await fs.readFile('src/data/questions/era-3-goryeo.json', 'utf8'));
  const existingIds = new Set([...p1, ...p2, ...p3].map((q) => q.id));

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

    const txtPath = path.join(pagesDir, `round-${round}.txt`);
    let txt = '';
    try {
      txt = await fs.readFile(txtPath, 'utf8');
    } catch {
      if (m.examPdf?.url) {
        console.log(`Streaming Round ${round} exam PDF (pages 4~8)...`);
        const res = await fetch(m.examPdf.url, {
          headers: { 'User-Agent': UA, Referer: 'https://www.historyexam.go.kr/web/qbank/res' },
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          txt = await extractPagesText(buf, 4, 8);
          await fs.writeFile(txtPath, txt, 'utf8');
        }
      }
    }
    console.log(`  Round ${round} pages 4~8 text length: ${txt.length}`);
  }

  const candidates = [];
  for (const round of targetRounds) {
    const qData = JSON.parse(
      await fs.readFile(path.join(RAW_EXAMS_DIR, 'qitems', `round-${round}.json`), 'utf8')
    );
    // Combine pages2to6 + pages4to8 just in case Q18/19 sits on page 4 boundary
    const txt2to6 = await fs
      .readFile(path.join(RAW_EXAMS_DIR, 'pages2to6-texts', `round-${round}.txt`), 'utf8')
      .catch(() => '');
    const txt4to8 = await fs
      .readFile(path.join(pagesDir, `round-${round}.txt`), 'utf8')
      .catch(() => '');
    const combinedTxt = `${txt2to6}\n${txt4to8}`;
    if (combinedTxt.length < 500) continue;

    for (const q of qData.qitems) {
      const item = {
        round,
        year: Number(String(qData.examDate).slice(0, 4)),
        examDate: qData.examDate,
        ...q,
      };
      if (!isPart4JoseonEarlyQuestion(item, existingIds)) continue;

      const parsed = parseQuestionBlock(txt4to8, q.qitemNo) || parseQuestionBlock(txt2to6, q.qitemNo);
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
        eraId: 'era-4-joseon-early',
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
    path.join(RAW_EXAMS_DIR, 'part4-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 4 (Joseon Early) questions ready: ${candidates.length}`);
  for (const c of candidates) {
    console.log(
      `  [${c.id}] (${c.examYear}) ${c.questionText} | ans=${c.answer} (${c.points}점) | ${c.officialExplanation
        .slice(0, 55)
        .replace(/\s+/g, ' ')}...`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
