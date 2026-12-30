import type { EraMeta, LectureNote, ExamQuestion, CurriculumVideo } from '../types/study';
import era1LecturesRaw from './lectures/era-1-prehistoric.json';
import era2LecturesRaw from './lectures/era-2-ancient.json';
import era3LecturesRaw from './lectures/era-3-goryeo.json';
import era4LecturesRaw from './lectures/era-4-joseon-early.json';
import era5LecturesRaw from './lectures/era-5-joseon-late.json';
import era6LecturesRaw from './lectures/era-6-modern-open.json';
import era7LecturesRaw from './lectures/era-7-colonial.json';
import era8LecturesRaw from './lectures/era-8-contemporary.json';
import era1QuestionsRaw from './questions/era-1-prehistoric.json';
import era2QuestionsRaw from './questions/era-2-ancient.json';
import era3QuestionsRaw from './questions/era-3-goryeo.json';
import era4QuestionsRaw from './questions/era-4-joseon-early.json';
import era5QuestionsRaw from './questions/era-5-joseon-late.json';
import era6QuestionsRaw from './questions/era-6-modern-open.json';
import era7QuestionsRaw from './questions/era-7-colonial.json';
import era8QuestionsRaw from './questions/era-8-contemporary.json';
import curriculumRaw from './playlist-curriculum.json';

export const ERAS: EraMeta[] = [
  {
    id: 'era-1-prehistoric',
    order: 1,
    shortName: '1파트 · 석기·철기',
    name: '석기·철기 (선사·여러 나라)',
    periodLabel: '약 70만 년 전 ~ 기원전 1세기',
    chapterRange: '2강 ~ 3강',
    lectureCount: 4,
    examWeightLabel: '회차당 2~3문항 필수 출제',
    ready: true,
  },
  {
    id: 'era-2-ancient',
    order: 2,
    shortName: '2파트 · 고대',
    name: '고대 (삼국·남북국 시대)',
    periodLabel: '기원전 1세기 ~ 10세기 초',
    chapterRange: '4강 ~ 9강',
    lectureCount: 18,
    examWeightLabel: '회차당 7~8문항 출제',
    ready: true,
  },
  {
    id: 'era-3-goryeo',
    order: 3,
    shortName: '3파트 · 고려',
    name: '고려 시대',
    periodLabel: '918년 ~ 1392년',
    chapterRange: '10강 ~ 15강',
    lectureCount: 21,
    examWeightLabel: '회차당 7~8문항 출제',
    ready: true,
  },
  {
    id: 'era-4-joseon-early',
    order: 4,
    shortName: '4파트 · 조선 전기',
    name: '조선 전기 (건국 ~ 양 난)',
    periodLabel: '1392년 ~ 17세기 초',
    chapterRange: '16강 ~ 21강',
    lectureCount: 18,
    examWeightLabel: '회차당 5~6문항 출제',
    ready: true,
  },
  {
    id: 'era-5-joseon-late',
    order: 5,
    shortName: '5파트 · 조선 후기',
    name: '조선 후기 (붕당·탕평·실학·서민문화)',
    periodLabel: '17세기 ~ 1863년',
    chapterRange: '22강 ~ 27강',
    lectureCount: 16,
    examWeightLabel: '회차당 5~6문항 출제',
    ready: true,
  },
  {
    id: 'era-6-modern-open',
    order: 6,
    shortName: '6파트 · 근대(개항기)',
    name: '근대 (흥선대원군 ~ 국권 피탈)',
    periodLabel: '1863년 ~ 1910년',
    chapterRange: '28강 ~ 33강',
    lectureCount: 20,
    examWeightLabel: '회차당 8~9문항 출제',
    ready: true,
  },
  {
    id: 'era-7-colonial',
    order: 7,
    shortName: '7파트 · 일제강점기',
    name: '일제강점기 (식민 통치와 민족 독립운동)',
    periodLabel: '1910년 ~ 1945년',
    chapterRange: '34강 ~ 37강',
    lectureCount: 14,
    examWeightLabel: '회차당 7~8문항 출제',
    ready: true,
  },
  {
    id: 'era-8-contemporary',
    order: 8,
    shortName: '8파트 · 현대',
    name: '현대 (광복·민주주의·경제와 통일)',
    periodLabel: '1945년 ~ 현재',
    chapterRange: '38강 ~ 40강',
    lectureCount: 12,
    examWeightLabel: '회차당 5~6문항 출제',
    ready: true,
  },
];

export const ALL_LECTURES: LectureNote[] = [
  ...(era1LecturesRaw as LectureNote[]),
  ...(era2LecturesRaw as LectureNote[]),
  ...(era3LecturesRaw as LectureNote[]),
  ...(era4LecturesRaw as LectureNote[]),
  ...(era5LecturesRaw as LectureNote[]),
  ...(era6LecturesRaw as LectureNote[]),
  ...(era7LecturesRaw as LectureNote[]),
  ...(era8LecturesRaw as LectureNote[]),
];
export const ALL_QUESTIONS: ExamQuestion[] = [
  ...(era1QuestionsRaw as ExamQuestion[]),
  ...(era2QuestionsRaw as ExamQuestion[]),
  ...(era3QuestionsRaw as ExamQuestion[]),
  ...(era4QuestionsRaw as ExamQuestion[]),
  ...(era5QuestionsRaw as ExamQuestion[]),
  ...(era6QuestionsRaw as ExamQuestion[]),
  ...(era7QuestionsRaw as ExamQuestion[]),
  ...(era8QuestionsRaw as ExamQuestion[]),
];
export const PLAYLIST_CURRICULUM: CurriculumVideo[] = (
  curriculumRaw as CurriculumVideo[]
).filter((v) => v.isLecture);
