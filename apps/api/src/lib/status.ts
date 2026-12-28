import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { TaskSummary, TestsSummary } from '@hash-play/shared-types';

const STATUS_MAP: Record<string, keyof TaskSummary> = {
  TODO: 'todo',
  RUNNING: 'inProgress',
  TESTING: 'inProgress',
  PASS: 'done',
  DONE: 'done',
  FAIL: 'failed',
  BLOCKED: 'blocked',
};

function emptySummary(): TaskSummary {
  return { total: 0, done: 0, inProgress: 0, failed: 0, blocked: 0, todo: 0 };
}

/**
 * 解析 docs/TASKS.md 的任务表（Markdown 表格）。
 * 只统计状态列（表头「状态」或 Status）为 TODO/RUNNING/TESTING/PASS/FAIL/BLOCKED/DONE 的行。
 */
export function summarizeTasks(markdown: string): TaskSummary {
  const summary = emptySummary();
  let statusCol = -1;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) {
      statusCol = -1;
      continue;
    }
    const cells = line
      .slice(1, line.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.replace(/[*`]/g, '').trim());
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;

    const headerIdx = cells.findIndex((c) => c === '状态' || c.toLowerCase() === 'status');
    if (headerIdx >= 0) {
      statusCol = headerIdx;
      continue;
    }
    if (statusCol < 0 || statusCol >= cells.length) continue;
    const raw = cells[statusCol].replace(/[^A-Za-z]/g, '').toUpperCase();
    const bucket = STATUS_MAP[raw];
    if (!bucket) continue;
    summary.total++;
    summary[bucket]++;
  }
  return summary;
}

/** 读取并解析 docs/TASKS.md；文件不存在时返回全 0 */
export function summarizeTasksFile(docsDir: string): TaskSummary {
  try {
    return summarizeTasks(readFileSync(join(docsDir, 'TASKS.md'), 'utf8'));
  } catch {
    return emptySummary();
  }
}

function emptyTests(): TestsSummary {
  return { available: false, total: 0, passed: 0, failed: 0, generatedAt: null };
}

/** 读取 vitest JSON 结果摘要；只暴露总数，不暴露失败堆栈或内部路径 */
export function readTestsSummary(filePath: string): TestsSummary {
  try {
    const stat = statSync(filePath);
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      numTotalTests?: number;
      numPassedTests?: number;
      numFailedTests?: number;
      success?: boolean;
    };
    const passed = Number(parsed.numPassedTests ?? 0);
    const failed = Number(parsed.numFailedTests ?? 0);
    const total = Number(parsed.numTotalTests ?? passed + failed);
    return {
      available: true,
      total,
      passed,
      failed,
      generatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return emptyTests();
  }
}
