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
import { getPopupList, deletePopup } from "@/domains/popup/service";
import type { Popup } from "@/domains/popup/model";

export default function AdminPopupsPage() {
  const router = useRouter();
  const supabase = createBrowserClient();
  const { toast } = useToast();
  const [popups, setPopups] = useState<Popup[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const pageSize = 10;

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await getPopupList(supabase, { page, pageSize });
      setPopups(result.popups);
      setTotal(result.total);
    } catch {
      toast({ variant: "error", description: "팝업 목록 로드 실패" });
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
    const result = await deletePopup(supabase, deleteTargetId);
    if (result.success) {
      toast({ variant: "success", description: "팝업이 삭제되었습니다." });
      fetchData();
    } else {
      toast({ variant: "error", description: result.error || "삭제 실패" });
    }
    setIsDeleting(false);
    setDeleteTargetId(null);
  };

  const isActive = (p: Popup) => {
    const now = new Date();
    return p.is_active && new Date(p.start_date) <= now && new Date(p.end_date) >= now;
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <AdminToolbar
        actions={
          <Link href="/admin/popups/new">
            <Button variant="primary" size="sm">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              팝업 생성
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}건</ToolbarCount>
      </AdminToolbar>

      <div className={listStyles.panel}>
        {/* 대부분 기간이 지난 팝업이라 "노출중"만 배지로 표시 */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_72px_120px_120px_36px] gap-4 border-b border-rule bg-stone px-4 py-2 text-caption text-muted">
          <span>제목</span>
          <span>상태</span>
          <span className="hidden sm:block">시작일</span>
          <span className="hidden sm:block">종료일</span>
          <span className="sr-only">삭제</span>
        </div>

        {isLoading ? (
          <div className={listStyles.empty}>불러오는 중...</div>
        ) : popups.length === 0 ? (
          <div className={listStyles.empty}>등록된 팝업이 없습니다.</div>
        ) : (
          popups.map((p) => (
            <div
              key={p.id}
              className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_72px_120px_120px_36px] items-center gap-4 border-b border-rule px-4 py-2.5 last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200"
              {...rowLinkProps(() => router.push(`/admin/popups/${p.id}/edit`))}
            >
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-ink">{p.title}</p>
                <p className="text-caption text-muted tabular-nums">
                  <span className="sm:hidden">
                    {formatDateShort(p.start_date)} ~ {formatDateShort(p.end_date)}
                    {p.notice_id ? " · " : ""}
                  </span>
                  {/* 줄바꿈돼도 "공지 연결됨"은 한 덩어리로 */}
                  {p.notice_id && <span className="whitespace-nowrap text-teal-dark">공지 연결됨</span>}
                </p>
              </div>
              <span>{isActive(p) && <Badge variant="success">노출중</Badge>}</span>
              <span className="hidden text-secondary text-muted tabular-nums sm:block">
                {formatDateShort(p.start_date)}
              </span>
              <span className="hidden text-secondary text-muted tabular-nums sm:block">
                {formatDateShort(p.end_date)}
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
        title="팝업 삭제"
        description="이 팝업을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
