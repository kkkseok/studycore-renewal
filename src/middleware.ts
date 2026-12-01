import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import {
  PROTECTED_ROUTES,
  ADMIN_ROUTES,
  ASSISTANT_ROUTES,
  ROUTES,
  USER_STATUS,
  hasAdminAccess,
  isStaffRole,
  isStudent,
} from "@/lib/constants";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 세션 업데이트 및 유저 정보 가져오기
  const { supabaseResponse, user, supabase } = await updateSession(request);

  // 도시락 기능은 사용하지 않는다: 메뉴에서 숨기고 주소 접근도 막는다 (코드·테이블은 보존)
  if (pathname === "/meal" || pathname.startsWith("/meal/")) {
    const url = request.nextUrl.clone();
    url.pathname = ROUTES.HOME;
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (pathname === "/admin/meal" || pathname.startsWith("/admin/meal/")) {
    const url = request.nextUrl.clone();
    url.pathname = ROUTES.ADMIN;
    url.search = "";
    return NextResponse.redirect(url);
  }

  // 공개 라우트는 통과
  const isProtectedRoute = PROTECTED_ROUTES.some((route) =>
    pathname.startsWith(route)
  );
  const isAdminRoute = ADMIN_ROUTES.some((route) => pathname.startsWith(route));
  const isAssistantRoute = ASSISTANT_ROUTES.some((route) =>
    pathname.startsWith(route)
  );

  // 상태 안내 페이지 접근 제어 (서버 판정)
  const isStatusPage =
    pathname === "/pending-approval" || pathname === "/account-inactive";

  if (isStatusPage) {
    if (!user) {
      const url = request.nextUrl.clone();
      url.pathname = ROUTES.LOGIN;
      return NextResponse.redirect(url);
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("status")
      .eq("id", user.id)
      .maybeSingle();

    // 상태 불일치 시 홈으로 리다이렉트
    if (pathname === "/pending-approval" && profile?.status !== "pending") {
      const url = request.nextUrl.clone();
      url.pathname = ROUTES.HOME;
      return NextResponse.redirect(url);
    }
    if (pathname === "/account-inactive" && profile?.status !== "inactive") {
      const url = request.nextUrl.clone();
      url.pathname = ROUTES.HOME;
      return NextResponse.redirect(url);
    }

    // 상태 일치 — 페이지 표시 허용
    return supabaseResponse;
  }

  // 보호된 라우트 접근 시 로그인 확인
  if (isProtectedRoute || isAdminRoute) {
    if (!user) {
      // 돌아갈 주소에 쿼리까지 담는다(예: /admin/reports?tab=send). 원래 쿼리는 로그인 주소에 남기지 않는다.
      // 로그인 화면·OAuth 콜백이 sanitizeRedirectPath로 같은 출처 경로만 허용한다
      const url = request.nextUrl.clone();
      url.pathname = ROUTES.LOGIN;
      url.search = "";
      url.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(url);
    }

    // 유저 프로필 조회 (역할, 상태, 연락처)
    // must_change_password는 따로 조회한다: 한 select에 넣으면 그 컬럼이 없는 DB에서
    // 조회 전체가 실패해 아래 역할·상태 검사가 통째로 건너뛰어진다 (2026-11-30 운영에서 확인).
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role, status, phone")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile) {
      if (profileError) {
        console.error("[middleware] 프로필 조회 실패:", profileError.message);
      }
      // 역할을 확인할 수 없으면 어드민은 열지 않는다 (fail closed)
      if (isAdminRoute) {
        const url = request.nextUrl.clone();
        url.pathname = ROUTES.HOME;
        url.search = "";
        return NextResponse.redirect(url);
      }
      // 그 외 보호 라우트는 클라이언트에서 처리하도록 통과 (데이터는 RLS가 보호)
      return supabaseResponse;
    }

    // 스태프만 강제 변경 플래그 조회. 실패하면 강제 변경 없이 진행하고 로그만 남긴다.
    let mustChangePassword = false;
    if (isStaffRole(profile.role)) {
      const { data: flagRow, error: flagError } = await supabase
        .from("profiles")
        .select("must_change_password")
        .eq("id", user.id)
        .maybeSingle();
      if (flagError) {
        console.error(
          "[middleware] must_change_password 조회 실패:",
          flagError.message
        );
      } else {
        mustChangePassword = flagRow?.must_change_password === true;
      }
    }

    // 비활성화된 스태프, 그리고 스태프도 재원생도 아닌 역할(폐지된 mentor 등)은
    // 보호 라우트·어드민 전체 차단 (재원생의 inactive 처리는 아래에서)
    const isRetiredRole = !isStaffRole(profile.role) && !isStudent(profile.role);
    if (
      (isStaffRole(profile.role) || isRetiredRole) &&
      (profile.status === USER_STATUS.INACTIVE || isRetiredRole)
    ) {
      const url = request.nextUrl.clone();
      // 안내 페이지는 실제 status가 inactive일 때만 보이므로, 활성 상태로 남은 폐지 역할은 홈으로
      url.pathname =
        profile.status === USER_STATUS.INACTIVE ? "/account-inactive" : ROUTES.HOME;
      url.search = "";
      return NextResponse.redirect(url);
    }

    // 스태프 비밀번호 강제 변경: /my?force_password_change=1 외 보호 라우트 차단
    if (
      isStaffRole(profile.role) &&
      mustChangePassword
    ) {
      const isAllowedForcedPath =
        pathname === "/my" &&
        request.nextUrl.searchParams.get("force_password_change") === "1";
      if (!isAllowedForcedPath) {
        const url = request.nextUrl.clone();
        url.pathname = "/my";
        url.search = "?force_password_change=1";
        return NextResponse.redirect(url);
      }
    }

    // 어드민 라우트 접근 시 admin 역할 확인
    if (isAdminRoute && !isAssistantRoute) {
      if (!hasAdminAccess(profile.role)) {
        const url = request.nextUrl.clone();
        url.pathname = ROUTES.HOME;
        return NextResponse.redirect(url);
      }
    }

    // 조교 허용 라우트(ASSISTANT_ROUTES) 접근 시 스태프(admin·assistant) 확인
    if (isAssistantRoute) {
      if (!isStaffRole(profile.role)) {
        const url = request.nextUrl.clone();
        url.pathname = ROUTES.HOME;
        return NextResponse.redirect(url);
      }
    }

    // 재원생 전용 라우트: staff가 직접 접근 시 차단
    const studentOnlyRoutes = ["/meal", "/reviews/write", "/questions/new"];
    if (studentOnlyRoutes.some((r) => pathname.startsWith(r)) && isStaffRole(profile.role)) {
      const url = request.nextUrl.clone();
      url.pathname = hasAdminAccess(profile.role) ? ROUTES.ADMIN : ROUTES.HOME;
      return NextResponse.redirect(url);
    }

    // 스태프 전용 라우트: 학생 접근 시 차단
    if (pathname.startsWith("/guide") && isStudent(profile.role)) {
      const url = request.nextUrl.clone();
      url.pathname = ROUTES.HOME;
      return NextResponse.redirect(url);
    }

    // 재원생 기능 페이지 접근 시 상태 확인
    if (isProtectedRoute && isStudent(profile.role)) {
      if (profile.status === USER_STATUS.PENDING) {
        const url = request.nextUrl.clone();
        url.pathname = "/pending-approval";
        return NextResponse.redirect(url);
      }
      if (profile.status === USER_STATUS.INACTIVE) {
        const url = request.nextUrl.clone();
        url.pathname = "/account-inactive";
        return NextResponse.redirect(url);
      }
      // 필수 정보 미입력 시 마이페이지로 (마이페이지 자체는 허용)
      if (!profile.phone && pathname !== "/my") {
        const url = request.nextUrl.clone();
        url.pathname = "/my";
        return NextResponse.redirect(url);
      }
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    /*
     * 아래 경로를 제외한 모든 요청에 middleware 적용:
     * - _next/static (정적 파일)
     * - _next/image (이미지 최적화)
     * - favicon.ico (파비콘)
     * - public 폴더 파일
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
