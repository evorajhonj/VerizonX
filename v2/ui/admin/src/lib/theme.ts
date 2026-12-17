import * as React from "react"

export type ThemeMode = "light" | "dark" | "system"
export type ResolvedTheme = "light" | "dark"
export type SidebarVariant = "inset" | "pill-rail" | "floating" | "sidebar"
export type AccentPreset =
  | "default"
  | "teal"
  | "violet"
  | "blue"
  | "emerald"
  | "orange"
  | "rose"
export type RadiusPreset = "0" | "0.3" | "0.5" | "0.625" | "0.85"

const KEYS = {
  theme: "vx2_theme_mode_v2",
  variant: "vx2_sidebar_variant_v2",
  accent: "vx2_accent_preset",
  radius: "vx2_radius_preset",
} as const

const ACCENTS: readonly AccentPreset[] = [
  "default",
  "teal",
  "violet",
  "blue",
  "emerald",
  "orange",
  "rose",
]
const VARIANTS: readonly SidebarVariant[] = [
  "inset",
  "pill-rail",
  "floating",
  "sidebar",
]
const RADII: readonly RadiusPreset[] = ["0", "0.3", "0.5", "0.625", "0.85"]

function readStorage<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof window === "undefined") return fallback
  try {
    const val = localStorage.getItem(key) as T | null
    if (val && allowed.includes(val)) return val
  } catch {
    /* ignore */
  }
  return fallback
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light"
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light"
}

export function applyThemeSync() {
  if (typeof window === "undefined") return
  const mode = readStorage<ThemeMode>(
    KEYS.theme,
    ["light", "dark", "system"],
    "dark"
  )
  const accent = readStorage<AccentPreset>(KEYS.accent, ACCENTS, "default")
  const radius = readStorage<RadiusPreset>(KEYS.radius, RADII, "0.625")
  const resolved = mode === "system" ? getSystemTheme() : mode
  const root = document.documentElement
  root.classList.toggle("dark", resolved === "dark")
  root.dataset.accent = accent
  root.style.setProperty("--radius", `${radius}rem`)
}

type LayoutContextValue = {
  theme: ThemeMode
  resolvedTheme: ResolvedTheme
  setTheme: (mode: ThemeMode) => void
  toggleTheme: () => void
  sidebarVariant: SidebarVariant
  setSidebarVariant: (v: SidebarVariant) => void
  accent: AccentPreset
  setAccent: (a: AccentPreset) => void
  radius: RadiusPreset
  setRadius: (r: RadiusPreset) => void
  resetLayout: () => void
}

const LayoutContext = React.createContext<LayoutContextValue | null>(null)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<ThemeMode>(() =>
    readStorage<ThemeMode>(KEYS.theme, ["light", "dark", "system"], "dark")
  )
  const [systemTheme, setSystemTheme] =
    React.useState<ResolvedTheme>(getSystemTheme)
  const [sidebarVariant, setSidebarVariantState] =
    React.useState<SidebarVariant>(() =>
      readStorage<SidebarVariant>(KEYS.variant, VARIANTS, "inset")
    )
  const [accent, setAccentState] = React.useState<AccentPreset>(() =>
    readStorage<AccentPreset>(KEYS.accent, ACCENTS, "default")
  )
  const [radius, setRadiusState] = React.useState<RadiusPreset>(() =>
    readStorage<RadiusPreset>(KEYS.radius, RADII, "0.625")
  )

  React.useEffect(() => {
    const mql = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setSystemTheme(mql.matches ? "dark" : "light")
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  const resolvedTheme: ResolvedTheme =
    theme === "system" ? systemTheme : theme

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark")
    try {
      localStorage.setItem(KEYS.theme, theme)
    } catch {
      /* ignore */
    }
  }, [theme, resolvedTheme])

  React.useEffect(() => {
    document.documentElement.dataset.accent = accent
    try {
      localStorage.setItem(KEYS.accent, accent)
    } catch {
      /* ignore */
    }
  }, [accent])

  React.useEffect(() => {
    document.documentElement.style.setProperty("--radius", `${radius}rem`)
    try {
      localStorage.setItem(KEYS.radius, radius)
    } catch {
      /* ignore */
    }
  }, [radius])

  const setTheme = React.useCallback((mode: ThemeMode) => {
    setThemeState(mode)
  }, [])

  const toggleTheme = React.useCallback(() => {
    setThemeState((prev) => {
      const active = prev === "system" ? getSystemTheme() : prev
      return active === "dark" ? "light" : "dark"
    })
  }, [])

  const setSidebarVariant = React.useCallback((v: SidebarVariant) => {
    setSidebarVariantState(v)
    try {
      localStorage.setItem(KEYS.variant, v)
    } catch {
      /* ignore */
    }
  }, [])

  const setAccent = React.useCallback((a: AccentPreset) => {
    setAccentState(a)
  }, [])

  const setRadius = React.useCallback((r: RadiusPreset) => {
    setRadiusState(r)
  }, [])

  const resetLayout = React.useCallback(() => {
    setThemeState("dark")
    setSidebarVariant("inset")
    setAccentState("default")
    setRadiusState("0.625")
  }, [setSidebarVariant])

  const value = React.useMemo<LayoutContextValue>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      sidebarVariant,
      setSidebarVariant,
      accent,
      setAccent,
      radius,
      setRadius,
      resetLayout,
    }),
    [
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      sidebarVariant,
      setSidebarVariant,
      accent,
      setAccent,
      radius,
      setRadius,
      resetLayout,
    ]
  )

  return React.createElement(LayoutContext.Provider, { value }, children)
}

export function useTheme() {
  const ctx = React.useContext(LayoutContext)
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider")
  return ctx
}
