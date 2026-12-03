import { useNavigate } from "react-router-dom"
import { ArrowRight, Minus, Plus, Trash2 } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Badge } from "@/components/ui/badge"
import { Bubble } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { LETTERS } from "@/lib/exam"
import type { Question } from "@/lib/types"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { useDraft } from "@/store/draft"

const pad4 = (o: string[]) => Array.from({ length: 4 }, (_, k) => o[k] ?? "")

function finalize(q: Question): Question {
  const o = [...q.options]
  while (o.length > 2 && !o[o.length - 1].trim()) o.pop()
  return { ...q, text: q.text.trim(), options: o.map((s) => s.trim()) }
}

function qValid(q: Question) {
  const f = finalize(q)
  return f.text.length > 0 && f.options.length >= 2 && f.options.every(Boolean) && f.correct >= 0 && f.correct < f.options.length
}

export function EditTest() {
  const navigate = useNavigate()
  const draft = useDraft()
  const isSheet = draft.mode === "sheet"

  const upd = (i: number, patch: Partial<Question>) =>
    draft.set({ questions: draft.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)) })

  const setOpt = (i: number, j: number, val: string) => {
    const opts = pad4(draft.questions[i].options)
    opts[j] = val
    upd(i, { options: opts })
  }

  const addQuestion = () =>
    draft.set({
      questions: [
        ...draft.questions,
        { id: `n${Date.now().toString(36)}${draft.questions.length}`, text: "", options: ["", "", "", ""], correct: -1 },
      ],
    })

  const setCount = (n: number) => {
    const c = Math.max(1, Math.min(200, n))
    draft.set({ sheetCount: c, sheetKeys: Array.from({ length: c }, (_, i) => draft.sheetKeys[i] ?? -1) })
  }

  const invalid = isSheet
    ? draft.sheetKeys.filter((k) => k < 0).length
    : draft.questions.filter((q) => !qValid(q)).length || (draft.questions.length === 0 ? 1 : 0)

  const next = () => {
    if (!isSheet) draft.set({ questions: draft.questions.map(finalize) })
    navigate("/teacher/launch")
  }

  return (
    <Screen
      back="/teacher/new"
      title="Tekshirish"
      subtitle={isSheet ? "Varaq va kalitlarni ko'zdan kechiring." : "Savollarni ko'zdan kechiring, kerak joyini tuzating."}
      bottom={
        <>
          {invalid > 0 && (
            <p className="text-center text-[13px] font-medium text-warning">
              {invalid} ta {isSheet ? "kalit" : "savol"} to'ldirilmagan
            </p>
          )}
          <Button size="lg" disabled={invalid > 0} onClick={next}>
            Davom etish <ArrowRight size={18} />
          </Button>
        </>
      }
    >
      <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
        <Field label="Test nomi">
          <Input value={draft.title} onChange={(e) => draft.set({ title: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="primary">{draft.subject}</Badge>
          <Badge>{isSheet ? `${draft.sheetCount} ta kalit` : `${draft.questions.length} ta savol`}</Badge>
        </div>
      </div>

      {isSheet ? (
        <>
          <div className="overflow-hidden rounded-card bg-card p-2 shadow-card">
            {draft.sheetImage ? (
              <img src={draft.sheetImage} alt="Test varag'i" className="max-h-[55dvh] w-full rounded-2xl object-contain" />
            ) : (
              <p className="p-6 text-center text-sm text-hint">Rasm yo'q (PDF yuklangan).</p>
            )}
          </div>

          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[13px] font-semibold text-hint">Kalitlar</h2>
              <div className="flex items-center gap-1 rounded-full bg-card p-1 shadow-card">
                <Button size="icon-sm" variant="quiet" aria-label="Kamaytirish" onClick={() => setCount(draft.sheetCount - 1)}>
                  <Minus size={15} />
                </Button>
                <span className="tabular w-8 text-center text-sm font-bold">{draft.sheetCount}</span>
                <Button size="icon-sm" variant="quiet" aria-label="Ko'paytirish" onClick={() => setCount(draft.sheetCount + 1)}>
                  <Plus size={15} />
                </Button>
              </div>
            </div>
            <div className="overflow-hidden rounded-card bg-card shadow-card">
              {draft.sheetKeys.map((k, i) => (
                <div key={i} className="flex items-center justify-between border-b border-line px-4 py-2 last:border-0">
                  <span className={cn("tabular w-8 text-[17px] font-bold", k < 0 && "text-danger")}>{i + 1}</span>
                  <div className="flex gap-2">
                    {LETTERS.map((L, idx) => (
                      <button
                        key={L}
                        type="button"
                        aria-label={`${i + 1}-savol: ${L}`}
                        aria-pressed={k === idx}
                        onClick={() => {
                          haptic.select()
                          draft.set({ sheetKeys: draft.sheetKeys.map((x, n) => (n === i ? idx : x)) })
                        }}
                        className="rounded-full active:scale-90"
                      >
                        <Bubble letter={L} state={k === idx ? "correct" : "idle"} size={40} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <>
          {draft.questions.map((q, i) => {
            const opts = pad4(q.options)
            const ok = qValid(q)
            return (
              <article
                key={q.id}
                className={cn("space-y-3 rounded-card bg-card p-4 shadow-card", !ok && "ring-2 ring-warning/50")}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-hint">
                    {i + 1}-savol
                    {!ok && <span className="ml-2 text-warning">to'ldirilmagan</span>}
                  </span>
                  <Button
                    size="icon-sm"
                    variant="danger-soft"
                    aria-label={`${i + 1}-savolni o'chirish`}
                    onClick={() => draft.set({ questions: draft.questions.filter((_, k) => k !== i) })}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
                <Textarea
                  className="min-h-20"
                  placeholder="Savol matni. Formula: $x^2 + 1$"
                  value={q.text}
                  onChange={(e) => upd(i, { text: e.target.value })}
                />
                {q.text.includes("$") && (
                  <div className="rounded-2xl border border-line px-4 py-3">
                    <Rich>{q.text}</Rich>
                  </div>
                )}
                <div className="space-y-2">
                  {opts.map((o, j) => (
                    <div key={j} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          haptic.select()
                          upd(i, { correct: j })
                        }}
                        aria-label={`${LETTERS[j]} — to'g'ri javob`}
                        aria-pressed={q.correct === j}
                        className="rounded-full active:scale-90"
                      >
                        <Bubble letter={LETTERS[j]} state={q.correct === j ? "correct" : "idle"} size={40} />
                      </button>
                      <Input
                        className="h-11"
                        value={o}
                        placeholder={`${LETTERS[j]} variant`}
                        onChange={(e) => setOpt(i, j, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
                {q.correct < 0 && (
                  <p className="text-[13px] text-warning">To'g'ri javobni belgilash uchun harfni bosing.</p>
                )}
              </article>
            )
          })}
          <Button size="lg" variant="secondary" onClick={addQuestion}>
            <Plus size={18} /> Savol qo'shish
          </Button>
        </>
      )}
    </Screen>
  )
}
