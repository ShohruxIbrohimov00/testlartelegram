import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { ArrowRight, Minus, Plus } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Bubble } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { QuestionEditor, TypePicker, TYPE_ICON } from "@/components/question/QuestionEditor"
import { LETTERS } from "@/lib/exam"
import { emptyQuestion, finalizeQuestion, questionProblem, QUESTION_TYPES } from "@/lib/questions"
import type { Question, QType } from "@/lib/types"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { useDraft } from "@/store/draft"

export function EditTest() {
  const navigate = useNavigate()
  const draft = useDraft()
  const isSheet = draft.mode === "sheet"

  const isCards = draft.mode === "cards"
  const [picker, setPicker] = useState(false)
  const unit = isCards ? "karta" : "savol"

  const upd = (i: number, q: Question) => draft.set({ questions: draft.questions.map((x, k) => (k === i ? q : x)) })
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= draft.questions.length) return
    const qs = [...draft.questions]
    ;[qs[i], qs[j]] = [qs[j], qs[i]]
    draft.set({ questions: qs })
  }
  const add = (t: QType) => {
    setPicker(false)
    const n = draft.questions.length
    draft.set({ questions: [...draft.questions, emptyQuestion(t)] })
    // yangi savolga aylantirib boramiz va matn maydoniga kursor qo'yamiz
    setTimeout(() => jump(n, true), 60)
  }

  const setCount = (n: number) => {
    const c = Math.max(1, Math.min(200, n))
    draft.set({ sheetCount: c, sheetKeys: Array.from({ length: c }, (_, i) => draft.sheetKeys[i] ?? -1) })
  }

  const invalid = isSheet
    ? draft.sheetKeys.filter((k) => k < 0).length
    : draft.questions.filter((q) => questionProblem(q)).length || (draft.questions.length === 0 ? 1 : 0)

  const next = () => {
    if (!isSheet) draft.set({ questions: draft.questions.map(finalizeQuestion) })
    navigate("/teacher/launch")
  }

  // Klaviatura (kompyuter): Ctrl+Enter — davom etish, Alt+N — yangi savol
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && invalid === 0) {
        e.preventDefault()
        next()
      } else if (e.altKey && (e.key === "n" || e.key === "N" || e.code === "KeyN") && !isSheet) {
        e.preventDefault()
        add(isCards ? "card" : (draft.questions[draft.questions.length - 1]?.type ?? "single"))
      }
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  })

  const aside = isSheet ? undefined : (
    <EditorAside
      count={draft.questions.length}
      unit={unit}
      problems={draft.questions.map((q) => !!questionProblem(q))}
      isCards={isCards}
      onJump={(i) => jump(i)}
      onAdd={add}
      invalid={invalid}
    />
  )

  return (
    <Screen
      wide={!isSheet}
      aside={aside}
      back="/teacher/new"
      title="Tekshirish"
      subtitle={
        isSheet
          ? "Varaq va kalitlarni ko'zdan kechiring."
          : isCards
            ? "Kartalarning old va orqa tomonini yozing."
            : "Savollarni ko'zdan kechiring, turini tanlang, kerak joyini tuzating."
      }
      bottom={
        <>
          {invalid > 0 && (
            <p className="text-center text-[13px] font-medium text-warning">
              {invalid} ta {isSheet ? "kalit" : unit} to'ldirilmagan
            </p>
          )}
          <Button size="lg" disabled={invalid > 0} onClick={next}>
            Davom etish <ArrowRight size={18} />
          </Button>
        </>
      }
    >
      <div className={cn("space-y-3 rounded-card bg-card p-4 shadow-card", !isSheet && "lg:hidden")}>
        <Field label="Test nomi">
          <Input value={draft.title} onChange={(e) => draft.set({ title: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          <Badge>{isSheet ? `${draft.sheetCount} ta kalit` : `${draft.questions.length} ta ${unit}`}</Badge>
          {isCards && <Badge tone="success">Flesh-kartalar</Badge>}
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
          {draft.questions.map((q, i) => (
            <div key={q.id} id={`q-${i}`} className="scroll-mt-6">
              <QuestionEditor
                q={q}
                index={i}
                total={draft.questions.length}
                onChange={(nq) => upd(i, nq)}
                onMove={(d) => move(i, d)}
                onRemove={() => draft.set({ questions: draft.questions.filter((_, k) => k !== i) })}
              />
            </div>
          ))}
          <Button size="lg" variant="secondary" className="lg:hidden" onClick={() => (isCards ? add("card") : setPicker(true))}>
            <Plus size={18} /> {isCards ? "Karta qo'shish" : "Savol qo'shish"}
          </Button>
          <Sheet open={picker} onClose={() => setPicker(false)} title="Savol turi" description="Keyin ham o'zgartirish mumkin.">
            <TypePicker onPick={add} />
          </Sheet>
        </>
      )}
    </Screen>
  )
}

/** Savolga o'tish (kompyuterdagi xarita va yangi savol uchun) */
function jump(i: number, focus = false) {
  const el = document.getElementById(`q-${i}`)
  if (!el) return
  el.scrollIntoView({ behavior: "smooth", block: "start" })
  if (focus) setTimeout(() => el.querySelector<HTMLElement>("textarea, input")?.focus({ preventScroll: true }), 350)
}

/** Kompyuterda o'ng ustun: nom, savollar xaritasi, tez qo'shish, davom etish */
function EditorAside({
  count,
  unit,
  problems,
  isCards,
  onJump,
  onAdd,
  invalid,
}: {
  count: number
  unit: string
  problems: boolean[]
  isCards: boolean
  onJump: (i: number) => void
  onAdd: (t: QType) => void
  invalid: number
}) {
  const draft = useDraft()
  return (
    <div className="hidden flex-col gap-4 lg:flex">
      <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
        <Field label="Test nomi">
          <Input value={draft.title} onChange={(e) => draft.set({ title: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          <Badge>{`${count} ta ${unit}`}</Badge>
          {isCards && <Badge tone="success">Flesh-kartalar</Badge>}
          {invalid > 0 && <Badge tone="warning">{invalid} tasi to'ldirilmagan</Badge>}
        </div>
      </div>

      {count > 0 && (
        <div className="rounded-card bg-card p-4 shadow-card">
          <h3 className="mb-3 text-[13px] font-semibold text-hint">{isCards ? "Kartalar" : "Savollar"} xaritasi</h3>
          <div className="grid max-h-[32dvh] grid-cols-8 gap-1.5 overflow-y-auto">
            {problems.map((bad, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onJump(i)}
                title={bad ? `${i + 1}: to'ldirilmagan` : `${i + 1}`}
                className={cn(
                  "tabular grid h-8 place-items-center rounded-lg text-[12.5px] font-semibold transition hover:ring-2 hover:ring-pen/40",
                  bad ? "bg-warning/15 text-warning" : "bg-success/12 text-success",
                )}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-card bg-card p-4 shadow-card">
        <h3 className="mb-3 text-[13px] font-semibold text-hint">Qo'shish</h3>
        {isCards ? (
          <Button variant="secondary" className="w-full" onClick={() => onAdd("card")}>
            <Plus size={17} /> Karta qo'shish
          </Button>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {QUESTION_TYPES.filter((m) => m.type !== "card").map((m) => (
              <button
                key={m.type}
                type="button"
                onClick={() => onAdd(m.type)}
                title={m.hint}
                className="flex items-center gap-2 rounded-xl bg-raised px-2.5 py-2 text-left text-[13px] font-semibold transition hover:bg-pen-soft hover:text-pen"
              >
                <span className="shrink-0 text-pen">{TYPE_ICON[m.type]}</span>
                <span className="truncate">{m.label}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 text-[12px] text-hint">
          <kbd className="rounded bg-raised px-1.5 py-0.5 font-sans">Alt + N</kbd> — yangi {unit},{" "}
          <kbd className="rounded bg-raised px-1.5 py-0.5 font-sans">Ctrl + Enter</kbd> — davom etish
        </p>
      </div>
    </div>
  )
}
