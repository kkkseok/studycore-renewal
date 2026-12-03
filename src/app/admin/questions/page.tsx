"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Pin, Image as ImageIcon } from "lucide-react";
import { AdminSelect, AdminToolbar, ToolbarCount, listStyles, pickQuery } from "@/components/admin/AdminList";
import { QuestionStatusBadge } from "@/components/admin/StatusBadge";
import { Pagination } from "@/components/common/Pagination";
import { createBrowserClient } from "@/lib/supabase/client";
import { getQuestionList } from "@/domains/question/service";
import type { QuestionWithAuthor } from "@/domains/question/model";
import { formatDateTime } from "@/lib/utils";

type FilterStatus = "all" | "pending" | "answered";
const PAGE_SIZE = 10;

function AdminQuestionsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const status = ((): FilterStatus => {
    const s = searchParams.get("status");
    return s === "pending" || s === "answered" ? s : "all";
  })();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [questions, setQuestions] = useState<QuestionWithAuthor[]>([]);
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
    router.push(qs ? `/admin/questions?${qs}` : "/admin/questions");
  };

  const handleStatusChange = (s: FilterStatus) => {
    updateQuery({ status: s === "all" ? undefined : s, page: undefined });
  };

  const handlePageChange = (p: number) => {
    updateQuery({ page: p === 1 ? undefined : String(p) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    async function fetchQuestions() {
      setIsLoading(true);
      const supabase = createBrowserClient();
      const result = await getQuestionList(supabase, {
        status: status === "all" ? undefined : status,
        page,
        pageSize: PAGE_SIZE,
      });
      if (result.success) {
        setQuestions(result.questions);
        const fetchedTotal = result.total ?? result.questions.length;
        setTotal(fetchedTotal);
        setTotalPages(Math.max(1, Math.ceil(fetchedTotal / PAGE_SIZE)));
      }
      setIsLoading(false);
    }
    fetchQuestions();
  }, [status, page]);

  return (
    <div>
      <AdminToolbar>
        <ToolbarCount>총 {total}개</ToolbarCount>
        <AdminSelect
          aria-label="답변 상태"
          value={status}
          onChange={(e) => handleStatusChange(e.target.value as FilterStatus)}
        >
          <option value="all">모든 상태</option>
          <option value="pending">답변 대기</option>
          <option value="answered">답변 완료</option>
        </AdminSelect>
      </AdminToolbar>

      {/* 질문 목록: 한 줄에 제목·본문 첫 줄, 오른쪽에 작성자·시각. 답변 대기만 배지로 표시 */}
      <div className={listStyles.panel}>
        {isLoading ? (
          <p className={listStyles.empty}>불러오는 중...</p>
        ) : questions.length === 0 ? (
          <p className={listStyles.empty}>
            {status === "pending" ? "답변을 기다리는 질문이 없습니다." : "질문이 없습니다."}
          </p>
        ) : (
          <ul>
            {questions.map((question) => {
              const fileCount =
                question.attachments?.length || question.image_urls?.length || 0;
              return (
                <li key={question.id} className="border-b border-rule last:border-b-0">
                  <Link
                    href={`/admin/questions/${question.id}${pickQuery(searchParams, ["status", "page"])}`}
                    className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-stone transition-colors duration-200 cursor-pointer"
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        {question.status === "pending" && (
                          <QuestionStatusBadge status="pending" size="sm" />
                        )}
                        {question.is_pinned && (
                          <Pin className="h-3.5 w-3.5 shrink-0 text-teal-dark" aria-label="고정" />
                        )}
                        <span className="truncate text-body font-medium text-ink">
                          {question.title}
                        </span>
                        {fileCount > 0 && (
                          <span className="flex shrink-0 items-center gap-0.5 text-caption text-muted">
                            <ImageIcon className="h-3.5 w-3.5" aria-label="첨부" />
                            {fileCount}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-secondary text-muted">
                        {question.content}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-secondary text-ink">
                        {question.author?.name || "알 수 없음"}
                      </span>
                      <span className="block text-caption text-muted tabular-nums">
                        {formatDateTime(question.created_at)}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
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

export default function AdminQuestionsPage() {
  return (
    <Suspense>
      <AdminQuestionsContent />
    </Suspense>
  );
}
