import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { ExamResponse } from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { Answer, Answers } from "@/lib/types"

/**
 * Imtihon ishlashning umumiy mantig'i: javoblar, server taymeri, oraliq saqlash, chiqishlarni sanash, topshirish.
 * (Oddiy Runner bilan bir xil qoidalar — vaqtni server hisoblaydi.)
 */
export function useExamCore(
  resp: Pick<ExamResponse, "test" | "session" | "serverNow" | "endsAt">,
  submit: (answers: Answers, left: number, seconds: number) => Promise<void>,
) {
  const test = resp.test
  const [answers, setAnswers] = useState<Answers>(resp.session?.answers ?? {})
  const [left, setLeft] = useState(resp.session?.left ?? 0)
  const [clockOffset] = useState(() => (resp.serverNow ? resp.serverNow - Date.now() : 0))
  const [now, setNow] = useState(Date.now())
  const [openedAt] = useState(() => Date.now())
  const [submitting, setSubmitting] = useState(false)
  const answersRef = useRef(answers)
  answersRef.current = answers
  const leftRef = useRef(left)
  leftRef.current = left
  const doneRef = useRef(false)

  const deadline = resp.endsAt || (test.startedAt ?? now) + test.durationMin * 60000
  const serverNow = now + clockOffset
  const remaining = Math.max(0, Math.ceil((deadline - serverNow) / 1000))

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveProgress = useCallback(() => {
    if (doneRef.current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      api.saveProgress(test.id, answersRef.current, leftRef.current).catch(() => {})
    }, 800)
  }, [test.id])

  useEffect(() => {
    const h = () => {
      if (document.hidden && !doneRef.current) setLeft((l) => l + 1)
    }
    document.addEventListener("visibilitychange", h)
    return () => document.removeEventListener("visibilitychange", h)
  }, [])
  useEffect(() => {
    saveProgress()
  }, [left, saveProgress])

  const setAnswer = useCallback(
    (id: string, a: Answer | undefined) => {
      setAnswers((cur) => {
        const next = { ...cur }
        if (a) next[id] = a
        else delete next[id]
        answersRef.current = next
        return next
      })
      saveProgress()
    },
    [saveProgress],
  )

  const finish = useCallback(async () => {
    if (doneRef.current) return
    doneRef.current = true
    setSubmitting(true)
    try {
      await submit(answersRef.current, leftRef.current, Math.floor((Date.now() - openedAt) / 1000))
      haptic.success()
    } catch (e: any) {
      if (e instanceof api.ApiError && e.status === 409) {
        toast.warning(e.message)
        setTimeout(() => window.location.reload(), 1200)
        return
      }
      doneRef.current = false
      setSubmitting(false)
      toast.error("Javoblar yuborilmadi", e?.message || "Internetni tekshirib, qayta urinib ko'ring")
    }
  }, [submit, openedAt])

  useEffect(() => {
    if (remaining === 0 && !doneRef.current) finish()
  }, [remaining, finish])

  return { answers, setAnswer, remaining, serverNow, finish, submitting }
}

/** "N-savol" — kalit bilan yaratilgan (matni kitobchada) savol */
export const isStub = (text: string) => /^(\d+-savol|Вопрос \d+)$/.test(text.trim())

export const clock = (sec: number) => {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const p = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`
}
