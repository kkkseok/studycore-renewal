# 어드민 규칙 — src/app/admin/

인증·권한·Supabase 클라이언트의 전역 규칙은 루트 CLAUDE.md 참조.
이 파일은 어드민 영역에만 해당하는 추가 규칙을 다룬다.

## 레이아웃 구조
- `layout.tsx` — 사이드바 + 헤더 래핑
- `AdminSidebar` (src/components/admin/) — 그룹별 메뉴 + 역할별 필터링
- `AdminHeader` — 로그아웃, 프로필

### AdminSidebar 메뉴 그룹
| 그룹 | 메뉴 |
|------|------|
| *(없음)* | 대시보드 |
| **모집** | 상담(조교 표시), 랜딩페이지 |
| **재원생** | 회원, 질문(조교에게는 `/questions` 링크), 공지 |
| **홈페이지** | 프로그램, 공간, 팝업, 블로그 |
| **설정** | 매뉴얼(조교 표시), 설정 |

새 메뉴 추가 시 `navGroups` 배열의 적절한 그룹에 배치. assistant는 `assistantVisible: true`인 항목만 표시.

## 스태프 계정 생성
- API: `src/app/api/admin/create-staff/`
- `createAdminClient()` 사용 (RLS 우회 필수)
- 비밀번호는 bcrypt 해싱 후 저장

## 레이아웃 규칙
- 어드민 layout이 `p-4 lg:p-6`으로 패딩 제공 → 페이지에서 추가 패딩 불필요
- 너비는 `max-w-*` 직접 사용 (`mx-auto` 없이 좌측 정렬): `max-w-lg`(폼), `max-w-2xl`(설정/편집), `max-w-3xl`(공지), `max-w-4xl`(가이드/블로그)
- 목록 페이지(테이블)는 max-w 없이 전체 너비 사용

## 페이지별 구조

### 가이드 관리 (/admin/guide)
- **목록**: 아코디언 리스트 (클릭 → 콘텐츠 미리보기 펼침). URL `?type=onboarding|manual`로 탭 상태 관리
- **추가**: `/admin/guide/new?type=...` — `GuideSectionForm` 공통 컴포넌트 사용
- **수정**: `/admin/guide/[id]/edit` — `GuideSectionForm` + `getSectionDetail` 서비스
- **폼 컴포넌트**: `src/components/admin/GuideSectionForm.tsx` (RichTextEditor + FileAttachmentManager + 카테고리/아이콘 선택)

### 질문 상세 (/admin/questions/[id])
- 질문 본문: 120px 이상 시 접기 + 그라데이션 "더 보기" 버튼
- 답변: 아코디언 카드 (최신 답변만 기본 펼침, 나머지 축소 + 80자 미리보기)

### 공지 작성 (/admin/notices/new)
- 팝업 등록 / 알림톡 발송: ChevronDown 접기/펼치기 섹션 (활성 시 배지 표시)

### 상담 (/admin/consultations)
- 탭: 할 일(종료 전이면서 다음 조치일이 오늘 이전이거나 없는 건 — 조치일을 넣거나 종료해야 빠진다) · 진행 중 · 종료 · 전체. 행을 누르면 오른쪽 상세 패널(`src/components/admin/consultations/`). 경과일은 마지막 실제 연락(`last_contact_at`, 없으면 문의일) 기준, 7일 이상 강조
- 상세 패널: 기본정보·분류는 바꾸는 즉시 저장, "기록 + 다음 조치일"은 한 번에 저장(RPC), 종료는 결과 하나(등록/미등록+사유/연락 두절)
- 조교(`canAccessAdmin=false`)는 조회·문의 추가·기록·조치일 변경만. consultations UPDATE는 RLS가 막으므로 조교가 쓰는 변경은 RPC(`add_consultation_log`, `set_consultation_next_action`)로만 만든다
- 상세 패널 순서: 이전 이력·재원 여부 → 문의 내용 → 상담 기록(주 작업) → 기본정보·분류 → 종료. 기본정보는 바꾸면 바로 저장(텍스트는 blur). 주 연락처 정정은 `consultationDetailsSchema.phone`(원장만, 감사 로그에는 바뀐 칸 이름만 남기고 번호는 남기지 않는다)
- 패널은 `key={selected.id}`로 문의마다 새로 만든다. 저장 콜백(`onChanged`·`onDeleted`)은 페이지에서 선택 id가 같을 때만 반영한다 — 응답이 늦게 와도 그 사이 연 다른 문의를 덮어쓰지 않게 하기 위함
- 검색어가 있으면 "전체" 탭으로 옮겨 찾고, 지우면 보던 탭으로 돌아간다
- 휴대폰 폭에서는 목록의 프로그램·마지막 기록 칸을 숨긴다(`hidden sm:table-cell`). 표를 감싼 grid에는 `grid-cols-1`이 있어야 표가 화면 밖으로 늘어나지 않는다
- 쓰기 흐름 검증은 `e2e/tests/admin/consultation-flow.spec.ts`(`E2E_WRITE=1`). 로컬 `.env.local`이 운영 DB를 가리키는 동안에는 운영이 아닌 DB에 연결한 서버(환경변수를 덮어써 띄운 dev 서버)에서만 돌린다

## 데이터 조회 패턴
- 목록 페이지: `createBrowserClient()`로 클라이언트 사이드 조회
- 초기 로드가 중요한 페이지: `createClient()` (lib/supabase/server.ts, 서버 사이드)
- 계정 생성·권한 변경 등 관리 작업: `createAdminClient()`
