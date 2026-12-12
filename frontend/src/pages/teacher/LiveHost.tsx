import { cn } from "@/lib/utils"
import { useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ChevronRight, Copy, Flag, MoreHorizontal, Play, SearchX, Trophy } from "lucide-react"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Screen } from "@/components/Screen"
import { TypeBadge, QuestionPrompt } from "@/components/question/QuestionView"
import { AutoCountdown, LiveDistribution, LiveLobby, LiveOffline, LiveTimer, LiveTopList } from "@/components/live/LiveParts"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Progress } from "@/components/ui/progress"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { useCountdown, useLive } from "@/lib/live"
import { haptic } from "@/lib/telegram"
import type { LiveState } from "@/lib/types"
import { useTestLink } from "@/store/teacherData"
import { useTests } from "@/store/tests"

/**
 * O'qituvchi: jonli musobaqani boshqarish.
 * Kutish zali → savol (taqsimot jonli ko'rinadi) → natija va top-5 → keyingi savol → yakun.
 */
export function LiveHost() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const { state, offset, connected, error } = useLive(id)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const testLink = useTestLink()

  const step = async (finish = false) => {
    setBusy(true)
    try {
      haptic.tap()
      await api.liveNext(id, finish)
      if (finish || (state?.phase === "reveal" && state.index + 1 >= state.total)) {
        // Testlar ro'yxatida holat yangilansin
        useTests.setState((s) => ({ tests: s.tests.map((t) => (t.id === id ? { ...t, status: "finished" } : t)) }))
      }
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  if (error)
    return (
      <Screen back="/teacher/library">
        <EmptyState
          icon={<SearchX size={26} />}
          title={error.status === 409 ? "Musobaqa faol emas" : "Musobaqani ochib bo'lmadi"}
          text={error.status === 409 ? "Musobaqa tugagan yoki hali boshlanmagan." : error.message}
          action={
            error.status === 409 ? (
              <Button onClick={() => navigate(`/teacher/results/${id}`)}>Natijalarni ochish</Button>
            ) : (
              <Button onClick={() => navigate("/teacher/library")}>Testlarga qaytish</Button>
            )
          }
        />
      </Screen>
    )

  if (!state)
    return (
      <Screen back="/teacher/library" title="Jonli musobaqa">
        <PageSkeleton />
      </Screen>
    )

  const copy = () => {
    navigator.clipboard?.writeText(testLink(id))
    toast.success("Havola nusxalandi")
  }

  return (
    <Screen
      back="/teacher/library"
      title={state.title}
      subtitle={
        state.phase === "lobby"
          ? `Kutish zali · ${state.total} ta savol, har biriga ${state.sec} soniya`
          : state.phase === "done"
            ? "Musobaqa tugadi"
            : `${state.index + 1}-savol, ${state.total} tadan`
      }
      actions={
        state.phase !== "done" && (
          <Button size="icon" variant="secondary" aria-label="Boshqa amallar" onClick={() => setMenu(true)}>
            <MoreHorizontal size={20} />
          </Button>
        )
      }
      bottom={<HostAction state={state} busy={busy} onStep={() => step()} onResults={() => navigate(`/teacher/results/${id}`)} />}
    >
      {!connected && <LiveOffline />}
      {state.phase === "lobby" && (
        <>
          <LiveLobby players={state.players} names={state.joined ?? []} />
          <p className="px-4 text-center text-sm text-hint">
            {state.startsAt ? (
              <>
                {state.auto ? "Guruh bu testni o'zi tanladi (/test_ishlaylik). " : ""}Musobaqa o'zi boshlanadi —{" "}
                <AutoCountdown at={state.startsAt} offset={offset} label="boshlanishiga" />. Xohlasangiz, hozir boshlang.
              </>
            ) : (
              `Guruhga "Musobaqaga kirish" tugmali xabar yuborildi. O'quvchilar kirib bo'lgach, "Boshlash"ni bosing.`
            )}
          </p>
        </>
      )}
      <div className={cn("flex flex-col gap-5", state.phase === "reveal" && "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start lg:gap-8")}>
      {(state.phase === "question" || state.phase === "reveal") && <QuestionPanel state={state} offset={offset} />}
      {state.phase === "done" && (
        <div className="flex flex-col items-center py-2 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-warning/15 text-warning">
            <Trophy size={30} />
          </span>
          <h2 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">Musobaqa tugadi</h2>
          <p className="mt-1 text-sm text-hint">{state.players} kishi qatnashdi. Natijalar reytingga yozildi, top-3 guruhga yuborildi.</p>
        </div>
      )}
      {(state.phase === "reveal" || state.phase === "done") && (
        <LiveTopList top={state.top ?? []} title={state.phase === "done" ? "G'oliblar" : "Top-5"} />
      )}
      </div>

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        title={state.title}
        actions={[
          { label: "Havolani nusxalash", icon: <Copy size={18} />, onSelect: copy },
          { label: "Musobaqani yakunlash", icon: <Flag size={18} />, danger: true, onSelect: () => setConfirmEnd(true) },
        ]}
      />
      <ConfirmModal
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        onConfirm={() => step(true)}
        title="Musobaqa yakunlansinmi?"
        text="Qolgan savollar berilmaydi. Hozirgi ballar natija sifatida yoziladi va guruhga top-3 yuboriladi."
        confirmLabel="Yakunlash"
        danger
      />
    </Screen>
  )
}

function QuestionPanel({ state, offset }: { state: LiveState; offset: number }) {
  const left = useCountdown(state.phase === "question" ? state.deadline : undefined, offset)
  const q = state.question
  if (!q) return null
  const reveal = state.phase === "reveal"
  return (
    <div className="space-y-4">
      {state.phase === "question" ? (
        <LiveTimer left={left} total={state.sec} />
      ) : (
        <p className="text-[13px] font-semibold text-success">Javoblar yopildi — to'g'ri javob belgilandi</p>
      )}
      <div className="space-y-2 rounded-card bg-card p-4 shadow-card">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-hint">
          {state.index + 1}-savol <TypeBadge type={q.type} />
        </p>
        <QuestionPrompt q={q} className="lg:text-[30px]" />
      </div>
      <div className="space-y-1.5 px-1">
        <div className="flex justify-between text-[13px]">
          <span className="font-semibold text-hint">Javob berdi</span>
          <span className="tabular font-semibold">
            {state.answered} / {state.players}
          </span>
        </div>
        <Progress value={state.players ? (state.answered / state.players) * 100 : 0} tone={reveal ? "success" : "primary"} />
      </div>
      {state.dist && <LiveDistribution options={q.options ?? []} dist={state.dist} correct={reveal ? state.correct : undefined} />}
      {!reveal && <p className="px-1 text-[13px] text-hint">Taqsimotni faqat siz ko'ryapsiz. O'quvchilar uni vaqt tugagach ko'radi.</p>}
    </div>
  )
}

function HostAction({
  state,
  busy,
  onStep,
  onResults,
}: {
  state: LiveState
  busy: boolean
  onStep: () => void
  onResults: () => void
}) {
  if (state.phase === "done")
    return (
      <Button size="lg" onClick={onResults}>
        Tahlilni ochish
      </Button>
    )
  const last = state.index + 1 >= state.total
  const label =
    state.phase === "lobby"
      ? "Boshlash"
      : state.phase === "question"
        ? "Natijani hozir ochish"
        : last
          ? "Yakunlash"
          : "Keyingi savol"
  return (
    <Button
      size="lg"
      variant={state.phase === "question" ? "secondary" : "primary"}
      loading={busy}
      disabled={state.phase === "lobby" && state.players === 0}
      onClick={onStep}
    >
      {state.phase === "lobby" ? <Play size={18} /> : state.phase === "reveal" && !last ? <ChevronRight size={18} /> : null}
      {label}
    </Button>
  )
}
