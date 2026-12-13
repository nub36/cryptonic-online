import { mkdir, writeFile } from "node:fs/promises";

const API_BASE = "https://cryptonic.online";
const OUTPUT_DIR = "reports";
const WIN_STATUSES = new Set(["tp1_hit", "tp2_hit", "tp3_hit", "closed_tp"]);
const LOSS_STATUSES = new Set(["sl_hit", "closed_sl"]);
const ACTIVE_STATUSES = new Set(["active", "breakeven_protected", "tp1_hit"]);
const STRATEGIES = [
  "smc_sniper",
  "bollinger_breakout",
  "liquidation_reversal",
  "min_max_liquidity_ob"
];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (character !== "\r") {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function toCsv(headers, rows) {
  return [
    headers.map(csvCell).join(","),
    ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(","))
  ].join("\n");
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function classifyOutcome(status) {
  if (WIN_STATUSES.has(status)) return "WIN";
  if (LOSS_STATUSES.has(status)) return "LOSS";
  return "UNRESOLVED";
}

function resultPrice(signal) {
  if (signal.status === "tp1_hit") return numberValue(signal.tp1_price);
  if (signal.status === "tp2_hit") return numberValue(signal.tp2_price);
  if (signal.status === "tp3_hit") return numberValue(signal.tp3_price);
  if (signal.status === "closed_tp") {
    const tpHit = numberValue(signal.tp_hit);
    return tpHit >= 3
      ? numberValue(signal.tp3_price)
      : tpHit === 2
        ? numberValue(signal.tp2_price)
        : numberValue(signal.tp1_price);
  }
  if (LOSS_STATUSES.has(signal.status)) return numberValue(signal.sl_price);
  return "";
}

function directionalPercent(entry, target, direction) {
  if (!Number.isFinite(entry) || !Number.isFinite(target) || entry === 0) return "";
  return direction === "dump"
    ? ((entry - target) / entry) * 100
    : ((target - entry) / entry) * 100;
}

function terminalPnlPercent(signal) {
  if (WIN_STATUSES.has(signal.status)) {
    return directionalPercent(
      numberValue(signal.entry_price),
      numberValue(signal.tp1_price),
      signal.direction
    );
  }
  if (LOSS_STATUSES.has(signal.status)) {
    return directionalPercent(
      numberValue(signal.entry_price),
      numberValue(signal.sl_price),
      signal.direction
    );
  }
  return 0;
}

function rewardRisk(signal) {
  const entry = numberValue(signal.entry_price);
  const stop = numberValue(signal.sl_price);
  const target = numberValue(signal.tp2_price);
  const risk = Math.abs(entry - stop);
  if (risk === 0) return 0;
  return signal.direction === "dump"
    ? (entry - target) / risk
    : (target - entry) / risk;
}

function average(values) {
  return values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}

function summarize(signals) {
  const wins = signals.filter((signal) => WIN_STATUSES.has(signal.status));
  const losses = signals.filter((signal) => LOSS_STATUSES.has(signal.status));
  const decided = wins.length + losses.length;
  const pnlValues = signals.map(terminalPnlPercent);
  const grossProfit = pnlValues.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const grossLoss = pnlValues.filter((value) => value < 0).reduce((sum, value) => sum - value, 0);
  const statusCounts = {};
  for (const signal of signals) {
    statusCounts[signal.status] = (statusCounts[signal.status] ?? 0) + 1;
  }

  return {
    total: signals.length,
    wins: wins.length,
    losses: losses.length,
    unresolved: signals.length - decided,
    activeLike: signals.filter((signal) => ACTIVE_STATUSES.has(signal.status)).length,
    winRate: decided > 0 ? (wins.length / decided) * 100 : 0,
    pnlPercent: pnlValues.reduce((sum, value) => sum + value, 0),
    averageRR: average(signals.map(rewardRisk)),
    averageMaePercent: average(wins.map((signal) => numberValue(signal.mae_percent))),
    averageMfePercent: average(signals.map((signal) => numberValue(signal.mfe_percent))),
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    statusCounts
  };
}

function formatNumber(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : "∞";
}

function formatPercent(value) {
  return `${value >= 0 ? "+" : ""}${formatNumber(value)}%`;
}

function strategyLabel(strategy) {
  return {
    smc_sniper: "🎯 Smart Money (Снайпер)",
    bollinger_breakout: "🚀 Пробой Волатильности",
    liquidation_reversal: "💥 Разворот Ликвидаций",
    min_max_liquidity_ob: "🎯 Min/Max Ликвидность (OB Buffer)"
  }[strategy] ?? strategy;
}

function markdownTable(headers, rows) {
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`)
  ].join("\n");
}

async function main() {
  const response = await fetch(`${API_BASE}/api/signals/export?format=csv`);
  if (!response.ok) throw new Error(`Export failed: ${response.status}`);
  const csvText = (await response.text()).replace(/^\uFEFF/, "");
  const parsed = parseCsv(csvText);
  const sourceHeaders = parsed[0];
  const signals = parsed.slice(1).map((values) => Object.fromEntries(
    sourceHeaders.map((header, index) => [header, values[index] ?? ""])
  ));

  const outputHeaders = [
    ...sourceHeaders,
    "outcome",
    "result_price",
    "result_percent",
    "result_r",
    "terminal_pnl_percent"
  ];
  const enriched = signals.map((signal) => {
    const target = resultPrice(signal);
    const entry = numberValue(signal.entry_price);
    const stop = numberValue(signal.sl_price);
    const risk = Math.abs(entry - stop);
    return {
      ...signal,
      outcome: classifyOutcome(signal.status),
      result_price: target,
      result_percent: target === "" ? "" : directionalPercent(entry, target, signal.direction),
      result_r: target === "" || risk === 0 ? "" : directionalPercent(entry, target, signal.direction) / (risk / entry * 100),
      terminal_pnl_percent: terminalPnlPercent(signal)
    };
  });

  const wins = enriched.filter((signal) => signal.outcome === "WIN");
  const losses = enriched.filter((signal) => signal.outcome === "LOSS");
  const unresolved = enriched.filter((signal) => signal.outcome === "UNRESOLVED");
  const overall = summarize(enriched);
  const byStrategy = STRATEGIES.map((strategy) => ({
    strategy,
    ...summarize(enriched.filter((signal) => signal.strategy === strategy))
  }));
  const byDay = [...enriched.reduce((map, signal) => {
    const day = signal.created_at_iso.slice(0, 10);
    const bucket = map.get(day) ?? [];
    bucket.push(signal);
    map.set(day, bucket);
    return map;
  }, new Map())].sort(([left], [right]) => left.localeCompare(right)).map(([day, rows]) => ({
    day,
    ...summarize(rows)
  }));

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(`${OUTPUT_DIR}/cryptonic-signals-all.csv`, toCsv(outputHeaders, enriched));
  await writeFile(`${OUTPUT_DIR}/cryptonic-signals-wins.csv`, toCsv(outputHeaders, wins));
  await writeFile(`${OUTPUT_DIR}/cryptonic-signals-losses.csv`, toCsv(outputHeaders, losses));
  await writeFile(`${OUTPUT_DIR}/cryptonic-signals-unresolved.csv`, toCsv(outputHeaders, unresolved));

  const statusRows = Object.entries(overall.statusCounts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([status, count]) => [status, String(count)]);
  const strategyRows = byStrategy.map((item) => [
    strategyLabel(item.strategy),
    String(item.total),
    String(item.wins),
    String(item.losses),
    String(item.unresolved),
    `${formatNumber(item.winRate)}%`,
    formatPercent(item.pnlPercent),
    formatNumber(item.averageRR),
    `${formatNumber(item.averageMaePercent)}%`,
    `${formatNumber(item.averageMfePercent)}%`,
    formatNumber(item.profitFactor)
  ]);
  const dayRows = byDay.map((item) => [
    item.day,
    String(item.total),
    String(item.wins),
    String(item.losses),
    String(item.unresolved),
    `${formatNumber(item.winRate)}%`
  ]);
  const report = `# Отчет по торговым сигналам Cryptonic

Срез боевых данных: **${new Date().toISOString()}**  
Источник: \`GET ${API_BASE}/api/signals/export?format=csv\`

## Итоговые данные

- Всего сигналов: **${overall.total}**
- Плюсовые (TP1/TP2/TP3/closed TP): **${overall.wins}**
- Минусовые (SL/closed SL): **${overall.losses}**
- Незавершенные (active, BREAKEVEN, expired): **${overall.unresolved}**
- Win Rate только по решенным сигналам: **${formatNumber(overall.winRate)}%**
- PnL по формуле терминала: **${formatPercent(overall.pnlPercent)}**
- Profit Factor: **${formatNumber(overall.profitFactor)}**

## Все стратегии

${markdownTable(
  ["Стратегия", "Всего", "+", "-", "Незаверш.", "Win Rate", "PnL", "Avg R:R", "Avg MAE", "Avg MFE", "PF"],
  strategyRows
)}

## Статусы

${markdownTable(["Статус", "Количество"], statusRows)}

## По дням

${markdownTable(["Дата UTC", "Всего", "+", "-", "Незаверш.", "Win Rate"], dayRows)}

## Точные файлы сигналов

- \`cryptonic-signals-all.csv\` — все ${overall.total} сигналов с уровнями Entry/SL/TP1/TP2/TP3, MAE/MFE, статусом, итогом и расчетным PnL.
- \`cryptonic-signals-wins.csv\` — все ${overall.wins} плюсовых сигнала.
- \`cryptonic-signals-losses.csv\` — все ${overall.losses} минусовых сигнала.
- \`cryptonic-signals-unresolved.csv\` — все ${overall.unresolved} незавершенных/истекших сигнала.

## Методика

- **WIN**: \`tp1_hit\`, \`tp2_hit\`, \`tp3_hit\`, \`closed_tp\`.
- **LOSS**: \`sl_hit\`, \`closed_sl\`.
- \`result_percent\` и \`result_r\` рассчитаны до фактически достигнутого TP/SL.
- \`terminal_pnl_percent\` повторяет формулу статистики терминала: TP1 для побед и SL для проигрышей.
- \`expired\` не приравнивается к убытку: система не подтвердила ни TP, ни SL.
`;

  await writeFile(`${OUTPUT_DIR}/cryptonic-signals-report.md`, report);
  console.log(JSON.stringify({
    outputDir: OUTPUT_DIR,
    snapshotAt: new Date().toISOString(),
    total: overall.total,
    wins: overall.wins,
    losses: overall.losses,
    unresolved: overall.unresolved
  }, null, 2));
}

await main();
