import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type PropsWithChildren,
} from "react";
import { MoonStar, SunMedium } from "lucide-react";
import { cn } from "./lib/cn";
import { Button } from "./ui/button";
import { Tooltip } from "./ui/tooltip";

export type PlatformTheme = "dark" | "light";

type PlatformThemeContextValue = {
  theme: PlatformTheme;
  setTheme: (theme: PlatformTheme) => void;
  toggleTheme: () => void;
};

type PlatformThemeProviderProps = PropsWithChildren<{
  defaultTheme?: PlatformTheme;
  storageKey?: string;
}>;

export type PlatformThemeConfig = {
  backgroundGradient: string;
  cssVars: Record<`--${string}`, string>;
};

const DEFAULT_STORAGE_KEY = "wb-platform-theme";

export const platformThemeConfig: Record<PlatformTheme, PlatformThemeConfig> = {
  // Attio-inspired dark palette: deep obsidian neutrals, crisp 1px hairlines, restrained cobalt accent.
  dark: {
    backgroundGradient: "none",
    cssVars: {
      "--wb-color-bg-base": "16 17 19",
      "--wb-color-bg-sidebar": "20 22 25",
      "--wb-color-bg-surface": "25 27 31",
      "--wb-color-bg-surface-subtle": "31 34 40",
      "--wb-color-bg-surface-hover": "35 39 46",
      "--wb-color-bg-surface-active": "42 46 55",
      "--wb-color-bg-console": "13 14 17",
      "--wb-color-border-hairline": "38 42 50",
      "--wb-color-border-subtle": "46 51 60",
      "--wb-color-border-strong": "68 75 88",
      "--wb-color-text-primary": "243 244 246",
      "--wb-color-text-secondary": "164 173 186",
      "--wb-color-text-muted": "111 121 136",
      "--wb-color-text-console": "134 239 172",
      "--wb-color-accent-primary": "64 127 242",
      "--wb-color-accent-primary-hover": "38 109 240",
      "--wb-color-cta-bg": "243 244 246",
      "--wb-color-cta-bg-hover": "255 255 255",
      "--wb-color-cta-fg": "16 17 19",
      "--wb-color-status-success": "15 194 123",
      "--wb-color-status-warning": "245 185 0",
      "--wb-color-status-error": "255 91 89",
      "--wb-color-status-info": "112 159 245",
      "--wb-color-grid-major": "56 62 71",
      "--wb-color-grid-minor": "35 39 46",
      "--wb-shadow-e1": "0 1px 2px rgba(0, 0, 0, 0.36), 0 0 0 1px rgba(255, 255, 255, 0.06)",
      "--wb-shadow-control": "0 1px 2px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.07)",
      "--wb-shadow-popover": "0 12px 32px -6px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(255, 255, 255, 0.08)",
      "--wb-node-blue-bg": "38 109 240 / 0.16",
      "--wb-node-blue-border": "112 159 245 / 0.32",
      "--wb-node-blue-fg": "148 185 255",
      "--wb-node-amber-bg": "245 185 0 / 0.14",
      "--wb-node-amber-border": "245 185 0 / 0.3",
      "--wb-node-amber-fg": "253 224 71",
      "--wb-node-pink-bg": "236 72 153 / 0.16",
      "--wb-node-pink-border": "244 114 182 / 0.32",
      "--wb-node-pink-fg": "249 168 212",
      "--wb-node-cyan-bg": "6 182 212 / 0.16",
      "--wb-node-cyan-border": "34 211 238 / 0.3",
      "--wb-node-cyan-fg": "103 232 249",
      "--wb-node-green-bg": "15 194 123 / 0.16",
      "--wb-node-green-border": "15 194 123 / 0.32",
      "--wb-node-green-fg": "110 231 183",
      "--wb-node-slate-bg": "148 163 184 / 0.14",
      "--wb-node-slate-border": "148 163 184 / 0.26",
      "--wb-node-slate-fg": "203 213 225",
    },
  },
  // Attio-inspired light palette: crisp paper-white canvas, #FBFBFB sidebar, #EEEFF1 hairlines, #266DF0 cobalt.
  light: {
    backgroundGradient: "none",
    cssVars: {
      "--wb-color-bg-base": "250 250 251",
      "--wb-color-bg-sidebar": "251 251 251",
      "--wb-color-bg-surface": "255 255 255",
      "--wb-color-bg-surface-subtle": "243 244 246",
      "--wb-color-bg-surface-hover": "244 245 247",
      "--wb-color-bg-surface-active": "238 239 241",
      "--wb-color-bg-console": "248 249 251",
      "--wb-color-border-hairline": "238 239 241",
      "--wb-color-border-subtle": "228 231 236",
      "--wb-color-border-strong": "202 208 217",
      "--wb-color-text-primary": "28 29 31",
      "--wb-color-text-secondary": "80 89 103",
      "--wb-color-text-muted": "111 121 136",
      "--wb-color-text-console": "30 41 59",
      "--wb-color-accent-primary": "38 109 240",
      "--wb-color-accent-primary-hover": "36 91 194",
      "--wb-color-cta-bg": "28 29 31",
      "--wb-color-cta-bg-hover": "46 50 56",
      "--wb-color-cta-fg": "255 255 255",
      "--wb-color-status-success": "11 147 93",
      "--wb-color-status-warning": "173 124 0",
      "--wb-color-status-error": "206 46 75",
      "--wb-color-status-info": "38 109 240",
      "--wb-color-grid-major": "202 208 217",
      "--wb-color-grid-minor": "237 239 243",
      "--wb-shadow-e1": "0 1px 3px rgba(0, 0, 0, 0.04), 0 0 2px rgba(28, 40, 64, 0.16)",
      "--wb-shadow-control": "0 0 1px rgba(28, 40, 64, 0.18), 0 1px 2px -1px rgba(24, 39, 75, 0.04), 0 2px 3px -1px rgba(24, 39, 75, 0.06)",
      "--wb-shadow-popover": "0 10px 28px -6px rgba(24, 39, 75, 0.12), 0 0 0 1px rgba(28, 40, 64, 0.08)",
      "--wb-node-blue-bg": "229 238 255",
      "--wb-node-blue-border": "214 229 255",
      "--wb-node-blue-fg": "33 91 196",
      "--wb-node-amber-bg": "255 243 204",
      "--wb-node-amber-border": "255 229 158",
      "--wb-node-amber-fg": "135 77 0",
      "--wb-node-pink-bg": "254 236 243",
      "--wb-node-pink-border": "253 221 234",
      "--wb-node-pink-fg": "184 28 93",
      "--wb-node-cyan-bg": "221 247 255",
      "--wb-node-cyan-border": "208 239 247",
      "--wb-node-cyan-fg": "5 108 135",
      "--wb-node-green-bg": "221 249 228",
      "--wb-node-green-border": "199 244 211",
      "--wb-node-green-fg": "11 147 93",
      "--wb-node-slate-bg": "243 244 246",
      "--wb-node-slate-border": "228 231 236",
      "--wb-node-slate-fg": "80 89 103",
    },
  },
};

const PlatformThemeContext = createContext<PlatformThemeContextValue | null>(null);

function getInitialTheme(defaultTheme: PlatformTheme, storageKey: string): PlatformTheme {
  if (typeof window === "undefined") {
    return defaultTheme;
  }

  try {
    const storedTheme = window.localStorage.getItem(storageKey);
    if (storedTheme === "dark" || storedTheme === "light") {
      return storedTheme;
    }
  } catch {
    // Storage may be unavailable in an embedded or privacy-restricted browser.
  }

  return defaultTheme;
}

export function PlatformThemeProvider({
  children,
  defaultTheme = "light",
  storageKey = DEFAULT_STORAGE_KEY,
}: PlatformThemeProviderProps) {
  const [theme, setTheme] = useState<PlatformTheme>(() =>
    getInitialTheme(defaultTheme, storageKey),
  );
  const themeConfig = platformThemeConfig[theme];

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    try {
      window.localStorage.setItem(storageKey, theme);
    } catch {
      // Theme switching remains available even when the preference cannot persist.
    }
  }, [storageKey, theme]);

  const value = useMemo<PlatformThemeContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme: () => {
        setTheme((currentTheme) => (currentTheme === "dark" ? "light" : "dark"));
      },
    }),
    [theme],
  );

  return (
    <PlatformThemeContext.Provider value={value}>
      <div
        data-testid="platform-theme-provider"
        data-wb-theme={theme}
        className="wb-platform-surface wb-theme-transition flex h-full min-h-full w-full min-w-0 flex-col overflow-hidden text-[rgb(var(--wb-color-text-primary))]"
        style={{
          ...(themeConfig.cssVars as CSSProperties),
          colorScheme: theme,
          backgroundColor: `rgb(var(--wb-color-bg-base))`,
          backgroundImage: themeConfig.backgroundGradient,
        }}
      >
        {children}
      </div>
    </PlatformThemeContext.Provider>
  );
}

export function usePlatformTheme() {
  const context = useContext(PlatformThemeContext);

  if (!context) {
    throw new Error("usePlatformTheme must be used within PlatformThemeProvider.");
  }

  return context;
}

export function PlatformThemeToggle(props: {
  compact?: boolean;
  className?: string;
}) {
  const { theme, toggleTheme } = usePlatformTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";
  const nextThemeLabel = nextTheme === "dark" ? "Dark mode" : "Light mode";
  const icon = nextTheme === "dark" ? <MoonStar size={15} /> : <SunMedium size={15} />;

  if (props.compact) {
    return (
      <Tooltip label={`Switch to ${nextTheme} theme`}>
        <Button
          data-testid="platform-theme-toggle"
          onClick={toggleTheme}
          aria-pressed={theme === "dark"}
          aria-label={`Activate ${nextTheme} theme`}
          className={props.className}
          variant="outline"
          size="icon-sm"
        >
          {icon}
        </Button>
      </Tooltip>
    );
  }

  return (
    <Button
      type="button"
      data-testid="platform-theme-toggle"
      onClick={toggleTheme}
      aria-pressed={theme === "dark"}
      aria-label={`Activate ${nextTheme} theme`}
      title={`Switch to ${nextTheme} theme`}
      variant="outline"
      className={props.className}
    >
      {icon}
      {nextThemeLabel}
    </Button>
  );
}

export function SectionNotice(props: {
  title: string;
  body: string;
  tone?: "info" | "warning";
}) {
  const warning = props.tone === "warning";

  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs leading-relaxed",
        warning
          ? "border-[rgb(var(--wb-node-amber-border))] bg-[rgb(var(--wb-node-amber-bg))] text-[rgb(var(--wb-node-amber-fg))]"
          : "border-[rgb(var(--wb-node-blue-border))] bg-[rgb(var(--wb-node-blue-bg))] text-[rgb(var(--wb-node-blue-fg))]",
      )}
    >
      <span
        className={cn(
          "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
          warning
            ? "bg-[rgb(var(--wb-color-status-warning))]"
            : "bg-[rgb(var(--wb-color-status-info))]",
        )}
      />
      <div className="min-w-0">
        <div className="font-semibold text-[rgb(var(--wb-color-text-primary))]">{props.title}</div>
        <div className="text-[rgb(var(--wb-color-text-secondary))]">{props.body}</div>
      </div>
    </div>
  );
}
