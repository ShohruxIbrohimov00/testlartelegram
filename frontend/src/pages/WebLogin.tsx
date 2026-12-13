import { LangButton } from "@/components/LangSwitch"
import { useCallback, useEffect, useRef, useState } from "react"
import { Copy, Check, Send, ShieldCheck, RotateCw } from "lucide-react"
import * as api from "@/lib/api"
import { saveWebSession } from "@/lib/init"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

type Phase = "idle" | "starting" | "waiting" | "done" | "expired" | "declined" | "error"

/**
 * Brauzerdan kirish (Telegram ilovasisiz):
 * havola botni ochadi (yoki kod botga yoziladi) -> bot "Ha, kiraman" so'raydi -> sahifa o'zi kiradi
 */
export function WebLogin() {
  const [phase, setPhase] = useState<Phase>("idle")
  const [req, setReq] = useState<api.WebLoginStart | null>(null)
  const [left, setLeft] = useState(0)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState("")
  const deadline = useRef(0)

  const start = useCallback(async () => {
    setPhase("starting")
    setErr("")
    try {
      const r = await api.webLoginStart()
      deadline.current = Date.now() + r.expiresIn * 1000
      setReq(r)
      setLeft(r.expiresIn)
      setPhase("waiting")
    } catch (e: any) {
      setErr(e?.message || "Serverga ulanib bo'lmadi")
      setPhase("error")
    }
  }, [])

  // Bot tasdiqlashini kutish: har 2 soniyada so'raymiz
  useEffect(() => {
    if (phase !== "waiting" || !req) return
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (stop) return
      const sec = Math.max(0, Math.round((deadline.current - Date.now()) / 1000))
      setLeft(sec)
      try {
        const p = await api.webLoginPoll(req.id)
        if (stop) return
        if (p.status === "ok" && p.token) {
          saveWebSession(p.token)
          setPhase("done")
          window.location.replace("/")
          return
        }
        if (p.status === "declined") return setPhase("declined")
        if (p.status === "expired" || sec === 0) return setPhase("expired")
      } catch {
        /* tarmoq uzilishi — keyingi urinish */
      }
      timer = setTimeout(tick, 2000)
    }
    timer = setTimeout(tick, 1500)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [phase, req])

  const copy = async () => {
    if (!req) return
    try {
      await navigator.clipboard.writeText(req.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* brauzer ruxsat bermadi */
    }
  }

  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <aside className="squared squared-margin hidden flex-col justify-between border-r border-line py-10 pl-[112px] pr-14 lg:flex 2xl:pr-24">
        <a href="/" className="text-[26px] font-black tracking-[-0.03em]">
          {"Te"}{"st"}<span className="text-pen">AI</span>{/* nom bo'lingan: «Test» so'zi rus tilida «Тест» ga aylanib qolmasin */}
        </a>
        <div>
          <p className="text-[clamp(44px,4.6vw,88px)] font-black leading-none tracking-[-0.045em] text-balance">Parol o'rniga Telegram</p>
          <ol className="mt-10 max-w-[46ch] space-y-5 text-[18px] leading-snug 2xl:text-[20px]">
            {["«Telegram orqali kirish» tugmasini bosing.", "Botda «Ha, kiraman» deb tasdiqlang.", "Shu sahifa o'zi ochiladi. Testlar va natijalar telefondagi bilan bir xil."].map((t, i) => (
              <li key={t} className="flex gap-4">
                <span className="tabular grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pen text-[16px] font-bold text-primary-fg">{i + 1}</span>
                <span className="pt-1">{t}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-[15px] text-hint">Telegram telefoningizda bo'lsa, botga 6 xonali kodni yozsangiz ham bo'ladi.</p>
      </aside>
      <div className="grid place-items-center px-4 py-10 lg:px-10">
      <div className="w-full max-w-[400px] lg:max-w-[460px]">
        <LangButton className="mx-auto mb-6" />
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-[22px] bg-pen text-primary-fg">
            <ShieldCheck size={30} />
          </div>
          <h1 className="text-[26px] font-bold tracking-[-0.03em]">TestAI'ga kirish</h1>
          <p className="mt-2 text-[15px] text-hint">
            Parol kerak emas. Telegram akkauntingiz orqali kirasiz — ma'lumotlaringiz ilovadagi bilan bir xil.
          </p>
        </div>

        {(phase === "idle" || phase === "starting" || phase === "error") && (
          <div className="space-y-3">
            <Button size="lg" loading={phase === "starting"} onClick={start}>
              <Send size={18} /> Telegram orqali kirish
            </Button>
            {phase === "error" && <p className="text-center text-sm text-danger">{err}</p>}
          </div>
        )}

        {phase === "waiting" && req && (
          <div className="rounded-3xl border border-line bg-card p-5">
            <p className="text-[15px] font-semibold">1. Botni oching va "Ha, kiraman" ni bosing</p>
            <a
              href={req.link}
              target="_blank"
              rel="noopener"
              className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-pen text-base font-semibold text-primary-fg hover:brightness-110"
            >
              <Send size={18} /> {req.bot} ni ochish
            </a>

            <div className="my-5 flex items-center gap-3 text-xs text-hint">
              <span className="h-px flex-1 bg-line" /> yoki telefoningizda <span className="h-px flex-1 bg-line" />
            </div>

            <p className="text-[15px] font-semibold">Botga shu kodni yozing</p>
            <button
              type="button"
              onClick={copy}
              className="mt-3 flex w-full items-center justify-center gap-3 rounded-2xl bg-raised py-4 font-mono text-[32px] font-bold tracking-[0.25em] text-ink hover:bg-line"
              aria-label="Kodni nusxalash"
            >
              {req.code.slice(0, 3)} {req.code.slice(3)}
              {copied ? <Check size={20} className="text-pen" /> : <Copy size={18} className="text-hint" />}
            </button>

            <div className="mt-5 flex items-center justify-center gap-2 text-sm text-hint">
              <Spinner size={14} /> Tasdiq kutilmoqda · {mm}
            </div>
          </div>
        )}

        {phase === "done" && (
          <div className="flex items-center justify-center gap-2 text-hint">
            <Spinner size={18} /> Kirilmoqda...
          </div>
        )}

        {(phase === "expired" || phase === "declined") && (
          <div className="space-y-3 text-center">
            <p className="text-[15px] text-hint">
              {phase === "expired" ? "Kod muddati tugadi." : "Kirish botda rad etildi."}
            </p>
            <Button size="lg" onClick={start}>
              <RotateCw size={18} /> Qaytadan
            </Button>
          </div>
        )}

        <p className="mt-8 text-center text-xs text-hint">
          Bot tasdiqlashni faqat siz so'ragan bo'lsangiz bosing. Kodni hech kimga bermang.
        </p>
        <p className="mt-3 text-center text-xs text-hint">
          Kirish orqali <a className="underline" href="/oferta">oferta</a> va <a className="underline" href="/maxfiylik">maxfiylik siyosati</a>ga rozilik bildirasiz.
        </p>
      </div>
      </div>
    </div>
  )
}
