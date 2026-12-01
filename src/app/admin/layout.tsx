"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { AdminErrorBoundary } from "@/components/common/ErrorBoundary";
import { useUserStore } from "@/stores/useUserStore";
import { usePathname } from "next/navigation";
import { ASSISTANT_ROUTES } from "@/lib/constants";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, canAccessAdmin, isStaff, isLoading } = useUserStore();

  // 조교 허용 라우트(매뉴얼·상담)는 스태프 전체, 그 외는 어드민 권한
  const isAssistantRoute = ASSISTANT_ROUTES.some((route) =>
    pathname.startsWith(route)
  );
  const hasAccess = isAssistantRoute ? isStaff : canAccessAdmin;

  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }

    if (!hasAccess) {
      router.replace("/");
      return;
    }
  }, [isAuthenticated, hasAccess, isLoading, router]);

  if (isLoading || !isAuthenticated || !hasAccess) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="mb-4 h-8 w-8 animate-spin border-2 border-navy border-t-transparent mx-auto" />
          <p className="text-muted">권한을 확인하는 중...</p>
        </div>
      </div>
    );
  }

  return (
    // admin-ui: 어드민 전용 가독성 보정(보조 글씨 12px·회색 대비) 범위 — globals.css 끝
    <div className="admin-ui min-h-screen bg-stone">
      <AdminSidebar />
      <div className="lg:pl-52">
        <AdminHeader />
        <main className="p-4 lg:px-6 lg:py-5">
          <AdminErrorBoundary>{children}</AdminErrorBoundary>
        </main>
      </div>
    </div>
  );
}
