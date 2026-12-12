import { useEffect, useState } from "react"
import * as api from "@/lib/api"

/** keepTheme — ilova ichida: tema allaqachon Telegram'dan olingan.
 * Narxlar, bot nomi va rekvizitlar (kirishsiz). Yuklanmasa — null, sahifa ularsiz ham o'qiladi */
export function usePublicInfo(keepTheme = false) {
  const [info, setInfo] = useState<api.PublicInfo | null>(null)
  useEffect(() => {
    if (!keepTheme) document.documentElement.dataset.theme = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    api.getPublicInfo().then(setInfo).catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return info
}
