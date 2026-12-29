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

async function extractPagesText(pdfBuf, startPage = 8, endPage = 12) {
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

function isPart6ModernOpenQuestion(q, existingIds) {
  const qid = `exam-${q.round}-q${String(q.qitemNo).padStart(2, '0')}`;
  if (existingIds.has(qid)) return { ok: false, reason: 'already_used' };
  if (q.qitemNo < 25 || q.qitemNo > 39) return { ok: false, reason: 'out_of_range' };

  const firstSent = q.explanation.split(/[.다]\s/)[0] || q.explanation.slice(0, 140);
  const lead = q.explanation.slice(0, 220);

  // Reserve 1910~1945 Colonial Era (Part 7) and 1945~ Contemporary / Cross-era Constitutional (Part 8)
  const colonialOrLaterMarkers = [
    '무단 통치',
    '헌병 경찰',
    '회사령',
    '토지 조사',
    '문화 정치',
    '산미 증식',
    '물산 장려',
    '민립 대학',
    '3·1 운동',
    '3‧1 운동',
    '3.1 운동',
    '6·10 만세',
    '6‧10 만세',
    '광주 학생',
    '신간회',
    '근우회',
    '원산 총파업',
    '암태도',
    '의열단',
    '한인 애국단',
    '대한민국 임시 정부',
    '임시 의정원',
    '봉오동',
    '청산리',
    '자유시',
    '참의부',
    '정의부',
    '신민부',
    '한국 독립군',
    '조선 혁명군',
    '조선 의용대',
    '한국광복군',
    '한국 광복군',
    '국가 총동원',
    '민족 말살',
    '황국 신민',
    '치안 유지법',
    '대조선 국민 군단',
    '대조선 국민군단',
    '독립 의군부',
    '대한 광복회',
    '권업회',
    '신한청년당',
    '경학사',
    '신흥 무관',
    '조선어 학회',
    '조선학 운동',
    '진단 학회',
    '경평 축구',
    '을축년 대홍수',
    '경성 제국 대학',
    '심훈',
    '상록수',
    '브나로드',
    '아리랑이 처음 만들어진 시기',
    '대동단결 선언',
    '제헌 헌법',
    '숭무 학교',
  ];

  // Check Colonial / Later exclusions on the primary first sentence (plus explicit 1910s Hawaii military corps)
  if (
    colonialOrLaterMarkers.some((m) => firstSent.includes(m)) ||
    lead.includes('대조선 국민 군단') ||
    lead.includes('대조선 국민군단')
  ) {
    return { ok: false, reason: 'colonial_or_later' };
  }
  if (
    q.eraName !== '개항기' &&
    colonialOrLaterMarkers.some((m) => lead.includes(m))
  ) {
    return { ok: false, reason: 'colonial_or_later' };
  }

  // Open Port (1863 Heungseon Daewongun ~ 1910 Loss of Sovereignty) primary markers
  const openPortMarkers = [
    '흥선 대원군',
    '경복궁 중건',
    '원납전',
    '당백전',
    '호포제',
    '사창제',
    '서원 철폐',
    '비변사 폐지',
    '삼군부',
    '대전회통',
    '병인박해',
    '제너럴 셔먼호',
    '병인양요',
    '정족산성',
    '양헌수',
    '문수산성',
    '한성근',
    '외규장각',
    '오페르트',
    '신미양요',
    '광성보',
    '어재연',
    '척화비',
    '강화도 조약',
    '조일 수호 조규',
    '조미 수호',
    '조청 상민',
    '방곡령',
    '통리기무아문',
    '별기군',
    '교련병대',
    '수신사',
    '조사 시찰단',
    '영선사',
    '보빙사',
    '위정척사',
    '최익현',
    '이만손',
    '영남 만인소',
    '조선책략',
    '임오군란',
    '제물포 조약',
    '갑신정변',
    '우정총국',
    '한성 조약',
    '톈진 조약',
    '거문도',
    '유길준',
    '중립화론',
    '동학 농민',
    '고부',
    '전봉준',
    '황토현',
    '황룡촌',
    '전주 화약',
    '집강소',
    '교정청',
    '우금치',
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
    '독립문',
    '만민 공동회',
    '관민 공동회',
    '헌의 6조',
    '대한 제국',
    '광무개혁',
    '대한국 국제',
    '원수부',
    '지계',
    '한일의정서',
    '한일 의정서',
    '제1차 한일 협약',
    '메가타',
    '화폐 정리',
    '을사늑약',
    '통감부',
    '헤이그 특사',
    '한일 신협약',
    '정미 7조약',
    '기유각서',
    '을미의병',
    '을사의병',
    '정미의병',
    '13도 창의군',
    '신돌석',
    '최익현',
    '민종식',
    '허위',
    '안중근',
    '장인환',
    '전명운',
    '이재명',
    '자신회',
    '보안회',
    '헌정 연구회',
    '대한 자강회',
    '신민회',
    '대성 학교',
    '오산 학교',
    '태극 서관',
    '국채 보상',
    '상권 수호',
    '황국 중앙 총상회',
    '시전 상인',
    '육영 공원',
    '육영공원',
    '원산학사',
    '동문학',
    '배재학당',
    '이화학당',
    '한성순보',
    '한성주보',
    '황성신문',
    '제국신문',
    '대한매일신보',
    '베델',
    '경인선',
    '경부선',
    '한성 전기',
    '광혜원',
    '제중원',
    '박은식',
    '신채호',
    '독사신론',
    '국문 연구소',
    '주시경',
  ];

  if (openPortMarkers.some((m) => firstSent.includes(m))) {
    return { ok: true, reason: 'open_port_first_sent' };
  }
  if (colonialOrLaterMarkers.some((m) => firstSent.includes(m) || lead.slice(0, 120).includes(m))) {
    return { ok: false, reason: 'colonial_or_later' };
  }
  if (q.eraName === '개항기' || openPortMarkers.some((m) => lead.includes(m))) {
    return { ok: true, reason: 'open_port_matched' };
  }
  return { ok: false, reason: `era=${q.eraName}` };
}

async function main() {
  const p1 = JSON.parse(await fs.readFile('src/data/questions/era-1-prehistoric.json', 'utf8'));
  const p2 = JSON.parse(await fs.readFile('src/data/questions/era-2-ancient.json', 'utf8'));
  const p3 = JSON.parse(await fs.readFile('src/data/questions/era-3-goryeo.json', 'utf8'));
  const p4 = JSON.parse(await fs.readFile('src/data/questions/era-4-joseon-early.json', 'utf8'));
  const p5 = JSON.parse(await fs.readFile('src/data/questions/era-5-joseon-late.json', 'utf8'));
  const existingIds = new Set([...p1, ...p2, ...p3, ...p4, ...p5].map((q) => q.id));

  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );

  const targetRounds = [80, 77, 76, 75, 72, 71, 70];
  const pages4to8Dir = path.join(RAW_EXAMS_DIR, 'pages4to8-texts');
  const pages8to12Dir = path.join(RAW_EXAMS_DIR, 'pages8to12-texts');
  await fs.mkdir(pages8to12Dir, { recursive: true });

  const answerMaps = {};
  for (const round of targetRounds) {
    const m = manifest.find((x) => x.round === round);
    if (!m) continue;

    const ansMap = await fetchOfficialAnswerMap(m.pstUnqNo);
    if (ansMap) answerMaps[round] = ansMap;

    const txtPath = path.join(pages8to12Dir, `round-${round}.txt`);
    let txt = '';
    try {
      txt = await fs.readFile(txtPath, 'utf8');
    } catch {
      if (m.examPdf?.url) {
        console.log(`Streaming Round ${round} exam PDF (pages 8~12)...`);
        const res = await fetch(m.examPdf.url, {
          headers: { 'User-Agent': UA, Referer: 'https://www.historyexam.go.kr/web/qbank/res' },
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          txt = await extractPagesText(buf, 8, 12);
          await fs.writeFile(txtPath, txt, 'utf8');
        }
      }
    }
    console.log(`  Round ${round} pages 8~12 text length: ${txt.length}`);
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
      const check = isPart6ModernOpenQuestion(item, existingIds);
      if (!check.ok) {
        if (check.reason !== 'already_used' && q.qitemNo >= 27 && q.qitemNo <= 37) {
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
        eraId: 'era-6-modern-open',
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
    path.join(RAW_EXAMS_DIR, 'part6-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );
  console.log(`\nTotal verified Part 6 (Modern Open Port) questions ready: ${candidates.length}`);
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
