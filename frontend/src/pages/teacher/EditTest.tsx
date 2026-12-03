import { useNavigate } from "react-router-dom"
import { ArrowRight, Minus, Plus, Trash2 } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Rich } from "@/components/Rich"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardText, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { LETTERS } from "@/lib/exam"
import type { Question } from "@/lib/types"
import { cn } from "@/lib/utils"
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
      title="Tekshirish va tahrirlash"
      subtitle={isSheet ? "Varaq va kalitlarni tekshiring" : "Savollarni ko'zdan kechiring, kerakli joyni tuzating"}
      actions={
        <Button disabled={invalid > 0} onClick={next}>
          Davom etish <ArrowRight size={18} />
        </Button>
      }
    >
      <Card className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <label className="text-sm font-semibold">Test nomi</label>
          <Input value={draft.title} onChange={(e) => draft.set({ title: e.target.value })} />
        </div>
        <div className="flex items-end gap-2">
          <Badge tone="primary">{draft.subject}</Badge>
          <Badge>{isSheet ? `${draft.sheetCount} ta kalit` : `${draft.questions.length} ta savol`}</Badge>
          {invalid > 0 && <Badge tone="warning">{invalid} ta to'ldirilmagan</Badge>}
        </div>
      </Card>

      {isSheet ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3 lg:sticky lg:top-6 lg:self-start">
            <CardTitle className="text-base">Test varag'i</CardTitle>
            {draft.sheetImage ? (
              <img src={draft.sheetImage} alt="" className="max-h-[70dvh] w-full rounded-xl object-contain" />
            ) : (
              <CardText>Rasm yo'q (PDF yuklangan).</CardText>
            )}
          </Card>
          <Card className="space-y-3 p-0">
            <div className="flex items-center justify-between px-4 pt-4">
              <CardTitle className="text-base">Kalitlar</CardTitle>
              <div className="flex items-center gap-2">
                <Button size="icon" variant="outline" onClick={() => setCount(draft.sheetCount - 1)}>
                  <Minus size={16} />
                </Button>
                <span className="w-8 text-center font-bold">{draft.sheetCount}</span>
                <Button size="icon" variant="outline" onClick={() => setCount(draft.sheetCount + 1)}>
                  <Plus size={16} />
                </Button>
              </div>
            </div>
            <div className="divide-y divide-border">
              {draft.sheetKeys.map((k, i) => (
                <div key={i} className="flex items-center justify-between px-4 py-2">
                  <span className={cn("w-10 text-lg font-bold", k < 0 && "text-danger")}>{i + 1}</span>
                  <div className="flex gap-2">
                    {LETTERS.map((L, idx) => (
                      <button
                        key={L}
                        onClick={() => draft.set({ sheetKeys: draft.sheetKeys.map((x, n) => (n === i ? idx : x)) })}
                        className={cn(
                          "h-10 w-10 rounded-full border text-sm font-semibold",
                          k === idx ? "border-success bg-success text-white" : "border-border",
                        )}
                      >
                        {L}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : (
        <>
          <section className="grid gap-3 xl:grid-cols-2">
            {draft.questions.map((q, i) => {
              const opts = pad4(q.options)
              const ok = qValid(q)
              return (
                <Card key={q.id} className={cn("space-y-3", !ok && "ring-2 ring-warning/60")}>
                  <div className="flex items-center justify-between">
                    <Badge tone={ok ? "success" : "warning"}>Savol {i + 1}</Badge>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => draft.set({ questions: draft.questions.filter((_, k) => k !== i) })}
                    >
                      <Trash2 size={18} className="text-danger" />
                    </Button>
                  </div>
                  <Textarea
                    className="min-h-20"
                    placeholder="Savol matni. Formula: $x^2 + 1$"
                    value={q.text}
                    onChange={(e) => upd(i, { text: e.target.value })}
                  />
                  {q.text.includes("$") && (
                    <div className="rounded-xl bg-surface p-3">
                      <Rich>{q.text}</Rich>
                    </div>
                  )}
                  <div className="space-y-2">
                    {opts.map((o, j) => (
                      <div key={j} className="flex items-center gap-2">
                        <button
                          onClick={() => upd(i, { correct: j })}
                          title="To'g'ri javob"
                          className={cn(
                            "grid h-10 w-10 shrink-0 place-items-center rounded-full border text-sm font-bold",
                            q.correct === j ? "border-success bg-success text-white" : "border-border",
                          )}
                        >
                          {LETTERS[j]}
                        </button>
                        <Input value={o} placeholder={`${LETTERS[j]} variant`} onChange={(e) => setOpt(i, j, e.target.value)} />
                      </div>
                    ))}
                  </div>
                  {q.correct < 0 && <p className="text-sm text-warning">To'g'ri javobni harfni bosib belgilang</p>}
                </Card>
              )
            })}
          </section>
          <Button variant="secondary" onClick={addQuestion}>
            <Plus size={18} /> Savol qo'shish
          </Button>
        </>
      )}
    </Screen>
  )
}