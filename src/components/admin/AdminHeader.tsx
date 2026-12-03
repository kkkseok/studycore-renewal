"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Globe } from "lucide-react";
import { pickQuery } from "@/components/admin/AdminList";

interface Crumb {
  label: string;
  href: string;
}

/** /admin/{section} 목록 화면 제목 */
const SECTION_TITLES: Record<string, string> = {
  consultations: "상담 관리",
  landings: "랜딩페이지 관리",
  members: "회원 관리",
  questions: "질문 관리",
  notices: "공지 관리",
  programs: "프로그램 관리",
  spaces: "공간 관리",
  popups: "팝업 관리",
  blog: "블로그 관리",
  guide: "매뉴얼 관리",
  settings: "설정",
  kakao: "알림톡 발송",
  meal: "도시락 관리",
  reports: "학습 리포트",
};

/** /admin/{section}/new */
const NEW_TITLES: Record<string, string> = {
  landings: "랜딩페이지 등록",
  members: "스태프 계정 생성",
  notices: "공지 작성",
  programs: "프로그램 등록",
  spaces: "공간 등록",
  popups: "팝업 생성",
  blog: "새 포스트",
  guide: "섹션 추가",
};

/** /admin/{section}/{id} */
const DETAIL_TITLES: Record<string, string> = {
  members: "회원 상세",
  questions: "질문 상세",
};

/** /admin/{section}/{id}/edit */
const EDIT_TITLES: Record<string, string> = {
  landings: "랜딩페이지 수정",
  notices: "공지 수정",
  programs: "프로그램 수정",
  spaces: "공간 수정",
  popups: "팝업 수정",
  blog: "포스트 수정",
  guide: "섹션 수정",
};

/** 하위 화면 고정 이름 */
const SUBPAGE_TITLES: Record<string, string> = {
  "kakao/history": "발송 이력",
};

/**
 * 경로 → 상위 화면부터 현재 화면까지의 이름.
 * 마지막 항목이 현재 화면 제목이 된다
 */
export function getAdminCrumbs(pathname: string): Crumb[] {
  // ["admin", section, ...rest]
  const [, section, ...rest] = pathname.split("/").filter(Boolean);
  if (!section) return [{ label: "대시보드", href: "/admin" }];

  const base = `/admin/${section}`;
  const crumbs: Crumb[] = [{ label: SECTION_TITLES[section] ?? "관리", href: base }];
  if (rest.length === 0) return crumbs;

  const [first, second] = rest;
  const fixed = SUBPAGE_TITLES[`${section}/${first}`];
  if (fixed) {
    crumbs.push({ label: fixed, href: `${base}/${first}` });
  } else if (first === "new") {
    crumbs.push({ label: NEW_TITLES[section] ?? "새로 만들기", href: `${base}/new` });
  } else if (second === "edit") {
    crumbs.push({ label: EDIT_TITLES[section] ?? "수정", href: `${base}/${first}/edit` });
  } else {
    crumbs.push({ label: DETAIL_TITLES[section] ?? "상세", href: `${base}/${first}` });
    if (second === "consult") {
      crumbs.push({ label: "상담 기록", href: `${base}/${first}/consult` });
    } else if (second === "report") {
      crumbs.push({ label: "상담 화면", href: `${base}/${first}/report` });
    }
  }
  return crumbs;
}

/**
 * 어드민 상단 바: 상위 화면 경로 + 현재 화면 제목(h1)을 한 줄에 둔다.
 * 사이드바가 현재 메뉴를, 이 줄이 현재 화면을 알려 주므로 본문에는 제목을 다시 쓰지 않는다
 */
export function AdminHeader() {
  const pathname = usePathname();
  const crumbs = getAdminCrumbs(pathname);
  const current = crumbs[crumbs.length - 1];
  const parents = crumbs.slice(0, -1);
  // 목록에서 실려 온 필터(상태·쪽)는 맨 앞 목록 링크에도 붙인다 — 본문 "목록으로"와 같은 곳으로 돌아가게
  const listQuery = pickQuery(useSearchParams(), ["status", "role", "page"]);

  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-white">
      <div className="flex h-12 items-center justify-between gap-4 pl-14 pr-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-1.5">
          {parents.map((crumb, i) => (
            <span key={crumb.href} className="hidden items-center gap-1.5 sm:flex">
              <Link
                href={i === 0 ? `${crumb.href}${listQuery}` : crumb.href}
                className="whitespace-nowrap text-body text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
              >
                {crumb.label}
              </Link>
              <span className="text-body text-rule" aria-hidden>
                /
              </span>
            </span>
          ))}
          <h1 className="truncate text-subhead font-bold text-ink">{current.label}</h1>
        </div>

        <Link
          href="/"
          className="flex shrink-0 items-center gap-1 text-secondary text-muted whitespace-nowrap hover:text-teal transition-colors duration-200 cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5" aria-hidden />
          홈페이지
        </Link>
      </div>
    </header>
  );
}
