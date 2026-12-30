import React, { useEffect, useMemo, useState } from 'react';
import {
  Flame,
  BookOpen,
  CheckSquare,
  RotateCcw,
  Cloud,
  Sun,
  Moon,
  ArrowRight,
  CheckCircle2,
  Bookmark,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  ERAS,
  ALL_LECTURES,
  ALL_QUESTIONS,
  PLAYLIST_CURRICULUM,
} from './data/eras';
import type { EraId, UserStudyState } from './types/study';
import {
  loadLocalState,
  saveLocalState,
  loadSupabaseConfig,
  saveSupabaseConfig,
  pullAndMergeCloudState,
  pushCloudState,
  mergeStudyStates,
  type SupabaseRuntimeConfig,
} from './lib/sync';
import { buildCurriculumToc } from './lib/curriculumToc';
import { CurriculumTocTree } from './components/CurriculumTocTree';
import { LectureReader } from './components/LectureReader';
import { QuizSolver, type QuizSessionConfig } from './components/QuizSolver';
import { SyncModal } from './components/SyncModal';

type ActiveTab = 'daily' | 'lectures' | 'quiz' | 'review';

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('daily');
  const [studyState, setStudyState] = useState<UserStudyState>(() => loadLocalState());
  const [supaConfig, setSupaConfig] = useState<SupabaseRuntimeConfig>(() =>
    loadSupabaseConfig()
  );
  const [syncStatus, setSyncStatus] = useState<string>(() =>
    loadLocalState().syncCode
      ? '기기 저장됨 (클라우드 대기)'
      : '이 기기에 자동 저장 중'
  );
  const [syncOpen, setSyncOpen] = useState(false);

  const [themeMode, setThemeMode] = useState<'system' | 'light' | 'dark'>(() => {
    const saved = localStorage.getItem('han_theme_mode');
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  });

  const [pcSidebarOpen, setPcSidebarOpen] = useState<boolean>(() => {
    return localStorage.getItem('han_pc_sidebar_closed') !== '1';
  });

  const [dailyFocusEra, setDailyFocusEra] = useState<'auto' | EraId>('auto');
  const [activeLectureId, setActiveLectureId] = useState<string>(
    ALL_LECTURES[0]?.id || 'lec-2-1'
  );
  const [quizSession, setQuizSession] = useState<QuizSessionConfig>({
    modeLabel: '전체 기출',
  });

  const readyEras = useMemo(() => ERAS.filter((e) => e.ready), []);

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeMode);
    }
    localStorage.setItem('han_theme_mode', themeMode);
  }, [themeMode]);

  useEffect(() => {
    localStorage.setItem('han_pc_sidebar_closed', pcSidebarOpen ? '0' : '1');
  }, [pcSidebarOpen]);

  useEffect(() => {
    if (studyState.syncCode && supaConfig.url && supaConfig.anonKey) {
      pullAndMergeCloudState(studyState, supaConfig)
        .then(({ state, status }) => {
          setStudyState(state);
          setSyncStatus(status);
        })
        .catch(() => {
          setSyncStatus('오프라인 (기기 내 자동 저장 중)');
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistAndPush = (updater: (prev: UserStudyState) => UserStudyState) => {
    setStudyState((prev) => {
      const next = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      };
      saveLocalState(next);
      if (next.syncCode && supaConfig.url && supaConfig.anonKey) {
        pushCloudState(next, supaConfig).then((ok) => {
          setSyncStatus(ok ? '클라우드 실시간 동기화됨' : '기기 저장됨 (동기화 재시도 대기)');
        });
      }
      return next;
    });
  };

  const todayKey = getTodayKey();
  const todayLog = studyState.dailyLogs[todayKey] || {
    lecturesRead: [],
    questionsSolved: [],
    completedCourse: false,
  };

  const questionCountsByLecture = useMemo(() => {
    const map: Record<string, number> = {};
    for (const q of ALL_QUESTIONS) {
      map[q.linkedLectureId] = (map[q.linkedLectureId] || 0) + 1;
    }
    return map;
  }, []);

  const questionCountsByEra = useMemo(() => {
    const map: Record<string, number> = {};
    for (const q of ALL_QUESTIONS) {
      map[q.eraId] = (map[q.eraId] || 0) + 1;
    }
    return map;
  }, []);

  const tocGroups = useMemo(
    () =>
      buildCurriculumToc(
        ERAS,
        ALL_LECTURES,
        PLAYLIST_CURRICULUM,
        studyState.completedLectures,
        questionCountsByLecture,
        questionCountsByEra
      ),
    [studyState.completedLectures, questionCountsByLecture, questionCountsByEra]
  );

  // Build Daily Course Recommendations dynamically from progress & selected focus era
  const focusLecturesPool = useMemo(() => {
    if (dailyFocusEra === 'auto') return ALL_LECTURES;
    const sub = ALL_LECTURES.filter((l) => l.eraId === dailyFocusEra);
    return sub.length ? sub : ALL_LECTURES;
  }, [dailyFocusEra]);

  const focusQuestionsPool = useMemo(() => {
    if (dailyFocusEra === 'auto') return ALL_QUESTIONS;
    const sub = ALL_QUESTIONS.filter((q) => q.eraId === dailyFocusEra);
    return sub.length ? sub : ALL_QUESTIONS;
  }, [dailyFocusEra]);

  const recommendedLectures = useMemo(() => {
    const uncompleted = focusLecturesPool.filter(
      (l) => !studyState.completedLectures.includes(l.id)
    );
    return (uncompleted.length ? uncompleted : focusLecturesPool).slice(0, 2);
  }, [focusLecturesPool, studyState.completedLectures]);

  const dailyQuizPlan = useMemo(() => {
    const lectureById = new Map(ALL_LECTURES.map((l) => [l.id, l]));
    const targetLecIds = new Set(recommendedLectures.map((l) => l.id));
    const completedSet = new Set(studyState.completedLectures);
    const minRecPlaylistIdx = recommendedLectures.length
      ? Math.min(...recommendedLectures.map((l) => l.playlistIndex))
      : Infinity;

    const getPlaylistIdx = (lecId: string) =>
      lectureById.get(lecId)?.playlistIndex ?? 9999;

    const isLearnedOrEarlier = (lecId: string) =>
      completedSet.has(lecId) || getPlaylistIdx(lecId) < minRecPlaylistIdx;

    // 1) Today's recommended lectures direct unsolved questions
    const directUnsolved = focusQuestionsPool.filter(
      (q) => targetLecIds.has(q.linkedLectureId) && !studyState.questionAttempts[q.id]
    );

    // 2) Already-learned or earlier progress review unsolved questions (prioritized BEFORE unlearned future chapters!)
    const earlierInFocusUnsolved = focusQuestionsPool
      .filter(
        (q) =>
          !targetLecIds.has(q.linkedLectureId) &&
          !studyState.questionAttempts[q.id] &&
          isLearnedOrEarlier(q.linkedLectureId)
      )
      .sort(
        (a, b) =>
          getPlaylistIdx(b.linkedLectureId) - getPlaylistIdx(a.linkedLectureId)
      );

    const earlierGlobalUnsolved = ALL_QUESTIONS.filter(
      (q) =>
        !targetLecIds.has(q.linkedLectureId) &&
        !studyState.questionAttempts[q.id] &&
        isLearnedOrEarlier(q.linkedLectureId) &&
        !earlierInFocusUnsolved.some((x) => x.id === q.id)
    ).sort(
      (a, b) =>
        getPlaylistIdx(b.linkedLectureId) - getPlaylistIdx(a.linkedLectureId)
    );

    // 3) If still under 12 (e.g., very start of curriculum), supplement with closest upcoming lectures in the era
    const upcomingEraUnsolved = focusQuestionsPool
      .filter(
        (q) =>
          !targetLecIds.has(q.linkedLectureId) &&
          !studyState.questionAttempts[q.id] &&
          !isLearnedOrEarlier(q.linkedLectureId)
      )
      .sort(
        (a, b) =>
          getPlaylistIdx(a.linkedLectureId) - getPlaylistIdx(b.linkedLectureId)
      );

    const combinedUnsolved = [
      ...directUnsolved,
      ...earlierInFocusUnsolved,
      ...earlierGlobalUnsolved,
      ...upcomingEraUnsolved,
    ];

    let selected = combinedUnsolved.slice(0, 12);
    if (selected.length < 12) {
      const selectedIds = new Set(selected.map((q) => q.id));
      const solvedDirectOrEarlier = [
        ...focusQuestionsPool.filter((q) => targetLecIds.has(q.linkedLectureId)),
        ...ALL_QUESTIONS.filter((q) => isLearnedOrEarlier(q.linkedLectureId)),
        ...focusQuestionsPool,
      ].filter((q) => {
        if (selectedIds.has(q.id)) return false;
        selectedIds.add(q.id);
        return true;
      });
      selected = [...selected, ...solvedDirectOrEarlier].slice(0, 12);
    }

    let directCount = 0;
    let reviewCount = 0;
    let aheadSupplementCount = 0;
    for (const q of selected) {
      if (targetLecIds.has(q.linkedLectureId)) {
        directCount++;
      } else if (isLearnedOrEarlier(q.linkedLectureId)) {
        reviewCount++;
      } else {
        aheadSupplementCount++;
      }
    }

    return {
      questions: selected,
      directCount,
      reviewCount,
      aheadSupplementCount,
    };
  }, [
    recommendedLectures,
    focusQuestionsPool,
    studyState.completedLectures,
    studyState.questionAttempts,
  ]);

  const dailyQuizQuestions = dailyQuizPlan.questions;

  const unresolvedWrongQuestions = useMemo(() => {
    return ALL_QUESTIONS.filter((q) => {
      const att = studyState.questionAttempts[q.id];
      return att && (!att.isCorrect || (att.wrongCount > 0 && !att.resolved));
    });
  }, [studyState.questionAttempts]);

  const bookmarkedQuestions = useMemo(() => {
    return ALL_QUESTIONS.filter((q) => studyState.questionAttempts[q.id]?.bookmarked);
  }, [studyState.questionAttempts]);

  const studyStreakDays = useMemo(() => {
    return Object.values(studyState.dailyLogs).filter(
      (l) => l.lecturesRead.length > 0 || l.questionsSolved.length > 0
    ).length;
  }, [studyState.dailyLogs]);

  const totalSolved = Object.keys(studyState.questionAttempts).length;
  const totalCorrect = Object.values(studyState.questionAttempts).filter(
    (a) => a.isCorrect
  ).length;
  const accuracyPct = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  const masteryPct = Math.round(
    ((studyState.completedLectures.length / Math.max(1, ALL_LECTURES.length)) * 0.4 +
      (totalSolved / Math.max(1, ALL_QUESTIONS.length)) * 0.6) *
      100
  );

  const handleToggleLectureComplete = (lectureId: string) => {
    persistAndPush((prev) => {
      const exists = prev.completedLectures.includes(lectureId);
      const completedLectures = exists
        ? prev.completedLectures.filter((id) => id !== lectureId)
        : [...prev.completedLectures, lectureId];

      const prevDay = prev.dailyLogs[todayKey] || {
        lecturesRead: [],
        questionsSolved: [],
        completedCourse: false,
      };
      const lecturesRead = exists
        ? prevDay.lecturesRead
        : Array.from(new Set([...prevDay.lecturesRead, lectureId]));

      return {
        ...prev,
        completedLectures,
        dailyLogs: {
          ...prev.dailyLogs,
          [todayKey]: {
            ...prevDay,
            lecturesRead,
            completedCourse:
              lecturesRead.length >= 1 && prevDay.questionsSolved.length >= 10,
          },
        },
      };
    });
  };

  const handleAnswerQuestion = (
    questionId: string,
    selectedChoice: number,
    isCorrect: boolean
  ) => {
    persistAndPush((prev) => {
      const existing = prev.questionAttempts[questionId];
      const nextAttempt = {
        questionId,
        selectedChoice,
        isCorrect,
        attempts: (existing?.attempts || 0) + 1,
        wrongCount: (existing?.wrongCount || 0) + (isCorrect ? 0 : 1),
        resolved: isCorrect ? Boolean(existing?.resolved) : false,
        bookmarked: Boolean(existing?.bookmarked),
        lastAnsweredAt: new Date().toISOString(),
      };

      const prevDay = prev.dailyLogs[todayKey] || {
        lecturesRead: [],
        questionsSolved: [],
        completedCourse: false,
      };
      const questionsSolved = Array.from(
        new Set([...prevDay.questionsSolved, questionId])
      );

      return {
        ...prev,
        questionAttempts: {
          ...prev.questionAttempts,
          [questionId]: nextAttempt,
        },
        dailyLogs: {
          ...prev.dailyLogs,
          [todayKey]: {
            ...prevDay,
            questionsSolved,
            completedCourse:
              prevDay.lecturesRead.length >= 1 && questionsSolved.length >= 10,
          },
        },
      };
    });
  };

  const handleToggleBookmark = (questionId: string) => {
    persistAndPush((prev) => {
      const existing = prev.questionAttempts[questionId];
      return {
        ...prev,
        questionAttempts: {
          ...prev.questionAttempts,
          [questionId]: {
            questionId,
            selectedChoice: existing?.selectedChoice || 0,
            isCorrect: existing?.isCorrect ?? true,
            attempts: existing?.attempts || 0,
            wrongCount: existing?.wrongCount || 0,
            resolved: existing?.resolved ?? false,
            bookmarked: !existing?.bookmarked,
            lastAnsweredAt: new Date().toISOString(),
          },
        },
      };
    });
  };

  const handleResolveWrong = (questionId: string) => {
    persistAndPush((prev) => {
      const existing = prev.questionAttempts[questionId];
      if (!existing) return prev;
      return {
        ...prev,
        questionAttempts: {
          ...prev.questionAttempts,
          [questionId]: {
            ...existing,
            isCorrect: true,
            resolved: true,
            lastAnsweredAt: new Date().toISOString(),
          },
        },
      };
    });
  };

  const handleSaveAndSync = async (
    newSyncCode: string,
    newCfg: SupabaseRuntimeConfig
  ) => {
    saveSupabaseConfig(newCfg);
    setSupaConfig(newCfg);

    const updatedLocal: UserStudyState = {
      ...studyState,
      syncCode: newSyncCode,
      updatedAt: new Date().toISOString(),
    };
    saveLocalState(updatedLocal);
    setStudyState(updatedLocal);

    if (!newSyncCode) {
      setSyncStatus('기기 내 자동 저장 모드');
      return;
    }

    try {
      const { state, status } = await pullAndMergeCloudState(updatedLocal, newCfg);
      setStudyState(state);
      setSyncStatus(status);
    } catch (err) {
      setSyncStatus(
        `동기화 오류 (기기에는 저장됨): ${err instanceof Error ? err.message : '연결 확인 필요'}`
      );
    }
  };

  const handleImportBackup = (imported: UserStudyState) => {
    const merged = mergeStudyStates(studyState, imported);
    saveLocalState(merged);
    setStudyState(merged);
    setSyncStatus('백업 JSON 병합 완료');
  };

  const cycleTheme = () => {
    setThemeMode((prev) =>
      prev === 'system' ? 'dark' : prev === 'dark' ? 'light' : 'system'
    );
  };

  const openLectureNote = (lectureId: string) => {
    setActiveLectureId(lectureId);
    setActiveTab('lectures');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startEraQuiz = (eraId: EraId, eraShortName: string) => {
    setQuizSession({
      modeLabel: `${eraShortName} 전체 기출`,
      filterEraId: eraId,
    });
    setActiveTab('quiz');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startLectureQuiz = (lectureId: string, eraId: EraId, label: string) => {
    setQuizSession({
      modeLabel: label,
      filterEraId: eraId,
      filterLectureId: lectureId,
    });
    setActiveTab('quiz');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="app-shell">
      {/* Top Header */}
      <header className="top-header">
        <div className="top-header__inner">
          <div className="brand-title">
            <button
              type="button"
              className="btn btn--ghost btn--xs pc-sidebar-toggle-btn"
              onClick={() => setPcSidebarOpen((v) => !v)}
              aria-expanded={pcSidebarOpen}
              aria-label={pcSidebarOpen ? '좌측 목차 사이드바 접기' : '좌측 목차 사이드바 펼치기'}
            >
              {pcSidebarOpen ? (
                <PanelLeftClose size={16} aria-hidden="true" />
              ) : (
                <PanelLeftOpen size={16} aria-hidden="true" />
              )}
              <span>{pcSidebarOpen ? '목차 접기' : '목차 펼치기'}</span>
            </button>
            <span className="brand-badge">한능검 심화</span>
            <span className="brand-name">별별 데일리</span>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setSyncOpen(true)}
              aria-label="기기 간 클라우드 동기화 설정"
            >
              <Cloud size={15} aria-hidden="true" />
              <span>
                {studyState.syncCode
                  ? studyState.syncCode.split(/[-:#]/)[0]
                  : '동기화'}
              </span>
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={cycleTheme}
              aria-label={`화면 테마 전환 (현재: ${
                themeMode === 'system' ? '자동' : themeMode === 'dark' ? '다크' : '라이트'
              })`}
            >
              {themeMode === 'dark' ? (
                <Moon size={17} aria-hidden="true" />
              ) : (
                <Sun size={17} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Responsive Workspace: Left Persistent Collapsible TOC Sidebar on PC + Main Study Area */}
      <div
        className={`workspace-shell ${
          pcSidebarOpen ? 'workspace-shell--with-sidebar' : ''
        }`}
      >
        {pcSidebarOpen && (
          <aside className="pc-toc-sidebar" aria-label="전체 강의 및 기출 목차 사이드바">
            <div className="pc-toc-sidebar__inner">
              <div className="pc-toc-sidebar__header">
                <div>
                  <div className="section-label" style={{ marginBlockEnd: 0 }}>
                    시대 · 단원 2단 목차
                  </div>
                  <strong style={{ fontSize: '0.94rem' }}>
                    전체 강의 ({studyState.completedLectures.length}/{ALL_LECTURES.length}강)
                  </strong>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPcSidebarOpen(false)}
                  aria-label="좌측 목차 사이드바 닫기"
                >
                  <PanelLeftClose size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="pc-toc-sidebar__scroll">
                <CurriculumTocTree
                  groups={tocGroups}
                  onlyReadyEras
                  activeLectureId={activeLectureId}
                  completedIds={studyState.completedLectures}
                  questionCountsByLecture={questionCountsByLecture}
                  mode="lecture-nav"
                  onSelectLecture={openLectureNote}
                  onSelectEraQuiz={startEraQuiz}
                  onSelectLectureQuiz={startLectureQuiz}
                />
              </div>
            </div>
          </aside>
        )}

        {/* Main Content */}
        <main className="main-container">
          {activeTab === 'daily' && (
            <div>
              {/* Hero Daily Progress Card */}
              <section className="card card--hero" aria-label="오늘의 학습 현황">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <span className="section-label">{todayKey} · 하루 1회 한능검 루틴</span>
                  <span
                    className="tag"
                    style={{
                      background: 'var(--gold-soft)',
                      color: 'var(--gold)',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                  >
                    <Flame size={13} aria-hidden="true" />
                    <span>누적 {studyStreakDays}일 학습</span>
                  </span>
                </div>

                <h1 style={{ fontSize: '1.22rem', marginBlock: '0.3rem 0.45rem' }}>
                  {readyEras[0]?.shortName.split(' · ')[1]} ~{' '}
                  {readyEras.at(-1)?.shortName.split(' · ')[1]} 데일리 학습
                </h1>
                <p style={{ margin: 0, fontSize: '0.87rem', color: 'var(--text-muted)' }}>
                  최태성 심화 강의 핵심 노트 {ALL_LECTURES.length}강과 공식 기출 {ALL_QUESTIONS.length}문항이 1:1로 연결되어 있습니다.
                </p>

                <div className="progress-track" aria-label="활성 파트 종합 달성률">
                  <div className="progress-fill" style={{ inlineSize: `${masteryPct}%` }} />
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.77rem',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span>전체 활성 진도 달성률 {masteryPct}%</span>
                  <span>
                    오늘 읽은 노트 {todayLog.lecturesRead.length}강 · 오늘 푼 기출{' '}
                    {todayLog.questionsSolved.length}문항
                  </span>
                </div>

                <div className="stats-grid">
                  <div className="stat-box">
                    <div className="stat-box__val">
                      {studyState.completedLectures.length}/{ALL_LECTURES.length}
                    </div>
                    <div className="stat-box__lbl">완료한 강의</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-box__val">
                      {totalSolved}/{ALL_QUESTIONS.length}
                    </div>
                    <div className="stat-box__lbl">풀이한 기출</div>
                  </div>
                  <div className="stat-box">
                    <div className="stat-box__val">{accuracyPct}%</div>
                    <div className="stat-box__lbl">기출 정답률</div>
                  </div>
                </div>
              </section>

              {/* 3-Step Daily Course */}
              <section className="card" aria-label="오늘의 추천 3단계 코스">
                <div className="section-label">진도 연동 데일리 코스</div>
                <h2 style={{ fontSize: '1.06rem', marginBlockEnd: '0.55rem' }}>
                  오늘의 3단계 학습 루틴
                </h2>

                {readyEras.length > 1 && (
                  <div
                    className="pill-wrap-group"
                    style={{ marginBlockEnd: '0.7rem' }}
                    role="group"
                    aria-label="오늘 집중할 파트 선택"
                  >
                    <button
                      type="button"
                      className="pill-btn pill-btn--xs"
                      aria-pressed={dailyFocusEra === 'auto'}
                      onClick={() => setDailyFocusEra('auto')}
                    >
                      진도순 자동 추천
                    </button>
                    {readyEras.map((era) => (
                      <button
                        key={era.id}
                        type="button"
                        className="pill-btn pill-btn--xs"
                        aria-pressed={dailyFocusEra === era.id}
                        onClick={() => setDailyFocusEra(era.id)}
                      >
                        {era.shortName}
                      </button>
                    ))}
                  </div>
                )}

                <div className="step-list">
                  {/* Step 1: Lecture Notes */}
                  <div
                    className={`step-item ${
                      todayLog.lecturesRead.length >= 1 ? 'step-item--done' : ''
                    }`}
                  >
                    <div className="step-item__info">
                      <span className="step-num">
                        STEP 1 · 개념 노트 {todayLog.lecturesRead.length >= 1 ? '완료 ✓' : '학습'}
                      </span>
                      <h3 style={{ fontSize: '0.96rem', marginBlockEnd: '0.25rem' }}>
                        {recommendedLectures
                          .map((l) => `${l.chapterLabel} ${l.title}`)
                          .join(' / ')}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                        도해·개조식 노트와 판서 비교표를 읽고 완료 체크를 눌러주세요.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => openLectureNote(recommendedLectures[0].id)}
                    >
                      <span>노트 열기</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {/* Step 2: Daily 12 Exam Questions */}
                  <div
                    className={`step-item ${
                      todayLog.questionsSolved.length >= 10 ? 'step-item--done' : ''
                    }`}
                  >
                    <div className="step-item__info">
                      <span className="step-num">
                        STEP 2 · 실전 기출 ({Math.min(todayLog.questionsSolved.length, 12)}/12문항)
                      </span>
                      <h3 style={{ fontSize: '0.96rem', marginBlockEnd: '0.25rem' }}>
                        오늘 진도 맞춤 기출 {dailyQuizQuestions.length}문제 풀기
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        {dailyQuizPlan.directCount === dailyQuizQuestions.length
                          ? `오늘 추천 강의 직결 기출 ${dailyQuizPlan.directCount}문항으로 구성되었습니다.`
                          : dailyQuizPlan.aheadSupplementCount === 0
                            ? `오늘 강의 직결 ${dailyQuizPlan.directCount}문항 + 앞 진도 복습 ${dailyQuizPlan.reviewCount}문항으로 구성되었습니다.`
                            : dailyQuizPlan.reviewCount > 0
                              ? `오늘 강의 직결 ${dailyQuizPlan.directCount}문항 + 앞 진도 복습 ${dailyQuizPlan.reviewCount}문항 + 같은 시대 보충 ${dailyQuizPlan.aheadSupplementCount}문항으로 구성되었습니다.`
                              : `오늘 강의 직결 ${dailyQuizPlan.directCount}문항 + 같은 시대 보충 ${dailyQuizPlan.aheadSupplementCount}문항으로 구성되었습니다.`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => {
                        setQuizSession({
                          modeLabel: `오늘의 데일리 기출 코스`,
                          customQuestionIds: dailyQuizQuestions.map((q) => q.id),
                          dailyDirectLectureIds: recommendedLectures.map((l) => l.id),
                        });
                        setActiveTab('quiz');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <span>풀기 시작</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {/* Step 3: Wrong Answer Review */}
                  <div
                    className={`step-item ${
                      unresolvedWrongQuestions.length === 0 && totalSolved > 0
                        ? 'step-item--done'
                        : ''
                    }`}
                  >
                    <div className="step-item__info">
                      <span className="step-num">STEP 3 · 약점 보완</span>
                      <h3 style={{ fontSize: '0.96rem', marginBlockEnd: '0.25rem' }}>
                        {unresolvedWrongQuestions.length > 0
                          ? `틀린 오답 문항 ${unresolvedWrongQuestions.length}개 복습하기`
                          : '현재 미해결 오답이 없습니다!'}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                        틀렸던 기출의 함정 선지와 연결된 최태성 강의를 다시 점검합니다.
                      </p>
                    </div>
                    {unresolvedWrongQuestions.length > 0 && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => {
                          setQuizSession({
                            modeLabel: `오답 집중 복습`,
                            customQuestionIds: unresolvedWrongQuestions.map((q) => q.id),
                          });
                          setActiveTab('quiz');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                      >
                        <span>오답 풀기</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* 2-Level Collapsible Era -> Chapter -> Lecture Overview (All Eras Collapsed by Default) */}
              <section className="card" aria-label="시대 및 대단원별 접이식 강의 목차">
                <div className="section-label">빠른 목차 탐색 (2단 접기·펼치기)</div>
                <h2 style={{ fontSize: '1.05rem', marginBlockEnd: '0.45rem' }}>
                  시대 · 대단원별 강의 & 기출 바로가기
                </h2>

                <CurriculumTocTree
                  groups={tocGroups}
                  onlyReadyEras
                  defaultAllErasCollapsed
                  showSearch={false}
                  completedIds={studyState.completedLectures}
                  questionCountsByLecture={questionCountsByLecture}
                  mode="home-overview"
                  onSelectLecture={openLectureNote}
                  onSelectEraQuiz={startEraQuiz}
                  onSelectLectureQuiz={startLectureQuiz}
                />
              </section>
            </div>
          )}

          {activeTab === 'lectures' && (
            <LectureReader
              eras={ERAS}
              lectures={ALL_LECTURES}
              tocGroups={tocGroups}
              activeLectureId={activeLectureId}
              completedIds={studyState.completedLectures}
              questionCountsByLecture={questionCountsByLecture}
              onSelectLecture={setActiveLectureId}
              onToggleComplete={handleToggleLectureComplete}
              onStartLinkedQuiz={(lectureId) => {
                const lec = ALL_LECTURES.find((l) => l.id === lectureId);
                startLectureQuiz(
                  lectureId,
                  lec?.eraId || 'era-1-prehistoric',
                  lec ? `${lec.chapterLabel} ${lec.title}` : '연결 기출'
                );
              }}
              onStartEraQuiz={startEraQuiz}
            />
          )}

          {activeTab === 'quiz' && (
            <QuizSolver
              eras={ERAS}
              questions={ALL_QUESTIONS}
              lectures={ALL_LECTURES}
              tocGroups={tocGroups}
              completedLectureIds={studyState.completedLectures}
              questionCountsByLecture={questionCountsByLecture}
              attempts={studyState.questionAttempts}
              sessionConfig={quizSession}
              onChangeFilter={setQuizSession}
              onAnswerQuestion={handleAnswerQuestion}
              onToggleBookmark={handleToggleBookmark}
              onOpenLecture={openLectureNote}
            />
          )}

          {activeTab === 'review' && (
            <div>
              {/* Wrong Answer Note Section */}
              <section className="card" aria-label="오답노트 및 북마크">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    marginBlockEnd: '0.6rem',
                  }}
                >
                  <div>
                    <div className="section-label">약점 완전 정복</div>
                    <h2 style={{ fontSize: '1.1rem' }}>
                      오답노트 ({unresolvedWrongQuestions.length}) · 북마크 (
                      {bookmarkedQuestions.length})
                    </h2>
                  </div>
                  {unresolvedWrongQuestions.length > 0 && (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => {
                        setQuizSession({
                          modeLabel: `오답 집중 복습`,
                          customQuestionIds: unresolvedWrongQuestions.map((q) => q.id),
                        });
                        setActiveTab('quiz');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>오답 전체 다시 풀기</span>
                    </button>
                  )}
                </div>

                {unresolvedWrongQuestions.length === 0 &&
                bookmarkedQuestions.length === 0 ? (
                  <p style={{ margin: '0.5rem 0', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                    아직 등록된 오답이나 북마크한 문항이 없습니다. 기출문제를 풀면서 틀린 문항은 이곳에 자동으로 모입니다.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {Array.from(
                      new Map(
                        [...unresolvedWrongQuestions, ...bookmarkedQuestions].map((q) => [
                          q.id,
                          q,
                        ])
                      ).values()
                    ).map((q) => {
                      const att = studyState.questionAttempts[q.id];
                      const isWrong =
                        att && (!att.isCorrect || (att.wrongCount > 0 && !att.resolved));
                      return (
                        <div
                          key={q.id}
                          style={{
                            padding: '0.75rem',
                            borderRadius: '0.75rem',
                            border: '1px solid var(--border)',
                            background: 'var(--surface-subtle)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.4rem',
                              marginBlockEnd: '0.3rem',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '0.78rem',
                                fontWeight: 800,
                                color: 'var(--accent)',
                              }}
                            >
                              제{q.examRound}회 {q.questionNumber}번 · {q.subTopic}
                            </span>
                            <div style={{ display: 'flex', gap: '0.3rem' }}>
                              {isWrong && (
                                <span
                                  className="tag"
                                  style={{ background: 'var(--err-soft)', color: 'var(--err)' }}
                                >
                                  오답 {att?.wrongCount || 1}회
                                </span>
                              )}
                              {att?.bookmarked && (
                                <span
                                  className="tag"
                                  style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}
                                >
                                  <Bookmark
                                    size={11}
                                    style={{ verticalAlign: 'middle' }}
                                    aria-hidden="true"
                                  />{' '}
                                  북마크
                                </span>
                              )}
                            </div>
                          </div>
                          <div
                            style={{
                              fontSize: '0.9rem',
                              fontWeight: 700,
                              marginBlockEnd: '0.35rem',
                            }}
                          >
                            {q.questionText}
                          </div>
                          <div
                            style={{
                              fontSize: '0.8rem',
                              color: 'var(--text-muted)',
                              marginBlockEnd: '0.55rem',
                            }}
                          >
                            단서: {q.clue}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => {
                                setQuizSession({
                                  modeLabel: `제${q.examRound}회 ${q.questionNumber}번 복습`,
                                  customQuestionIds: [q.id],
                                });
                                setActiveTab('quiz');
                              }}
                            >
                              문제 다시 풀기
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => openLectureNote(q.linkedLectureId)}
                            >
                              관련 강의 노트
                            </button>
                            {isWrong && (
                              <button
                                type="button"
                                className="btn btn--ghost btn--sm"
                                onClick={() => handleResolveWrong(q.id)}
                              >
                                <CheckCircle2 size={14} aria-hidden="true" />
                                <span>오답 졸업</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Full 8-Era (123 Lectures) 2-Level Collapsible Curriculum Roadmap */}
              <section className="card" aria-label="전체 8대 시대 123강 로드맵">
                <div className="section-label">전체 커리큘럼 2단 목차 · 키워드 검색</div>
                <h2 style={{ fontSize: '1.08rem', marginBlockEnd: '0.35rem' }}>
                  8대 시대 전체 커리큘럼 (최태성 123강 · 5년분 기출)
                </h2>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                  현재 1~{readyEras.length}파트(총 {ALL_LECTURES.length}강 · {ALL_QUESTIONS.length}기출) 도해 정제가 완료되어 있으며, 아래 2단 목차에서 시대·단원별로 접고 펼치거나 검색해 바로 이동할 수 있습니다.
                </p>

                <CurriculumTocTree
                  groups={tocGroups}
                  onlyReadyEras={false}
                  defaultAllErasCollapsed
                  showSearch
                  completedIds={studyState.completedLectures}
                  questionCountsByLecture={questionCountsByLecture}
                  mode="roadmap"
                  onSelectLecture={openLectureNote}
                  onSelectEraQuiz={startEraQuiz}
                  onSelectLectureQuiz={startLectureQuiz}
                />
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Bottom Mobile Navigation Bar */}
      <nav className="bottom-nav" aria-label="주요 학습 메뉴">
        <div className="bottom-nav__inner">
          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'daily' ? 'page' : undefined}
            onClick={() => {
              setActiveTab('daily');
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
          >
            <Flame size={20} aria-hidden="true" />
            <span>오늘의 공부</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'lectures' ? 'page' : undefined}
            onClick={() => {
              setActiveTab('lectures');
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
          >
            <BookOpen size={20} aria-hidden="true" />
            <span>최태성 노트</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'quiz' ? 'page' : undefined}
            onClick={() => {
              setActiveTab('quiz');
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
          >
            <CheckSquare size={20} aria-hidden="true" />
            <span>실전 기출</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'review' ? 'page' : undefined}
            onClick={() => {
              setActiveTab('review');
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
          >
            <Layers size={20} aria-hidden="true" />
            <span>
              오답·로드맵
              {unresolvedWrongQuestions.length > 0
                ? `(${unresolvedWrongQuestions.length})`
                : ''}
            </span>
          </button>
        </div>
      </nav>

      {/* Cloud Sync Modal */}
      <SyncModal
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        studyState={studyState}
        supaConfig={supaConfig}
        syncStatus={syncStatus}
        onSaveAndSync={handleSaveAndSync}
        onImportState={handleImportBackup}
      />
    </div>
  );
}
