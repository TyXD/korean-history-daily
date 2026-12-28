import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  RotateCcw,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type {
  EraId,
  EraMeta,
  ExamQuestion,
  LectureNote,
  QuestionAttempt,
} from '../types/study';
import { LightDismissDialog } from './LightDismissDialog';

export interface QuizSessionConfig {
  modeLabel: string;
  filterEraId?: EraId;
  filterLectureId?: string;
  customQuestionIds?: string[];
  onlyUnsolved?: boolean;
}

interface QuizSolverProps {
  eras: EraMeta[];
  questions: ExamQuestion[];
  lectures: LectureNote[];
  attempts: Record<string, QuestionAttempt>;
  sessionConfig: QuizSessionConfig;
  onChangeFilter: (cfg: QuizSessionConfig) => void;
  onAnswerQuestion: (questionId: string, selectedChoice: number, isCorrect: boolean) => void;
  onToggleBookmark: (questionId: string) => void;
  onOpenLecture: (lectureId: string) => void;
}

const CHOICE_CIRCLES = ['①', '②', '③', '④', '⑤'];

function parseChoiceAnalysisText(raw: string): { isAns: boolean; cleanText: string } {
  const isAns = raw.includes('[정답]');
  const cleanText = raw
    .replace(/^[①②③④⑤1-5][.)\s]*/, '')
    .replace(/\[정답\]\s*/g, '')
    .replace(/\*\*/g, '')
    .trim();
  return { isAns, cleanText };
}

function StructuredClue({ clue }: { clue: string }) {
  const parts = clue.split(/\s*(?:→|=>)\s*/);
  if (parts.length >= 2) {
    const target = parts[parts.length - 1];
    const clues = parts
      .slice(0, -1)
      .join(', ')
      .split(/\s*[,/]\s*/)
      .filter(Boolean);
    return (
      <div className="clue-visual-box">
        <div className="clue-visual-box__label">사료 핵심 단서</div>
        <div className="clue-visual-box__flow">
          <div className="clue-chips">
            {clues.map((c, idx) => (
              <span key={idx} className="clue-chip">
                {c}
              </span>
            ))}
          </div>
          <span className="clue-arrow" aria-hidden="true">
            ⇒
          </span>
          <span className="clue-target-badge">{target}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="clue-visual-box">
      <div className="clue-visual-box__label">사료 핵심 단서</div>
      <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>{clue}</div>
    </div>
  );
}

export function QuizSolver({
  eras,
  questions,
  lectures,
  attempts,
  sessionConfig,
  onChangeFilter,
  onAnswerQuestion,
  onToggleBookmark,
  onOpenLecture,
}: QuizSolverProps) {
  const readyEras = useMemo(() => eras.filter((e) => e.ready), [eras]);

  const filteredQuestions = useMemo(() => {
    if (sessionConfig.customQuestionIds?.length) {
      const idSet = new Set(sessionConfig.customQuestionIds);
      return questions.filter((q) => idSet.has(q.id));
    }
    let list = questions;
    if (sessionConfig.filterEraId) {
      list = list.filter((q) => q.eraId === sessionConfig.filterEraId);
    }
    if (sessionConfig.filterLectureId) {
      list = list.filter((q) => q.linkedLectureId === sessionConfig.filterLectureId);
    }
    if (sessionConfig.onlyUnsolved) {
      list = list.filter((q) => !attempts[q.id]);
    }
    return list;
  }, [questions, sessionConfig, attempts]);

  const visibleLectures = useMemo(() => {
    if (sessionConfig.filterEraId) {
      return lectures.filter((l) => l.eraId === sessionConfig.filterEraId);
    }
    if (sessionConfig.filterLectureId) {
      const target = lectures.find((l) => l.id === sessionConfig.filterLectureId);
      if (target) return lectures.filter((l) => l.eraId === target.eraId);
    }
    return lectures;
  }, [lectures, sessionConfig.filterEraId, sessionConfig.filterLectureId]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionPicks, setSessionPicks] = useState<Record<string, number>>({});
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    setCurrentIndex(0);
    setSessionPicks({});
  }, [
    sessionConfig.modeLabel,
    sessionConfig.filterEraId,
    sessionConfig.filterLectureId,
    sessionConfig.onlyUnsolved,
    sessionConfig.customQuestionIds?.join(','),
  ]);

  const safeIndex = Math.min(currentIndex, Math.max(0, filteredQuestions.length - 1));
  const currentQ = filteredQuestions[safeIndex];

  const resolveAssetUrl = (relPath: string) => {
    const base = import.meta.env.BASE_URL || './';
    return `${base.endsWith('/') ? base : `${base}/`}${relPath.replace(/^\//, '')}`;
  };

  if (!currentQ) {
    return (
      <div>
        <div className="card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <h2 style={{ fontSize: '1.1rem', marginBlockEnd: '0.5rem' }}>
            해당 조건의 문제를 모두 풀었습니다!
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginBlockEnd: '1rem' }}>
            전체 기출 보기로 전환해서 다시 복습해 볼까요?
          </p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => onChangeFilter({ modeLabel: `전체 기출 (${questions.length}문항)` })}
          >
            전체 기출 보기로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const pickedChoice = sessionPicks[currentQ.id] ?? null;
  const isGraded = pickedChoice !== null;
  const isCorrect = pickedChoice === currentQ.answer;
  const savedAttempt = attempts[currentQ.id];
  const isBookmarked = Boolean(savedAttempt?.bookmarked);
  const linkedLecture = lectures.find((l) => l.id === currentQ.linkedLectureId);

  const handlePickChoice = (choiceNum: number) => {
    if (isGraded) return;
    setSessionPicks((prev) => ({ ...prev, [currentQ.id]: choiceNum }));
    onAnswerQuestion(currentQ.id, choiceNum, choiceNum === currentQ.answer);
  };

  const handleRetryCurrent = () => {
    setSessionPicks((prev) => {
      const next = { ...prev };
      delete next[currentQ.id];
      return next;
    });
  };

  const sessionCorrectCount = filteredQuestions.filter(
    (q) => sessionPicks[q.id] === q.answer
  ).length;
  const sessionAnsweredCount = filteredQuestions.filter(
    (q) => sessionPicks[q.id] != null
  ).length;

  return (
    <div>
      {/* Era Filter Chips */}
      {readyEras.length > 1 && (
        <div className="chip-scroller" role="group" aria-label="기출 시대 파트 선택">
          <button
            type="button"
            className="chip"
            aria-pressed={!sessionConfig.filterEraId && !sessionConfig.filterLectureId && !sessionConfig.customQuestionIds}
            onClick={() => onChangeFilter({ modeLabel: '전체 기출' })}
          >
            전체 파트 ({questions.length})
          </button>
          {readyEras.map((era) => {
            const cnt = questions.filter((q) => q.eraId === era.id).length;
            return (
              <button
                key={era.id}
                type="button"
                className="chip"
                aria-pressed={sessionConfig.filterEraId === era.id}
                onClick={() =>
                  onChangeFilter({
                    modeLabel: `${era.shortName} 기출`,
                    filterEraId: era.id,
                  })
                }
              >
                {era.shortName} ({cnt})
              </button>
            );
          })}
        </div>
      )}

      {/* Lecture / Unsolved Sub-Filter Chips */}
      <div className="chip-scroller" role="group" aria-label="세부 강의 및 풀이 상태 필터">
        <button
          type="button"
          className="chip"
          aria-pressed={Boolean(sessionConfig.onlyUnsolved)}
          onClick={() =>
            onChangeFilter({
              modeLabel: sessionConfig.filterEraId ? '선택 파트 안 푼 기출' : '전체 안 푼 기출',
              filterEraId: sessionConfig.filterEraId,
              onlyUnsolved: !sessionConfig.onlyUnsolved,
            })
          }
        >
          안 푼 문제만
        </button>
        {visibleLectures.map((lec) => (
          <button
            key={lec.id}
            type="button"
            className="chip"
            aria-pressed={sessionConfig.filterLectureId === lec.id}
            onClick={() =>
              onChangeFilter({
                modeLabel: `${lec.chapterLabel} ${lec.title}`,
                filterEraId: lec.eraId,
                filterLectureId: lec.id,
              })
            }
          >
            {lec.chapterLabel} · {lec.title.split(' ')[0]}
          </button>
        ))}
      </div>

      {/* Progress Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '0.8rem',
          color: 'var(--text-muted)',
          marginBlockEnd: '0.45rem',
          paddingInline: '0.15rem',
        }}
      >
        <span>
          <strong>{sessionConfig.modeLabel}</strong> · {safeIndex + 1} / {filteredQuestions.length}
        </span>
        <span>
          이번 세트 정답 {sessionCorrectCount} / {sessionAnsweredCount}
        </span>
      </div>

      {/* Galaxy A51 Single-Question Hybrid Card */}
      <article className="card quiz-card" aria-label={`제${currentQ.examRound}회 ${currentQ.questionNumber}번 문항`}>
        <div className="quiz-meta-row">
          <div className="quiz-round-pill">
            <span>
              제{currentQ.examRound}회 ({currentQ.examYear}) · {currentQ.questionNumber}번
            </span>
            <span>· {currentQ.points}점</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            {savedAttempt && !isGraded && (
              <span
                className="tag"
                style={{
                  color: savedAttempt.isCorrect ? 'var(--ok)' : 'var(--err)',
                  background: savedAttempt.isCorrect ? 'var(--ok-soft)' : 'var(--err-soft)',
                }}
              >
                {savedAttempt.isCorrect ? '이전 정답 ✓' : `이전 오답 (${savedAttempt.wrongCount}회)`}
              </span>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label="중요 문항 북마크"
              aria-pressed={isBookmarked}
              onClick={() => onToggleBookmark(currentQ.id)}
              style={{
                color: isBookmarked ? 'var(--gold)' : 'var(--text-muted)',
                borderColor: isBookmarked ? 'var(--gold)' : 'var(--border)',
              }}
            >
              <Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Cropped Official Exam Image (Tap to Zoom) */}
        <figure
          className="stimulus-figure"
          onClick={() => setZoomOpen(true)}
          role="button"
          tabIndex={0}
          aria-label="원본 시험지 이미지 크게 보기"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setZoomOpen(true);
            }
          }}
        >
          <img
            src={resolveAssetUrl(currentQ.imageUrl)}
            alt={`제${currentQ.examRound}회 ${currentQ.questionNumber}번 원본 사료 및 유물 이미지`}
            loading="eager"
          />
          <span className="zoom-hint-badge">
            <ZoomIn size={13} aria-hidden="true" />
            <span>터치하여 확대</span>
          </span>
        </figure>

        {/* Verbatim Question Prompt */}
        <h2 className="quiz-prompt">
          {currentQ.questionNumber}. {currentQ.questionText}
        </h2>

        {/* 5 Large Thumb-Friendly Verbatim Choices */}
        <div className="choices-list" role="group" aria-label="5지선다 보기 선택">
          {currentQ.choices.map((choiceText, idx) => {
            const num = idx + 1;
            let stateClass = '';
            if (isGraded) {
              if (num === currentQ.answer) stateClass = 'choice-btn--correct';
              else if (num === pickedChoice) stateClass = 'choice-btn--wrong';
            }

            return (
              <button
                key={num}
                type="button"
                className={`choice-btn ${stateClass}`}
                onClick={() => handlePickChoice(num)}
                aria-pressed={pickedChoice === num}
              >
                <span className="choice-num" aria-hidden="true">
                  {num}
                </span>
                <span>{choiceText}</span>
              </button>
            );
          })}
        </div>

        {/* Structured Explanation + Clue Chips + Badge Distractor Breakdown */}
        {isGraded && (
          <section className="explanation-panel" aria-live="polite">
            <div className={`result-banner ${isCorrect ? 'result-banner--ok' : 'result-banner--err'}`}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                {isCorrect ? (
                  <>
                    <CheckCircle2 size={19} aria-hidden="true" />
                    <span>정답입니다! ({CHOICE_CIRCLES[currentQ.answer - 1]}번)</span>
                  </>
                ) : (
                  <>
                    <XCircle size={19} aria-hidden="true" />
                    <span>오답 · 정답은 {CHOICE_CIRCLES[currentQ.answer - 1]}번</span>
                  </>
                )}
              </span>
              <button
                type="button"
                className="btn btn--outline btn--sm"
                onClick={handleRetryCurrent}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>다시 풀기</span>
              </button>
            </div>

            <StructuredClue clue={currentQ.clue} />

            <div className="explanation-summary-box">{currentQ.explanation}</div>

            <div className="section-label" style={{ marginBlockStart: '0.8rem' }}>
              ①~⑤ 선지별 전수 해부
            </div>
            <ul className="distractor-list">
              {currentQ.choiceAnalyses.map((analysis, idx) => {
                const { isAns, cleanText } = parseChoiceAnalysisText(analysis);
                return (
                  <li
                    key={idx}
                    className={`distractor-row ${isAns ? 'distractor-row--ans' : ''}`}
                  >
                    <div className="distractor-row__head">
                      <span className="distractor-row__num">{idx + 1}</span>
                      <span
                        className={`distractor-row__pill ${
                          isAns ? 'distractor-row__pill--ans' : ''
                        }`}
                      >
                        {isAns ? '정답' : '오답'}
                      </span>
                    </div>
                    <span className="distractor-row__text">{cleanText}</span>
                  </li>
                );
              })}
            </ul>

            {linkedLecture && (
              <button
                type="button"
                className="btn btn--primary btn--full"
                style={{ marginBlockStart: '0.5rem' }}
                onClick={() => onOpenLecture(linkedLecture.id)}
              >
                <BookOpen size={17} aria-hidden="true" />
                <span>
                  최태성 {linkedLecture.chapterLabel} · {linkedLecture.title} 도해 노트 보기
                </span>
              </button>
            )}
          </section>
        )}

        {/* Prev / Counter / Next Bottom Controls */}
        <div className="quiz-nav-row">
          <button
            type="button"
            className="btn btn--outline"
            disabled={safeIndex === 0}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft size={18} aria-hidden="true" />
            <span>이전</span>
          </button>

          <span style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-muted)' }}>
            {safeIndex + 1} / {filteredQuestions.length}
          </span>

          <button
            type="button"
            className="btn btn--primary"
            disabled={safeIndex >= filteredQuestions.length - 1}
            onClick={() =>
              setCurrentIndex((i) => Math.min(filteredQuestions.length - 1, i + 1))
            }
          >
            <span>다음</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </article>

      {/* Light-Dismiss Full Image Zoom Modal */}
      <LightDismissDialog
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title={`제${currentQ.examRound}회 심화 ${currentQ.questionNumber}번 원본 시험지`}
        wide
      >
        <div className="zoom-img-wrap">
          <img
            src={resolveAssetUrl(currentQ.imageUrl)}
            alt={`제${currentQ.examRound}회 ${currentQ.questionNumber}번 확대 이미지`}
          />
        </div>
      </LightDismissDialog>
    </div>
  );
}
