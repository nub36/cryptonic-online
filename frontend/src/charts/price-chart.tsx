import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type MouseEventParams,
  type SeriesMarker,
  type UTCTimestamp
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "../components-ui/badge";
import { Button } from "../components-ui/button";
import { SegmentedControl } from "../components-ui/segmented-control";
import { apiGet } from "../lib/api";
import { getPriceScaleFormat, sanitizeCandles } from "../lib/candle-data";
import { formatPrice, formatUsd } from "../lib/format";
import { buildLiquidationChartMarkers } from "../lib/liquidation-metrics";
import {
  calculatePositionSize,
  minMaxStateLabel,
  readMinMaxSignalDetails,
  type MinMaxSignalDetails
} from "../lib/min-max";
import { filterVisibleSignals, strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import type { Candle, SignalStrategy, Timeframe } from "../types";
import {
  calculateBollingerBands,
  calculateEmaSeries,
  calculateFibonacciLevels,
  calculateRsiSeries,
  findFairValueGaps,
  findSmcSignalZones,
  findOrderBlocks,
  type MarketZone
} from "./chart-analytics";

type IndicatorKey =
  | "ema"
  | "bollinger"
  | "rsi"
  | "orderBlocks"
  | "fvg"
  | "fibonacci"
  | "minMax";

type IndicatorFlags = Record<IndicatorKey, boolean>;

type ZoneRenderModel = {
  zone: MarketZone;
  startIndex: number;
  endIndex: number;
  active: boolean;
};

type FibonacciLabelGeometry = {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
};

const timeframeOptions: Array<{ value: Timeframe; label: string }> = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" }
];

const indicatorOptions: Array<{ key: IndicatorKey; label: string; accent: string }> = [
  { key: "ema", label: "EMA 20/50/200", accent: "#facc15" },
  { key: "bollinger", label: "Bollinger", accent: "#22d3ee" },
  { key: "rsi", label: "RSI", accent: "#a78bfa" },
  { key: "orderBlocks", label: "Order Blocks", accent: "#34d399" },
  { key: "fvg", label: "FVG (Имбаланс)", accent: "#f59e0b" },
  { key: "fibonacci", label: "Фибоначчи", accent: "#fbbf24" },
  { key: "minMax", label: "Min/Max + EQ", accent: "#34d399" }
];

const defaultIndicatorFlags: IndicatorFlags = {
  ema: true,
  bollinger: true,
  rsi: true,
  orderBlocks: false,
  fvg: false,
  fibonacci: false,
  minMax: false
};

const strategyIndicatorFlags: Record<SignalStrategy, Partial<IndicatorFlags>> = {
  smc_sniper: { orderBlocks: true, fvg: true, fibonacci: true },
  bollinger_breakout: { ema: true, bollinger: true },
  liquidation_reversal: { rsi: true, ema: true, bollinger: true },
  min_max_liquidity_ob: { orderBlocks: true, fvg: true, minMax: true }
};

const formatRatio = (ratio: number): string => {
  if (ratio === 0) return "0.0";
  if (ratio === 1) return "1.0";
  return ratio.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
};

const toChartTime = (time: number): UTCTimestamp =>
  Math.floor(time > 10_000_000_000 ? time / 1000 : time) as UTCTimestamp;

export function PriceChart() {
  const containerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi>();
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick">>();
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram">>();
  const rsiChartRef = useRef<IChartApi>();
  const rsiSeriesRef = useRef<ISeriesApi<"Line">>();
  const indicatorSeriesRef = useRef<Record<string, ISeriesApi<"Line"> | undefined>>({});
  const fibPriceLinesRef = useRef<IPriceLine[]>([]);
  const signalPriceLinesRef = useRef<IPriceLine[]>([]);
  const rsiPriceLinesRef = useRef<IPriceLine[]>([]);
  const zoneOverlayRef = useRef<SVGSVGElement>(null);
  const zoneElementRefs = useRef(new Map<string, SVGGElement>());
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [hoverPrice, setHoverPrice] = useState<number>();
  const [indicatorFlags, setIndicatorFlags] = useState<IndicatorFlags>(defaultIndicatorFlags);
  const [deposit, setDeposit] = useState(1_000);
  const [riskPercent, setRiskPercent] = useState(1);
  const [fibLabelGeometry, setFibLabelGeometry] = useState<FibonacciLabelGeometry[]>([]);
  const [chartSize, setChartSize] = useState({ width: 0, height: 0 });
  const selected = useTerminalStore((state) => state.selected);
  const signals = useTerminalStore((state) => state.signals);
  const liquidations = useTerminalStore((state) => state.liquidations);
  const activeStrategies = useTerminalStore((state) => state.activeStrategies);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const pushToast = useTerminalStore((state) => state.pushToast);

  const visibleSignals = useMemo(
    () => filterVisibleSignals(signals, activeStrategies),
    [signals, activeStrategies]
  );
  const safeCandles = useMemo(() => sanitizeCandles(candles), [candles]);

  const activeSignal = useMemo(
    () =>
      (selected.signalId
        ? visibleSignals.find((signal) => signal.id === selected.signalId)
        : undefined) ??
      visibleSignals.find(
        (signal) =>
          signal.symbol === selected.symbol &&
          signal.exchange === selected.exchange &&
          signal.timeframe === selected.timeframe &&
          signal.status === "active"
      ) ??
      visibleSignals.find(
        (signal) =>
          signal.symbol === selected.symbol &&
          signal.exchange === selected.exchange &&
          signal.timeframe === selected.timeframe
      ),
    [visibleSignals, selected]
  );
  const minMaxDetails: MinMaxSignalDetails | undefined =
    activeSignal?.strategy === "min_max_liquidity_ob"
      ? readMinMaxSignalDetails(activeSignal)
      : undefined;
  const positionSize = useMemo(() => {
    if (!activeSignal) return undefined;
    const trade = minMaxDetails?.trade;
    return calculatePositionSize({
      deposit,
      riskPercent,
      entryPrice: trade?.entryPrice ?? activeSignal.entryPrice,
      stopLoss: trade?.stopLoss ?? activeSignal.stopLoss
    });
  }, [activeSignal, deposit, minMaxDetails, riskPercent]);

  useEffect(() => {
    if (!activeSignal) return;
    const relevantFlags = strategyIndicatorFlags[activeSignal.strategy];
    setIndicatorFlags((current) => ({ ...current, ...relevantFlags }));
  }, [activeSignal?.id, activeSignal?.strategy]);

  const marketZones = useMemo(() => {
    const zones: MarketZone[] = [];
    const isSmcSignal = activeSignal?.strategy === "smc_sniper";
    if (activeSignal?.strategy === "smc_sniper") {
      zones.push(
        ...findSmcSignalZones(activeSignal, safeCandles).filter((zone) =>
          zone.source === "order_block" ? indicatorFlags.orderBlocks : indicatorFlags.fvg
        )
      );
    } else {
      if (indicatorFlags.orderBlocks) zones.push(...findOrderBlocks(safeCandles));
      if (indicatorFlags.fvg) zones.push(...findFairValueGaps(safeCandles));
    }
    if (!isSmcSignal && indicatorFlags.minMax && minMaxDetails) {
      const firstTime = safeCandles[0]?.time ?? 0;
      const lastTime = safeCandles.at(-1)?.time ?? firstTime;
      if (minMaxDetails.zone) {
        zones.push({
          id: `minmax-${minMaxDetails.zone.kind}`,
          source: "min_max",
          kind: minMaxDetails.zone.kind === "MIN" ? "bullish" : "bearish",
          label: `${minMaxDetails.zone.kind} BUFFER`,
          startTime: minMaxDetails.zone.startTime ? toChartTime(minMaxDetails.zone.startTime) : firstTime,
          endTime: minMaxDetails.zone.endTime ? toChartTime(minMaxDetails.zone.endTime) : lastTime,
          low: minMaxDetails.zone.bufferLow,
          high: minMaxDetails.zone.bufferHigh
        });
      }
      for (const pool of minMaxDetails.pools) {
        zones.push({
          id: `eq-${pool.kind}-${pool.startTime}`,
          source: "eq_pool",
          kind: pool.kind === "EQL" ? "bullish" : "bearish",
          label: `${pool.kind}${pool.swept ? " SWEPT" : ""}`,
          startTime: pool.startTime ? toChartTime(pool.startTime) : firstTime,
          endTime: pool.endTime ? toChartTime(pool.endTime) : lastTime,
          low: pool.price * 0.9995,
          high: pool.price * 1.0005
        });
      }
      for (const block of minMaxDetails.orderBlocks) {
        zones.push({
          id: `minmax-ob-${block.startTime}-${block.kind}`,
          source: "order_block",
          kind: block.kind,
          label: `${block.kind === "bullish" ? "BULL" : "BEAR"} OB ${block.grade}`,
          startTime: block.startTime ? toChartTime(block.startTime) : firstTime,
          endTime: block.endTime ? toChartTime(block.endTime) : lastTime,
          low: block.low,
          high: block.high
        });
      }
    }
    return zones;
  }, [activeSignal, safeCandles, indicatorFlags.orderBlocks, indicatorFlags.fvg, indicatorFlags.minMax, minMaxDetails]);

  const zoneRenderModels = useMemo<ZoneRenderModel[]>(() => {
    const candleIndexByTime = new Map(safeCandles.map((candle, index) => [candle.time, index]));
    const lastTime = safeCandles.at(-1)?.time ?? Number.POSITIVE_INFINITY;
    return marketZones.map((zone) => ({
      zone,
      startIndex: candleIndexByTime.get(zone.startTime) ?? 0,
      endIndex: candleIndexByTime.get(zone.endTime) ?? Math.max(0, safeCandles.length - 1),
      active: zone.endTime >= lastTime
    }));
  }, [safeCandles, marketZones]);

  const rsiData = useMemo(() => calculateRsiSeries(safeCandles, 14), [safeCandles]);
  const fibonacciLevels = useMemo(() => calculateFibonacciLevels(safeCandles), [safeCandles]);

  const setZoneElement = (id: string, element: SVGGElement | null) => {
    if (element) zoneElementRefs.current.set(id, element);
    else zoneElementRefs.current.delete(id);
  };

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
      localization: {
        locale: "en-US",
        priceFormatter: formatPrice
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
    const handleCrosshairMove = (param: MouseEventParams) => {
      const data = param.seriesData.get(candleSeries);
      const price = data && "close" in data ? data.close : undefined;
      setHoverPrice(
        typeof price === "number" && Number.isFinite(price) ? price : undefined
      );
    };
    chart.subscribeCrosshairMove(handleCrosshairMove);
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });
    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(1, entry.contentRect.width);
      const height = Math.max(1, entry.contentRect.height);
      setChartSize({ width, height });
      chart.applyOptions({ width, height });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      chart.remove();
      chartRef.current = undefined;
      candleSeriesRef.current = undefined;
      volumeSeriesRef.current = undefined;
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
      limit: "300"
    });
    const load = async () => {
      try {
        const data = await apiGet<Candle[]>(`/api/klines?${query.toString()}`);
        if (!cancelled) setCandles(sanitizeCandles(data));
      } catch (reason) {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? `${reason.message}. Переключение источника…`
              : "Не удалось загрузить котировки. Переключение источника…"
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    setCandles([]);
    void load();
    return () => {
      cancelled = true;
    };
  }, [selected.exchange, selected.symbol, selected.timeframe]);

  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current) return;
    const priceFormat = getPriceScaleFormat(safeCandles);
    candleSeriesRef.current.applyOptions({
      priceFormat: {
        type: "price",
        precision: priceFormat.precision,
        minMove: priceFormat.minMove
      }
    });
    candleSeriesRef.current.setData(
      safeCandles.map((candle) => ({
        time: toChartTime(candle.time),
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close
      }))
    );
    volumeSeriesRef.current.setData(
      safeCandles.map((candle) => ({
        time: toChartTime(candle.time),
        value: candle.volume,
        color: candle.close >= candle.open ? "rgba(36,199,139,.28)" : "rgba(240,82,82,.28)"
      }))
    );
    const signalMarkers: SeriesMarker<UTCTimestamp>[] = visibleSignals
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
        text: strategyPresentation[signal.strategy].markerLabel
      }))
      .sort((left, right) => Number(left.time) - Number(right.time));
    const liquidationMarkers: SeriesMarker<UTCTimestamp>[] = buildLiquidationChartMarkers(
      liquidations,
      selected.symbol,
      selected.exchange,
      selected.timeframe
    ).map((marker) => ({ ...marker, time: marker.time as UTCTimestamp }));
    candleSeriesRef.current.setMarkers(
      [...signalMarkers, ...liquidationMarkers].sort((left, right) => Number(left.time) - Number(right.time))
    );
    if (safeCandles.length > 0) chartRef.current?.timeScale().fitContent();
  }, [safeCandles, visibleSignals, liquidations, selected]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const series = indicatorSeriesRef.current;
    const bollinger = calculateBollingerBands(safeCandles);
    const priceFormat = getPriceScaleFormat(safeCandles);
    const definitions: Array<{
      key: string;
      enabled: boolean;
      data: Array<{ time: number; value: number }>;
      color: string;
      width: 1 | 2;
    }> = [
      { key: "ema20", enabled: indicatorFlags.ema, data: calculateEmaSeries(safeCandles, 20), color: "#facc15", width: 1 },
      { key: "ema50", enabled: indicatorFlags.ema, data: calculateEmaSeries(safeCandles, 50), color: "#22d3ee", width: 1 },
      { key: "ema200", enabled: indicatorFlags.ema, data: calculateEmaSeries(safeCandles, 200), color: "#a78bfa", width: 2 },
      { key: "bbUpper", enabled: indicatorFlags.bollinger, data: bollinger.upper, color: "#22d3ee", width: 1 },
      { key: "bbMiddle", enabled: indicatorFlags.bollinger, data: bollinger.middle, color: "#64748b", width: 1 },
      { key: "bbLower", enabled: indicatorFlags.bollinger, data: bollinger.lower, color: "#60a5fa", width: 1 }
    ];

    for (const definition of definitions) {
      const current = series[definition.key];
      if (!definition.enabled) {
        if (current) {
          chart.removeSeries(current);
          series[definition.key] = undefined;
        }
        continue;
      }
      const target = current ?? chart.addLineSeries({
        color: definition.color,
        lineWidth: definition.width,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat: {
          type: "price",
          precision: priceFormat.precision,
          minMove: priceFormat.minMove
        }
      });
      target.applyOptions({
        priceFormat: {
          type: "price",
          precision: priceFormat.precision,
          minMove: priceFormat.minMove
        }
      });
      series[definition.key] = target;
      target.setData(definition.data.map((point) => ({
        time: toChartTime(point.time),
        value: point.value
      })));
    }
  }, [safeCandles, indicatorFlags]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    for (const line of fibPriceLinesRef.current) series.removePriceLine(line);
    fibPriceLinesRef.current = [];
    if (!indicatorFlags.fibonacci) return;
    fibPriceLinesRef.current = fibonacciLevels.map((level) => {
      const isGoldenPocket = level.ratio === 0.618;
      return series.createPriceLine({
        price: level.price,
        color: isGoldenPocket ? "#f59e0b" : "rgba(148,163,184,.42)",
        lineWidth: isGoldenPocket ? 2 : 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false
      });
    });
  }, [fibonacciLevels, indicatorFlags.fibonacci]);

  useEffect(() => {
    if (!indicatorFlags.fibonacci) {
      setFibLabelGeometry([]);
      return;
    }
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series) return;
    let frame = 0;
    const computeLabels = () => {
      frame = 0;
      const plotWidth = Math.max(1, chart.timeScale().width());
      const height = Math.max(1, containerRef.current?.clientHeight ?? chartSize.height);
      const labelWidth = 84;
      const x = Math.max(0, plotWidth - labelWidth);
      const positioned = fibonacciLevels
        .map((level) => {
          const y = series.priceToCoordinate(level.price);
          return y === null
            ? undefined
            : {
                id: `fib-label-${level.ratio}`,
                y: Number(y),
                text: `${formatRatio(level.ratio)} · ${formatPrice(level.price)}`,
                color: level.ratio === 0.618 ? "#fbbf24" : "rgba(203,213,225,.78)"
              };
        })
        .filter((label): label is NonNullable<typeof label> => Boolean(label))
        .sort((left, right) => left.y - right.y);

      for (let index = 1; index < positioned.length; index += 1) {
        positioned[index].y = Math.max(positioned[index].y, positioned[index - 1].y + 17);
      }
      const overflow = positioned.at(-1)?.y ?? 0;
      if (overflow + 12 > height) {
        const shift = overflow + 12 - height;
        for (const label of positioned) label.y -= shift;
      }
      setFibLabelGeometry(positioned.map((label) => ({ ...label, x })));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(computeLabels);
    };
    computeLabels();
    chart.timeScale().subscribeVisibleTimeRangeChange(schedule);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(schedule);
    };
  }, [fibonacciLevels, indicatorFlags.fibonacci, chartSize]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    for (const line of signalPriceLinesRef.current) series.removePriceLine(line);
    signalPriceLinesRef.current = [];
    if (!activeSignal) return;
    const definitions = [
      { value: activeSignal.entryPrice, color: "#3b82f6", title: "ENTRY" },
      { value: activeSignal.tp1, color: "#24c78b", title: "TP 1" },
      { value: activeSignal.tp2, color: "#24c78b", title: "TP 2" },
      ...(Math.abs(activeSignal.tp3 - activeSignal.tp2) > Number.EPSILON
        ? [{ value: activeSignal.tp3, color: "#24c78b", title: "TP 3" }]
        : []),
      {
        value: activeSignal.stopLoss,
        color: activeSignal.status === "breakeven_protected" ? "#3b82f6" : "#f05252",
        title: activeSignal.status === "breakeven_protected" ? "BE STOP" : "STOP"
      }
    ];
    signalPriceLinesRef.current = definitions.map((definition) =>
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

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    const overlay = zoneOverlayRef.current;
    if (!chart || !series || !overlay) return;
    let frame = 0;
    const computeZonePositions = () => {
      frame = 0;
      const pane = chart.paneSize();
      const width = Math.max(1, pane.width);
      const height = Math.max(1, pane.height);
      overlay.setAttribute("viewBox", `0 0 ${width} ${height}`);
      overlay.style.width = `${width}px`;
      overlay.style.height = `${height}px`;

      const timeScale = chart.timeScale();
      for (const model of zoneRenderModels) {
        const group = zoneElementRefs.current.get(model.zone.id);
        const rectangle = group?.querySelector<SVGRectElement>("[data-zone-rect]");
        const label = group?.querySelector<SVGTextElement>("[data-zone-label]");
        if (!group || !rectangle || !label) continue;

        const directStart = timeScale.timeToCoordinate(toChartTime(model.zone.startTime));
        const logicalStart = timeScale.logicalToCoordinate(model.startIndex as Logical);
        const directEnd = timeScale.timeToCoordinate(toChartTime(model.zone.endTime));
        const logicalEnd = timeScale.logicalToCoordinate(model.endIndex as Logical);
        const high = series.priceToCoordinate(model.zone.high);
        const low = series.priceToCoordinate(model.zone.low);

        let start: number | null = directStart === null
          ? logicalStart === null ? null : Number(logicalStart)
          : Number(directStart);
        let end: number | null = directEnd === null
          ? logicalEnd === null ? null : Number(logicalEnd)
          : Number(directEnd);
        const endIsVisibleRight = model.active || (end !== null && Number(end) > 0);
        if (start === null && endIsVisibleRight) start = 0;
        if (end === null && model.active) end = width;

        if (start === null || end === null || high === null || low === null) {
          group.setAttribute("visibility", "hidden");
          continue;
        }

        const left = Math.max(0, Math.min(width, Number(start)));
        const right = Math.max(0, Math.min(width, Number(end)));
        const top = Math.max(0, Math.min(height, Number(high)));
        const bottom = Math.max(0, Math.min(height, Number(low)));
        const visible = right > 0 && left < width && bottom > 0 && top < height;
        if (!visible) {
          group.setAttribute("visibility", "hidden");
          continue;
        }

        rectangle.setAttribute("x", left.toFixed(2));
        rectangle.setAttribute("y", top.toFixed(2));
        rectangle.setAttribute("width", Math.max(1, right - left).toFixed(2));
        rectangle.setAttribute("height", Math.max(1, bottom - top).toFixed(2));
        label.setAttribute("x", (left + 6).toFixed(2));
        label.setAttribute("y", (top + 12).toFixed(2));
        label.setAttribute(
          "visibility",
          right - left > 72 && bottom - top > 14 ? "visible" : "hidden"
        );
        group.setAttribute("visibility", "visible");
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(computeZonePositions);
    };
    computeZonePositions();
    const timeScale = chart.timeScale();
    timeScale.subscribeVisibleLogicalRangeChange(schedule);
    timeScale.subscribeVisibleTimeRangeChange(schedule);
    timeScale.subscribeSizeChange(schedule);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      timeScale.unsubscribeVisibleLogicalRangeChange(schedule);
      timeScale.unsubscribeVisibleTimeRangeChange(schedule);
      timeScale.unsubscribeSizeChange(schedule);
    };
  }, [zoneRenderModels, chartSize]);

  useEffect(() => {
    if (!indicatorFlags.rsi) {
      if (rsiChartRef.current) {
        rsiChartRef.current.remove();
        rsiChartRef.current = undefined;
        rsiSeriesRef.current = undefined;
      }
      return;
    }
    const container = rsiContainerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#0b1018" },
        textColor: "#768497",
        fontFamily: "Inter, ui-sans-serif, system-ui",
        fontSize: 10
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,.025)" },
        horzLines: { color: "rgba(255,255,255,.025)" }
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,.07)",
        scaleMargins: { top: 0.08, bottom: 0.08 }
      },
      timeScale: {
        borderColor: "rgba(255,255,255,.07)",
        visible: false
      }
    });
    const series = chart.addLineSeries({
      color: "#a78bfa",
      lineWidth: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => ({
        priceRange: { minValue: 0, maxValue: 100 }
      })
    });
    rsiChartRef.current = chart;
    rsiSeriesRef.current = series;
    rsiPriceLinesRef.current = [
      series.createPriceLine({ price: 70, color: "#f05252", lineStyle: LineStyle.Dashed, lineWidth: 1, title: "RSI 70" }),
      series.createPriceLine({ price: 30, color: "#24c78b", lineStyle: LineStyle.Dashed, lineWidth: 1, title: "RSI 30" })
    ];
    const observer = new ResizeObserver(([entry]) => {
      chart.applyOptions({
        width: Math.max(1, entry.contentRect.width),
        height: Math.max(1, entry.contentRect.height)
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      chart.remove();
      rsiChartRef.current = undefined;
      rsiSeriesRef.current = undefined;
      rsiPriceLinesRef.current = [];
    };
  }, [indicatorFlags.rsi]);

  useEffect(() => {
    const series = rsiSeriesRef.current;
    if (!series) return;
    series.setData(rsiData.map((point) => ({
      time: toChartTime(point.time),
      value: point.value
    })));
    rsiChartRef.current?.timeScale().fitContent();
  }, [rsiData, indicatorFlags.rsi]);

  useEffect(() => {
    const mainChart = chartRef.current;
    const rsiChart = rsiChartRef.current;
    if (!mainChart || !rsiChart) return;
    let syncing = false;
    const syncToRsi = (range: { from: number; to: number } | null) => {
      if (!range || syncing) return;
      syncing = true;
      rsiChart.timeScale().setVisibleLogicalRange(range);
      syncing = false;
    };
    const syncToMain = (range: { from: number; to: number } | null) => {
      if (!range || syncing) return;
      syncing = true;
      mainChart.timeScale().setVisibleLogicalRange(range);
      syncing = false;
    };
    mainChart.timeScale().subscribeVisibleLogicalRangeChange(syncToRsi);
    rsiChart.timeScale().subscribeVisibleLogicalRangeChange(syncToMain);
    syncToRsi(mainChart.timeScale().getVisibleLogicalRange());
    return () => {
      mainChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncToRsi);
      rsiChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncToMain);
    };
  }, [indicatorFlags.rsi, safeCandles]);

  const toggleIndicator = (key: IndicatorKey) => {
    setIndicatorFlags((current) => ({ ...current, [key]: !current[key] }));
  };

  const applyMinMaxLevels = () => {
    setIndicatorFlags((current) => ({
      ...current,
      minMax: true,
      orderBlocks: true,
      fvg: true
    }));
    pushToast({
      title: "Уровни применены",
      message: "MIN/MAX, OB и FVG отображаются на графике",
      tone: "success"
    });
  };

  const latest = safeCandles.at(-1);
  const chartNotice = loading
    ? "Загрузка котировок…"
    : error
      ? error
      : safeCandles.length === 0
        ? "Переключение источника…"
        : undefined;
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
                {latest ? formatPrice(hoverPrice ?? latest.close) : "—"}
              </span>
              {activeSignal ? (
                <span
                  className={
                    activeSignal.type === "dump"
                      ? "text-xs font-medium text-terminal-red"
                      : "text-xs font-medium text-terminal-green"
                  }
                >
                  {activeSignal.type === "dump" ? "▼ SHORT BIAS" : "▲ LONG BIAS"}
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

        {activeSignal?.strategy === "min_max_liquidity_ob" && minMaxDetails ? (
          <div className="mt-3 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.045] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-emerald-300">
                  Min/Max Liquidity & OB Buffer
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-1 font-semibold text-emerald-200">
                    {minMaxStateLabel(activeSignal.status, minMaxDetails.fsmState)}
                  </span>
                  <span className="rounded-md border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 text-cyan-200">
                    Grade {minMaxDetails.grade}
                  </span>
                  {minMaxDetails.zone ? (
                    <span className="font-mono text-slate-500">
                      {minMaxDetails.zone.kind} {formatPrice(minMaxDetails.zone.price)}
                    </span>
                  ) : null}
                </div>
              </div>
              <Button size="sm" variant="secondary" onClick={applyMinMaxLevels}>
                Применить уровни
              </Button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="block">
                <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Депозит</span>
                <input
                  type="number"
                  min="0"
                  value={deposit}
                  onChange={(event) => setDeposit(Math.max(0, Number(event.target.value) || 0))}
                  className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-terminal-950 px-2 font-mono text-[10px] text-slate-200 outline-none focus:border-emerald-400/50"
                />
              </label>
              <label className="block">
                <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Риск %</span>
                <input
                  type="number"
                  min="0.1"
                  max="100"
                  step="0.1"
                  value={riskPercent}
                  onChange={(event) => setRiskPercent(Math.min(100, Math.max(0.1, Number(event.target.value) || 0.1)))}
                  className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-terminal-950 px-2 font-mono text-[10px] text-slate-200 outline-none focus:border-emerald-400/50"
                />
              </label>
              <div>
                <div className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Объем монет</div>
                <div className="mt-1 font-mono text-sm text-emerald-300">{positionSize?.quantity.toFixed(4) ?? "—"}</div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Плечо / капитал</div>
                <div className="mt-1 font-mono text-sm text-cyan-300">
                  {positionSize ? `${positionSize.leverage.toFixed(2)}x · ${formatUsd(positionSize.positionValue)}` : "—"}
                </div>
              </div>
            </div>
            <div className="mt-2 text-[9px] leading-relaxed text-slate-600">
              TP1 40% · TP2 40% · TP3 20% · BE после TP1 или R ≥ 1.0
            </div>
          </div>
        ) : null}

        <div className="mt-2 overflow-hidden">
          <SegmentedControl<Timeframe>
            value={selected.timeframe}
            options={timeframeOptions}
            onChange={(timeframe) => selectMarket({ ...selected, timeframe })}
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Индикаторы графика">
          {indicatorOptions.map((option) => {
            const active = indicatorFlags[option.key];
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleIndicator(option.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.08em] transition ${
                  active
                    ? "border-white/15 bg-white/[0.08] text-slate-100"
                    : "border-white/[0.06] bg-white/[0.015] text-slate-600 hover:border-white/15 hover:text-slate-300"
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: active ? option.accent : "#334155" }}
                />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative min-h-[300px] flex-1 overflow-hidden">
        <div ref={containerRef} className="absolute inset-0 z-0" />
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          <svg
            ref={zoneOverlayRef}
            aria-hidden="true"
          >
            {zoneRenderModels.map(({ zone }) => {
              const isBullish = zone.kind === "bullish";
              const isFvg = zone.source === "fvg";
              const isMinMax = zone.source === "min_max";
              const isPool = zone.source === "eq_pool";
              const fill = isMinMax
                ? isBullish ? "rgba(16,185,129,.14)" : "rgba(244,63,94,.14)"
                : isPool
                  ? isBullish ? "rgba(52,211,153,.22)" : "rgba(251,113,133,.22)"
                  : isFvg
                    ? "rgba(245,158,11,.20)"
                    : isBullish
                      ? "rgba(34,197,94,.25)"
                      : "rgba(239,68,68,.25)";
              const stroke = isMinMax
                ? isBullish ? "rgb(16,185,129)" : "rgb(244,63,94)"
                : isPool
                  ? isBullish ? "rgb(52,211,153)" : "rgb(251,113,133)"
                  : isFvg
                    ? "rgb(245,158,11)"
                    : isBullish
                      ? "rgb(34,197,94)"
                      : "rgb(239,68,68)";
              return (
                <g
                  key={zone.id}
                  ref={(element) => setZoneElement(zone.id, element)}
                  visibility="hidden"
                >
                  <rect
                    data-zone-rect
                    x="0"
                    y="0"
                    width="0"
                    height="0"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth="1"
                    strokeDasharray={isFvg || isMinMax || isPool ? "4 3" : "0"}
                  />
                  <text
                    data-zone-label
                    x="0"
                    y="0"
                    visibility="hidden"
                    fill={isMinMax || isPool
                      ? isBullish ? "#34d399" : "#fb7185"
                      : isFvg ? "#f59e0b" : isBullish ? "#24c78b" : "#f05252"}
                    fontSize="9"
                    fontFamily="Inter, sans-serif"
                    fontWeight="600"
                  >
                    {zone.label}
                  </text>
                </g>
              );
            })}
            {fibLabelGeometry.map((label) => (
              <g key={label.id}>
                <rect
                  x={label.x}
                  y={label.y - 10}
                  width={84}
                  height={18}
                  rx={4}
                  fill="rgba(15,23,42,.82)"
                  stroke={label.color}
                  strokeOpacity=".42"
                />
                <text
                  x={label.x + 6}
                  y={label.y + 3}
                  fill={label.color}
                  fontSize="10"
                  fontFamily="Inter, sans-serif"
                  fontWeight="500"
                >
                  {label.text}
                </text>
              </g>
            ))}
          </svg>
        </div>
        {chartNotice ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-terminal-900/80 px-4 text-center text-xs text-slate-400">
            <div className="flex items-center gap-2">
              {!error ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-600 border-t-terminal-cyan" />
              ) : null}
              <span className={error ? "text-terminal-red" : undefined}>{chartNotice}</span>
            </div>
          </div>
        ) : null}
      </div>

      {indicatorFlags.rsi ? (
        <div className="relative h-[112px] shrink-0 border-t border-white/[0.06]">
          <div ref={rsiContainerRef} className="absolute inset-0" />
          <div className="pointer-events-none absolute left-3 top-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-violet-300">
            RSI 14
          </div>
        </div>
      ) : null}
    </div>
  );
}
