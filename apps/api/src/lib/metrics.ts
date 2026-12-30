/**
 * 进程内请求滑窗统计（真实采样，零外部依赖）：用于 DSH 只读监控的 P95 延迟与 5xx 计数。
 * 仅保存匿名耗时/状态码/时间戳，不保存 URL、IP、用户或任何 PII。
 */
export interface MetricsSnapshot {
  windowSeconds: number;
  requestCount: number;
  p95LatencyMs: number;
  error5xxCount: number;
}

interface Sample {
  at: number;
  durationMs: number;
  statusCode: number;
}

const MAX_SAMPLES = 5000;

export class RequestMetrics {
  private readonly samples: Sample[] = [];

  constructor(
    private readonly windowMs: number = 5 * 60 * 1000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  record(statusCode: number, durationMs: number, at: number = this.now()): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    this.samples.push({ at, durationMs, statusCode });
    this.prune(at);
    if (this.samples.length > MAX_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    }
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    let index = 0;
    while (index < this.samples.length && this.samples[index]!.at < cutoff) index += 1;
    if (index > 0) this.samples.splice(0, index);
  }

  snapshot(at: number = this.now()): MetricsSnapshot {
    this.prune(at);
    const durations = this.samples.map((sample) => sample.durationMs).sort((a, b) => a - b);
    const requestCount = durations.length;
    const p95LatencyMs =
      requestCount === 0 ? 0 : Math.round(durations[Math.min(requestCount - 1, Math.ceil(requestCount * 0.95) - 1)]!);
    const error5xxCount = this.samples.filter((sample) => sample.statusCode >= 500).length;
    return {
      windowSeconds: Math.round(this.windowMs / 1000),
      requestCount,
      p95LatencyMs,
      error5xxCount,
    };
  }
}
