import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type UTCTimestamp
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "../components-ui/badge";
import { SegmentedControl } from "../components-ui/segmented-control";
import { apiGet } from "../lib/api";
import { formatPrice } from "../lib/format";
import { useTerminalStore } from "../stores/terminal-store";
import type { Candle, Timeframe } from "../types";

const timeframeOptions: Array<{ value: Timeframe; label: string }> = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" }
];

export function PriceChart() {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi>();
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick">>();
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram">>();
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const selected = useTerminalStore((state) => state.selected);
  const signals = useTerminalStore((state) => state.signals);
  const selectMarket = useTerminalStore((state) => state.selectMarket);

  const activeSignal = useMemo(
    () =>
      signals.find(
        (signal) =>
          signal.symbol === selected.symbol &&
          signal.exchange === selected.exchange &&
          signal.timeframe === selected.timeframe &&
          signal.status === "active"
      ) ??
      signals.find(
        (signal) =>
          signal.symbol === selected.symbol &&
          signal.exchange === selected.exchange &&
          signal.timeframe === selected.timeframe
      ),
    [signals, selected]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#0b1018" },
        textColor: "#768497",
        fontFamily: "Inter, ui-sans-serif, system-ui",
        fontSize: 11
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,.035)" },
        horzLines: { color: "rgba(255,255,255,.035)" }
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(34,211,238,.35)", labelBackgroundColor: "#22d3ee" },
        horzLine: { color: "rgba(34,211,238,.35)", labelBackgroundColor: "#22d3ee" }
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,.07)",
        scaleMargins: { top: 0.08, bottom: 0.22 }
      },
      timeScale: {
        borderColor: "rgba(255,255,255,.07)",
        timeVisible: true,
        secondsVisible: false
      }
    });
    const candleSeries = chart.addCandlestickSeries({
      upColor: "#24c78b",
      downColor: "#f05252",
      borderVisible: false,
      wickUpColor: "#24c78b",
      wickDownColor: "#f05252"
    });
    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "volume"
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });
    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const observer = new ResizeObserver(([entry]) => {
      chart.applyOptions({
        width: entry.contentRect.width,
        height: entry.contentRect.height
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    const query = new URLSearchParams({
      exchange: selected.exchange,
      symbol: selected.symbol,
      timeframe: selected.timeframe,
      limit: "180"
    });
    const load = async () => {
      try {
        const data = await apiGet<Candle[]>(`/api/candles?${query.toString()}`);
        if (!cancelled) setCandles(data);
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Не удалось загрузить график");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [selected.exchange, selected.symbol, selected.timeframe]);

  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current) return;
    candleSeriesRef.current.setData(
      candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close
      }))
    );
    volumeSeriesRef.current.setData(
      candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle.volume,
        color: candle.close >= candle.open ? "rgba(36,199,139,.28)" : "rgba(240,82,82,.28)"
      }))
    );
    const markers: SeriesMarker<UTCTimestamp>[] = signals
      .filter(
        (signal) =>
          signal.symbol === selected.symbol &&
          signal.exchange === selected.exchange &&
          signal.timeframe === selected.timeframe
      )
      .slice(0, 20)
      .map((signal) => ({
        time: Math.floor(signal.createdAt / 1000) as UTCTimestamp,
        position: signal.type === "dump" ? ("aboveBar" as const) : ("belowBar" as const),
        color: signal.type === "dump" ? "#f05252" : "#24c78b",
        shape: signal.type === "dump" ? ("arrowDown" as const) : ("arrowUp" as const),
        text: signal.type === "dump" ? "DUMP" : signal.detectorType === "liquidation_cascade" ? "REBOUND" : "PUMP"
      }))
      .sort((left, right) => Number(left.time) - Number(right.time));
    candleSeriesRef.current.setMarkers(markers);
    chartRef.current?.timeScale().fitContent();
  }, [candles, signals, selected]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    for (const line of priceLinesRef.current) series.removePriceLine(line);
    priceLinesRef.current = [];
    if (!activeSignal) return;
    const definitions = [
      { value: activeSignal.entryPrice, color: "#3b82f6", title: "ENTRY" },
      { value: activeSignal.tp1, color: "#24c78b", title: "TP 1" },
      { value: activeSignal.tp2, color: "#24c78b", title: "TP 2" },
      { value: activeSignal.tp3, color: "#24c78b", title: "TP 3" },
      { value: activeSignal.stopLoss, color: "#f05252", title: "STOP" }
    ];
    priceLinesRef.current = definitions.map((definition) =>
      series.createPriceLine({
        price: definition.value,
        color: definition.color,
        lineWidth: definition.title === "ENTRY" ? 2 : 1,
        lineStyle: definition.title === "ENTRY" ? LineStyle.Solid : LineStyle.Dashed,
        axisLabelVisible: true,
        title: definition.title
      })
    );
  }, [activeSignal]);

  const latest = candles.at(-1);
  return (
    <div className="flex min-h-[430px] flex-col sm:min-h-[520px]">
      <div className="border-b border-white/[0.06] px-3 py-3 sm:px-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-mono text-base font-semibold text-white">{selected.symbol}</h2>
              <Badge tone="blue">{selected.exchange}</Badge>
              <Badge>{selected.timeframe}</Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <span className="font-mono text-lg text-slate-100">
                {latest ? formatPrice(latest.close) : "—"}
              </span>
              {activeSignal ? (
                <span
                  className={
                    activeSignal.direction === "dump"
                      ? "text-xs font-medium text-terminal-red"
                      : "text-xs font-medium text-terminal-green"
                  }
                >
                  {activeSignal.direction === "dump" ? "▼ SHORT BIAS" : "▲ LONG BIAS"}
                </span>
              ) : null}
            </div>
          </div>
          {activeSignal ? (
            <div className="grid w-full grid-cols-2 gap-2 text-right font-mono text-[9px] sm:w-auto sm:grid-cols-4 sm:text-[10px]">
              <div>
                <div className="text-slate-600">ENTRY</div>
                <div className="text-blue-300">{formatPrice(activeSignal.entryPrice)}</div>
              </div>
              <div>
                <div className="text-slate-600">TP1</div>
                <div className="text-terminal-green">{formatPrice(activeSignal.tp1)}</div>
              </div>
              <div>
                <div className="text-slate-600">TP2</div>
                <div className="text-terminal-green">{formatPrice(activeSignal.tp2)}</div>
              </div>
              <div>
                <div className="text-slate-600">SL</div>
                <div className="text-terminal-red">{formatPrice(activeSignal.stopLoss)}</div>
              </div>
            </div>
          ) : null}
        </div>
        <div className="mt-2 overflow-hidden">
          <SegmentedControl<Timeframe>
            value={selected.timeframe}
            options={timeframeOptions}
            onChange={(timeframe) => selectMarket({ ...selected, timeframe })}
          />
        </div>
      </div>
      <div className="relative min-h-[300px] flex-1">
        <div ref={containerRef} className="absolute inset-0" />
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-terminal-900/50 text-xs text-slate-500">
            Загрузка рыночных данных…
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-terminal-900/80 px-4 text-center text-xs text-terminal-red">
            {error}
          </div>
        ) : null}
      </div>
    </div>
  );
}
