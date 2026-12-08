import { useState } from "react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import { motion } from "motion/react"
import { Building2, ClipboardList, CreditCard, Globe, History, Medal, Megaphone, Sparkles, Trophy, Users, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { useSession, type Role } from "@/store/session"
import { useTests } from "@/store/tests"
import { currentPlan, daysLeft, useBilling } from "@/store/billing"
import { ShellSlot } from "@/components/Screen"
import { Avatar } from "@/components/Avatar"
import { Sheet } from "@/components/ui/modal"
import { Tabs } from "@/components/ui/tabs"
import { Row, Section } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { SubjectGate } from "@/components/SubjectPicker"

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

const NAV: Record<Role, NavItem[]> = {
  teacher: [
    { to: "/teacher", label: "Testlar", icon: ClipboardList, end: true },
    { to: "/teacher/groups", label: "Guruhlar", icon: Users },
    { to: "/teacher/rating", label: "Reyting", icon: Trophy },
    { to: "/teacher/billing", label: "Obuna", icon: CreditCard },
  ],
  student: [
    { to: "/student", label: "Testlar", icon: ClipboardList, end: true },
    { to: "/student/achievements", label: "Yutuqlar", icon: Medal },
    { to: "/student/rating", label: "Reyting", icon: Trophy },
    { to: "/student/results", label: "Natijalar", icon: History },
  ],
}

/** Yuqori qatordagi sarlavha (asosiy bo'limlar) */
const TITLES: Record<string, string> = {
  "/teacher": "Testlar",
  "/teacher/groups": "Guruhlarim",
  "/teacher/rating": "Reyting",
  "/teacher/billing": "Obuna",
  "/student": "Testlar",
  "/student/rating": "Reyting",
  "/student/results": "Natijalarim",
  "/student/achievements": "Yutuqlar",
}

/** Pastki menyu faqat asosiy bo'limlarda ko'rinadi; ichki sahifalarda — "Orqaga" */
const ROOTS = new Set(Object.values(NAV).flatMap((items) => items.map((i) => i.to)))

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { role, isMock, canTeach, setRole, studentName, platformAdmin } = useSession()
  const navigate = useNavigate()
  const view = useBilling((s) => s.view)
  const current = currentPlan(view)

  const groups = useTests((s) => s.groups)
  const adminIds = useTests((s) => s.adminGroupIds)
  const bot = useTests((s) => s.botUsername)
  const [noTeach, setNoTeach] = useState(false)
  // Tanlangan ko'rinishga mos guruhlar: o'qituvchi — admin bo'lganlari, o'quvchi — a'zo bo'lganlari
  const shown = groups.filter((g) => (role === "teacher") === adminIds.includes(g.id))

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
    onClose()
    navigate(r === "teacher" ? "/teacher" : "/student")
  }

  return (
    <Sheet open={open} onClose={onClose} title={studentName || "Profil"}>
      <div className="space-y-5 pb-3">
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
        <Section title={role === "teacher" ? "Mening guruhlarim (admin)" : "Guruhlarim"}>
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
        {role === "teacher" && platformAdmin && (
          <Section title="Admin">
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
              title={current && view.active ? `${current.name} tarifi` : "Obuna yo'q"}
              subtitle={
                current && view.active && view.sub ? (
                  <span className="flex items-center gap-2">
                    <Progress value={(view.usedTests / current.tests) * 100} className="h-1 w-16" />
                    {view.usedTests}/{current.tests} test · {daysLeft(view.sub.until)} kun qoldi
                  </span>
                ) : (
                  "Guruhlarga test chiqarish uchun tarif tanlang"
                )
              }
            />
          </Section>
        )}
      </div>
    </Sheet>
  )
}

export function AppShell() {
  const role = useSession((s) => s.role)
  const name = useSession((s) => s.studentName)
  const items = NAV[role]
  const { pathname } = useLocation()
  const isRoot = ROOTS.has(pathname.replace(/\/$/, "") || "/")
  const [account, setAccount] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const title = TITLES[pathname.replace(/\/$/, "") || "/"] ?? ""

  return (
    <div className="min-h-dvh">
      {isRoot && (
        <header className="sticky top-0 z-20 bg-paper/85 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-[640px] items-center gap-2 px-4">
            <h1 className="min-w-0 flex-1 truncate text-[22px] font-bold tracking-[-0.025em]">{title}</h1>
            <div ref={setSlot} className="flex shrink-0 items-center gap-2" />
            <button
              type="button"
              aria-label="Profil va sozlamalar"
              onClick={() => {
                haptic.tap()
                setAccount(true)
              }}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-card pl-1 pr-1 text-[13px] font-semibold shadow-card transition active:scale-95 min-[380px]:pr-3"
            >
              <Avatar name={name || "Siz"} size={32} />
              <span className="hidden min-[380px]:inline">{role === "teacher" ? "O'qituvchi" : "O'quvchi"}</span>
            </button>
          </div>
        </header>
      )}

      <main className={cn(isRoot && "pb-28")}>
        <ShellSlot.Provider value={isRoot ? slot : null}>
          <Outlet />
        </ShellSlot.Provider>
      </main>

      {isRoot && (
        <nav
          aria-label="Asosiy bo'limlar"
          className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(10px,env(safe-area-inset-bottom))]"
        >
          <div
            className="mx-auto grid max-w-[440px] rounded-[26px] border border-line bg-card/85 p-1.5 shadow-float backdrop-blur-xl"
            style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
          >
            {items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => haptic.select()}
                className={({ isActive }) =>
                  cn(
                    "relative flex flex-col items-center gap-0.5 rounded-[20px] py-2 text-[11px] font-semibold transition-colors",
                    isActive ? "text-pen" : "text-hint",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="tab-pill"
                        className="absolute inset-0 rounded-[20px] bg-pen-soft"
                        transition={{ type: "spring", stiffness: 500, damping: 38 }}
                      />
                    )}
                    <Icon size={22} strokeWidth={isActive ? 2.3 : 1.9} className="relative" />
                    <span className="relative">{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}

      <AccountSheet open={account} onClose={() => setAccount(false)} />
      {/* Fani tanlanmagan guruh bo'lsa — admindan so'raymiz */}
      {role === "teacher" && <SubjectGate />}
    </div>
  )
}
