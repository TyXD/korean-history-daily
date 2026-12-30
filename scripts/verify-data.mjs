import fs from 'node:fs/promises';
import path from 'node:path';

function hasRawMarkdown(str = '') {
  return /\*\*|__|###|`/.test(str);
}

function checkNoMarkdownInObject(obj, pathLabel, errors) {
  if (typeof obj === 'string') {
    if (hasRawMarkdown(obj)) {
      errors.push(`${pathLabel} contains raw markdown syntax (**, __, ###, or backtick): "${obj.slice(0, 60)}..."`);
    }
    return;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => checkNoMarkdownInObject(item, `${pathLabel}[${idx}]`, errors));
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      checkNoMarkdownInObject(v, `${pathLabel}.${k}`, errors);
    }
  }
}

async function verify() {
  const errors = [];

  const lecturesDir = path.resolve('src/data/lectures');
  const questionsDir = path.resolve('src/data/questions');

  const lecFiles = (await fs.readdir(lecturesDir)).filter((f) => f.endsWith('.json'));
  const qFiles = (await fs.readdir(questionsDir)).filter((f) => f.endsWith('.json'));

  const lectureById = new Map();
  let totalLectures = 0;

  for (const lf of lecFiles) {
    const list = JSON.parse(await fs.readFile(path.join(lecturesDir, lf), 'utf8'));
    for (const lec of list) {
      totalLectures++;
      if (!lec.id || lectureById.has(lec.id)) {
        errors.push(`[Lecture ${lf}] Duplicate or missing id: ${lec.id}`);
      }
      lectureById.set(lec.id, lec);
      if (!lec.youtubeId || !lec.title || !lec.storySections?.length) {
        errors.push(`[Lecture ${lec.id}] Missing youtubeId, title, or storySections`);
      }
      for (const [sIdx, sec] of (lec.storySections || []).entries()) {
        if (!sec.heading || !sec.context || !Array.isArray(sec.points) || !sec.points.length) {
          errors.push(
            `[Lecture ${lec.id} section ${sIdx}] Must have heading, context, and non-empty points[]`
          );
        }
        for (const pt of sec.points || []) {
          if (!pt.label || !pt.text) {
            errors.push(`[Lecture ${lec.id} section ${sIdx}] Point missing label or text`);
          }
        }
        if (sec.diagram) {
          if (!['flow', 'vs'].includes(sec.diagram.type) || !sec.diagram.items?.length) {
            errors.push(`[Lecture ${lec.id} section ${sIdx}] Invalid diagram structure`);
          }
        }
      }
      if (!lec.summaryTable?.headers?.length || !lec.summaryTable?.rows?.length) {
        errors.push(`[Lecture ${lec.id}] Missing summaryTable`);
      }
      if (!lec.examTraps?.length) {
        errors.push(`[Lecture ${lec.id}] Missing examTraps`);
      }
      if (
        typeof lec.boardTimestampSec !== 'number' ||
        lec.boardTimestampSec <= 0 ||
        lec.boardTimestampSec >= lec.durationSec
      ) {
        errors.push(
          `[Lecture ${lec.id}] Invalid boardTimestampSec (${lec.boardTimestampSec} vs duration ${lec.durationSec})`
        );
      }

      checkNoMarkdownInObject(lec, `[Lecture ${lec.id}]`, errors);
    }
  }

  let totalQuestions = 0;
  const questionIds = new Set();

  for (const qf of qFiles) {
    const list = JSON.parse(await fs.readFile(path.join(questionsDir, qf), 'utf8'));
    for (const q of list) {
      totalQuestions++;
      if (!q.id || questionIds.has(q.id)) {
        errors.push(`[Question ${qf}] Duplicate or missing id: ${q.id}`);
      }
      questionIds.add(q.id);

      if (!Array.isArray(q.choices) || q.choices.length !== 5 || q.choices.some((c) => !c.trim())) {
        errors.push(`[Question ${q.id}] Must have exactly 5 non-empty verbatim choices`);
      }
      if (![1, 2, 3, 4, 5].includes(q.answer)) {
        errors.push(`[Question ${q.id}] Invalid answer number: ${q.answer}`);
      }
      if (!Array.isArray(q.choiceAnalyses) || q.choiceAnalyses.length !== 5) {
        errors.push(`[Question ${q.id}] Must have 5 choiceAnalyses`);
      } else {
        const ansAnalysis = q.choiceAnalyses[q.answer - 1] || '';
        if (!ansAnalysis.includes('[정답]')) {
          errors.push(
            `[Question ${q.id}] Answer mismatch: answer=${q.answer}, but choiceAnalyses[${q.answer - 1}] lacks '[정답]' tag`
          );
        }
        q.choiceAnalyses.forEach((ca, idx) => {
          if (idx !== q.answer - 1 && ca.includes('[정답]')) {
            errors.push(
              `[Question ${q.id}] Distractor choiceAnalyses[${idx}] wrongly marked '[정답]'`
            );
          }
        });
      }

      const linkedLec = lectureById.get(q.linkedLectureId);
      if (!linkedLec) {
        errors.push(`[Question ${q.id}] Unknown linkedLectureId: ${q.linkedLectureId}`);
      } else if (linkedLec.eraId !== q.eraId) {
        errors.push(
          `[Question ${q.id}] Era mismatch: question eraId="${q.eraId}" vs linkedLecture (${linkedLec.id}) eraId="${linkedLec.eraId}"`
        );
      }

      const imgPath = path.resolve('public', q.imageUrl || '');
      try {
        await fs.access(imgPath);
      } catch {
        errors.push(`[Question ${q.id}] Missing cropped image file: public/${q.imageUrl}`);
      }

      // Ensure explanation/clue/choiceAnalyses have no raw markdown
      checkNoMarkdownInObject(
        {
          subTopic: q.subTopic,
          clue: q.clue,
          explanation: q.explanation,
          choiceAnalyses: q.choiceAnalyses,
        },
        `[Question ${q.id}]`,
        errors
      );
    }
  }

  console.log(`Verified ${totalLectures} lectures and ${totalQuestions} exam questions.`);
  if (errors.length > 0) {
    console.error('Verification FAILED with errors:');
    for (const e of errors) console.error(' -', e);
    process.exit(1);
  }
  console.log('ALL DATA & CLEAN FORMATTING CHECKS PASSED (0 errors)!');
}

verify().catch((err) => {
  console.error(err);
  process.exit(1);
});
