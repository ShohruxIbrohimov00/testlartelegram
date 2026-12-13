/*
 * Ikki til: o'zbekcha va ruscha. Koddagi matnlar o'zbekcha yoziladi, yig'ishda i18n/plugin.mjs ularni
 * __t("...") ga aylantiradi, tarjimasi i18n/ru.json da. Til almashganda sahifa qayta yuklanadi:
 * modul yuklanganda hisoblanadigan matnlar (menyu, ro'yxatlar) ham yangi tilda bo'lsin.
 */
import { createElement, Fragment, type ReactNode } from "react"

export type Lang = "uz" | "ru"
const KEY = "lang"

function detect(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    if (v === "uz" || v === "ru") return v
  } catch {
    /* maxfiy oyna */
  }
  const tg = window.Telegram?.WebApp?.initDataUnsafe?.user as { language_code?: string } | undefined
  return tg?.language_code?.startsWith("ru") ? "ru" : "uz"
}

export const lang: Lang = detect()
document.documentElement.lang = lang

// Lug'at faqat ruscha tanlaganlarga yuklanadi
let dict: Record<string, string> = {}
if (lang === "ru") {
  try {
    dict = (await import("../../i18n/ru.json")).default
  } catch {
    /* yuklanmasa, o'zbekcha ko'rinadi */
  }
}

export function setLang(l: Lang) {
  if (l === lang) return
  try {
    localStorage.setItem(KEY, l)
  } catch {
    /* maxfiy oyna */
  }
  window.location.reload()
}

/** Ruscha son shakli: 1 тест, 2 теста, 5 тестов */
export function plural(n: number, one: string, few: string, many: string) {
  if (!Number.isInteger(n)) return few
  const a = Math.abs(n) % 100
  const b = a % 10
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many
}

/** Alohida argument bo'lib keladigan birliklar: {1#0} — 1-so'zning 0-songa mos shakli */
const UNITS: Record<string, [string, string, string]> = {
  вопросов: ["вопрос", "вопроса", "вопросов"],
  карточек: ["карточка", "карточки", "карточек"],
}

// {0} | {0:один|два|много} | {1#0} | {0!} (ataylab tushirilgan)
const SLOT = /\{(\d+)(?::([^}|]*)\|([^}|]*)\|([^}|]*)|#(\d+)|(!))?\}/g

function fill(key: string, args: unknown[]): unknown[] {
  const s = dict[key] ?? key
  const out: unknown[] = []
  let at = 0
  for (const m of s.matchAll(SLOT)) {
    out.push(s.slice(at, m.index))
    at = m.index + m[0].length
    const v = args[Number(m[1])]
    if (m[2] !== undefined) out.push(plural(Number(v), m[2], m[3], m[4]))
    else if (m[5] !== undefined) {
      const u = UNITS[String(v)]
      out.push(u ? plural(Number(args[Number(m[5])]), ...u) : v)
    } else if (!m[6]) out.push(v)
  }
  out.push(s.slice(at))
  return out
}

/** Matn (argumentlar shablon qatoridagidek qo'yiladi) */
export function __t(key: string, ...args: unknown[]): string {
  if (!args.length) return dict[key] ?? key
  return fill(key, args).map(String).join("")
}

/** JSX ichidagi matn: argumentlar React tugunlari bo'lishi mumkin */
export function __x(key: string, ...args: unknown[]): ReactNode {
  return createElement(Fragment, null, ...(fill(key, args) as ReactNode[]))
}

const UZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]
const RU_MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
const RU_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]

/** Oy nomi (bosh kelishikda): 0 — yanvar */
export const MONTH_NAMES = lang === "ru" ? RU_MONTHS : UZ_MONTHS
/** "17-dekabr" / "17 декабря" */
export const dayMonth = (day: number, month: number) => (lang === "ru" ? `${day} ${RU_OF[month]}` : `${day}-${UZ_MONTHS[month]}`)
