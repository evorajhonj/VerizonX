import { Header } from "@/components/layout/header"
import { Main } from "@/components/layout/main"
import { useCallback, useState, type FormEvent } from "react"
import { createRoot } from "react-dom/client"
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import { toast } from "sonner"
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar as CalendarIcon,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Coins,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Network as NetworkIcon,
  Plus,
  Radio,
  Rocket,
  Search,
  Server,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Upload,
  Users,
  Wrench,
} from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ActivityBell } from "@/components/activity-bell"
import { CommandMenu } from "@/components/command-menu"
import { ConfigDrawer } from "@/components/config-drawer"
import { DialogHostProvider } from "@/components/confirm-dialog"
import { SectionErrorBoundary } from "@/components/error-boundary"
import {
  ConnectedKpiBar,
  MiniBars,
  MiniDonut,
  MiniLine,
} from "@/components/kpi-bar"
import {
  getNavItem,
  NAV_GROUPS,
  type SectionId,
} from "@/components/nav-config"
import { PillRailSidebar } from "@/components/pill-rail-sidebar"
import { ShortcutsDialog } from "@/components/shortcuts-dialog"
import { TelemetryPopover } from "@/components/telemetry-popover"
import {
  GatewayError,
  gatewayRequest,
  useGatewayStream,
} from "@/lib/gateway-client"
import { useKeyboardChords } from "@/lib/shortcuts"
import { applyThemeSync, ThemeProvider, useTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"
import { NetworkPanel, type NetworkState } from "./NetworkPanel"
import { Operations, Sales, type Shop } from "./Operations"
import { Desk, type Run } from "./Desk"
import { ControlPanel, type Metrics, type Policy } from "./ControlPanel"
import { Stations, type Station } from "./Stations"
import { Setup, type Inventory } from "./Setup"
import "./index.css"

import { SystemLog } from "./SystemLog"
import { Account, Cleanup, type Owner } from "./Account"
import {
  VmPower,
  Records,
  Traffic,
  OverviewSales,
  type Counters,
  type Report,
} from "./Insights"
import {
  NetworkTools,
  ReaderTools,
  type Equipment,
  type Fabric,
  type Result as ProbeResult,
} from "./Expansion"
import { TaggedNetworks, type VlanPlan } from "./TaggedNetworks"
import {
  SerialPort,
  type SerialConfig,
  PulseEditor,
  type PulseMap,
  ConnectionRules,
  type Presence,
  QueuePanel,
  type QueuePlan,
  AccessPanel,
  Maintenance,
  CoinSettings,
  type CoinPolicy,
  type Access,
  type Calendar,
} from "./Automation"

applyThemeSync()

type Snapshot = {
  equipment?: Equipment[]
  fabric?: Fabric
  vlans?: VlanPlan
  queues?: QueuePlan
  calendar?: Calendar
  access?: Access
  slot?: CoinPolicy
  power?: boolean
  interfaces?: Counters[]
  policy: Policy
  system: Metrics
  serial_config?: SerialConfig
  serial_ports?: string[]
  serial_adapters?: Record<string, string>
  pulse_map?: PulseMap
  presence?: Presence
  station_lock: boolean
  stations: Station[]
  shop: Shop
  network: NetworkState
  bench: {
    managed?: boolean
    set_enabled?: boolean | null
    fault?: string
    active_port?: string
    connections: number
    billing: boolean
    credited: number
    enabled: boolean
    online: boolean
    bursts: number
    last_count: number
    discarded: number
  }
  version: string
  architecture: string
  uptime: number
  pulses: number
  lease: { id: string; ms: number } | null
  active: number
  paused: number
  sales: number
  total_cents: number
}

type Boot = { viewer?: boolean; configured: boolean; signed_in: boolean }

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
})
const key = ["status"]

function signedOut() {
  client.setQueryData(["bootstrap"], { configured: true, signed_in: false })
  client.removeQueries({ queryKey: ["owner"] })
  client.removeQueries({ queryKey: ["viewer"] })
  client.removeQueries({ queryKey: key })
  client.removeQueries({ queryKey: ["hardware"] })
}

const SETUP_DISMISS_KEY = "vx2_setup_dismissed"

function readSetupDismissed(): boolean {
  try {
    return sessionStorage.getItem(SETUP_DISMISS_KEY) === "1"
  } catch {
    return false
  }
}

async function request<T>(resource: string, body?: unknown): Promise<T> {
  try {
    return await gatewayRequest<T>(resource, body, {
      onUnauthorized: signedOut,
    })
  } catch (err) {
    if (err instanceof GatewayError && err.conflict) {
      void client.invalidateQueries({ queryKey: key })
    }
    throw err
  }
}

function ThemeSwitchMenu() {
  const { theme, resolvedTheme, setTheme } = useTheme()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          aria-label="Toggle theme"
          title="Switch theme"
        >
          {resolvedTheme === "dark" ? (
            <Moon className="size-4" />
          ) : (
            <Sun className="size-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        {(
          [
            ["light", "Light", Sun],
            ["dark", "Dark", Moon],
            ["system", "System", Monitor],
          ] as const
        ).map(([value, label, Icon]) => (
          <DropdownMenuItem key={value} onClick={() => setTheme(value)}>
            <Icon className="size-4" />
            <span className="flex-1">{label}</span>
            {theme === value && <Check className="size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ProfileDropdown({
  ownerName,
  version,
  onSelectTab,
  onOpenSetup,
  onDownloadDiagnostics,
  onLogout,
  loggingOut,
}: {
  ownerName?: string
  version?: string
  onSelectTab: (tab: SectionId) => void
  onOpenSetup: () => void
  onDownloadDiagnostics?: () => void
  onLogout: () => void
  loggingOut: boolean
}) {
  const initials = (ownerName || "AD").slice(0, 2).toUpperCase()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="relative size-8 rounded-full p-0"
          aria-label="Account menu"
        >
          <Avatar className="size-8 border">
            <AvatarFallback className="text-xs font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none text-foreground">
              {ownerName || "admin"}
            </p>
            <p className="text-xs leading-none text-muted-foreground">
              {version ? `Gateway v${version}` : "Gateway owner"}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => onSelectTab("Settings")}>
            <SlidersHorizontal />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onSelectTab("System")}>
            <Shield />
            Owner &amp; Security
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onOpenSetup}>
            <Wrench />
            Hardware Setup
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a target="_blank" rel="noopener" href="/">
              <ArrowUpRight />
              Customer Portal
            </a>
          </DropdownMenuItem>
          {onDownloadDiagnostics && (
            <DropdownMenuItem onClick={onDownloadDiagnostics}>
              <Download />
              Export Diagnostics
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={loggingOut}
          onClick={onLogout}
        >
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
        <img
          width="18"
          height="18"
          src="/admin/VerizonX.svg"
          alt=""
          className="rounded-xs"
        />
      </div>
      {!compact && (
        <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
          <span className="truncate font-semibold">VerizonX Admin</span>
          <span className="truncate text-xs text-muted-foreground">
            Gateway Console
          </span>
        </div>
      )}
    </div>
  )
}

function SignIn({ setup }: { setup: boolean }) {
  const [recover, mode] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    if ((setup || recover) && data.get("password") !== data.get("confirm")) {
      setError("Passwords do not match.")
      return
    }
    setBusy(true)
    setError("")
    try {
      if (recover) {
        await request("recover", {
          key: data.get("key"),
          username: data.get("username"),
          password: data.get("password"),
          challenge: data.get("challenge") || undefined,
        })
        mode(false)
        setBusy(false)
        toast.success("Password reset")
        return
      }
      await request("login", {
        challenge: data.get("challenge") || undefined,
        username: data.get("username"),
        password: data.get("password"),
        setup_code: setup ? data.get("code") : undefined,
      })
      client.setQueryData(["bootstrap"], await request<Boot>("bootstrap"))
      toast.success(setup ? "Admin account created" : "Signed in")
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center bg-background px-4 py-10">
      <div className="absolute top-4 right-4">
        <ThemeSwitchMenu />
      </div>

      <Card className="w-full max-w-[380px] gap-0 py-0 overflow-hidden border-border shadow-md">
        <div className="flex items-center gap-3 border-b border-border px-6 py-4">
          <img
            width="32"
            height="32"
            src="/admin/VerizonX.svg"
            alt="VerizonX"
            className="size-8 shrink-0 rounded-lg"
          />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-foreground leading-tight">
              {setup
                ? "Create admin"
                : recover
                  ? "Reset password"
                  : "VerizonX Admin"}
            </h1>
            <p className="text-xs text-muted-foreground leading-tight mt-0.5">
              {setup
                ? "Initial setup"
                : recover
                  ? "Use recovery key"
                  : "Sign in to continue"}
            </p>
          </div>
        </div>

        <CardContent className="p-6">
          <form
            key={String(recover)}
            onSubmit={submit}
            className="grid gap-4"
          >
            {recover && (
              <div className="space-y-1.5">
                <Label htmlFor="vx-key" className="text-xs">
                  Recovery key
                </Label>
                <Input
                  id="vx-key"
                  name="key"
                  type="password"
                  autoFocus
                  autoComplete="off"
                  minLength={64}
                  maxLength={64}
                  placeholder="64-character key"
                  required
                />
              </div>
            )}
            {setup && (
              <div className="space-y-1.5">
                <Label htmlFor="vx-code" className="text-xs">
                  Setup code
                </Label>
                <Input
                  id="vx-code"
                  name="code"
                  type="password"
                  autoFocus
                  autoComplete="off"
                  required
                  placeholder="From enrollment.txt"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="vx-user" className="text-xs">
                Username
              </Label>
              <Input
                id="vx-user"
                autoFocus={!setup && !recover}
                autoComplete="username"
                name="username"
                defaultValue={setup ? "admin" : ""}
                placeholder="admin"
                pattern="[a-zA-Z0-9._\-]{1,48}"
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="vx-pass" className="text-xs">
                  {setup || recover ? "New password" : "Password"}
                </Label>
                {!setup && !recover && (
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={busy}
                    onClick={() => {
                      mode(true)
                      setError("")
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Forgot?
                  </button>
                )}
              </div>
              <div className="relative">
                <Input
                  id="vx-pass"
                  type={showPass ? "text" : "password"}
                  autoComplete={
                    setup || recover ? "new-password" : "current-password"
                  }
                  name="password"
                  required
                  minLength={15}
                  placeholder={
                    setup || recover ? "Min 15 characters" : "•••••••••••••••"
                  }
                  className="pr-9"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={showPass ? "Hide password" : "Show password"}
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPass ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>

            {(setup || recover) && (
              <div className="space-y-1.5">
                <Label htmlFor="vx-confirm" className="text-xs">
                  Confirm password
                </Label>
                <Input
                  id="vx-confirm"
                  name="confirm"
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  required
                />
              </div>
            )}

            {!setup && showCode && (
              <div className="space-y-1.5">
                <Label htmlFor="vx-challenge" className="text-xs">
                  One-time code
                </Label>
                <Input
                  id="vx-challenge"
                  name="challenge"
                  autoComplete="one-time-code"
                  type="password"
                  maxLength={32}
                  placeholder="Owner code"
                  autoFocus
                />
              </div>
            )}

            {error && (
              <Alert variant="destructive" className="py-2.5">
                <AlertTriangle />
                <AlertDescription className="text-xs">{error}</AlertDescription>
              </Alert>
            )}

            <Button disabled={busy} className="w-full h-9">
              {busy && <Loader2 className="animate-spin" />}
              {busy
                ? "Signing in"
                : setup
                  ? "Create account"
                  : recover
                    ? "Reset password"
                    : "Sign in"}
            </Button>

            {!setup && (
              <div className="flex items-center justify-between pt-0.5 text-xs">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowCode((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <KeyRound className="size-3" />
                  {showCode ? "Hide one-time code" : "Use one-time code"}
                </button>
                {recover && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      mode(false)
                      setError("")
                    }}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Back to sign in
                  </button>
                )}
              </div>
            )}
          </form>
        </CardContent>
      </Card>
    </main>
  )
}

function AppSidebar({
  tab,
  onSelectTab,
  snapshot,
  ownerName,
  onOpenSetup,
  onDownloadDiagnostics,
  onLogout,
  loggingOut,
}: {
  tab: SectionId
  onSelectTab: (next: SectionId) => void
  snapshot?: Snapshot
  ownerName?: string
  onOpenSetup: () => void
  onDownloadDiagnostics?: () => void
  onLogout: () => void
  loggingOut: boolean
}) {
  const { sidebarVariant } = useTheme()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const collapsed = state === "collapsed" && !isMobile
  const standardVariant =
    sidebarVariant === "pill-rail" ? "inset" : sidebarVariant
  const memTotalMib =
    snapshot?.system.total != null
      ? Math.round(snapshot.system.total / 1024)
      : null
  const memFreeMib =
    snapshot?.system.available != null
      ? Math.round(snapshot.system.available / 1024)
      : null
  const memUsedMib =
    memTotalMib != null && memFreeMib != null
      ? Math.max(0, memTotalMib - memFreeMib)
      : null
  const memPct =
    memTotalMib && memUsedMib != null
      ? Math.min(100, Math.round((memUsedMib / memTotalMib) * 100))
      : 0

  function pick(id: SectionId) {
    onSelectTab(id)
    if (isMobile) setOpenMobile(false)
  }

  return (
    <Sidebar variant={standardVariant} collapsible="icon">
      {/* shadcndashboard.dev Brand Header with version pill */}
      <SidebarHeader className="px-3 pt-3 pb-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-sidebar-accent outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                collapsed && "justify-center px-0"
              )}
            >
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
                <img
                  width="18"
                  height="18"
                  src="/admin/VerizonX.svg"
                  alt=""
                  className="rounded-xs"
                />
              </div>
              {!collapsed && (
                <>
                  <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
                    <span className="truncate font-semibold tracking-tight">
                      VerizonX
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      Dashboard
                    </span>
                  </div>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground shrink-0">
                    V{snapshot ? snapshot.version.split("-")[0] : "2.0"}
                  </span>
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-60 rounded-lg"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={6}
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Stations
            </DropdownMenuLabel>
            {(snapshot?.stations ?? []).map((s) => (
              <DropdownMenuItem
                key={s.id}
                onClick={() => pick(s.id === 1 ? "Overview" : "Stations")}
              >
                <div className="flex size-6 items-center justify-center rounded-sm border bg-background">
                  <Server className="size-3.5" />
                </div>
                <span className="flex-1 truncate">
                  #{s.id} {s.name}
                </span>
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                  {!s.enabled ? "Off" : s.busy ? "Busy" : "Ready"}
                </Badge>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => pick("Stations")}>
              <div className="flex size-6 items-center justify-center rounded-md border bg-background">
                <Plus className="size-3.5" />
              </div>
              <span className="text-muted-foreground font-medium">
                Manage stations
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onOpenSetup}>
              <div className="flex size-6 items-center justify-center rounded-md border bg-background">
                <Wrench className="size-3.5" />
              </div>
              <span className="text-muted-foreground font-medium">
                Hardware &amp; port setup
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => {
                const Icon = item.icon
                const active = tab === item.id
                let badge: React.ReactNode = null
                if (item.id === "Reader" && snapshot?.lease) {
                  badge = (
                    <SidebarMenuBadge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                      Live
                    </SidebarMenuBadge>
                  )
                } else if (
                  item.id === "Stations" &&
                  snapshot &&
                  snapshot.stations.length > 0
                ) {
                  badge = (
                    <SidebarMenuBadge className="bg-sidebar-accent text-muted-foreground">
                      {snapshot.stations.length}
                    </SidebarMenuBadge>
                  )
                } else if (item.id === "Network" && snapshot?.network.held) {
                  badge = (
                    <SidebarMenuBadge className="bg-amber-500/15 text-amber-700 dark:text-amber-400">
                      Held
                    </SidebarMenuBadge>
                  )
                } else if (
                  item.id === "Customers" &&
                  snapshot &&
                  snapshot.active > 0
                ) {
                  badge = (
                    <SidebarMenuBadge className="bg-primary text-primary-foreground">
                      {snapshot.active}
                    </SidebarMenuBadge>
                  )
                }

                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={item.label}
                      onClick={() => pick(item.id)}
                    >
                      <Icon />
                      {!collapsed && (
                        <>
                          <span className="truncate">{item.label}</span>
                          {badge}
                        </>
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="gap-2 p-2.5">
        {!collapsed && (
          <div className="rounded-lg border border-sidebar-border bg-background/45 p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-sidebar-foreground">
                <Rocket className="size-3 text-muted-foreground" />
                RAM
              </span>
              <span className="font-semibold tabular-nums text-sidebar-foreground">
                {memPct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
              <div
                className="h-full rounded-full bg-foreground transition-all duration-500"
                style={{ width: `${Math.max(4, memPct)}%` }}
              />
            </div>
            <button
              type="button"
              onClick={onOpenSetup}
              className="flex h-7.5 w-full items-center justify-center gap-1.5 rounded-md bg-teal-400 text-xs font-semibold text-teal-950 transition-colors hover:bg-teal-300"
            >
              <Wrench className="size-3" />
              Port Setup
            </button>
          </div>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg border border-transparent p-1.5 text-left text-sm transition-colors hover:border-sidebar-border hover:bg-sidebar-accent outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                collapsed && "justify-center px-0"
              )}
            >
              <Avatar className="size-7 rounded-full border border-border">
                <AvatarFallback className="rounded-full text-[11px] font-semibold">
                  {(ownerName || "AD").slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              {!collapsed && (
                <>
                  <div className="grid flex-1 min-w-0 leading-tight">
                    <span className="truncate text-xs font-semibold">
                      {ownerName || "admin"}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {snapshot ? `v${snapshot.version}` : "Gateway owner"}
                    </span>
                  </div>
                  <ChevronsUpDown className="size-3.5 text-muted-foreground shrink-0" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "top" : "right"}
            align="end"
            sideOffset={6}
            className="w-56"
          >
            <DropdownMenuLabel className="font-normal">
              <div className="flex items-center gap-2">
                <Avatar className="size-8 rounded-lg border">
                  <AvatarFallback className="rounded-lg text-xs">
                    {(ownerName || "AD").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="grid text-left text-sm leading-tight">
                  <span className="font-semibold text-foreground">
                    {ownerName || "admin"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Gateway owner
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={onOpenSetup}>
                <Wrench />
                Hardware &amp; port setup
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a target="_blank" rel="noopener" href="/">
                  <ArrowUpRight />
                  Customer portal
                </a>
              </DropdownMenuItem>
              {onDownloadDiagnostics && (
                <DropdownMenuItem onClick={onDownloadDiagnostics}>
                  <Download />
                  Redacted diagnostics
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={loggingOut}
              onClick={onLogout}
            >
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

const SYSTEM_SECTIONS = [
  { id: "health", label: "Host", icon: Cpu },
  { id: "access", label: "Access", icon: Shield },
  { id: "backups", label: "Backups", icon: Database },
  { id: "schedule", label: "Schedule", icon: CalendarIcon },
  { id: "updates", label: "Updates", icon: Upload },
] as const

function Dashboard() {
  const { resolvedTheme, toggleTheme, sidebarVariant, setSidebarVariant } =
    useTheme()
  const [tab, setTab] = useState<SectionId>("Overview")
  const [focusedDevice, setFocusedDevice] = useState<number>(0)
  const [systemTab, setSystemTab] =
    useState<(typeof SYSTEM_SECTIONS)[number]["id"]>("health")
  const [cmdOpen, setCmdOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  const inspectDevice = useCallback((id: number) => {
    setFocusedDevice(id)
    setTab("Devices")
  }, [])
  const owner = useQuery({
    queryKey: ["owner"],
    queryFn: () => request<Owner>("account"),
    refetchOnMount: "always",
  })
  const [wizard, openWizard] = useState<boolean | null>(null)
  const [setupDismissed, setSetupDismissed] = useState<boolean>(
    readSetupDismissed
  )
  const [scan, setScan] = useState(0)
  const [saved, setSaved] = useState(false)
  const hardware = useQuery({
    queryKey: ["hardware"],
    queryFn: () => request<Inventory>("setup"),
    refetchOnWindowFocus: false,
  })
  const config = hardware.data
  const configuring =
    wizard ??
    ((!config?.saved || !!config?.missing) &&
      !(setupDismissed && !config?.vm))

  async function rescan() {
    await hardware.refetch({ throwOnError: true })
    setScan((x) => x + 1)
  }

  const stream = useGatewayStream<Snapshot>({
    queryClient: client,
    queryKey: key,
  })
  const status = useQuery({
    queryKey: key,
    queryFn: () => request<Snapshot>("status"),
    refetchInterval: stream.connected ? 15000 : 3000,
  })

  const logout = useMutation({
    mutationFn: () => request("logout", {}),
    onSuccess: () => {
      signedOut()
      toast.success("Signed out")
    },
    onError: () => toast.error("Sign-out not confirmed. Try again."),
  })

  const pulse = useMutation({
    mutationFn: (event: { event: string; lease: string; pulses: number }) =>
      request("lab/pulse", event),
    onSuccess: (_data, vars) => {
      toast.success(`Injected ₱${vars.pulses} pulse into active slot`)
    },
    onError: (err) => toast.error(err.message),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })

  const d = status.data
  const lease = d?.lease

  async function save(path: string, body: object) {
    await request(path, body)
    await client.invalidateQueries({ queryKey: key })
  }

  const downloadDiagnostics = useCallback(() => {
    if (!d) return
    const { total, available, bytes, load } = d.system
    const report = {
      version: d.version,
      architecture: d.architecture,
      uptime: d.uptime,
      total,
      available,
      bytes,
      load,
      reader_online: d.bench.online === true,
      held: d.network.held === true,
      network: {
        wan: d.network.wan,
        dns: d.network.dns,
        applied: d.network.applied,
        leases: d.network.leases.length,
      },
      maintenance: {
        backups: d.system.schedule.copies.length,
        queued: d.system.updates?.pending.length ?? 0,
      },
      fleet: {
        stations: d.stations.length,
        busy: d.stations.filter((s) => s.busy).length,
        pending: d.shop.business?.sites.filter((s) => s.pending).length ?? 0,
      },
    }
    const a = document.createElement("a")
    a.download = "VerizonX-diagnostics.json"
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" })
    )
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    toast.success("Downloaded VerizonX-diagnostics.json")
  }, [d])

  useKeyboardChords({
    enabled: !configuring && !cmdOpen,
    onNavigate: setTab,
    onToggleTheme: toggleTheme,
    onExportDiagnostics: d ? downloadDiagnostics : undefined,
    onOpenHelp: () => setShortcutsOpen(true),
  })

  function launchSetup() {
    setSetupDismissed(false)
    try {
      sessionStorage.removeItem(SETUP_DISMISS_KEY)
    } catch {
      /* ignore */
    }
    openWizard(true)
    setSaved(false)
    void hardware.refetch()
  }

  const currentNav = getNavItem(tab)

  const memTotalMib =
    d?.system.total != null ? Math.round(d.system.total / 1024) : null
  const memFreeMib =
    d?.system.available != null ? Math.round(d.system.available / 1024) : null
  const memUsedMib =
    memTotalMib != null && memFreeMib != null
      ? Math.max(0, memTotalMib - memFreeMib)
      : null
  const memPct =
    memTotalMib && memUsedMib != null ? (memUsedMib / memTotalMib) * 100 : 0

  const storageTotal = config?.storage?.total ?? null
  const storageFree = config?.storage?.free ?? null
  const storageUsed =
    storageTotal != null && storageFree != null
      ? Math.max(0, storageTotal - storageFree)
      : null
  const storagePct =
    storageTotal && storageUsed != null
      ? (storageUsed / storageTotal) * 100
      : 0

  const readerLabel =
    !d || status.isError
      ? "Unknown"
      : lease
        ? "Slot reserved"
        : !d.bench.enabled
          ? "Off"
          : d.bench.online
            ? "Online"
            : "Disconnected"

  const runBusiness = async (body: object) => {
    const result = await request<Awaited<ReturnType<Run>>>("business", body)
    void client.invalidateQueries({ queryKey: key })
    return result
  }

  const writeControls = async (body: object) => {
    const result = await request<
      Awaited<ReturnType<Parameters<typeof ControlPanel>[0]["write"]>>
    >("controls", body)
    void client.invalidateQueries({ queryKey: key })
    return result
  }

  const writeShop = async (body: object) => {
    const result = await request<{ codes?: { id: number; code: string }[] }>(
      "shop",
      body
    )
    void client.invalidateQueries({ queryKey: key })
    return result
  }

  if (configuring) {
    return (
      <div className="min-h-svh bg-muted/35 flex flex-col">
        <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur-sm">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
            <BrandMark />
            <div className="flex items-center gap-2">
              <ThemeSwitchMenu />
              <Button
                variant="outline"
                size="sm"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
              >
                <LogOut />
                Sign out
              </Button>
            </div>
          </div>
        </header>
        {config ? (
          <Setup
            key={scan}
            data={config}
            rescan={rescan}
            close={() => {
              openWizard(false)
              if (!config.vm) {
                setSetupDismissed(true)
                try {
                  sessionStorage.setItem(SETUP_DISMISS_KEY, "1")
                } catch {
                  /* ignore */
                }
              }
            }}
            save={async (body, prefs) => {
              await request("setup", body)
              try {
                if (prefs) await request("locale", prefs)
              } finally {
                await rescan()
              }
              setSaved(true)
              openWizard(false)
              toast.success("Hardware setup profile saved")
            }}
          />
        ) : (
          <main className="max-w-3xl w-full mx-auto p-6 space-y-4">
            {hardware.isError ? (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Hardware scan failed</AlertTitle>
                <AlertDescription>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => hardware.refetch()}
                  >
                    Retry hardware scan
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <Card className="p-6 space-y-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-24 w-full" />
              </Card>
            )}
          </main>
        )}
      </div>
    )
  }

  const readyStations =
    d?.stations.filter((s) => s.enabled && !s.offline).length ?? 0
  const busyStations = d?.stations.filter((s) => s.busy).length ?? 0
  const isPillRail = sidebarVariant === "pill-rail"
  const NavIcon = currentNav.icon

  const dailyRevBars = (d?.shop.daily ?? [])
    .slice()
    .reverse()
    .map((dayRow) => dayRow.cents)
  const dailySalesTrend = (d?.shop.daily ?? [])
    .slice()
    .reverse()
    .map((dayRow) => dayRow.sales + dayRow.uses)
  const liveSessionTrend =
    stream.history.length >= 2
      ? stream.history.slice(-12).map((pt) => pt.active + pt.paused)
      : dailySalesTrend
  const stationSalesBars = (d?.stations ?? []).map((s) => s.sales + 1)

  return (
    <SidebarProvider>
      {isPillRail ? (
        <PillRailSidebar
          tab={tab}
          onSelectTab={setTab}
          ownerName={owner.data?.name}
          version={d?.version}
          activeSessions={d?.active}
          held={d?.network.held}
          leaseActive={Boolean(d?.lease)}
          onOpenSetup={launchSetup}
          onDownloadDiagnostics={d ? downloadDiagnostics : undefined}
          onLogout={() => logout.mutate()}
          loggingOut={logout.isPending}
        />
      ) : (
        <AppSidebar
          tab={tab}
          onSelectTab={setTab}
          snapshot={d}
          ownerName={owner.data?.name}
          onOpenSetup={launchSetup}
          onDownloadDiagnostics={d ? downloadDiagnostics : undefined}
          onLogout={() => logout.mutate()}
          loggingOut={logout.isPending}
        />
      )}

      <SidebarInset
        className={cn(
          "@container/main min-w-0",
          isPillRail && "bg-background"
        )}
      >
        <Header
          fixed
          className={cn(
            "z-20 shrink-0",
            sidebarVariant === "inset" && "md:rounded-t-xl",
            isPillRail &&
              "md:mx-4 md:mt-3 md:rounded-full md:border md:border-border md:bg-sidebar/85 md:backdrop-blur-md"
          )}
        >
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <NavIcon className="size-4 text-muted-foreground shrink-0" />
            <span className="font-semibold truncate">{currentNav.label}</span>
          </div>

          <div className="ms-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCmdOpen(true)}
              className="bg-muted/35 dark:bg-input/25 text-muted-foreground hover:bg-accent relative h-8 w-8 sm:w-48 lg:w-60 px-0 sm:px-2.5 sm:justify-start rounded-lg text-xs font-normal shadow-none border-input"
            >
              <Search className="size-3.5 shrink-0" />
              <span className="sr-only sm:not-sr-only truncate">Search…</span>
              <kbd className="bg-muted text-muted-foreground pointer-events-none ml-auto hidden h-5 items-center gap-0.5 rounded border border-border px-1.5 font-mono text-[10px] font-medium select-none sm:inline-flex">
                <span>⌘</span>K
              </kbd>
            </Button>

            <ThemeSwitchMenu />
            <ActivityBell
              held={d?.network.held}
              lowCodes={owner.data?.enabled ? owner.data.left : undefined}
              pendingRestart={config?.pending}
              activeLeaseMs={lease?.ms ?? null}
              audit={d?.shop.audit ?? []}
              onNavigate={setTab}
            />
            <ConfigDrawer />
            <ProfileDropdown
              ownerName={owner.data?.name}
              version={d?.version}
              onSelectTab={setTab}
              onOpenSetup={launchSetup}
              onDownloadDiagnostics={d ? downloadDiagnostics : undefined}
              onLogout={() => logout.mutate()}
              loggingOut={logout.isPending}
            />
          </div>
        </Header>

        <Main fluid className="flex-1 w-full min-w-0 max-w-[1440px] mx-auto space-y-4">
          {owner.data?.enabled && owner.data.left <= 3 && (
            <Alert variant="warning">
              <ShieldAlert />
              <AlertTitle>{owner.data.left} sign-in codes left</AlertTitle>
            </Alert>
          )}
          {saved && (
            <Alert>
              <AlertTitle>
                {config?.vm
                  ? "Setup saved · applies on reboot"
                  : "Setup saved"}
              </AlertTitle>
            </Alert>
          )}
          {config?.pending && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription>Port changes pending reboot.</AlertDescription>
            </Alert>
          )}
          {d?.network.held && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertTitle>WAN offline · billing paused</AlertTitle>
            </Alert>
          )}

          {tab !== "Overview" && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-semibold tracking-tight">
                {currentNav.label}
              </h1>
              <div className="flex items-center gap-2">
                {tab === "System" && d && !status.isError && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={downloadDiagnostics}
                  >
                    <Download />
                    Diagnostics
                  </Button>
                )}
                {tab === "Reader" && (
                  <Button size="sm" variant="outline" asChild>
                    <a target="_blank" rel="noopener" href="/">
                      Portal
                      <ArrowUpRight />
                    </a>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* OVERVIEW — concise 3-row operational dashboard */}
          <SectionErrorBoundary
            resetKey={tab}
            scope={currentNav.label}
            onReturnHome={() => setTab("Overview")}
          >
          {tab === "Overview" && (
            <div className="space-y-4">
              <Tabs defaultValue="overview" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <TabsList>
                      <TabsTrigger value="overview">Overview</TabsTrigger>
                      <TabsTrigger value="analytics">Traffic</TabsTrigger>
                      <TabsTrigger value="reports">Reports</TabsTrigger>
                    </TabsList>
                    <TelemetryPopover
                      stream={stream}
                      isError={status.isError}
                      uptime={d?.uptime}
                      version={d?.version}
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <a target="_blank" rel="noopener" href="/">
                        Portal
                        <ArrowUpRight />
                      </a>
                    </Button>
                    <Button
                      size="sm"
                      disabled={!d}
                      onClick={downloadDiagnostics}
                    >
                      <Download />
                      Export
                    </Button>
                  </div>
                </div>

                <TabsContent value="overview" className="space-y-4">
                  {/* Row 1: 4-column joined KPI strip */}
                  <ConnectedKpiBar
                    items={[
                      {
                        id: "revenue",
                        label: "Revenue",
                        icon: Coins,
                        value: status.isError
                          ? "—"
                          : d
                            ? "₱" +
                              (d.total_cents / 100).toLocaleString("en-PH", {
                                minimumFractionDigits: 2,
                              })
                            : "—",
                        delta: d ? `${d.sales} sales · ₱${d.pulses} coins` : "…",
                        deltaTone: "positive",
                        visual: <MiniBars values={dailyRevBars} />,
                        onClick: () => setTab("Sales"),
                      },
                      {
                        id: "sessions",
                        label: "Sessions",
                        icon: Users,
                        value: status.isError ? "—" : (d?.active ?? "—"),
                        delta: `${d?.paused ?? 0} paused · ${d?.network.clients.length ?? 0} known`,
                        deltaTone: "positive",
                        visual: <MiniLine values={liveSessionTrend} />,
                        onClick: () => setTab("Customers"),
                      },
                      {
                        id: "stations",
                        label: "Stations",
                        icon: Server,
                        value: status.isError
                          ? "—"
                          : (d?.stations.length ?? "—"),
                        delta: `${readyStations} ready · ${busyStations} busy`,
                        deltaTone: readyStations > 0 ? "positive" : "neutral",
                        visual: <MiniBars values={stationSalesBars} />,
                        onClick: () => setTab("Stations"),
                      },
                      {
                        id: "host",
                        label: "Host",
                        icon: Activity,
                        value: status.isError
                          ? "Off"
                          : d
                            ? `${Math.max(0, 100 - Math.round(memPct))}%`
                            : "…",
                        delta: d
                          ? `${Math.floor(d.uptime / 60)}m up · ${readerLabel}`
                          : "…",
                        deltaTone: status.isError ? "negative" : "positive",
                        visual: (
                          <MiniDonut
                            percent={
                              status.isError
                                ? 0
                                : Math.max(8, 100 - Math.round(memPct))
                            }
                          />
                        ),
                        onClick: () => setTab("System"),
                      },
                    ]}
                  />

                  {d && !status.isError && (
                    <OverviewSales
                      query={(filter) => request("insights", filter)}
                      audit={d.shop.audit}
                      onNavigateAudit={() => setTab("Audit")}
                      onNavigateSales={() => setTab("Sales")}
                      statusSlot={
                        <Card className="h-full gap-0 py-0 overflow-hidden min-w-0 flex flex-col">
                          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                            <span className="inline-flex items-center gap-2 text-sm font-semibold">
                              <Gauge className="size-4 text-muted-foreground" />
                              Status
                            </span>
                            <button
                              type="button"
                              onClick={() => setTab("System")}
                              className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground"
                            >
                              System <ChevronRight className="size-3" />
                            </button>
                          </div>

                          <CardContent className="p-4 flex-1 flex flex-col justify-between gap-4">
                            <div className="space-y-3">
                              <div className="flex flex-wrap gap-1.5">
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                                    d.network.wan
                                      ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                                      : "bg-destructive/10 text-destructive"
                                  )}
                                >
                                  <span className="size-1.5 rounded-full bg-current" />
                                  WAN {d.network.wan ? "Up" : "Down"}
                                </span>
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                                    d.network.dns
                                      ? "bg-teal-500/10 text-teal-600 dark:text-[#009689]"
                                      : "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                                  )}
                                >
                                  <span className="size-1.5 rounded-full bg-current" />
                                  DNS {d.network.dns ? "OK" : "Off"}
                                </span>
                                <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                  {d.network.leases.length} leases
                                </span>
                              </div>

                              <div className="space-y-2.5 pt-1">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="text-muted-foreground">
                                      RAM
                                    </span>
                                    <span className="font-medium tabular-nums">
                                      {memUsedMib != null && memTotalMib != null
                                        ? `${memUsedMib}/${memTotalMib} MiB`
                                        : "—"}
                                    </span>
                                  </div>
                                  <Progress value={memPct} />
                                </div>

                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="text-muted-foreground">
                                      Disk
                                    </span>
                                    <span className="font-medium tabular-nums">
                                      {storageFree != null
                                        ? `${storageFree.toLocaleString()} MiB free`
                                        : "—"}
                                    </span>
                                  </div>
                                  <Progress value={storagePct} />
                                </div>
                              </div>

                              <div className="grid grid-cols-3 gap-2 border-t border-border pt-2.5 text-xs tabular-nums">
                                <div>
                                  <span className="text-[11px] text-muted-foreground block">
                                    Load
                                  </span>
                                  <span className="font-semibold">
                                    {d.system.load ?? "—"}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-muted-foreground block">
                                    DB
                                  </span>
                                  <span className="font-semibold">
                                    {(d.system.bytes / 1048576).toFixed(1)} MB
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-muted-foreground block">
                                    Mode
                                  </span>
                                  <span className="font-semibold">
                                    {d.network.lab ? "LAN" : "Sim"}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {d.interfaces && d.interfaces.length > 0 && (
                              <div className="space-y-1.5 border-t border-border pt-2.5">
                                {d.interfaces.slice(0, 3).map((iface) => (
                                  <div
                                    key={iface.name}
                                    className="flex items-center justify-between text-xs gap-2"
                                  >
                                    <span className="inline-flex items-center gap-1.5 font-mono font-medium">
                                      <span
                                        className={cn(
                                          "size-1.5 rounded-full",
                                          iface.rx > 0 || iface.tx > 0
                                            ? "bg-teal-500"
                                            : "bg-muted-foreground/40"
                                        )}
                                      />
                                      {iface.name}
                                    </span>
                                    <span className="text-muted-foreground tabular-nums inline-flex items-center gap-2">
                                      <span className="inline-flex items-center gap-0.5">
                                        <ArrowDownLeft className="size-3 text-teal-500" />
                                        {(iface.rx / 1048576).toFixed(1)}M
                                      </span>
                                      <span className="inline-flex items-center gap-0.5">
                                        <ArrowUpRight className="size-3 text-muted-foreground" />
                                        {(iface.tx / 1048576).toFixed(1)}M
                                      </span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      }
                    />
                  )}
                </TabsContent>

                <TabsContent value="analytics" className="space-y-4">
                  {d && !status.isError ? (
                    <>
                      <ConnectedKpiBar
                        items={[
                          {
                            id: "ports",
                            label: "Ports",
                            icon: NetworkIcon,
                            value: (d.interfaces ?? []).length,
                            delta: d.network.wan ? "WAN up" : "WAN down",
                            deltaTone: d.network.wan ? "positive" : "negative",
                          },
                          {
                            id: "rx",
                            label: "Downloaded",
                            icon: ArrowDownLeft,
                            value:
                              (
                                (d.interfaces ?? []).reduce(
                                  (sum, p) => sum + p.rx,
                                  0
                                ) / 1048576
                              ).toFixed(1) + " MB",
                            delta: "Total RX",
                            deltaTone: "neutral",
                          },
                          {
                            id: "tx",
                            label: "Uploaded",
                            icon: ArrowUpRight,
                            value:
                              (
                                (d.interfaces ?? []).reduce(
                                  (sum, p) => sum + p.tx,
                                  0
                                ) / 1048576
                              ).toFixed(1) + " MB",
                            delta: "Total TX",
                            deltaTone: "neutral",
                          },
                          {
                            id: "clients",
                            label: "Devices",
                            icon: Users,
                            value: d.network.clients.length,
                            delta: `${d.network.leases.length} leases`,
                            deltaTone: "positive",
                          },
                        ]}
                      />
                      {d.interfaces && (
                        <Traffic
                          ports={d.interfaces}
                          fetchHistory={() => request("traffic")}
                        />
                      )}
                      <Sales days={d.shop.daily} />
                    </>
                  ) : (
                    <Card className="p-6">
                      <Skeleton className="h-44 w-full" />
                    </Card>
                  )}
                </TabsContent>

                <TabsContent value="reports">
                  {d && !status.isError ? (
                    <Records
                      key="dash-reports"
                      mode="Sales"
                      query={(filter) => request<Report>("insights", filter)}
                    />
                  ) : (
                    <Card className="p-6">
                      <Skeleton className="h-44 w-full" />
                    </Card>
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}

          {/* SALES */}
          {tab === "Sales" &&
            (d && !status.isError ? (
              <Tabs defaultValue="summary" className="space-y-4">
                <TabsList>
                  <TabsTrigger value="summary">7-Day</TabsTrigger>
                  <TabsTrigger value="explorer">Transactions</TabsTrigger>
                  {d.shop.business && (
                    <TabsTrigger value="expenses">Expenses</TabsTrigger>
                  )}
                </TabsList>
                <TabsContent value="summary">
                  <Operations
                    directory={(body) => request("directory", body)}
                    gift={(body) => save("gift", body)}
                    key="Sales"
                    tab="Sales"
                    shop={d.shop}
                    network={d.network}
                    retire={async (batch) => {
                      await request("business", { action: "retire", batch })
                      void client.invalidateQueries({ queryKey: key })
                    }}
                    write={writeShop}
                  />
                </TabsContent>
                <TabsContent value="explorer">
                  <Records
                    key="records-Sales"
                    mode="Sales"
                    query={(filter) => request<Report>("insights", filter)}
                  />
                </TabsContent>
                {d.shop.business && (
                  <TabsContent value="expenses">
                    <Desk
                      clients={d.network.clients}
                      key="desk-Sales"
                      biz={d.shop.business}
                      stations={d.stations}
                      area="Sales"
                      run={runBusiness}
                    />
                  </TabsContent>
                )}
              </Tabs>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* CUSTOMERS */}
          {tab === "Customers" &&
            (d && !status.isError ? (
              <div className="space-y-5">
                <Operations
                  directory={(body) => request("directory", body)}
                  gift={(body) => save("gift", body)}
                  key="Customers"
                  tab="Customers"
                  shop={d.shop}
                  network={d.network}
                  onInspectDevice={inspectDevice}
                  onManage={async (body, msg) => {
                    await writeControls(body)
                    toast.success(msg)
                  }}
                  onSaveLimits={(body) => save("limits", body)}
                  retire={async (batch) => {
                    await request("business", { action: "retire", batch })
                    void client.invalidateQueries({ queryKey: key })
                  }}
                  write={writeShop}
                />
                <Cleanup
                  key="finished"
                  send={(body) => request("controls", body)}
                  refresh={() => void client.invalidateQueries({ queryKey: key })}
                />
              </div>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* RATES */}
          {tab === "Rates" &&
            (d && !status.isError ? (
              <Operations
                directory={(body) => request("directory", body)}
                gift={(body) => save("gift", body)}
                key="Rates"
                tab="Rates"
                shop={d.shop}
                network={d.network}
                retire={async (batch) => {
                  await request("business", { action: "retire", batch })
                  void client.invalidateQueries({ queryKey: key })
                }}
                write={writeShop}
              />
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* VOUCHERS */}
          {tab === "Vouchers" &&
            (d && !status.isError ? (
              <Tabs defaultValue="studio" className="space-y-4">
                <TabsList>
                  {d.shop.business && (
                    <TabsTrigger value="studio">Create</TabsTrigger>
                  )}
                  <TabsTrigger value="active">
                    Batches ({d.shop.vouchers.length})
                  </TabsTrigger>
                  <TabsTrigger value="archive">Archive</TabsTrigger>
                </TabsList>
                {d.shop.business && (
                  <TabsContent value="studio">
                    <Desk
                      clients={d.network.clients}
                      key="desk-Vouchers"
                      biz={d.shop.business}
                      stations={d.stations}
                      area="Vouchers"
                      run={runBusiness}
                    />
                  </TabsContent>
                )}
                <TabsContent value="active">
                  <Operations
                    directory={(body) => request("directory", body)}
                    gift={(body) => save("gift", body)}
                    key="Vouchers"
                    tab="Vouchers"
                    shop={d.shop}
                    network={d.network}
                    retire={async (batch) => {
                      await request("business", { action: "retire", batch })
                      void client.invalidateQueries({ queryKey: key })
                    }}
                    write={writeShop}
                  />
                </TabsContent>
                <TabsContent value="archive">
                  <Records
                    key="records-Vouchers"
                    mode="Vouchers"
                    query={(filter) => request<Report>("insights", filter)}
                  />
                </TabsContent>
              </Tabs>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* READER */}
          {tab === "Reader" && (
            <Tabs defaultValue="simulator" className="space-y-4">
              <TabsList>
                <TabsTrigger value="simulator">Simulator</TabsTrigger>
                {(d?.serial_config || d?.pulse_map) && (
                  <TabsTrigger value="serial">Serial</TabsTrigger>
                )}
                {d?.slot && (
                  <TabsTrigger value="policy">Policy</TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="simulator" className="space-y-4">
                <div className="grid gap-4 @3xl/main:grid-cols-2">
                  <Card className="gap-0 py-0 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                      <span className="text-sm font-semibold">
                        {d?.bench.billing ? "Serial Reader" : "Serial Bench"}
                      </span>
                      <Badge
                        variant={d?.bench.online ? "default" : "secondary"}
                      >
                        {!d || status.isError
                          ? "Unknown"
                          : !d.bench.enabled
                            ? "Off"
                            : d.bench.online
                              ? "Connected"
                              : "Disconnected"}
                      </Badge>
                    </div>
                    <CardContent className="p-4 space-y-3">
                      {d?.bench.enabled && !status.isError ? (
                        <div className="grid grid-cols-2 gap-2.5 text-sm">
                          <div className="rounded-lg border bg-muted/30 p-3">
                            <p className="text-xs text-muted-foreground">
                              Last burst
                            </p>
                            <p className="text-lg font-semibold tabular-nums">
                              {d.bench.last_count} pulses
                            </p>
                          </div>
                          <div className="rounded-lg border bg-muted/30 p-3">
                            <p className="text-xs text-muted-foreground">
                              Bursts / Drop
                            </p>
                            <p className="text-lg font-semibold tabular-nums">
                              {d.bench.bursts} / {d.bench.discarded}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
                          Serial inactive
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="gap-0 py-0 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold">
                        <Radio className="size-4 text-muted-foreground" />
                        Simulator
                      </span>
                      <Badge variant={lease ? "default" : "outline"}>
                        {lease
                          ? `${Math.ceil(lease.ms / 1000)}s`
                          : "Idle"}
                      </Badge>
                    </div>
                    <CardContent className="p-4 space-y-3.5">
                      {lease ? (
                        <div className="space-y-1.5 rounded-lg border bg-teal-500/5 border-teal-500/20 p-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-teal-600 dark:text-[#009689]">
                              Slot ready
                            </span>
                            <span className="font-mono font-semibold tabular-nums">
                              {Math.ceil(lease.ms / 1000)}s
                            </span>
                          </div>
                          <Progress
                            value={Math.min(
                              100,
                              Math.max(4, Math.round((lease.ms / 120000) * 100))
                            )}
                          />
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Reserve slot on Portal → tap a coin below.
                        </p>
                      )}
                      <div className="grid grid-cols-3 gap-2.5">
                        {[1, 5, 10].map((n) => {
                          const disabled =
                            (!!d?.stations?.[0]?.faces &&
                              !d.stations[0].faces[n]) ||
                            d?.bench.billing ||
                            !lease ||
                            pulse.isPending ||
                            status.isError ||
                            d?.network.held
                          return (
                            <Button
                              className="h-14 flex-col gap-0.5 font-semibold tabular-nums"
                              variant={lease ? "default" : "outline"}
                              key={n}
                              disabled={disabled}
                              onClick={() =>
                                lease &&
                                pulse.mutate({
                                  event: crypto.randomUUID(),
                                  lease: lease.id,
                                  pulses: n,
                                })
                              }
                            >
                              <span className="text-base">
                                {d?.stations?.[0]?.faces &&
                                !d.stations[0].faces[n]
                                  ? "Off"
                                  : "₱" + (d?.stations?.[0]?.faces?.[n] ?? n)}
                              </span>
                              <span className="text-[10px] font-normal opacity-80">
                                {n} {n === 1 ? "pulse" : "pulses"}
                              </span>
                            </Button>
                          )
                        })}
                      </div>
                      {pulse.isError && (
                        <Alert variant="destructive">
                          <AlertTriangle />
                          <AlertDescription>
                            {pulse.error.message}
                          </AlertDescription>
                        </Alert>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground tabular-nums">
                        <span>
                          ₱{d?.pulses ?? 0} accepted · {d?.sales ?? 0} receipts
                        </span>
                        <span>Simulation only</span>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              {(d?.serial_config || d?.pulse_map) && (
                <TabsContent value="serial" className="space-y-4">
                  {d?.serial_config && !status.isError && (
                    <SerialPort
                      key={d.serial_config.version}
                      adapters={d.serial_adapters}
                      managed={d.bench.managed}
                      gate={d.bench.set_enabled}
                      fault={d.bench.fault}
                      active={d.bench.active_port}
                      ports={d.serial_ports || []}
                      saved={d.serial_config}
                      send={(policy) =>
                        save("controls", { action: "serial", policy })
                      }
                    />
                  )}
                  {d?.pulse_map && !status.isError && (
                    <PulseEditor
                      last={d.bench.last_count}
                      faces={d.stations?.[0]?.faces}
                      saved={d.pulse_map}
                      send={(policy) =>
                        save("controls", { action: "mapping", policy })
                      }
                    />
                  )}
                </TabsContent>
              )}

              {d?.slot && !status.isError && (
                <TabsContent value="policy">
                  <CoinSettings
                    saved={d.slot}
                    send={async (v) => {
                      const result = await request<CoinPolicy>("coin-policy", v)
                      void client.invalidateQueries({ queryKey: key })
                      return result
                    }}
                  />
                </TabsContent>
              )}
            </Tabs>
          )}

          {/* STATIONS */}
          {tab === "Stations" &&
            (d && !status.isError ? (
              <Tabs defaultValue="overview" className="space-y-4">
                <TabsList className="max-w-full justify-start overflow-x-auto scrollbar-none max-sm:[&>button]:text-xs max-sm:[&>button]:px-1.5">
                  <TabsTrigger value="overview">
                    Boxes ({d.stations.length})
                  </TabsTrigger>
                  {d.shop.business && d.stations.length > 1 && (
                    <TabsTrigger value="pairing">Pairing</TabsTrigger>
                  )}
                  {d.equipment && (
                    <TabsTrigger value="hardware">Hardware</TabsTrigger>
                  )}
                </TabsList>
                <TabsContent value="overview">
                  <Stations
                    locked={d.station_lock}
                    rows={d.stations}
                    held={d.network.held}
                    write={save}
                  />
                </TabsContent>
                {d.shop.business && d.stations.length > 1 && (
                  <TabsContent value="pairing">
                    <Desk
                      clients={d.network.clients}
                      key="desk-Stations"
                      biz={d.shop.business}
                      stations={d.stations}
                      area="Stations"
                      run={runBusiness}
                    />
                  </TabsContent>
                )}
                {d.equipment && (
                  <TabsContent value="hardware">
                    <ReaderTools
                      rows={d.equipment}
                      stations={d.stations}
                      save={(body) => save("controls", body)}
                    />
                  </TabsContent>
                )}
              </Tabs>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* FLEET */}
          {tab === "Fleet" &&
            (d?.shop?.business && !status.isError ? (
              <Desk
                clients={d.network.clients}
                key="desk-Fleet"
                biz={d.shop.business}
                stations={d.stations}
                area="Fleet"
                run={runBusiness}
              />
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* NETWORK */}
          {tab === "Network" &&
            (d && !status.isError ? (
              <Tabs defaultValue="health" className="space-y-4">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="health">Bandwidth</TabsTrigger>
                  {d.interfaces && (
                    <TabsTrigger value="traffic">Traffic</TabsTrigger>
                  )}
                  {(d.vlans || d.queues) && (
                    <TabsTrigger value="routing">VLAN &amp; QoS</TabsTrigger>
                  )}
                  {d.access && (
                    <TabsTrigger value="rules">Firewall</TabsTrigger>
                  )}
                  {d.fabric && (
                    <TabsTrigger value="lab">Lab</TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="health" className="space-y-4">
                  <NetworkPanel network={d.network} write={save} />
                  {d.shop.business && (
                    <Desk
                      clients={d.network.clients}
                      key="desk-Network"
                      biz={d.shop.business}
                      stations={d.stations}
                      area="Network"
                      run={runBusiness}
                    />
                  )}
                </TabsContent>

                {d.interfaces && (
                  <TabsContent value="traffic">
                    <Traffic
                      ports={d.interfaces}
                      fetchHistory={() => request("traffic")}
                    />
                  </TabsContent>
                )}

                {(d.vlans || d.queues) && (
                  <TabsContent value="routing" className="space-y-4">
                    {d.vlans && (
                      <TaggedNetworks
                        saved={d.vlans}
                        send={(plan) =>
                          save("controls", { action: "vlans", plan })
                        }
                      />
                    )}
                    {d.queues && (
                      <QueuePanel
                        saved={d.queues}
                        send={async (v) => {
                          const result = await request<{ version: number }>(
                            "queues",
                            v
                          )
                          void client.invalidateQueries({ queryKey: key })
                          return result
                        }}
                      />
                    )}
                  </TabsContent>
                )}

                {d.access && (
                  <TabsContent value="rules">
                    <AccessPanel
                      saved={d.access}
                      send={async (v) => {
                        const result = await request<{ version: number }>(
                          "access",
                          v
                        )
                        void client.invalidateQueries({ queryKey: key })
                        return result
                      }}
                    />
                  </TabsContent>
                )}

                {d.fabric && (
                  <TabsContent value="lab">
                    <NetworkTools
                      saved={d.fabric}
                      save={(body) => save("controls", body)}
                      probe={(server) =>
                        request<ProbeResult>("probe", { server })
                      }
                    />
                  </TabsContent>
                )}
              </Tabs>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* DEVICES */}
          {tab === "Devices" && d && (
            <ControlPanel
              report={(body) => request("insights", body)}
              key="Devices"
              tab="Devices"
              initialDevice={focusedDevice}
              policy={d.policy}
              system={d.system}
              uptime={d.uptime}
              network={d.network}
              write={writeControls}
            />
          )}

          {/* SETTINGS — satnaing/shadcn-admin sticky left-nav settings layout */}
          {tab === "Settings" && d && (
            <>
              <Separator />
              <ControlPanel
                report={(body) => request("insights", body)}
                key="Settings"
                tab="Settings"
                policy={d.policy}
                system={d.system}
                uptime={d.uptime}
                network={d.network}
                write={writeControls}
                presenceSlot={
                  d.presence && !status.isError ? (
                    <ConnectionRules
                      saved={d.presence}
                      send={(policy) =>
                        save("controls", { action: "presence", policy })
                      }
                    />
                  ) : null
                }
              />
            </>
          )}

          {/* SYSTEM — satnaing/shadcn-admin sticky left-nav layout */}
          {tab === "System" &&
            (d && !status.isError ? (
              <>
                <Separator />
                <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
                  <aside className="lg:w-52 shrink-0">
                    <div className="lg:hidden">
                      <Select
                        value={systemTab}
                        onValueChange={(v) =>
                          setSystemTab(
                            v as (typeof SYSTEM_SECTIONS)[number]["id"]
                          )
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select section" />
                        </SelectTrigger>
                        <SelectContent>
                          {SYSTEM_SECTIONS.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <nav className="hidden lg:flex lg:flex-col lg:sticky lg:top-20 gap-1">
                      {SYSTEM_SECTIONS.map((item) => {
                        const Icon = item.icon
                        const active = systemTab === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSystemTab(item.id)}
                            className={cn(
                              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors text-left",
                              active
                                ? "bg-muted text-foreground"
                                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                            )}
                          >
                            <Icon className="size-4 shrink-0" />
                            <span>{item.label}</span>
                          </button>
                        )
                      })}
                    </nav>
                  </aside>

                  <div className="flex-1 min-w-0 space-y-4">
                    {systemTab === "health" && (
                      <ControlPanel
                        report={(body) => request("insights", body)}
                        key="System-health"
                        tab="System"
                        section="health"
                        policy={d.policy}
                        system={d.system}
                        uptime={d.uptime}
                        network={d.network}
                        write={writeControls}
                      />
                    )}
                    {systemTab === "access" && (
                      <div className="space-y-4">
                        {owner.data ? (
                          <Account
                            profile={owner.data}
                            send={(body) => request("account", body)}
                            refresh={() => owner.refetch()}
                          />
                        ) : (
                          <Button
                            variant="outline"
                            onClick={() => owner.refetch()}
                          >
                            Reload owner settings
                          </Button>
                        )}
                        {d.shop.business && (
                          <Desk
                            clients={d.network.clients}
                            key="desk-System"
                            biz={d.shop.business}
                            stations={d.stations}
                            area="System"
                            run={runBusiness}
                          />
                        )}
                      </div>
                    )}
                    {systemTab === "backups" && (
                      <ControlPanel
                        report={(body) => request("insights", body)}
                        key="System-backups"
                        tab="System"
                        section="backups"
                        policy={d.policy}
                        system={d.system}
                        uptime={d.uptime}
                        network={d.network}
                        write={writeControls}
                      />
                    )}
                    {systemTab === "schedule" && (
                      <div className="space-y-4">
                        {d.calendar && !!d.system.clock && (
                          <Maintenance
                            apply={async (version) => {
                              await request("calendar/clock", {
                                version,
                                confirm: "SYNC",
                              })
                            }}
                            saved={d.calendar}
                            now={d.system.clock}
                            power={!!d.power}
                            send={async (v) => {
                              const result = await request<Calendar>(
                                "calendar",
                                v
                              )
                              void client.invalidateQueries({ queryKey: key })
                              return result
                            }}
                          />
                        )}
                        {d.power && (
                          <VmPower
                            send={(body) =>
                              request<{ accepted: boolean }>("power", body)
                            }
                          />
                        )}
                      </div>
                    )}
                    {systemTab === "updates" && (
                      <ControlPanel
                        report={(body) => request("insights", body)}
                        key="System-updates"
                        tab="System"
                        section="updates"
                        policy={d.policy}
                        system={d.system}
                        uptime={d.uptime}
                        network={d.network}
                        write={writeControls}
                      />
                    )}
                  </div>
                </div>
              </>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}

          {/* AUDIT */}
          {tab === "Audit" &&
            (d && !status.isError ? (
              <Tabs defaultValue="explorer" className="space-y-4">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="explorer">Archive</TabsTrigger>
                  <TabsTrigger value="recent">
                    Recent ({d.shop.audit.length})
                  </TabsTrigger>
                  <TabsTrigger value="syslog">Syslog</TabsTrigger>
                  {owner.data && (
                    <TabsTrigger value="retention">Retention</TabsTrigger>
                  )}
                </TabsList>
                <TabsContent value="explorer">
                  <Records
                    key="records-Audit"
                    mode="Audit"
                    query={(filter) => request<Report>("insights", filter)}
                  />
                </TabsContent>
                <TabsContent value="recent">
                  <Operations
                    directory={(body) => request("directory", body)}
                    gift={(body) => save("gift", body)}
                    key="Audit"
                    tab="Audit"
                    shop={d.shop}
                    network={d.network}
                    retire={async (batch) => {
                      await request("business", { action: "retire", batch })
                      void client.invalidateQueries({ queryKey: key })
                    }}
                    write={writeShop}
                  />
                </TabsContent>
                <TabsContent value="syslog">
                  <SystemLog load={() => request("system-log")} />
                </TabsContent>
                {owner.data && (
                  <TabsContent value="retention">
                    <Cleanup
                      key={"audit-" + owner.data.retention}
                      retention={owner.data.retention}
                      send={(body) => request("controls", body)}
                      refresh={() => void owner.refetch()}
                    />
                  </TabsContent>
                )}
              </Tabs>
            ) : (
              <Card className="p-6">
                <Skeleton className="h-32 w-full" />
              </Card>
            ))}
          </SectionErrorBoundary>
        </Main>
      </SidebarInset>

      <CommandMenu
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        activeTab={tab}
        onSelectTab={setTab}
        onInspectDevice={inspectDevice}
        clients={d?.network.clients}
        stations={d?.stations}
        onOpenSetup={launchSetup}
        onToggleTheme={toggleTheme}
        onToggleShell={() =>
          setSidebarVariant(sidebarVariant === "pill-rail" ? "inset" : "pill-rail")
        }
        onOpenShortcuts={() => setShortcutsOpen(true)}
        theme={resolvedTheme}
        shellVariant={sidebarVariant}
        onDownloadDiagnostics={d ? downloadDiagnostics : undefined}
      />

      <ShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
      />
    </SidebarProvider>
  )
}

function Viewer() {
  const state = useQuery({
    queryKey: ["viewer"],
    queryFn: () =>
      request<{
        label: string
        daily?: Shop["daily"]
        health?: {
          wan: boolean
          dns: boolean
          held: boolean
          active: number
          paused: number
        }
      }>("reports"),
    refetchInterval: 15000,
  })
  return (
    <div className="min-h-svh bg-muted/30">
      <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur-sm">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-14 flex items-center justify-between gap-2">
          <BrandMark />
          <div className="flex items-center gap-2">
            <ThemeSwitchMenu />
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await request("logout", {})
                signedOut()
              }}
            >
              <LogOut />
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {state.isError ? "Reports" : state.data?.label}
          </h1>
          <Badge variant="secondary">Read only</Badge>
        </div>
        {state.isError ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertDescription>
              Report unavailable. Sign in again.
            </AlertDescription>
          </Alert>
        ) : state.data ? (
          <>
            {state.data.health && (
              <Card className="gap-3 py-5 shadow-xs">
                <CardHeader className="px-5">
                  <CardTitle className="text-base flex items-center justify-between">
                    <span>Service health</span>
                    <Badge
                      variant={
                        state.data.health.held ? "destructive" : "secondary"
                      }
                    >
                      {state.data.health.held ? "On hold" : "Running"}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-5 text-sm text-muted-foreground space-y-1">
                  <p>
                    WAN {state.data.health.wan ? "online" : "offline"} · DNS{" "}
                    {state.data.health.dns ? "ready" : "unavailable"}
                  </p>
                  <p className="tabular-nums">
                    {state.data.health.active} active ·{" "}
                    {state.data.health.paused} paused
                  </p>
                </CardContent>
              </Card>
            )}
            {state.data.daily && <Sales days={state.data.daily} />}
          </>
        ) : (
          <Card className="p-6 space-y-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-28 w-full" />
          </Card>
        )}
      </main>
    </div>
  )
}

function App() {
  const state = useQuery({
    queryKey: ["bootstrap"],
    queryFn: () => request<Boot>("bootstrap"),
  })
  if (!state.data)
    return (
      <main className="min-h-svh grid place-items-center bg-muted/30 p-6">
        {state.isError ? (
          <Card className="max-w-sm w-full p-6 text-center space-y-4">
            <p className="text-sm text-muted-foreground">
              Could not reach the local gateway API.
            </p>
            <Button onClick={() => state.refetch()}>Retry connection</Button>
          </Card>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <BrandMark />
            <span className="text-xs text-muted-foreground">
              Connecting to gateway…
            </span>
          </div>
        )}
      </main>
    )
  return state.data.viewer ? (
    <Viewer />
  ) : state.data.signed_in ? (
    <Dashboard />
  ) : (
    <SignIn setup={!state.data.configured} />
  )
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <ThemeProvider>
      <DialogHostProvider>
        <SectionErrorBoundary scope="Application">
          <App />
        </SectionErrorBoundary>
        <Toaster position="bottom-right" richColors closeButton />
      </DialogHostProvider>
    </ThemeProvider>
  </QueryClientProvider>
)
