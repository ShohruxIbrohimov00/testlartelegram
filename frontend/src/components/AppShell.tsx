import { useState } from "react"
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import { motion } from "motion/react"
import {
  Building2,
  ClipboardList,
  CreditCard,
  GraduationCap,
  History,
  Sparkles,
  Trophy,
  Users,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"
import { useSession, type Role } from "@/store/session"
import { currentPlan, daysLeft, useBilling } from "@/store/billing"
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
    { to: "/student/rating", label: "Reyting", icon: Trophy },
    { to: "/student/results", label: "Natijalarim", icon: History },
  ],
}

/** Pastki menyu faqat asosiy bo'limlarda ko'rinadi; ichki sahifalarda — "Orqaga" */
const ROOTS = new Set(Object.values(NAV).flatMap((items) => items.map((i) => i.to)))

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { role, isMock, canTeach, setRole, studentName } = useSession()
  const navigate = useNavigate()
  const view = useBilling((s) => s.view)
  const current = currentPlan(view)

  const pick = (r: Role) => {
    if (r === role) return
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
        {(isMock || canTeach) && (
          <Section
            title="Ko'rinish"
            footer={
              isMock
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

  return (
    <div className="min-h-dvh">
      {isRoot && (
        <div className="mx-auto flex max-w-[640px] items-center justify-between px-4 pt-3">
          <Link to={`/${role}`} className="flex items-center gap-2 text-[15px] font-bold tracking-[-0.01em]">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-pen text-primary-fg">
              <GraduationCap size={16} />
            </span>
            TestMarkaz
          </Link>
          <button
            type="button"
            aria-label="Profil va sozlamalar"
            onClick={() => {
              haptic.tap()
              setAccount(true)
            }}
            className="flex items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 text-[13px] font-semibold shadow-card transition active:scale-95"
          >
            <Avatar name={name || "Siz"} size={26} />
            {role === "teacher" ? "O'qituvchi" : "O'quvchi"}
          </button>
        </div>
      )}

      <main className={cn(isRoot && "pb-28")}>
        <Outlet />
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
