# 어드민 규칙 — src/app/admin/

인증·권한·Supabase 클라이언트의 전역 규칙은 루트 CLAUDE.md 참조.
이 파일은 어드민 영역에만 해당하는 추가 규칙을 다룬다.

## 레이아웃 구조
- `layout.tsx` — 사이드바 + 헤더 래핑. 최상위에 `admin-ui` 클래스(어드민 가독성 보정 범위, 아래 "글자·색")
- `AdminSidebar` (src/components/admin/) — 폭 208px(`w-52`), 그룹별 메뉴 + 역할별 필터링 + 건수 배지(상담 "할 일"·미답변 질문), 아래에 이름·역할·로그아웃. 로고는 원장 `/admin`, 조교 `/admin/consultations`(조교는 `/admin`에 못 들어가 공개 홈으로 튕긴다). 휴대폰에서 닫힌 메뉴는 `invisible`로 포커스도 막는다
- `AdminHeader` — 높이 48px. 상위 화면 경로 + 현재 화면 제목(h1)을 한 줄에. 제목은 `getAdminCrumbs()`의 경로 표(`SECTION_TITLES`·`NEW_TITLES`·`DETAIL_TITLES`·`EDIT_TITLES`)에서 정한다 — 새 화면을 만들면 이 표에 이름을 추가한다. 본문에는 화면 제목을 다시 쓰지 않는다(질문 상세의 질문 제목처럼 내용 제목은 h2)
- 사이드바 상담 배지: `useConsultationTodoCount`(60초 폴링). 상담 화면은 목록을 다시 불러올 때 `setConsultationTodoCount()`로 바로 맞춘다

### AdminSidebar 메뉴 그룹
| 그룹 | 메뉴 |
|------|------|
| *(없음)* | 대시보드 |
| **모집** | 상담(조교 표시), 랜딩페이지 |
| **재원생** | 회원, 질문(조교에게는 `/questions` 링크), 공지, 학습 리포트 |
| **홈페이지** | 프로그램, 공간, 팝업, 블로그 |
| **설정** | 매뉴얼(조교 표시), 설정 |

새 메뉴 추가 시 `navGroups` 배열의 적절한 그룹에 배치. assistant는 `assistantVisible: true`인 항목만 표시.

## 스태프 계정 생성
- API: `src/app/api/admin/create-staff/`
- `createAdminClient()` 사용 (RLS 우회 필수)
- 비밀번호는 bcrypt 해싱 후 저장

## 레이아웃 규칙
- 어드민 layout이 `p-4 lg:px-6 lg:py-5`로 패딩 제공 → 페이지에서 추가 패딩 불필요
- 상단 바(48px)가 sticky라 본문에서 sticky를 쓰면 `top-16` 이상으로 둔다(상담 상세 패널: `xl:top-16`, 높이 `calc(100vh-5rem)`)
- 너비는 `max-w-*` 직접 사용 (`mx-auto` 없이 좌측 정렬): `max-w-lg`(폼), `max-w-2xl`(설정/편집), `max-w-3xl`(공지), `max-w-4xl`(가이드/블로그)
- 목록 페이지(테이블)는 max-w 없이 전체 너비 사용

## 글자·색 (어드민 전용 보정)
- 제목도 고딕(`font-serif` 쓰지 않음). 홈페이지 본문 미리보기(`prose-headings:font-serif`)만 예외
- `globals.css` 끝의 `:where(.admin-ui)` 규칙이 어드민 안에서만 `text-caption`·`text-label`을 12px로, `text-muted`를 #666(흰 배경 대비 5.7:1)으로 바꾼다. 공개 페이지는 그대로
- `cn()`에 글자 크기(`text-body` 등)와 글자 색(`text-ink`·`text-muted`·`text-white` 등)을 함께 넘기지 않는다 — 크기가 지워진다(루트 CLAUDE.md 금지 9). 조건부 색은 템플릿 문자열로

## 목록 화면 규칙 (`src/components/admin/AdminList.tsx`)
- 도구줄 한 줄: `AdminToolbar` 왼쪽에 `ToolbarCount`·`AdminSearchInput`·`AdminSelect`, `actions`에 주 버튼(`Button size="sm"`)
- 행 전체가 상세로 가는 링크: `rowLinkProps(onOpen)`(클릭 + Enter). 행 안의 버튼·체크박스·링크는 `stopPropagation`(삭제는 `RowDeleteButton`)
- 표 머리·행·빈 상태는 `listStyles`. 표 머리 칸에 `scope="col"`
- 빈 값은 "-" 대신 비운다. 모든 행이 같은 기본 상태(재원생·활성·발행·전체 공개 등)는 배지를 생략하고 예외만 표시. 상담 목록의 상태는 예외 — 늘 표시
- 휴대폰: 보조 칸은 `hidden sm:table-cell`(그리드는 `hidden sm:block`)로 숨기고, 그 정보는 첫 칸 둘째 줄(`sm:hidden`)에 붙인다. 표 최소 폭은 `sm:min-w-*`로 휴대폰에서는 풀어 둔다
- 날짜는 `formatDateShort()`("2026.11.30")
- 목록 → 상세 → "목록으로": 목록은 상세 링크 뒤에, 상세는 복귀 링크 뒤에 `pickQuery(searchParams, ["status", "page", …])`를 붙여 들어온 필터로 돌아간다(회원·질문). 검색어(`q`)는 이름이라 상세 주소에 싣지 않는다. 상단 경로(`AdminHeader`)의 목록 링크에도 같은 필터가 붙는다

## 대시보드 (/admin)
- 위: 할 일 칸 4개(연락할 상담·승인 대기·답변 대기 질문·이번 주 문의). 누르면 해당 목록(필터가 걸린 주소)으로. "이번 주 문의"는 `/admin/consultations?tab=all&week=1`(이번 주 접수 전체, 종료 포함 — 카드 숫자와 같은 조건)
- 아래: 연락할 상담·답변 대기 질문·승인 대기 회원 각 5건. 상담 행은 `/admin/consultations?id=`로 그 문의를 바로 연다. 질문·회원 행은 `?status=pending`을 실어 상세에서 대기 목록으로 돌아간다
- 데이터는 도메인 서비스(`getConsultationDashboardSummary`·`getConsultationList`·`getQuestionList`·`getStudentsByStatus`)로만 조회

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
- 팝업은 로그인하지 않은 방문자에게도 보인다 → 전체 공개로 발행된 공지만 팝업에 연결한다(작성 화면은 전체 공개일 때만 체크 가능, `popup/service`가 저장 때 다시 검사). 공지를 회원 공개로 바꾸거나 발행 취소·삭제하면 연결 팝업이 꺼진다 — 공지 수정·삭제는 `notice/service`(`updateNotice`·`deleteNotice`·`updateNoticesVisibility`)를 거쳐야 이 처리가 돈다

### 상담 (/admin/consultations)
- 탭: 할 일(종료 전이면서 다음 조치일이 오늘 이전이거나 없는 건 — 조치일을 넣거나 종료해야 빠진다) · 진행 중 · 종료 · 전체. 행을 누르면 오른쪽 상세 패널(`src/components/admin/consultations/`). 경과일은 마지막 실제 연락(`last_contact_at`, 없으면 문의일) 기준, 7일 이상 강조
- 상세 패널: 기본정보·분류는 바꾸는 즉시 저장, "기록 + 다음 조치일"은 한 번에 저장(RPC), 종료는 결과 하나(등록/미등록+사유/연락 두절)
- 조교(`canAccessAdmin=false`)는 조회·문의 추가·기록·조치일 변경만. consultations UPDATE는 RLS가 막으므로 조교가 쓰는 변경은 RPC(`add_consultation_log`, `set_consultation_next_action`)로만 만든다
- 상세 패널 순서: 이전 이력·재원 여부 → 문의 내용 → 상담 기록(주 작업) → 기본정보·분류 → 종료. 기본정보는 바꾸면 바로 저장(텍스트는 blur). 주 연락처 정정은 `consultationDetailsSchema.phone`(원장만, 감사 로그에는 바뀐 칸 이름만 남기고 번호는 남기지 않는다)
- 패널은 `key={selected.id}`로 문의마다 새로 만든다. 저장 콜백(`onChanged`·`onDeleted`)은 페이지에서 선택 id가 같을 때만 반영한다 — 응답이 늦게 와도 그 사이 연 다른 문의를 덮어쓰지 않게 하기 위함
- 검색어가 있으면 "전체" 탭으로 옮겨 찾고, 지우면 보던 탭으로 돌아간다
- 목록 행: 이름 옆 상태 배지는 늘 표시(신규·연락함·종료 결과 — 연락함을 생략했더니 상태가 없는 것처럼 보여 2026-12-03 되돌림), 둘째 줄에 학년·전화번호. 프로그램·유입은 값이 있을 때만, 다음 조치는 날짜가 있거나 첫 연락 전일 때만 표시
- 주소에 탭·이번 주 필터·열린 문의를 남긴다(`?tab=&week=1&id=`, `history.replaceState`) — 새로고침·`?id=` 진입 모두 그 문의가 열린다. 검색어(이름·전화번호)와 쪽 번호는 주소에 넣지 않는다
- `week=1`: 이번 주(월요일부터) 접수만. 목록 위 칩으로 표시하고 ×로 해제(켜는 곳은 대시보드 카드뿐)
- 저장하지 않은 상담 기록(내용 칸)이 있으면 닫기·다른 문의 열기 전에 확인 창(`leaveGuard`). 바로 저장되는 기본정보는 대상이 아니다. 초안을 브라우저 저장소에 두지 않는다. 새로고침·탭 닫기는 `beforeunload`로 브라우저 확인을 띄운다(사이드바 등 화면 안 이동은 막지 못한다)
- 선택을 바꾸거나 닫을 때는 `select()`로 `openSeq`를 올린다 — 그 전에 시작한 문의 조회(이전 이력·`?id=`)의 늦은 응답이 닫은 상세를 다시 여는 것을 막는다. `select()`는 불러오던 `?id=`(`pendingId`)도 버린다. 조회 응답이 상세를 바꿀 때도 `leaveGuard`를 거친다(기다리는 동안 적은 기록 보호)
- xl 미만에서 상세를 열면 목록·탭·검색·문의 추가를 숨기고 "○○ 목록으로" 버튼을 보인다
- 휴대폰 폭에서는 목록의 프로그램·마지막 기록 칸을 숨긴다(`hidden sm:table-cell`). 표를 감싼 grid에는 `grid-cols-1`이 있어야 표가 화면 밖으로 늘어나지 않는다
- 쓰기 흐름 검증은 `e2e/tests/admin/consultation-flow.spec.ts`(`E2E_WRITE=1`). 로컬 `.env.local`이 운영 DB를 가리키는 동안에는 운영이 아닌 DB에 연결한 서버(환경변수를 덮어써 띄운 dev 서버)에서만 돌린다

### 학습 리포트 (/admin/reports, 회원 상세)
- `/admin/reports` 맨 위는 월별 출결 학생 수 막대 그래프(탭과 상관없이 늘 보임). 첫 달~마지막 달 사이 빠진 달은 빈칸으로 둔다. 기간은 기본 최근 12개월, 12개월이 넘거나 두 해 이상이면 [최근 12개월·연도별·전체] 버튼(연도는 데이터가 있는 해만, 기억하지 않음). 넘치면 가로 스크롤로 최근 달부터
- `/admin/reports`는 탭 4개(`?tab=upload|checkout|link|send`, 기본 upload): 1 업로드 → 2 퇴실 보정 → 3 계정 연결 → 4 알림톡 발송. 번호는 월간 작업 순서. 탭 옆 숫자는 최근 달 확인 안 한 퇴실 미체크·연결 안 된 계정. 탭 내용은 모두 그려 두고 `hidden`으로만 바꾼다(탭을 오가도 업로드 미리보기·발송 진행이 유지). 탭 이름과 같은 제목(h2)은 본문에 다시 쓰지 않는다. 발송 탭은 그 달 확인 안 한 퇴실 미체크가 있으면 알리기만 한다(막지 않음)
- 보유 기간 정리: 마지막 출결 후 1년 지난 학생이 있을 때만 업로드 탭 아래 한 줄 안내 + "정리하기"(평소엔 안 보임). 삭제는 `/api/admin/report-purge`(서버가 기간 재계산). 명부의 생년월일·주소는 저장하지 않는다
- 알림톡 발송 탭: 고른 달 학생만(그 달 출결 있음). 제목 "N월 발송 대상 N명", 건수는 받는 번호 수라 보호자·학생으로 나눠 쓴다. 월 선택은 최근 두 달만 기본, 그 이전은 "이전 달 보기"
- 다른 화면에서 들어오는 링크: 리포트 보여 주는 화면 "보정하러 가기" → `?tab=checkout&month=YYYY-MM`(보던 달), 회원 상세 "계정 연결" → `?tab=link`
- 보정 탭의 월은 페이지가 들고 있다: 발송 탭 "보정하러 가기"는 발송 월 그대로 보정 탭을 열고, 보정 탭 위에 "N월 발송으로 돌아가기"를 보인다(발송 탭의 월은 `hidden` 전환이라 유지). 학생은 주소로 넘기지 않는다(명부 키에 이름이 들어 있음). 보정 월은 주소에도 남긴다(`?tab=checkout&month=YYYY-MM`, 전체 월은 `month=all`) — 새로고침해도 같은 달
- 발송 기록 조회(`ReportSendCard.load`)는 마지막 요청만 반영한다(`loadSeq`) — 월을 빨리 바꾸면 느린 이전 달 응답이 지금 달의 건수를 덮었다. 발송·링크 폐기처럼 오래 걸리는 작업 뒤의 재조회는 `load`를 직접 부르지 않고 `latestLoad.current()`로 지금 고른 달을 읽는다(작업을 시작한 달의 `load`를 부르면 그것이 마지막 요청이 되어 다른 달 화면을 덮는다)
- 계정 연결은 원장이 주 1회~월 1회 몰아서 한다: 활성 재원생 계정마다 번호 일치 후보는 미리 체크, 이름만 일치는 직접 고르기, 후보가 없으면 명부에서 찾기 → 확인 창(계정 | 명부 두 열 대조) → 확정. 같은 명부 학생을 두 줄에서 고르면 막는다. 해제도 확인 창
- 회원 상세의 학습 리포트는 한 줄 요약(최근 달 순공부·지난달 대비·출석)과 "상담 화면 열기"만. 리포트 전체는 붙이지 않는다
- 상담 화면 `/admin/members/[id]/report`: 원장이 PC 화면을 학생에게 보여 주는 용도. 어드민 레이아웃 위에 `fixed inset-0 z-[55]`로 덮어 사이드바·상단 바·관리 버튼을 가린다
- 리포트 화면(`ReportView`)은 학생·학부모·상담 공용: 요약 → 반 비교 → 달력 → 자세히. 시간은 "3시간 18분"만(영문 약어 금지), 줄어든 수치는 빨간색이 아니라 회색(원장 결정), 달력 칸은 색과 글자(공부한 날·확인 필요·결석·휴무)를 함께

## 데이터 조회 패턴
- 목록 페이지: `createBrowserClient()`로 클라이언트 사이드 조회
- 초기 로드가 중요한 페이지: `createClient()` (lib/supabase/server.ts, 서버 사이드)
- 계정 생성·권한 변경 등 관리 작업: `createAdminClient()`
