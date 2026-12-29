import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  CheckCircle2,
  ExternalLink,
  ChevronsUpDown,
  BookOpen,
  CheckSquare,
  X,
} from 'lucide-react';
import type { EraId } from '../types/study';
import type { EraTocGroup } from '../lib/curriculumToc';

export interface CurriculumTocTreeProps {
  groups: EraTocGroup[];
  onlyReadyEras?: boolean;
  activeLectureId?: string;
  activeQuizEraId?: EraId;
  activeQuizLectureId?: string;
  completedIds: string[];
  questionCountsByLecture: Record<string, number>;
  defaultAllErasCollapsed?: boolean;
  showSearch?: boolean;
  mode?: 'lecture-nav' | 'home-overview' | 'quiz-filter' | 'roadmap';
  onSelectLecture: (lectureId: string) => void;
  onSelectEraQuiz?: (eraId: EraId, eraShortName: string, count: number) => void;
  onSelectLectureQuiz?: (
    lectureId: string,
    eraId: EraId,
    label: string,
    count: number
  ) => void;
}

type StatusFilter = 'all' | 'todo' | 'done';

export function CurriculumTocTree({
  groups,
  onlyReadyEras = false,
  activeLectureId,
  activeQuizEraId,
  activeQuizLectureId,
  completedIds,
  questionCountsByLecture,
  defaultAllErasCollapsed = false,
  showSearch = true,
  mode = 'lecture-nav',
  onSelectLecture,
  onSelectEraQuiz,
  onSelectLectureQuiz,
}: CurriculumTocTreeProps) {
  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const visibleGroups = useMemo(() => {
    const base = onlyReadyEras ? groups.filter((g) => g.era.ready) : groups;
    const q = query.trim().toLowerCase();

    if (!q && statusFilter === 'all') {
      return base;
    }

    return base
      .map((eraGroup) => {
        const filteredChapters = eraGroup.chapters
          .map((ch) => {
            if (eraGroup.era.ready) {
              const lecs = ch.lectures.filter((lec) => {
                const isDone = completedSet.has(lec.id);
                if (statusFilter === 'todo' && isDone) return false;
                if (statusFilter === 'done' && !isDone) return false;
                if (!q) return true;
                return (
                  lec.title.toLowerCase().includes(q) ||
                  lec.chapterLabel.toLowerCase().includes(q) ||
                  ch.chapterTitle.toLowerCase().includes(q) ||
                  lec.keywords.some((kw) => kw.toLowerCase().includes(q)) ||
                  lec.oneLineSummary.toLowerCase().includes(q)
                );
              });
              return { ...ch, lectures: lecs, videos: [] };
            }

            if (statusFilter === 'done') {
              return { ...ch, lectures: [], videos: [] };
            }
            const vids = ch.videos.filter((v) => {
              if (!q) return true;
              return (
                v.cleanTitle.toLowerCase().includes(q) ||
                ch.chapterTitle.toLowerCase().includes(q)
              );
            });
            return { ...ch, lectures: [], videos: vids };
          })
          .filter((ch) => ch.lectures.length > 0 || ch.videos.length > 0);

        return {
          ...eraGroup,
          chapters: filteredChapters,
        };
      })
      .filter((g) => g.chapters.length > 0);
  }, [groups, onlyReadyEras, query, statusFilter, completedSet]);

  // Determine which era and chapter contain the active lecture
  const activeContext = useMemo(() => {
    const targetId = mode === 'quiz-filter' ? activeQuizLectureId : activeLectureId;
    if (!targetId) {
      if (mode === 'quiz-filter' && activeQuizEraId) {
        return { eraId: activeQuizEraId, chapterNo: null as number | null };
      }
      return { eraId: null as EraId | null, chapterNo: null as number | null };
    }
    for (const g of groups) {
      for (const ch of g.chapters) {
        if (ch.lectures.some((l) => l.id === targetId)) {
          return { eraId: g.era.id, chapterNo: ch.chapterNo };
        }
      }
    }
    return { eraId: null as EraId | null, chapterNo: null as number | null };
  }, [groups, activeLectureId, activeQuizLectureId, activeQuizEraId, mode]);

  const computeDefaultOpenState = () => {
    if (defaultAllErasCollapsed) {
      return {
        eras: {} as Record<string, boolean>,
        chapters: {} as Record<number, boolean>,
      };
    }
    const eras: Record<string, boolean> = {};
    const chapters: Record<number, boolean> = {};
    if (activeContext.eraId) {
      eras[activeContext.eraId] = true;
    } else {
      const firstReady = groups.find((g) => g.era.ready);
      if (firstReady) eras[firstReady.era.id] = true;
    }
    if (activeContext.chapterNo != null) {
      chapters[activeContext.chapterNo] = true;
    } else if (!activeContext.eraId) {
      const firstReady = groups.find((g) => g.era.ready);
      const firstCh = firstReady?.chapters[0]?.chapterNo;
      if (firstCh != null) chapters[firstCh] = true;
    }
    return { eras, chapters };
  };

  const [openEras, setOpenEras] = useState<Record<string, boolean>>(
    () => computeDefaultOpenState().eras
  );
  const [openChapters, setOpenChapters] = useState<Record<number, boolean>>(
    () => computeDefaultOpenState().chapters
  );

  // Sync open state ONLY when active lecture/filter target actually changes in navigation mode
  useEffect(() => {
    if (defaultAllErasCollapsed) return;
    if (activeContext.eraId) {
      setOpenEras((prev) =>
        prev[activeContext.eraId!] ? prev : { ...prev, [activeContext.eraId!]: true }
      );
    }
    if (activeContext.chapterNo != null) {
      setOpenChapters((prev) =>
        prev[activeContext.chapterNo!]
          ? prev
          : { ...prev, [activeContext.chapterNo!]: true }
      );
    }
  }, [activeContext.eraId, activeContext.chapterNo, defaultAllErasCollapsed]);

  const wasFilteringRef = useRef(false);

  // Auto-expand matching groups when search query or completion filter changes,
  // while still letting the user fold/unfold any item afterwards!
  useEffect(() => {
    const isFiltering = query.trim().length > 0 || statusFilter !== 'all';
    if (!isFiltering) {
      if (wasFilteringRef.current) {
        wasFilteringRef.current = false;
        const defaults = computeDefaultOpenState();
        setOpenEras(defaults.eras);
        setOpenChapters(defaults.chapters);
      }
      return;
    }
    wasFilteringRef.current = true;
    const nextEras: Record<string, boolean> = {};
    const nextChapters: Record<number, boolean> = {};
    for (const g of visibleGroups) {
      nextEras[g.era.id] = true;
      for (const ch of g.chapters) {
        nextChapters[ch.chapterNo] = true;
      }
    }
    setOpenEras(nextEras);
    setOpenChapters(nextChapters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, statusFilter]);

  const allErasExpanded =
    visibleGroups.length > 0 &&
    visibleGroups.every(
      (g) =>
        Boolean(openEras[g.era.id]) &&
        g.chapters.every((ch) => Boolean(openChapters[ch.chapterNo]))
    );

  const handleToggleAll = () => {
    if (allErasExpanded) {
      setOpenEras({});
      setOpenChapters({});
    } else {
      const nextEras: Record<string, boolean> = {};
      const nextChapters: Record<number, boolean> = {};
      for (const g of visibleGroups) {
        nextEras[g.era.id] = true;
        for (const ch of g.chapters) {
          nextChapters[ch.chapterNo] = true;
        }
      }
      setOpenEras(nextEras);
      setOpenChapters(nextChapters);
    }
  };

  const handleSummaryToggleEra = (e: React.MouseEvent, eraId: EraId) => {
    e.preventDefault();
    e.stopPropagation();
    setOpenEras((prev) => ({
      ...prev,
      [eraId]: !prev[eraId],
    }));
  };

  const handleSummaryToggleChapter = (e: React.MouseEvent, chapterNo: number) => {
    e.preventDefault();
    e.stopPropagation();
    setOpenChapters((prev) => ({
      ...prev,
      [chapterNo]: !prev[chapterNo],
    }));
  };

  return (
    <div className="toc-tree">
      {showSearch && (
        <div className="toc-toolbar">
          <div className="toc-search-box">
            <Search size={15} className="toc-search-box__icon" aria-hidden="true" />
            <input
              type="search"
              className="toc-search-box__input"
              placeholder="강의명 · 단원 · 핵심 키워드 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="강의 목차 및 키워드 검색"
            />
            {query && (
              <button
                type="button"
                className="toc-search-box__clear"
                onClick={() => setQuery('')}
                aria-label="검색어 지우기"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="toc-filter-row">
            <div className="pill-wrap-group" role="group" aria-label="학습 완료 상태 필터">
              <button
                type="button"
                className="pill-btn pill-btn--xs"
                aria-pressed={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
              >
                전체
              </button>
              <button
                type="button"
                className="pill-btn pill-btn--xs"
                aria-pressed={statusFilter === 'todo'}
                onClick={() => setStatusFilter('todo')}
              >
                미완료
              </button>
              <button
                type="button"
                className="pill-btn pill-btn--xs"
                aria-pressed={statusFilter === 'done'}
                onClick={() => setStatusFilter('done')}
              >
                완료됨
              </button>
            </div>

            <button
              type="button"
              className="btn btn--ghost btn--xs"
              aria-expanded={allErasExpanded}
              onClick={handleToggleAll}
            >
              <ChevronsUpDown size={13} aria-hidden="true" />
              <span>{allErasExpanded ? '모두 접기' : '모두 펼치기'}</span>
            </button>
          </div>
        </div>
      )}

      {!showSearch && (
        <div className="toc-compact-header">
          <span className="toc-compact-header__hint">
            시대 파트를 눌러 대단원별 목차를 펼쳐보세요
          </span>
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            aria-expanded={allErasExpanded}
            onClick={handleToggleAll}
          >
            <ChevronsUpDown size={13} aria-hidden="true" />
            <span>{allErasExpanded ? '모두 접기' : '모두 펼치기'}</span>
          </button>
        </div>
      )}

      {visibleGroups.length === 0 ? (
        <div className="toc-empty">
          조건에 맞는 강의가 없습니다. 검색어나 필터를 초기화해 주세요.
        </div>
      ) : (
        <div className="toc-era-list">
          {visibleGroups.map((eraGroup) => {
            const { era, chapters, doneCount, totalCount, questionCount } = eraGroup;
            const eraPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
            const isEraOpen = Boolean(openEras[era.id]);
            const isQuizEraActive =
              mode === 'quiz-filter' &&
              activeQuizEraId === era.id &&
              !activeQuizLectureId;

            return (
              <details
                key={era.id}
                className={`toc-era-details ${isQuizEraActive ? 'toc-era-details--active' : ''}`}
                open={isEraOpen}
              >
                <summary
                  className="toc-era-summary"
                  onClick={(e) => handleSummaryToggleEra(e, era.id)}
                >
                  <div className="toc-era-summary__main">
                    <div className="toc-era-summary__top">
                      <span
                        className={`toc-status-dot ${
                          era.ready ? 'toc-status-dot--ready' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <strong className="toc-era-summary__title">{era.shortName}</strong>
                      <span className="toc-era-summary__meta">
                        {era.ready
                          ? `${doneCount}/${totalCount}강 · ${questionCount}기출`
                          : `${totalCount}강 (정제 대기)`}
                      </span>
                    </div>
                    <div className="toc-era-summary__sub">{era.name}</div>
                    {era.ready && (
                      <div className="toc-mini-progress" aria-hidden="true">
                        <div
                          className="toc-mini-progress__fill"
                          style={{ inlineSize: `${eraPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                </summary>

                <div className="toc-era-body">
                  {era.ready && onSelectEraQuiz && questionCount > 0 && (
                    <div className="toc-era-actions">
                      <button
                        type="button"
                        className={`btn btn--xs ${
                          isQuizEraActive ? 'btn--primary' : 'btn--outline'
                        }`}
                        onClick={() =>
                          onSelectEraQuiz(era.id, era.shortName, questionCount)
                        }
                      >
                        <CheckSquare size={13} aria-hidden="true" />
                        <span>
                          {era.shortName} 전체 기출 풀기 ({questionCount}문항)
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="toc-chapter-list">
                    {chapters.map((ch) => {
                      const isChOpen = Boolean(openChapters[ch.chapterNo]);
                      const chAllDone =
                        era.ready && ch.totalCount > 0 && ch.doneCount === ch.totalCount;

                      return (
                        <details
                          key={ch.chapterNo}
                          className="toc-chapter-details"
                          open={isChOpen}
                        >
                          <summary
                            className="toc-chapter-summary"
                            onClick={(e) => handleSummaryToggleChapter(e, ch.chapterNo)}
                          >
                            <strong className="toc-chapter-summary__title">
                              {ch.chapterTitle}
                            </strong>
                            <span
                              className={`toc-chapter-summary__badge ${
                                chAllDone ? 'toc-chapter-summary__badge--done' : ''
                              }`}
                            >
                              {era.ready
                                ? `${ch.doneCount}/${ch.totalCount}강`
                                : `${ch.totalCount}강`}
                            </span>
                          </summary>

                          <div className="toc-lecture-list">
                            {era.ready
                              ? ch.lectures.map((lec) => {
                                  const isDone = completedSet.has(lec.id);
                                  const qCnt = questionCountsByLecture[lec.id] || 0;
                                  const isCurrentLec =
                                    mode === 'quiz-filter'
                                      ? activeQuizLectureId === lec.id
                                      : activeLectureId === lec.id;

                                  if (mode === 'lecture-nav') {
                                    return (
                                      <div
                                        key={lec.id}
                                        className={`toc-lec-row ${
                                          isCurrentLec ? 'toc-lec-row--current' : ''
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          className="toc-lec-main-btn"
                                          aria-current={isCurrentLec ? 'true' : undefined}
                                          onClick={() => onSelectLecture(lec.id)}
                                        >
                                          <span
                                            className={`toc-lec-num ${
                                              isDone ? 'toc-lec-num--done' : ''
                                            }`}
                                          >
                                            {isDone ? '✓ ' : ''}
                                            {lec.chapterLabel}
                                          </span>
                                          <span className="toc-lec-title">{lec.title}</span>
                                        </button>
                                        {onSelectLectureQuiz && qCnt > 0 && (
                                          <button
                                            type="button"
                                            className="toc-lec-quiz-chip"
                                            onClick={() =>
                                              onSelectLectureQuiz(
                                                lec.id,
                                                lec.eraId,
                                                `${lec.chapterLabel} ${lec.title}`,
                                                qCnt
                                              )
                                            }
                                            aria-label={`${lec.chapterLabel} 연결 기출 ${qCnt}문항 풀기`}
                                          >
                                            기출 {qCnt}
                                          </button>
                                        )}
                                      </div>
                                    );
                                  }

                                  if (mode === 'quiz-filter') {
                                    return (
                                      <div
                                        key={lec.id}
                                        className={`toc-lec-row ${
                                          isCurrentLec ? 'toc-lec-row--current' : ''
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          className="toc-lec-main-btn"
                                          disabled={qCnt === 0}
                                          aria-current={isCurrentLec ? 'true' : undefined}
                                          onClick={() =>
                                            onSelectLectureQuiz?.(
                                              lec.id,
                                              lec.eraId,
                                              `${lec.chapterLabel} ${lec.title}`,
                                              qCnt
                                            )
                                          }
                                        >
                                          <span className="toc-lec-num">
                                            {lec.chapterLabel}
                                          </span>
                                          <span className="toc-lec-title">{lec.title}</span>
                                          <span className="toc-lec-qbadge">
                                            {qCnt > 0 ? `${qCnt}문항` : '0문항'}
                                          </span>
                                        </button>
                                      </div>
                                    );
                                  }

                                  // home-overview or roadmap (for ready eras)
                                  return (
                                    <div
                                      key={lec.id}
                                      className={`toc-lec-card-row ${
                                        isCurrentLec ? 'toc-lec-card-row--current' : ''
                                      }`}
                                    >
                                      <div className="toc-lec-card-row__info">
                                        <div className="toc-lec-card-row__meta">
                                          {isDone && (
                                            <CheckCircle2
                                              size={13}
                                              className="toc-done-icon"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span
                                            className={
                                              isDone
                                                ? 'toc-lec-meta-done'
                                                : 'toc-lec-meta-todo'
                                            }
                                          >
                                            {lec.chapterLabel}
                                          </span>
                                          <span className="toc-lec-meta-muted">
                                            · {lec.durationText} · 기출 {qCnt}문항
                                          </span>
                                        </div>
                                        <div className="toc-lec-card-row__title">
                                          {lec.title}
                                        </div>
                                      </div>
                                      <div className="toc-lec-card-row__btns">
                                        <button
                                          type="button"
                                          className="btn btn--ghost btn--xs"
                                          onClick={() => onSelectLecture(lec.id)}
                                        >
                                          <BookOpen size={13} aria-hidden="true" />
                                          <span>노트</span>
                                        </button>
                                        {onSelectLectureQuiz && qCnt > 0 && (
                                          <button
                                            type="button"
                                            className="btn btn--outline btn--xs"
                                            onClick={() =>
                                              onSelectLectureQuiz(
                                                lec.id,
                                                lec.eraId,
                                                `${lec.chapterLabel} ${lec.title}`,
                                                qCnt
                                              )
                                            }
                                          >
                                            기출 ({qCnt})
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })
                              : ch.videos.map((v) => (
                                  <div key={v.videoId} className="toc-lec-card-row">
                                    <div className="toc-lec-card-row__info">
                                      <div className="toc-lec-card-row__title">
                                        {v.cleanTitle}
                                      </div>
                                      <div className="toc-lec-meta-muted">
                                        재생시간 {v.lengthText} · 배치 정제 대기
                                      </div>
                                    </div>
                                    <a
                                      href={`https://youtu.be/${v.videoId}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="btn btn--outline btn--xs"
                                      style={{ textDecoration: 'none', flex: 'none' }}
                                    >
                                      <ExternalLink size={12} aria-hidden="true" />
                                      <span>원본 영상</span>
                                    </a>
                                  </div>
                                ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
