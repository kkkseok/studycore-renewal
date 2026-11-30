# Phase 14 — Plan

> 2026-11-30 변경: 사용자 결정으로 DB 변경을 포함한 B~E를 Supabase 본 전환 **전에** 구현했다(기존·서울 두 프로젝트에 같은 마이그레이션 적용). 아래의 "전환 후" 표기는 당시 계획이다.

결정 근거는 context 문서. 이 문서는 설계안이며, DB 관련 내용은 Supabase 본 전환 후 구현 직전에 실제 스키마와 다시 대조한다.

## 1. 상담 데이터 모델

### 상태 체계

| 축 | 값 | 비고 |
|----|----|------|
| 진행 `status` | `new` → `contacted` → `done` | 기존 그대로 |
| 종료 결과 `outcome` (신규) | `enrolled` / `not_enrolled` / `no_contact` | `done`으로 바꿀 때 필수 |
| 미등록 사유 `not_enrolled_reason` (신규) | `cost` 비용 / `schedule` 일정 / `distance` 거리 / `other_place` 다른 곳 / `student_refused` 아이 반대 / `cancelled` 접수 후 취소 / `no_response` 상담 후 응답 없음 / `other` | `outcome='not_enrolled'`일 때만 |
| 대상 여부 `is_target`·`exclude_reason` | 기존 그대로 | 광고 집계용. 미등록과 별개 |
| 등록 `enrolled` | 기존 그대로 | `outcome`과 서비스 계층에서 동기화 |

동기화 규칙(서비스 계층, 한 곳):
- `outcome='enrolled'` → `enrolled=true`
- `outcome='not_enrolled'` → `enrolled=false`, `is_target`은 건드리지 않음
- `outcome='no_contact'` → `enrolled=false`, `is_target=false`, `exclude_reason='no_contact'`
- 대상 판정 드롭다운에서 "아님·연락 안 됨"은 제거(종료 결과로만 입력). 기존 데이터는 그대로 둠

"결정 대기"는 상태가 아니라 `contacted` + 다음 조치일.

### `consultations` 추가 컬럼 (안)

| 컬럼 | 형 | 용도 |
|------|----|------|
| `inquired_at` | date | 문의일. 웹은 `created_at`에서, 수동은 입력(기본 오늘) |
| `intake_channel` | text | 접수 경로: `web` / `kakao` / `phone` / `visit` / `dm` |
| `inflow` | text NULL | 최초 인지 경로: `ad_instagram` / `ad_danggeun` / `ad_naver` / `naver_search` / `instagram` / `referral` / `signage` / `returning` / `other` / `unknown`. 웹 리드는 UTM으로 자동 채움 |
| `program` | text NULL | `semester` / `summer` / `winter` / `nsu` / `none` / NULL(미확인) |
| `season_year` | int NULL | 시즌 상품의 연도 (예: 윈터 2027) |
| `contact_channel` | text NULL | 주 연락 수단. 접수 경로로 기본값 |
| `next_action_at` | date NULL | 다음 조치일 |
| `next_action_note` | text NULL | 다음 조치 내용 |
| `outcome`, `not_enrolled_reason`, `closed_at` | 위 표 | |
| `student_key` | uuid NULL | 같은 학생의 문의를 묶는 키(수동 연결) |
| `profile_id` | uuid NULL → `profiles.id` | 등록해 재원생이 된 경우 연결 |
| `created_by` | uuid NULL | 수동 접수한 스태프 |
| `purge_after` | date NULL | 개인정보 삭제 예정일(종료 + 1년). 등록 건은 NULL |
| `anonymized_at` | timestamptz NULL | 삭제 실행 시각 |

`name`은 NOT NULL을 풀어 이름 없는 단순 문의를 허용(화면 표시는 "이름 미상").

### `consultation_logs` (신규)

| 컬럼 | 용도 |
|------|------|
| `id`, `consultation_id`, `created_at`, `author_id` | |
| `method` | `call` / `kakao` / `visit` / `sms` / `memo` |
| `content` | 한 줄 이상 자유 기록. 수정·삭제 없음(추가만) |

- 최근 상담일시·경과일은 여기서 계산.
- 기존 `notes`는 마이그레이션 때 `memo` 기록 1건으로 옮기고 컬럼은 남겨 둔다(되돌리기 대비).

### 권한 (RLS)

| 작업 | 원장(admin) | 조교(assistant) |
|------|-------------|------------------|
| 목록·상세 조회 | O | O |
| 수동 접수, 기록 추가, 다음 조치일 | O | O |
| 종료 처리, 대상 판정, 같은 학생 연결 | O | X |
| 삭제, 내보내기 | O | X |

### 보관·파기

- 종료 시 `purge_after = closed_at + 1년` (등록 건 제외).
- 삭제는 원장이 통계 화면에서 "기한 지난 N건 정리"를 눌러 실행(자동 삭제는 1차 범위 밖). 실행 시 `name`·`phone`·`school`·`message`·`notes`·기록 본문을 지우고 분류값·날짜만 남김. 감사 로그 기록.
- 실행 전 `compliance-checker`로 동의 문구·처리방침과 대조.

## 2. 화면

PC 기준. 화면은 상담 목록과 통계 두 개.

### 상담 목록 `/admin/consultations`

```
[ 할 일 3 ] [ 진행 중 8 ] [ 종료 ] [ 전체 ]              [ 검색 ] [ + 문의 추가 ]
┌──────────────────────────────────────────────┬───────────────────────────┐
│ 이름   학년 프로그램 유입   마지막 기록  다음 조치 경과 │ 상세 패널                 │
│ ○○○   고1  윈터27  광고-인스타 "가격 문의…" 12/02  3일 │ 기본정보 · 대상 판정      │
│ (이름 미상) —  미확인  전화   "가격만 물음"  —    0일 │ 이전 이력 / 재원 여부     │
│ …                                            │ 기록 타임라인             │
│                                              │ [기록 입력] [방식] [다음 조치일] 저장 │
│                                              │ [종료: 등록/미등록/연락 두절] │
└──────────────────────────────────────────────┴───────────────────────────┘
```

- **할 일**(기본 탭): `status='new'` + 다음 조치일이 오늘이거나 지난 건. 조치일 지난 순.
- **상세 패널**: "기록 + 다음 조치일"을 한 번에 저장. 저장하면 `new` → `contacted` 자동. UTM은 접어 둠.
- **종료**: 결과 선택 → 미등록이면 사유 선택. 남은 다음 조치일은 비움.
- **문의 추가**: 경로(카톡·전화·방문·DM) → 연락처, 이름(선택), 한 줄 요약, 문의일(기본 오늘). 번호나 이름이 기존 건과 맞으면 후보를 보여 주고 "기존 건에 기록 / 새 문의(같은 학생으로 연결) / 새 문의(다른 학생)" 선택.
- 학년·프로그램·유입·대상 판정은 알게 된 시점에 패널에서 한 번 입력.

### 통계 `/admin/consultations/stats` (2차)

- 기간·시즌 필터.
- 문의 → 대상 → 등록 건수(비율은 건수 옆 보조 표기, 분모 0은 "—").
- 유입별 문의·등록 건수(신규 유입과 "기존 재원·재등록" 분리).
- 미등록 사유 분포.
- 재연락 명단 내보내기(마케팅 동의 + 삭제 기한 전).
- 기한 지난 개인정보 정리.

### 회원 상세와의 연계

- `profile_id`가 연결된 문의는 회원 상세(`/admin/members/[id]`)에서 "등록 전 문의" 묶음으로, 기존 재원생 상담 기록(Counseling)과 시간순으로 함께 표시.
- 상담 상세 패널에는 재원 여부와 회원 상세 링크 표시.
- 두 도메인의 테이블은 합치지 않는다(Consultation ≠ Counseling). service → service 조회로 묶어 보여 줌.

## 3. 멘토 권한 제거

| 단계 | 내용 | 시점 |
|------|------|------|
| 1 | 비활성 스태프 차단(로그인 API, middleware) | 완료 `d8734ef` |
| 2 | 👤 멘토 계정 2개 비활성화 + 비밀번호 변경 | 배포 확인 후 언제든 |
| 3 | 스태프 생성 화면·역할 표시에서 멘토 제거, 질문 알림 수신자를 admin만으로 | 전환 후 |
| 4 | 조교 권한 확대: 질문 답변, 상담 조회·접수 (middleware `ASSISTANT_ROUTES`, 사이드바, RLS) | 전환 후 |
| 5 | 코드의 `mentor` 분기 제거(`hasAdminAccess`, 타입, E2E 멘토 계정), RLS의 `role IN ('admin','mentor')` 정리 마이그레이션 | 전환 후, 3·4 안정화 뒤 |

- 영향 범위: `src` 17개 파일, 마이그레이션 28개의 정책, `e2e` 3개 파일. 5단계 착수 전에 실제 정책 목록을 DB에서 뽑아 대조.
- `profiles.role` 값 `mentor`는 과거 답변 작성자 표시를 위해 데이터로는 남을 수 있다 → 제약에서 뺄지 5단계에서 결정.

## 4. 어드민 메뉴

| 묶음 | 항목 | 조교 |
|------|------|------|
| (없음) | 대시보드 | — |
| 모집 | 상담, 랜딩페이지 | 상담만 |
| 재원생 | 회원, 질문, 공지 | 질문만 |
| 홈페이지 | 프로그램, 공간, 팝업, 블로그 | — |
| 설정 | 매뉴얼, 설정 | 매뉴얼만 |

- 항목 이름에서 "관리"를 뺀다.
- 대시보드 "신규 상담" 카드 → 상담 "할 일" 탭으로 연결.
- 숨김 유지: 도시락(주소 차단), 알림톡 발송(`/admin/kakao`, 주소로만 접근).
- 조교의 첫 화면은 상담 "할 일".

## 5. 도입 순서

1. **A. 선행(전환과 무관)**: 도시락 숨김, 비활성 스태프 차단, 멘토 계정 비활성화.
2. **B. 스키마**: 위 컬럼·`consultation_logs`·RLS 마이그레이션(059~). 기존 44건 보정(`inquired_at`, `intake_channel='web'`, `outcome`·`closed_at` 역산, `notes` 이관).
3. **C. 상담 화면**: 탭·상세 패널·기록·다음 조치·종료·문의 추가.
4. **D. 권한**: 조교 확대, 멘토 제거 3~5단계.
5. **E. 메뉴 개편**.
6. **F. 2차(한 시즌 사용 후)**: 통계, 재연락 명단, 파기 실행, 회원 상세 연계 다듬기.

B~E는 Supabase 본 전환 완료 후. 미루는 것: 고객 마스터 테이블, 카톡 연동, 자동 알림(조치일 리마인더), 자동 파기.

## 6. 완료 기준 (기계 판정)

- `npx tsc --noEmit`, `npm run build`, `npm run lint` exit 0.
- 수동 접수 1건 → `consultations` 행 생성, `intake_channel`·`inquired_at` 값 확인.
- 기록 추가 → `consultation_logs` 행 생성, `status`가 `new`에서 `contacted`로 변경.
- "연락 두절" 종료 → `is_target=false`, `exclude_reason='no_contact'`, `enrolled=false`.
- 조교 계정: 상담 목록 200, 종료 API 403. 비활성 계정 로그인 403.
- 광고 주간 루틴의 대상 리드·등록 수가 변경 전후 동일(같은 기간 재집계).
- E2E: 상담 접수~종료 시나리오 추가, 멘토 프로젝트 제거 후 전체 통과.
