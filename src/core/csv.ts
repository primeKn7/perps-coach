// Tax-tool exports: one row per closed trade, realized PnL in USDC, fees in the fee column.
// Formats follow the Koinly "universal" and CoinTracker CSV templates. Not tax advice.
import type { Trade } from "./trades";

const pad = (n: number) => String(n).padStart(2, "0");
const utc = (sec: number) => new Date(sec * 1000);
const num = (x: number) => (Math.round(x * 1e6) / 1e6).toString();

function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

const describe = (t: Trade) =>
  `Jupiter Perps ${t.side} ${t.asset} x${t.leverage.toFixed(1)}${t.status === "liquidated" ? " (liquidated)" : ""}`;

const exportable = (trades: Trade[]) =>
  trades.filter((t) => t.status !== "open" && t.closeTime).sort((a, b) => a.closeTime! - b.closeTime!);

/** Koinly universal format: YYYY-MM-DD HH:mm:ss UTC. */
export function koinlyCsv(trades: Trade[]): string {
  const rows: (string | number)[][] = [
    ["Date", "Sent Amount", "Sent Currency", "Received Amount", "Received Currency", "Fee Amount", "Fee Currency",
      "Net Worth Amount", "Net Worth Currency", "Label", "Description", "TxHash"],
  ];
  for (const t of exportable(trades)) {
    const d = utc(t.closeTime!);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
    const gain = t.grossPnl >= 0;
    rows.push([
      date,
      gain ? "" : num(-t.grossPnl),
      gain ? "" : "USDC",
      gain ? num(t.grossPnl) : "",
      gain ? "USDC" : "",
      num(t.totalFees),
      "USDC",
      num(Math.abs(t.grossPnl)),
      "USD",
      "realized gain",
      describe(t),
      t.signatures[t.signatures.length - 1],
    ]);
  }
  return toCsv(rows);
}

/** CoinTracker format: MM/DD/YYYY HH:MM:SS (UTC). */
export function coinTrackerCsv(trades: Trade[]): string {
  const rows: (string | number)[][] = [
    ["Date", "Received Quantity", "Received Currency", "Sent Quantity", "Sent Currency", "Fee Amount", "Fee Currency", "Tag"],
  ];
  for (const t of exportable(trades)) {
    const d = utc(t.closeTime!);
    const date = `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    const gain = t.grossPnl >= 0;
    rows.push([
      date,
      gain ? num(t.grossPnl) : "",
      gain ? "USDC" : "",
      gain ? "" : num(-t.grossPnl),
      gain ? "" : "USDC",
      num(t.totalFees),
      "USDC",
      "",
    ]);
  }
  return toCsv(rows);
}

/** Full history, every field, for spreadsheets. */
export function rawCsv(trades: Trade[]): string {
  const rows: (string | number)[][] = [
    ["open_time_utc", "close_time_utc", "asset", "side", "status", "leverage", "entry_price", "exit_price", "max_size_usd",
      "collateral_usd", "gross_pnl_usd", "trading_fees_usd", "borrow_fees_usd", "liquidation_fees_usd", "net_pnl_usd",
      "partial_history", "position", "last_tx"],
  ];
  for (const t of [...trades].sort((a, b) => a.openTime - b.openTime)) {
    rows.push([
      utc(t.openTime).toISOString(),
      t.closeTime ? utc(t.closeTime).toISOString() : "",
      t.asset,
      t.side,
      t.status,
      num(t.leverage),
      num(t.entryPrice),
      t.exitPrice == null ? "" : num(t.exitPrice),
      num(t.maxSizeUsd),
      num(t.collateralUsd),
      num(t.grossPnl),
      num(t.tradingFees),
      num(t.borrowFees),
      num(t.liquidationFees),
      num(t.netPnl),
      t.partial ? "yes" : "no",
      t.positionKey,
      t.signatures[t.signatures.length - 1],
    ]);
  }
  return toCsv(rows);
}
