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

## 도메인 목록 (16개)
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
| popup | Popup | 프로모션 팝업 (notice_id 연결 시 공지 첨부파일 표시) |
| program | Program, ProgramAttachment | 프로그램 관리 + 첨부파일 |
| space | Space | 공간 소개 슬라이더 (어드민 동적 관리) |
| landing | Landing | 광고 랜딩 HTML 동적 등록 → `/landing/[slug]` Route Handler 서빙. slug=`consultations.source` |
| search | — | 통합 검색 |

## 새 도메인 추가 시
1. `src/domains/[name]/` 하위에 model.ts, repository.ts, service.ts 생성
2. model.ts에 Zod 스키마 + 타입 export
3. 이 파일의 도메인 목록 테이블에 추가
