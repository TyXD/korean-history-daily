import type { CurriculumVideo, EraId, EraMeta, LectureNote } from '../types/study';

export interface ChapterTocGroup {
  chapterNo: number;
  chapterTitle: string;
  shortTopic: string;
  eraId: EraId;
  lectures: LectureNote[];
  videos: CurriculumVideo[];
  doneCount: number;
  totalCount: number;
  questionCount: number;
}

export interface EraTocGroup {
  era: EraMeta;
  chapters: ChapterTocGroup[];
  lectures: LectureNote[];
  videos: CurriculumVideo[];
  doneCount: number;
  totalCount: number;
  questionCount: number;
}

function extractChapterTitle(rawTitle: string, chapterNo: number): {
  chapterTitle: string;
  shortTopic: string;
} {
  if (chapterNo === 21) {
    return {
      chapterTitle: '21강 조선 전기(문화2)',
      shortTopic: '문화2',
    };
  }
  const beforePipe = rawTitle.split('｜')[0] || '';
  const afterSlash = (beforePipe.split('/')[1] || '').trim();
  // Clean accidental double closing parens like "22강 조선 후기(정치))"
  const openCount = (afterSlash.match(/\(/g) || []).length;
  const closeCount = (afterSlash.match(/\)/g) || []).length;
  let cleaned = afterSlash;
  if (closeCount > openCount) {
    cleaned = afterSlash.replace(/\)+$/, ')');
  }
  if (!cleaned) {
    cleaned = `${chapterNo}강`;
  }
  const parenMatch = cleaned.match(/\(([^)]+)\)/);
  const shortTopic = parenMatch
    ? parenMatch[1].trim()
    : cleaned.replace(/^\d+강\s*/, '').trim() || `${chapterNo}강`;

  return {
    chapterTitle: cleaned,
    shortTopic,
  };
}

export function buildCurriculumToc(
  eras: EraMeta[],
  lectures: LectureNote[],
  videos: CurriculumVideo[],
  completedLectureIds: string[],
  questionCountsByLecture: Record<string, number>,
  questionCountsByEra: Record<string, number>
): EraTocGroup[] {
  const completedSet = new Set(completedLectureIds);
  const lectureByVideoId = new Map(lectures.map((l) => [l.youtubeId, l]));

  return eras.map((era) => {
    const eraVideos = videos.filter((v) => v.eraId === era.id && v.isLecture);
    const eraLectures = lectures.filter((l) => l.eraId === era.id);

    const chapterMap = new Map<number, ChapterTocGroup>();
    for (const v of eraVideos) {
      let group = chapterMap.get(v.chapterNo);
      if (!group) {
        const { chapterTitle, shortTopic } = extractChapterTitle(v.title, v.chapterNo);
        group = {
          chapterNo: v.chapterNo,
          chapterTitle,
          shortTopic,
          eraId: era.id,
          lectures: [],
          videos: [],
          doneCount: 0,
          totalCount: 0,
          questionCount: 0,
        };
        chapterMap.set(v.chapterNo, group);
      }
      group.videos.push(v);
      group.totalCount += 1;

      const matchedLec = lectureByVideoId.get(v.videoId);
      if (matchedLec) {
        group.lectures.push(matchedLec);
        if (completedSet.has(matchedLec.id)) {
          group.doneCount += 1;
        }
        group.questionCount += questionCountsByLecture[matchedLec.id] || 0;
      }
    }

    const chapters = Array.from(chapterMap.values()).sort((a, b) => a.chapterNo - b.chapterNo);
    const doneCount = eraLectures.filter((l) => completedSet.has(l.id)).length;
    const totalCount = eraVideos.length || era.lectureCount;
    const questionCount = questionCountsByEra[era.id] || 0;

    return {
      era,
      chapters,
      lectures: eraLectures,
      videos: eraVideos,
      doneCount,
      totalCount,
      questionCount,
    };
  });
}
