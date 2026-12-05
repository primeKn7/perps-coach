import { useEffect, useMemo, useRef, useState } from "react";
import type { Progress } from "./core/fetchHistory";
import { isValidAddress, TRADABLE } from "./core/jupiter";
import { analysableTrades, closedTrades, type Trade } from "./core/trades";
import { tiltReport, type TiltReport } from "./core/tilt";
import { bestRules, violations, type RuleResult } from "./core/rules";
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
          ? "Essaie avec ton propre RPC (lien « Vérifier on-chain » en bas de page)."
          : "L'API Jupiter ne répond pas : réessaie, ou passe en mode on-chain (lien « Vérifier on-chain » en bas de page).";
      setView({ kind: "home", error: `Échec de la récupération : ${(e as Error).message}. ${hint}` });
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
          <span className="logo">◢</span> Perps Coach
        </button>
        <span className="tag">Jupiter Perps · lecture seule</span>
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
          Outil d'analyse en lecture seule : aucune connexion de wallet, aucune signature. Les estimations viennent de ton
          propre historique et ne sont pas des conseils financiers. Données :{" "}
          {settings.source === "rpc" ? "événements on-chain du programme Jupiter Perps" : "API publique Jupiter Perps"}.
          Chaque trade renvoie vers sa transaction sur Solscan.{" "}
          <button className="link" onClick={() => setShowSettings(!showSettings)}>
            {settings.source === "rpc" ? "Mode on-chain actif · modifier" : "Vérifier on-chain"}
          </button>
        </p>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- data source (footer)

/** Where the data comes from. Hidden in the footer: the Jupiter API is right for almost everyone. */
function DataSettings(props: { settings: Settings; onSettings: (s: Settings) => void; onClose: () => void }) {
  return (
    <div className="settings card">
        <div className="settings-head">
          <b>Vérifier on-chain</b>
          <button className="link" onClick={props.onClose}>
            Fermer
          </button>
        </div>
      <label>
        Source des données
        <div className="seg">
          <button
            type="button"
            className={props.settings.source === "api" ? "on" : ""}
            onClick={() => props.onSettings({ ...props.settings, source: "api" })}
          >
            API Jupiter (rapide)
          </button>
          <button
            type="button"
            className={props.settings.source === "rpc" ? "on" : ""}
            onClick={() => props.onSettings({ ...props.settings, source: "rpc" })}
          >
            On-chain (vérification)
          </button>
        </div>
      </label>
      <p className="hint">
        L'API publique de Jupiter renvoie tout l'historique en quelques secondes. Le mode on-chain décode nous-mêmes
        les événements du programme Jupiter Perps via un RPC Solana : plus lent, mais sans tiers de confiance.
      </p>
      {props.settings.source === "rpc" && (
        <>
      <label>
        URL RPC Solana (optionnel)
        <input
          value={props.settings.rpcUrl}
          onChange={(e) => props.onSettings({ ...props.settings, rpcUrl: e.target.value.trim() })}
          placeholder="https://mainnet.helius-rpc.com/?api-key=…"
          spellCheck={false}
        />
      </label>
      <p className="hint">
        Le RPC public de Solana est très lent (~1 transaction/s). Une clé gratuite Helius, QuickNode ou Triton rend
        l'analyse 10 à 50× plus rapide. Elle reste dans ton navigateur.
      </p>
      <label>
        Transactions analysées (les plus récentes)
        <select
          value={props.settings.maxTransactions}
          onChange={(e) => props.onSettings({ ...props.settings, maxTransactions: Number(e.target.value) })}
        >
          {[300, 1500, 5000, 20000].map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString("fr-FR")}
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
        Ton historique Jupiter Perps,
        <br />
        <em>sans te mentir.</em>
      </h1>
      <p className="lead">
        Colle ton adresse de wallet. Perps Coach reconstruit chaque position ouverte, fermée ou liquidée, calcule ton vrai
        PnL après tous les frais, détecte quand tu trades <b>sous le coup d'une perte</b>, et te donne des règles
        personnelles, chiffrées en dollars sur ton propre historique.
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
          placeholder="Adresse de wallet Solana"
          spellCheck={false}
          autoFocus
        />
        <button className="primary" disabled={!valid}>
          Analyser
        </button>
      </form>
      {wallet && !valid && <p className="hint bad">Adresse Solana invalide.</p>}
      {props.error && <p className="hint bad">{props.error}</p>}
      <div className="how">
        <div>
          <b>Ton vrai résultat</b>
          <span>Frais d'ouverture, intérêts d'emprunt horaires, liquidations : tout est déduit, chaque trade est vérifiable sur Solscan.</span>
        </div>
        <div>
          <b>Ton tilt, chiffré</b>
          <span>Les trades ouverts juste après une perte, comparés aux autres : combien la revanche t'a coûté.</span>
        </div>
        <div>
          <b>Tes règles d'or</b>
          <span>« Jamais au-dessus de ×20 » : ce que chaque règle t'aurait rapporté, vérifié sur tes trades récents.</span>
        </div>
        <div>
          <b>Avant de cliquer</b>
          <span>Ton risque de liquidation d'après tes trades similaires, et une alerte si le trade enfreint tes règles.</span>
        </div>
      </div>
    </main>
  );
}

function Loading({ progress, publicRpc, onCancel }: { progress: Progress | null; publicRpc: boolean; onCancel: () => void }) {
  const pct = progress && progress.total ? progress.done / progress.total : 0;
  const label =
    !progress
      ? "Lecture de ton historique Jupiter Perps…"
      : progress.phase === "signatures"
        ? `Recherche de tes positions (${progress.done}/${progress.total} comptes)…`
        : `Lecture des transactions : ${progress.done} / ${progress.total}`;
  return (
    <main className="loading">
      <div className="spinner" />
      <p>{label}</p>
      <div className="bar">
        <div style={{ width: `${Math.round(pct * 100)}%` }} />
      </div>
      {publicRpc && progress?.phase === "transactions" && progress.total > 200 && (
        <p className="hint">
          RPC public : environ {Math.ceil((progress.total - progress.done) / 60)} min restantes. Ajoute ton propre RPC (lien
          « Vérifier on-chain » en bas de page) pour aller beaucoup plus vite. Les transactions déjà lues sont gardées en cache.
        </p>
      )}
      <button className="ghost" onClick={onCancel}>
        Annuler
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
          <h2>Aucun trade Jupiter Perps trouvé</h2>
          <p>
            Le wallet {short} n'a pas de position clôturée dans les transactions analysées
            {openCount ? ` (${openCount} position(s) encore ouverte(s))` : ""}.
          </p>
          <button className="primary" onClick={onBack}>
            Essayer un autre wallet
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="report">
      <section className="report-head">
        <div>
          <h2>
            Wallet <code title={data.wallet}>{short}</code>
          </h2>
          <p className="muted">
            {s.trades} trades clôturés du {fmtDate(s.firstTrade)} au {fmtDate(s.lastTrade)}
            {openCount > 0 && ` · ${openCount} position(s) ouverte(s) ignorée(s)`}
            {partial > 0 && ` · ${partial} trade(s) dont l'ouverture précède l'historique lu`}
          </p>
          {data.truncated && (
            <p className="hint warn">
              Historique tronqué : seules les transactions les plus récentes ont été lues. Augmente la limite (lien
              « Vérifier on-chain » en bas de page) pour remonter plus loin.
            </p>
          )}
        </div>
        <div className="exports">
          <button className="ghost" onClick={() => download(`koinly-${short}.csv`, koinlyCsv(closed))}>
            Export Koinly
          </button>
          <button className="ghost" onClick={() => download(`cointracker-${short}.csv`, coinTrackerCsv(closed))}>
            Export CoinTracker
          </button>
          <button className="ghost" onClick={() => download(`trades-${short}.csv`, rawCsv(all))}>
            CSV complet
          </button>
          <ShareButton />
          <button className="link" onClick={onBack}>
            Nouvelle analyse
          </button>
        </div>
      </section>

      <section className="kpis">
        <Kpi label="PnL net (après frais)" value={fmtUsd(s.netPnl, true)} tone={s.netPnl >= 0 ? "good" : "bad"}
          sub={`brut ${fmtUsd(s.grossPnl, true)}`} />
        <Kpi label="Trades gagnants" value={fmtPct(s.winRate)} sub={`${s.wins} / ${s.trades}`} />
        <Kpi label="Frais payés" value={fmtUsd(s.totalFees)} tone="warn"
          sub={`borrow ${fmtUsd(s.borrowFees)} · ouv./ferm. ${fmtUsd(s.tradingFees)}`} />
        <Kpi label="Liquidations" value={String(s.liquidations)} tone={s.liquidations ? "bad" : "good"}
          sub={s.liquidations ? `coût ${fmtUsd(s.liquidationLoss, true)}` : "aucune"} />
        <Kpi label="Levier moyen" value={`×${s.avgLeverage.toFixed(1)}`} sub={`volume ${fmtUsd(s.volumeUsd)}`} />
      </section>

      <section className="grid2">
        <div className="card">
          <h3>Tes habitudes</h3>
          <div className="insights">
            {tips.map((t, i) => (
              <InsightCard key={i} insight={t} />
            ))}
          </div>
        </div>
        <div className="card">
          <h3>PnL net cumulé</h3>
          <Equity trades={closed} />
        </div>
      </section>

      <section className="grid2">
        <TiltCard tilt={tilt} />
        <RulesCard rules={rules} total={usable.length} />
      </section>

      {data.positions.length > 0 && <OpenPositions positions={data.positions} trades={usable} />}

      <Simulator trades={usable} rules={rules} lastClosed={lastClosed} />

      <section className="card">
        <h3>Où tu gagnes, où tu perds</h3>
        <p className="muted small">
          PnL net moyen par trade. Les groupes de moins de {MIN_SAMPLE} trades sont grisés : trop peu de données pour
          conclure.
        </p>
        <div className="breakdowns">
          <Breakdown title="Levier" rows={b.leverage} />
          <Breakdown title="Actif" rows={b.asset} />
          <Breakdown title="Sens" rows={b.side} />
          <Breakdown title="Heure d'ouverture (heure locale)" rows={b.hour} />
          <Breakdown title="Jour" rows={b.weekday} />
          <Breakdown title="Durée" rows={b.duration} />
        </div>
      </section>

      <TradeTable trades={closed} />
    </main>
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
      {copied ? "Lien copié ✓" : "Copier le lien du rapport"}
    </button>
  );
}

const fmtDate = (sec: number | null) =>
  sec == null ? "—" : new Date(sec * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const fmtDateTime = (sec: number) =>
  new Date(sec * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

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
  const icon = { bad: "▲", warn: "●", good: "✓", info: "i" }[insight.level];
  return (
    <div className={`insight ${insight.level}`}>
      <span className="insight-icon">{icon}</span>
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
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="PnL net cumulé">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="zero" />
        <polygon points={`0,${y(0)} ${line} ${W},${y(0)}`} className={last >= 0 ? "area good" : "area bad"} />
        <polyline points={line} className={last >= 0 ? "curve good" : "curve bad"} />
        {liqs.map(({ t, i }) => (
          <circle key={t.id} cx={x(i)} cy={y(ys[i])} r="4" className="liq-dot">
            <title>Liquidation {t.asset} ×{t.leverage.toFixed(1)} : {fmtUsd(t.netPnl, true)}</title>
          </circle>
        ))}
      </svg>
      <div className="legend">
        <span>{fmtUsd(last, true)} sur {pts.length} trades</span>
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
              <td className="num muted" title="trades · gagnants · liquidés">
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
      <div className="card tilt">
        <h3>Trading de revanche</h3>
        <p className="muted">
          Aucun trade ouvert dans les {tilt.windowMin} min qui suivent une perte. Tu sais faire une pause : c'est rare.
        </p>
      </div>
    );
  }
  const worse = r.avgNet < n.avgNet;
  return (
    <div className="card tilt">
      <h3>Trading de revanche</h3>
      <p className="muted small">
        Trades ouverts moins de {tilt.windowMin} min après la clôture d'un trade perdant, comparés à tous tes autres
        trades.
      </p>
      {worse ? (
        <p className="tilt-headline">
          Après une perte, tu retrades en <b>{fmtDuration(tilt.medianDelaySec)}</b> (médiane). Ces{" "}
          <b>{r.n} trades de revanche</b> t'ont coûté <b className="bad">{fmtUsd(-tilt.excessLoss)}</b> de plus que si
          tu les avais tradés comme d'habitude.
        </p>
      ) : (
        <p className="tilt-headline">
          Tes {r.n} trades ouverts juste après une perte ne font pas pire que les autres : pas de tilt visible.
        </p>
      )}
      <div className="tilt-compare">
        <TiltColumn title="Après une perte" g={r} tone={worse ? "bad" : undefined} />
        <TiltColumn title="Tes autres trades" g={n} />
      </div>
      {tilt.afterLiquidation.n >= 3 && (
        <p className="sentence">
          Juste après une <b>liquidation</b> : {tilt.afterLiquidation.n} trades, {fmtPct(tilt.afterLiquidation.winRate)}{" "}
          gagnants, {fmtUsd(tilt.afterLiquidation.avgNet, true)} en moyenne.
        </p>
      )}
      {tilt.leverageRatio != null && tilt.leverageRatio > 1.15 && (
        <p className="sentence">
          Et tu montes ton levier : ×{tilt.leverageRatio.toFixed(1).replace(".", ",")} par rapport au trade perdant
          (médiane).
        </p>
      )}
      <p className="muted small">
        Solidité statistique : <b>{tilt.strength}</b>
        {tilt.strength !== "nette" && " — la tendance existe mais les montants varient beaucoup d'un trade à l'autre"}.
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
        net / trade · {g.n} trades · {fmtPct(g.winRate)} gagnants · ×{g.avgLeverage.toFixed(0)} moyen
      </span>
    </div>
  );
}

function RulesCard({ rules, total }: { rules: RuleResult[]; total: number }) {
  return (
    <div className="card rules">
      <h3>Tes règles d'or</h3>
      <p className="muted small">
        Les règles qui t'auraient fait gagner le plus, calculées sur tes {total} trades. Chacune est aussi vérifiée sur
        tes 30 % de trades les plus récents, pour ne garder que celles qui tiennent encore.
      </p>
      {rules.length === 0 ? (
        <p className="muted">Aucune règle simple n'aurait clairement amélioré ton résultat. Bon signe.</p>
      ) : (
        <ol className="rule-list">
          {rules.map((r) => (
            <li key={r.label}>
              <b>{r.label}</b>
              <span className="good">+{fmtUsd(r.saved)}</span>
              <span className="muted small">
                {r.broken} trades concernés · dont +{fmtUsd(r.recentSaved)} sur tes trades récents
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="muted small">
        Estimation : on retire les trades qui enfreignent la règle, en supposant qu'ils n'ont pas influencé les autres.
        Le simulateur ci-dessous te prévient si ton prochain trade en enfreint une.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- open positions

function OpenPositions({ positions, trades }: { positions: OpenPosition[]; trades: Trade[] }) {
  return (
    <section className="card">
      <h3>Tes positions ouvertes maintenant</h3>
      <div className="positions">
        {positions.map((p) => {
          const r = estimateRisk(trades, { leverage: p.leverage, asset: p.asset, side: p.side });
          const liq = r.liquidation;
          const level = liq.smoothed >= 0.25 || p.distanceToLiquidation < 0.03 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";
          return (
            <div key={p.key} className={`position ${level}`}>
              <div className="position-head">
                <b>
                  {p.side === "long" ? "Long" : "Short"} {p.asset} ×{p.leverage.toFixed(1)}
                </b>
                <span className={p.pnlAfterFees >= 0 ? "good" : "bad"}>{fmtUsd(p.pnlAfterFees, true)} après frais</span>
              </div>
              <p className="muted small">
                Taille {fmtUsd(p.sizeUsd)} · marge {fmtUsd(p.collateralUsd)} · entrée {fmtPrice(p.entryPrice)} · prix
                actuel {fmtPrice(p.markPrice)}
              </p>
              <p>
                Liquidation à <b>{fmtPrice(p.liquidationPrice)}</b> : encore{" "}
                <b className={p.distanceToLiquidation < 0.03 ? "bad" : ""}>{fmtPct1(p.distanceToLiquidation)}</b> de
                mouvement contre toi.
              </p>
              <p className="sentence">
                {liq.n === 0
                  ? `Tu n'as jamais clôturé de trade autour de ×${p.leverage.toFixed(0)} : aucun historique pour juger.`
                  : `Sur tes ${liq.n} trades similaires (${r.filters.join(", ")}), tu as été liquidé ${liq.k} fois. Risque estimé ≈ ${fmtPct(liq.smoothed)}.`}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const fmtPct1 = (x: number) => `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

// ---------------------------------------------------------------- simulator

function Simulator({ trades, rules, lastClosed }: { trades: Trade[]; rules: RuleResult[]; lastClosed?: Trade }) {
  const assets = TRADABLE.filter((a) => trades.some((t) => t.asset === a));
  const [asset, setAsset] = useState<string>(assets[0] ?? "SOL");
  const [side, setSide] = useState<"long" | "short">("long");
  const [lev, setLev] = useState(() => Math.max(2, Math.round(median(trades.map((t) => t.leverage)))));
  const r = useMemo(() => estimateRisk(trades, { leverage: lev, asset, side }), [trades, lev, asset, side]);
  const liq = r.liquidation;
  const level = liq.smoothed >= 0.25 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";
  // "Now" for the hour and revenge rules. For the demo, the last close is old: the revenge rule simply won't fire.
  const now = Math.floor(Date.now() / 1000);
  const broken = violations(rules, {
    leverage: lev,
    asset,
    time: now,
    lastClose: lastClosed?.closeTime != null ? { time: lastClosed.closeTime, netPnl: lastClosed.netPnl } : undefined,
  });

  return (
    <section className="card simulator">
      <h3>Avant ton prochain trade</h3>
      {broken.length > 0 && (
        <div className="rule-alert">
          {broken.map((r) => (
            <p key={r.label}>
              <b>⚠ Ce trade enfreint ta règle « {r.label} ».</b> Sur ton historique, la respecter t'aurait épargné{" "}
              <b>{fmtUsd(r.saved)}</b> ({r.broken} trades).
            </p>
          ))}
        </div>
      )}
      <div className="sim-grid">
        <div className="sim-inputs">
          <label>
            Actif
            <div className="seg">
              {TRADABLE.map((a) => (
                <button key={a} className={a === asset ? "on" : ""} onClick={() => setAsset(a)}>
                  {a}
                </button>
              ))}
            </div>
          </label>
          <label>
            Sens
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
            Levier <b className="lev">×{lev}</b>
            <input type="range" min={1.1} max={100} step={0.1} value={lev}
              onChange={(e) => setLev(Math.round(Number(e.target.value) * 10) / 10)} />
            <div className="ticks">
              {[2, 5, 10, 20, 50, 100].map((v) => (
                <button key={v} className="link" onClick={() => setLev(v)}>
                  ×{v}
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
                Tu n'as jamais tradé autour de ×{lev} (×{r.range[0].toFixed(1)}–×{r.range[1].toFixed(1)}). Pas d'historique
                personnel pour estimer ce risque : tu entres en terrain inconnu.
              </p>
              <p className="muted small">
                Pour info, un mouvement d'environ {fmtPct(r.adverseMoveToLiquidation)} contre toi efface ta marge à ce
                levier (hors frais).
              </p>
            </div>
          ) : (
            <div className="verdict">
              <p className="muted small">Probabilité estimée de liquidation, d'après ton historique</p>
              <p className={`big ${level}`}>≈ {fmtPct(liq.smoothed)}</p>
              <p className="sentence">
                Sur tes <b>{liq.n}</b> trades similaires ({r.filters.join(", ")}), tu as été liquidé{" "}
                <b>{liq.k} fois</b>
                {liq.raw != null && ` (${fmtPct(liq.raw)})`}. Intervalle de confiance à 95 % :{" "}
                {fmtPct(liq.low)} – {fmtPct(liq.high)}. Ces trades duraient en général{" "}
                {fmtDuration(r.medianDurationSec)}.
              </p>
              <div className="sim-stats">
                <span>
                  <b>{fmtPct(r.win.raw ?? 0)}</b> gagnants
                </span>
                <span>
                  <b className={(r.avgNet ?? 0) >= 0 ? "good" : "bad"}>{fmtUsd(r.avgNet ?? 0, true)}</b> net / trade
                </span>
                <span>
                  <b>{fmtUsd(r.avgFees ?? 0)}</b> frais / trade
                </span>
                <span>
                  <b>{fmtDuration(r.medianDurationSec)}</b> durée médiane
                </span>
              </div>
              <p className="muted small">
                Fiabilité : <b>{r.confidence}</b> ({liq.n} trades). Estimation lissée vers ton taux global de liquidation
                pour ne pas sur-réagir aux petits échantillons. À ×{lev}, un mouvement d'environ{" "}
                {fmtPct(r.adverseMoveToLiquidation)} contre toi efface ta marge (hors frais).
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
      <h3>Historique ({trades.length} trades)</h3>
      <div className="table-wrap">
        <table className="trades">
          <thead>
            <tr>
              <th>Ouverture</th>
              <th>Actif</th>
              <th>Sens</th>
              <th className="num">Levier</th>
              <th className="num">Taille</th>
              <th className="num">Entrée → sortie</th>
              <th className="num">Durée</th>
              <th className="num">PnL brut</th>
              <th className="num">Frais</th>
              <th className="num">PnL net</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>{fmtDateTime(t.openTime)}</td>
                <td>{t.asset}</td>
                <td className={t.side === "long" ? "good" : "bad"}>{t.side === "long" ? "Long" : "Short"}</td>
                <td className="num">×{t.leverage.toFixed(1)}</td>
                <td className="num">{fmtUsd(t.maxSizeUsd)}</td>
                <td className="num">
                  {fmtPrice(t.entryPrice)} → {t.exitPrice == null ? "—" : fmtPrice(t.exitPrice)}
                </td>
                <td className="num">{fmtDuration(t.durationSec)}</td>
                <td className="num">{fmtUsd(t.grossPnl, true)}</td>
                <td className="num muted" title={`ouv./ferm. ${fmtUsd(t.tradingFees)} · borrow ${fmtUsd(t.borrowFees)} · liquidation ${fmtUsd(t.liquidationFees)}`}>
                  {fmtUsd(t.totalFees)}
                </td>
                <td className={`num ${t.netPnl >= 0 ? "good" : "bad"}`}>{fmtUsd(t.netPnl, true)}</td>
                <td>
                  {t.status === "liquidated" && <span className="pill bad">liquidé</span>}
                  <a className="tx" href={`https://solscan.io/tx/${t.signatures[t.signatures.length - 1]}`} target="_blank" rel="noreferrer" title="Voir la transaction">
                    ↗
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {trades.length > 25 && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Afficher moins" : `Afficher les ${trades.length} trades`}
        </button>
      )}
    </section>
  );
}

const fmtPrice = (p: number) => p.toLocaleString("fr-FR", { maximumFractionDigits: p < 10 ? 4 : 2 });
