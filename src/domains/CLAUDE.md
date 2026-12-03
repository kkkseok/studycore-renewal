# DDD 3파일 패턴 — src/domains/

## 파일 구조
모든 도메인은 3개 파일로 구성:
```
model.ts      → 타입 정의, Zod 스키마
repository.ts → Supabase 쿼리 (DB 접근 유일 경로)
service.ts    → 비즈니스 로직
```

## 호출 규칙
- 컴포넌트 → service (직접 repository 호출 금지)
- service → service (크로스 도메인 허용)
- repository → repository 직접 호출 금지
- repository는 Supabase 쿼리만 담당. 비즈니스 로직 금지

## Supabase 클라이언트
- Server 측: `createClient()` — async (lib/supabase/server.ts)
- Client 측: `createClient()` 또는 별칭 `createBrowserClient()` (lib/supabase/client.ts)
- RLS 우회: `createAdminClient()` — async (lib/supabase/server.ts)

## 도메인 목록 (17개)
| 도메인 | 핵심 엔티티 | 비고 |
|--------|------------|------|
| user | UserProfile, UserRole, UserStatus | 인증/권한 중심 |
| notice | Notice, NoticeCategory, NoticeVisibility | is_pinned, is_published, visibility(public/members_only) |
| question | Question, Answer | pending→answered |
| consultation | Consultation, ConsultationLog | 외부 상담 신청 (new→contacted→done). 수동 접수 `createManualConsultation`, 기록 `addConsultationLog`(RPC), 종료 `closeConsultation`(outcome→enrolled·is_target 동기화는 service 한 곳), 대상 판정 `changeConsultationOutcome`. 변경 액션은 감사 로그 |
| counseling | CounselingRecord | 내부 상담 기록 (**Consultation과 별개**) |
| blog | BlogPost | slug 기반 라우팅 |
| meal | MealPeriod, MealApplication | weekday/date 선택 |
| review | Review | 재원생 후기 |
| guide | GuideSection | onboarding/manual |
| notification | Notification | 알림 이력 |
| settings | SiteSettings | 사이트 설정 |
| popup | Popup | 프로모션 팝업 (notice_id 연결 시 공지 첨부파일 표시). 누구에게나 보이므로 연결 공지는 발행된 전체 공개만(`linkedNoticeError`), 공지가 회원 공개·발행 취소·삭제되면 notice 서비스가 `deactivatePopupsForNotices`로 끈다 |
| program | Program, ProgramAttachment | 프로그램 관리 + 첨부파일 |
| space | Space | 공간 소개 슬라이더 (어드민 동적 관리) |
| landing | Landing | 광고 랜딩 HTML 동적 등록 → `/landing/[slug]` Route Handler 서빙. slug=`consultations.source` |
| search | — | 통합 검색 |
| report | ReportStudent, ReportDataset, ComputedMonth | 월간 학습 리포트(Phase 15). `rpt_*` 표를 studycore-dashboard와 공유. 집계·엑셀 처리 순수 로직은 `calc/`(대시보드 이식본) — 규칙을 바꾸면 `TZ=Asia/Seoul node scripts/report-parity.cjs`로 대시보드와 결과 비교. 병행 기간에는 결과가 같아야 한다. 예외: `calc/month-start.ts`(월초 1일 정오 전 기록 제외)는 홈페이지에만 있는 업로드 전처리라 비교 대상이 아니다. 출결 반영은 같은 월을 통째로 바꾸므로, 월 일부만 든 파일은 저장된 그 월을 덮어쓴다. 개인 링크·발송 기록은 `report_links`·`report_sends`(068) — `prepareReportSends`·`getReportByToken`은 서버 전용(`createServiceRoleClient`) |

## 새 도메인 추가 시
1. `src/domains/[name]/` 하위에 model.ts, repository.ts, service.ts 생성
2. model.ts에 Zod 스키마 + 타입 export
3. 이 파일의 도메인 목록 테이블에 추가
