/**
 * Popup 도메인 - 서비스
 */

import { SupabaseClient } from "@supabase/supabase-js";
import {
  createPopupSchema,
  updatePopupSchema,
  type CreatePopupInput,
  type UpdatePopupInput,
  type PopupServiceResult,
  type Popup,
} from "./model";
import * as popupRepo from "./repository";

const NOTICE_NOT_PUBLIC =
  "전체 공개로 발행된 공지만 팝업에 연결할 수 있습니다. 회원 공개 공지를 알리려면 공지 연결 없이 문구를 직접 작성해 주세요.";

/**
 * 팝업은 비로그인 방문자에게도 보인다 → 연결 공지는 발행된 전체 공개 공지만 허용.
 * (공지 제목·본문 일부·이미지가 팝업에 복사되므로 회원 공개 공지를 연결하면 그 내용이 밖으로 나간다)
 */
async function linkedNoticeError(
  supabase: SupabaseClient,
  noticeId: string | null | undefined
): Promise<string | null> {
  if (!noticeId) return null;
  const notice = await popupRepo.getLinkedNoticeState(supabase, noticeId);
  return notice?.is_published && notice.visibility === "public" ? null : NOTICE_NOT_PUBLIC;
}

/**
 * 공지가 회원 공개로 바뀌거나 발행 취소·삭제될 때 연결된 활성 팝업을 끈다 (notice 서비스가 호출).
 * 실패하면 던진다 — 팝업을 못 껐는데 공지만 바뀌는 일을 막기 위함
 */
export async function deactivatePopupsForNotices(
  supabase: SupabaseClient,
  noticeIds: string[]
): Promise<number> {
  if (noticeIds.length === 0) return 0;
  return popupRepo.deactivatePopupsByNotice(supabase, noticeIds);
}

export async function getActivePopups(
  supabase: SupabaseClient
): Promise<Popup[]> {
  try {
    return await popupRepo.getActivePopups(supabase);
  } catch (error) {
    console.error("활성 팝업 조회 실패:", error);
    return [];
  }
}

export async function getPopupList(
  supabase: SupabaseClient,
  options?: { page?: number; pageSize?: number }
): Promise<{ popups: Popup[]; total: number; page: number; pageSize: number }> {
  const page = options?.page || 1;
  const pageSize = options?.pageSize || 10;
  const offset = (page - 1) * pageSize;

  const { data, count } = await popupRepo.getPopups(supabase, {
    limit: pageSize,
    offset,
  });

  return { popups: data, total: count, page, pageSize };
}

export async function getPopupDetail(
  supabase: SupabaseClient,
  id: string
): Promise<PopupServiceResult> {
  try {
    const popup = await popupRepo.getPopupById(supabase, id);
    if (!popup) return { success: false, error: "팝업을 찾을 수 없습니다." };
    return { success: true, popup };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "팝업 조회 실패",
    };
  }
}

export async function createPopup(
  supabase: SupabaseClient,
  input: CreatePopupInput
): Promise<PopupServiceResult> {
  try {
    const validation = createPopupSchema.safeParse(input);
    if (!validation.success)
      return { success: false, error: validation.error.issues[0].message };

    const noticeError = await linkedNoticeError(supabase, validation.data.notice_id);
    if (noticeError) return { success: false, error: noticeError };

    const popup = await popupRepo.createPopup(supabase, validation.data);
    return { success: true, popup };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "팝업 생성 실패",
    };
  }
}

export async function updatePopup(
  supabase: SupabaseClient,
  id: string,
  input: UpdatePopupInput
): Promise<PopupServiceResult> {
  try {
    const validation = updatePopupSchema.safeParse(input);
    if (!validation.success)
      return { success: false, error: validation.error.issues[0].message };

    // 끄는 수정은 막지 않는다 (회원 공개 공지에 연결된 옛 팝업을 내릴 수 있어야 한다)
    if (validation.data.is_active !== false) {
      const noticeId =
        validation.data.notice_id !== undefined
          ? validation.data.notice_id
          : (await popupRepo.getPopupById(supabase, id))?.notice_id;
      const noticeError = await linkedNoticeError(supabase, noticeId);
      if (noticeError) return { success: false, error: noticeError };
    }

    const popup = await popupRepo.updatePopup(supabase, id, validation.data);
    return { success: true, popup };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "팝업 수정 실패",
    };
  }
}

export async function deletePopup(
  supabase: SupabaseClient,
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await popupRepo.deletePopup(supabase, id);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "팝업 삭제 실패",
    };
  }
}
