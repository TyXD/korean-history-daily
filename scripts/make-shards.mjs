import fs from 'node:fs/promises';

async function main() {
  const eraId = process.argv[2] || 'era-2-ancient';
  await fs.mkdir('data/shards', { recursive: true });

  const cur = JSON.parse(await fs.readFile('src/data/playlist-curriculum.json', 'utf8'))
    .filter((v) => v.eraId === eraId)
    .map((v) => ({
      ...v,
      id: `lec-${v.chapterNo}-${v.subNo}`,
      chapterLabel: `${v.chapterNo}-${v.subNo}강`,
      transcriptPath: `data/raw/transcripts/${v.videoId}.txt`,
    }));

  const lecSlices = [cur.slice(0, 5), cur.slice(5, 10), cur.slice(10, 14), cur.slice(14, 18)];
  for (let i = 0; i < lecSlices.length; i++) {
    await fs.writeFile(
      `data/shards/input-lec-${i + 1}.json`,
      JSON.stringify(lecSlices[i], null, 2),
      'utf8'
    );
  }

  const qs = JSON.parse(await fs.readFile('data/raw/exams/part2-extracted.json', 'utf8'));
  const qSlices = [qs.slice(0, 14), qs.slice(14, 28), qs.slice(28, 42)];
  for (let i = 0; i < qSlices.length; i++) {
    await fs.writeFile(
      `data/shards/input-q-${i + 1}.json`,
      JSON.stringify(qSlices[i], null, 2),
      'utf8'
    );
  }

  console.log(
    'Lecture shards:',
    lecSlices.map((s) => s.map((x) => `${x.id}(${x.cleanTitle})`))
  );
  console.log(
    'Question shards:',
    qSlices.map((s) => s.length)
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
