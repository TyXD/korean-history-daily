import React, { useState } from 'react';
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
} from 'lucide-react';
import type { EraId, EraMeta, FlowDiagram, LectureNote } from '../types/study';
import { ResponsiveTable } from './ResponsiveTable';

interface LectureReaderProps {
  eras: EraMeta[];
  lectures: LectureNote[];
  activeLectureId: string;
  completedIds: string[];
  questionCountsByLecture: Record<string, number>;
  onSelectLecture: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onStartLinkedQuiz: (lectureId: string) => void;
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
  activeLectureId,
  completedIds,
  questionCountsByLecture,
  onSelectLecture,
  onToggleComplete,
  onStartLinkedQuiz,
}: LectureReaderProps) {
  const lecture = lectures.find((l) => l.id === activeLectureId) || lectures[0];
  const [viewFilter, setViewFilter] = useState<ViewFilter>('all');
  const [videoStart, setVideoStart] = useState<number | null>(null);

  if (!lecture) return null;

  const readyEras = eras.filter((e) => e.ready);
  const currentEra = eras.find((e) => e.id === lecture.eraId) || readyEras[0];
  const eraLectures = lectures.filter((l) => l.eraId === lecture.eraId);

  const isCompleted = completedIds.includes(lecture.id);
  const linkedCount = questionCountsByLecture[lecture.id] || 0;
  const boardTimeLabel = formatSec(lecture.boardTimestampSec);

  const handleSelectEra = (eraId: EraId) => {
    const firstInEra = lectures.find((l) => l.eraId === eraId);
    if (firstInEra) {
      setVideoStart(null);
      onSelectLecture(firstInEra.id);
    }
  };

  const handleSelectLec = (id: string) => {
    setVideoStart(null);
    onSelectLecture(id);
  };

  const jumpToBoard = () => {
    setVideoStart(lecture.boardTimestampSec);
    if (viewFilter !== 'all' && viewFilter !== 'video') {
      setViewFilter('all');
    }
  };

  return (
    <div>
      {/* Era switcher chips */}
      {readyEras.length > 1 && (
        <div className="chip-scroller" role="group" aria-label="시대 파트 선택">
          {readyEras.map((era) => {
            const eraLecs = lectures.filter((l) => l.eraId === era.id);
            const doneCnt = eraLecs.filter((l) => completedIds.includes(l.id)).length;
            return (
              <button
                key={era.id}
                type="button"
                className="chip"
                aria-pressed={era.id === lecture.eraId}
                onClick={() => handleSelectEra(era.id)}
              >
                {era.shortName} ({doneCnt}/{eraLecs.length}강)
              </button>
            );
          })}
        </div>
      )}

      {/* Lecture selector chips within active era */}
      <div className="chip-scroller" role="group" aria-label="강의 선택">
        {eraLectures.map((lec) => {
          const done = completedIds.includes(lec.id);
          return (
            <button
              key={lec.id}
              type="button"
              className="chip"
              aria-pressed={lec.id === lecture.id}
              onClick={() => handleSelectLec(lec.id)}
            >
              {done ? '✓ ' : ''}
              {lec.chapterLabel} · {lec.title}
            </button>
          );
        })}
      </div>

      {/* Header Summary Card */}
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

        {/* View filter chips */}
        <div
          className="chip-scroller"
          style={{ marginBlockStart: '0.75rem', marginBlockEnd: '0.15rem' }}
          role="group"
          aria-label="노트 보기 모드"
        >
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'all'}
            onClick={() => setViewFilter('all')}
          >
            전체 도해·판서
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'story'}
            onClick={() => setViewFilter('story')}
          >
            핵심 도해·개조식만
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'board'}
            onClick={() => setViewFilter('board')}
          >
            총정리 표·함정만
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'video'}
            onClick={() => {
              setViewFilter('video');
              if (videoStart === null) setVideoStart(lecture.boardTimestampSec);
            }}
          >
            칠판 판서 영상 ({boardTimeLabel})
          </button>
        </div>
      </article>

      {/* Structured Topic Cards (Context + Visual Diagram + Key-Value Bullet Points) */}
      {(viewFilter === 'all' || viewFilter === 'story') && (
        <section aria-label="주제별 도해 및 핵심 정리">
          {lecture.openingQuote && (
            <blockquote className="quote-box" style={{ marginBlockStart: 0 }}>
              {lecture.openingQuote}
            </blockquote>
          )}

          {lecture.storySections.map((sec, idx) => (
            <article key={idx} className="card topic-card">
              <h2 className="topic-card__heading">{sec.heading}</h2>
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
            </article>
          ))}
        </section>
      )}

      {/* Blackboard Summary Table & Exam Traps */}
      {(viewFilter === 'all' || viewFilter === 'board') && (
        <section className="card" aria-label="판서 구조화 비교표 및 시험 함정">
          <div className="section-label">판서 총정리 비교표</div>
          <ResponsiveTable table={lecture.summaryTable} />
          {lecture.secondaryTable && <ResponsiveTable table={lecture.secondaryTable} />}

          <div className="traps-panel">
            <div className="traps-panel__header">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>한능검 심화 단골 오답 함정</span>
            </div>
            <ul className="trap-cards">
              {lecture.examTraps.map((trap, idx) => (
                <li key={idx} className="trap-card-row">
                  <span className="trap-card-row__badge">주의 {idx + 1}</span>
                  <span className="trap-card-row__text">{trap}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Original Video & Final Blackboard Timestamp Section */}
      {(viewFilter === 'all' || viewFilter === 'video') && (
        <section className="card" aria-label="원본 강의 및 완성 판서 화면">
          <div className="section-label">최태성 원본 영상 & 완성 칠판 판서</div>
          <p style={{ margin: '0.25rem 0 0.65rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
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
        </section>
      )}

      {/* Action Footer */}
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
      </div>
    </div>
  );
}
