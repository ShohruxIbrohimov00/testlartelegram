import { useMemo, useRef, useState } from "react"
import { BookOpen, ClipboardList, Clock, Send } from "lucide-react"
import { AnswerArea, QuestionPrompt } from "@/components/question/QuestionView"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import type { ExamResponse } from "@/lib/api"
import { FORMATS, sectionRanges } from "@/lib/examFormats"
import { isAnswered } from "@/lib/questions"
import { haptic } from "@/lib/telegram"
import type { Answers, SafeQuestion } from "@/lib/types"
import { cn } from "@/lib/utils"
import { clock, isStub, useExamCore } from "./useExamCore"

/**
 * DTM va Milliy sertifikat: qog'oz imtihonga o'xshash — savollar kitobchasi + javoblar varaqasi
 * (raqam va A B C D doirachalari, ochiq savollarga javob katakchasi). Bloklar bo'yicha tablar.
 */
export function OmrRunner({
  resp,
  submit,
}: {
  resp: ExamResponse
  submit: (answers: Answers, left: number, seconds: number) => Promise<void>
}) {
  const test = resp.test
  const sections = test.sections ?? []
  const bank: SafeQuestion[] = resp.safeBank ?? []
  const ranges = useMemo(() => sectionRanges(sections), [sections])
  const { answers, setAnswer, remaining, finish, submitting } = useExamCore(resp, submit)
  const booklet = test.booklet ?? []
  const [view, setView] = useState<"booklet" | "sheet">(booklet.length ? "booklet" : "sheet")
  const [blk, setBlk] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const meta = FORMATS[test.format ?? "dtm"]

  const answeredIn = (i: number) => bank.slice(ranges[i][0], ranges[i][1]).filter((q) => isAnswered(q, answers[q.id])).length
  const answered = bank.filter((q) => isAnswered(q, answers[q.id])).length
  const low = remaining < 300

  // Faqat javob doirachalari bo'lsa, kompyuterda hamma blok bitta varaqda ko'rinadi
  const allBlocks = booklet.length === 0 && bank.every((q) => isStub(q.text))

  const go = (i: number) => {
    setBlk(i)
    setView("sheet")
    const whole = document.getElementById(`blok-${i}`)
    if (whole?.offsetParent) return whole.scrollIntoView({ behavior: "smooth" })
    top.current?.scrollIntoView()
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#e9eef5] text-[#0f172a] dark:bg-[#0b1220] dark:text-[#e2e8f0]">
      <header className="sticky top-0 z-20 bg-[#123a7a] text-white shadow-md">
        <div className="mx-auto flex max-w-[760px] lg:max-w-[2400px] lg:px-8 items-center gap-3 px-4 py-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-white text-[11px] font-black text-[#123a7a]">
            {test.format === "cert" ? "MS" : "DTM"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-bold leading-tight">{test.title}</div>
            <div className="text-[11px] uppercase tracking-wider opacity-75">{meta.name}</div>
          </div>
          <div className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[17px] font-bold tabular", low ? "animate-pulse bg-red-600" : "bg-white/15")}>
            <Clock size={15} /> {clock(remaining)}
          </div>
        </div>
        <div className="no-scrollbar mx-auto flex max-w-[760px] lg:max-w-[2400px] lg:px-8 gap-1 overflow-x-auto px-3 pb-2">
          {sections.map((s, i) => (
            <button
              key={s.id}
              onClick={() => go(i)}
              className={cn(
                "shrink-0 rounded-md px-3 py-1.5 text-left text-[12px] leading-tight",
                view === "sheet" && blk === i ? "bg-white text-[#123a7a]" : "bg-white/10 text-white/90",
              )}
            >
              <div className="max-w-[150px] truncate font-semibold">{s.title}</div>
              <div className="tabular opacity-75">
                {answeredIn(i)}/{s.count}
                {s.weight ? ` · ${s.weight} b` : ""}
              </div>
            </button>
          ))}
        </div>
      </header>

      <div ref={top} />
      {booklet.length > 0 && (
        <div className="mx-auto flex w-full max-w-[760px] gap-2 px-4 pt-3 lg:hidden">
          {(
            [
              ["booklet", "Savollar kitobchasi", <BookOpen size={16} key="b" />],
              ["sheet", "Javoblar varaqasi", <ClipboardList size={16} key="s" />],
            ] as const
          ).map(([v, label, icon]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-[14px] font-semibold",
                view === v ? "border-[#123a7a] bg-[#123a7a] text-white" : "border-[#c7d2e3] bg-white text-[#123a7a] dark:bg-transparent",
              )}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      )}

      <main className={cn("mx-auto w-full max-w-[760px] lg:max-w-[2400px] lg:px-8 flex-1 px-4 pb-28 pt-3", booklet.length > 0 && "lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-6")}>
        {booklet.length > 0 && (
          <div className={cn("space-y-3 lg:block", view !== "booklet" && "hidden")}>
            {booklet.map((u, i) => (
              <figure key={u} className="overflow-hidden rounded-md bg-white shadow">
                <img src={u} alt={`${i + 1}-sahifa`} className="w-full" loading="lazy" />
                <figcaption className="border-t border-[#e2e8f0] py-1 text-center text-[12px] text-[#64748b]">{i + 1}-sahifa</figcaption>
              </figure>
            ))}
          </div>
        )}
        {allBlocks && (
          <div className="hidden gap-6 lg:block lg:columns-2 2xl:columns-3">
            {sections.map((x, i) => (
              <div key={x.id} id={`blok-${i}`} className="mb-6 scroll-mt-32 break-inside-avoid">
                <SheetBlock
                  index={i}
                  title={x.title}
                  intro={x.intro}
                  from={ranges[i][0]}
                  qs={bank.slice(ranges[i][0], ranges[i][1])}
                  answers={answers}
                  onAnswer={setAnswer}
                />
              </div>
            ))}
          </div>
        )}
        {/* Kompyuterda kitobcha va varaqa yonma-yon */}
        <div className={cn(allBlocks && "lg:hidden", booklet.length > 0 && "lg:sticky lg:top-[124px] lg:block lg:max-h-[calc(100dvh-210px)] lg:overflow-y-auto", view !== "sheet" && "hidden")}>
          <SheetBlock
            index={blk}
            title={sections[blk]?.title ?? ""}
            intro={sections[blk]?.intro}
            from={ranges[blk]?.[0] ?? 0}
            qs={bank.slice(ranges[blk]?.[0] ?? 0, ranges[blk]?.[1] ?? 0)}
            answers={answers}
            onAnswer={setAnswer}
            full={booklet.length === 0}
          />
          {blk < sections.length - 1 && (
            <Button variant="outline" className="mt-3 w-full" onClick={() => go(blk + 1)}>
              Keyingi blok: {sections[blk + 1].title}
            </Button>
          )}
        </div>
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#c7d2e3] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-white/10 dark:bg-[#0b1220]/95">
        <div className="mx-auto flex max-w-[760px] lg:max-w-[2400px] lg:px-8 items-center gap-3 px-4 py-2.5">
          <div className="flex-1 text-[13px]">
            <div className="font-semibold tabular">
              {answered} / {bank.length} belgilandi
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[#e2e8f0] dark:bg-white/10">
              <div className="h-full bg-[#123a7a] dark:bg-sky-400" style={{ width: `${bank.length ? (answered / bank.length) * 100 : 0}%` }} />
            </div>
          </div>
          <Button onClick={() => setConfirm(true)} loading={submitting} className="bg-[#123a7a]">
            <Send size={16} /> Yakunlash
          </Button>
        </div>
      </footer>

      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Imtihonni yakunlaysizmi?"
        description={
          answered < bank.length
            ? `${bank.length - answered} ta savol belgilanmagan. Yakunlagandan keyin javoblarni o'zgartirib bo'lmaydi.`
            : "Barcha savollar belgilandi. Yakunlagandan keyin javoblarni o'zgartirib bo'lmaydi."
        }
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button variant="quiet" size="lg" onClick={() => setConfirm(false)}>
              Qaytish
            </Button>
            <Button size="lg" loading={submitting} onClick={finish}>
              Yakunlash
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2 pb-3">
          {sections.map((s, i) => (
            <div key={s.id} className="rounded-xl bg-raised p-2.5 text-[13px]">
              <div className="truncate font-semibold">{s.title}</div>
              <div className={cn("tabular", answeredIn(i) < s.count ? "text-warning" : "text-success")}>
                {answeredIn(i)} / {s.count}
              </div>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}

function SheetBlock({
  index,
  title,
  intro,
  from,
  qs,
  answers,
  onAnswer,
  full,
}: {
  /** Kitobcha yo'q — varaqa ekranni to'ldiradi */
  full?: boolean
  index: number
  title: string
  intro?: string
  from: number
  qs: SafeQuestion[]
  answers: Answers
  onAnswer: (id: string, a: any) => void
}) {
  return (
    <section className="overflow-hidden rounded-md border border-[#c7d2e3] bg-white shadow-sm dark:border-white/10 dark:bg-[#111a2b]">
      <div className="border-b-2 border-[#123a7a] bg-[#f1f5fb] px-4 py-2.5 dark:bg-white/5">
        <div className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#123a7a] dark:text-sky-300">
          Javoblar varaqasi · {index + 1}-blok
        </div>
        <div className="text-[15px] font-bold">{title}</div>
        <div className="text-[12px] text-[#64748b]">
          {from + 1}–{from + qs.length} savollar
        </div>
      </div>
      {intro && <p className="whitespace-pre-line border-b border-[#e2e8f0] px-4 py-2 text-[14px] dark:border-white/10">{intro}</p>}
      <div className={cn("grid grid-cols-1 divide-y divide-[#e2e8f0] sm:grid-cols-2 sm:divide-y-0 dark:divide-white/10", full && "xl:grid-cols-4")}>
        {qs.map((q, i) => {
          const n = from + i + 1
          const a = answers[q.id]
          if (!isStub(q.text))
            return (
              <div key={q.id} className="space-y-2 px-4 py-3 sm:col-span-2 sm:border-b sm:border-[#e2e8f0] dark:sm:border-white/10">
                <div className="flex gap-2">
                  <span className="font-mono text-[15px] font-bold text-[#123a7a] dark:text-sky-300">{n}.</span>
                  <QuestionPrompt q={q} className="text-[16px] font-medium" />
                </div>
                <AnswerArea q={q} value={a} onChange={(v) => onAnswer(q.id, v)} />
              </div>
            )
          if (q.type === "text")
            return (
              <label key={q.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-8 text-right font-mono text-[15px] font-bold tabular">{n}</span>
                <input
                  value={a?.t ?? ""}
                  onChange={(e) => onAnswer(q.id, e.target.value ? { t: e.target.value } : undefined)}
                  maxLength={300}
                  autoComplete="off"
                  placeholder="javob"
                  className="h-10 min-w-0 flex-1 rounded border-2 border-[#9fb1cc] bg-[#fbfdff] px-2 font-mono text-[16px] tracking-wide outline-none focus:border-[#123a7a] dark:bg-transparent"
                />
              </label>
            )
          return (
            <div key={q.id} className="flex items-center gap-3 px-4 py-2">
              <span className="w-8 text-right font-mono text-[15px] font-bold tabular">{n}</span>
              <div className="flex gap-2.5">
                {(q.options ?? []).map((o, j) => {
                  const on = a?.c === j
                  return (
                    <button
                      key={j}
                      onClick={() => {
                        haptic.select()
                        onAnswer(q.id, on ? undefined : { c: j })
                      }}
                      aria-label={`${n}-savol ${o}`}
                      className={cn(
                        "grid h-9 w-9 place-items-center rounded-full border-2 text-[13px] font-bold transition-colors",
                        on ? "border-[#0f172a] bg-[#0f172a] text-white dark:border-white dark:bg-white dark:text-[#0b1220]" : "border-[#7b8fb0] text-[#5b6f91]",
                      )}
                    >
                      {o.length <= 2 ? o : o[0]}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
