"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/common/Button";
import { createBrowserClient } from "@/lib/supabase/client";
import { formatDateShort } from "@/lib/utils";
import { useToast } from "@/components/common/Toast";
import { Badge, Pagination } from "@/components/common";
import {
  AdminToolbar,
  RowDeleteButton,
  ToolbarCount,
  listStyles,
  rowLinkProps,
} from "@/components/admin/AdminList";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { getProgramList, deleteProgram } from "@/domains/program/service";
import type { Program } from "@/domains/program/model";

export default function AdminProgramsPage() {
  const router = useRouter();
  const supabase = createBrowserClient();
  const { toast } = useToast();
  const [programs, setPrograms] = useState<Program[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const pageSize = 10;

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await getProgramList(supabase, { page, pageSize });
      setPrograms(result.programs);
      setTotal(result.total);
    } catch {
      toast({ variant: "error", description: "프로그램 목록 로드 실패" });
    } finally {
      setIsLoading(false);
    }
  }, [supabase, page, pageSize, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    const result = await deleteProgram(supabase, deleteTargetId);
    if (result.success) {
      toast({ variant: "success", description: "프로그램이 삭제되었습니다." });
      fetchData();
    } else {
      toast({ variant: "error", description: result.error || "삭제 실패" });
    }
    setIsDeleting(false);
    setDeleteTargetId(null);
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <AdminToolbar
        actions={
          <Link href="/admin/programs/new">
            <Button variant="primary" size="sm">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              프로그램 등록
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}건</ToolbarCount>
      </AdminToolbar>

      <div className={listStyles.panel}>
        {/* 휴대폰: 제목(아래 기간)·상태·삭제만. 기본 상태(활성)는 생략하고 비활성만 표시 */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_72px_120px_120px_36px] gap-4 border-b border-rule bg-stone px-4 py-2 text-caption text-muted">
          <span>제목</span>
          <span>상태</span>
          <span className="hidden sm:block">시작일</span>
          <span className="hidden sm:block">종료일</span>
          <span className="sr-only">삭제</span>
        </div>

        {isLoading ? (
          <div className={listStyles.empty}>불러오는 중...</div>
        ) : programs.length === 0 ? (
          <div className={listStyles.empty}>등록된 프로그램이 없습니다.</div>
        ) : (
          programs.map((p) => (
            <div
              key={p.id}
              className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_72px_120px_120px_36px] items-center gap-4 border-b border-rule px-4 py-2.5 last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200"
              {...rowLinkProps(() => router.push(`/admin/programs/${p.id}/edit`))}
            >
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-ink">{p.title}</p>
                <p className="text-caption text-muted tabular-nums sm:hidden">
                  {[p.start_date, p.end_date].filter(Boolean).map((d) => formatDateShort(d!)).join(" ~ ")}
                </p>
              </div>
              <span>{!p.is_active && <Badge variant="neutral">비활성</Badge>}</span>
              <span className="hidden text-secondary text-muted tabular-nums sm:block">
                {p.start_date ? formatDateShort(p.start_date) : ""}
              </span>
              <span className="hidden text-secondary text-muted tabular-nums sm:block">
                {p.end_date ? formatDateShort(p.end_date) : ""}
              </span>
              <RowDeleteButton onClick={() => setDeleteTargetId(p.id)} />
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-4">
        <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} variant="simple" />
        </div>
      )}
      <ConfirmModal
        isOpen={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleDelete}
        title="프로그램 삭제"
        description="이 프로그램을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
