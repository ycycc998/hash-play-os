import type { CampaignStatus } from '@hash-play/shared-types';

/** V0.5 文案上限与后端 schema 保持一致（feedback / campaign 纯文本 1–2000） */
export const FEEDBACK_MAX_LENGTH = 2000;
export const CAMPAIGN_TEXT_MAX = 2000;

/** 校验反馈/纯文本输入：trim 后 1–2000 字符，且不含除换行/制表符外的控制字符 */
export function validatePlainText(raw: string, maxLength = FEEDBACK_MAX_LENGTH): string | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (normalized.length < 1) return 'empty';
  if (normalized.length > maxLength) return 'too_long';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) return 'control';
  return null;
}

export const CAMPAIGN_STATUS_KEYS: Record<CampaignStatus, string> = {
  upcoming: 'campaigns.statusUpcoming',
  active: 'campaigns.statusActive',
  ended: 'campaigns.statusEnded',
};

export function formatRewardParts(campaign: {
  rewardHp: number;
  rewardXp: number;
  rewardCosmeticCode: string | null;
}): { hp: number; xp: number; cosmeticCode: string | null } {
  return {
    hp: Number.isFinite(campaign.rewardHp) ? campaign.rewardHp : 0,
    xp: Number.isFinite(campaign.rewardXp) ? campaign.rewardXp : 0,
    cosmeticCode: campaign.rewardCosmeticCode,
  };
}

export function hasReward(campaign: {
  rewardHp: number;
  rewardXp: number;
  rewardCosmeticCode: string | null;
}): boolean {
  return campaign.rewardHp > 0 || campaign.rewardXp > 0 || Boolean(campaign.rewardCosmeticCode);
}
