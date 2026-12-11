import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, m as motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from "motion/react"
import { Check, RotateCcw, Shuffle, Repeat2, X, PartyPopper } from "lucide-react"
import { Rich } from "@/components/Rich"
import { Button } from "@/components/ui/button"
import { seededShuffle } from "@/lib/exam"
import { haptic } from "@/lib/telegram"
import { cn } from "@/lib/utils"

export interface FlashCard {
  id: string
  front: string
  back: string
}

interface Saved {
  known: string[]
  reverse: boolean
  /** karta ID -> «Takrorlash» bosilgan marta (o'qituvchi tahlili uchun) */
  hard: Record<string, number>
}

const load = (key: string): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null")
    if (v && Array.isArray(v.known)) return { known: v.known, reverse: !!v.reverse, hard: v.hard && typeof v.hard === "object" ? v.hard : {} }
  } catch {
    /* buzilgan — boshidan */
  }
  return { known: [], reverse: false, hard: {} }
}

/** Shu qurilmada o'rganilgan kartalar soni (kutubxona ro'yxati uchun) */
export function knownCount(storageKey: string): number {
  return load(storageKey).known.length
}

/**
 * Flesh-kartalar. O'rganish holati shu qurilmada (localStorage) saqlanadi va
 * o'qituvchi tahlili uchun serverga yuboriladi (onProgress).
 *  - bosish yoki "Bo'sh joy" — aylantirish
 *  - o'ngga surish / "Bilaman" — karta o'rganildi
 *  - chapga surish / "Takrorlash" — karta navbatning oxiriroqqa qaytadi
 */
export function Flashcards({
  cards,
  storageKey,
  onProgress,
}: {
  cards: FlashCard[]
  storageKey: string
  /** Holat o'zgarganda (debounce bilan) — serverga yuborish uchun */
  onProgress?: (p: { known: string[]; hard: Record<string, number>; open?: boolean }) => void
}) {
  const reduce = useReducedMotion()
  const [saved, setSaved] = useState<Saved>(() => load(storageKey))
  const [queue, setQueue] = useState<string[]>(() => {
    const known = new Set(load(storageKey).known)
    return cards.map((c) => c.id).filter((id) => !known.has(id))
  })
  const [flipped, setFlipped] = useState(false)
  const [again, setAgain] = useState(0)
  const [skipped, setSkipped] = useState<string[]>([])
  const [exit, setExit] = useState<1 | -1>(1)

  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const known = useMemo(() => new Set(saved.known.filter((id) => byId.has(id))), [saved.known, byId])

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(saved))
  }, [saved, storageKey])

  // Sessiya ochilgani (bir marta)
  useEffect(() => {
    onProgress?.({ known: saved.known, hard: saved.hard, open: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Serverga: 1.5 s jim bo'lgach yuboriladi (har bosishda emas). Orqaga qaytilsa yoki ilova
  // yopilsa — kutib turgan holat darhol yuboriladi (aks holda oxirgi kartalar o'qituvchiga yetmasdi).
  const pending = useRef<{ known: string[]; hard: Record<string, number> } | null>(null)
  const sendRef = useRef(onProgress)
  sendRef.current = onProgress
  const flush = useCallback(() => {
    const p = pending.current
    pending.current = null
    if (p) sendRef.current?.(p)
  }, [])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false // ochilish alohida yuborilgan
      return
    }
    if (!sendRef.current) return
    pending.current = { known: saved.known, hard: saved.hard }
    const t = setTimeout(flush, 1500)
    return () => clearTimeout(t)
  }, [saved.known, saved.hard, flush])
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush()
    }
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", flush)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("pagehide", flush)
      flush() // sahifadan chiqildi
    }
  }, [flush])

  const cur = queue[0] ? byId.get(queue[0]) : undefined
  const front = cur ? (saved.reverse ? cur.back : cur.front) : ""
  const back = cur ? (saved.reverse ? cur.front : cur.back) : ""

  const answer = useCallback(
    (ok: boolean) => {
      if (!cur) return
      setExit(ok ? 1 : -1)
      if (ok) {
        haptic.success()
        setSaved((s) => ({ ...s, known: Array.from(new Set([...s.known, cur.id])) }))
        setQueue((q) => q.slice(1))
      } else {
        haptic.warning()
        setAgain((n) => n + 1)
        setSaved((s) => ({ ...s, hard: { ...s.hard, [cur.id]: (s.hard[cur.id] ?? 0) + 1 } }))
        // Imtihon emas: "Bilmadim" deyish mumkin — karta shu raundda qayta chiqmaydi,
        // raund oxirida "Bilmaganlarni takrorlash" yoki "Tugatish" tanlanadi
        setSkipped((k) => (k.includes(cur.id) ? k : [...k, cur.id]))
        setQueue((q) => q.slice(1))
      }
      setFlipped(false)
    },
    [cur],
  )

  const flip = useCallback(() => {
    haptic.tap()
    setFlipped((f) => !f)
  }, [])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        flip()
      } else if (e.key === "ArrowRight") answer(true)
      else if (e.key === "ArrowLeft") answer(false)
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [flip, answer])

  const restart = (onlyUnknown: boolean) => {
    haptic.tap()
    const ids = cards.map((c) => c.id)
    if (onlyUnknown) {
      setQueue(ids.filter((id) => !known.has(id)))
      setSkipped([])
    } else {
      setSaved((s) => ({ ...s, known: [] }))
      setQueue(ids)
      setSkipped([])
    }
    setAgain(0)
    setFlipped(false)
  }

  const shuffle = () => {
    haptic.tap()
    setQueue((q) => seededShuffle(q, Date.now() & 0xffff))
    setFlipped(false)
  }

  const total = cards.length
  const pct = total ? (known.size / total) * 100 : 0

  return (
    <div className="space-y-5">
      {/* Holat */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[13px] font-semibold">
          <span className="text-success">{known.size} ta o'rganildi</span>
          <span className="tabular text-hint">
            {queue.length} ta qoldi{skipped.length ? ` · ${skipped.length} bilmadim` : ""}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line">
          <motion.div className="h-full rounded-full bg-success" initial={false} animate={{ width: `${pct}%` }} />
        </div>
      </div>

      {cur ? (
        <>
          <div className="flip-scene relative mx-auto h-[min(56dvh,440px)] w-full max-w-[440px]">
            {/* navbatdagi karta — orqada chuqurlik uchun */}
            {queue.length > 1 && (
              <div className="absolute inset-x-5 bottom-[-10px] top-3 rounded-[28px] bg-card/60 shadow-card" aria-hidden />
            )}
            <AnimatePresence initial={false} custom={exit} mode="popLayout">
              <SwipeCard
                key={cur.id + ":" + queue.length + ":" + again}
                front={front}
                back={back}
                flipped={flipped}
                onFlip={flip}
                onAnswer={answer}
                reduce={!!reduce}
              />
            </AnimatePresence>
          </div>

          <div className="mx-auto grid max-w-[440px] grid-cols-2 gap-2.5">
            <Button size="lg" variant="quiet" className="bg-warning/12 text-warning hover:bg-warning/20" onClick={() => answer(false)}>
              <X size={19} /> Bilmadim
            </Button>
            <Button size="lg" className="bg-success text-white hover:bg-success/90" onClick={() => answer(true)}>
              <Check size={19} /> Bilaman
            </Button>
          </div>

          <div className="flex items-center justify-center gap-1">
            <ToolButton onClick={shuffle} icon={<Shuffle size={15} />} label="Aralashtirish" />
            <ToolButton
              onClick={() => {
                haptic.tap()
                setSaved((s) => ({ ...s, reverse: !s.reverse }))
                setFlipped(false)
              }}
              icon={<Repeat2 size={15} />}
              label={saved.reverse ? "Oldi bilan" : "Orqasi bilan"}
              on={saved.reverse}
            />
          </div>
          <p className="hidden text-center text-[13px] text-hint sm:block">Klaviatura: bo'sh joy — aylantirish, → bilaman, ← bilmadim</p>
        </>
      ) : (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center rounded-[28px] bg-card px-6 py-10 text-center shadow-card"
        >
          <span className="grid h-16 w-16 place-items-center rounded-full bg-success/12 text-success">
            <PartyPopper size={30} />
          </span>
          <h2 className="mt-4 text-[22px] font-bold tracking-[-0.02em]">
            {known.size === total ? "Hammasini o'rgandingiz!" : "Raund tugadi — yaxshi ish!"}
          </h2>
          <p className="mt-1 text-[15px] text-hint">
            {total} ta kartadan {known.size} tasini bilasiz{skipped.length ? `, ${skipped.length} tasini keyinroq takrorlaysiz` : ""}. Natija saqlandi — istalgan payt davom ettirasiz.
          </p>
          <div className="mt-6 flex w-full max-w-[320px] flex-col gap-2">
            {known.size < total && (
              <Button size="lg" onClick={() => restart(true)}>
                Bilmaganlarni takrorlash
              </Button>
            )}
            <Button size="lg" variant={known.size < total ? "quiet" : "primary"} onClick={() => restart(false)}>
              <RotateCcw size={17} /> Boshidan boshlash
            </Button>
          </div>
        </motion.div>
      )}
    </div>
  )
}

function SwipeCard({
  front,
  back,
  flipped,
  onFlip,
  onAnswer,
  reduce,
}: {
  front: string
  back: string
  flipped: boolean
  onFlip: () => void
  onAnswer: (ok: boolean) => void
  reduce: boolean
}) {
  // Har bir kartaning o'z surish qiymati — chiqayotgan va kirayotgan kartalar bir-biriga ta'sir qilmaydi
  const x = useMotionValue(0)
  const rotate = useTransform(x, [-220, 220], [-12, 12])
  const yes = useTransform(x, [30, 120], [0, 1])
  const no = useTransform(x, [-120, -30], [1, 0])
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 110 || info.velocity.x > 600) onAnswer(true)
    else if (info.offset.x < -110 || info.velocity.x < -600) onAnswer(false)
  }
  return (
    <motion.div
      className="absolute inset-0 touch-pan-y"
      style={{ x, rotate }}
      drag={reduce ? false : "x"}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={onDragEnd}
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      variants={{
        gone: (d: number) => (reduce ? { opacity: 0 } : { x: d * 420, opacity: 0, rotate: d * 14, transition: { duration: 0.28 } }),
      }}
      exit="gone"
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
    >
      <motion.button
        type="button"
        onClick={onFlip}
        aria-label={flipped ? "Kartani old tomonga qaytarish" : "Kartani aylantirish"}
        className="relative block h-full w-full [transform-style:preserve-3d]"
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 26 }}
      >
        <Face side="front" text={front} />
        <Face side="back" text={back} />
      </motion.button>

      {/* Surish belgilari */}
      <motion.span
        style={{ opacity: yes }}
        className="pointer-events-none absolute left-5 top-5 rounded-xl border-2 border-success px-3 py-1 text-sm font-bold uppercase tracking-wide text-success"
      >
        Bilaman
      </motion.span>
      <motion.span
        style={{ opacity: no }}
        className="pointer-events-none absolute right-5 top-5 rounded-xl border-2 border-warning px-3 py-1 text-sm font-bold uppercase tracking-wide text-warning"
      >
        Bilmadim
      </motion.span>
    </motion.div>
  )
}

function Face({ side, text }: { side: "front" | "back"; text: string }) {
  const back = side === "back"
  const long = text.length > 140
  return (
    <span
      className={cn(
        "flip-face absolute inset-0 flex flex-col rounded-[28px] p-6 text-left shadow-float",
        back ? "bg-ink text-paper [transform:rotateY(180deg)]" : "bg-card text-ink",
      )}
    >
      <span className={cn("text-[12px] font-semibold uppercase tracking-[0.08em]", back ? "text-paper/60" : "text-hint")}>
        {back ? "Javob" : "Savol"}
      </span>
      <span className="flex flex-1 items-center justify-center overflow-y-auto py-4 text-center">
        <Rich className={cn("font-semibold leading-snug tracking-[-0.015em]", long ? "text-[19px]" : "text-[30px]")}>{text}</Rich>
      </span>
      <span className={cn("text-center text-[13px]", back ? "text-paper/55" : "text-hint")}>
        {back ? "Bildingizmi? Pastdagi tugmani tanlang" : "Javobni ko'rish uchun bosing"}
      </span>
    </span>
  )
}

function ToolButton({ onClick, icon, label, on }: { onClick: () => void; icon: React.ReactNode; label: string; on?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold transition-colors",
        on ? "bg-pen-soft text-pen" : "text-hint hover:bg-card",
      )}
    >
      {icon} {label}
    </button>
  )
}
