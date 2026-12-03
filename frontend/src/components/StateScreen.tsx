import type { ReactNode } from "react"
import { Card, CardText, CardTitle } from "@/components/ui/card"

export function StateScreen({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode
  title: string
  text: string
  action?: ReactNode
}) {
  return (
    <div className="grid min-h-dvh place-items-center bg-surface p-4">
      <Card className="w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-primary/10 text-primary">
          {icon}
        </div>
        <CardTitle className="text-xl">{title}</CardTitle>
        <CardText className="mt-2 text-base">{text}</CardText>
        {action && <div className="mt-6 flex flex-col gap-2">{action}</div>}
      </Card>
    </div>
  )
}