import React, { useEffect, useState } from 'react';
import { Cloud, Copy, Check, Download, Upload, RefreshCw } from 'lucide-react';
import { LightDismissDialog } from './LightDismissDialog';
import type { UserStudyState } from '../types/study';
import type { SupabaseRuntimeConfig } from '../lib/sync';

const SCHEMA_SQL = `create table if not exists public.study_profiles (
  sync_key text primary key,
  nickname text not null default '',
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.study_profiles enable row level security;
create policy "Allow sync_key read and upsert"
  on public.study_profiles for all to anon using (true) with check (true);`;

interface SyncModalProps {
  open: boolean;
  onClose: () => void;
  studyState: UserStudyState;
  supaConfig: SupabaseRuntimeConfig;
  syncStatus: string;
  onSaveAndSync: (newSyncCode: string, newCfg: SupabaseRuntimeConfig) => Promise<void>;
  onImportState: (imported: UserStudyState) => void;
}

export function SyncModal({
  open,
  onClose,
  studyState,
  supaConfig,
  syncStatus,
  onSaveAndSync,
  onImportState,
}: SyncModalProps) {
  const [syncCode, setSyncCode] = useState(studyState.syncCode);
  const [url, setUrl] = useState(supaConfig.url);
  const [anonKey, setAnonKey] = useState(supaConfig.anonKey);
  const [supaOpen, setSupaOpen] = useState(() => !supaConfig.url);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSyncCode(studyState.syncCode);
      setUrl(supaConfig.url);
      setAnonKey(supaConfig.anonKey);
    }
  }, [open, studyState.syncCode, supaConfig.url, supaConfig.anonKey]);

  const handleSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSaveAndSync(syncCode.trim(), { url: url.trim(), anonKey: anonKey.trim() });
    } finally {
      setBusy(false);
    }
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SCHEMA_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(studyState, null, 2)], {
      type: 'application/json',
    });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `han-study-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(dlUrl);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as UserStudyState;
        if (parsed && typeof parsed === 'object') {
          onImportState(parsed);
        }
      } catch {
        alert('올바른 백업 JSON 파일이 아닙니다.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <LightDismissDialog
      open={open}
      onClose={onClose}
      title="갤럭시 A51 ↔ PC 학습 동기화"
    >
      <form onSubmit={handleSync} className="sync-form">
        <p className="helper-text">
          모든 진도와 오답노트는 이 기기에 즉시 자동 저장됩니다. 스마트폰과 PC에서 같은{' '}
          <strong>동기화 코드(닉네임#PIN)</strong>와 Supabase 정보를 입력하면 실시간으로 합쳐집니다.
        </p>

        <label className="field-label">
          <span>내 간편 동기화 코드 (닉네임#PIN)</span>
          <input
            type="text"
            className="field-input"
            placeholder="예: 태성제자#4829"
            value={syncCode}
            onChange={(e) => setSyncCode(e.target.value)}
          />
        </label>

        <details className="supa-details" open={supaOpen}>
          <summary
            onClick={(e) => {
              e.preventDefault();
              setSupaOpen((v) => !v);
            }}
          >
            Supabase 클라우드 DB 연결 설정 (선택)
          </summary>
          <div className="supa-details__body">
            <label className="field-label">
              <span>Project URL</span>
              <input
                type="url"
                className="field-input"
                placeholder="https://xxxx.supabase.co"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Anon Public Key</span>
              <input
                type="password"
                className="field-input"
                placeholder="eyJhbGciOiJIUzI1NiIs..."
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
              />
            </label>
            <div className="sql-helper-row">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setShowSql((v) => !v)}
              >
                {showSql ? '테이블 생성 SQL 접기' : '처음 연결 시 1회 실행할 SQL 보기'}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={handleCopySql}
              >
                {copiedSql ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                <span>{copiedSql ? 'SQL 복사됨!' : 'SQL 복사'}</span>
              </button>
            </div>
            {showSql && <pre className="sql-pre">{SCHEMA_SQL}</pre>}
          </div>
        </details>

        <div className="sync-status-banner" role="status">
          <Cloud size={16} aria-hidden="true" />
          <span>현재 상태: {syncStatus}</span>
        </div>

        <button type="submit" className="btn btn--primary btn--full" disabled={busy}>
          <RefreshCw size={17} className={busy ? 'spin' : ''} aria-hidden="true" />
          <span>{busy ? '동기화 중...' : '저장 및 지금 동기화하기'}</span>
        </button>

        <div className="backup-row">
          <button type="button" className="btn btn--outline" onClick={handleExportJson}>
            <Download size={16} aria-hidden="true" />
            <span>JSON 백업 저장</span>
          </button>
          <label className="btn btn--outline file-btn-label">
            <Upload size={16} aria-hidden="true" />
            <span>백업 불러오기</span>
            <input
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              hidden
            />
          </label>
        </div>
      </form>
    </LightDismissDialog>
  );
}
