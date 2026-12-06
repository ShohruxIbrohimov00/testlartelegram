// src/store/session.ts
import { create } from "zustand"
import { persist } from "zustand/middleware"
import type { Role } from "@/lib/types"
import { setDevRole, setStudentId } from "@/lib/api"

export type { Role } // ← AppShell.tsx uchun qo'shildi

interface SessionState {
  /** Telegram'siz brauzerda ishlayapti (backend DEV_AUTH=1 bo'lishi kerak) */
  isMock: boolean
  /** Kamida bitta guruhda admin — o'qituvchi bo'limi ochiq */
  canTeach: boolean
  /** Platforma admini: to'lov cheklarini tasdiqlaydi */
  platformAdmin: boolean
  setPlatformAdmin: (v: boolean) => void
  role: Role
  studentId: string
  studentName: string
  emptyDemo: boolean
  setIsMock: (v: boolean) => void
  setCanTeach: (v: boolean) => void
  setRole: (r: Role) => void
  setStudentId: (id: string) => void
  setStudentName: (n: string) => void
  setEmptyDemo: (v: boolean) => void
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      isMock: true,
      canTeach: false,
      platformAdmin: false,
      setPlatformAdmin: (platformAdmin) => set({ platformAdmin }),
      role: "teacher",
      studentId: "s5",
      studentName: "",
      emptyDemo: false,
      setIsMock: (isMock) => set({ isMock }),
      setCanTeach: (canTeach) => set({ canTeach }),
      setRole: (role) => {
        setDevRole(role)
        set({ role })
      },
      setStudentId: (studentId) => {
        setStudentId(studentId)
        set({ studentId })
      },
      setStudentName: (studentName) => set({ studentName }),
      setEmptyDemo: (emptyDemo) => set({ emptyDemo }),
    }),
    {
      name: "session",
      // isMock har safar qayta aniqlanadi, saqlanmaydi
      partialize: ({ role, canTeach, studentId, studentName, emptyDemo }) => ({ role, canTeach, studentId, studentName, emptyDemo }),
    },
  ),
)

setStudentId(useSession.getState().studentId)
setDevRole(useSession.getState().role)