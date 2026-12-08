import { Info } from "lucide-react"
import { FORMATS, fmtScore, gradeTone } from "@/lib/examFormats"
import type { ExamScore } from "@/lib/types"
import { cn } from "@/lib/utils"

const n1 = (x?: number) => (x == null ? "—" : String(Number(x.toFixed(1))))

/** Imtihon natijasi: DTM — ball va bloklar; sertifikat — ball va daraja (Rasch); IELTS — band; CEFR — ball va daraja */
export function ExamScoreCard({ es, compact }: { es: ExamScore; compact?: boolean }) {
  const meta = FORMATS[es.format]
  const ielts = es.format === "ielts"
  const skills = es.format === "ielts" || es.format === "cefr"
  return (
    <section className="overflow-hidden rounded-card bg-card shadow-card">
      <div className={cn("bg-gradient-to-br px-5 py-5 text-white", meta.tone)}>
        <div className="text-[12px] font-semibold uppercase tracking-wider opacity-85">
          {meta.name}
          {ielts ? " · Overall band" : ""}
        </div>
        <div className="mt-1 flex items-end gap-3">
          <div className="text-[52px] font-black leading-none tabular">{fmtScore(es)}</div>
          <div className="pb-1.5 text-[15px] opacity-90">{ielts ? "/ 9" : `/ ${n1(es.max)} ball`}</div>
          {es.grade && !ielts && (
            <div className="mb-1.5 ml-auto rounded-xl bg-white px-3 py-1 text-[22px] font-black text-ink">{es.grade}</div>
          )}
        </div>
        {es.pending && (
          <div className="mt-2 text-[13px] opacity-95">
            {skills ? "Writing/Speaking o'qituvchi baholagach yakuniy natija chiqadi." : ""}
          </div>
        )}
      </div>

      {skills ? (
        <div className={cn("grid gap-px bg-line", es.parts.length > 2 ? "grid-cols-2" : "grid-cols-1")}>
          {es.parts.map((p) => (
            <div key={p.id} className="bg-card p-3.5">
              <div className="text-[13px] font-semibold text-hint">{p.title}</div>
              <div className="text-[24px] font-bold tabular">
                {p.score == null ? <span className="text-[15px] font-semibold text-warning">Baholanmoqda</span> : ielts ? p.score.toFixed(1) : n1(p.score)}
              </div>
              {!p.manual && p.total > 0 && (
                <div className="text-[12px] text-hint tabular">
                  {p.correct}/{p.total} to'g'ri
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        !compact && (
          <div className="divide-y divide-line">
            {es.parts.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium">{p.title}</div>
                  <div className="text-[12px] text-hint tabular">
                    {p.correct}/{p.total} to'g'ri
                  </div>
                </div>
                {p.score != null && (
                  <div className="text-right tabular">
                    <span className="font-bold">{n1(p.score)}</span>
                    <span className="text-[12px] text-hint"> / {n1(p.max)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      )}

      {es.format === "cert" && (
        <div className="flex gap-2 border-t border-line bg-raised px-4 py-3 text-[13px] text-hint">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>
            {es.rasch
              ? `Rasch modeli: savollar qiyinligi ${es.rasch} ta ishtirokchi natijasidan aniqlangan. Test yopilganda ball yana aniqlashtiriladi.`
              : "Dastlabki ball. Yetarlicha o'quvchi topshirgach, ball Rasch modeli bo'yicha qayta hisoblanadi."}
            {" "}Daraja: A+ 70+, A 65+, B+ 60+, B 55+, C+ 50+, C 46+.
          </span>
        </div>
      )}
      {es.format === "cefr" && (
        <div className="border-t border-line bg-raised px-4 py-3 text-[13px] text-hint">Daraja: B1 — 38+, B2 — 51+, C1 — 65+ (75 ballik shkala)</div>
      )}
    </section>
  )
}

/** Ro'yxatlar uchun kichik belgi: "156.4" / "A+ 71.2" / "6.5" */
export function ExamPill({ es }: { es: ExamScore }) {
  const t = es.format === "ielts" ? `${fmtScore(es)}` : es.grade ? `${es.grade} · ${fmtScore(es)}` : fmtScore(es)
  return (
    <span className={cn("rounded-lg px-2 py-0.5 text-[13px] font-bold tabular", es.pending ? "bg-warning/15 text-warning" : gradeTone(es.grade))}>
      {es.format === "ielts" ? "Band " : ""}
      {t}
    </span>
  )
}
