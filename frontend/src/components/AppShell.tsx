import { useEffect, useState } from "react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import { m as motion } from "motion/react"
import { Building2, LogOut, Plus, ShieldCheck, GraduationCap, CreditCard, Globe, History, Gift, HelpCircle, LibraryBig, ListChecks, Megaphone, Send, Sparkles, Trophy, Users, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import * as api from "@/lib/api"
import { clearWebSession } from "@/lib/init"
import { useSession, type Role } from "@/store/session"
import { useDraft } from "@/store/draft"
import { useTests } from "@/store/tests"
import { currentPlan, daysLeft, useBilling } from "@/store/billing"
import { ShellSlot } from "@/components/Screen"
import { LangSection } from "@/components/LangSwitch"
import { Avatar } from "@/components/Avatar"
import { Sheet } from "@/components/ui/modal"
import { Tabs } from "@/components/ui/tabs"
import { Row, Section } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { SubjectGate } from "@/components/SubjectPicker"
import { ErrorBoundary } from "@/components/ErrorBoundary"

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  /** Shu bo'limga kiradigan boshqa sahifalar: ular ochiq bo'lsa ham band faol turadi */
  also?: string[]
}

const NAV: Record<Role, NavItem[]> = {
  teacher: [
    { to: "/teacher", label: "Kurs", icon: GraduationCap, end: true, also: ["/teacher/course"] },
    { to: "/teacher/library", label: "Kutubxona", icon: LibraryBig, also: ["/teacher/books", "/teacher/catalog"] },
    { to: "/teacher/students", label: "O'quvchilar", icon: Users },
    { to: "/teacher/results", label: "Natijalar", icon: History },
  ],
  student: [
    { to: "/student", label: "Kurslar", icon: GraduationCap, end: true },
    { to: "/student/tests", label: "Testlar", icon: ListChecks },
    { to: "/student/rating", label: "Reyting", icon: Trophy, also: ["/student/achievements"] },
    { to: "/student/results", label: "Natijalar", icon: History },
  ],
}

/** Yuqori qatordagi sarlavha (asosiy bo'limlar) */
const TITLES: Record<string, string> = {
  "/teacher": "Kurs",
  "/teacher/library": "Kutubxona",
  "/teacher/students": "O'quvchilar",
  "/teacher/results": "Natijalar",
  "/teacher/groups": "Guruh va kanal ulash",
  "/teacher/billing": "Obuna",
  "/student": "Kurslar",
  "/student/tests": "Testlar",
  "/student/rating": "Reyting",
  "/student/results": "Natijalarim",
  "/student/achievements": "Reyting",
}

/** Pastki menyu faqat asosiy bo'limlarda ko'rinadi; ichki sahifalarda — "Orqaga" */
const ROOTS = new Set(Object.keys(TITLES))

const within = (pathname: string, it: NavItem) => !!it.also?.some((p) => pathname === p || pathname.startsWith(`${p}/`))

/** Ko'rinishni almashtirish (o'qituvchi / o'quvchi) — profil oynasi va kompyuterdagi yon panel uchun */
function useRoleSwitch(onDone?: () => void) {
  const { role, isMock, canTeach, setRole } = useSession()
  const navigate = useNavigate()
  const [noTeach, setNoTeach] = useState(false)
  const pick = (r: Role) => {
    if (r === role) return
    if (r === "teacher" && !isMock && !canTeach) {
      haptic.select()
      setNoTeach(true)
      return
    }
    setNoTeach(false)
    if (isMock) {
      window.location.href = `/${r}?role=${r}`
      return
    }
    setRole(r)
    onDone?.()
    navigate(r === "teacher" ? "/teacher" : "/student")
  }
  return { pick, noTeach }
}

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { role, isMock, studentName, studentId, platformAdmin } = useSession()
  const navigate = useNavigate()
  const view = useBilling((s) => s.view)
  const current = currentPlan(view)
  const trialOpen = !view?.active && !!view?.groups.some((g) => g.trialOpen)
  // Bepul hafta birinchi dars yoki test bilan o'zi boshlanadi: oyna ochilganda holat yangi bo'lsin
  const loadBilling = useBilling((s) => s.load)
  useEffect(() => {
    if (open && role === "teacher") void loadBilling()
  }, [open, role, loadBilling])

  const groups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  const bot = useTests((s) => s.botUsername)
  const { pick, noTeach } = useRoleSwitch(onClose)
  // Tanlangan ko'rinishga mos guruhlar: o'qituvchi — admin bo'lganlari, o'quvchi — a'zo bo'lganlari
  const shown = groups.filter((g) => (role === "teacher") === adminIds.includes(g.id))

  return (
    <Sheet open={open} onClose={onClose} title={studentName || "Profil"}>
      <div className="space-y-5 pb-3">
        <div className="flex items-center gap-3">
          <Avatar id={studentId} name={studentName || "Siz"} size={56} />
          <div className="min-w-0">
            <div className="truncate text-[17px] font-bold">{studentName || "Profil"}</div>
            <div className="text-[13px] text-hint">{role === "teacher" ? "O'qituvchi" : "O'quvchi"}</div>
          </div>
        </div>
        <Section>
          <Row
            chevron
            onClick={() => {
              onClose()
              navigate("/invite")
            }}
            leading={
              <span className="grid h-10 w-10 place-items-center rounded-full bg-warning/14 text-warning">
                <Gift size={19} />
              </span>
            }
            title={role === "teacher" ? "Hamkasbingizni taklif qiling" : "Do'stingizni taklif qiling"}
            subtitle={role === "teacher" ? "Hamkasbingiz to'lov qilsa, sizga 7 kun bepul" : "Qo'shilgan har bir do'stingiz uchun XP"}
          />
          <Row
            chevron
            onClick={() => {
              onClose()
              navigate("/welcome")
            }}
            leading={
              <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                <HelpCircle size={19} />
              </span>
            }
            title="TestAI qanday ishlaydi"
            subtitle="O'qituvchilar uchun: kurs, test va vazifalar bosqichma-bosqich"
          />
        </Section>
        {true && (
          <Section
            title="Ko'rinish"
            footer={
              noTeach
                ? `O'qituvchi bo'limi ochilishi uchun ${bot} ni guruhingizga qo'shib, admin qiling.`
                : isMock
                  ? "Demo rejimi: boshqa foydalanuvchi sifatida qayta yuklanadi."
                  : "Admin bo'lgan guruhlaringizda o'qituvchi, qolganlarida o'quvchisiz."
            }
          >
            <div className="p-2">
              <Tabs
                value={role}
                onChange={pick}
                items={[
                  { value: "teacher", label: "O'qituvchi" },
                  { value: "student", label: "O'quvchi" },
                ]}
              />
            </div>
          </Section>
        )}
        <LangSection />
        <Section
          title={role === "teacher" ? "Guruh va kanallarim" : "Guruhlarim"}
          action={
            role === "teacher" ? (
              <button
                type="button"
                className="text-[13px] font-semibold text-pen"
                onClick={() => {
                  onClose()
                  navigate("/teacher/groups")
                }}
              >
                Hammasi
              </button>
            ) : undefined
          }
        >
          {shown.length === 0 ? (
            <p className="px-4 py-3 text-sm text-hint">
              {role === "teacher" ? "Hali admin bo'lgan guruh yo'q." : "Hali guruhda test ishlamagansiz."}
            </p>
          ) : (
            shown.map((g) => (
              <Row
                key={g.id}
                onClick={
                  role === "teacher"
                    ? () => {
                        onClose()
                        navigate(`/teacher/groups/${g.id}`)
                      }
                    : undefined
                }
                chevron={role === "teacher"}
                leading={
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                    <Users size={19} />
                  </span>
                }
                title={g.name}
                subtitle={[g.subject, g.students ? `${g.students} ta o'quvchi` : ""].filter(Boolean).join(" · ") || undefined}
              />
            ))
          )}
        </Section>
        {role === "teacher" && (
          <Section title="Ochiq profil">
            <Row
              onClick={() => {
                onClose()
                navigate("/teacher/profile")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Globe size={19} />
                </span>
              }
              title="Mening sahifam"
              subtitle="Ota-onalar va yangi o'quvchilar uchun: tajriba, natijalar, aloqa"
            />
          </Section>
        )}
        {role === "teacher" && (
          <Section title="O'quv markaz">
            <Row
              onClick={() => {
                onClose()
                navigate("/teacher/center")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Building2 size={19} />
                </span>
              }
              title="O'quv markaz"
              subtitle="O'qituvchilar, guruhlar va o'quvchilar tahlili"
            />
          </Section>
        )}
        {platformAdmin && (
          <Section title="Admin">
            <Row
              onClick={() => {
                onClose()
                navigate("/admin")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen text-primary-fg">
                  <ShieldCheck size={19} />
                </span>
              }
              title="Admin panel"
              subtitle="Statistika, o'qituvchilar, obuna sovg'asi"
            />
            <Row
              onClick={() => {
                onClose()
                navigate("/admin/payments")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <CreditCard size={19} />
                </span>
              }
              title="To'lov cheklari"
              subtitle="Kartaga to'langan cheklarni tasdiqlash"
            />
            <Row
              onClick={() => {
                onClose()
                navigate("/admin/channel")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Megaphone size={19} />
                </span>
              }
              title="Reyting kanali"
              subtitle="Viloyatlar reytingi har hafta e'lon qilinadigan kanal"
            />
          </Section>
        )}
        {role === "teacher" && view && (
          <Section title="Obuna">
            <Row
              onClick={() => {
                onClose()
                navigate("/teacher/billing")
              }}
              chevron
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                  <Sparkles size={19} />
                </span>
              }
              title={current && view.active ? (view.sub?.plan === "trial" ? current.name : `«${current.name}» tarifi`) : trialOpen ? "7 kun bepul" : "Obuna yo'q"}
              subtitle={
                current && view.active && view.sub ? (
                  <span className="flex items-center gap-2">
                    <Progress value={(view.usedTests / current.tests) * 100} className="h-1 w-16" />
                    {view.usedTests}/{current.tests} test · {daysLeft(view.sub.until)} kun qoldi
                  </span>
                ) : (
                  trialOpen ? "Birinchi dars yoki testingiz bilan o'zi boshlanadi" : "Yangi dars va test qo'shish uchun tarif tanlang"
                )
              }
            />
          </Section>
        )}
        {api.hasSessionToken() && (
          <Section footer="Faqat shu brauzerdan chiqasiz. Telegram'dagi ilova ishlashda davom etadi.">
            <Row
              onClick={async () => {
                try {
                  await api.webLogout()
                } catch {
                  /* baribir chiqamiz */
                }
                clearWebSession()
                window.location.replace("/")
              }}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-danger/10 text-danger">
                  <LogOut size={19} />
                </span>
              }
              title="Chiqish"
            />
          </Section>
        )}
      </div>
    </Sheet>
  )
}

/** Kompyuter/planshetdagi qo'shimcha havolalar (telefonda ular profil oynasida) */
const TEACHER_EXTRA: NavItem[] = [
  { to: "/teacher/groups", label: "Guruh va kanal ulash", icon: Send },
  { to: "/teacher/center", label: "O'quv markaz", icon: Building2 },
  { to: "/teacher/profile", label: "Mening sahifam", icon: Globe },
  { to: "/teacher/billing", label: "Obuna", icon: CreditCard },
]

function SideLink({ item, compact }: { item: NavItem; compact: boolean }) {
  const { to, label, icon: Icon, end } = item
  const inside = within(useLocation().pathname, item)
  return (
    <NavLink
      to={to}
      end={end}
      title={compact ? label : undefined}
      className={({ isActive }) =>
        cn(
          "group relative flex items-center rounded-xl font-semibold transition-colors",
          compact ? "h-14 flex-col justify-center gap-0.5 text-[10.5px]" : "h-10 gap-3 px-3 text-[14.5px]",
          isActive || inside ? "bg-pen-soft text-pen" : "text-hint hover:bg-raised hover:text-ink",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={compact ? 21 : 19} strokeWidth={isActive || inside ? 2.3 : 1.9} className="shrink-0" />
          <span className={cn("truncate", compact && "max-w-[72px]")}>{label}</span>
        </>
      )}
    </NavLink>
  )
}

/**
 * Yon panel: planshetda (md) — ixcham ikonlar, kompyuterda (lg) — to'liq menyu.
 * Telefonda ko'rinmaydi (u yerda pastki menyu).
 */
function SideNav({ onAccount }: { onAccount: () => void }) {
  const role = useSession((s) => s.role)
  const name = useSession((s) => s.studentName)
  const meId = useSession((s) => s.studentId)
  const canTeach = useSession((s) => s.canTeach)
  const isMock = useSession((s) => s.isMock)
  const platformAdmin = useSession((s) => s.platformAdmin)
  const navigate = useNavigate()
  const { pick, noTeach } = useRoleSwitch()
  const items = NAV[role]
  const extra = [
    ...(role === "teacher" ? TEACHER_EXTRA : []),
    ...(platformAdmin ? [{ to: "/admin", label: "Admin panel", icon: ShieldCheck }] : []),
  ]

  const body = (compact: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cn("flex items-center gap-2.5", compact ? "justify-center py-5" : "px-5 py-5")}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pen text-[15px] font-extrabold text-primary-fg">T</span>
        {!compact && <span className="text-[19px] font-bold tracking-[-0.02em]">TestAI</span>}
      </div>

      {role === "teacher" && (
        <div className={compact ? "px-3 pb-3" : "px-4 pb-4"}>
          <button
            type="button"
            onClick={() => {
              useDraft.getState().set({ course: null })
              navigate("/teacher/new")
            }}
            title={compact ? "Yangi test" : undefined}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-xl bg-pen font-semibold text-primary-fg transition hover:brightness-110 active:scale-[0.98]",
              compact ? "h-12" : "h-11 text-[15px]",
            )}
          >
            <Plus size={19} strokeWidth={2.4} />
            {!compact && "Yangi test"}
          </button>
        </div>
      )}

      <nav aria-label="Asosiy bo'limlar" className={cn("flex flex-col gap-0.5", compact ? "px-2" : "px-3")}>
        {items.map((it) => (
          <SideLink key={it.to} item={it} compact={compact} />
        ))}
      </nav>

      {extra.length > 0 && (
        <nav aria-label="Qo'shimcha" className={cn("mt-4 flex flex-col gap-0.5 border-t border-line pt-4", compact ? "px-2" : "px-3")}>
          {extra.map((it) => (
            <SideLink key={it.to} item={it} compact={compact} />
          ))}
        </nav>
      )}

      <div className="mt-auto space-y-3 p-3">
        {!compact && (canTeach || isMock) && (
          <div>
            <Tabs
              value={role}
              onChange={pick}
              items={[
                { value: "teacher", label: "O'qituvchi" },
                { value: "student", label: "O'quvchi" },
              ]}
            />
            {noTeach && <p className="mt-2 px-1 text-[12px] leading-snug text-hint">Botni guruhingizga qo'shib, admin qiling.</p>}
          </div>
        )}
        <button
          type="button"
          onClick={onAccount}
          title={compact ? name || "Profil" : undefined}
          className={cn(
            "flex w-full items-center gap-3 rounded-xl text-left transition-colors hover:bg-raised",
            compact ? "justify-center p-1.5" : "p-2",
          )}
        >
          <Avatar id={meId} name={name || "Siz"} size={36} />
          {!compact && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">{name || "Profil"}</span>
              <span className="block text-[12px] text-hint">{role === "teacher" ? "O'qituvchi" : "O'quvchi"} · sozlamalar</span>
            </span>
          )}
        </button>
      </div>
    </div>
  )

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden border-r border-line bg-card md:block md:w-[88px] lg:w-[256px] 2xl:w-[280px]">
      <div className="h-full overflow-y-auto lg:hidden">{body(true)}</div>
      <div className="hidden h-full overflow-y-auto lg:block">{body(false)}</div>
    </aside>
  )
}

export function AppShell() {
  const role = useSession((s) => s.role)
  const name = useSession((s) => s.studentName)
  const meId = useSession((s) => s.studentId)
  const items = NAV[role]
  const { pathname } = useLocation()
  const isRoot = ROOTS.has(pathname.replace(/\/$/, "") || "/")
  const [account, setAccount] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const title = TITLES[pathname.replace(/\/$/, "") || "/"] ?? ""

  return (
    // --side-w: yon panel kengligi (pastda yopishgan tugmalar shuncha chapdan boshlanadi)
    <div className="min-h-dvh [--side-w:0px] md:pl-[88px] md:[--side-w:88px] lg:pl-[256px] lg:[--side-w:256px] 2xl:pl-[280px] 2xl:[--side-w:280px]">
      <SideNav onAccount={() => setAccount(true)} />
      {isRoot && (
        <header className="sticky top-0 z-20 border-b border-transparent bg-paper/80 backdrop-blur-xl backdrop-saturate-150">
          <div className="mx-auto flex h-[60px] max-w-[640px] items-center gap-2 px-4 md:h-[72px] md:max-w-[var(--page-w)] md:px-8 2xl:px-10">
            <h1 className="min-w-0 flex-1 truncate text-[26px] font-bold tracking-[-0.03em] md:text-[30px]">{title}</h1>
            <div ref={setSlot} className="flex shrink-0 items-center gap-2" />
            <button
              type="button"
              aria-label="Profil va sozlamalar"
              onClick={() => {
                haptic.tap()
                setAccount(true)
              }}
              className="shrink-0 rounded-full ring-2 ring-card transition active:scale-95 md:hidden"
            >
              <Avatar id={meId} name={name || "Siz"} size={36} />
            </button>
          </div>
        </header>
      )}

      <main className={cn(isRoot && "pb-24 md:pb-10")}>
        <ShellSlot.Provider value={isRoot ? slot : null}>
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </ShellSlot.Provider>
      </main>

      {isRoot && (
        <nav
          aria-label="Asosiy bo'limlar"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden"
        >
          <div
            className="mx-auto grid max-w-[560px] px-2"
            style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
          >
            {items.map((it) => {
              const { to, label, icon: Icon, end } = it
              const inside = within(pathname, it)
              return (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => haptic.select()}
                className={({ isActive }) =>
                  cn(
                    "flex flex-col items-center gap-1 pb-2 pt-2 text-[11px] font-semibold transition-colors",
                    isActive || inside ? "text-pen" : "text-hint hover:text-ink",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative grid h-8 w-14 place-items-center">
                      {(isActive || inside) && (
                        <motion.span
                          layoutId="tab-pill"
                          className="absolute inset-0 rounded-full bg-pen-soft"
                          transition={{ type: "spring", stiffness: 520, damping: 40 }}
                        />
                      )}
                      <Icon size={21} strokeWidth={isActive || inside ? 2.3 : 1.9} className="relative" />
                    </span>
                    <span>{label}</span>
                  </>
                )}
              </NavLink>
              )
            })}
          </div>
        </nav>
      )}

      <AccountSheet open={account} onClose={() => setAccount(false)} />
      {/* Fani tanlanmagan guruh bo'lsa — admindan so'raymiz */}
      {role === "teacher" && <SubjectGate />}
    </div>
  )
}
