---
name: history-content-batch
description: >-
  한국사능력검정시험(심화) 최태성 유튜브 강의 자막과 국사편찬위원회 공식 기출문제를 시대(파트) 단위로 배치 수집·정제·검수하여 웹앱 데이터에 추가할 때 사용하는 스킬입니다. "2파트 고대 정제해줘", "고려 시대 강의랑 기출 추가해줘", "새 회차 기출 파싱해줘" 같은 요청 시 활성화하세요.
---

# 한능검 강의·기출 배치 정제 워크플로우

AI 토큰/쿼터 소모를 최소화하면서 고품질 학습 데이터를 시대별(파트 1~8)로 확장하기 위한 표준 절차입니다.

## 1단계: 무토큰(0-Token) 원본 데이터 확인

1. `data/raw/playlist-index.json` 및 `data/raw/transcripts/`에 대상 시대의 최태성 강의 자막 원본이 수집되어 있는지 확인합니다.
   - 누락 시 실행: `node scripts/fetch-playlist.mjs`
2. `data/raw/exams/`에 최근 5년분 심화 기출 PDF 및 문항 크롭 이미지(`public/exam-crops/`)가 준비되어 있는지 확인합니다.
   - 누락 시 실행: `node scripts/fetch-exams.mjs` 및 `node scripts/crop-exam-questions.mjs`

## 2단계: 최태성 강의 노트 AI 정제 (파트 단위 배치)

- 대상 시대의 본 강의(`isLecture: true`) 자막만 읽어 [프롬프트 템플릿 및 스키마](./references/prompt-templates.md)의 **강의 정제 규칙**에 따라 `src/data/lectures/<era-id>.json`을 생성하거나 업데이트합니다.
- 한 시대의 강의가 15개를 넘어가면 5~8강씩 나누어 순차 작성합니다.
- 반드시 **스토리텔링 설명(`storySections`)**과 **판서식 비교표(`summaryTable`) + 빈출 함정(`examTraps`) + 판서 타임스탬프(`boardTimestampSec`)**를 모두 포함합니다.

## 3단계: 매칭 기출문제 추출 및 5선지 전수 해설 작성

- 해당 시대에 속하는 5년분 심화 기출 문항에 대해 원본 PDF 텍스트와 크롭 이미지를 대조합니다.
- [프롬프트 템플릿 및 스키마](./references/prompt-templates.md)의 **기출 정제 규칙**에 따라:
  1. 발문과 ①~⑤ 보기를 **글자 그대로(Verbatim)** 입력합니다.
  2. 공식 정답표의 정답 번호(`1`~`5`)와 일치하는지 확인합니다.
  3. 사료 핵심 단서(`clue`), 정답 해설(`explanation`), ①~⑤ 각 선지의 시대·오답 이유(`choiceAnalyses`), 연결 강의(`linkedLectureId`)를 작성하여 `src/data/questions/<era-id>.json`에 저장합니다.

## 4단계: 교차 검수 (Self-Verification) 및 빌드 확인

1. 정제 직후 반드시 검증 스크립트를 실행합니다:
   ```powershell
   node scripts/verify-data.mjs
   ```
2. 오류(누락 필드, 선지 5개 미달, 정답 번호 불일치, 존재하지 않는 `linkedLectureId` 또는 `imageUrl`)가 0건인지 확인합니다.
3. `npm run build`를 실행하여 타입 및 번들 에러가 없는지 검증합니다.
