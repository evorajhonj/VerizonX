import type { LucideIcon } from "lucide-react"
import {
  Coins,
  Globe,
  LayoutDashboard,
  Network,
  Radio,
  ScrollText,
  Server,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Tag,
  Ticket,
  TrendingUp,
  Users,
} from "lucide-react"

export type SectionId =
  | "Overview"
  | "Sales"
  | "Customers"
  | "Rates"
  | "Vouchers"
  | "Network"
  | "Reader"
  | "Audit"
  | "Devices"
  | "Settings"
  | "System"
  | "Stations"
  | "Fleet"

export interface NavItem {
  id: SectionId
  label: string
  description: string
  icon: LucideIcon
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Core",
    items: [
      {
        id: "Overview",
        label: "Overview",
        description: "Live summary",
        icon: LayoutDashboard,
      },
      {
        id: "Customers",
        label: "Users",
        description: "Active sessions",
        icon: Users,
      },
      {
        id: "Sales",
        label: "Sales",
        description: "Revenue & expenses",
        icon: TrendingUp,
      },
      {
        id: "Rates",
        label: "Rates",
        description: "Tiers & promos",
        icon: Tag,
      },
      {
        id: "Vouchers",
        label: "Vouchers",
        description: "Prepaid codes",
        icon: Ticket,
      },
    ],
  },
  {
    label: "Hardware",
    items: [
      {
        id: "Stations",
        label: "Stations",
        description: "Coin boxes",
        icon: Server,
      },
      {
        id: "Reader",
        label: "Reader",
        description: "Serial & sim",
        icon: Radio,
      },
      {
        id: "Network",
        label: "Network",
        description: "WAN, QoS & VLAN",
        icon: Network,
      },
      {
        id: "Devices",
        label: "Devices",
        description: "Client inspector",
        icon: Smartphone,
      },
      {
        id: "Fleet",
        label: "Fleet",
        description: "Remote sites",
        icon: Globe,
      },
    ],
  },
  {
    label: "Admin",
    items: [
      {
        id: "Settings",
        label: "Settings",
        description: "Portal & policies",
        icon: SlidersHorizontal,
      },
      {
        id: "System",
        label: "System",
        description: "Host, access & backups",
        icon: Settings2,
      },
      {
        id: "Audit",
        label: "Logs",
        description: "Audit & syslog",
        icon: ScrollText,
      },
    ],
  },
]

export const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items)

export function getNavItem(id: string): NavItem {
  return (
    ALL_NAV_ITEMS.find((item) => item.id === id) ?? {
      id: "Overview",
      label: id,
      description: "Gateway",
      icon: Coins,
    }
  )
}
