import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserStudyState, QuestionAttempt } from '../types/study';

const STORAGE_STATE_KEY = 'han_daily_study_state_v1';
const STORAGE_SUPA_CFG_KEY = 'han_daily_supabase_cfg_v1';

export interface SupabaseRuntimeConfig {
  url: string;
  anonKey: string;
}

export function getDefaultStudyState(): UserStudyState {
  return {
    syncCode: '',
    completedLectures: [],
    questionAttempts: {},
    dailyLogs: {},
    updatedAt: new Date().toISOString(),
  };
}

export function loadLocalState(): UserStudyState {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return getDefaultStudyState();
    const parsed = JSON.parse(raw) as Partial<UserStudyState>;
    return {
      ...getDefaultStudyState(),
      ...parsed,
      completedLectures: Array.isArray(parsed.completedLectures) ? parsed.completedLectures : [],
      questionAttempts: parsed.questionAttempts || {},
      dailyLogs: parsed.dailyLogs || {},
    };
  } catch {
    return getDefaultStudyState();
  }
}

export function saveLocalState(state: UserStudyState): void {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSupabaseConfig(): SupabaseRuntimeConfig {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
  try {
    const saved = localStorage.getItem(STORAGE_SUPA_CFG_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<SupabaseRuntimeConfig>;
      return {
        url: (parsed.url || envUrl).trim(),
        anonKey: (parsed.anonKey || envKey).trim(),
      };
    }
  } catch {}
  return { url: envUrl.trim(), anonKey: envKey.trim() };
}

export function saveSupabaseConfig(cfg: SupabaseRuntimeConfig): void {
  localStorage.setItem(STORAGE_SUPA_CFG_KEY, JSON.stringify(cfg));
}

function getClient(cfg: SupabaseRuntimeConfig): SupabaseClient | null {
  if (!cfg.url || !cfg.anonKey) return null;
  try {
    return createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: false },
    });
  } catch {
    return null;
  }
}

export async function hashSyncCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim().toLowerCase();
  const enc = new TextEncoder().encode(`han-daily-v1:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function mergeStudyStates(local: UserStudyState, remote: UserStudyState): UserStudyState {
  const completedLectures = Array.from(
    new Set([...local.completedLectures, ...remote.completedLectures])
  );

  const questionAttempts: Record<string, QuestionAttempt> = { ...remote.questionAttempts };
  for (const [qid, lAtt] of Object.entries(local.questionAttempts)) {
    const rAtt = questionAttempts[qid];
    if (!rAtt) {
      questionAttempts[qid] = lAtt;
    } else {
      const lTime = Date.parse(lAtt.lastAnsweredAt || '0') || 0;
      const rTime = Date.parse(rAtt.lastAnsweredAt || '0') || 0;
      const newer = lTime >= rTime ? lAtt : rAtt;
      questionAttempts[qid] = {
        ...newer,
        attempts: Math.max(lAtt.attempts, rAtt.attempts),
        wrongCount: Math.max(lAtt.wrongCount, rAtt.wrongCount),
        bookmarked: lTime >= rTime ? lAtt.bookmarked : rAtt.bookmarked,
      };
    }
  }

  const dailyLogs = { ...remote.dailyLogs };
  for (const [day, lLog] of Object.entries(local.dailyLogs)) {
    const rLog = dailyLogs[day];
    if (!rLog) {
      dailyLogs[day] = lLog;
    } else {
      dailyLogs[day] = {
        lecturesRead: Array.from(new Set([...rLog.lecturesRead, ...lLog.lecturesRead])),
        questionsSolved: Array.from(new Set([...rLog.questionsSolved, ...lLog.questionsSolved])),
        completedCourse: rLog.completedCourse || lLog.completedCourse,
      };
    }
  }

  return {
    syncCode: local.syncCode || remote.syncCode,
    completedLectures,
    questionAttempts,
    dailyLogs,
    updatedAt: new Date().toISOString(),
  };
}

export async function pullAndMergeCloudState(
  localState: UserStudyState,
  cfg: SupabaseRuntimeConfig
): Promise<{ state: UserStudyState; status: string }> {
  if (!localState.syncCode.trim()) {
    return { state: localState, status: '동기화 코드를 먼저 입력해 주세요.' };
  }
  const client = getClient(cfg);
  if (!client) {
    return {
      state: localState,
      status: '로컬 저장 모드 (Supabase URL/Key 미설정)',
    };
  }

  const syncKey = await hashSyncCode(localState.syncCode);
  const nickname = localState.syncCode.split(/[-:#]/)[0] || '학습자';

  const { data, error } = await client
    .from('study_profiles')
    .select('state, updated_at')
    .eq('sync_key', syncKey)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  let merged = localState;
  if (data?.state) {
    merged = mergeStudyStates(localState, data.state as UserStudyState);
  }

  const { error: upErr } = await client.from('study_profiles').upsert(
    {
      sync_key: syncKey,
      nickname,
      state: merged,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'sync_key' }
  );

  if (upErr) {
    throw new Error(upErr.message);
  }

  saveLocalState(merged);
  return { state: merged, status: '클라우드 동기화 완료' };
}

export async function pushCloudState(
  state: UserStudyState,
  cfg: SupabaseRuntimeConfig
): Promise<boolean> {
  if (!state.syncCode.trim()) return false;
  const client = getClient(cfg);
  if (!client) return false;

  const syncKey = await hashSyncCode(state.syncCode);
  const nickname = state.syncCode.split(/[-:#]/)[0] || '학습자';
  const { error } = await client.from('study_profiles').upsert(
    {
      sync_key: syncKey,
      nickname,
      state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'sync_key' }
  );
  return !error;
}
