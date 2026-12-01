"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  AdminSearchInput,
  AdminSelect,
  AdminToolbar,
  RowDeleteButton,
  ToolbarCount,
  listStyles,
  rowLinkProps,
} from "@/components/admin/AdminList";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { Badge, Button, Skeleton, Pagination } from "@/components/common";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getBlogList, deleteBlog, publishBlog, unpublishBlog } from "@/domains/blog/service";
import type { BlogPostWithAuthor } from "@/domains/blog/model";
import { useToast } from "@/components/common/Toast";
import { formatDateShort } from "@/lib/utils";
import { Plus, Eye, EyeOff, ExternalLink } from "lucide-react";

export default function AdminBlogPage() {
  const router = useRouter();
  const [posts, setPosts] = useState<BlogPostWithAuthor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "published" | "draft">("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<BlogPostWithAuthor | null>(null);
  const { showToast } = useToast();
  const pageSize = 10;

  const fetchPosts = async () => {
    setIsLoading(true);
    const supabase = createClient();
    const result = await getBlogList(supabase, {
      publishedOnly: filter === "published" ? true : filter === "draft" ? false : undefined,
      search: search || undefined,
      page,
      pageSize,
    });

    if (result.success) {
      // 필터가 draft일 때는 발행되지 않은 포스트만 표시
      const filteredPosts = filter === "draft"
        ? result.posts.filter(p => !p.is_published)
        : result.posts;
      setPosts(filteredPosts);
      setTotal(result.total);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchPosts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, filter]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchPosts();
  };

  const handleTogglePublish = async (post: BlogPostWithAuthor) => {
    const supabase = createClient();
    const result = post.is_published
      ? await unpublishBlog(supabase, post.id)
      : await publishBlog(supabase, post.id);

    if (result.success) {
      showToast(post.is_published ? "발행이 취소되었습니다." : "포스트가 발행되었습니다.", "success");
      fetchPosts();
    } else {
      showToast(result.error || "오류가 발생했습니다.", "error");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    const supabase = createClient();
    const result = await deleteBlog(supabase, deleteTarget.id);

    if (result.success) {
      showToast("포스트가 삭제되었습니다.", "success");
      setDeleteTarget(null);
      fetchPosts();
    } else {
      showToast(result.error || "삭제에 실패했습니다.", "error");
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div>
      <AdminToolbar
        actions={
          <Link href="/admin/blog/new">
            <Button variant="primary" size="sm">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              새 포스트
            </Button>
          </Link>
        }
      >
        <ToolbarCount>총 {total}건</ToolbarCount>
        {/* Enter로 검색 */}
        <form onSubmit={handleSearch} className="w-full sm:w-auto" role="search">
          <AdminSearchInput
            value={search}
            onChange={setSearch}
            placeholder="제목 또는 내용 검색"
          />
        </form>
        <AdminSelect
          aria-label="발행 상태"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as "all" | "published" | "draft");
            setPage(1);
          }}
        >
          <option value="all">모든 상태</option>
          <option value="published">발행됨</option>
          <option value="draft">임시저장</option>
        </AdminSelect>
      </AdminToolbar>

      {/* 포스트 목록 */}
      <div className={listStyles.panel}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_72px_96px_120px] gap-4 border-b border-rule bg-stone px-4 py-2 text-caption text-muted">
          <div>제목</div>
          <div>상태</div>
          <div className="hidden sm:block">작성일</div>
          <div className="sr-only sm:not-sr-only sm:text-right">관리</div>
        </div>

        {isLoading ? (
          <div>
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_72px_96px_120px] gap-4 border-b border-rule px-4 py-3 last:border-b-0"
              >
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-12" />
                <Skeleton className="hidden h-5 w-20 sm:block" />
                <Skeleton className="h-5 w-20" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className={listStyles.empty}>
            <p>{search || filter !== "all" ? "조건에 맞는 포스트가 없습니다." : "등록된 포스트가 없습니다."}</p>
          </div>
        ) : (
          <div>
            {posts.map((post) => (
              <div
                key={post.id}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_72px_96px_120px] items-center gap-4 border-b border-rule px-4 py-2.5 last:border-b-0 cursor-pointer hover:bg-stone transition-colors duration-200"
                {...rowLinkProps(() => router.push(`/admin/blog/${post.id}/edit`))}
              >
                <div className="min-w-0">
                  <p className="truncate text-body font-medium text-ink">{post.title}</p>
                  {post.tags.length > 0 && (
                    <p className="truncate text-caption text-muted">
                      {post.tags.slice(0, 3).join(" · ")}
                    </p>
                  )}
                </div>

                {/* 기본값(발행됨)은 생략하고 임시저장만 표시 */}
                <span>{!post.is_published && <Badge variant="neutral">임시저장</Badge>}</span>

                <span className="hidden text-secondary text-muted tabular-nums sm:block">
                  {formatDateShort(post.created_at)}
                </span>

                <div
                  className="flex items-center justify-end"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {post.is_published && (
                    <Link
                      href={`/blog/${post.slug}`}
                      target="_blank"
                      className="p-1.5 text-muted hover:text-navy transition-colors duration-200 cursor-pointer"
                      aria-label="홈페이지에서 보기"
                      title="홈페이지에서 보기"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden />
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => handleTogglePublish(post)}
                    className="p-1.5 text-muted hover:text-navy transition-colors duration-200 cursor-pointer"
                    aria-label={post.is_published ? "발행 취소" : "발행"}
                    title={post.is_published ? "발행 취소" : "발행"}
                  >
                    {post.is_published ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                  </button>
                  <RowDeleteButton onClick={() => setDeleteTarget(post)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 페이지네이션 */}
      {totalPages > 1 && (
        <div className="mt-4">
          <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}

      {/* 삭제 확인 모달 */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="포스트 삭제"
        message={`"${deleteTarget?.title}" 포스트를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`}
        confirmText="삭제"
        confirmVariant="danger"
      />
    </div>
  );
}
