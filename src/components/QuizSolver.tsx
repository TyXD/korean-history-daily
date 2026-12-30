import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  BookOpen,
  RotateCcw,
  CheckCircle2,
  XCircle,
  ListTree,
  LayoutGrid,
} from 'lucide-react';
import type {
  EraId,
  EraMeta,
  ExamQuestion,
  LectureNote,
  QuestionAttempt,
} from '../types/study';
import type { EraTocGroup } from '../lib/curriculumToc';
import { LightDismissDialog } from './LightDismissDialog';
import { CurriculumTocTree } from './CurriculumTocTree';

export interface QuizSessionConfig {
  modeLabel: string;
  filterEraId?: EraId;
  filterLectureId?: string;
  customQuestionIds?: string[];
  dailyDirectLectureIds?: string[];
  onlyUnsolved?: boolean;
}

interface QuizSolverProps {
  eras: EraMeta[];
  questions: ExamQuestion[];
  lectures: LectureNote[];
  tocGroups: EraTocGroup[];
  completedLectureIds: string[];
  questionCountsByLecture: Record<string, number>;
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
  tocGroups,
  completedLectureIds,
  questionCountsByLecture,
  attempts,
  sessionConfig,
  onChangeFilter,
  onAnswerQuestion,
  onToggleBookmark,
  onOpenLecture,
}: QuizSolverProps) {
  const readyEras = useMemo(() => eras.filter((e) => e.ready), [eras]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionPicks, setSessionPicks] = useState<Record<string, number>>({});
  const [zoomOpen, setZoomOpen] = useState(false);
  const [filterTocOpen, setFilterTocOpen] = useState(false);
  const [jumpGridOpen, setJumpGridOpen] = useState(false);

  const filteredQuestions = useMemo(() => {
    if (sessionConfig.customQuestionIds?.length) {
      const byId = new Map(questions.map((q) => [q.id, q]));
      return sessionConfig.customQuestionIds
        .map((id) => byId.get(id))
        .filter((q): q is ExamQuestion => Boolean(q));
    }
    let list = questions;
    if (sessionConfig.filterEraId) {
      list = list.filter((q) => q.eraId === sessionConfig.filterEraId);
    }
    if (sessionConfig.filterLectureId) {
      list = list.filter((q) => q.linkedLectureId === sessionConfig.filterLectureId);
    }
    if (sessionConfig.onlyUnsolved) {
      // Keep questions graded during this active session on screen so explanations don't vanish on click!
      list = list.filter((q) => !attempts[q.id] || sessionPicks[q.id] != null);
    }
    return list;
  }, [questions, sessionConfig, attempts, sessionPicks]);

  useEffect(() => {
    setCurrentIndex(0);
    setSessionPicks({});
    setJumpGridOpen(false);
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

  const sessionCorrectCount = filteredQuestions.filter(
    (q) => sessionPicks[q.id] === q.answer
  ).length;
  const sessionAnsweredCount = filteredQuestions.filter(
    (q) => sessionPicks[q.id] != null
  ).length;

  const filterDialogElement = (
    <LightDismissDialog
      open={filterTocOpen}
      title="기출 풀이 범위 · 강의별 목차 선택"
      wide
      onClose={() => setFilterTocOpen(false)}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div>
          <div className="section-label">빠른 시대 범위 선택</div>
          <div className="pill-wrap-group" role="group" aria-label="시대 파트별 전체 기출 선택">
            <button
              type="button"
              className="pill-btn"
              aria-pressed={
                !sessionConfig.filterEraId &&
                !sessionConfig.filterLectureId &&
                !sessionConfig.customQuestionIds
              }
              onClick={() => {
                onChangeFilter({
                  modeLabel: '전체 기출',
                  onlyUnsolved: sessionConfig.onlyUnsolved,
                });
                setFilterTocOpen(false);
              }}
            >
              전체 파트 ({questions.length})
            </button>
            {readyEras.map((era) => {
              const cnt = questions.filter((q) => q.eraId === era.id).length;
              return (
                <button
                  key={era.id}
                  type="button"
                  className="pill-btn"
                  aria-pressed={
                    sessionConfig.filterEraId === era.id && !sessionConfig.filterLectureId
                  }
                  onClick={() => {
                    onChangeFilter({
                      modeLabel: `${era.shortName} 기출`,
                      filterEraId: era.id,
                      onlyUnsolved: sessionConfig.onlyUnsolved,
                    });
                    setFilterTocOpen(false);
                  }}
                >
                  {era.shortName} ({cnt})
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="section-label">단원 · 세부 강의별 연결 기출 선택</div>
          <CurriculumTocTree
            groups={tocGroups}
            onlyReadyEras
            activeQuizEraId={sessionConfig.filterEraId}
            activeQuizLectureId={sessionConfig.filterLectureId}
            completedIds={completedLectureIds}
            questionCountsByLecture={questionCountsByLecture}
            mode="quiz-filter"
            onSelectLecture={(lecId) => {
              setFilterTocOpen(false);
              onOpenLecture(lecId);
            }}
            onSelectEraQuiz={(eraId, eraShortName) => {
              onChangeFilter({
                modeLabel: `${eraShortName} 전체 기출`,
                filterEraId: eraId,
              });
              setFilterTocOpen(false);
            }}
            onSelectLectureQuiz={(lecId, eraId, label) => {
              onChangeFilter({
                modeLabel: label,
                filterEraId: eraId,
                filterLectureId: lecId,
              });
              setFilterTocOpen(false);
            }}
          />
        </div>
      </div>
    </LightDismissDialog>
  );

  if (!currentQ) {
    return (
      <div>
        <div className="card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          <h2 style={{ fontSize: '1.1rem', marginBlockEnd: '0.5rem' }}>
            해당 조건의 문제를 모두 풀었습니다!
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginBlockEnd: '1rem' }}>
            다른 단원 목차를 고르거나 전체 기출 보기로 전환해 보세요.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => setFilterTocOpen(true)}
            >
              <ListTree size={16} aria-hidden="true" />
              <span>다른 범위·목차 선택</span>
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => onChangeFilter({ modeLabel: '전체 기출' })}
            >
              전체 기출 보기로 돌아가기
            </button>
          </div>
        </div>
        {filterDialogElement}
      </div>
    );
  }

  const pickedChoice = sessionPicks[currentQ.id] ?? null;
  const isGraded = pickedChoice !== null;
  const isCorrect = pickedChoice === currentQ.answer;
  const savedAttempt = attempts[currentQ.id];
  const isBookmarked = Boolean(savedAttempt?.bookmarked);
  const linkedLecture = lectures.find((l) => l.id === currentQ.linkedLectureId);

  const dailySourceInfo = useMemo(() => {
    const directIds = sessionConfig.dailyDirectLectureIds;
    if (!directIds?.length) return null;
    if (directIds.includes(currentQ.linkedLectureId)) {
      return {
        kind: 'direct' as const,
        label: `오늘 강의 직결 · ${
          linkedLecture
            ? `${linkedLecture.chapterLabel} ${linkedLecture.title}`
            : currentQ.linkedLectureId
        }`,
      };
    }
    const minDirectIdx = Math.min(
      ...directIds.map(
        (id) => lectures.find((l) => l.id === id)?.playlistIndex ?? Infinity
      )
    );
    const isReview =
      completedLectureIds.includes(currentQ.linkedLectureId) ||
      (linkedLecture?.playlistIndex ?? Infinity) < minDirectIdx;

    return {
      kind: isReview ? ('review' as const) : ('supplement' as const),
      label: `${isReview ? '앞 진도 복습 보충' : '같은 시대 보충'} · ${
        linkedLecture
          ? `${linkedLecture.chapterLabel} ${linkedLecture.title}`
          : currentQ.linkedLectureId
      }`,
    };
  }, [
    sessionConfig.dailyDirectLectureIds,
    currentQ.linkedLectureId,
    linkedLecture,
    lectures,
    completedLectureIds,
  ]);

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

  return (
    <div>
      {/* Top Quiz Scope & Collapsible Question Number Jump Bar (No narrow horizontal chip scroll) */}
      <div className="navigator-bar card">
        <button
          type="button"
          className="navigator-bar__trigger"
          aria-expanded={filterTocOpen}
          onClick={() => setFilterTocOpen(true)}
        >
          <ListTree size={18} className="navigator-bar__icon" aria-hidden="true" />
          <div className="navigator-bar__label-wrap">
            <span className="navigator-bar__eyebrow">
              기출 풀이 범위 · 이번 세트 정답 {sessionCorrectCount}/{sessionAnsweredCount}
            </span>
            <strong className="navigator-bar__current">
              {sessionConfig.modeLabel} ({filteredQuestions.length}문항)
            </strong>
          </div>
          <span className="navigator-bar__cta">
            <span>범위 목차</span>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </button>

        <div className="navigator-bar__prevnext">
          <button
            type="button"
            className="pill-btn pill-btn--xs"
            aria-pressed={Boolean(sessionConfig.onlyUnsolved)}
            onClick={() =>
              onChangeFilter({
                ...sessionConfig,
                customQuestionIds: undefined,
                modeLabel: sessionConfig.filterLectureId
                  ? sessionConfig.modeLabel
                  : sessionConfig.filterEraId
                    ? `${
                        readyEras.find((e) => e.id === sessionConfig.filterEraId)?.shortName ||
                        '선택 파트'
                      } 기출`
                    : '전체 기출',
                onlyUnsolved: !sessionConfig.onlyUnsolved,
              })
            }
          >
            안 푼 문제만
          </button>

          <button
            type="button"
            className="btn btn--ghost btn--xs"
            aria-expanded={jumpGridOpen}
            onClick={() => setJumpGridOpen((v) => !v)}
          >
            <LayoutGrid size={14} aria-hidden="true" />
            <span>
              문항 번호 목차 ({safeIndex + 1} / {filteredQuestions.length})
            </span>
            <ChevronDown
              size={14}
              style={{
                transform: jumpGridOpen ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.18s ease',
              }}
              aria-hidden="true"
            />
          </button>
        </div>

        {jumpGridOpen && (
          <div className="q-jump-panel" role="region" aria-label="문항 번호 바로 이동 목차">
            <div className="q-jump-panel__legend">
              <span>번호를 누르면 해당 문항으로 바로 이동합니다</span>
              <span>✓ 정답 · ✕ 오답 · ★ 북마크</span>
            </div>
            <div className="q-jump-grid">
              {filteredQuestions.map((q, idx) => {
                const sessionPick = sessionPicks[q.id];
                const prevAtt = attempts[q.id];
                const isCurr = idx === safeIndex;
                let statusCls = '';
                if (sessionPick != null) {
                  statusCls =
                    sessionPick === q.answer
                      ? 'q-jump-btn--ok'
                      : 'q-jump-btn--err';
                } else if (prevAtt && prevAtt.attempts > 0) {
                  statusCls = prevAtt.isCorrect
                    ? 'q-jump-btn--ok'
                    : 'q-jump-btn--err';
                }
                return (
                  <button
                    key={q.id}
                    type="button"
                    className={`q-jump-btn ${statusCls} ${
                      isCurr ? 'q-jump-btn--current' : ''
                    }`}
                    aria-current={isCurr ? 'true' : undefined}
                    title={`제${q.examRound}회 ${q.questionNumber}번 · ${q.subTopic}`}
                    onClick={() => {
                      setCurrentIndex(idx);
                      setJumpGridOpen(false);
                    }}
                  >
                    <span>{idx + 1}</span>
                    {prevAtt?.bookmarked && (
                      <span className="q-jump-star" aria-hidden="true">
                        ★
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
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
            {savedAttempt && !isGraded && savedAttempt.attempts > 0 && (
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

        {dailySourceInfo && (
          <div className="quiz-source-row">
            <span
              className={`quiz-source-badge quiz-source-badge--${dailySourceInfo.kind}`}
            >
              {dailySourceInfo.label}
            </span>
          </div>
        )}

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

        {/* Prev / Jump Counter / Next Bottom Controls */}
        <div className="quiz-nav-row">
          <button
            type="button"
            className="btn btn--outline"
            disabled={safeIndex === 0}
            onClick={() => {
              setCurrentIndex((i) => Math.max(0, i - 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <ChevronLeft size={18} aria-hidden="true" />
            <span>이전</span>
          </button>

          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-expanded={jumpGridOpen}
            onClick={() => {
              setJumpGridOpen((v) => !v);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span>
              {safeIndex + 1} / {filteredQuestions.length} 목차
            </span>
          </button>

          <button
            type="button"
            className="btn btn--primary"
            disabled={safeIndex >= filteredQuestions.length - 1}
            onClick={() => {
              setCurrentIndex((i) => Math.min(filteredQuestions.length - 1, i + 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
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

      {filterDialogElement}
    </div>
  );
}
