import { Button } from '@/components/ui/button'
import { SiteFooter } from '@/components/SiteFooter'
import { Tree } from '@phosphor-icons/react'

interface NotFoundPageProps {
  path: string
}

export function NotFoundPage({ path }: NotFoundPageProps) {
  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center p-6">
      <main className="max-w-md w-full text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Tree size={36} weight="duotone" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">404</p>
          <h1 className="text-2xl font-bold">This garden path doesn’t exist</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            No sanctuary view was found at <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{path}</code>. Your local memories are safe on the main path.
          </p>
        </div>
        <Button asChild className="min-h-11 px-6">
          <a href="/">Return to MemoryGarden</a>
        </Button>
      </main>
      <SiteFooter className="mt-12 border-t-0" />
    </div>
  )
}
