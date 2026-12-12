import { Sparkles } from "lucide-react"
import type { EssayReview } from "@/lib/types"

/** AI insho tahlili: mezonlar, xatolar va xulosa. teacher — "taklif" ekani ta'kidlanadi */
export function EssayReviewCard({ review, teacher }: { review: EssayReview; teacher?: boolean }) {
  const items = review.items.map((it, i) => ({ it, n: i + 1 })).filter((x) => x.it.criteria.length || x.it.summary)
  return (
    <div className="space-y-3">
      {items.map(({ it, n }) => (
        <article key={n} className="space-y-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-pen">
              <Sparkles size={15} /> AI tahlil{review.items.length > 1 ? ` · ${n}-topshiriq` : ""}
            </span>
            <span className="tabular text-lg font-bold">{it.score}</span>
          </div>
          {it.summary && <p className="text-[15px] leading-relaxed">{it.summary}</p>}
          {it.criteria.length > 0 && (
            <ul className="space-y-2">
              {it.criteria.map((c) => (
                <li key={c.name} className="text-[14px]">
                  <div className="flex justify-between gap-3 font-semibold">
                    <span>{c.name}</span>
                    <span className="tabular">{c.score}</span>
                  </div>
                  <p className="text-hint">{c.comment}</p>
                </li>
              ))}
            </ul>
          )}
          {it.fixes.length > 0 && (
            <div className="space-y-2 border-t border-line pt-3">
              <div className="text-[13px] font-semibold text-hint">Xatolar</div>
              {it.fixes.map((f, k) => (
                <div key={k} className="text-[14px] leading-snug">
                  <span className="text-danger line-through">{f.wrong}</span> → <span className="font-semibold text-success">{f.right}</span>
                  <p className="text-[13px] text-hint">{f.why}</p>
                </div>
              ))}
            </div>
          )}
        </article>
      ))}
      <p className="px-1 text-[12px] leading-snug text-hint">
        {teacher ? "Bu AI taklifi, xato bo'lishi mumkin. Yakuniy bahoni siz qo'yasiz; saqlaganingizdan keyin tahlil o'quvchiga ham ko'rinadi." : "Tahlilni AI tayyorlagan, yakuniy bahoni o'qituvchingiz qo'ygan."}
      </p>
    </div>
  )
}
