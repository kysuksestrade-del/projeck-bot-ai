/**
 * Resampling candle ke timeframe lebih tinggi secara deterministik (bucket UTC).
 * Hanya candle yang sudah selesai yang dipakai untuk momentum (tanpa lookahead).
 */

export function resampleCandles(candles, baseMinutes, targetMinutes) {
  if (!Number.isInteger(baseMinutes) || baseMinutes <= 0) throw new Error('baseMinutes harus bilangan bulat > 0');
  if (!Number.isInteger(targetMinutes) || targetMinutes <= 0) throw new Error('targetMinutes harus bilangan bulat > 0');
  if (targetMinutes < baseMinutes || targetMinutes % baseMinutes !== 0) {
    throw new Error('targetMinutes harus kelipatan baseMinutes dan >= baseMinutes');
  }
  if (targetMinutes === baseMinutes) return candles.map((candle) => ({ ...candle }));

  const bucketMs = targetMinutes * 60_000;
  const result = [];
  let current = null;

  for (const candle of candles) {
    const bucketStart = Math.floor(candle.time / bucketMs) * bucketMs;
    if (!current || current.time !== bucketStart) {
      if (current) result.push(current);
      current = {
        time: bucketStart,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: Number(candle.volume) || 0,
      };
    } else {
      current.high = Math.max(current.high, candle.high);
      current.low = Math.min(current.low, candle.low);
      current.close = candle.close;
      current.volume += Number(candle.volume) || 0;
    }
  }
  if (current) result.push(current);
  return result;
}
