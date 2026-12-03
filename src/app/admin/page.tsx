"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  diffDays,
  displayName,
  shortDate,
  toKSTDate,
} from "@/components/admin/consultations/labels";
import {
  getConsultationDashboardSummary,
  getConsultationList,
} from "@/domains/consultation/service";
import { todayKST, type ConsultationListItem } from "@/domains/consultation/model";
import type { QuestionWithAuthor } from "@/domains/question/model";
import { getQuestionList } from "@/domains/question/service";
import type { Profile } from "@/domains/user/model";
import { getStudentsByStatus } from "@/domains/user/service";
import { formatPhoneDisplay } from "@/hooks/usePhoneFormat";
import { createBrowserClient } from "@/lib/supabase/client";
import { formatDistanceToNow } from "@/lib/utils";

/** 이 일수 이상 연락이 없으면 강조 (상담 목록과 같은 기준) */
const STALE_DAYS = 7;
const LIST_SIZE = 5;

interface DashboardData {
  consultation: Awaited<ReturnType<typeof getConsultationDashboardSummary>>;
  todoItems: ConsultationListItem[];
  pendingQuestions: QuestionWithAuthor[];
  pendingQuestionTotal: number;
  pendingStudents: Profile[];
  pendingStudentTotal: number;
  activeStudentTotal: number;
}

export default function AdminDashboardPage() {
  const supabase = createBrowserClient();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const [consultation, todo, questions, pending, active] = await Promise.all([
        getConsultationDashboardSummary(supabase),
        getConsultationList(supabase, { tab: "todo", page: 1, pageSize: LIST_SIZE }),
        getQuestionList(supabase, { status: "pending", page: 1, pageSize: LIST_SIZE }),
        getStudentsByStatus(supabase, "pending", LIST_SIZE),
        getStudentsByStatus(supabase, "active", 1),
      ]);
      if (!questions.success) throw new Error(questions.error);
      setData({
        consultation,
        todoItems: todo.consultations,
        pendingQuestions: questions.questions,
        pendingQuestionTotal: questions.total,
        pendingStudents: pending.students,
        pendingStudentTotal: pending.total,
        activeStudentTotal: active.total,
      });
    } catch (error) {
      console.error("대시보드 데이터 로드 실패:", error);
      setLoadFailed(true);
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadFailed) {
    return (
      <div className="border border-rule bg-white px-4 py-10 text-center">
        <p className="text-body text-ink">대시보드를 불러오지 못했습니다.</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 border border-rule px-3 py-1.5 text-secondary text-ink hover:border-navy transition-colors duration-200 cursor-pointer"
        >
          다시 불러오기
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="불러오는 중">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse border border-rule bg-white" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 animate-pulse border border-rule bg-white" />
          ))}
        </div>
      </div>
    );
  }

  const { consultation } = data;
  const today = todayKST();

  return (
    <div className="space-y-4">
      {/* 오늘 할 일: 누르면 해당 목록으로 */}
      <section aria-label="오늘 할 일" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          href="/admin/consultations"
          label="연락할 상담"
          value={consultation.todo}
          note={
            consultation.firstContactPending > 0
              ? `첫 연락 전 ${consultation.firstContactPending}건`
              : "오늘까지 연락할 문의"
          }
        />
        <StatTile
          href="/admin/members?status=pending"
          label="승인 대기"
          value={data.pendingStudentTotal}
          note={`활성 재원생 ${data.activeStudentTotal}명`}
        />
        <StatTile
          href="/admin/questions?status=pending"
          label="답변 대기 질문"
          value={data.pendingQuestionTotal}
          note="재원생 질문"
        />
        {/* 이번 주 접수 전체(종료 포함)를 연다 — 할 일 탭으로 보내면 이미 종료한 건이 빠져 숫자와 목록이 달랐다 */}
        <StatTile
          href="/admin/consultations?tab=all&week=1"
          label="이번 주 문의"
          value={consultation.weekInquiries}
          note={`등록 ${consultation.weekEnrolled}건 · ${shortDate(consultation.weekStart)}(월)부터`}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <ListCard
          title="연락할 상담"
          total={consultation.todo}
          href="/admin/consultations"
          emptyText="연락할 문의가 없습니다."
        >
          {data.todoItems.map((item) => {
            const due = describeDue(item, today);
            return (
              <ListRow
                key={item.id}
                href={`/admin/consultations?id=${item.id}`}
                title={displayName(item.name)}
                meta={[item.grade, formatPhoneDisplay(item.phone)].filter(Boolean).join(" · ")}
                aside={
                  <span
                    className={`text-caption ${
                      due.urgent ? "text-[var(--color-status-error)]" : "text-muted"
                    }`}
                  >
                    {due.text}
                  </span>
                }
              />
            );
          })}
        </ListCard>

        <ListCard
          title="답변 대기 질문"
          total={data.pendingQuestionTotal}
          href="/admin/questions?status=pending"
          emptyText="답변을 기다리는 질문이 없습니다."
        >
          {data.pendingQuestions.map((q) => (
            <ListRow
              key={q.id}
              href={`/admin/questions/${q.id}?status=pending`}
              title={q.title}
              meta={q.author?.name ?? ""}
              aside={
                <span className="text-caption text-muted">{formatDistanceToNow(q.created_at)}</span>
              }
            />
          ))}
        </ListCard>

        <ListCard
          title="승인 대기 회원"
          total={data.pendingStudentTotal}
          href="/admin/members?status=pending"
          emptyText="승인을 기다리는 회원이 없습니다."
        >
          {data.pendingStudents.map((m) => (
            <ListRow
              key={m.id}
              href={`/admin/members/${m.id}?status=pending`}
              title={m.name ?? ""}
              meta={m.school ?? ""}
              aside={
                <span className="text-caption text-muted">{formatDistanceToNow(m.created_at)}</span>
              }
            />
          ))}
        </ListCard>
      </div>
    </div>
  );
}

/** 상담 한 건이 얼마나 밀렸는지: 조치일 지남 > 마지막 연락(없으면 문의) 후 경과일 */
function describeDue(item: ConsultationListItem, today: string): { text: string; urgent: boolean } {
  if (item.next_action_at) {
    const late = diffDays(item.next_action_at, today);
    if (late > 0) return { text: `조치일 ${late}일 지남`, urgent: true };
    if (late === 0) return { text: "오늘 조치", urgent: false };
  }
  const lastContact = item.last_contact_at ? toKSTDate(item.last_contact_at) : null;
  const elapsed = diffDays(lastContact ?? item.inquired_at, today);
  const base = lastContact ? "연락" : "문의";
  return {
    text: elapsed <= 0 ? `오늘 ${base}` : `${base} 후 ${elapsed}일`,
    urgent: elapsed >= STALE_DAYS,
  };
}

function StatTile({
  href,
  label,
  value,
  note,
}: {
  href: string;
  label: string;
  value: number;
  note: string;
}) {
  return (
    <Link
      href={href}
      className="group block border border-rule bg-white px-4 py-3.5 hover:border-navy transition-colors duration-200 cursor-pointer"
    >
      <p className="flex items-center justify-between text-secondary text-muted">
        {label}
        <ArrowRight
          className="h-3.5 w-3.5 text-rule group-hover:text-navy transition-colors duration-200"
          aria-hidden
        />
      </p>
      <p
        className={`mt-1 text-fluid-h2 font-bold leading-heading tabular-nums ${
          value > 0 ? "text-ink" : "text-muted"
        }`}
      >
        {value}
      </p>
      <p className="mt-1 truncate text-caption text-muted">{note}</p>
    </Link>
  );
}

function ListCard({
  title,
  total,
  href,
  emptyText,
  children,
}: {
  title: string;
  total: number;
  href: string;
  emptyText: string;
  children: React.ReactNode[];
}) {
  return (
    <section className="border border-rule bg-white" aria-label={title}>
      <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
        <h2 className="text-body font-bold text-ink">
          {title}
          <span className="ml-1.5 font-normal text-muted tabular-nums">{total}</span>
        </h2>
        <Link
          href={href}
          className="flex items-center gap-1 text-secondary text-teal-dark hover:text-navy transition-colors duration-200 cursor-pointer"
        >
          전체 보기
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      {children.length === 0 ? (
        <p className="px-4 py-8 text-center text-secondary text-muted">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-rule">{children}</ul>
      )}
    </section>
  );
}

function ListRow({
  href,
  title,
  meta,
  aside,
}: {
  href: string;
  title: string;
  meta: string;
  aside: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-stone transition-colors duration-200 cursor-pointer"
      >
        <span className="min-w-0">
          <span className="block truncate text-body font-medium text-ink">{title}</span>
          {meta && <span className="block truncate text-caption text-muted">{meta}</span>}
        </span>
        <span className="shrink-0 whitespace-nowrap">{aside}</span>
      </Link>
    </li>
  );
}
