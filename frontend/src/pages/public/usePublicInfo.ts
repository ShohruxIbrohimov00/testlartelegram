import { useEffect, useState } from "react"
import * as api from "@/lib/api"

/** Narxlar, bot nomi va rekvizitlar (kirishsiz). Yuklanmasa — null, sahifa ularsiz ham o'qiladi */
export function usePublicInfo() {
  const [info, setInfo] = useState<api.PublicInfo | null>(null)
  useEffect(() => {
    document.documentElement.dataset.theme = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    api.getPublicInfo().then(setInfo).catch(() => {})
  }, [])
  return info
}
