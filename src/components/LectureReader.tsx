import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Play,
  Sparkles,
  AlertTriangle,
  ExternalLink,
  ArrowRight,
  GitCommitHorizontal,
  ArrowLeftRight,
  ListTree,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
} from 'lucide-react';
import type { EraId, EraMeta, FlowDiagram, LectureNote } from '../types/study';
import type { EraTocGroup } from '../lib/curriculumToc';
import { ResponsiveTable } from './ResponsiveTable';
import { LightDismissDialog } from './LightDismissDialog';
import { CurriculumTocTree } from './CurriculumTocTree';

interface LectureReaderProps {
  eras: EraMeta[];
  lectures: LectureNote[];
  tocGroups: EraTocGroup[];
  activeLectureId: string;
  completedIds: string[];
  questionCountsByLecture: Record<string, number>;
  onSelectLecture: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onStartLinkedQuiz: (lectureId: string) => void;
  onStartEraQuiz: (eraId: EraId, eraShortName: string, count: number) => void;
}

type ViewFilter = 'all' | 'story' | 'board' | 'video';

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function DiagramCard({ diagram }: { diagram: FlowDiagram }) {
  const isVs = diagram.type === 'vs';
  return (
    <div className={`diagram-box ${isVs ? 'diagram-box--vs' : 'diagram-box--flow'}`}>
      <div className="diagram-box__header">
        {isVs ? (
          <ArrowLeftRight size={14} aria-hidden="true" />
        ) : (
          <GitCommitHorizontal size={14} aria-hidden="true" />
        )}
        <span>{diagram.title}</span>
      </div>

      <div className={isVs ? 'diagram-vs-grid' : 'diagram-flow-track'}>
        {diagram.items.map((item, idx) => (
          <React.Fragment key={idx}>
            <div className="diagram-node">
              <span className="diagram-node__badge">{item.badge}</span>
              <strong className="diagram-node__title">{item.title}</strong>
              {item.sub && <span className="diagram-node__sub">{item.sub}</span>}
            </div>
            {!isVs && idx < diagram.items.length - 1 && (
              <span className="diagram-arrow" aria-hidden="true">
                →
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

export function LectureReader({
  eras,
  lectures,
  tocGroups,
  activeLectureId,
  completedIds,
  questionCountsByLecture,
  onSelectLecture,
  onToggleComplete,
  onStartLinkedQuiz,
  onStartEraQuiz,
}: LectureReaderProps) {
  const currentIndex = useMemo(() => {
    const idx = lectures.findIndex((l) => l.id === activeLectureId);
    return idx >= 0 ? idx : 0;
  }, [lectures, activeLectureId]);

  const lecture = lectures[currentIndex] || lectures[0];
  const prevLecture = currentIndex > 0 ? lectures[currentIndex - 1] : null;
  const nextLecture =
    currentIndex < lectures.length - 1 ? lectures[currentIndex + 1] : null;

  const [viewFilter, setViewFilter] = useState<ViewFilter>('all');
  const [videoStart, setVideoStart] = useState<number | null>(null);
  const [tocOpen, setTocOpen] = useState(false);

  const sectionKeys = useMemo(() => {
    if (!lecture) return [];
    const keys = lecture.storySections.map((_, idx) => `story-${idx}`);
    keys.push('board-table', 'exam-traps', 'video-board');
    return keys;
  }, [lecture]);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  // Default every section to open when switching lectures (with video section ready to expand)
  useEffect(() => {
    const initial: Record<string, boolean> = {};
    for (const k of sectionKeys) {
      initial[k] = true;
    }
    setOpenSections(initial);
    setVideoStart(null);
  }, [lecture?.id, sectionKeys]);

  if (!lecture) return null;

  const readyEras = eras.filter((e) => e.ready);
  const currentEra = eras.find((e) => e.id === lecture.eraId) || readyEras[0];
  const isCompleted = completedIds.includes(lecture.id);
  const linkedCount = questionCountsByLecture[lecture.id] || 0;
  const boardTimeLabel = formatSec(lecture.boardTimestampSec);

  const visibleSectionKeys = sectionKeys.filter((k) => {
    if (viewFilter === 'story') return k.startsWith('story-');
    if (viewFilter === 'board') return k === 'board-table' || k === 'exam-traps';
    if (viewFilter === 'video') return k === 'video-board';
    return true;
  });

  const allVisibleOpen =
    visibleSectionKeys.length > 0 &&
    visibleSectionKeys.every((k) => openSections[k] !== false);

  const handleToggleAllSections = () => {
    const nextState = !allVisibleOpen;
    setOpenSections((prev) => {
      const copy = { ...prev };
      for (const k of visibleSectionKeys) {
        copy[k] = nextState;
      }
      return copy;
    });
  };

  const handleJumpToSection = (secKey: string, domId: string) => {
    if (
      (secKey.startsWith('story-') && viewFilter !== 'all' && viewFilter !== 'story') ||
      ((secKey === 'board-table' || secKey === 'exam-traps') &&
        viewFilter !== 'all' &&
        viewFilter !== 'board') ||
      (secKey === 'video-board' && viewFilter !== 'all' && viewFilter !== 'video')
    ) {
      setViewFilter('all');
    }

    setOpenSections((prev) => ({ ...prev, [secKey]: true }));
    if (secKey === 'video-board' && videoStart === null) {
      setVideoStart(lecture.boardTimestampSec);
    }

    requestAnimationFrame(() => {
      const el = document.getElementById(domId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleSelectLec = (id: string) => {
    setTocOpen(false);
    onSelectLecture(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const jumpToBoard = () => {
    setVideoStart(lecture.boardTimestampSec);
    setOpenSections((prev) => ({ ...prev, 'video-board': true }));
    if (viewFilter !== 'all' && viewFilter !== 'video') {
      setViewFilter('all');
    }
  };

  return (
    <div>
      {/* Top Compact Lecture Switcher & Prev/Next Bar (Replaces narrow horizontal chip scrollers) */}
      <div className="navigator-bar card">
        <button
          type="button"
          className="navigator-bar__trigger"
          aria-expanded={tocOpen}
          onClick={() => setTocOpen(true)}
        >
          <ListTree size={18} className="navigator-bar__icon" aria-hidden="true" />
          <div className="navigator-bar__label-wrap">
            <span className="navigator-bar__eyebrow">
              {currentEra?.shortName} · 전체 {currentIndex + 1}/{lectures.length}강
              {isCompleted ? ' · 완료 ✓' : ''}
            </span>
            <strong className="navigator-bar__current">
              {lecture.chapterLabel} · {lecture.title}
            </strong>
          </div>
          <span className="navigator-bar__cta">
            <span>목차</span>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </button>

        <div className="navigator-bar__prevnext">
          <button
            type="button"
            className="btn btn--ghost btn--sm navigator-bar__step-btn"
            disabled={!prevLecture}
            onClick={() => prevLecture && handleSelectLec(prevLecture.id)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            <span className="navigator-bar__step-txt">
              {prevLecture ? `이전 (${prevLecture.chapterLabel})` : '첫 강의'}
            </span>
          </button>

          {linkedCount > 0 && (
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={() => onStartLinkedQuiz(lecture.id)}
            >
              <span>기출 {linkedCount}문항</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn--ghost btn--sm navigator-bar__step-btn"
            disabled={!nextLecture}
            onClick={() => nextLecture && handleSelectLec(nextLecture.id)}
          >
            <span className="navigator-bar__step-txt">
              {nextLecture ? `다음 (${nextLecture.chapterLabel})` : '마지막 강의'}
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Header Summary + Mini-TOC Jump Bar */}
      <article className="card">
        <div className="section-label">
          {currentEra?.name || '한국사 심화'} · {lecture.chapterLabel} ({lecture.durationText})
        </div>
        <h1 style={{ fontSize: '1.24rem', marginBlockEnd: '0.4rem' }}>
          {lecture.title}
        </h1>
        <p className="lecture-lead-summary">{lecture.oneLineSummary}</p>

        <div className="keyword-tags" aria-label="핵심 키워드">
          {lecture.keywords.map((kw) => (
            <span key={kw} className="tag tag--kw">
              {kw}
            </span>
          ))}
        </div>

        {/* View filter wrap grid (no horizontal scrollbar) */}
        <div
          className="mode-pill-grid"
          role="group"
          aria-label="노트 보기 모드"
        >
          <button
            type="button"
            className="pill-btn"
            aria-pressed={viewFilter === 'all'}
            onClick={() => setViewFilter('all')}
          >
            전체 도해·판서
          </button>
          <button
            type="button"
            className="pill-btn"
            aria-pressed={viewFilter === 'story'}
            onClick={() => setViewFilter('story')}
          >
            핵심 도해만
          </button>
          <button
            type="button"
            className="pill-btn"
            aria-pressed={viewFilter === 'board'}
            onClick={() => setViewFilter('board')}
          >
            비교표·함정만
          </button>
          <button
            type="button"
            className="pill-btn"
            aria-pressed={viewFilter === 'video'}
            onClick={() => {
              setViewFilter('video');
              if (videoStart === null) setVideoStart(lecture.boardTimestampSec);
            }}
          >
            칠판 영상 ({boardTimeLabel})
          </button>
        </div>

        {/* In-Note Mini-TOC + Collapse/Expand All */}
        <div className="in-note-toc">
          <div className="in-note-toc__header">
            <span className="in-note-toc__title">이 강의 소목차 바로가기</span>
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              aria-expanded={allVisibleOpen}
              onClick={handleToggleAllSections}
            >
              <ChevronsUpDown size={13} aria-hidden="true" />
              <span>{allVisibleOpen ? '섹션 모두 접기' : '섹션 모두 펼치기'}</span>
            </button>
          </div>

          <div className="in-note-toc__links">
            {lecture.storySections.map((sec, idx) => {
              const shortHeading =
                sec.heading.length > 20 ? `${sec.heading.slice(0, 20)}…` : sec.heading;
              return (
                <button
                  key={idx}
                  type="button"
                  className="mini-toc-chip"
                  onClick={() =>
                    handleJumpToSection(`story-${idx}`, `lec-sec-story-${idx}`)
                  }
                >
                  {shortHeading}
                </button>
              );
            })}
            <button
              type="button"
              className="mini-toc-chip"
              onClick={() => handleJumpToSection('board-table', 'lec-sec-board-table')}
            >
              판서 비교표
            </button>
            <button
              type="button"
              className="mini-toc-chip"
              onClick={() => handleJumpToSection('exam-traps', 'lec-sec-exam-traps')}
            >
              단골 함정 ({lecture.examTraps.length})
            </button>
            <button
              type="button"
              className="mini-toc-chip"
              onClick={() => handleJumpToSection('video-board', 'lec-sec-video-board')}
            >
              칠판 판서 ({boardTimeLabel})
            </button>
          </div>
        </div>
      </article>

      {/* Collapsible Structured Topic Cards */}
      {(viewFilter === 'all' || viewFilter === 'story') && (
        <section aria-label="주제별 도해 및 핵심 정리">
          {lecture.openingQuote && (
            <blockquote className="quote-box" style={{ marginBlockStart: 0 }}>
              {lecture.openingQuote}
            </blockquote>
          )}

          {lecture.storySections.map((sec, idx) => {
            const secKey = `story-${idx}`;
            const isOpen = openSections[secKey] !== false;
            return (
              <details
                key={idx}
                id={`lec-sec-story-${idx}`}
                className="card topic-card collapsible-card"
                open={isOpen}
                onToggle={(e) => {
                  const next = (e.currentTarget as HTMLDetailsElement).open;
                  setOpenSections((prev) => ({ ...prev, [secKey]: next }));
                }}
              >
                <summary className="collapsible-card__summary">
                  <strong className="collapsible-card__heading">{sec.heading}</strong>
                  <span className="collapsible-card__badge">
                    핵심 {sec.points.length}개
                  </span>
                </summary>

                <div className="collapsible-card__body">
                  <p className="topic-card__context">{sec.context}</p>

                  {sec.diagram && <DiagramCard diagram={sec.diagram} />}

                  <ul className="structured-points">
                    {sec.points.map((pt, pIdx) => (
                      <li key={pIdx} className="structured-point-row">
                        <span className="structured-point-row__label">{pt.label}</span>
                        <span className="structured-point-row__text">{pt.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            );
          })}
        </section>
      )}

      {/* Collapsible Blackboard Summary Table */}
      {(viewFilter === 'all' || viewFilter === 'board') && (
        <>
          <details
            id="lec-sec-board-table"
            className="card collapsible-card"
            open={openSections['board-table'] !== false}
            onToggle={(e) => {
              const next = (e.currentTarget as HTMLDetailsElement).open;
              setOpenSections((prev) => ({ ...prev, 'board-table': next }));
            }}
          >
            <summary className="collapsible-card__summary">
              <strong className="collapsible-card__heading">
                판서 총정리 비교표 · {lecture.summaryTable.caption}
              </strong>
              <span className="collapsible-card__badge">표/카드</span>
            </summary>

            <div className="collapsible-card__body">
              <ResponsiveTable table={lecture.summaryTable} />
              {lecture.secondaryTable && (
                <ResponsiveTable table={lecture.secondaryTable} />
              )}
            </div>
          </details>

          <details
            id="lec-sec-exam-traps"
            className="card collapsible-card collapsible-card--traps"
            open={openSections['exam-traps'] !== false}
            onToggle={(e) => {
              const next = (e.currentTarget as HTMLDetailsElement).open;
              setOpenSections((prev) => ({ ...prev, 'exam-traps': next }));
            }}
          >
            <summary className="collapsible-card__summary">
              <strong className="collapsible-card__heading collapsible-card__heading--gold">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>한능검 심화 단골 오답 함정</span>
              </strong>
              <span className="collapsible-card__badge">
                주의 {lecture.examTraps.length}개
              </span>
            </summary>

            <div className="collapsible-card__body">
              <ul className="trap-cards">
                {lecture.examTraps.map((trap, idx) => (
                  <li key={idx} className="trap-card-row">
                    <span className="trap-card-row__badge">주의 {idx + 1}</span>
                    <span className="trap-card-row__text">{trap}</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </>
      )}

      {/* Collapsible Original Video & Final Blackboard Timestamp Section */}
      {(viewFilter === 'all' || viewFilter === 'video') && (
        <details
          id="lec-sec-video-board"
          className="card collapsible-card"
          open={openSections['video-board'] !== false}
          onToggle={(e) => {
            const next = (e.currentTarget as HTMLDetailsElement).open;
            setOpenSections((prev) => ({ ...prev, 'video-board': next }));
          }}
        >
          <summary className="collapsible-card__summary">
            <strong className="collapsible-card__heading">
              최태성 원본 영상 & 완성 칠판 판서 ({boardTimeLabel})
            </strong>
            <span className="collapsible-card__badge">영상</span>
          </summary>

          <div className="collapsible-card__body">
            <p
              style={{
                margin: '0 0 0.65rem',
                fontSize: '0.84rem',
                color: 'var(--text-muted)',
              }}
            >
              영상 후반부 완성된 칠판 판서({boardTimeLabel})를 띄워 위 도표와 함께 점검해 보세요.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              <button type="button" className="btn btn--ghost btn--sm" onClick={jumpToBoard}>
                <Sparkles size={15} aria-hidden="true" />
                <span>완성 칠판 판서 ({boardTimeLabel}) 보기</span>
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setVideoStart(0)}
              >
                <Play size={15} aria-hidden="true" />
                <span>처음부터 재생</span>
              </button>
              <a
                href={`https://youtu.be/${lecture.youtubeId}?t=${lecture.boardTimestampSec}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn--outline btn--sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>YouTube 앱 열기</span>
              </a>
            </div>

            {videoStart !== null && (
              <div className="video-frame-wrap">
                <iframe
                  key={`${lecture.youtubeId}-${videoStart}`}
                  src={`https://www.youtube.com/embed/${lecture.youtubeId}?start=${videoStart}&autoplay=1&rel=0`}
                  title={lecture.rawVideoTitle}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            )}
          </div>
        </details>
      )}

      {/* Action Footer + Bottom Prev/Next Navigation */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        <button
          type="button"
          className={`btn btn--full ${isCompleted ? 'btn--outline' : 'btn--primary'}`}
          onClick={() => onToggleComplete(lecture.id)}
        >
          {isCompleted ? (
            <>
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>학습 완료됨 (미완료로 되돌리기)</span>
            </>
          ) : (
            <>
              <Circle size={18} aria-hidden="true" />
              <span>이 강의 노트 학습 완료 체크</span>
            </>
          )}
        </button>

        {linkedCount > 0 && (
          <button
            type="button"
            className="btn btn--ghost btn--full"
            onClick={() => onStartLinkedQuiz(lecture.id)}
          >
            <span>방금 본 {lecture.chapterLabel} 기출 바로 풀기 ({linkedCount}문항)</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        )}

        <div className="footer-prevnext-grid">
          <button
            type="button"
            className="btn btn--outline btn--sm"
            disabled={!prevLecture}
            onClick={() => prevLecture && handleSelectLec(prevLecture.id)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            <span>
              {prevLecture
                ? `${prevLecture.chapterLabel} ${prevLecture.title}`
                : '이전 강의 없음'}
            </span>
          </button>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            disabled={!nextLecture}
            onClick={() => nextLecture && handleSelectLec(nextLecture.id)}
          >
            <span>
              {nextLecture
                ? `${nextLecture.chapterLabel} ${nextLecture.title}`
                : '다음 강의 없음'}
            </span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Collapsible 2-Level Curriculum TOC Sheet / Modal */}
      <LightDismissDialog
        open={tocOpen}
        title="최태성 강의 전체 목차 (파트 · 단원별)"
        wide
        onClose={() => setTocOpen(false)}
      >
        <CurriculumTocTree
          groups={tocGroups}
          onlyReadyEras
          activeLectureId={lecture.id}
          completedIds={completedIds}
          questionCountsByLecture={questionCountsByLecture}
          mode="lecture-nav"
          onSelectLecture={handleSelectLec}
          onSelectEraQuiz={(eraId, eraShortName, count) => {
            setTocOpen(false);
            onStartEraQuiz(eraId, eraShortName, count);
          }}
          onSelectLectureQuiz={(lecId) => {
            setTocOpen(false);
            onStartLinkedQuiz(lecId);
          }}
        />
      </LightDismissDialog>
    </div>
  );
}
