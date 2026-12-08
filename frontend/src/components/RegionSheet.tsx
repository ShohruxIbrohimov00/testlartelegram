import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { Group } from "@/lib/types"

export const REGIONS = [
  ["toshkent-sh", "Toshkent shahri"], ["toshkent", "Toshkent viloyati"], ["andijon", "Andijon"], ["fargona", "Farg'ona"],
  ["namangan", "Namangan"], ["samarqand", "Samarqand"], ["buxoro", "Buxoro"], ["navoiy", "Navoiy"],
  ["qashqadaryo", "Qashqadaryo"], ["surxondaryo", "Surxondaryo"], ["jizzax", "Jizzax"], ["sirdaryo", "Sirdaryo"],
  ["xorazm", "Xorazm"], ["qoraqalpogiston", "Qoraqalpog'iston"],
] as const

export const regionLabel = (code?: string) => REGIONS.find(([c]) => c === code)?.[1] ?? ""

/** Guruhning viloyati va haftalik viloyat reytingida qatnashish (admin roziligi) */
export function RegionSheet({ group, open, onClose, onSaved }: { group: Group; open: boolean; onClose: () => void; onSaved: (g: Group) => void }) {
  const [region, setRegion] = useState(group.region ?? "")
  const [on, setOn] = useState(group.regionRating ?? true)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setRegion(group.region ?? "")
      setOn(group.region ? !!group.regionRating : true)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true)
    try {
      const g = await api.setGroupRegion(group.id, region, on && !!region)
      toast.success(g.regionRating ? "Guruh viloyat reytingida" : "Saqlandi")
      onSaved(g)
      onClose()
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Viloyat reytingi"
      description="Har hafta viloyatlar o'rtasida reyting: o'quvchilarning XP'si viloyatingiz hisobiga qo'shiladi va kanalda e'lon qilinadi."
      footer={
        <Button size="lg" className="w-full" disabled={busy || (!region && !group.region)} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4 pb-2">
        <Select
          title="Viloyatni tanlang"
          placeholder="Viloyatni tanlang"
          value={region}
          onChange={setRegion}
          options={REGIONS.map(([value, label]) => ({ value, label }))}
        />
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3">
          <span className="text-[15px]">Haftalik reytingda qatnashish</span>
          <Switch checked={on && !!region} disabled={!region} onChange={setOn} label="Haftalik reytingda qatnashish" />
        </label>
        <p className="text-[13px] leading-snug text-hint">
          Ommaviy kanalda o'quvchilar ismi qisqartirib ko'rsatiladi («Aziz R.»), guruh nomi ko'rsatilmaydi. Istalgan vaqtda o'chirishingiz mumkin.
        </p>
      </div>
    </Sheet>
  )
}
