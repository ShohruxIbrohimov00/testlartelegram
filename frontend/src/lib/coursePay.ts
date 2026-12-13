import { sum } from "@/lib/crm"
import type { CoursePay, CoursePayment } from "@/lib/types"

const two = (n: number) => String(n).padStart(2, "0")
/** 13.01.2027 */
export const dateText = (ms: number) => {
  const d = new Date(ms)
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`
}
export const priceText = (p: CoursePay) => (p.monthly ? `${sum(p.price)} / oy` : sum(p.price))
/** 8600 1234 5678 9012 */
export const cardText = (n: string) =>
  n
    .replace(/\D/g, "")
    .slice(0, 16)
    .replace(/(.{4})(?=.)/g, "$1 ")

export const PAY_STATUS: Record<CoursePayment["status"], { label: string; tone: "green" | "amber" | "red" | "muted" }> = {
  pending: { label: "Tekshirilmoqda", tone: "amber" },
  paid: { label: "To'langan", tone: "green" },
  rejected: { label: "Rad etilgan", tone: "red" },
  void: { label: "Bekor qilingan", tone: "muted" },
}
