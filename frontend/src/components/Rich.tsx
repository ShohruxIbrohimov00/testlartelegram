import ReactMarkdown from "react-markdown"
import remarkMath from "remark-math"
import rehypeKatex from "rehype-katex"
import "katex/dist/katex.min.css"
import { cn } from "@/lib/utils"

export function Rich({ children, className }: { children: string; className?: string }) {
  return (
    <div
      className={cn(
        "leading-relaxed [&_p]:m-0 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_h1]:text-[1.25em] [&_h2]:text-[1.15em] [&_h3]:text-[1.1em] [&_h1,&_h2,&_h3]:mb-2 [&_h1,&_h2,&_h3]:font-bold",
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
        {children}
      </ReactMarkdown>
    </div>
  )
}