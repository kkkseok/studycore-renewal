"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Copy, ExternalLink } from "lucide-react";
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
import { getLandingList, deleteLanding } from "@/domains/landing/service";
import type { Landing } from "@/domains/landing/model";

export default function AdminLandingsPage() {
  const router = useRouter();
  const supabase = createBrowserClient();
  const { toast } = useToast();
  const [landings, setLandings] = useState<Landing[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const pageSize = 10;

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await getLandingList(supabase, { page, pageSize });
      setLandings(result.landings);
      setTotal(result.total);
    } catch {
      toast({ variant: "error", description: "랜딩페이지 목록 로드 실패" });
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
    const result = await deleteLanding(supabase, deleteTargetId);
    if (result.success) {
      toast({ variant: "success", description: "랜딩페이지가 삭제되었습니다." });
      fetchData();
    } else {
      toast({ variant: "error", description: result.error || "삭제 실패" });
    }
    setIsDeleting(false);
    setDeleteTargetId(null);
  };

  const copyUrl = async (slug: string) => {
    const url = `${window.location.origin}/landing/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ variant: "success", description: "광고용 URL이 복사되었습니다." });
    } catch {
      toast({ variant: "error", description: `복사 실패 — ${url}` });
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <AdminToolbar
        actions={
          <Link href="/admin/landings/new">
            <Button variant="primary" size="sm">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              랜딩페이지 등록
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}건</ToolbarCount>
      </AdminToolbar>

      <div className={listStyles.panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_200px_72px_130px_36px] gap-4 border-b border-rule bg-stone px-4 py-2 text-caption text-muted">
          <span>이름</span>
          <span className="hidden sm:block">주소(slug)</span>
          <span>상태</span>
          <span className="hidden sm:block">광고 URL</span>
          <span className="sr-only">삭제</span>
        </div>

        {isLoading ? (
          <div className={listStyles.empty}>불러오는 중...</div>
        ) : landings.length === 0 ? (
          <div className={listStyles.empty}>
            등록된 랜딩페이지가 없습니다.
          </div>
        ) : (
          landings.map((l) => (
            <div
              key={l.id}
              className="grid grid-cols-[minmax(0,1fr)_auto_36px] sm:grid-cols-[minmax(0,1fr)_200px_72px_130px_36px] items-center gap-4 border-b border-rule px-4 py-2.5 last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200"
              {...rowLinkProps(() => router.push(`/admin/landings/${l.id}/edit`))}
            >
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-ink">{l.name}</p>
                <p className="truncate font-mono text-caption text-muted sm:hidden">{l.slug}</p>
              </div>
              <span className="hidden truncate font-mono text-caption text-muted sm:block">
                {l.slug}
              </span>
              <span>{!l.is_active && <Badge variant="neutral">비활성</Badge>}</span>
              <div
                className="hidden items-center gap-3 sm:flex"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => copyUrl(l.slug)}
                  className="flex items-center gap-1 text-caption text-muted hover:text-navy cursor-pointer transition-colors"
                  title="광고용 URL 복사"
                >
                  <Copy className="h-3.5 w-3.5" />
                  URL 복사
                </button>
                <a
                  href={`/landing/${l.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center text-muted hover:text-navy cursor-pointer transition-colors"
                  title="미리보기"
                  aria-label="미리보기"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              </div>
              <RowDeleteButton onClick={() => setDeleteTargetId(l.id)} />
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-4">
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          variant="simple"
        />
        </div>
      )}
      <ConfirmModal
        isOpen={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleDelete}
        title="랜딩페이지 삭제"
        description="이 랜딩페이지를 삭제하시겠습니까? 광고에 사용 중이면 링크가 깨집니다. 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
