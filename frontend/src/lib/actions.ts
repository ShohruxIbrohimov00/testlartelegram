import type { Question } from "@/lib/types"
import { useDraft } from "@/store/draft"
import { useTests } from "@/store/tests"

export function openInEditor(id: string, copy: boolean): string {
  const { tests, banks, getBank, getSheet } = useTests.getState()
  const t = tests.find((x) => x.id === id)
  if (!t) return "/teacher/new"

  const stamp = Date.now().toString(36)
  const title = copy ? `${t.title} (nusxa)` : t.title
  const draftId = copy ? null : id

  if (t.mode === "sheet") {
    const sh = getSheet(id)
    useDraft.getState().set({
      title,
      subject: t.subject,
      mode: "sheet",
      questions: [],
      sheetImage: sh?.imageUrl ?? "",
      sheetKeys: sh?.keys ?? [],
      sheetCount: sh?.keys.length ?? t.questions,
      draftId,
      course: null,
    })
    return sh && sh.keys.length ? "/teacher/edit" : "/teacher/new"
  }

  const bank = t.status === "draft" ? (banks[id] ?? []) : getBank(id)
  useDraft.getState().set({
    title,
    subject: t.subject,
    mode: t.mode === "cards" ? "cards" : "questions",
    questions: bank.map((q, i) => ({ ...(structuredClone(q) as Question), id: `c${stamp}${i}` })),
    sheetImage: "",
    sheetKeys: [],
    sheetCount: 20,
    draftId,
    course: null,
  })
  return bank.length ? "/teacher/edit" : "/teacher/new"
}