// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ErrorBoundary } from '@web/components/ErrorBoundary';
import i18n from '@web/i18n';

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('render boom');
  return <div data-testid="recovered">正常内容</div>;
}

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await i18n.changeLanguage('zh');
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  consoleErrorSpy.mockRestore();
});

describe('M5-F08 全局 ErrorBoundary', () => {
  it('渲染正常时透传子节点', () => {
    render(
      <ErrorBoundary>
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('recovered')).toHaveTextContent('正常内容');
    expect(screen.queryByTestId('error-boundary')).not.toBeInTheDocument();
  });

  it('子树渲染抛错时显示可重试兜底界面（不白屏），重试后恢复渲染', () => {
    const { rerender } = render(
      <ErrorBoundary>
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    const fallback = screen.getByTestId('error-boundary');
    expect(fallback).toHaveAttribute('role', 'alert');
    expect(fallback).toHaveTextContent('页面出了点问题');
    expect(fallback).toHaveTextContent('渲染时遇到意外错误');
    expect(screen.getByTestId('error-boundary-retry')).toHaveTextContent('重试');
    expect(screen.getByTestId('error-boundary-home')).toHaveAttribute('href', '/');
    expect(screen.queryByTestId('recovered')).not.toBeInTheDocument();

    // 故障恢复后点击重试：边界重置并重新渲染子树
    rerender(
      <ErrorBoundary>
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByTestId('error-boundary-retry'));
    expect(screen.getByTestId('recovered')).toHaveTextContent('正常内容');
    expect(screen.queryByTestId('error-boundary')).not.toBeInTheDocument();
  });

  it('重试后仍抛错时继续停留在兜底界面（不吞错、不崩溃）', () => {
    render(
      <ErrorBoundary>
        <Boom shouldThrow />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByTestId('error-boundary-retry'));
    expect(screen.getByTestId('error-boundary')).toHaveTextContent('页面出了点问题');
  });
});
