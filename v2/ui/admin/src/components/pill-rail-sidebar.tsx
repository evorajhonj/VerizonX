import { ArrowUpRight, Download, LogOut, Wrench } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useSidebar } from "@/components/ui/sidebar"
import { NAV_GROUPS, type SectionId } from "@/components/nav-config"
import { cn } from "@/lib/utils"

interface PillRailSidebarProps {
  tab: SectionId
  onSelectTab: (next: SectionId) => void
  ownerName?: string
  version?: string
  activeSessions?: number
  held?: boolean
  leaseActive?: boolean
  onOpenSetup: () => void
  onDownloadDiagnostics?: () => void
  onLogout: () => void
  loggingOut: boolean
}

export function PillRailSidebar({
  tab,
  onSelectTab,
  ownerName,
  version,
  activeSessions = 0,
  held,
  leaseActive,
  onOpenSetup,
  onDownloadDiagnostics,
  onLogout,
  loggingOut,
}: PillRailSidebarProps) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const allItems = NAV_GROUPS.flatMap((g) => g.items)
  const initials = (ownerName || "AD").slice(0, 2).toUpperCase()

  function pick(id: SectionId) {
    onSelectTab(id)
    if (isMobile) setOpenMobile(false)
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side="left"
          className="w-72 bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetHeader className="px-4 py-4 border-b border-sidebar-border text-left">
            <SheetTitle className="flex items-center gap-2.5 text-sm">
              <span className="flex size-8 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground">
                <img
                  width="18"
                  height="18"
                  src="/admin/VerizonX.svg"
                  alt=""
                  className="rounded-xs"
                />
              </span>
              VerizonX Admin
            </SheetTitle>
            <SheetDescription className="text-xs">
              {version ? `Gateway v${version}` : "Gateway Console"}
            </SheetDescription>
          </SheetHeader>
          <nav className="flex-1 overflow-y-auto p-3 space-y-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </p>
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = tab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => pick(item.id)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-sidebar-primary text-sidebar-primary-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>
        </SheetContent>
      </Sheet>
    )
  }

  /* Dashboard Shell 10: detached brand orb + floating full-pill icon rail with concave notch cutout */
  return (
    <aside
      aria-label="Primary rail navigation"
      className="hidden md:flex flex-col items-center gap-3.5 py-3 pl-3 pr-1.5 shrink-0 sticky top-0 h-svh select-none z-20"
    >
      {/* Detached Brand Orb */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => pick("Overview")}
            className="flex size-12 shrink-0 items-center justify-center rounded-full border border-border bg-sidebar shadow-xs transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="VerizonX Dashboard Home"
          >
            <img
              width="22"
              height="22"
              src="/admin/VerizonX.svg"
              alt=""
              className="rounded-sm"
            />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">
          VerizonX {version ? `v${version}` : "Admin"}
        </TooltipContent>
      </Tooltip>

      {/* Vertical Full-Pill Rail */}
      <div className="relative flex flex-1 min-h-0 w-16 flex-col items-center justify-between rounded-full border border-border bg-sidebar py-3 shadow-xs">
        <nav className="flex flex-1 min-h-0 flex-col items-center gap-1 overflow-y-auto scrollbar-none w-full py-1">
          {allItems.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            const dot =
              (item.id === "Reader" && leaseActive) ||
              (item.id === "Customers" && activeSessions > 0)
                ? "bg-teal-400"
                : item.id === "Network" && held
                  ? "bg-amber-400"
                  : null

            return (
              <div
                key={item.id}
                className="relative flex w-full items-center justify-center py-0.5"
              >
                {/* Signature Shell-10 concave right-edge notch cutout */}
                {active && (
                  <svg
                    aria-hidden="true"
                    viewBox="-1 0 13 72"
                    className="pointer-events-none absolute -right-[2px] top-1/2 -translate-y-1/2 h-[60px] w-[11px] text-background"
                    fill="currentColor"
                  >
                    <path d="M12 0C12 14 2 18 2 36C2 54 12 58 12 72H13V0H12Z" />
                  </svg>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => pick(item.id)}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex size-10 items-center justify-center rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm scale-105"
                          : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                      )}
                    >
                      <Icon className="size-[18px]" />
                      {dot && !active && (
                        <span
                          className={cn(
                            "absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-sidebar",
                            dot
                          )}
                        />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={10}>
                    {item.label}
                  </TooltipContent>
                </Tooltip>
              </div>
            )
          })}
        </nav>

        {/* Bottom sign-out + avatar */}
        <div className="flex flex-col items-center gap-2 pt-2 border-t border-sidebar-border/80 w-10">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={loggingOut}
                onClick={onLogout}
                aria-label="Sign out"
                className="flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-sidebar-accent hover:text-foreground transition-colors"
              >
                <LogOut className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              Sign out
            </TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Owner menu"
              >
                <Avatar className="size-9 border border-border">
                  <AvatarFallback className="text-xs font-semibold">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" sideOffset={12} className="w-52">
              <DropdownMenuLabel className="font-normal">
                <p className="text-sm font-semibold">{ownerName || "admin"}</p>
                <p className="text-xs text-muted-foreground">
                  {version ? `Gateway v${version}` : "Gateway owner"}
                </p>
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
                    Export diagnostics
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
        </div>
      </div>
    </aside>
  )
}
