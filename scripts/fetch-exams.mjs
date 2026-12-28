import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://www.historyexam.go.kr';
const OUT_DIR = path.resolve('data/raw/exams');

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function main() {
  await fs.mkdir(path.join(OUT_DIR, 'qitems'), { recursive: true });

  // 1. Fetch all 5-year (2022-2026) 심화 board posts (Rounds 57~81)
  const board = await fetchJson(`${BASE}/api/site/menus/MN_0000002843/posts?page=1&size=60`);
  const advPosts = board.posts.filter((p) => p.title.includes('심화'));

  const manifest = [];
  for (const post of advPosts) {
    const roundMatch = post.title.match(/제?(\d+)회/);
    const round = roundMatch ? Number(roundMatch[1]) : null;
    if (!round || round < 57) continue;

    const detail = await fetchJson(`${BASE}/api/site/menus/MN_0000002843/posts/${post.pstUnqNo}`);
    const files = detail.files || (post.file ? [post.file] : []);
    const examPdf = files.find((f) => f.fileName.includes('문제') || f.fileName.includes('시험'));
    const answerPdf = files.find((f) => f.fileName.includes('정답'));

    manifest.push({
      round,
      year: Number(post.writtenDate.slice(0, 4)),
      writtenDate: post.writtenDate,
      pstUnqNo: post.pstUnqNo,
      title: post.title,
      examPdf: examPdf ? { fileName: examPdf.fileName, url: `${BASE}${examPdf.url}` } : null,
      answerPdf: answerPdf
        ? { fileName: answerPdf.fileName, url: `${BASE}${answerPdf.url}` }
        : null,
    });
  }
  manifest.sort((a, b) => b.round - a.round);

  // 2. Fetch structured qitems from official /api/exams (Rounds 66~80)
  const examsIndex = await fetchJson(`${BASE}/api/exams`);
  const advLevel = examsIndex.levels.find((l) => l.levelCode === '1');
  const structuredRounds = advLevel?.times || [];

  for (const t of structuredRounds) {
    const qData = await fetchJson(`${BASE}/api/exams/qitems?time=${t.time}&level=1`);
    await fs.writeFile(
      path.join(OUT_DIR, 'qitems', `round-${t.time}.json`),
      JSON.stringify({ ...t, ...qData }, null, 2),
      'utf8'
    );
    const mItem = manifest.find((m) => m.round === t.time);
    if (mItem) mItem.hasStructuredApi = true;
  }

  await fs.writeFile(
    path.join(OUT_DIR, 'exam-manifest-5yr.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );

  console.log(`Saved 5-year manifest: ${manifest.length} rounds (Rounds ${manifest.at(-1)?.round}~${manifest[0]?.round})`);
  console.log(`Saved structured qitems JSONs: ${structuredRounds.length} rounds`);

  // Preview Q1~Q3 across structured rounds to see all Part 1 questions!
  console.log('\n--- Preview Q1~Q3 across Rounds 66~80 ---');
  for (const t of structuredRounds) {
    const qData = JSON.parse(
      await fs.readFile(path.join(OUT_DIR, 'qitems', `round-${t.time}.json`), 'utf8')
    );
    for (const q of qData.qitems.slice(0, 3)) {
      console.log(
        `[R${t.time} Q${q.qitemNo}] (${q.eraName}) ${q.qitemTitle} | ans=${q.answer} | ${q.explanation.slice(0, 65)}...`
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
