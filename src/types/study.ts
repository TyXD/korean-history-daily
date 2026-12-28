export type EraId =
  | 'era-1-prehistoric'
  | 'era-2-ancient'
  | 'era-3-goryeo'
  | 'era-4-joseon-early'
  | 'era-5-joseon-late'
  | 'era-6-modern-open'
  | 'era-7-colonial'
  | 'era-8-contemporary';

export interface EraMeta {
  id: EraId;
  order: number;
  shortName: string;
  name: string;
  periodLabel: string;
  chapterRange: string;
  lectureCount: number;
  examWeightLabel: string;
  ready: boolean;
}

export interface CurriculumVideo {
  index: number;
  videoId: string;
  title: string;
  cleanTitle: string;
  lengthText: string;
  durationSec: number;
  chapterNo: number;
  subNo: number;
  isLecture: boolean;
  eraId: EraId | null;
}

export interface FlowDiagramItem {
  badge: string;
  title: string;
  sub?: string;
}

export interface FlowDiagram {
  title: string;
  type: 'flow' | 'vs';
  items: FlowDiagramItem[];
}

export interface StructuredPoint {
  label: string;
  text: string;
}

export interface StorySection {
  heading: string;
  context: string;
  diagram?: FlowDiagram;
  points: StructuredPoint[];
}

export interface SummaryTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

export interface LectureNote {
  id: string;
  playlistIndex: number;
  chapterLabel: string;
  eraId: EraId;
  title: string;
  rawVideoTitle: string;
  youtubeId: string;
  durationText: string;
  durationSec: number;
  boardTimestampSec: number;
  keywords: string[];
  oneLineSummary: string;
  openingQuote?: string;
  storySections: StorySection[];
  summaryTable: SummaryTable;
  secondaryTable?: SummaryTable;
  examTraps: string[];
}

export interface ExamQuestion {
  id: string;
  examRound: number;
  examYear: number;
  examDate: string;
  questionNumber: number;
  points: number;
  eraId: EraId;
  subTopic: string;
  keywords: string[];
  linkedLectureId: string;
  imageUrl: string;
  questionText: string;
  choices: [string, string, string, string, string];
  answer: 1 | 2 | 3 | 4 | 5;
  clue: string;
  explanation: string;
  choiceAnalyses: [string, string, string, string, string];
}

export interface QuestionAttempt {
  questionId: string;
  selectedChoice: number;
  isCorrect: boolean;
  attempts: number;
  wrongCount: number;
  resolved: boolean;
  bookmarked: boolean;
  lastAnsweredAt: string;
}

export interface UserStudyState {
  syncCode: string;
  completedLectures: string[];
  questionAttempts: Record<string, QuestionAttempt>;
  dailyLogs: Record<
    string,
    {
      lecturesRead: string[];
      questionsSolved: string[];
      completedCourse: boolean;
    }
  >;
  updatedAt: string;
}
