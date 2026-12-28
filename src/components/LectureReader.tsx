import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Play,
  Sparkles,
  AlertTriangle,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import type { EraId, EraMeta, LectureNote } from '../types/study';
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

      {/* Header card */}
      <article className="card">
        <div className="section-label">
          {currentEra?.name || '한국사 심화'} · {lecture.chapterLabel} ({lecture.durationText})
        </div>
        <h1 style={{ fontSize: '1.25rem', marginBlockEnd: '0.45rem' }}>
          {lecture.title}
        </h1>
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
          {lecture.oneLineSummary}
        </p>

        <div className="keyword-tags" aria-label="핵심 키워드">
          {lecture.keywords.map((kw) => (
            <span key={kw} className="tag">
              #{kw}
            </span>
          ))}
        </div>

        {/* View filter chips */}
        <div
          className="chip-scroller"
          style={{ marginBlockStart: '0.75rem', marginBlockEnd: '0.25rem' }}
          role="group"
          aria-label="노트 보기 모드"
        >
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'all'}
            onClick={() => setViewFilter('all')}
          >
            통합 노트 (스토리+판서)
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'story'}
            onClick={() => setViewFilter('story')}
          >
            스토리 흐름만
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={viewFilter === 'board'}
            onClick={() => setViewFilter('board')}
          >
            판서 비교표·함정만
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

      {/* Storytelling Context Section */}
      {(viewFilter === 'all' || viewFilter === 'story') && (
        <section className="card" aria-label="스토리텔링 강의록">
          <div className="section-label">스토리로 이해하는 맥락</div>
          {lecture.openingQuote && (
            <blockquote className="quote-box">{lecture.openingQuote}</blockquote>
          )}
          <div style={{ marginBlockStart: '0.75rem' }}>
            {lecture.storySections.map((sec, idx) => (
              <div key={idx} className="story-block">
                <h3>{sec.heading}</h3>
                <p>{sec.body}</p>
                {sec.highlight && <div className="story-highlight">{sec.highlight}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Blackboard Summary Table & Exam Traps */}
      {(viewFilter === 'all' || viewFilter === 'board') && (
        <section className="card" aria-label="판서 구조화 요약 및 시험 함정">
          <div className="section-label">판서식 핵심 비교표</div>
          <ResponsiveTable table={lecture.summaryTable} />
          {lecture.secondaryTable && <ResponsiveTable table={lecture.secondaryTable} />}

          <div
            style={{
              marginBlockStart: '1rem',
              padding: '0.85rem',
              borderRadius: '0.8rem',
              background: 'var(--gold-soft)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontWeight: 800,
                fontSize: '0.9rem',
                color: 'var(--gold)',
              }}
            >
              <AlertTriangle size={17} aria-hidden="true" />
              <span>한능검 심화 단골 오답 함정 체크</span>
            </div>
            <ul className="trap-list">
              {lecture.examTraps.map((trap, idx) => (
                <li key={idx}>{trap}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Original Video & Final Blackboard Timestamp Section */}
      {(viewFilter === 'all' || viewFilter === 'video') && (
        <section className="card" aria-label="원본 강의 및 완성 판서 화면">
          <div className="section-label">최태성 원본 영상 & 완성 칠판 판서 확인</div>
          <p style={{ margin: '0.25rem 0 0.65rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            강의 마지막 완성된 칠판 판서({boardTimeLabel})와 위 정리표를 나란히 비교하며 복습해 보세요.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            <button type="button" className="btn btn--ghost btn--sm" onClick={jumpToBoard}>
              <Sparkles size={15} aria-hidden="true" />
              <span>완성 칠판 판서 ({boardTimeLabel}) 바로 띄우기</span>
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setVideoStart(0)}
            >
              <Play size={15} aria-hidden="true" />
              <span>강의 처음부터 재생</span>
            </button>
            <a
              href={`https://youtu.be/${lecture.youtubeId}?t=${lecture.boardTimestampSec}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn--outline btn--sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>YouTube 앱에서 열기</span>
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
              <span>이 강의 학습 완료됨 (다시 미완료로 변경)</span>
            </>
          ) : (
            <>
              <Circle size={18} aria-hidden="true" />
              <span>이 강의 노트 학습 완료 체크하기</span>
            </>
          )}
        </button>

        <button
          type="button"
          className="btn btn--ghost btn--full"
          onClick={() => onStartLinkedQuiz(lecture.id)}
        >
          <span>방금 읽은 {lecture.chapterLabel} 기출문제 바로 풀기 ({linkedCount}문항)</span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
