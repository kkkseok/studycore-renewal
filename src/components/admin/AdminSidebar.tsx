"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Bell,
  MessageSquare,
  Settings,
  BookOpen,
  LogOut,
  Phone,
  Layers,
  GraduationCap,
  FileText,
  Menu,
  X,
  Image as ImageIcon,
  Megaphone,
  BarChart3,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/useUserStore";
import { createBrowserClient } from "@/lib/supabase/client";
import { signOut } from "@/domains/user/service";
import { useUnansweredCount } from "@/hooks/useUnansweredCount";
import { useConsultationTodoCount } from "@/hooks/useConsultationTodoCount";
import { isAssistant } from "@/lib/constants";
import type { LucideIcon } from "lucide-react";

/** 메뉴 옆 건수 배지의 출처 */
type BadgeSource = "consultationTodo" | "unansweredQuestions";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  assistantVisible?: boolean;
  /** 조교에게만 보이는 항목 (어드민 화면 대신 쓰는 링크) */
  assistantOnly?: boolean;
  badge?: BadgeSource;
}

interface NavGroup {
  title?: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    items: [{ label: "대시보드", href: "/admin", icon: LayoutDashboard }],
  },
  {
    title: "모집",
    items: [
      {
        label: "상담",
        href: "/admin/consultations",
        icon: Phone,
        assistantVisible: true,
        badge: "consultationTodo",
      },
      { label: "랜딩페이지", href: "/admin/landings", icon: Megaphone },
    ],
  },
  {
    title: "재원생",
    items: [
      { label: "회원", href: "/admin/members", icon: Users },
      {
        label: "질문",
        href: "/admin/questions",
        icon: MessageSquare,
        badge: "unansweredQuestions",
      },
      // 조교는 어드민 질문 화면 대신 질문방에서 답변한다
      {
        label: "질문",
        href: "/questions",
        icon: MessageSquare,
        assistantVisible: true,
        assistantOnly: true,
      },
      { label: "공지", href: "/admin/notices", icon: Bell },
      { label: "학습 리포트", href: "/admin/reports", icon: BarChart3 },
    ],
  },
  {
    title: "홈페이지",
    items: [
      { label: "프로그램", href: "/admin/programs", icon: GraduationCap },
      { label: "공간", href: "/admin/spaces", icon: ImageIcon },
      { label: "팝업", href: "/admin/popups", icon: Layers },
      { label: "블로그", href: "/admin/blog", icon: FileText },
    ],
  },
  {
    title: "설정",
    items: [
      { label: "매뉴얼", href: "/admin/guide", icon: BookOpen, assistantVisible: true },
      { label: "설정", href: "/admin/settings", icon: Settings },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "원장",
  assistant: "조교",
};

export function AdminSidebar() {
  const pathname = usePathname();
  const { profile, logout } = useUserStore();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const unansweredCount = useUnansweredCount();
  const todoCount = useConsultationTodoCount();

  const role = profile?.role;
  const isAssistantRole = isAssistant(role);

  const badgeCounts: Record<BadgeSource, number> = {
    consultationTodo: todoCount,
    unansweredQuestions: unansweredCount,
  };

  // pathname 변경 시 모바일 메뉴 닫기
  useEffect(() => {
    setIsMobileOpen(false); // eslint-disable-line react-hooks/set-state-in-effect -- 라우트 변경 시 메뉴 닫기
  }, [pathname]);

  // 모바일 사이드바 열릴 때 body scroll lock
  useEffect(() => {
    document.body.style.overflow = isMobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileOpen]);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    const supabase = createBrowserClient();
    await signOut(supabase);
    logout();
    window.location.href = "/";
  };

  const isActive = (href: string) => {
    if (href === "/admin") return pathname === "/admin";
    return pathname.startsWith(href);
  };

  // 역할별 필터링된 그룹 생성
  const filteredGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (isAssistantRole) return item.assistantVisible === true;
        return !item.assistantOnly;
      }),
    }))
    .filter((group) => group.items.length > 0);

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* 로고 (헤더와 같은 높이) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-rule px-4">
        {/* 조교는 /admin(대시보드)에 들어갈 수 없어 공개 홈으로 튕긴다 → 로그인 뒤 가는 상담 화면으로 */}
        <Link
          href={isAssistantRole ? "/admin/consultations" : "/admin"}
          className="flex items-baseline gap-1.5 cursor-pointer"
        >
          <span className="text-subhead font-bold tracking-heading text-navy">STUDYCORE</span>
          <span className="text-caption text-muted">관리</span>
        </Link>
        <button
          type="button"
          onClick={() => setIsMobileOpen(false)}
          className="lg:hidden p-1 text-muted hover:text-ink transition-colors duration-200 cursor-pointer"
          aria-label="메뉴 닫기"
        >
          <X size={18} />
        </button>
      </div>

      {/* 네비게이션 */}
      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="관리 메뉴">
        {filteredGroups.map((group, groupIdx) => (
          <div key={group.title || groupIdx} className={cn(groupIdx > 0 && "mt-4")}>
            {group.title && (
              <p className="mb-1 px-2.5 text-label font-medium text-muted">{group.title}</p>
            )}

            <div className="space-y-px">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                const count = item.badge ? badgeCounts[item.badge] : 0;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    // 문자열 결합: cn()은 text-body(크기)와 text-white(색)를 같은 묶음으로 보고 하나를 지운다
                    className={`flex items-center gap-2.5 px-2.5 py-2 text-body transition-colors duration-200 cursor-pointer ${
                      active ? "bg-navy font-medium text-white" : "text-ink hover:bg-stone"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="flex-1">{item.label}</span>
                    {count > 0 && (
                      <span
                        className={`min-w-5 px-1.5 text-center text-caption font-medium tabular-nums ${
                          active ? "bg-white text-navy" : "bg-teal text-white"
                        }`}
                        aria-label={`${count}건`}
                      >
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* 사용자 정보 + 로그아웃 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-rule px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-body font-medium text-ink">{profile?.name || "관리자"}</p>
          <p className="text-caption text-muted">{ROLE_LABELS[role ?? ""] ?? role}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          // 사이드바 폭(208px)에서 이름이 잘리지 않도록 아이콘만 둔다
          aria-label={isLoggingOut ? "로그아웃 중" : "로그아웃"}
          title="로그아웃"
          className="shrink-0 p-2 text-muted transition-colors duration-200 hover:bg-stone hover:text-ink disabled:opacity-50 cursor-pointer"
        >
          <LogOut className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* 모바일 햄버거 버튼 (헤더 왼쪽 자리) */}
      {!isMobileOpen && (
        <button
          type="button"
          onClick={() => setIsMobileOpen(true)}
          className="fixed left-2 top-1.5 z-40 p-2 text-ink hover:bg-stone transition-colors duration-200 cursor-pointer lg:hidden"
          aria-label="메뉴 열기"
        >
          <Menu size={20} />
        </button>
      )}

      {/* 모바일 오버레이 */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-[45] bg-ink/30 lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* 사이드바 — 데스크탑: 항상 표시, 모바일: 오버레이 */}
      <aside
        className={cn(
          "fixed left-0 top-0 z-50 h-screen w-52 border-r border-rule bg-white transition-[transform,visibility] duration-200",
          // invisible: 휴대폰에서 닫힌 메뉴에 키보드 포커스가 들어가지 않게 (화면 밖으로 밀기만 하면 Tab이 닿는다)
          isMobileOpen ? "translate-x-0" : "-translate-x-full invisible lg:visible lg:translate-x-0"
        )}
      >
        {sidebarContent}
      </aside>
    </>
  );
}
