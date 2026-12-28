import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const BASE = 'https://www.historyexam.go.kr';
const RAW_EXAMS_DIR = path.resolve('data/raw/exams');
const CROPS_OUT_DIR = path.resolve('public/exam-crops');

// Determine whether a question in Q1~Q4 belongs to Part 1 (era-1-prehistoric: 선사·고조선·여러 나라의 성장)
// vs Part 2 (era-2-ancient: 삼국 중앙집권 국가 발전 - 근초고왕, 장수왕, 진흥왕, 성왕, 무령왕, 신라 금관/돌무지덧널무덤, 가야 연맹 복속 등)
function isPart1Question(q) {
  if (q.qitemNo > 4) return false;
  const text = `${q.qitemTitle} ${q.explanation}`;

  // Explicit Part 2 (Three Kingdoms / Gaya royal / Buddhist / tomb artifacts) markers
  const part2Markers = [
    '무령왕',
    '근초고왕',
    '장수왕',
    '개로왕',
    '진흥왕',
    '성왕',
    '관산성',
    '법흥왕',
    '금관가야',
    '대안리',
    '미륵사지',
    '천마총',
    '황남대총',
    '돌무지덧널무덤',
    '금관 특별전',
    '백제본기',
    '신라본기',
  ];
  const part1Markers = [
    '구석기',
    '신석기',
    '청동기',
    '철기',
    '주먹도끼',
    '빗살무늬',
    '가락바퀴',
    '고인돌',
    '반달 돌칼',
    '반달돌칼',
    '비파형 동검',
    '세형동검',
    '명도전',
    '오수전',
    '송국리',
    '전곡리',
    '암사동',
    '석장리',
    '패총',
    '고조선',
    '단군',
    '위만',
    '준왕',
    '우거왕',
    '왕검성',
    '8조',
    '부여',
    '옥저',
    '동예',
    '삼한',
    '마한',
    '진한',
    '변한',
    '사출도',
    '영고',
    '동맹',
    '무천',
    '소도',
    '천군',
    '서옥제',
    '민며느리제',
    '책화',
    '단궁',
    '과하마',
    '반어피',
    '가족 공동',
    '상가, 대로, 패자',
    '대로, 패자',
    '고추가',
  ];

  // Check primary subject of the question (first sentence of explanation usually identifies the answer era/country)
  const firstSent = q.explanation.split(/[.다]\s/)[0] || q.explanation;
  if (part2Markers.some((m) => firstSent.includes(m))) return false;
  if (part1Markers.some((m) => firstSent.includes(m))) return true;
  if (q.qitemNo === 1) return true;
  return part1Markers.some((m) => text.includes(m)) && !part2Markers.some((m) => text.includes(m));
}

async function extractPage1TextFromPdfBuffer(buf) {
  const data = new Uint8Array(buf);
  const loadingTask = pdfjsLib.getDocument({ data, useSystemFonts: true });
  const doc = await loadingTask.promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  // Sort items approximately by column (left col x < pageWidth/2, right col x >= pageWidth/2), then y descending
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

  // Group lines by similar y within same col
  const lines = [];
  for (const it of items) {
    const prev = lines.at(-1);
    if (prev && prev.col === it.col && Math.abs(prev.y - it.y) <= 4) {
      prev.text += (prev.text.endsWith(' ') || it.str.startsWith(' ') ? '' : ' ') + it.str;
    } else {
      lines.push({ col: it.col, y: it.y, text: it.str });
    }
  }
  return lines.map((l) => l.text.replace(/\s+/g, ' ').trim()).join('\n');
}

async function main() {
  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );
  const qitemsDir = path.join(RAW_EXAMS_DIR, 'qitems');
  const files = (await fs.readdir(qitemsDir)).filter((f) => f.endsWith('.json'));

  const selected = [];
  for (const f of files) {
    const roundData = JSON.parse(await fs.readFile(path.join(qitemsDir, f), 'utf8'));
    const round = roundData.time;
    const year = Number(String(roundData.examDate).slice(0, 4));
    for (const q of roundData.qitems) {
      if (isPart1Question(q)) {
        selected.push({
          round,
          year,
          examDate: roundData.examDate,
          ...q,
        });
      }
    }
  }

  selected.sort((a, b) => b.round - a.round || a.qitemNo - b.qitemNo);
  console.log(`Matched Part 1 questions across structured rounds (66~80): ${selected.length}`);
  for (const q of selected) {
    console.log(`  R${q.round} (${q.year}) Q${q.qitemNo}: ${q.qitemTitle} -> ans=${q.answer}`);
  }

  // Download & optimize official question images to WebP
  await fs.mkdir(CROPS_OUT_DIR, { recursive: true });
  for (const q of selected) {
    const roundDir = path.join(CROPS_OUT_DIR, `round-${q.round}`);
    await fs.mkdir(roundDir, { recursive: true });
    const outWebp = path.join(roundDir, `q${String(q.qitemNo).padStart(2, '0')}.webp`);
    try {
      await fs.access(outWebp);
    } catch {
      const imgUrl = `${BASE}${q.qitemImageUrl}`;
      const res = await fetch(imgUrl);
      if (!res.ok) throw new Error(`Failed image ${imgUrl}: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await sharp(buf).webp({ quality: 86 }).toFile(outWebp);
    }
    q.localImageUrl = `exam-crops/round-${q.round}/q${String(q.qitemNo).padStart(2, '0')}.webp`;
  }
  console.log('All Part 1 official question images saved as WebP!');

  // Test PDF page 1 text extraction on Round 80 first to check vector text quality
  const r80 = manifest.find((m) => m.round === 80);
  if (r80?.examPdf?.url) {
    console.log('Testing PDF Page 1 text extraction on Round 80...');
    const pdfRes = await fetch(r80.examPdf.url);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    await fs.mkdir(path.join(RAW_EXAMS_DIR, 'pdfs'), { recursive: true });
    await fs.writeFile(path.join(RAW_EXAMS_DIR, 'pdfs', 'round-80.pdf'), pdfBuf);
    const p1Text = await extractPage1TextFromPdfBuffer(pdfBuf);
    console.log('--- Round 80 Page 1 Extracted Text ---\n' + p1Text);
  }

  await fs.writeFile(
    path.join(RAW_EXAMS_DIR, 'part1-candidates.json'),
    JSON.stringify(selected, null, 2),
    'utf8'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
