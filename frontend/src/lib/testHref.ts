import { openInEditor } from "./actions"
import type { Test } from "./types"

/** O'qituvchi testni bosganda qayerga o'tadi (holatiga qarab); rejadagi test — hech qayerga.
 *  Qoralamani tahrirga yuklaydi: faqat bosilganda chaqiring, render paytida emas. */
export function teacherTestHref(t: Test): string | undefined {
  if (t.mode === "cards" && t.status !== "draft" && t.status !== "scheduled") return `/teacher/cards/${t.id}`
  if (t.live && t.status === "active") return `/teacher/live/${t.id}`
  if (t.status === "active") return `/teacher/radar/${t.id}`
  if (t.status === "finished") return `/teacher/results/${t.id}`
  if (t.status === "draft") return openInEditor(t.id, false)
  return undefined
}
