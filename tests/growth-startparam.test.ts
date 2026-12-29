import { describe, expect, it } from 'vitest';
import {
  SHARE_CHANNELS,
  START_PARAM_MAX_LENGTH,
  buildStartParam,
  isShareChannel,
  parseStartParam,
} from '@hash-play/shared-types';

const CODE = 'K7M2QX9A';

describe('parseStartParam · 邀请码 + 细分渠道', () => {
  it('解析「邀请码--渠道」', () => {
    expect(parseStartParam(`${CODE}--group`)).toEqual({ code: CODE, shareChannel: 'group' });
    expect(parseStartParam(`${CODE}--dm`)).toEqual({ code: CODE, shareChannel: 'dm' });
  });

  it('邀请码归一为大写、渠道归一为小写', () => {
    expect(parseStartParam('k7m2qx9a--DM')).toEqual({ code: CODE, shareChannel: 'dm' });
  });

  it('去掉首尾空白', () => {
    expect(parseStartParam(`  ${CODE}--story  `)).toEqual({ code: CODE, shareChannel: 'story' });
  });

  it('旧链接（无后缀）：渠道为 null，邀请码照常解析', () => {
    expect(parseStartParam(CODE)).toEqual({ code: CODE, shareChannel: null });
  });

  it('渠道不在白名单 → other，但邀请码不丢', () => {
    expect(parseStartParam(`${CODE}--xx`)).toEqual({ code: CODE, shareChannel: 'other' });
    expect(parseStartParam(`${CODE}--group--extra`)).toEqual({ code: CODE, shareChannel: 'other' });
  });

  it('只有分隔符没有渠道 → 渠道视为没写', () => {
    expect(parseStartParam(`${CODE}--`)).toEqual({ code: CODE, shareChannel: null });
  });

  it('邀请码非法 → code 为 null（应静默忽略），渠道仍按规则判定', () => {
    expect(parseStartParam('garbage--xx')).toEqual({ code: null, shareChannel: 'other' });
    expect(parseStartParam('garbage--group')).toEqual({ code: null, shareChannel: 'group' });
    expect(parseStartParam('garbage')).toEqual({ code: null, shareChannel: null });
  });

  it('空值 / 非字符串 → 全空', () => {
    for (const input of [null, undefined, '', '   ', 0, 123, {}, []]) {
      expect(parseStartParam(input)).toEqual({ code: null, shareChannel: null });
    }
  });

  it('超长参数整条忽略（防止异常 payload）', () => {
    const long = `${CODE}--${'group'.repeat(20)}`;
    expect(long.length).toBeGreaterThan(START_PARAM_MAX_LENGTH);
    expect(parseStartParam(long)).toEqual({ code: null, shareChannel: null });
  });

  it('所有白名单渠道都能解析回自身', () => {
    for (const channel of SHARE_CHANNELS) {
      expect(parseStartParam(`${CODE}--${channel}`)).toEqual({ code: CODE, shareChannel: channel });
    }
  });
});

describe('buildStartParam · 反向拼装', () => {
  it('带渠道拼出「邀请码--渠道」', () => {
    expect(buildStartParam(CODE, 'group')).toBe(`${CODE}--group`);
    expect(buildStartParam('k7m2qx9a', 'dm')).toBe(`${CODE}--dm`);
  });

  it('不带渠道时与旧链接完全一致', () => {
    expect(buildStartParam(CODE)).toBe(CODE);
    expect(buildStartParam(CODE, null)).toBe(CODE);
    expect(buildStartParam(CODE, undefined)).toBe(CODE);
  });

  it('渠道不在白名单时省略后缀', () => {
    expect(buildStartParam(CODE, 'wechat')).toBe(CODE);
    expect(buildStartParam(CODE, '')).toBe(CODE);
  });

  it('邀请码非法时抛错', () => {
    expect(() => buildStartParam('bad', 'dm')).toThrow(RangeError);
    expect(() => buildStartParam('', 'dm')).toThrow(RangeError);
  });

  it('拼装 → 解析 往返一致', () => {
    for (const channel of SHARE_CHANNELS) {
      const param = buildStartParam(CODE, channel);
      expect(parseStartParam(param)).toEqual({ code: CODE, shareChannel: channel });
      expect(param.length).toBeLessThanOrEqual(START_PARAM_MAX_LENGTH);
    }
  });
});

describe('isShareChannel', () => {
  it('只接受白名单字符串', () => {
    expect(isShareChannel('group')).toBe(true);
    expect(isShareChannel('other')).toBe(true);
    expect(isShareChannel('GROUP')).toBe(false);
    expect(isShareChannel('wechat')).toBe(false);
    expect(isShareChannel(null)).toBe(false);
  });
});
