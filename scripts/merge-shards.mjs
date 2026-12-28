import fs from 'node:fs/promises';

async function main() {
  const lecs = [];
  for (let i = 1; i <= 4; i++) {
    const arr = JSON.parse(await fs.readFile(`data/shards/out-lec-${i}.json`, 'utf8'));
    lecs.push(...arr);
  }
  lecs.sort((a, b) => a.playlistIndex - b.playlistIndex);

  const qs = [];
  for (let i = 1; i <= 3; i++) {
    const arr = JSON.parse(await fs.readFile(`data/shards/out-q-${i}.json`, 'utf8'));
    qs.push(...arr);
  }
  qs.sort((a, b) => b.examRound - a.examRound || a.questionNumber - b.questionNumber);

  // Strict Commander cross-check against part2-extracted.json (verbatim & official answer key audit)
  const raw = JSON.parse(await fs.readFile('data/raw/exams/part2-extracted.json', 'utf8'));
  const rawMap = new Map(raw.map((r) => [r.id, r]));

  for (const q of qs) {
    const src = rawMap.get(q.id);
    if (!src) throw new Error(`Unexpected question id: ${q.id}`);
    if (q.answer !== src.answer) {
      throw new Error(`Answer drift on ${q.id}: got ${q.answer}, expected ${src.answer}`);
    }
    if (q.questionText !== src.questionText) {
      throw new Error(`QuestionText drift on ${q.id}`);
    }
    for (let idx = 0; idx < 5; idx++) {
      if (q.choices[idx] !== src.choices[idx]) {
        throw new Error(`Choice ${idx + 1} verbatim drift on ${q.id}`);
      }
    }
    // Strip any leftover temp keys just in case
    delete q.isPhotoChoice;
    delete q.officialExplanation;
    delete q.rawStimulusBlock;
  }

  await fs.writeFile(
    'src/data/lectures/era-2-ancient.json',
    JSON.stringify(lecs, null, 2),
    'utf8'
  );
  await fs.writeFile(
    'src/data/questions/era-2-ancient.json',
    JSON.stringify(qs, null, 2),
    'utf8'
  );

  // Clean temporary shards folder
  await fs.rm('data/shards', { recursive: true, force: true });
  console.log(`Merged & audited ${lecs.length} Ancient lectures and ${qs.length} Ancient exam questions with 0 verbatim/answer drift!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
