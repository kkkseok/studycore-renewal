"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/common/Button";
import { createBrowserClient } from "@/lib/supabase/client";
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
import { getSpaceList, deleteSpace } from "@/domains/space/service";
import type { Space } from "@/domains/space/model";

export default function AdminSpacesPage() {
  const router = useRouter();
  const supabase = createBrowserClient();
  const { toast } = useToast();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const pageSize = 10;

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await getSpaceList(supabase, { page, pageSize });
      setSpaces(result.spaces);
      setTotal(result.total);
    } catch {
      toast({ variant: "error", description: "공간 목록 로드 실패" });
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
    const result = await deleteSpace(supabase, deleteTargetId);
    if (result.success) {
      toast({ variant: "success", description: "공간이 삭제되었습니다." });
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
          <Link href="/admin/spaces/new">
            <Button variant="primary" size="sm">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              공간 등록
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}건</ToolbarCount>
      </AdminToolbar>

      <div className={listStyles.panel}>
        <div className="grid grid-cols-[40px_minmax(0,1fr)_auto_36px] sm:grid-cols-[40px_40px_120px_minmax(0,1fr)_72px_36px] gap-4 border-b border-rule bg-stone px-4 py-2 text-caption text-muted">
          <span>순서</span>
          <span className="hidden sm:block">이미지</span>
          <span className="hidden sm:block">라벨</span>
          <span>제목</span>
          <span>상태</span>
          <span className="sr-only">삭제</span>
        </div>

        {isLoading ? (
          <div className={listStyles.empty}>불러오는 중...</div>
        ) : spaces.length === 0 ? (
          <div className={listStyles.empty}>등록된 공간이 없습니다.</div>
        ) : (
          spaces.map((s) => (
            <div
              key={s.id}
              className="grid grid-cols-[40px_minmax(0,1fr)_auto_36px] sm:grid-cols-[40px_40px_120px_minmax(0,1fr)_72px_36px] items-center gap-4 border-b border-rule px-4 py-2.5 last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200"
              {...rowLinkProps(() => router.push(`/admin/spaces/${s.id}/edit`))}
            >
              <span className="text-secondary text-muted tabular-nums">{s.sort_order}</span>
              <div className="hidden w-8 h-8 bg-stone border border-rule overflow-hidden flex-shrink-0 sm:block">
                {s.image_url ? (
                  <img src={s.image_url} alt={s.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-navy/10" />
                )}
              </div>
              <span className="hidden truncate text-secondary text-muted sm:block">{s.label}</span>
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-ink">{s.title}</p>
                {s.label && <p className="truncate text-caption text-muted sm:hidden">{s.label}</p>}
              </div>
              <span>{!s.is_active && <Badge variant="neutral">비활성</Badge>}</span>
              <RowDeleteButton onClick={() => setDeleteTargetId(s.id)} />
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
        title="공간 삭제"
        description="이 공간을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
