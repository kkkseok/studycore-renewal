/**
 * 서버 전용 Supabase 클라이언트
 *
 * ⚠️ 사용처: Server Component, Route Handler, Server Action, middleware
 * ⚠️ 금지: Client Component에서 사용 금지
 */

import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server Component에서 호출 시 무시
            // middleware나 Server Action에서는 정상 동작
          }
        },
      },
    }
  );
}

/**
 * Admin 클라이언트 (Service Role)
 *
 * ⚠️ 사용처: 서버 전용 (Route Handler, Server Action)
 * ⚠️ 위험: RLS를 우회하므로 신중하게 사용
 * ⚠️ 절대 금지: 클라이언트에 노출 금지
 */
export async function createAdminClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server Component에서 호출 시 무시
          }
        },
      },
    }
  );
}

/**
 * 쿠키를 쓰지 않는 Service Role 클라이언트
 *
 * createAdminClient()는 요청 쿠키를 읽으므로, 로그인한 사람이 부르면 그 사람의 세션 토큰이
 * service_role 키 대신 요청에 실린다(그 사람 권한으로 RLS가 적용됨). 로그인 여부와 상관없이
 * 항상 service_role로 읽고 써야 하는 곳(리포트 개인 링크 열람·월간 발송)은 이 클라이언트를 쓴다.
 * ⚠️ 서버 전용. 클라이언트 노출 금지
 */
export function createServiceRoleClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
