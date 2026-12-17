import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { RotateCcw, Search, Terminal } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EmptyState, SectionCard } from "@/components/saas-primitives"

type Row = {
  date: string
  clock: string
  level: string
  tag: string
  message: string
}
type Snapshot = { available: boolean; rows: Row[] }

const ALL = "__all__"

export function SystemLog({ load }: { load: () => Promise<Snapshot> }) {
  const query = useQuery({
    queryKey: ["system-log"],
    queryFn: load,
    refetchInterval: 10000,
    gcTime: 0,
    retry: false,
  })
  const [level, setLevel] = useState("")
  const [date, setDate] = useState("")
  const [tag, setTag] = useState("")
  const [search, setSearch] = useState("")
  const rows = query.data?.rows ?? []
  const tags = Array.from(new Set([...rows.map((r) => r.tag), tag]))
    .filter(Boolean)
    .sort()
  const filtered = rows.filter(
    (r) =>
      (!date || date === r.date) &&
      (!level || level === r.level) &&
      (!tag || tag === r.tag) &&
      r.message.toLowerCase().includes(search.trim().toLowerCase())
  )
  const hasFilter = Boolean(level || date || tag || search.trim())
  const errorCount = rows.filter((r) => r.level === "Error").length
  const warnCount = rows.filter((r) => r.level === "Warning").length
  const infoCount = rows.filter((r) => r.level === "Info").length

  return (
    <SectionCard
      title="Syslog"
      action={
        hasFilter ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              setLevel("")
              setDate("")
              setTag("")
              setSearch("")
            }}
          >
            <RotateCcw />
            Clear filters
          </Button>
        ) : undefined
      }
    >
      {query.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : query.isError || !query.data?.available ? (
        <EmptyState icon={Terminal} title="Syslog unavailable in sim mode" />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "", label: `All (${rows.length})`, dot: "bg-foreground/60" },
                { id: "Error", label: `Errors (${errorCount})`, dot: "bg-destructive" },
                { id: "Warning", label: `Warnings (${warnCount})`, dot: "bg-amber-500" },
                { id: "Info", label: `Info (${infoCount})`, dot: "bg-emerald-500" },
              ] as const
            ).map((pill) => (
              <button
                key={pill.label}
                type="button"
                onClick={() => setLevel(pill.id)}
                className={
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors " +
                  (level === pill.id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background hover:bg-muted/60 text-foreground")
                }
              >
                <span
                  className={
                    "size-1.5 rounded-full " +
                    (level === pill.id ? "bg-current" : pill.dot)
                  }
                />
                {pill.label}
              </button>
            ))}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              value={level || ALL}
              onValueChange={(v) => setLevel(v === ALL ? "" : v)}
            >
              <SelectTrigger aria-label="System level">
                <SelectValue placeholder="All levels" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All levels</SelectItem>
                {["Error", "Warning", "Info", "Debug"].map((l) => (
                  <SelectItem key={l} value={l}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={tag || ALL}
              onValueChange={(v) => setTag(v === ALL ? "" : v)}
            >
              <SelectTrigger aria-label="System tag">
                <SelectValue placeholder="All sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All sources</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              type="date"
              aria-label="System date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="System message"
                placeholder="Find a message…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {!filtered.length ? (
            <EmptyState
              icon={Terminal}
              title="No matching system events"
              description="Adjust your level, source, or search filter."
            />
          ) : (
            <div className="rounded-lg border overflow-hidden max-h-96 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/35 hover:bg-muted/35">
                    <TableHead>Time</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Message</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                        {r.date} {r.clock}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            r.level === "Error"
                              ? "destructive"
                              : r.level === "Warning"
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {r.level}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.tag}
                      </TableCell>
                      <TableCell className="whitespace-normal font-mono text-xs break-words">
                        {r.message}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  )
}
