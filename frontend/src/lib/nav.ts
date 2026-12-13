import { useCallback, useEffect, useLayoutEffect, useState } from "react"
import { useLocation, useNavigate, useNavigationType, type NavigateFunction } from "react-router-dom"

/**
 * Ilova ichidagi yurish tarixi. "Orqaga" foydalanuvchi kelgan joyga qaytaradi: o'sha sahifa, o'sha filtr, o'sha
 * balandlik. To'g'ridan-to'g'ri (bot havolasidan) ochilgan sahifada tarix yo'q — unda belgilangan sahifaga boradi.
 */
type Entry = { key: string; path: string; y: number }
const KEY = "nav-stack"

const load = (): Entry[] => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "[]")
  } catch {
    return []
  }
}
let stack: Entry[] = load()
const save = () => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stack.slice(-40)))
  } catch {
    /* ixtiyoriy */
  }
}
const pathOf = (p: string) => p.split("?")[0]
/** Test yaratish bosqichlari: tugagach ularga qaytilmaydi */
const isFlow = (p: string) => /^\/(teacher\/(new|edit|launch|exam\/)|join\/)/.test(p)

export function goBack(navigate: NavigateFunction, to: string | true) {
  const top = stack.length - 1
  const here = pathOf(stack[top]?.path ?? "")
  // Yaratish oqimi ichida: bosqichlar o'z tartibida qaytadi
  if (typeof to === "string" && isFlow(to)) {
    if (pathOf(stack[top - 1]?.path ?? "") === pathOf(to)) navigate(-1)
    else navigate(to)
    return
  }
  for (let i = top - 1; i >= 0; i--) {
    const p = pathOf(stack[i].path)
    if (p !== here && p !== "/" && !isFlow(p)) {
      navigate(i - top)
      return
    }
  }
  navigate(to === true ? "/" : to, { replace: true })
}

/** App ichida bir marta: tarix va scroll holatini yuritadi */
export function useNavTracker() {
  const loc = useLocation()
  const type = useNavigationType()
  useLayoutEffect(() => {
    const path = loc.pathname + loc.search
    const top = stack[stack.length - 1]
    if (top?.key === loc.key && top.path === path) return
    let y = 0
    const at = stack.findIndex((e) => e.key === loc.key && pathOf(e.path) === loc.pathname)
    if (type === "POP" && at >= 0) {
      stack = stack.slice(0, at + 1)
      y = stack[at].y
    } else if (type === "REPLACE" && top) {
      if (pathOf(top.path) === loc.pathname) {
        stack[stack.length - 1] = { ...top, key: loc.key, path }
        save()
        return // faqat filtr yoki tab almashdi — joyidan siljimaydi
      }
      stack[stack.length - 1] = { key: loc.key, path, y: 0 }
    } else if (type === "POP") stack = [{ key: loc.key, path, y: 0 }]
    else stack.push({ key: loc.key, path, y: 0 })
    save()

    // Ma'lumot kelib, sahifa cho'zilguncha kutiladi; foydalanuvchi o'zi sursa — to'xtaydi
    let stop = false
    const end = () => {
      stop = true
    }
    const t0 = Date.now()
    const step = () => {
      if (stop) return
      window.scrollTo(0, y)
      if (y > 0 && Math.abs(window.scrollY - y) > 2 && Date.now() - t0 < 2500) requestAnimationFrame(step)
      else stop = true
    }
    step()
    const onScroll = () => {
      const e = stack[stack.length - 1]
      if (stop && e?.key === loc.key) e.y = window.scrollY
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("touchstart", end, { passive: true })
    window.addEventListener("wheel", end, { passive: true })
    window.addEventListener("pagehide", save)
    return () => {
      stop = true
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("touchstart", end)
      window.removeEventListener("wheel", end)
      window.removeEventListener("pagehide", save)
    }
  }, [loc.key]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** useState kabi, lekin sahifadan chiqib qaytganda ham saqlanadi (filtr, qidiruv, tanlangan guruh) */
export function useKept<T>(key: string, initial: T) {
  const id = `kept:${key}`
  const [v, setV] = useState<T>(() => {
    try {
      const s = sessionStorage.getItem(id)
      return s == null ? initial : (JSON.parse(s) as T)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem(id, JSON.stringify(v))
    } catch {
      /* ixtiyoriy */
    }
  }, [id, v])
  return [v, setV] as const
}

export function useGoBack(to: string | true) {
  const navigate = useNavigate()
  return useCallback(() => goBack(navigate, to), [navigate, to])
}

/** Test sahifasidan chiqish: "Natijalarim"dan kirilgan bo'lsa o'sha ro'yxatga (joyi bilan), aks holda testlarga */
export function useTestExit() {
  const navigate = useNavigate()
  const fromResults = (useLocation().state as { from?: string } | null)?.from === "results"
  const home = fromResults ? "/student/results" : "/student"
  return { fromResults, home, exit: () => (fromResults ? goBack(navigate, home) : navigate(home)) }
}
