import { useEffect, useMemo, useRef, useState } from "react";
import type { Progress } from "./core/fetchHistory";
import { isValidAddress, TRADABLE } from "./core/jupiter";
import { analysableTrades, closedTrades, type Trade } from "./core/trades";
import { tiltReport, type TiltReport } from "./core/tilt";
import { bestRules, violations, type RuleResult } from "./core/rules";
import { verdict, type Verdict } from "./core/verdict";
import { IconAlert, IconCheck, IconDown, IconExternal, IconInfo, IconLink } from "./icons";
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

type View = { kind: "home"; error?: string } | { kind: "loading"; progress: Progress | null } | { kind: "report"; data: Dataset };

export default function App() {
  const [view, setView] = useState<View>({ kind: "home" });
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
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

  function goHome() {
    abort.current?.abort();
    if (window.location.search) window.history.pushState(null, "", window.location.pathname);
    setView({ kind: "home" });
  }

  async function analyze(wallet: string, push = true) {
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
      const hint =
        settings.source === "rpc"
          ? "Try your own RPC (“Verify on-chain” link at the bottom of the page)."
          : "The Jupiter API is not responding: try again, or switch to on-chain mode (“Verify on-chain” link at the bottom of the page).";
      setView({ kind: "home", error: `Could not load the history: ${(e as Error).message}. ${hint}` });
    }
  }

  async function demo() {
    setView({ kind: "loading", progress: null });
    try {
      setView({ kind: "report", data: await loadDemo() });
    } catch (e) {
      setView({ kind: "home", error: (e as Error).message });
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={goHome}>
          <Logo /> Perps Coach
        </button>
        <span className="tag">Jupiter Perps · read-only</span>
      </header>
      {view.kind === "home" && (
        <Home error={view.error} onAnalyze={analyze} />
      )}
      {view.kind === "loading" && (
        <Loading
          progress={view.progress}
          publicRpc={settings.source === "rpc" && !settings.rpcUrl}
          onCancel={goHome}
        />
      )}
      {view.kind === "report" && <Report data={view.data} onBack={goHome} />}
      <footer className="footer">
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
        <p>
          Read-only analytics: no wallet connection, no signature. Estimates come from your own history and are not
          financial advice. Data:{" "}
          {settings.source === "rpc" ? "on-chain events of the Jupiter Perps program" : "public Jupiter Perps API"}.
          Every trade links to its transaction on Solscan.{" "}
          <button className="link" onClick={() => setShowSettings(!showSettings)}>
            {settings.source === "rpc" ? "On-chain mode on · change" : "Verify on-chain"}
          </button>
        </p>
      </footer>
    </div>
  );
}

/** Perps Coach mark: a drawdown caught and turned back up, the coach's job in one stroke. */
function Logo() {
  return (
    <svg className="logo" width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="pc-g" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#16131f" />
      <path d="M6 9 L13 20 L17 16 L26 7" fill="none" stroke="url(#pc-g)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="26" cy="7" r="2.6" fill="#14F195" />
    </svg>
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
        The public Solana RPC is very slow (~1 transaction/s). A free Helius, QuickNode or Triton key makes the analysis 10 to 50× faster. It stays in your browser.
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

// ---------------------------------------------------------------- home

function Home(props: { error?: string; onAnalyze: (wallet: string) => void }) {
  const [wallet, setWallet] = useState("");
  const valid = isValidAddress(wallet);
  return (
    <main className="home">
      <h1>
        Your Jupiter Perps history,
        <br />
        <em>without the lies.</em>
      </h1>
      <p className="lead">
        Paste your wallet address. Perps Coach rebuilds every position you opened, closed or got liquidated on, computes
        your real PnL after every fee, detects when you trade <b>right after a loss</b>, and gives you personal rules,
        priced in dollars on your own history.
      </p>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) props.onAnalyze(wallet.trim());
        }}
      >
        <input
          value={wallet}
          onChange={(e) => setWallet(e.target.value)}
          placeholder="Solana wallet address"
          spellCheck={false}
          autoFocus
        />
        <button className="primary" disabled={!valid}>
          Analyze
        </button>
      </form>
      {wallet && !valid && <p className="hint bad">Adresse Solana invalide.</p>}
      {props.error && <p className="hint bad">{props.error}</p>}
      <div className="how">
        <div>
          <b>Your real result</b>
          <span>Open and close fees, hourly borrow fees, liquidations: everything is deducted, and every trade can be checked on Solscan.</span>
        </div>
        <div>
          <b>Your tilt, priced</b>
          <span>Trades opened right after a loss, compared with the others: what revenge trading cost you.</span>
        </div>
        <div>
          <b>Your golden rules</b>
          <span>“Never above 20×”: what each rule would have made you, checked on your recent trades.</span>
        </div>
        <div>
          <b>Before you click</b>
          <span>Your liquidation risk from your similar trades, and a warning when a trade breaks your rules.</span>
        </div>
      </div>
    </main>
  );
}

function Loading({ progress, publicRpc, onCancel }: { progress: Progress | null; publicRpc: boolean; onCancel: () => void }) {
  const pct = progress && progress.total ? progress.done / progress.total : 0;
  const label =
    !progress
      ? "Reading your Jupiter Perps history…"
      : progress.phase === "signatures"
        ? `Finding your positions (${progress.done}/${progress.total} accounts)…`
        : `Reading transactions: ${progress.done} / ${progress.total}`;
  return (
    <main className="loading">
      <div className="spinner" />
      <p>{label}</p>
      <div className="bar">
        <div style={{ width: `${Math.round(pct * 100)}%` }} />
      </div>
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

      <section className="leak">
        <TiltCard tilt={tilt} />
        <RulesCard rules={rules} total={usable.length} />
      </section>

      <Simulator trades={usable} rules={rules} lastClosed={lastClosed} />

      {data.positions.length > 0 && <OpenPositions positions={data.positions} trades={usable} />}

      <section className="annex">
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
        <div className="grid2">
          <div className="panel">
            <h3>Your habits</h3>
            <div className="insights">
              {tips.map((t, i) => (
                <InsightCard key={i} insight={t} />
              ))}
            </div>
          </div>
          <div className="panel">
            <h3>Cumulative net PnL</h3>
            <Equity trades={closed} />
          </div>
        </div>
      </section>

      <section className="annex">
        <h2 className="annex-title">Where you win, where you lose</h2>
        <p className="muted small">
          Average net PnL per trade. Groups with fewer than {MIN_SAMPLE} trades are greyed out: too little data to
          conclude.
        </p>
        <div className="breakdowns">
          <Breakdown title="Leverage" rows={b.leverage} />
          <Breakdown title="Asset" rows={b.asset} />
          <Breakdown title="Side" rows={b.side} />
          <Breakdown title="Opening time (local time)" rows={b.hour} />
          <Breakdown title="Day" rows={b.weekday} />
          <Breakdown title="Duration" rows={b.duration} />
        </div>
      </section>

      <TradeTable trades={closed} />

      <section className="annex exports">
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
  const up = v.net >= 0;
  const result = (
    <>
      You are <span className={up ? "good" : "bad"}>{up ? "up" : "down"} {fmtUsd(Math.abs(v.net))}</span> after fees.
    </>
  );
  const l = v.leak;
  return (
    <section className="verdict-hero">
      <p className="kicker">Your coach’s verdict · {v.trades} trades</p>
      <h1>
        {result}
        {l.kind === "revenge" && (
          <>
            {" "}
            Revenge trading cost you <span className="bad">{fmtUsd(l.amount)}</span>.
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
          <span className="fix-label">Start here</span>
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
      {copied ? "Link copied" : "Copy report link"}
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
        <Icon />
      </span>
      <div>
        <b>{insight.title}</b>
        <p>{insight.detail}</p>
      </div>
    </div>
  );
}

function Equity({ trades }: { trades: Trade[] }) {
  const pts = [...trades].sort((a, b) => (a.closeTime ?? 0) - (b.closeTime ?? 0));
  let acc = 0;
  const ys = [0, ...pts.map((t) => (acc += t.netPnl))];
  const W = 600;
  const H = 220;
  const min = Math.min(0, ...ys);
  const max = Math.max(0, ...ys);
  const span = max - min || 1;
  const x = (i: number) => (i / Math.max(ys.length - 1, 1)) * W;
  const y = (v: number) => H - ((v - min) / span) * (H - 20) - 10;
  const line = ys.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const liqs = pts.map((t, i) => ({ t, i: i + 1 })).filter((p) => p.t.status === "liquidated");
  const last = ys[ys.length - 1];
  return (
    <div className="equity">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Cumulative net PnL">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="zero" />
        <polygon points={`0,${y(0)} ${line} ${W},${y(0)}`} className={last >= 0 ? "area good" : "area bad"} />
        <polyline points={line} className={last >= 0 ? "curve good" : "curve bad"} />
        {liqs.map(({ t, i }) => (
          <circle key={t.id} cx={x(i)} cy={y(ys[i])} r="4" className="liq-dot">
            <title>Liquidation {t.asset} {t.leverage.toFixed(1)}×: {fmtUsd(t.netPnl, true)}</title>
          </circle>
        ))}
      </svg>
      <div className="legend">
        <span>{fmtUsd(last, true)} over {pts.length} trades</span>
        {liqs.length > 0 && (
          <span>
            <i className="dot" /> liquidation
          </span>
        )}
      </div>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: GroupRow[] }) {
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.avgNet)), 1e-9);
  return (
    <div className="breakdown">
      <h4>{title}</h4>
      <table>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.n < MIN_SAMPLE ? "thin" : ""}>
              <td className="bk">{r.key}</td>
              <td className="bar-cell">
                <div className="split">
                  <div className="neg">{r.avgNet < 0 && <div style={{ width: `${(-r.avgNet / maxAbs) * 100}%` }} />}</div>
                  <div className="pos">{r.avgNet > 0 && <div style={{ width: `${(r.avgNet / maxAbs) * 100}%` }} />}</div>
                </div>
              </td>
              <td className={`num ${r.avgNet >= 0 ? "good" : "bad"}`}>{fmtUsd(r.avgNet, true)}</td>
              <td className="num muted" title="trades · winners · liquidated">
                {r.n} · {fmtPct(r.winRate)}
                {r.liquidations > 0 && <span className="bad"> · {r.liquidations} liq.</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
      <p className="muted small">
        Trades opened less than {tilt.windowMin} min after a losing trade closed, compared with all your other
        trades.
      </p>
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
      <p className="muted small">
        Statistical strength: <b>{tilt.strength}</b>
        {tilt.strength !== "strong" && " — the trend is there, but amounts vary a lot from one trade to the next"}.
      </p>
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
      <p className="muted small">
        The rules that would have made you the most money, computed on your {total} trades. Each one is also checked
        on your most recent 30% of trades, to keep only the ones that still hold.
      </p>
      {rules.length === 0 ? (
        <p className="muted">No simple rule would have clearly improved your result. Good sign.</p>
      ) : (
        <ol className="rule-list">
          {rules.map((r) => (
            <li key={r.label}>
              <b>{r.label}</b>
              <span className="good">+{fmtUsd(r.saved)}</span>
              <span className="muted small">
                {r.broken} trades affected · +{fmtUsd(r.recentSaved)} of it on your recent trades
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small">
        Estimate: we remove the trades that break the rule, assuming they did not influence the others. The simulator
        below warns you when your next trade breaks one.
      </p>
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

function Simulator({ trades, rules, lastClosed }: { trades: Trade[]; rules: RuleResult[]; lastClosed?: Trade }) {
  const assets = TRADABLE.filter((a) => trades.some((t) => t.asset === a));
  const [asset, setAsset] = useState<string>(assets[0] ?? "SOL");
  const [side, setSide] = useState<"long" | "short">("long");
  const [lev, setLev] = useState(() => Math.max(2, Math.round(median(trades.map((t) => t.leverage)))));
  const r = useMemo(() => estimateRisk(trades, { leverage: lev, asset, side }), [trades, lev, asset, side]);
  const liq = r.liquidation;
  const level = liq.smoothed >= 0.25 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";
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
        <div className="rule-alert">
          {broken.map((r) => (
            <p key={r.label}>
              <IconAlert className="rule-alert-icon" />
              <b>This trade breaks your rule “{r.label}”.</b> On your history, following it would have saved you{" "}
              <b>{fmtUsd(r.saved)}</b> ({r.broken} trades).
            </p>
          ))}
        </div>
      )}
      <div className="sim-grid">
        <div className="sim-inputs">
          <label>
            Asset
            <div className="seg">
              {TRADABLE.map((a) => (
                <button key={a} className={a === asset ? "on" : ""} onClick={() => setAsset(a)}>
                  {a}
                </button>
              ))}
            </div>
          </label>
          <label>
            Side
            <div className="seg">
              <button className={side === "long" ? "on" : ""} onClick={() => setSide("long")}>
                Long
              </button>
              <button className={side === "short" ? "on" : ""} onClick={() => setSide("short")}>
                Short
              </button>
            </div>
          </label>
          <label>
            Leverage <b className="lev">{lev}×</b>
            <input type="range" min={1.1} max={100} step={0.1} value={lev}
              onChange={(e) => setLev(Math.round(Number(e.target.value) * 10) / 10)} />
            <div className="ticks">
              {[2, 5, 10, 20, 50, 100].map((v) => (
                <button key={v} className="link" onClick={() => setLev(v)}>
                  {v}×
                </button>
              ))}
            </div>
          </label>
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
              <p className={`big ${level}`}>≈ {fmtPct(liq.smoothed)}</p>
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
              <p className="muted small">
                Reliability: <b>{r.confidence}</b> ({liq.n} trades). The estimate is pulled towards your overall
                liquidation rate so small samples don't overreact. At {lev}×, a move of about{" "}
                {fmtPct(r.adverseMoveToLiquidation)} against you wipes out your collateral (before fees).
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 5;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

// ---------------------------------------------------------------- trades

function TradeTable({ trades }: { trades: Trade[] }) {
  const [all, setAll] = useState(false);
  const rows = all ? trades : trades.slice(0, 25);
  return (
    <section className="card">
      <h3>History ({trades.length} trades)</h3>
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
              <th></th>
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
      {trades.length > 25 && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${trades.length} trades`}
        </button>
      )}
    </section>
  );
}

const fmtPrice = (p: number) => p.toLocaleString("en-US", { maximumFractionDigits: p < 10 ? 4 : 2 });
