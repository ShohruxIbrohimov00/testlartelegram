import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { Bot, BrainCircuit, ChevronRight, ClipboardList, CreditCard, Gift, Megaphone, Receipt, Search, Send, Users, Wallet } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Avatar } from "@/components/Avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Tabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { cn } from "@/lib/utils"
import { fmtDate, money } from "@/store/billing"

type Tab = "overview" | "teachers" | "users"

const REGIONS = "Viloyatlar"

/** Platforma admini paneli: statistika, o'qituvchilar, foydalanuvchilar, obuna sovg'asi */
export function AdminHome() {
  const [tab, setTab] = useState<Tab>("overview")
  return (
    <Screen back="/" title="Admin panel" subtitle="Butun platforma: foydalanuvchilar, testlar, to'lovlar">
      <Tabs
        value={tab}
        onChange={setTab}
        className="md:max-w-[520px]"
        items={[
          { value: "overview", label: "Umumiy" },
          { value: "teachers", label: "O'qituvchilar" },
          { value: "users", label: "Hamma" },
        ]}
      />
      {tab === "overview" && <Overview />}
      {tab === "teachers" && <UserList role="teachers" />}
      {tab === "users" && <UserList role="all" />}
    </Screen>
  )
}

/* ---------------- Umumiy ---------------- */

function Tile({ icon, label, value, sub, tone = "pen", onClick }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; tone?: "pen" | "green" | "amber" | "sky"; onClick?: () => void }) {
  const tones = {
    pen: "bg-pen-soft text-pen",
    green: "bg-success/12 text-success",
    amber: "bg-warning/12 text-warning",
    sky: "bg-[#0ea5e9]/12 text-[#0284c7] dark:text-[#38bdf8]",
  }
  const Comp = onClick ? "button" : "div"
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn("flex items-start gap-3 rounded-card bg-card p-4 text-left shadow-card", onClick && "transition hover:bg-raised/60 active:scale-[0.985]")}
    >
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", tones[tone])}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-hint">{label}</span>
        <span className="tabular block text-[24px] font-bold leading-tight tracking-[-0.02em]">{value}</span>
        {sub && <span className="block text-[12.5px] text-hint">{sub}</span>}
      </span>
      {onClick && <ChevronRight size={18} className="mt-1 shrink-0 text-hint" />}
    </Comp>
  )
}

const n = (x: number | undefined) => (x ?? 0).toLocaleString("ru-RU")
const PLAN_NAME: Record<string, string> = { trial: "Bepul hafta", course: "Bitta kurs", course2: "Ikki kurs", starter: "Boshlang'ich", teacher: "O'qituvchi", pro: "Pro" }

function Overview() {
  const navigate = useNavigate()
  const [d, setD] = useState<api.AdminOverview | null>(null)
  useEffect(() => {
    api.adminOverview().then(setD).catch((e) => toast.error("Yuklab bo'lmadi", e?.message))
  }, [])
  if (!d) return <PageSkeleton />
  const plans = Object.entries(d.money.byPlan).sort((a, b) => b[1] - a[1])
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={<Users size={20} />} label="Foydalanuvchilar" value={n(d.users.total)} sub={`${n(d.users.telegram)} Telegram · ${n(d.users.parents)} ota-ona`} />
        <Tile icon={<ClipboardList size={20} />} label="O'qituvchilar" value={n(d.users.teachers)} sub={`${n(d.groups.active)} faol guruh · ${n(d.groups.centers)} markaz`} tone="sky" />
        <Tile icon={<CreditCard size={20} />} label="Faol obunalar" value={n(d.money.activeSubs)} sub={plans.map(([p, c]) => `${PLAN_NAME[p] ?? p} ${c}`).join(" · ") || "hali yo'q"} tone="green" />
        <Tile icon={<Wallet size={20} />} label="Daromad (30 kun)" value={money(d.money.revenue30)} sub={`Jami: ${money(d.money.revenueAll)} · ${n(d.money.paidOrders)} to'lov`} tone="amber" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={<ClipboardList size={20} />} label="Testlar" value={n(d.tests.total)} sub={`${n(d.tests.active)} faol · ${n(d.tests.finished)} yakunlangan · ${n(d.tests.library)} kutubxona`} />
        <Tile icon={<Send size={20} />} label="Topshirilgan natijalar" value={n(d.submissions)} sub={`${n(d.tests.live)} jonli musobaqa`} tone="sky" />
        <Tile icon={<BrainCircuit size={20} />} label="AI skaner (shu oy)" value={n(d.aiScansMonth)} sub="Groq orqali" tone="green" />
        <Tile
          icon={<Receipt size={20} />}
          label="Kutilayotgan cheklar"
          value={n(d.money.pendingReceipts)}
          sub="Kartaga to'lovni tasdiqlash"
          tone="amber"
          onClick={() => navigate("/admin/payments")}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <DailyBars title="Chiqarilgan testlar" unit="ta test" data={d.daily.map((x) => ({ day: x.day, v: x.tests }))} />
        <DailyBars title="Test ishlash urinishlari" unit="ta urinish" data={d.daily.map((x) => ({ day: x.day, v: x.attempts }))} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Tile icon={<Megaphone size={20} />} label="Reyting kanali" value={REGIONS} sub="Haftalik reytingni kanalga e'lon qilish" onClick={() => navigate("/admin/channel")} />
        <Tile icon={<Bot size={20} />} label="Brauzer sessiyalari" value={n(d.users.webSessions)} sub="Kompyuterdan bot orqali kirganlar" tone="sky" />
      </div>
    </div>
  )
}

/** 14 kunlik faollik: bitta ko'rsatkich, bitta rang, ustun ustiga kelganda qiymat */
function DailyBars({ title, unit, data }: { title: string; unit: string; data: { day: string; v: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((x) => x.v))
  const total = data.reduce((a, x) => a + x.v, 0)
  const label = (day: string) => day.slice(8, 10) + "." + day.slice(5, 7)
  const h = hover ?? data.length - 1
  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <span className="text-[12.5px] text-hint">14 kun · jami {n(total)}</span>
      </div>
      <p className="mt-1 text-[13px] text-hint">
        <span className="tabular font-semibold text-ink">{label(data[h].day)}</span> — {n(data[h].v)} {unit}
      </p>
      <div className="relative mt-3 h-36" onMouseLeave={() => setHover(null)}>
        {/* yordamchi chiziqlar */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
        <span className="tabular pointer-events-none absolute -top-2 right-0 bg-card pl-1 text-[10.5px] text-hint">{max}</span>
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-line">
          {data.map((x, i) => (
            <button
              key={x.day}
              type="button"
              aria-label={`${label(x.day)}: ${x.v} ${unit}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onClick={() => setHover(i)}
              className="group flex h-full flex-1 items-end"
            >
              <span
                className={cn("block w-full rounded-t-[4px] transition-colors", i === h ? "bg-pen" : "bg-pen/45 group-hover:bg-pen/70")}
                style={{ height: x.v ? `${Math.max(3, (x.v / max) * 100)}%` : "2px" }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between text-[10.5px] text-hint">
        <span>{label(data[0].day)}</span>
        <span>{label(data[data.length - 1].day)}</span>
      </div>
    </section>
  )
}

/* ---------------- Foydalanuvchilar ---------------- */

function UserList({ role }: { role: "teachers" | "all" }) {
  const [q, setQ] = useState("")
  const [data, setData] = useState<{ users: api.AdminUser[]; total: number } | null>(null)
  const [gift, setGift] = useState<api.AdminUser | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let stop = false
    const t = setTimeout(() => {
      api
        .adminUsers(role, q.trim())
        .then((r) => !stop && setData(r))
        .catch((e) => toast.error("Yuklab bo'lmadi", e?.message))
    }, 250)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [role, q, tick])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <SearchInput className="flex-1 md:max-w-[420px]" value={q} onChange={setQ} placeholder="Ism yoki Telegram ID" />
        {data && <span className="text-[13px] text-hint">{n(data.total)} ta{data.total > data.users.length ? ` (birinchi ${data.users.length})` : ""}</span>}
      </div>
      {!data ? (
        <PageSkeleton />
      ) : data.users.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-card bg-card p-10 text-center text-hint shadow-card">
          <Search size={22} /> Hech kim topilmadi
        </div>
      ) : (
        <div className="overflow-hidden rounded-card bg-card shadow-card">
          {/* Kompyuterda jadval sarlavhasi */}
          <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_90px_90px_minmax(0,1.4fr)_110px] gap-3 border-b border-line px-4 py-2.5 text-[12px] font-semibold text-hint lg:grid">
            <span>Foydalanuvchi</span>
            <span>Admin guruhlari</span>
            <span className="text-right">Testlar</span>
            <span className="text-right">Natijalar</span>
            <span>Obuna</span>
            <span />
          </div>
          {data.users.map((u) => (
            <div
              key={u.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3 last:border-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_90px_90px_minmax(0,1.4fr)_110px]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar id={u.id} name={u.name} size={36} />
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-[14.5px] font-semibold">
                    <span className="truncate">{u.name}</span>
                    {u.admin && <Badge tone="success" className="py-0">admin</Badge>}
                  </p>
                  <p className="tabular truncate text-[12.5px] text-hint">
                    {u.tgId ? `tg ${u.tgId}` : u.id}
                    {u.paid > 0 && ` · to'lagan ${money(u.paid)}`}
                  </p>
                </div>
              </div>
              <p className="col-span-2 row-start-2 truncate text-[12.5px] text-hint lg:col-span-1 lg:row-start-auto lg:text-[13.5px] lg:text-ink">
                {u.adminGroups.length ? u.adminGroups.join(", ") : <span className="text-hint">—</span>}
                <span className="lg:hidden">{` · ${u.tests} test · ${u.results} natija`}</span>
              </p>
              <span className="tabular hidden text-right text-[14px] font-semibold lg:block">{u.tests}</span>
              <span className="tabular hidden text-right text-[14px] lg:block">{u.results}</span>
              <div className="col-span-2 row-start-3 lg:col-span-1 lg:row-start-auto">
                {u.sub ? (
                  <span className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                    <Badge tone={u.sub.active ? "success" : "neutral"} className="py-0">
                      {u.sub.name || u.sub.plan}
                      {u.sub.center ? " · markaz" : ""}
                    </Badge>
                    <span className="text-hint">{u.sub.active ? `${fmtDate(u.sub.until)} gacha` : "tugagan"}</span>
                  </span>
                ) : (
                  <span className="text-[12.5px] text-hint">obuna yo'q</span>
                )}
              </div>
              <div className="col-start-2 row-start-1 flex justify-end lg:col-start-auto lg:row-start-auto">
                <Button size="sm" variant="secondary" onClick={() => setGift(u)}>
                  <Gift size={15} /> Sovg'a
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <GiftSheet user={gift} onClose={() => setGift(null)} onDone={() => setTick((x) => x + 1)} />
    </div>
  )
}

const GIFT_PLANS = [
  { id: "course", name: "Bitta kurs", sub: "1 kurs, oyiga 20 test va 20 AI skaner" },
  { id: "course2", name: "Ikki kurs", sub: "2 kurs, oyiga 40 test va 40 AI skaner" },
]

function GiftSheet({ user, onClose, onDone }: { user: api.AdminUser | null; onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState("teacher")
  const [days, setDays] = useState("30")
  const [busy, setBusy] = useState(false)
  const d = Number(days)
  const ok = Number.isInteger(d) && d >= 1 && d <= 366
  const extend = user?.sub?.active && user.sub.plan !== "trial" && !user.sub.center
  const until = useMemo(() => {
    if (!ok) return null
    const base = extend && user?.sub ? user.sub.until : Date.now()
    return base + d * 86400000
  }, [ok, d, extend, user])

  const submit = async () => {
    if (!user || !ok) return
    setBusy(true)
    try {
      const r = await api.adminGift(user.id, plan, d)
      toast.success("Obuna berildi", `${user.name}: ${fmtDate(r.until)} gacha · ${r.groups} guruh`)
      onDone()
      onClose()
    } catch (e: any) {
      toast.error("Berib bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={!!user}
      onClose={onClose}
      title="Obuna sovg'a qilish"
      description={user ? `${user.name} — bepul, daromadga qo'shilmaydi. Foydalanuvchiga bot xabar yuboradi.` : undefined}
      footer={
        <Button size="lg" disabled={!ok} loading={busy} onClick={submit}>
          <Gift size={18} /> Berish{until ? ` · ${fmtDate(until)} gacha` : ""}
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <div className="grid gap-2">
          {GIFT_PLANS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPlan(p.id)}
              className={cn(
                "flex items-center justify-between rounded-2xl border-2 px-4 py-3 text-left transition-colors",
                plan === p.id ? "border-pen bg-pen-soft" : "border-line hover:border-pen/40",
              )}
            >
              <span>
                <span className="block text-[15px] font-semibold">{p.name}</span>
                <span className="block text-[12.5px] text-hint">{p.sub}</span>
              </span>
              <span className={cn("h-5 w-5 rounded-full border-2", plan === p.id ? "border-pen bg-pen" : "border-line")} />
            </button>
          ))}
        </div>
        <Field label="Necha kun">
          <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {[7, 30, 90, 365].map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setDays(String(x))}
              className={cn("rounded-full border px-3 py-1.5 text-[13px] font-semibold", days === String(x) ? "border-ink bg-ink text-paper" : "border-line text-hint hover:text-ink")}
            >
              {x} kun
            </button>
          ))}
        </div>
        {extend && <p className="text-[13px] text-hint">Joriy obuna ({user?.sub?.name}) tugashidan keyin davom etadi.</p>}
        {user && user.adminGroups.length === 0 && (
          <p className="text-[13px] text-warning">Bu foydalanuvchi hali hech bir guruhda admin emas — obuna guruhsiz yoqiladi.</p>
        )}
      </div>
    </Sheet>
  )
}
