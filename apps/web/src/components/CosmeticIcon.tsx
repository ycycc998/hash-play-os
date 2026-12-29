import * as React from 'react';
import { isCosmeticAssetKey, type CosmeticType } from '@hash-play/shared-types';
import { cn } from '@web/lib/utils';

interface CosmeticIconProps {
  type: CosmeticType;
  assetKey: string;
  className?: string;
  title?: string;
}

const FRAME_COLORS: Record<string, string> = {
  frame_bronze: '#b45309',
  frame_silver: '#94a3b8',
  frame_gold: '#eab308',
  frame_neon: '#22d3ee',
};

const BADGE_COLORS: Record<string, string> = {
  badge_first_challenge: '#60a5fa',
  badge_veteran: '#f59e0b',
  badge_inviter: '#34d399',
  badge_level2: '#a78bfa',
  badge_hp100: '#f472b6',
  badge_collector: '#fb923c',
};

function AvatarGlyph({ assetKey }: { assetKey: string }) {
  if (assetKey === 'avatar_nova') {
    return (
      <>
        <circle cx="24" cy="24" r="22" fill="#312e81" />
        <path
          d="M24 10l3.6 8.4 9.1.8-6.9 6 2.1 8.9L24 29.6 16.1 34l2.1-8.9-6.9-6 9.1-.8z"
          fill="#fde68a"
        />
      </>
    );
  }
  if (assetKey === 'avatar_pixel') {
    return (
      <>
        <rect x="2" y="2" width="44" height="44" rx="8" fill="#0f172a" />
        <rect x="12" y="12" width="8" height="8" fill="#38bdf8" />
        <rect x="28" y="12" width="8" height="8" fill="#38bdf8" />
        <rect x="12" y="28" width="24" height="8" fill="#818cf8" />
      </>
    );
  }
  if (assetKey === 'avatar_leaf') {
    return (
      <>
        <circle cx="24" cy="24" r="22" fill="#064e3b" />
        <path d="M24 9c9 5 11 15 0 30-11-15-9-25 0-30z" fill="#4ade80" />
        <path d="M24 13v22" stroke="#065f46" strokeWidth="2" />
      </>
    );
  }
  return (
    <>
      <circle cx="24" cy="24" r="22" fill="#1d4ed8" />
      <circle cx="24" cy="19" r="7" fill="#dbeafe" />
      <path d="M11 40c2-8 7-11 13-11s11 3 13 11" fill="#dbeafe" />
    </>
  );
}

function FrameGlyph({ assetKey }: { assetKey: string }) {
  const color = FRAME_COLORS[assetKey] ?? '#94a3b8';
  return (
    <>
      <circle cx="24" cy="24" r="21" fill="none" stroke={color} strokeWidth="5" />
      {assetKey === 'frame_neon' && (
        <circle cx="24" cy="24" r="21" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" />
      )}
      {assetKey === 'frame_gold' && (
        <circle cx="24" cy="24" r="16" fill="none" stroke={color} strokeOpacity="0.55" strokeWidth="1.5" />
      )}
    </>
  );
}

function BadgeGlyph({ assetKey }: { assetKey: string }) {
  const color = BADGE_COLORS[assetKey] ?? '#60a5fa';
  const mark: Record<string, string> = {
    badge_first_challenge: '1',
    badge_veteran: 'V',
    badge_inviter: 'I',
    badge_level2: '2',
    badge_hp100: '100',
    badge_collector: 'C',
  };
  return (
    <>
      <circle cx="24" cy="20" r="15" fill={color} />
      <path d="M17 32l7 11 7-11z" fill={color} fillOpacity="0.75" />
      <text
        x="24"
        y="24"
        textAnchor="middle"
        fontSize={assetKey === 'badge_hp100' ? '15' : '17'}
        fontWeight="700"
        fill="#0f172a"
      >
        {mark[assetKey] ?? '•'}
      </text>
    </>
  );
}

/**
 * 只渲染 shared-types 白名单（COSMETIC_ASSET_KEYS）内的内置矢量装饰。
 * 任何外部 URL、未知键或跨类型键直接返回 null，绝不发起图片请求。
 */
export function CosmeticIcon({ type, assetKey, className, title }: CosmeticIconProps) {
  if (!isCosmeticAssetKey(type, assetKey)) return null;
  const label = title ?? assetKey;
  return (
    <svg
      viewBox="0 0 48 48"
      role="img"
      aria-label={label}
      data-cosmetic-type={type}
      data-cosmetic-asset={assetKey}
      className={cn('size-10 shrink-0', className)}
    >
      <title>{label}</title>
      {type === 'avatar' && <AvatarGlyph assetKey={assetKey} />}
      {type === 'frame' && <FrameGlyph assetKey={assetKey} />}
      {type === 'badge' && <BadgeGlyph assetKey={assetKey} />}
    </svg>
  );
}
