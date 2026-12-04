import { useMemo, useRef, useState } from "react";
import type { Progress } from "./core/fetchHistory";
import { isValidAddress, TRADABLE } from "./core/jupiter";
import { closedTrades, type Trade } from "./core/trades";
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
  const abort = useRef<AbortController | null>(null);

  async function analyze(wallet: string) {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setView({ kind: "loading", progress: null });
    try {
      const data = await loadWallet(wallet, settings, (p) => setView({ kind: "loading", progress: p }), ctrl.signal);
      setView({ kind: "report", data });
    } catch (e) {
      if (ctrl.signal.aborted) return setView({ kind: "home" });
      const hint =
        settings.source === "rpc"
          ? "Essaie avec ton propre RPC (réglages)."
          : "L'API Jupiter ne répond pas : réessaie, ou passe en mode on-chain (réglages).";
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
        <button className="brand" onClick={() => setView({ kind: "home" })}>
          <span className="logo">◢</span> Perps Coach
        </button>
        <span className="tag">Jupiter Perps · lecture seule</span>
      </header>
      {view.kind === "home" && (
        <Home
          error={view.error}
          settings={settings}
          onSettings={(s) => {
            setSettings(s);
            saveSettings(s);
          }}
          onAnalyze={analyze}
          onDemo={demo}
        />
      )}
      {view.kind === "loading" && (
        <Loading
          progress={view.progress}
          publicRpc={settings.source === "rpc" && !settings.rpcUrl}
          onCancel={() => {
            abort.current?.abort();
            setView({ kind: "home" });
          }}
        />
      )}
      {view.kind === "report" && <Report data={view.data} onBack={() => setView({ kind: "home" })} />}
      <footer className="footer">
        Outil d'analyse en lecture seule : aucune connexion de wallet, aucune signature. Les estimations viennent de ton
        propre historique et ne sont pas des conseils financiers. Données : API publique Jupiter Perps, ou événements
        on-chain du programme Jupiter Perps en mode vérification. Chaque trade renvoie vers sa transaction sur Solscan.
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- home

function Home(props: {
  error?: string;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onAnalyze: (wallet: string) => void;
  onDemo: () => void;
}) {
  const [wallet, setWallet] = useState("");
  const [open, setOpen] = useState(false);
  const valid = isValidAddress(wallet);
  return (
    <main className="home">
      <h1>
        Ton historique Jupiter Perps,
        <br />
        <em>sans te mentir.</em>
      </h1>
      <p className="lead">
        Colle une adresse de wallet. On reconstruit chaque position ouverte, fermée ou liquidée, avec le vrai PnL net
        après tous les frais, on repère tes mauvaises habitudes, et on estime ton risque <b>personnel</b> avant ton
        prochain trade.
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
      <div className="home-actions">
        <button className="ghost" onClick={props.onDemo}>
          Voir un exemple →
        </button>
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? "Masquer les réglages" : "Réglages"}
        </button>
      </div>
      {open && (
        <div className="settings card">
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
      )}
      <div className="how">
        <div>
          <b>1. Reconstruction</b>
          <span>Chaque ouverture, réduction, fermeture et liquidation, avec le lien vers sa transaction on-chain.</span>
        </div>
        <div>
          <b>2. Vrais frais</b>
          <span>Ouverture/fermeture, intérêts d'emprunt horaires, frais de liquidation : tout est déduit.</span>
        </div>
        <div>
          <b>3. Ton risque</b>
          <span>« Sur tes trades à ce levier, tu as été liquidé X fois sur N. » Ton historique, pas une moyenne.</span>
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
          RPC public : environ {Math.ceil((progress.total - progress.done) / 60)} min restantes. Ajoute ton propre RPC dans
          les réglages pour aller beaucoup plus vite. Les transactions déjà lues sont gardées en cache.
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
  const b = useMemo(() => breakdowns(closed), [closed]);
  const tips = useMemo(() => insights(closed), [closed]);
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
            {data.source === "demo" && <span className="pill">exemple</span>}
          </h2>
          <p className="muted">
            {s.trades} trades clôturés du {fmtDate(s.firstTrade)} au {fmtDate(s.lastTrade)}
            {openCount > 0 && ` · ${openCount} position(s) ouverte(s) ignorée(s)`}
            {partial > 0 && ` · ${partial} trade(s) dont l'ouverture précède l'historique lu`}
          </p>
          {data.truncated && (
            <p className="hint warn">
              Historique tronqué : seules les transactions les plus récentes ont été lues. Augmente la limite dans les
              réglages pour remonter plus loin.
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

      {data.positions.length > 0 && <OpenPositions positions={data.positions} trades={closed} />}

      <Simulator trades={closed} />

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

function Simulator({ trades }: { trades: Trade[] }) {
  const assets = TRADABLE.filter((a) => trades.some((t) => t.asset === a));
  const [asset, setAsset] = useState<string>(assets[0] ?? "SOL");
  const [side, setSide] = useState<"long" | "short">("long");
  const [lev, setLev] = useState(() => Math.max(2, Math.round(median(trades.map((t) => t.leverage)))));
  const r = useMemo(() => estimateRisk(trades, { leverage: lev, asset, side }), [trades, lev, asset, side]);
  const liq = r.liquidation;
  const level = liq.smoothed >= 0.25 ? "bad" : liq.smoothed >= 0.1 ? "warn" : "good";

  return (
    <section className="card simulator">
      <h3>Avant ton prochain trade</h3>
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
