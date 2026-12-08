import { Lightbulb } from "lucide-react"
import { Rich } from "@/components/Rich"
import { Badge } from "@/components/ui/badge"
import { ChoiceList } from "./ChoiceList"
import { Cloze } from "./Cloze"
import { Match } from "./Match"
import { PassageItems, PassageText } from "./Passage"
import { TextAnswer } from "./TextAnswer"
import { correctAnswer, gradeQuestion, kindOf, TYPE_META } from "@/lib/questions"
import type { Answer, Question, QType, SafeQuestion } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Savol turi belgisi (bir nechta javob, yozma ...) — o'quvchi nimani kutish kerakligini darrov ko'rsin */
export function TypeBadge({ type, className }: { type: QType; className?: string }) {
  if (type === "single" || type === "card") return null
  const text: Record<string, string> = {
    multi: "Bir nechta javob",
    text: "Yozma javob",
    cloze: "To'ldiring",
    passage: "Matn bilan ishlash",
    match: "Juftlarni ulang",
  }
  return (
    <Badge tone="primary" className={className}>
      {text[type] ?? TYPE_META[type as keyof typeof TYPE_META]?.label}
    </Badge>
  )
}

/** Savol matni (cloze'da matnning o'zi javob maydoni, shuning uchun alohida chiqmaydi) */
export function QuestionPrompt({ q, className }: { q: SafeQuestion; className?: string }) {
  if (q.type === "cloze") return null
  return <Rich className={cn("text-[21px] font-semibold leading-snug tracking-[-0.015em]", className)}>{q.text}</Rich>
}

/**
 * Savolning javob qismi — turga qarab.
 * review berilsa — tahlil ko'rinishi (o'zgartirib bo'lmaydi).
 */
export function AnswerArea({
  q,
  value,
  onChange,
  order,
  review,
}: {
  q: SafeQuestion
  value?: Answer
  onChange?: (a: Answer | undefined) => void
  /** variantlar aralashtirilgan tartibi (single/multi) */
  order?: number[]
  review?: Question
}) {
  const g = review ? gradeQuestion(review, value) : null
  const right = review ? correctAnswer(review) : null

  switch (q.type) {
    case "single":
      return (
        <ChoiceList
          options={q.options ?? []}
          order={order}
          selected={value?.c !== undefined ? [value.c] : []}
          onToggle={(o) => onChange?.(value?.c === o ? undefined : { c: o })}
          review={right?.c !== undefined ? [right.c] : undefined}
        />
      )
    case "multi":
      return (
        <div className="space-y-2.5">
          {!review && <p className="px-1 text-[13px] font-medium text-hint">Barcha to'g'ri javoblarni belgilang.</p>}
          <ChoiceList
            multi
            options={q.options ?? []}
            order={order}
            selected={value?.m ?? []}
            onToggle={(o) => {
              const cur = value?.m ?? []
              const next = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o].sort((a, b) => a - b)
              onChange?.(next.length ? { m: next } : undefined)
            }}
            review={right?.m}
          />
        </div>
      )
    case "text":
      return (
        <TextAnswer
          value={value?.t ?? ""}
          hint={q.hint}
          onChange={(t) => onChange?.(t ? { t } : undefined)}
          review={review && g ? { accept: review.accept ?? [], ok: g.got === g.max } : undefined}
        />
      )
    case "cloze":
      return (
        <Cloze
          text={q.text}
          gaps={q.gaps ?? []}
          values={value?.g ?? []}
          hint={q.hint}
          onChange={(gs) => onChange?.(gs.some((x) => x !== "") ? { g: gs } : undefined)}
          review={review && g ? { gaps: review.gaps ?? [], parts: g.parts } : undefined}
        />
      )
    case "passage":
      return (
        <PassageItems
          items={q.items ?? []}
          values={value?.m ?? []}
          onChange={(m) => onChange?.(m.some((x) => x >= 0) ? { m } : undefined)}
          review={review && g ? { corrects: (review.items ?? []).map((it) => it.correct), parts: g.parts } : undefined}
        />
      )
    case "essay":
      return <EssayBox value={value?.t ?? ""} words={q.words} onChange={(t) => onChange?.(t ? { t } : undefined)} readOnly={!!review} />
    case "match":
      return (
        <Match
          lefts={q.lefts ?? []}
          rights={q.rights ?? []}
          values={value?.m ?? []}
          onChange={(m) => onChange?.(m.some((x) => x >= 0) ? { m } : undefined)}
          review={review && g && right?.m ? { correct: right.m, parts: g.parts } : undefined}
        />
      )
  }
  return null
}

/** Test yopilgandan keyin o'qituvchi izohi */
export function Explain({ text }: { text?: string }) {
  if (!text) return null
  return (
    <div className="flex items-start gap-2.5 rounded-2xl bg-marker/25 px-3.5 py-3">
      <Lightbulb size={17} className="mt-0.5 shrink-0 text-warning" />
      <Rich className="min-w-0 flex-1 text-[15px]">{text}</Rich>
    </div>
  )
}

/** Natija tahlilidagi bitta savol kartasi */
export function ReviewCard({ q, index, answer, safe }: { q: Question; index: number; answer?: Answer; safe: SafeQuestion }) {
  const g = gradeQuestion(q, answer)
  const t = kindOf(q)
  const status =
    !answer ? (
      <Badge>Javobsiz</Badge>
    ) : g.got === g.max ? (
      <Badge tone="success">To'g'ri{g.max > 1 ? ` · ${g.got}/${g.max}` : ""}</Badge>
    ) : g.got > 0 ? (
      <Badge tone="warning">
        Qisman · {g.got}/{g.max}
      </Badge>
    ) : (
      <Badge tone="danger">Xato{g.max > 1 ? ` · 0/${g.max}` : ""}</Badge>
    )
  return (
    <article className="space-y-3 rounded-card bg-card p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="tabular text-[13px] font-semibold text-hint">{index + 1}-savol</span>
          <TypeBadge type={t} />
        </span>
        {status}
      </div>
      {t === "passage" && q.passage && <PassageText text={q.passage} flat collapsed />}
      {t !== "cloze" && <Rich className="text-[17px] font-semibold leading-snug">{q.text}</Rich>}
      <AnswerArea q={safe} value={answer} review={q} />
      <Explain text={q.explain} />
    </article>
  )
}

export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0)

/** Insho (Writing): katta matn maydoni va so'z hisoblagich */
export function EssayBox({
  value,
  words,
  onChange,
  readOnly,
  className,
}: {
  value: string
  words?: number
  onChange?: (t: string) => void
  readOnly?: boolean
  className?: string
}) {
  const n = wordCount(value)
  return (
    <div className={cn("space-y-1.5", className)}>
      <textarea
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange?.(e.target.value)}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        placeholder={readOnly ? "" : "Javobingizni shu yerga yozing..."}
        className="min-h-[300px] w-full resize-y rounded-xl border border-line bg-card p-3 text-[16px] leading-relaxed outline-none focus:border-pen"
      />
      <div className={cn("text-right text-[13px] tabular", words && n < words ? "text-hint" : "text-success")}>
        Words: {n}
        {words ? ` / ${words}` : ""}
      </div>
    </div>
  )
}
