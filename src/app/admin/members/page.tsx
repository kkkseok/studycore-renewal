"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Skeleton } from "@/components/common";
import { Button } from "@/components/common/Button";
import { Pagination } from "@/components/common/Pagination";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { RoleBadge } from "@/components/admin/RoleBadge";
import {
  AdminSearchInput,
  AdminSelect,
  AdminToolbar,
  ToolbarCount,
  listStyles,
  pickQuery,
  rowLinkProps,
} from "@/components/admin/AdminList";
import { createBrowserClient } from "@/lib/supabase/client";
import { formatDateShort } from "@/lib/utils";
import { formatPhoneDisplay } from "@/hooks/usePhoneFormat";
import type { Profile, UserRoleType, UserStatusType } from "@/domains/user/model";

type FilterRole = UserRoleType | "all";
type FilterStatus = UserStatusType | "all";

const PAGE_SIZE = 20;

const ROLE_OPTIONS: { value: FilterRole; label: string }[] = [
  { value: "all", label: "모든 역할" },
  { value: "student", label: "재원생" },
  { value: "assistant", label: "조교" },
  { value: "admin", label: "관리자" },
];

const STATUS_OPTIONS: { value: FilterStatus; label: string }[] = [
  { value: "all", label: "모든 상태" },
  { value: "pending", label: "승인 대기" },
  { value: "active", label: "활성" },
  { value: "inactive", label: "비활성" },
];

function isFilterRole(v: string | null): v is FilterRole {
  // mentor(폐지된 역할)는 필터에 없다. "모든 역할"에서 비활성 계정으로 보인다
  return v === "all" || v === "student" || v === "assistant" || v === "admin";
}

function isFilterStatus(v: string | null): v is FilterStatus {
  return v === "all" || v === "pending" || v === "active" || v === "inactive";
}

/** 상세에 다녀와도 유지할 목록 상태. 검색어(q)는 이름이라 상세 주소에 싣지 않는다 */
const LIST_STATE_KEYS = ["status", "role", "page"];

function AdminMembersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [supabase] = useState(() => createBrowserClient());

  const roleParam = searchParams.get("role");
  const statusParam = searchParams.get("status");
  const role: FilterRole = isFilterRole(roleParam) ? roleParam : "all";
  const status: FilterStatus = isFilterStatus(statusParam) ? statusParam : "all";
  const q = searchParams.get("q") || "";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [searchInput, setSearchInput] = useState(q);
  const [members, setMembers] = useState<Profile[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);

  const updateQuery = (params: Record<string, string | undefined>) => {
    const sp = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === "") sp.delete(key);
      else sp.set(key, value);
    }
    const qs = sp.toString();
    router.push(qs ? `/admin/members?${qs}` : "/admin/members");
  };

  // 검색 debounce 300ms
  useEffect(() => {
    if (searchInput === q) return;
    const t = setTimeout(() => {
      updateQuery({ q: searchInput || undefined, page: undefined });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // 외부 query 변화 시 input 동기화 (뒤로가기 등)
  useEffect(() => {
    setSearchInput(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    async function fetchMembers() {
      setIsLoading(true);
      try {
        const from = (page - 1) * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        let query = supabase
          .from("profiles")
          .select("*", { count: "exact" })
          .order("created_at", { ascending: false })
          .range(from, to);

        if (role !== "all") query = query.eq("role", role);
        if (status !== "all") query = query.eq("status", status);
        if (q) query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%`);

        const { data, count, error } = await query;
        if (error) throw error;
        setMembers((data as Profile[]) || []);
        const fetchedTotal = count ?? 0;
        setTotal(fetchedTotal);
        setTotalPages(Math.max(1, Math.ceil(fetchedTotal / PAGE_SIZE)));
      } catch (error) {
        console.error("회원 목록 조회 실패:", error);
      } finally {
        setIsLoading(false);
      }
    }
    fetchMembers();
  }, [supabase, role, status, q, page]);

  const handlePageChange = (p: number) => {
    updateQuery({ page: p === 1 ? undefined : String(p) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div>
      <AdminToolbar
        actions={
          <Link href="/admin/members/new">
            <Button variant="primary" size="sm">
              <UserPlus className="mr-1.5 h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">스태프 계정 생성</span>
              <span className="sm:hidden">스태프 생성</span>
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}명</ToolbarCount>
        <AdminSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="이름, 전화번호 검색"
        />
        <AdminSelect
          aria-label="역할"
          value={role}
          onChange={(e) =>
            updateQuery({
              role: e.target.value === "all" ? undefined : e.target.value,
              page: undefined,
            })
          }
        >
          {ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </AdminSelect>
        <AdminSelect
          aria-label="상태"
          value={status}
          onChange={(e) =>
            updateQuery({
              status: e.target.value === "all" ? undefined : e.target.value,
              page: undefined,
            })
          }
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </AdminSelect>
      </AdminToolbar>

      {/* 회원 표: 휴대폰에서는 이름 칸 아래에 학교·연락처를 붙이고 나머지 칸은 숨긴다 */}
      <div className={`${listStyles.panel} overflow-x-auto`}>
        <table className="w-full sm:min-w-[640px]">
          <thead>
            <tr className={listStyles.headRow}>
              <th scope="col" className={listStyles.th}>이름</th>
              <th scope="col" className={`${listStyles.th} hidden sm:table-cell`}>학교·학년</th>
              <th scope="col" className={`${listStyles.th} hidden sm:table-cell`}>연락처</th>
              <th scope="col" className={listStyles.th}>구분</th>
              <th scope="col" className={`${listStyles.th} hidden sm:table-cell`}>가입일</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-rule last:border-b-0">
                  <td className={listStyles.td}><Skeleton className="h-4 w-20" /></td>
                  <td className={`${listStyles.td} hidden sm:table-cell`}><Skeleton className="h-4 w-24" /></td>
                  <td className={`${listStyles.td} hidden sm:table-cell`}><Skeleton className="h-4 w-28" /></td>
                  <td className={listStyles.td}><Skeleton className="h-4 w-16" /></td>
                  <td className={`${listStyles.td} hidden sm:table-cell`}><Skeleton className="h-4 w-20" /></td>
                </tr>
              ))
            ) : members.length === 0 ? (
              <tr>
                <td colSpan={5} className={listStyles.empty}>
                  {q || role !== "all" || status !== "all"
                    ? "조건에 맞는 회원이 없습니다."
                    : "회원이 없습니다."}
                </td>
              </tr>
            ) : (
              members.map((member) => {
                const schoolGrade = member.school
                  ? `${member.school}${member.grade ? ` ${member.grade}학년` : ""}`
                  : "";
                const phone = formatPhoneDisplay(member.phone);
                const href = `/admin/members/${member.id}${pickQuery(searchParams, LIST_STATE_KEYS)}`;
                return (
                  <tr
                    key={member.id}
                    className={listStyles.row}
                    {...rowLinkProps(() => router.push(href))}
                  >
                    <td className={listStyles.td}>
                      <Link
                        href={href}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-ink hover:text-navy"
                      >
                        {member.name}
                      </Link>
                      {/* 학교명은 길면 줄바꿈하되 전화번호는 중간에서 끊지 않는다 */}
                      <p className="text-caption text-muted sm:hidden">
                        {schoolGrade}
                        {schoolGrade && phone && " · "}
                        {phone && <span className="whitespace-nowrap tabular-nums">{phone}</span>}
                      </p>
                    </td>
                    <td className={`${listStyles.td} hidden sm:table-cell text-muted`}>
                      {schoolGrade}
                    </td>
                    <td className={`${listStyles.td} hidden sm:table-cell text-muted tabular-nums`}>
                      {phone}
                    </td>
                    <td className={listStyles.td}>
                      {/* 기본값(재원생·활성)은 생략하고 스태프 역할·승인 대기·비활성만 보인다 */}
                      <span className="flex flex-wrap gap-1">
                        {member.role !== "student" && <RoleBadge role={member.role} size="sm" />}
                        {member.status && member.status !== "active" && (
                          <StatusBadge status={member.status} size="sm" />
                        )}
                      </span>
                    </td>
                    <td className={`${listStyles.td} hidden sm:table-cell text-muted tabular-nums`}>
                      {formatDateShort(member.created_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 페이지네이션 */}
      <div className="mt-4">
      <Pagination
        currentPage={page}
        totalPages={totalPages}
        onPageChange={handlePageChange}
      />
      </div>
    </div>
  );
}

export default function AdminMembersPage() {
  return (
    <Suspense>
      <AdminMembersContent />
    </Suspense>
  );
}
