import fs from 'node:fs/promises';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const RAW_EXAMS_DIR = path.resolve('data/raw/exams');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function extractPagesText(pdfBuf, maxPage = 2) {
  const data = new Uint8Array(pdfBuf);
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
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
    return { rawBlock: block, choices: [] };
  }
  const choices = [];
  for (let i = 0; i < 5; i++) {
    const start = positions[i] + 1;
    const end = i < 4 ? positions[i + 1] : block.length;
    let cText = block
      .slice(start, end)
      .replace(/\n+/g, ' ')
      .replace(/\s*(?:\d+\s+)*능력검정시험 문제지.*$/g, '')
      .replace(/\s+\d+(?:\s+\d+)*\s*$/g, '')
      .trim();
    choices.push(cText);
  }
  return { rawBlock: block, choices };
}

async function main() {
  const manifest = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'exam-manifest-5yr.json'), 'utf8')
  );
  const candidates = JSON.parse(
    await fs.readFile(path.join(RAW_EXAMS_DIR, 'part1-candidates.json'), 'utf8')
  );

  const rounds = [...new Set(candidates.map((c) => c.round))];
  const txtDir = path.join(RAW_EXAMS_DIR, 'page1-texts');
  await fs.mkdir(txtDir, { recursive: true });

  // Clean up cached 20MB PDFs after extracting text so OneDrive stays light
  const r80Pdf = path.join(RAW_EXAMS_DIR, 'pdfs', 'round-80.pdf');
  try {
    const buf80 = await fs.readFile(r80Pdf);
    const txt80 = await extractPagesText(buf80, 2);
    await fs.writeFile(path.join(txtDir, 'round-80.txt'), txt80, 'utf8');
    await fs.unlink(r80Pdf);
  } catch {}

  for (const round of rounds) {
    const txtPath = path.join(txtDir, `round-${round}.txt`);
    try {
      await fs.access(txtPath);
      continue;
    } catch {}
    const m = manifest.find((x) => x.round === round);
    if (!m?.examPdf?.url) {
      console.warn(`No PDF URL for round ${round}`);
      continue;
    }
    console.log(`Fetching Round ${round} PDF in memory...`);
    const res = await fetch(m.examPdf.url, {
      headers: { 'User-Agent': UA, Referer: 'https://www.historyexam.go.kr/web/qbank/res' },
    });
    if (!res.ok) {
      console.warn(`Failed Round ${round}: HTTP ${res.status}`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const extracted = await extractPagesText(buf, 2);
    await fs.writeFile(txtPath, extracted, 'utf8');
    console.log(`  -> Saved round-${round}.txt (${extracted.length} chars)`);
  }

  for (const q of candidates) {
    try {
      const txt = await fs.readFile(path.join(txtDir, `round-${q.round}.txt`), 'utf8');
      const parsed = parseQuestionBlock(txt, q.qitemNo);
      q.extractedChoices = parsed?.choices || [];
      q.rawBlock = parsed?.rawBlock || '';
    } catch {
      q.extractedChoices = [];
    }
  }

  await fs.writeFile(
    path.join(RAW_EXAMS_DIR, 'part1-extracted.json'),
    JSON.stringify(candidates, null, 2),
    'utf8'
  );

  for (const q of candidates) {
    console.log(
      `[R${q.round} Q${q.qitemNo}] ans=${q.answer} | choices=${q.extractedChoices.length} | ${q.extractedChoices
        .map((c, idx) => `${idx + 1}:${c.slice(0, 16)}`)
        .join(' / ')}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
