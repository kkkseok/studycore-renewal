# Phase 14 — Tasks

👤 = 사용자가 직접 하는 일. B 이후는 Supabase 본 전환(Phase 13) 완료 뒤 시작.

## A. 선행 (전환과 무관)

- [x] 도시락 숨김: 사이드바 제거, middleware가 `/meal`·`/admin/meal` 리다이렉트 — 2026-11-30 `d8734ef`. 빌드본에서 307 확인(`/meal`→`/`, `/admin/meal`→`/admin`)
- [x] 비활성 스태프 차단: 로그인 API 403, middleware `/account-inactive` — 2026-11-30 `d8734ef`. 타입·린트·빌드 통과, **실제 비활성 계정으로는 미검증**
- [x] 운영 배포 확인 — 2026-11-30 `https://studycore.kr/meal` 307→`/`, `/admin/meal` 307→`/admin`
- [ ] 👤 멘토 계정 2개: 어드민 회원 관리에서 비활성으로 변경 + 비밀번호 변경
- [ ] 비활성화한 계정으로 로그인 시도 → 403 확인 (위 미검증 항목 해소)
- [ ] 질문 등록 알림이 원장에게만 가는지 확인 (`notification_logs`, 멘토 비활성 후 첫 질문)

## B. 스키마 (전환 후)

- [ ] 구현 직전 실제 스키마·RLS 정책 목록을 DB에서 뽑아 plan과 대조
- [ ] `compliance-checker`로 수집 항목·보관 기간(종료 후 1년)·재연락 동의 점검
- [ ] 마이그레이션 059: `consultations` 컬럼 추가, `name` NULL 허용, CHECK 제약
- [ ] 마이그레이션 060: `consultation_logs` + RLS
- [ ] 마이그레이션 061: 조교의 상담 조회·접수 RLS
- [ ] 기존 44건 보정 SQL (`inquired_at`, `intake_channel='web'`, `outcome`·`closed_at`, `notes` → 기록 1건). 보정 전후 행 수·`is_target`·`enrolled` 집계 동일 확인
- [ ] `src/domains/consultation` model·repository·service 확장, 동기화 규칙은 service 한 곳에
- [ ] 광고 루틴 2개의 SQL이 그대로 동작하는지 확인

## C. 상담 화면

- [ ] 탭(할 일·진행 중·종료·전체), 목록 컬럼, 검색
- [ ] 상세 패널: 기본정보, 타임라인, "기록 + 다음 조치일" 저장, 종료
- [ ] 문의 추가: 경로 선택, 후보 제시(이름·번호), 연결 선택
- [ ] 감사 로그: 종료·대상 판정·연결·삭제
- [ ] `brand-design-system` 기준 디자인 검토, UI 확인 체크리스트 제시
- [ ] E2E: 접수 → 기록 → 종료

## D. 권한

- [ ] 스태프 생성·역할 표시에서 멘토 제거, 질문 알림 수신자 admin만
- [ ] 조교: 질문 답변 허용(화면·RLS), 상담 조회·접수. 조교 답변 17건이 어떻게 가능했는지 원인 확인
- [ ] middleware·`constants.ts`·사이드바의 조교 허용 범위 갱신, `src/app/admin/CLAUDE.md`·프로젝트 `CLAUDE.md` 권한 표 갱신
- [ ] 코드의 `mentor` 분기 제거, E2E 멘토 계정·storageState 제거
- [ ] RLS `role IN ('admin','mentor')` 정리 마이그레이션

## E. 메뉴

- [ ] 사이드바 묶음·이름 변경(plan 4번), 대시보드 카드 연결
- [ ] 조교 첫 화면을 상담 "할 일"로

## F. 2차 (한 시즌 사용 후)

- [ ] 통계 화면, 재연락 명단 내보내기
- [ ] 기한 지난 개인정보 정리 실행 화면
- [ ] 회원 상세에 등록 전 문의 + 재원생 상담 기록 통합 표시
- [ ] 입력 부담 점검: 실제 채워진 칸 비율을 보고 안 쓰는 칸 제거

## 실행 기록

| 날짜 | 내용 |
|------|------|
| 2026-11-30 | 엑셀 v7 검토, codex 독립 검토, 사용자 인터뷰 3회 → 결정 확정. A의 코드 2건 구현·푸시(`d8734ef`). 문서 3종 작성 |
