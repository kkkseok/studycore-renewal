/**
 * Notice 도메인 - 서비스
 *
 * 이 파일에는 비즈니스 로직만 포함합니다.
 * ⚠️ DB 쿼리 금지 → repository.ts 경유
 * ⚠️ 타입/스키마 정의 금지 → model.ts
 */

import { SupabaseClient } from "@supabase/supabase-js";
import {
  createNoticeSchema,
  updateNoticeSchema,
  type CreateNoticeInput,
  type UpdateNoticeInput,
  type NoticeServiceResult,
  type NoticeListResult,
  type NoticeAttachment,
  type NoticeVisibilityType,
} from "./model";
import * as noticeRepo from "./repository";
import { deactivatePopupsForNotices } from "@/domains/popup/service";
import { logNoticeCreate, logNoticeDelete } from "@/lib/audit";

/**
 * 공지사항 목록 조회
 */
export async function getNoticeList(
  supabase: SupabaseClient,
  options?: {
    category?: string;
    search?: string;
    page?: number;
    pageSize?: number;
    publicOnly?: boolean;
  }
): Promise<NoticeListResult> {
  try {
    const page = options?.page ?? 1;
    const pageSize = options?.pageSize ?? 10;
    const offset = (page - 1) * pageSize;

    const { data, count } = await noticeRepo.getNotices(supabase, {
      category: options?.category,
      search: options?.search,
      publishedOnly: true,
      publicOnly: options?.publicOnly,
      limit: pageSize,
      offset,
    });

    return {
      success: true,
      notices: data,
      total: count,
      page,
      pageSize,
    };
  } catch (error) {
    console.error("공지사항 목록 조회 실패:", error);
    return {
      success: false,
      notices: [],
      total: 0,
      page: 1,
      pageSize: 10,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 목록 조회 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 상세 조회
 */
export async function getNoticeDetail(
  supabase: SupabaseClient,
  noticeId: string,
  incrementView: boolean = true
): Promise<NoticeServiceResult> {
  try {
    const notice = await noticeRepo.getNoticeById(supabase, noticeId);

    if (!notice) {
      return {
        success: false,
        error: "공지사항을 찾을 수 없습니다.",
      };
    }

    // 조회수 증가 (비동기, 에러 무시)
    if (incrementView) {
      noticeRepo.incrementViewCount(supabase, noticeId).catch(() => {});
    }

    return { success: true, notice };
  } catch (error) {
    console.error("공지사항 조회 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 조회 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 생성 (관리자용)
 */
export async function createNotice(
  supabase: SupabaseClient,
  authorId: string,
  input: CreateNoticeInput
): Promise<NoticeServiceResult> {
  try {
    // 1. 유효성 검사
    const validationResult = createNoticeSchema.safeParse(input);
    if (!validationResult.success) {
      return {
        success: false,
        error: validationResult.error.issues[0].message,
      };
    }

    // 2. 공지사항 생성
    const notice = await noticeRepo.createNotice(supabase, {
      ...validationResult.data,
      author_id: authorId,
    });

    // 3. audit 로그 (실패해도 무시)
    void logNoticeCreate(supabase, authorId, notice.id, notice.title);

    return { success: true, notice };
  } catch (error) {
    console.error("공지사항 생성 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 생성 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 수정 (관리자용)
 */
export async function updateNotice(
  supabase: SupabaseClient,
  noticeId: string,
  input: UpdateNoticeInput
): Promise<NoticeServiceResult> {
  try {
    // 1. 유효성 검사
    const validationResult = updateNoticeSchema.safeParse(input);
    if (!validationResult.success) {
      return {
        success: false,
        error: validationResult.error.issues[0].message,
      };
    }

    // 2. 팝업은 누구에게나 보인다 → 회원 공개로 바꾸거나 발행을 취소하면 연결 팝업을 먼저 끈다
    const popupsDeactivated =
      validationResult.data.visibility === "members_only" ||
      validationResult.data.is_published === false
        ? await deactivatePopupsForNotices(supabase, [noticeId])
        : 0;

    // 3. 공지사항 수정
    const notice = await noticeRepo.updateNotice(
      supabase,
      noticeId,
      validationResult.data
    );

    return { success: true, notice, popupsDeactivated };
  } catch (error) {
    console.error("공지사항 수정 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 수정 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 삭제 (관리자용)
 */
export async function deleteNotice(
  supabase: SupabaseClient,
  noticeId: string
): Promise<{ success: boolean; error?: string; popupsDeactivated?: number }> {
  try {
    // 삭제 전 제목 + actor 조회 (audit 로그용)
    const [{ data: existing }, { data: { user } }] = await Promise.all([
      supabase.from("notices").select("title").eq("id", noticeId).single(),
      supabase.auth.getUser(),
    ]);

    // 공지를 지우면 팝업의 연결만 끊기고 복사해 둔 문구는 남는다 → 먼저 끈다
    const popupsDeactivated = await deactivatePopupsForNotices(supabase, [noticeId]);

    await noticeRepo.deleteNotice(supabase, noticeId);

    if (user && existing?.title) {
      void logNoticeDelete(supabase, user.id, noticeId, existing.title);
    }

    return { success: true, popupsDeactivated };
  } catch (error) {
    console.error("공지사항 삭제 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 삭제 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 고정 토글 (관리자용)
 */
export async function toggleNoticePin(
  supabase: SupabaseClient,
  noticeId: string
): Promise<NoticeServiceResult> {
  try {
    const notice = await noticeRepo.getNoticeById(supabase, noticeId);

    if (!notice) {
      return {
        success: false,
        error: "공지사항을 찾을 수 없습니다.",
      };
    }

    const updatedNotice = await noticeRepo.updateNotice(supabase, noticeId, {
      is_pinned: !notice.is_pinned,
    });

    return { success: true, notice: updatedNotice };
  } catch (error) {
    console.error("공지사항 고정 토글 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 고정 토글 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 순서 변경 (관리자용)
 */
export async function updateNoticeOrders(
  supabase: SupabaseClient,
  orders: { id: string; order_index: number }[]
): Promise<{ success: boolean; error?: string }> {
  try {
    await noticeRepo.updateNoticeOrders(supabase, orders);
    return { success: true };
  } catch (error) {
    console.error("공지사항 순서 변경 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공지사항 순서 변경 중 오류가 발생했습니다.",
    };
  }
}

/**
 * 공지사항 첨부파일 목록 조회
 */
export async function getNoticeAttachments(
  supabase: SupabaseClient,
  noticeId: string
): Promise<NoticeAttachment[]> {
  try {
    return await noticeRepo.getNoticeAttachments(supabase, noticeId);
  } catch (error) {
    console.error("첨부파일 조회 실패:", error);
    return [];
  }
}

/**
 * 공지사항 첨부파일 추가
 */
export async function addNoticeAttachment(
  supabase: SupabaseClient,
  data: {
    notice_id: string;
    file_name: string;
    file_url: string;
    file_size?: number;
    file_type?: string;
  }
): Promise<{ success: boolean; attachment?: NoticeAttachment; error?: string }> {
  try {
    const attachment = await noticeRepo.addNoticeAttachment(supabase, data);
    return { success: true, attachment };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "첨부파일 추가 실패",
    };
  }
}

/**
 * 공지사항 첨부파일 삭제
 */
export async function deleteNoticeAttachment(
  supabase: SupabaseClient,
  attachmentId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await noticeRepo.deleteNoticeAttachment(supabase, attachmentId);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "첨부파일 삭제 실패",
    };
  }
}

/**
 * 공지사항 공개 범위 일괄 변경 (관리자용)
 */
export async function updateNoticesVisibility(
  supabase: SupabaseClient,
  ids: string[],
  visibility: NoticeVisibilityType
): Promise<{ success: boolean; error?: string; popupsDeactivated?: number }> {
  try {
    const popupsDeactivated =
      visibility === "public" ? 0 : await deactivatePopupsForNotices(supabase, ids);
    await noticeRepo.updateNoticesVisibility(supabase, ids, visibility);
    return { success: true, popupsDeactivated };
  } catch (error) {
    console.error("공개 범위 일괄 변경 실패:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "공개 범위 변경 중 오류가 발생했습니다.",
    };
  }
}
