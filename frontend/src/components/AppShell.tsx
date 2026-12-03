import { Link, NavLink, Outlet, useNavigate } from "react-router-dom"
import {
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
import { useSession, type Role } from "@/store/session"
import { planOf, useBilling } from "@/store/billing"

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
    { to: "/teacher/billing", label: "Tarif", icon: CreditCard },
  ],
  student: [
    { to: "/student", label: "Testlar", icon: ClipboardList, end: true },
    { to: "/student/rating", label: "Reyting", icon: Trophy },
    { to: "/student/results", label: "Natijalarim", icon: History },
  ],
}

/**
 * Guruh admini o'qituvchi va o'quvchi ko'rinishlari orasida almashadi.
 * Demo rejimda (Telegram'siz) bu boshqa foydalanuvchi — sahifa qayta yuklanadi.
 */
function RoleSwitch({ className }: { className?: string }) {
  const { role, isMock, canTeach, setRole } = useSession()
  const navigate = useNavigate()
  if (!isMock && !canTeach) return null
  const pick = (r: Role) => {
    if (r === role) return
    if (isMock) {
      window.location.href = `/${r}?role=${r}`
      return
    }
    setRole(r)
    navigate(r === "teacher" ? "/teacher" : "/student")
  }
  return (
    <div className={cn("flex rounded-xl bg-hint/15 p-1 text-sm font-semibold", className)}>
      {(["teacher", "student"] as Role[]).map((r) => (
        <button
          key={r}
          onClick={() => pick(r)}
          className={cn(
            "flex-1 rounded-lg px-3 py-1.5 transition",
            role === r ? "bg-bg shadow-sm" : "text-hint",
          )}
        >
          {r === "teacher" ? "O'qituvchi" : "O'quvchi"}
        </button>
      ))}
    </div>
  )
}

function QuotaChip() {
  const plan = useBilling((s) => s.plan)
  const used = useBilling((s) => s.aiUsed)
  const limit = planOf(plan).scans
  const left = Math.max(0, limit - used)
  return (
    <Link
      to="/teacher/billing"
      className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
    >
      <Sparkles size={16} />
      AI skaner: {left} ta qoldi
    </Link>
  )
}

export function AppShell() {
  const role = useSession((s) => s.role)
  const isMock = useSession((s) => s.isMock)
  const canTeach = useSession((s) => s.canTeach)
  const items = NAV[role]

  return (
    <div className="min-h-dvh">
      {/* Kompyuter / planshet: yon panel */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col gap-6 border-r border-border bg-bg p-4 lg:flex">
        <div className="flex items-center gap-2 px-2 pt-2 text-xl font-bold">
          <GraduationCap className="text-primary" />
          TestMarkaz
        </div>
        <nav className="flex flex-col gap-1">
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 font-medium transition",
                  isActive ? "bg-primary/10 text-primary" : "text-hint hover:bg-hint/10",
                )
              }
            >
              <Icon size={20} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          {role === "teacher" && <QuotaChip />}
          {(isMock || canTeach) && (
            <div>
              <p className="mb-2 px-1 text-xs text-hint">{isMock ? "Demo rejimi: rolni almashtirish" : "Ko'rinish"}</p>
              <RoleSwitch />
            </div>
          )}
        </div>
      </aside>

      {/* Telefon: yuqori panel */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-bg px-4 py-2.5 lg:hidden">
        <div className="flex items-center gap-2 font-bold">
          <GraduationCap className="text-primary" size={22} />
          TestMarkaz
        </div>
        <RoleSwitch className="w-52" />
      </header>

      <main className="pb-24 lg:pb-8 lg:pl-64">
        <Outlet />
      </main>

      {/* Telefon: pastki navigatsiya */}
      <nav
        className="fixed inset-x-0 bottom-0 z-20 grid border-t border-border bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                "flex flex-col items-center gap-0.5 py-2 text-xs font-medium",
                isActive ? "text-primary" : "text-hint",
              )
            }
          >
            <Icon size={22} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}