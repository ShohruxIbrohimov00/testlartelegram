import type { Test } from "./types"

/**
 * Guruh kutubxonasi qoidalari (backend library.go bilan bir xil):
 *  - savolli test: kutubxonada, savollari bor va rasmiy o'tkazilmayapti (yakunlangan yoki faqat mashq uchun)
 *  - flesh-kartalar: kutubxonada va rejada emas
 * Faol yoki rejadagi test mashqqa ochilmaydi — javoblar oldindan tarqalmasin.
 */
export function practiceOpen(t: Test): boolean {
  return !!t.library && t.mode === "questions" && t.questions > 0 && (t.status === "finished" || t.status === "draft")
}

export function libraryOpen(t: Test): boolean {
  return practiceOpen(t) || (!!t.library && t.mode === "cards" && t.status !== "scheduled")
}

/** Kutubxonadagi testni ochish manzili */
export function libraryHref(t: Test): string {
  return t.mode === "cards" ? `/test/${t.id}` : `/practice/${t.id}`
}

/** Faqat kutubxona uchun yaratilgan (rasmiy o'tkazilmaydigan) test */
export function libraryOnly(t: Test): boolean {
  return !!t.library && t.status === "draft"
}
