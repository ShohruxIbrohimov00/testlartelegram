import { useRef, useState, type ReactNode } from "react"
import {
  AlertCircle, ArrowDown, ArrowUp, BookOpenText, Cable, CircleDot, Layers, Lightbulb,
  ListChecks, PenLine, Plus, TextCursorInput, Trash2, X,
} from "lucide-react"
import { Rich } from "@/components/Rich"
import { Bubble } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Tabs } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { LETTERS } from "@/lib/exam"
import { convertQuestion, kindOf, questionProblem, QUESTION_TYPES, splitCloze, syncGaps } from "@/lib/questions"
import type { Gap, Question, QType, SubQuestion } from "@/lib/types"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"

export const TYPE_ICON: Record<QType, ReactNode> = {
  single: <CircleDot size={18} />,
  multi: <ListChecks size={18} />,
  text: <PenLine size={18} />,
  cloze: <TextCursorInput size={18} />,
  passage: <BookOpenText size={18} />,
  match: <Cable size={18} />,
  card: <Layers size={18} />,
  essay: <PenLine size={18} />,
}

const TYPE_OPTIONS = QUESTION_TYPES.map((t) => ({ value: t.type, label: t.label, hint: t.hint, icon: TYPE_ICON[t.type] }))

const HINT_CHIPS = ["Faqat son yozing", "Bitta so'z bilan yozing", "Oddiy kasr: 3/4", "O'nli kasr: 0,5", "Birlik yozilmaydi"]

/* ======================= Umumiy bo'laklar ======================= */

function Label({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <span className="text-[13px] font-semibold text-hint">{children}</span>
      {aside}
    </div>
  )
}

function AddRow({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-hint transition-colors hover:border-pen/40 hover:text-pen"
    >
      <Plus size={16} /> {children}
    </button>
  )
}

function RemoveBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-hint transition-colors hover:bg-danger/10 hover:text-danger"
    >
      <X size={17} />
    </button>
  )
}

/** Variantlar: chapdagi doiracha/kvadratcha — to'g'ri javobni belgilash */
function OptionRows({
  options,
  correct,
  multi,
  min,
  onChange,
  onCorrect,
  size = "md",
}: {
  options: string[]
  correct: number[]
  multi?: boolean
  min: number
  onChange: (opts: string[], correct: number[]) => void
  onCorrect: (i: number) => void
  size?: "md" | "sm"
}) {
  const remove = (i: number) => {
    const opts = options.filter((_, k) => k !== i)
    const corr = correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c))
    onChange(opts, corr)
  }
  return (
    <div className="space-y-2">
      {options.map((o, j) => (
        <div key={j} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptic.select()
              onCorrect(j)
            }}
            aria-label={`${LETTERS[j]} variantni to'g'ri deb belgilash`}
            aria-pressed={correct.includes(j)}
            className="rounded-full active:scale-90"
          >
            <Bubble letter={LETTERS[j]} state={correct.includes(j) ? "correct" : "idle"} size={size === "sm" ? 34 : 40} square={multi} />
          </button>
          <Input
            className={size === "sm" ? "h-10 bg-card" : "h-11"}
            value={o}
            placeholder={`${LETTERS[j]} variant`}
            onChange={(e) => onChange(options.map((x, k) => (k === j ? e.target.value : x)), correct)}
          />
          {options.length > min && <RemoveBtn label={`${LETTERS[j]} variantni o'chirish`} onClick={() => remove(j)} />}
        </div>
      ))}
      {options.length < 8 && <AddRow onClick={() => onChange([...options, ""], correct)}>Variant qo'shish</AddRow>}
    </div>
  )
}

/** Bir nechta to'g'ri yozilishi (masalan "5" va "besh") */
function AcceptList({
  values,
  onChange,
  placeholder,
  raised,
}: {
  values: string[]
  onChange: (v: string[]) => void
  placeholder: string
  /** kulrang blok ichida — maydon oq bo'lsin */
  raised?: boolean
}) {
  const list = values.length ? values : [""]
  return (
    <div className="space-y-2">
      {list.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            className={cn("h-11", raised && "bg-card")}
            value={v}
            placeholder={i === 0 ? placeholder : "Boshqa to'g'ri yozilishi"}
            onChange={(e) => onChange(list.map((x, k) => (k === i ? e.target.value : x)))}
          />
          {list.length > 1 && <RemoveBtn label="O'chirish" onClick={() => onChange(list.filter((_, k) => k !== i))} />}
        </div>
      ))}
      {list.length < 6 && (
        <button
          type="button"
          onClick={() => onChange([...list, ""])}
          className="px-1 text-[13px] font-semibold text-pen"
        >
          + Boshqa to'g'ri yozilishi
        </button>
      )}
    </div>
  )
}

function HintField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>Javob formati izohi (majburiy)</Label>
      <Input
        className="h-11"
        value={value}
        maxLength={300}
        placeholder="Masalan: Faqat son yozing, birlik kerak emas"
        aria-invalid={!value.trim()}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {HINT_CHIPS.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => onChange(h)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors",
              value === h ? "border-pen bg-pen-soft text-pen" : "border-line text-hint hover:text-ink",
            )}
          >
            {h}
          </button>
        ))}
      </div>
    </div>
  )
}

function MathPreview({ text }: { text: string }) {
  if (!text.includes("$")) return null
  return (
    <div className="rounded-2xl border border-line px-4 py-3">
      <Rich>{text}</Rich>
    </div>
  )
}

/* ======================= Turlar bo'yicha ======================= */

function ChoiceEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  const multi = kindOf(q) === "multi"
  const opts = q.options ?? []
  const correct = multi ? (q.corrects ?? []) : q.correct >= 0 ? [q.correct] : []
  return (
    <>
      <Textarea className="min-h-20" placeholder="Savol matni. Formula: $x^2 + 1$" value={q.text} onChange={(e) => set({ text: e.target.value })} />
      <MathPreview text={q.text} />
      <Label>{multi ? "Variantlar · to'g'rilarini belgilang (bir nechta)" : "Variantlar · to'g'risini belgilang"}</Label>
      <OptionRows
        options={opts}
        correct={correct}
        multi={multi}
        min={multi ? 3 : 2}
        onChange={(o, c) => set(multi ? { options: o, corrects: c } : { options: o, correct: c[0] ?? -1 })}
        onCorrect={(j) =>
          multi
            ? set({ corrects: correct.includes(j) ? correct.filter((x) => x !== j) : [...correct, j].sort((a, b) => a - b) })
            : set({ correct: j })
        }
      />
    </>
  )
}

function TextEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  return (
    <>
      <Textarea className="min-h-20" placeholder="Savol matni" value={q.text} onChange={(e) => set({ text: e.target.value })} />
      <MathPreview text={q.text} />
      <Label>To'g'ri javob</Label>
      <AcceptList values={q.accept ?? []} onChange={(accept) => set({ accept })} placeholder="Masalan: 12" />
      <p className="px-1 text-xs leading-relaxed text-hint">
        Katta-kichik harf, ortiqcha bo'sh joy va apostrof turi (o' / o‘) farq qilmaydi. Sonlarda 0,5 va 0.5 bir xil hisoblanadi.
      </p>
      <HintField value={q.hint ?? ""} onChange={(hint) => set({ hint })} />
    </>
  )
}

function ClozeEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const gaps = q.gaps ?? []
  const [mode, setMode] = useState<"select" | "typed">(gaps.length && gaps.every((g) => !g.options) ? "typed" : "select")
  const { parts } = splitCloze(q.text)

  const setText = (text: string) => set({ text, gaps: syncGaps(text, gaps, mode === "typed") })

  const insertGap = () => {
    const el = ref.current
    const t = q.text
    const at = el ? el.selectionStart : t.length
    const before = t.slice(0, at)
    const after = t.slice(el ? el.selectionEnd : at)
    const ins = (before && !before.endsWith(" ") ? " " : "") + "...." + (after.startsWith(" ") ? "" : " ")
    setText(before + ins + after)
    requestAnimationFrame(() => {
      el?.focus()
      const pos = (before + ins).length
      el?.setSelectionRange(pos, pos)
    })
  }

  const switchMode = (m: "select" | "typed") => {
    setMode(m)
    set({
      gaps: gaps.map((g): Gap => {
        if (m === "typed") return { correct: 0, accept: g.options && g.correct >= 0 ? [g.options[g.correct]] : (g.accept ?? [""]) }
        return g.options ? g : { correct: 0, options: [g.accept?.[0] ?? "", ""] }
      }),
    })
  }

  const setGap = (i: number, p: Partial<Gap>) => set({ gaps: gaps.map((g, k) => (k === i ? { ...g, ...p } : g)) })
  const ctx = (i: number) => {
    const a = parts[i].slice(-28).trimStart()
    const b = (parts[i + 1] ?? "").slice(0, 28).trimEnd()
    return { a: (parts[i].length > 28 ? "…" : "") + a, b: b + ((parts[i + 1] ?? "").length > 28 ? "…" : "") }
  }

  return (
    <>
      <Tabs
        value={mode}
        onChange={switchMode}
        items={[
          { value: "select", label: "Variantdan tanlash" },
          { value: "typed", label: "Yozib to'ldirish" },
        ]}
      />
      <Textarea
        ref={ref}
        className="min-h-32 text-[16px] leading-[1.8]"
        placeholder="Masalan: Alisher Navoiy .... yilda Hirotda tug'ilgan."
        value={q.text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-xs leading-snug text-hint">Bo'sh joy o'rniga to'rtta nuqta yozing: ....</p>
        <Button size="sm" variant="secondary" className="w-auto shrink-0" onClick={insertGap}>
          <Plus size={15} /> Bo'sh joy
        </Button>
      </div>

      {gaps.length > 0 && <Label>Bo'sh joylar · {gaps.length} ta</Label>}
      <div className="space-y-2.5">
        {gaps.map((g, i) => {
          const c = ctx(i)
          return (
            <div key={i} className="space-y-2.5 rounded-2xl bg-raised p-3">
              <p className="text-[13px] leading-snug text-hint">
                <span className="tabular mr-1.5 inline-grid h-5 min-w-5 place-items-center rounded-full bg-pen px-1 text-[11px] font-bold text-primary-fg">
                  {i + 1}
                </span>
                {c.a} <span className="rounded bg-marker/70 px-1 font-semibold text-ink">____</span> {c.b}
              </p>
              {g.options ? (
                <OptionRows
                  size="sm"
                  options={g.options}
                  correct={g.correct >= 0 ? [g.correct] : []}
                  min={2}
                  onChange={(o, cr) => setGap(i, { options: o, correct: cr[0] ?? -1 })}
                  onCorrect={(j) => setGap(i, { correct: j })}
                />
              ) : (
                <AcceptList raised values={g.accept ?? []} onChange={(accept) => setGap(i, { accept })} placeholder="To'g'ri javob" />
              )}
            </div>
          )
        })}
      </div>
      {mode === "typed" && gaps.length > 0 && <HintField value={q.hint ?? ""} onChange={(hint) => set({ hint })} />}
    </>
  )
}

function PassageEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  const items = q.items ?? []
  const setItem = (i: number, p: Partial<SubQuestion>) =>
    set({ items: items.map((it, k) => (k === i ? { ...it, ...p } : it)) })
  const words = (q.passage ?? "").trim() ? (q.passage ?? "").trim().split(/\s+/).length : 0
  return (
    <>
      <Input className="h-11" value={q.text} placeholder="Topshiriq: Matnni o'qing va savollarga javob bering." onChange={(e) => set({ text: e.target.value })} />
      <Label aside={<span className="tabular text-xs text-hint">{words} so'z</span>}>O'qish matni</Label>
      <Textarea
        className="min-h-56 text-[16px] leading-[1.7]"
        placeholder="Matnni shu yerga joylang. Xatboshilar orasida bo'sh qator qoldiring."
        value={q.passage ?? ""}
        onChange={(e) => set({ passage: e.target.value })}
      />
      <Label>Matnga savollar · {items.length} ta</Label>
      <div className="space-y-2.5">
        {items.map((it, i) => (
          <div key={i} className="space-y-2.5 rounded-2xl bg-raised p-3">
            <div className="flex items-start gap-2">
              <span className="tabular mt-2.5 grid h-6 min-w-6 place-items-center rounded-full bg-pen text-[12px] font-bold text-primary-fg">
                {i + 1}
              </span>
              <Textarea className="min-h-14 bg-card" placeholder="Savol" value={it.text} onChange={(e) => setItem(i, { text: e.target.value })} />
              {items.length > 1 && <RemoveBtn label={`${i + 1}-savolni o'chirish`} onClick={() => set({ items: items.filter((_, k) => k !== i) })} />}
            </div>
            <OptionRows
              size="sm"
              options={it.options}
              correct={it.correct >= 0 ? [it.correct] : []}
              min={2}
              onChange={(o, c) => setItem(i, { options: o, correct: c[0] ?? -1 })}
              onCorrect={(j) => setItem(i, { correct: j })}
            />
          </div>
        ))}
        {items.length < 15 && (
          <AddRow onClick={() => set({ items: [...items, { text: "", options: ["", "", ""], correct: -1 }] })}>Savol qo'shish</AddRow>
        )}
      </div>
    </>
  )
}

function MatchEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  const pairs = q.pairs ?? []
  const setPair = (i: number, p: Partial<{ left: string; right: string }>) =>
    set({ pairs: pairs.map((x, k) => (k === i ? { ...x, ...p } : x)), perm: undefined })
  return (
    <>
      <Input className="h-11" value={q.text} placeholder="Topshiriq: Mamlakatlarni poytaxtlari bilan ulang." onChange={(e) => set({ text: e.target.value })} />
      <Label>Juftliklar · {pairs.length} ta</Label>
      <div className="space-y-2">
        {pairs.map((p, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <Input className="h-11 min-w-0" value={p.left} placeholder="Chap" onChange={(e) => setPair(i, { left: e.target.value })} />
            <span className="shrink-0 text-hint" aria-hidden>
              <Cable size={16} />
            </span>
            <Input className="h-11 min-w-0" value={p.right} placeholder="O'ng" onChange={(e) => setPair(i, { right: e.target.value })} />
            {pairs.length > 2 && (
              <RemoveBtn label={`${i + 1}-juftni o'chirish`} onClick={() => set({ pairs: pairs.filter((_, k) => k !== i), perm: undefined })} />
            )}
          </div>
        ))}
        {pairs.length < 10 && <AddRow onClick={() => set({ pairs: [...pairs, { left: "", right: "" }], perm: undefined })}>Juft qo'shish</AddRow>}
      </div>
      <p className="px-1 text-xs leading-relaxed text-hint">Har qatorda to'g'ri juftlikni yozing. O'quvchiga o'ng ustun aralashtirib ko'rsatiladi.</p>
    </>
  )
}

function CardEditor({ q, set }: { q: Question; set: (p: Partial<Question>) => void }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Old tomoni</Label>
        <Textarea className="min-h-24" placeholder="Masalan: apple" value={q.text} onChange={(e) => set({ text: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label>Orqa tomoni</Label>
        <Textarea className="min-h-24" placeholder="Masalan: olma" value={q.back ?? ""} onChange={(e) => set({ back: e.target.value })} />
      </div>
    </div>
  )
}

/* ======================= Savol kartasi ======================= */

export function QuestionEditor({
  q,
  index,
  total,
  onChange,
  onRemove,
  onMove,
}: {
  q: Question
  index: number
  total: number
  onChange: (q: Question) => void
  onRemove: () => void
  onMove: (dir: -1 | 1) => void
}) {
  const t = kindOf(q)
  const set = (p: Partial<Question>) => onChange({ ...q, ...p })
  const problem = questionProblem(q)
  const [explain, setExplain] = useState(!!q.explain)
  const isCard = t === "card"

  return (
    <article className={cn("space-y-3 rounded-card bg-card p-4 shadow-card", problem && "ring-2 ring-warning/45")}>
      <div className="flex items-center gap-2">
        <span className="tabular text-[13px] font-semibold text-hint">
          {isCard ? `${index + 1}-karta` : `${index + 1}-savol`}
        </span>
        <div className="flex-1" />
        <Button size="icon-sm" variant="quiet" aria-label="Yuqoriga" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp size={15} />
        </Button>
        <Button size="icon-sm" variant="quiet" aria-label="Pastga" disabled={index === total - 1} onClick={() => onMove(1)}>
          <ArrowDown size={15} />
        </Button>
        <Button size="icon-sm" variant="danger-soft" aria-label={`${index + 1}-${isCard ? "kartani" : "savolni"} o'chirish`} onClick={onRemove}>
          <Trash2 size={15} />
        </Button>
      </div>

      {!isCard && (
        <Select<QType>
          size="sm"
          title="Savol turi"
          value={t}
          options={TYPE_OPTIONS}
          onChange={(nt) => nt !== t && onChange(convertQuestion(q, nt))}
        />
      )}

      {(t === "single" || t === "multi") && <ChoiceEditor q={q} set={set} />}
      {t === "text" && <TextEditor q={q} set={set} />}
      {t === "cloze" && <ClozeEditor q={q} set={set} />}
      {t === "passage" && <PassageEditor q={q} set={set} />}
      {t === "match" && <MatchEditor q={q} set={set} />}
      {t === "card" && <CardEditor q={q} set={set} />}

      {!isCard &&
        (explain ? (
          <div className="space-y-1.5">
            <Label aside={<RemoveBtn label="Izohni olib tashlash" onClick={() => (setExplain(false), set({ explain: undefined }))} />}>
              Izoh · test yopilgandan keyin ko'rinadi
            </Label>
            <Textarea className="min-h-16" placeholder="Nega shu javob to'g'ri?" value={q.explain ?? ""} onChange={(e) => set({ explain: e.target.value })} />
          </div>
        ) : (
          <button type="button" onClick={() => setExplain(true)} className="flex items-center gap-1.5 px-1 text-[13px] font-semibold text-hint hover:text-pen">
            <Lightbulb size={15} /> Izoh qo'shish
          </button>
        ))}

      {problem && (q.text.trim() || t === "passage" || t === "match") && (
        <p className="flex items-center gap-1.5 px-1 text-[13px] font-medium text-warning">
          <AlertCircle size={15} /> {problem}
        </p>
      )}
    </article>
  )
}

/** Yangi savol turini tanlash paneli */
export function TypePicker({ onPick }: { onPick: (t: QType) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 pb-4">
      {QUESTION_TYPES.map((m) => (
        <button
          key={m.type}
          type="button"
          onClick={() => {
            haptic.select()
            onPick(m.type)
          }}
          className="flex flex-col items-start gap-2 rounded-2xl border-2 border-line bg-card p-3.5 text-left transition-[border-color,transform] hover:border-pen/40 active:scale-[0.98]"
        >
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-pen-soft text-pen">{TYPE_ICON[m.type]}</span>
          <span>
            <span className="block text-[15px] font-semibold leading-tight">{m.label}</span>
            <span className="mt-0.5 block text-xs leading-snug text-hint">{m.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
