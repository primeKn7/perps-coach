import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Progress } from "./core/fetchHistory";
import { isValidAddress, TRADABLE } from "./core/jupiter";
import { analysableTrades, closedTrades, type Trade } from "./core/trades";
import { tiltEpisodes, tiltReport, type TiltReport } from "./core/tilt";
import { bestRules, violations, type RuleResult } from "./core/rules";
import { verdict, type Verdict } from "./core/verdict";
import { IconAlert, IconArrowRight, IconArrowUpRight, IconCheck, IconDown, IconExternal, IconInfo, IconLink } from "./icons";
import { PixelMarketStage, type MarketSignal } from "./PixelMarket";
import { AnalyticsOverview } from "./AnalyticsOverview";
import type { OpenPosition } from "./core/jupApi";
import {
  breakdowns,
  fmtDuration,
  fmtPct,
  fmtUsd,
  insights,
  MIN_SAMPLE,
  summarize,
  type GroupRow,
  type Insight,
} from "./core/stats";
import { estimateRisk } from "./core/risk";
import { coinTrackerCsv, koinlyCsv, rawCsv } from "./core/csv";
import { download, loadDemo, loadSettings, loadWallet, saveSettings, type Dataset, type Settings } from "./data";

type View = { kind: "home"; error?: string; retryWithApi?: string; wallet?: string } | { kind: "loading"; progress: Progress | null } | { kind: "report"; data: Dataset };

export default function App() {
  const [view, setView] = useState<View>({ kind: "home" });
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // A report has its own URL (?wallet=…), so it can be bookmarked or shared. ?demo opens the offline snapshot
  // (backup for presentations without network); it is not linked anywhere in the interface.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const w = q.get("wallet");
    if (w && isValidAddress(w)) analyze(w);
    else if (q.has("demo")) demo();
    const onPop = () => {
      const w2 = new URLSearchParams(window.location.search).get("wallet");
      if (w2 && isValidAddress(w2)) analyze(w2, false);
      else setView({ kind: "home" });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view.kind]);

  // The landing menu closes on Escape or on any click outside its column.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(".nav-left")) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function openSettings() {
    setMenuOpen(false);
    setShowSettings(true);
    requestAnimationFrame(() => document.querySelector(".footer")?.scrollIntoView({ behavior: "smooth", block: "end" }));
  }

  function goHome() {
    setMenuOpen(false);
    abort.current?.abort();
    if (window.location.search) window.history.pushState(null, "", window.location.pathname);
    setView({ kind: "home" });
  }

  async function analyze(wallet: string, push = true) {
    return analyzeWith(wallet, settings, push);
  }

  async function analyzeWith(wallet: string, settings: Settings, push = true) {
    if (push && new URLSearchParams(window.location.search).get("wallet") !== wallet) {
      window.history.pushState(null, "", `${window.location.pathname}?wallet=${wallet}`);
    }
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setView({ kind: "loading", progress: null });
    try {
      const data = await loadWallet(wallet, settings, (p) => setView({ kind: "loading", progress: p }), ctrl.signal);
      setView({ kind: "report", data });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      // Technical details go to the console for us; the person gets a sentence and a way out.
      console.error("Perps Coach: loading failed", e);
      setView({
        kind: "home",
        error: friendlyError(e, settings.source),
        wallet,
        retryWithApi: settings.source === "rpc" ? wallet : undefined,
      });
    }
  }

  function retryWithApi(wallet: string) {
    const s = { ...settings, source: "api" as const };
    setSettings(s);
    saveSettings(s);
    // loadWallet reads the settings it is given, so pass the new ones right away.
    void analyzeWith(wallet, s);
  }

  async function demo() {
    setView({ kind: "loading", progress: null });
    try {
      setView({ kind: "report", data: await loadDemo() });
    } catch (e) {
      console.error("Perps Coach: demo failed", e);
      setView({ kind: "home", error: "The example report could not be loaded." });
    }
  }

  const home = view.kind === "home";
  return (
    <div className={`app ${home ? "app-landing" : ""}`}>
      {home ? (
        <LandingNav
          open={menuOpen}
          onToggle={() => setMenuOpen((v) => !v)}
          onHome={goHome}
          onSettings={openSettings}
        />
      ) : (
        <header className="topbar">
          <button className="brand" onClick={goHome}>
            <Tiles /> Perps Coach
          </button>
          <span className="tag">Jupiter Perps · read-only</span>
        </header>
      )}
      {view.kind === "home" && (
        <Home key={view.wallet ?? "empty"} initialWallet={view.wallet} error={view.error} onAnalyze={analyze}
          onRetryWithApi={view.retryWithApi ? () => retryWithApi(view.retryWithApi!) : undefined} />
      )}
      {view.kind === "loading" && (
        <Loading
          progress={view.progress}
          publicRpc={settings.source === "rpc" && !settings.rpcUrl}
          onCancel={goHome}
        />
      )}
      {view.kind === "report" && <Report data={view.data} onBack={goHome} />}
      <footer className={`footer ${home ? "footer-landing" : ""}`}>
        {showSettings && (
          <DataSettings
            settings={settings}
            onSettings={(s) => {
              setSettings(s);
              saveSettings(s);
            }}
            onClose={() => setShowSettings(false)}
          />
        )}
        <div className="footer-row">
          <span className="footer-brand">
            <Tiles /> Perps Coach
          </span>
          <nav className="footer-links" aria-label="Data and verification">
            <span>
              Data: {settings.source === "rpc" ? "on-chain Jupiter Perps program events" : "public Jupiter Perps API"}
            </span>
            <button className="link" onClick={() => setShowSettings(!showSettings)} aria-expanded={showSettings}>
              {settings.source === "rpc" ? "On-chain mode on · change" : "Verify on-chain"}
            </button>
          </nav>
        </div>
        <p className="footer-note">
          Read-only: no wallet connection, no signature. Estimates come from your own trade history. Not financial advice.
        </p>
      </footer>
    </div>
  );
}

const REPO = "https://github.com/primeKn7/perps-coach";

/** Full-bleed studio navigation: MENU on the left, brand tiles in the middle, contact on the right. */
function LandingNav(props: { open: boolean; onToggle: () => void; onHome: () => void; onSettings: () => void }) {
  return (
    <header className="landing-nav">
      <div className="nav-side nav-left">
        <button
          className={`menu-pill ${props.open ? "open" : ""}`}
          onClick={props.onToggle}
          aria-expanded={props.open}
          aria-haspopup="menu"
          aria-controls="site-menu"
        >
          Menu
          <span className="menu-square" aria-hidden="true"><i /><i /></span>
        </button>
        {props.open && (
          <div className="nav-menu" id="site-menu" role="menu" aria-label="Site">
            <button role="menuitem" onClick={props.onSettings}>
              Data &amp; verification
            </button>
            <a role="menuitem" href={REPO} target="_blank" rel="noreferrer">
              GitHub <IconArrowUpRight size={13} />
            </a>
          </div>
        )}
      </div>
      <button className="tiles-btn" onClick={props.onHome} aria-label="Perps Coach home">
        <Tiles />
      </button>
      <div className="nav-side nav-right">
        <a className="nav-contact" href={REPO} target="_blank" rel="noreferrer">
          Get in touch
        </a>
      </div>
    </header>
  );
}

/** Brand mark: two small chrome tiles. */
function Tiles() {
  return (
    <span className="tiles" aria-hidden="true">
      <span className="tile">P</span>
      <span className="tile">C</span>
    </span>
  );
}

// ---------------------------------------------------------------- data source (footer)

/** Where the data comes from. Hidden in the footer: the Jupiter API is right for almost everyone. */
function DataSettings(props: { settings: Settings; onSettings: (s: Settings) => void; onClose: () => void }) {
  return (
    <div className="settings card">
        <div className="settings-head">
          <b>Verify on-chain</b>
          <button className="link" onClick={props.onClose}>
            Close
          </button>
        </div>
      <label>
        Data source
        <div className="seg">
          <button
            type="button"
            className={props.settings.source === "api" ? "on" : ""}
            onClick={() => props.onSettings({ ...props.settings, source: "api" })}
          >
            Jupiter API (fast)
          </button>
          <button
            type="button"
            className={props.settings.source === "rpc" ? "on" : ""}
            onClick={() => props.onSettings({ ...props.settings, source: "rpc" })}
          >
            On-chain (verification)
          </button>
        </div>
      </label>
      <p className="hint">
        The public Jupiter API returns the whole history in a few seconds. On-chain mode decodes the Jupiter Perps program events itself through a Solana RPC: slower, but with no trusted third party.
      </p>
      {props.settings.source === "rpc" && (
        <>
      <label>
        Solana RPC URL (optional)
        <input
          value={props.settings.rpcUrl}
          onChange={(e) => props.onSettings({ ...props.settings, rpcUrl: e.target.value.trim() })}
          placeholder="https://mainnet.helius-rpc.com/?api-key=…"
          spellCheck={false}
        />
      </label>
      <p className="hint">
        On-chain mode needs your own RPC URL: the public Solana endpoint refuses requests from websites. A free Helius,
        QuickNode or Triton key works. It stays in your browser.
      </p>
      <label>
        Transactions to read (most recent)
        <select
          value={props.settings.maxTransactions}
          onChange={(e) => props.onSettings({ ...props.settings, maxTransactions: Number(e.target.value) })}
        >
          {[300, 1500, 5000, 20000].map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString("en-US")}
            </option>
          ))}
        </select>
      </label>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- errors

/** Turns a loading failure into a sentence a trader can act on. Raw details stay in the console. */
function friendlyError(e: unknown, source: Settings["source"]): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (source === "rpc") {
    if (/\b403\b|forbidden/i.test(msg))
      return "The public Solana RPC refused the request: it blocks calls coming from websites. Use the Jupiter API, or add your own RPC URL in “Verify on-chain” below.";
    if (/\b429\b|rate/i.test(msg))
      return "The Solana RPC is rate-limiting us. Wait a minute, or add your own RPC URL in “Verify on-chain” below.";
    return "We could not read this wallet on-chain. Check your RPC URL in “Verify on-chain” below, or use the Jupiter API.";
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg))
    return "We could not reach Jupiter. Check your internet connection and try again.";
  if (/Jupiter API (4\d\d)/.test(msg)) return "Jupiter did not accept this request. Check the address and try again.";
  if (/Jupiter API (5\d\d)/.test(msg)) return "Jupiter’s API is having trouble right now. Try again in a minute, or verify on-chain below.";
  return "Something went wrong while loading this wallet. Try again in a moment.";
}

// ---------------------------------------------------------------- motion

const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Animates a number from its previous value to `target` (ease-out). Instant when the user prefers reduced motion. */
function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(() => (reducedMotion() ? target : 0));
  const from = useRef(value);
  useEffect(() => {
    if (reducedMotion()) {
      setValue(target);
      return;
    }
    const start = performance.now();
    const v0 = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const v = v0 + (target - v0) * (1 - (1 - k) ** 3);
      from.current = v;
      setValue(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function CountUsd({ value, signed = false }: { value: number; signed?: boolean }) {
  const v = useCountUp(value);
  return <>{fmtUsd(Math.round(v * 100) / 100, signed)}</>;
}

/** Fades sections in as they scroll into view. Content is always visible without JS or IntersectionObserver. */
function useReveal(dep: unknown) {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".reveal")];
    if (reducedMotion() || typeof IntersectionObserver === "undefined") {
      els.forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((en) => en.isIntersecting && (en.target.classList.add("in"), io.unobserve(en.target))),
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [dep]);
}

// ---------------------------------------------------------------- home

function Home(props: {
  error?: string;
  initialWallet?: string;
  onAnalyze: (wallet: string) => void;
  onRetryWithApi?: () => void;
}) {
  // After a failed load the address stays in the field, so the person can retry without pasting it again.
  const [wallet, setWallet] = useState(props.initialWallet ?? "");
  const [tried, setTried] = useState(false);
  const clean = wallet.trim();
  const valid = isValidAddress(clean);
  const signal: MarketSignal = valid ? "valid" : clean ? "typing" : "idle";
  // Say it is wrong only once the visitor tried, or once the text is long enough to be a finished address.
  const showError = !!clean && !valid && (tried || clean.length >= 32);
  return (
    <main className="landing">
      <section className="home">
        <div className="home-copy">
          <h1>
            Know your risk
            <span className="h1-second">before you trade.</span>
          </h1>
          <p className="lead">
            Paste your Jupiter Perps wallet. See the real PnL after fees, the habits costing you money, and your risk
            before the next trade.
          </p>
          <form
            className="hero-actions"
            onSubmit={(e) => {
              e.preventDefault();
              setTried(true);
              if (valid) props.onAnalyze(clean);
            }}
            noValidate
          >
            <div className={`wallet-pill ${valid ? "ok" : ""} ${showError ? "bad" : ""}`}>
              <input
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                placeholder="Paste a Solana wallet address"
                aria-label="Solana wallet address"
                aria-invalid={showError}
                aria-describedby="wallet-help"
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
              <button className="analyze-btn" type="submit" aria-label="Analyze wallet">
                <IconArrowRight size={17} />
              </button>
            </div>
            <a className="cta-pill" href={REPO} target="_blank" rel="noreferrer">
              Get in touch
              <span className="cta-orb"><IconArrowUpRight size={15} /></span>
            </a>
          </form>
          <p
            id="wallet-help"
            className={`hero-hint ${showError || props.error ? "bad" : ""}`}
            role="status"
            aria-live="polite"
          >
            {props.error
              ? props.error
              : showError
                ? "This doesn’t look like a Solana address. It should be 32 to 44 letters and numbers."
                : tried && !clean
                  ? "Paste a wallet address first."
                  : "Read-only analysis. No wallet connection or signature required."}
          </p>
          {props.error && props.onRetryWithApi && (
            <button type="button" className="ghost retry" onClick={props.onRetryWithApi}>
              Use the Jupiter API instead
            </button>
          )}
        </div>
        <PixelMarketStage signal={signal} />
      </section>
      <span className="edge-word" aria-hidden="true">Perps Coach</span>
    </main>
  );
}

function Loading({ progress, publicRpc, onCancel }: { progress: Progress | null; publicRpc: boolean; onCancel: () => void }) {
  const pct = progress && progress.total ? progress.done / progress.total : null;
  const label =
    !progress
      ? "Fetching your trades from Jupiter Perps"
      : progress.phase === "signatures"
        ? `Finding your positions · ${progress.done} of ${progress.total} accounts`
        : `Reading transactions · ${progress.done.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")}`;
  return (
    <main className="loading" aria-busy="true">
      <svg className="loading-mark" width="64" height="64" viewBox="0 0 32 32" aria-hidden="true">
        <path className="track" d="M3 12 L9 20 L13 15 L18 19 L23 10 L29 6" />
        <path className="draw" d="M3 12 L9 20 L13 15 L18 19 L23 10 L29 6" />
      </svg>
      <p className="loading-label" role="status" aria-live="polite">
        {label}
      </p>
      <div className={`bar ${pct == null ? "indeterminate" : ""}`}>
        <div style={pct == null ? undefined : { width: `${Math.round(pct * 100)}%` }} />
      </div>
      <p className="hint">Then we rebuild every position and price your habits. Nothing is signed, nothing leaves your browser.</p>
      {publicRpc && progress?.phase === "transactions" && progress.total > 200 && (
        <p className="hint">
          Public RPC: about {Math.ceil((progress.total - progress.done) / 60)} min left. Add your own RPC (“Verify on-chain”
          link at the bottom of the page) to go much faster. Transactions already read are cached.
        </p>
      )}
      <button className="ghost" onClick={onCancel}>
        Cancel
      </button>
    </main>
  );
}

// ---------------------------------------------------------------- report

function Report({ data, onBack }: { data: Dataset; onBack: () => void }) {
  const all = data.trades;
  const closed = useMemo(() => closedTrades(all), [all]);
  const s = useMemo(() => summarize(closed), [closed]);
  // Habits, risk and rules only use trades whose whole life is in the history (no partial ones).
  const usable = useMemo(() => analysableTrades(all), [all]);
  const b = useMemo(() => breakdowns(usable), [usable]);
  const tips = useMemo(() => insights(usable), [usable]);
  const tilt = useMemo(() => tiltReport(usable), [usable]);
  const rules = useMemo(() => bestRules(usable), [usable]);
  const lastClosed = useMemo(
    () => [...usable].sort((a, b) => (b.closeTime ?? 0) - (a.closeTime ?? 0))[0],
    [usable],
  );
  const openCount = all.length - closed.length;
  const partial = closed.filter((t) => t.partial).length;
  const short = `${data.wallet.slice(0, 4)}…${data.wallet.slice(-4)}`;

  if (!closed.length) {
    return (
      <main className="report">
        <div className="card empty">
          <h2>No Jupiter Perps trades found</h2>
          <p>
            Wallet {short} has no closed position in the transactions read
            {openCount ? ` (${openCount} position(s) still open)` : ""}.
          </p>
          <button className="primary" onClick={onBack}>
            Try another wallet
          </button>
        </div>
      </main>
    );
  }

  const v = useMemo(() => verdict(s, tilt, rules), [s, tilt, rules]);
  useReveal(data);

  return (
    <main className="report">
      <section className="report-meta">
        <p>
          <code title={data.wallet}>{short}</code> · {s.trades} closed trades · {fmtDate(s.firstTrade)} –{" "}
          {fmtDate(s.lastTrade)}
          {openCount > 0 && ` · ${openCount} open`}
          {partial > 0 && ` · ${partial} opened before the history starts`}
        </p>
        <div className="report-actions">
          <ShareButton />
          <button className="link" onClick={onBack}>
            New analysis
          </button>
        </div>
      </section>
      {data.truncated && (
        <p className="hint warn">
          Truncated history: only the most recent transactions were read. Raise the limit (“Verify on-chain” link at the
          bottom of the page) to go further back.
        </p>
      )}

      <VerdictHero v={v} />

      <AnalyticsOverview trades={closed} summary={s} />

      <MoneyStory trades={usable} tilt={tilt} />

      <section className="leak reveal">
        <TiltCard tilt={tilt} />
        <RulesCard rules={rules} total={usable.length} />
      </section>

      <Simulator trades={usable} rules={rules} lastClosed={lastClosed} />

      {data.positions.length > 0 && <OpenPositions positions={data.positions} trades={usable} />}

      <section className="annex reveal">
        <h2 className="annex-title">The numbers</h2>
        <div className="kpis">
          <Kpi label="Net PnL (after fees)" value={fmtUsd(s.netPnl, true)} tone={s.netPnl >= 0 ? "good" : "bad"}
            sub={`gross ${fmtUsd(s.grossPnl, true)}`} />
          <Kpi label="Winning trades" value={fmtPct(s.winRate)} sub={`${s.wins} / ${s.trades}`} />
          <Kpi label="Fees paid" value={fmtUsd(s.totalFees)} tone="warn"
            sub={`borrow ${fmtUsd(s.borrowFees)} · open/close ${fmtUsd(s.tradingFees)}`} />
          <Kpi label="Liquidations" value={String(s.liquidations)} tone={s.liquidations ? "bad" : "good"}
            sub={s.liquidations ? `cost ${fmtUsd(s.liquidationLoss, true)}` : "none"} />
          <Kpi label="Average leverage" value={`${s.avgLeverage.toFixed(1)}×`} sub={`volume ${fmtUsd(s.volumeUsd)}`} />
        </div>
        <div className="panel">
          <h3>Your habits</h3>
          <div className="insights insights-grid">
            {tips.map((t, i) => (
              <InsightCard key={i} insight={t} />
            ))}
          </div>
        </div>
      </section>

      <section className="annex reveal">
        <h2 className="annex-title">Where you win, where you lose</h2>
        <p className="section-lead">Average net PnL per trade. Faded rows have too few trades to conclude.</p>
        <div className="breakdowns">
          <Breakdown title="Leverage" rows={b.leverage} />
          <Breakdown title="Asset" rows={b.asset} />
          <Breakdown title="Side" rows={b.side} />
          <Breakdown title="Opening time (local time)" rows={b.hour} />
          <Breakdown title="Day" rows={b.weekday} />
          <Breakdown title="Duration" rows={b.duration} />
        </div>
      </section>

      <TradeTable trades={closed} revengeIds={tilt.revengeIds} />

      <section className="annex export-section reveal">
        <h2 className="annex-title">Export for your taxes</h2>
        <p className="muted small">
          Every closed trade as a realized gain or loss, ready to import. This is a clean record, not tax advice.
        </p>
        <div className="export-buttons">
          <button className="ghost" onClick={() => download(`koinly-${short}.csv`, koinlyCsv(closed))}>
            Koinly CSV
          </button>
          <button className="ghost" onClick={() => download(`cointracker-${short}.csv`, coinTrackerCsv(closed))}>
            CoinTracker CSV
          </button>
          <button className="ghost" onClick={() => download(`trades-${short}.csv`, rawCsv(all))}>
            Full CSV
          </button>
        </div>
      </section>
    </main>
  );
}

// ---------------------------------------------------------------- verdict

function VerdictHero({ v }: { v: Verdict }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  // Keyboard and screen-reader users land on the verdict when the report opens.
  useEffect(() => {
    h1.current?.focus({ preventScroll: true });
  }, []);
  const up = v.net >= 0;
  const result = (
    <>
      You are{" "}
      <span className={up ? "good" : "bad"}>
        {up ? "up" : "down"} <CountUsd value={Math.abs(v.net)} />
      </span>{" "}
      after fees.
    </>
  );
  const l = v.leak;
  return (
    <section className="verdict-hero">
      <p className="kicker">Your coach’s verdict · {v.trades} trades</p>
      <h1 tabIndex={-1} ref={h1}>
        {result}
        {l.kind === "revenge" && (
          <>
            {" "}
            Revenge trading cost you{" "}
            <span className="bad">
              <CountUsd value={l.amount} />
            </span>
            .
          </>
        )}
        {l.kind === "rule" && (
          <>
            {" "}
            One rule would have saved you <span className="good">{fmtUsd(l.amount)}</span>.
          </>
        )}
        {l.kind === "fees" && (
          <>
            {" "}
            Fees took <span className="bad">{fmtUsd(l.amount)}</span>.
          </>
        )}
      </h1>
      <p className="verdict-why">
        {l.kind === "revenge" &&
          `${l.trades} of your trades were opened less than ${l.windowMin} min after a loss${
            l.medianDelaySec != null ? `, ${fmtDuration(l.medianDelaySec)} later on median` : ""
          }. They did far worse than the rest of your trading.`}
        {l.kind === "rule" && `“${l.label}” — ${l.trades} of your trades broke it.`}
        {l.kind === "fees" && `Before fees you made ${fmtUsd(l.gross, true)}. Your trades are right more often than your PnL says.`}
        {l.kind === "none" && "No single habit stands out as costing you money. Keep your size in check and keep going."}
      </p>
      {v.fix && (
        <p className="verdict-fix">
          <span className="fix-label">Start here:</span>
          <b>{v.fix.label}</b>
          <span className="good">+{fmtUsd(v.fix.saved)} on your history</span>
        </p>
      )}
    </section>
  );
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  if (!new URLSearchParams(window.location.search).get("wallet")) return null;
  return (
    <button
      className="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard refused: the URL stays visible in the address bar */
        }
      }}
    >
      {copied ? <IconCheck /> : <IconLink />}
      <span aria-live="polite">{copied ? "Link copied" : "Copy report link"}</span>
    </button>
  );
}

const fmtDate = (sec: number | null) =>
  sec == null ? "—" : new Date(sec * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
const fmtDateTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString("en-US", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="kpi card">
      <span className="kpi-label">{label}</span>
      <span className={`kpi-value ${tone ?? ""}`}>{value}</span>
      {sub && <span className="kpi-sub">{sub}</span>}
    </div>
  );
}

function InsightCard({ insight }: { insight: Insight }) {
  const Icon = { bad: IconDown, warn: IconAlert, good: IconCheck, info: IconInfo }[insight.level];
  return (
    <div className={`insight ${insight.level}`}>
      <span className="insight-icon">
        <Icon size={18} />
      </span>
      <div>
        <p className="insight-title">{insight.title}</p>
        <p className="insight-detail">{insight.detail}</p>
      </div>
    </div>
  );
}

/**
 * Cumulative net PnL with the story drawn on it: revenge trades marked under the curve, liquidations as dots, and the
 * most expensive tilt episode shaded and labelled.
 */
function MoneyStory({ trades, tilt }: { trades: Trade[]; tilt: TiltReport }) {
  const pts = useMemo(() => [...trades].sort((a, b) => (a.closeTime ?? 0) - (b.closeTime ?? 0)), [trades]);
  const worst = useMemo(() => tiltEpisodes(trades, tilt.revengeIds)[0], [trades, tilt]);
  if (pts.length < 2) return null;
  let acc = 0;
  const ys = [0, ...pts.map((t) => (acc += t.netPnl))];
  const W = 1000;
  const H = 260;
  const TICKS = 18; // band under the curve for revenge ticks
  const min = Math.min(0, ...ys);
  const max = Math.max(0, ...ys);
  const span = max - min || 1;
  const x = (i: number) => (i / (ys.length - 1)) * W;
  const y = (v: number) => H - TICKS - 12 - ((v - min) / span) * (H - TICKS - 34);
  const line = ys.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const pathD = ys.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const index = new Map(pts.map((t, i) => [t.id, i + 1]));
  const liqs = pts.map((t, i) => ({ t, i: i + 1 })).filter((p) => p.t.status === "liquidated");
  const revenge = pts.map((t, i) => ({ t, i: i + 1 })).filter((p) => tilt.revengeIds.has(p.t.id));
  const last = ys[ys.length - 1];

  let band: { x0: number; x1: number; label: string } | null = null;
  if (worst && worst.net < 0 && worst.trades.length >= 2) {
    const idx = worst.trades.map((t) => index.get(t.id) ?? 0);
    const x0 = x(Math.min(...idx) - 1);
    const x1 = x(Math.max(...idx));
    const day = new Date(worst.start * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    band = { x0, x1: Math.max(x1, x0 + 6), label: `${day}: ${worst.trades.length} revenge trades, ${fmtUsd(worst.net, true)}` };
  }

  return (
    <section className="story reveal">
      <div className="story-head">
        <h2>Where the money went</h2>
        <p className={last >= 0 ? "good" : "bad"}>
          {fmtUsd(last, true)} <span className="muted">over {pts.length} trades</span>
        </p>
      </div>
      <div className="story-chart">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Cumulative net PnL with revenge trades marked">
          {band && <rect x={band.x0} y={0} width={band.x1 - band.x0} height={H - TICKS} className="episode" />}
          <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="zero" />
          <polygon points={`0,${y(0)} ${line} ${W},${y(0)}`} className={last >= 0 ? "area good" : "area bad"} />
          <path d={pathD} pathLength={1000} fill="none" className={last >= 0 ? "curve good" : "curve bad"} />
          {revenge.map(({ t, i }) => (
            <line
              key={t.id}
              x1={x(i)}
              x2={x(i)}
              y1={H - TICKS + 3}
              y2={H - 3}
              className="revenge-tick"
              style={{ animationDelay: `${(i / Math.max(1, pts.length)) * 2.4}s` }}
            >
              <title>Revenge trade {t.asset} {t.leverage.toFixed(1)}×: {fmtUsd(t.netPnl, true)}</title>
            </line>
          ))}
          {liqs.map(({ t, i }) => (
            <Fragment key={t.id}>
              <circle
                key={`${t.id}-ripple`}
                cx={x(i)}
                cy={y(ys[i])}
                r="4"
                className="liq-ripple"
                style={{ animationDelay: `${(i / Math.max(1, pts.length)) * 2.4}s` }}
                aria-hidden="true"
              />
              <circle
                key={t.id}
                cx={x(i)}
                cy={y(ys[i])}
                r="4"
                className="liq-dot"
                style={{ animationDelay: `${(i / Math.max(1, pts.length)) * 2.4}s` }}
              >
                <title>Liquidation {t.asset} {t.leverage.toFixed(1)}×: {fmtUsd(t.netPnl, true)}</title>
              </circle>
            </Fragment>
          ))}
          <circle
            cx={x(ys.length - 1)}
            cy={y(last)}
            r="5"
            className="end-dot"
            fill={last >= 0 ? "#34d399" : "#ff6b6b"}
            aria-hidden="true"
          />
        </svg>
        {band && (
          <span className="episode-label"
            style={band.x0 / W < 0.55 ? { left: `${(band.x0 / W) * 100}%` } : { right: `${100 - (band.x1 / W) * 100}%` }}>
            Worst tilt: {band.label}
          </span>
        )}
      </div>
      <div className="story-axis">
        <span>{fmtDate(pts[0].closeTime)}</span>
        <span>{fmtDate(pts[pts.length - 1].closeTime)}</span>
      </div>
      <div className="legend">
        <span>
          <i className="key key-revenge" /> trade opened within {tilt.windowMin} min of a loss
        </span>
        <span>
          <i className="key key-liq" /> liquidation
        </span>
        {band && (
          <span>
            <i className="key key-episode" /> most expensive tilt session
          </span>
        )}
      </div>
    </section>
  );
}

function Breakdown({ title, rows }: { title: string; rows: GroupRow[] }) {
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.avgNet)), 1e-9);
  const solid = rows.filter((r) => r.n >= MIN_SAMPLE);
  const best = solid.length >= 2 ? solid.reduce((a, b) => (b.avgNet > a.avgNet ? b : a)) : null;
  const worst = solid.length >= 2 ? solid.reduce((a, b) => (b.avgNet < a.avgNet ? b : a)) : null;
  return (
    <div className="breakdown">
      <h4>{title}</h4>
      {best && worst && best.key !== worst.key && (
        <p className="breakdown-take">
          {best.avgNet > 0 ? "Best" : "Least bad"} <b className={best.avgNet > 0 ? "good" : "bad"}>{best.key}</b> · worst{" "}
          <b className="bad">{worst.key}</b>
        </p>
      )}
      <ul className="bk-rows">
        {rows.map((r) => (
          <li key={r.key} className={r.n < MIN_SAMPLE ? "thin" : ""}
            title={`${r.n} trades · ${fmtPct(r.winRate)} winners · ${r.liquidations} liquidated`}>
            <span className="bk">
              {r.key}
              {r === best && best !== worst && best.avgNet > 0 && <span className="tag good">best</span>}
              {r === worst && best !== worst && <span className="tag bad">worst</span>}
            </span>
            <span className="split" aria-hidden="true">
              <span className="neg">{r.avgNet < 0 && <i style={{ width: `${(-r.avgNet / maxAbs) * 100}%` }} />}</span>
              <span className="pos">{r.avgNet > 0 && <i style={{ width: `${(r.avgNet / maxAbs) * 100}%` }} />}</span>
            </span>
            <span className={`num ${r.avgNet >= 0 ? "good" : "bad"}`}>{fmtUsd(r.avgNet, true)}</span>
            <span className="num bk-n">{r.n < MIN_SAMPLE ? "few trades" : `${r.n} trades`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Method notes stay one click away instead of filling the page with grey text. */
function HowComputed({ children }: { children: ReactNode }) {
  return (
    <details className="how-computed">
      <summary>
        <IconInfo size={14} /> How is this computed?
      </summary>
      <div>{children}</div>
    </details>
  );
}

// ---------------------------------------------------------------- tilt & rules

function TiltCard({ tilt }: { tilt: TiltReport }) {
  const { revenge: r, normal: n } = tilt;
  if (r.n === 0) {
    return (
      <div className="panel tilt">
        <h3>Revenge trading</h3>
        <p className="muted">
          No trade opened within {tilt.windowMin} min of a loss. You know how to take a break: that's rare.
        </p>
      </div>
    );
  }
  const worse = r.avgNet < n.avgNet;
  return (
    <div className="panel tilt">
      <h3>Revenge trading</h3>
      {worse ? (
        <p className="tilt-headline">
          After a loss, you trade again within <b>{fmtDuration(tilt.medianDelaySec)}</b> (median). These{" "}
          <b>{r.n} revenge trades</b> cost you <b className="bad">{fmtUsd(-tilt.excessLoss)}</b> more than if you had
          traded them like the rest.
        </p>
      ) : (
        <p className="tilt-headline">
          Your {r.n} trades opened right after a loss do no worse than the others: no visible tilt.
        </p>
      )}
      <div className="tilt-compare">
        <TiltColumn title="After a loss" g={r} tone={worse ? "bad" : undefined} />
        <TiltColumn title="Your other trades" g={n} />
      </div>
      {tilt.afterLiquidation.n >= 3 && (
        <p className="sentence">
          Right after a <b>liquidation</b>: {tilt.afterLiquidation.n} trades, {fmtPct(tilt.afterLiquidation.winRate)}{" "}
          winners, {fmtUsd(tilt.afterLiquidation.avgNet, true)} on average.
        </p>
      )}
      {tilt.leverageRatio != null && tilt.leverageRatio > 1.15 && (
        <p className="sentence">
          And you size up: {tilt.leverageRatio.toFixed(1)}× the leverage of the losing trade (median).
        </p>
      )}
      <HowComputed>
        A revenge trade is any trade opened less than {tilt.windowMin} min after a losing trade closed, on any asset.
        The cost compares them with your other trades: what they lost beyond your usual average. Statistical strength:{" "}
        <b>{tilt.strength}</b>
        {tilt.strength !== "strong" && " (the trend is there, but amounts vary a lot from one trade to the next)"}.
      </HowComputed>
    </div>
  );
}

function TiltColumn({ title, g, tone }: { title: string; g: TiltReport["normal"]; tone?: "bad" }) {
  return (
    <div className={`tilt-col ${tone ?? ""}`}>
      <span className="kpi-label">{title}</span>
      <span className={`kpi-value ${g.avgNet >= 0 ? "good" : "bad"}`}>{fmtUsd(g.avgNet, true)}</span>
      <span className="kpi-sub">
        net / trade · {g.n} trades · {fmtPct(g.winRate)} winners · {g.avgLeverage.toFixed(0)}× avg
      </span>
    </div>
  );
}

function RulesCard({ rules, total }: { rules: RuleResult[]; total: number }) {
  return (
    <div className="panel rules">
      <h3>Your golden rules</h3>
      <p className="panel-lead">What each rule would have saved you, on your own {total} trades.</p>
      {rules.length === 0 ? (
        <p className="muted">No simple rule would have clearly improved your result. Good sign.</p>
      ) : (
        <ol className="rule-list">
          {rules.map((r) => (
            <li key={r.label}>
              <b>{r.label}</b>
              <span className="good">+{fmtUsd(r.saved)}</span>
              <span className="rule-meta">
                {r.broken} trades · still +{fmtUsd(r.recentSaved)} on recent ones
              </span>
            </li>
          ))}
        </ol>
      )}
      <HowComputed>
        We replay your history without the trades that break the rule and add up what they lost. A rule is kept only if
        it also saves money on your most recent 30% of trades, so it is not just fitting the past. This assumes the
        skipped trades did not change the others: treat it as an estimate.
      </HowComputed>
    </div>
  );
}

// ---------------------------------------------------------------- open positions

function OpenPositions({ positions, trades }: { positions: OpenPosition[]; trades: Trade[] }) {
  return (
    <section className="card">
      <h3>Your open positions right now</h3>
      <div className="positions">
        {positions.map((p) => {
          const r = estimateRisk(trades, { leverage: p.leverage, asset: p.asset, side: p.side });
          const liq = r.liquidation;
          const level = liq.smoothed >= 0.25 || p.distanceToLiquidation < 0.03 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";
          return (
            <div key={p.key} className={`position ${level}`}>
              <div className="position-head">
                <b>
                  {p.side === "long" ? "Long" : "Short"} {p.asset} {p.leverage.toFixed(1)}×
                  <span className={`risk-pill ${level}`}>
                    {level === "bad" ? "High risk" : level === "warn" ? "Watch it" : "Calm"}
                  </span>
                </b>
                <span className={p.pnlAfterFees >= 0 ? "good" : "bad"}>{fmtUsd(p.pnlAfterFees, true)} after fees</span>
              </div>
              <p className="muted small">
                Size {fmtUsd(p.sizeUsd)} · collateral {fmtUsd(p.collateralUsd)} · entry {fmtPrice(p.entryPrice)} · mark
                price {fmtPrice(p.markPrice)}
              </p>
              <p>
                Liquidation at <b>{fmtPrice(p.liquidationPrice)}</b>: a{" "}
                <b className={p.distanceToLiquidation < 0.03 ? "bad" : ""}>{fmtPct1(p.distanceToLiquidation)}</b> move
                against you away.
              </p>
              <p className="sentence">
                {liq.n === 0
                  ? `You never closed a trade around ${p.leverage.toFixed(0)}×: no history to judge from.`
                  : `On your ${liq.n} similar trades (${r.filters.join(", ")}), you were liquidated ${liq.k} time(s). Estimated risk ≈ ${fmtPct(liq.smoothed)}.`}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const fmtPct1 = (x: number) => `${(x * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;

// ---------------------------------------------------------------- simulator

/** Radio group drawn as a segmented control: arrow keys move the choice, like native radios. */
function Segmented<T extends string>(props: {
  labelledBy: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  const i = props.options.findIndex((o) => o.value === props.value);
  return (
    <div className="seg" role="radiogroup" aria-labelledby={props.labelledBy}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = props.options[(i + step + props.options.length) % props.options.length];
        props.onChange(next.value);
        (e.currentTarget.querySelector(`[data-v="${next.value}"]`) as HTMLElement | null)?.focus();
      }}>
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" data-v={o.value} aria-checked={o.value === props.value}
          tabIndex={o.value === props.value ? 0 : -1} className={o.value === props.value ? "on" : ""}
          onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function CountPct({ value }: { value: number }) {
  const v = useCountUp(value, 450);
  return <>{fmtPct(v)}</>;
}

const LOG_MIN = Math.log(1.1);
const LOG_MAX = Math.log(100);

function Simulator({ trades, rules, lastClosed }: { trades: Trade[]; rules: RuleResult[]; lastClosed?: Trade }) {
  const assets = TRADABLE.filter((a) => trades.some((t) => t.asset === a));
  const [asset, setAsset] = useState<string>(assets[0] ?? "SOL");
  const [side, setSide] = useState<"long" | "short">("long");
  const [lev, setLev] = useState(() => Math.max(2, Math.round(median(trades.map((t) => t.leverage)))));
  const r = useMemo(() => estimateRisk(trades, { leverage: lev, asset, side }), [trades, lev, asset, side]);
  const liq = r.liquidation;
  const level = liq.smoothed >= 0.25 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";
  const overallLiq = trades.length ? trades.filter((t) => t.status === "liquidated").length / trades.length : 0;
  // "Now" for the hour and revenge rules. On an old history the last close is old: the revenge rule simply won't fire.
  const now = Math.floor(Date.now() / 1000);
  const broken = violations(rules, {
    leverage: lev,
    asset,
    time: now,
    lastClose: lastClosed?.closeTime != null ? { time: lastClosed.closeTime, netPnl: lastClosed.netPnl } : undefined,
  });

  return (
    <section className="card simulator">
      <h3>Before your next trade</h3>
      {broken.length > 0 && (
        <div className="rule-alert" role="alert">
          <IconAlert className="rule-alert-icon" size={20} />
          <div>
            <p className="rule-alert-title">
              {broken.length === 1 ? "This trade breaks one of your rules" : `This trade breaks ${broken.length} of your rules`}
            </p>
            {broken.map((r) => (
              <p key={r.label} className="rule-alert-line">
                <span className="rule-chip">{r.label}</span>
                <span>
                  Following it saved <b className="good">{fmtUsd(r.saved)}</b> on your history
                </span>
              </p>
            ))}
          </div>
        </div>
      )}
      <div className="sim-grid">
        <div className="sim-inputs">
          <div className="field-group">
            <span id="sim-asset">Asset</span>
            <Segmented labelledBy="sim-asset" value={asset} onChange={setAsset}
              options={TRADABLE.map((a) => ({ value: a, label: a }))} />
          </div>
          <div className="field-group">
            <span id="sim-side">Side</span>
            <Segmented labelledBy="sim-side" value={side} onChange={setSide}
              options={[{ value: "long", label: "Long" }, { value: "short", label: "Short" }]} />
          </div>
          <div className="field-group">
            <label htmlFor="sim-lev">
              Leverage <b className="lev">{lev}×</b>
            </label>
            {/* Log scale: 2× → 5× matters as much as 20× → 50×, and the ticks sit where their value is. */}
            <input id="sim-lev" type="range" min={LOG_MIN} max={LOG_MAX} step={0.001} value={Math.log(lev)}
              aria-valuetext={`${lev}× leverage`}
              onChange={(e) => setLev(Math.round(Math.exp(Number(e.target.value)) * 10) / 10)} />
            <div className="ticks">
              {[2, 5, 10, 20, 50, 100].map((v) => (
                <button key={v} type="button" className="link"
                  style={{ left: `${((Math.log(v) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 100}%` }} onClick={() => setLev(v)}>
                  {v}×
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="sim-out">
          {r.liquidation.n === 0 ? (
            <div className="verdict">
              <p className="big muted">?</p>
              <p>
                You never traded around {lev}× ({r.range[0].toFixed(1)}×–{r.range[1].toFixed(1)}×). No personal history to
                estimate this risk: you are entering unknown territory.
              </p>
              <p className="muted small">
                For reference, a move of about {fmtPct(r.adverseMoveToLiquidation)} against you wipes out your collateral
                at this leverage (before fees).
              </p>
            </div>
          ) : (
            <div className="verdict">
              <p className="muted small">Estimated liquidation probability, from your history</p>
              <p className={`big ${level}`}>
                ≈ <CountPct value={liq.smoothed} />
              </p>
              <RiskGauge value={liq.smoothed} low={liq.low} high={liq.high} overall={overallLiq} />
              <p className="sentence">
                On your <b>{liq.n}</b> similar trades ({r.filters.join(", ")}), you were liquidated{" "}
                <b>{liq.k} time(s)</b>
                {liq.raw != null && ` (${fmtPct(liq.raw)})`}. 95% confidence interval:{" "}
                {fmtPct(liq.low)} – {fmtPct(liq.high)}. These trades usually lasted{" "}
                {fmtDuration(r.medianDurationSec)}.
              </p>
              <div className="sim-stats">
                <span>
                  <b>{fmtPct(r.win.raw ?? 0)}</b> winners
                </span>
                <span>
                  <b className={(r.avgNet ?? 0) >= 0 ? "good" : "bad"}>{fmtUsd(r.avgNet ?? 0, true)}</b> net / trade
                </span>
                <span>
                  <b>{fmtUsd(r.avgFees ?? 0)}</b> fees / trade
                </span>
                <span>
                  <b>{fmtDuration(r.medianDurationSec)}</b> median duration
                </span>
              </div>
              <p className="sim-note">
                At {lev}×, a move of about <b>{fmtPct(r.adverseMoveToLiquidation)}</b> against you wipes out your
                collateral. Reliability: <b>{r.confidence}</b>.
              </p>
              <HowComputed>
                We take your closed trades at a similar leverage ({r.filters.join(", ")}) and count how many ended in a
                liquidation. With few trades, the estimate is pulled towards your overall liquidation rate so it does
                not overreact. The move to liquidation ignores fees, so the real one is a bit smaller.
              </HowComputed>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Liquidation risk on a 0–50 % scale: estimate, 95 % interval, and the trader's overall rate for comparison. */
function RiskGauge({ value, low, high, overall }: { value: number; low: number; high: number; overall: number }) {
  const MAX = 0.5;
  const pos = (v: number) => `${(Math.min(v, MAX) / MAX) * 100}%`;
  return (
    <div className="gauge" aria-hidden="true">
      <div className="gauge-track">
        <div className="gauge-zone ok" style={{ width: pos(0.1) }} />
        <div className="gauge-zone mid" style={{ left: pos(0.1), width: `calc(${pos(0.25)} - ${pos(0.1)})` }} />
        <div className="gauge-zone hot" style={{ left: pos(0.25), right: 0 }} />
        <div className="gauge-ci" style={{ left: pos(low), width: `calc(${pos(high)} - ${pos(low)})` }} />
        <div className="gauge-overall" style={{ left: pos(overall) }} title="Your overall liquidation rate" />
        <div className="gauge-needle" style={{ left: pos(value) }} />
      </div>
      <div className="gauge-scale">
        {[0, 0.1, 0.25, 0.5].map((v) => (
          <span key={v} style={{ left: pos(v) }}>
            {v === 0.5 ? "50%+" : fmtPct(v)}
          </span>
        ))}
      </div>
      <p className="gauge-note">
        <i className="key key-overall" /> your overall rate: {fmtPct(overall)} · shaded: 95% interval
      </p>
    </div>
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 5;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

// ---------------------------------------------------------------- trades

type TradeFilter = "all" | "losses" | "wins" | "liquidated" | "revenge";

function TradeTable({ trades, revengeIds }: { trades: Trade[]; revengeIds: Set<string> }) {
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState<TradeFilter>("all");
  const shown = trades.filter((t) =>
    filter === "all"
      ? true
      : filter === "wins"
        ? t.netPnl > 0
        : filter === "losses"
          ? t.netPnl <= 0
          : filter === "liquidated"
            ? t.status === "liquidated"
            : revengeIds.has(t.id),
  );
  const rows = all ? shown : shown.slice(0, 25);
  const count = (f: TradeFilter) =>
    f === "all" ? trades.length : f === "wins" ? trades.filter((t) => t.netPnl > 0).length
      : f === "losses" ? trades.filter((t) => t.netPnl <= 0).length
        : f === "liquidated" ? trades.filter((t) => t.status === "liquidated").length
          : trades.filter((t) => revengeIds.has(t.id)).length;
  const filters: { value: TradeFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "losses", label: "Losses" },
    { value: "wins", label: "Wins" },
    { value: "liquidated", label: "Liquidated" },
    { value: "revenge", label: "After a loss" },
  ];
  return (
    <section className="annex reveal">
      <h2 className="annex-title">Every trade</h2>
      <div className="chips" role="group" aria-label="Filter trades">
        {filters.map((f) => (
          <button key={f.value} type="button" className={`chip ${filter === f.value ? "on" : ""}`}
            aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
            {f.label} <span>{count(f.value)}</span>
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="trades">
          <thead>
            <tr>
              <th>Opened</th>
              <th>Asset</th>
              <th>Side</th>
              <th className="num">Leverage</th>
              <th className="num">Size</th>
              <th className="num">Entry → exit</th>
              <th className="num">Duration</th>
              <th className="num">Gross PnL</th>
              <th className="num">Fees</th>
              <th className="num">Net PnL</th>
              <th>
                <span className="sr-only">Tags and transaction</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>{fmtDateTime(t.openTime)}</td>
                <td>{t.asset}</td>
                <td className={t.side === "long" ? "good" : "bad"}>{t.side === "long" ? "Long" : "Short"}</td>
                <td className="num">{t.leverage.toFixed(1)}×</td>
                <td className="num">{fmtUsd(t.maxSizeUsd)}</td>
                <td className="num">
                  {fmtPrice(t.entryPrice)} → {t.exitPrice == null ? "—" : fmtPrice(t.exitPrice)}
                </td>
                <td className="num">{fmtDuration(t.durationSec)}</td>
                <td className="num">{fmtUsd(t.grossPnl, true)}</td>
                <td className="num muted" title={`open/close ${fmtUsd(t.tradingFees)} · borrow ${fmtUsd(t.borrowFees)} · liquidation ${fmtUsd(t.liquidationFees)}`}>
                  {fmtUsd(t.totalFees)}
                </td>
                <td className={`num ${t.netPnl >= 0 ? "good" : "bad"}`}>{fmtUsd(t.netPnl, true)}</td>
                <td>
                  {revengeIds.has(t.id) && <span className="pill brand">after a loss</span>}
                  {t.status === "liquidated" && <span className="pill bad">liquidated</span>}
                  <a className="tx" href={`https://solscan.io/tx/${t.signatures[t.signatures.length - 1]}`} target="_blank" rel="noreferrer" title="View transaction">
                    <IconExternal size={14} />
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="section-lead">No trade in this filter.</p>}
      {shown.length > 25 && (
        <button className="ghost show-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${shown.length} trades`}
        </button>
      )}
    </section>
  );
}

const fmtPrice = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: p < 10 ? 4 : 2 });
