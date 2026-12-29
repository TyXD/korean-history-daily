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
  ExternalLink,
  Layers,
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

  const [dailyFocusEra, setDailyFocusEra] = useState<'auto' | EraId>('auto');
  const [activeLectureId, setActiveLectureId] = useState<string>(
    ALL_LECTURES[0]?.id || 'lec-2-1'
  );
  const [quizSession, setQuizSession] = useState<QuizSessionConfig>({
    modeLabel: '전체 기출',
  });
  const [roadmapEra, setRoadmapEra] = useState<EraId>('era-4-joseon-early');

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

  // Build Daily Course Recommendations dynamically from progress & selected focus era!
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

  const dailyQuizQuestions = useMemo(() => {
    const targetLecIds = new Set(recommendedLectures.map((l) => l.id));
    const priorityUnsolved = focusQuestionsPool.filter(
      (q) => targetLecIds.has(q.linkedLectureId) && !studyState.questionAttempts[q.id]
    );
    const otherUnsolved = focusQuestionsPool.filter(
      (q) => !targetLecIds.has(q.linkedLectureId) && !studyState.questionAttempts[q.id]
    );
    const pool = [...priorityUnsolved, ...otherUnsolved];
    if (pool.length >= 12) return pool.slice(0, 12);
    const fallback = focusQuestionsPool.filter((q) => !pool.some((p) => p.id === q.id));
    return [...pool, ...fallback].slice(0, 12);
  }, [recommendedLectures, focusQuestionsPool, studyState.questionAttempts]);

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

  return (
    <div className="app-shell">
      {/* Top Header */}
      <header className="top-header">
        <div className="top-header__inner">
          <div className="brand-title">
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
                {readyEras.map((e) => e.shortName.split(' · ')[1]).join(' ~ ')} 데일리 학습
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
                <div className="chip-scroller" role="group" aria-label="오늘 집중할 파트 선택">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={dailyFocusEra === 'auto'}
                    onClick={() => setDailyFocusEra('auto')}
                  >
                    진도순 자동 추천
                  </button>
                  {readyEras.map((era) => (
                    <button
                      key={era.id}
                      type="button"
                      className="chip"
                      aria-pressed={dailyFocusEra === era.id}
                      onClick={() => setDailyFocusEra(era.id)}
                    >
                      {era.shortName} 집중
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
                      {recommendedLectures.map((l) => `${l.chapterLabel} ${l.title}`).join(' / ')}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                      스토리 맥락과 판서 비교표·함정 포인트를 읽고 완료 체크를 눌러주세요.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setActiveLectureId(recommendedLectures[0].id);
                      setActiveTab('lectures');
                    }}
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
                    <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                      갤럭시 A51 1화면 1문제 카드로 풀고 5선지 오답 해부를 즉시 확인합니다.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setQuizSession({
                        modeLabel: `오늘의 데일리 기출 코스 (${dailyQuizQuestions.length}문항)`,
                        customQuestionIds: dailyQuizQuestions.map((q) => q.id),
                      });
                      setActiveTab('quiz');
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
                          modeLabel: `오답 집중 복습 (${unresolvedWrongQuestions.length}문항)`,
                          customQuestionIds: unresolvedWrongQuestions.map((q) => q.id),
                        });
                        setActiveTab('quiz');
                      }}
                    >
                      <span>오답 풀기</span>
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Quick Era & Lecture List Shortcut */}
            {readyEras.map((era) => {
              const eraLecs = ALL_LECTURES.filter((l) => l.eraId === era.id);
              const eraQs = ALL_QUESTIONS.filter((q) => q.eraId === era.id);
              const eraDone = eraLecs.filter((l) =>
                studyState.completedLectures.includes(l.id)
              ).length;
              return (
                <section key={era.id} className="card" aria-label={`${era.shortName} 강의 목록`}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div>
                      <div className="section-label">
                        {era.shortName} ({eraDone}/{eraLecs.length}강 완료 · {eraQs.length}기출 연결)
                      </div>
                      <h2 style={{ fontSize: '1rem' }}>{era.name}</h2>
                    </div>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => {
                        setQuizSession({
                          modeLabel: `${era.shortName} 전체 기출`,
                          filterEraId: era.id,
                        });
                        setActiveTab('quiz');
                      }}
                    >
                      파트 기출 ({eraQs.length})
                    </button>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.5rem',
                      marginBlockStart: '0.65rem',
                    }}
                  >
                    {eraLecs.map((lec) => {
                      const done = studyState.completedLectures.includes(lec.id);
                      const qCnt = questionCountsByLecture[lec.id] || 0;
                      return (
                        <div
                          key={lec.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            padding: '0.6rem 0.75rem',
                            borderRadius: '0.75rem',
                            border: '1px solid var(--border)',
                            background: 'var(--surface)',
                          }}
                        >
                          <div style={{ minInlineSize: 0 }}>
                            <div
                              style={{
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                color: done ? 'var(--ok)' : 'var(--accent)',
                              }}
                            >
                              {done ? `✓ ${lec.chapterLabel} 완료` : lec.chapterLabel} · 연결 기출{' '}
                              {qCnt}문항
                            </div>
                            <div style={{ fontSize: '0.9rem', fontWeight: 700 }}>{lec.title}</div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.35rem', flex: 'none' }}>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => {
                                setActiveLectureId(lec.id);
                                setActiveTab('lectures');
                              }}
                            >
                              노트
                            </button>
                            {qCnt > 0 && (
                              <button
                                type="button"
                                className="btn btn--outline btn--sm"
                                onClick={() => {
                                  setQuizSession({
                                    modeLabel: `${lec.chapterLabel} ${lec.title}`,
                                    filterEraId: lec.eraId,
                                    filterLectureId: lec.id,
                                  });
                                  setActiveTab('quiz');
                                }}
                              >
                                기출
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {activeTab === 'lectures' && (
          <LectureReader
            eras={ERAS}
            lectures={ALL_LECTURES}
            activeLectureId={activeLectureId}
            completedIds={studyState.completedLectures}
            questionCountsByLecture={questionCountsByLecture}
            onSelectLecture={setActiveLectureId}
            onToggleComplete={handleToggleLectureComplete}
            onStartLinkedQuiz={(lectureId) => {
              const lec = ALL_LECTURES.find((l) => l.id === lectureId);
              setQuizSession({
                modeLabel: lec ? `${lec.chapterLabel} ${lec.title}` : '연결 기출',
                filterEraId: lec?.eraId,
                filterLectureId: lectureId,
              });
              setActiveTab('quiz');
            }}
          />
        )}

        {activeTab === 'quiz' && (
          <QuizSolver
            eras={ERAS}
            questions={ALL_QUESTIONS}
            lectures={ALL_LECTURES}
            attempts={studyState.questionAttempts}
            sessionConfig={quizSession}
            onChangeFilter={setQuizSession}
            onAnswerQuestion={handleAnswerQuestion}
            onToggleBookmark={handleToggleBookmark}
            onOpenLecture={(lecId) => {
              setActiveLectureId(lecId);
              setActiveTab('lectures');
            }}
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
                    오답노트 ({unresolvedWrongQuestions.length}) · 북마크 ({bookmarkedQuestions.length})
                  </h2>
                </div>
                {unresolvedWrongQuestions.length > 0 && (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      setQuizSession({
                        modeLabel: `오답 집중 복습 (${unresolvedWrongQuestions.length}문항)`,
                        customQuestionIds: unresolvedWrongQuestions.map((q) => q.id),
                      });
                      setActiveTab('quiz');
                    }}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>오답 전체 다시 풀기</span>
                  </button>
                )}
              </div>

              {unresolvedWrongQuestions.length === 0 && bookmarkedQuestions.length === 0 ? (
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
                          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--accent)' }}>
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
                                <Bookmark size={11} style={{ verticalAlign: 'middle' }} aria-hidden="true" /> 북마크
                              </span>
                            )}
                          </div>
                        </div>
                        <div style={{ fontSize: '0.9rem', fontWeight: 700, marginBlockEnd: '0.35rem' }}>
                          {q.questionText}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBlockEnd: '0.55rem' }}>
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
                            onClick={() => {
                              setActiveLectureId(q.linkedLectureId);
                              setActiveTab('lectures');
                            }}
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

            {/* Full 8-Era (123 Lectures) Curriculum Roadmap */}
            <section className="card" aria-label="전체 8대 시대 123강 로드맵">
              <div className="section-label">사용량 절약형 파트별 확장 로드맵</div>
              <h2 style={{ fontSize: '1.08rem', marginBlockEnd: '0.35rem' }}>
                8대 시대 전체 커리큘럼 (최태성 123강 · 5년분 25회차 기출)
              </h2>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                현재 1~{readyEras.length}파트(총 {ALL_LECTURES.length}강 · {ALL_QUESTIONS.length}기출) 도해 정제가 완료되어 있으며, 나머지 파트는 학습 진도에 맞춰 파트별로 추가 정제할 수 있습니다.
              </p>

              <div className="chip-scroller" role="group" aria-label="시대 파트 선택">
                {ERAS.map((era) => (
                  <button
                    key={era.id}
                    type="button"
                    className="chip"
                    aria-pressed={roadmapEra === era.id}
                    onClick={() => setRoadmapEra(era.id)}
                  >
                    {era.ready ? '● ' : '○ '}
                    {era.shortName} ({era.lectureCount}강)
                  </button>
                ))}
              </div>

              {(() => {
                const selectedEra = ERAS.find((e) => e.id === roadmapEra) || ERAS[0];
                const eraVideos = PLAYLIST_CURRICULUM.filter(
                  (v) => v.eraId === selectedEra.id
                );
                return (
                  <div>
                    <div
                      style={{
                        padding: '0.75rem',
                        borderRadius: '0.75rem',
                        background: 'var(--surface-subtle)',
                        marginBlockEnd: '0.65rem',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>
                        {selectedEra.name} ({selectedEra.chapterRange})
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        시기: {selectedEra.periodLabel} · {selectedEra.examWeightLabel} ·{' '}
                        <strong>
                          {selectedEra.ready
                            ? 'AI 정제 노트 & 기출 탑재 완료'
                            : '배치 정제 대기 (원본 강의 바로보기 가능)'}
                        </strong>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      {eraVideos.map((v) => {
                        const matchingNote = ALL_LECTURES.find(
                          (l) => l.youtubeId === v.videoId
                        );
                        return (
                          <div
                            key={v.videoId}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.5rem',
                              padding: '0.55rem 0.7rem',
                              borderRadius: '0.65rem',
                              border: '1px solid var(--border)',
                            }}
                          >
                            <div style={{ minInlineSize: 0 }}>
                              <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                                {v.cleanTitle}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                재생시간 {v.lengthText}
                              </div>
                            </div>
                            {matchingNote ? (
                              <button
                                type="button"
                                className="btn btn--primary btn--sm"
                                onClick={() => {
                                  setActiveLectureId(matchingNote.id);
                                  setActiveTab('lectures');
                                }}
                              >
                                정제 노트 열기
                              </button>
                            ) : (
                              <a
                                href={`https://youtu.be/${v.videoId}`}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn--outline btn--sm"
                                style={{ textDecoration: 'none', flex: 'none' }}
                              >
                                <ExternalLink size={13} aria-hidden="true" />
                                <span>원본 영상</span>
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </section>
          </div>
        )}
      </main>

      {/* Bottom Mobile Navigation Bar */}
      <nav className="bottom-nav" aria-label="주요 학습 메뉴">
        <div className="bottom-nav__inner">
          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'daily' ? 'page' : undefined}
            onClick={() => setActiveTab('daily')}
          >
            <Flame size={20} aria-hidden="true" />
            <span>오늘의 공부</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'lectures' ? 'page' : undefined}
            onClick={() => setActiveTab('lectures')}
          >
            <BookOpen size={20} aria-hidden="true" />
            <span>최태성 노트</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'quiz' ? 'page' : undefined}
            onClick={() => setActiveTab('quiz')}
          >
            <CheckSquare size={20} aria-hidden="true" />
            <span>실전 기출</span>
          </button>

          <button
            type="button"
            className="nav-tab-btn"
            aria-current={activeTab === 'review' ? 'page' : undefined}
            onClick={() => setActiveTab('review')}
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
