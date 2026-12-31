import { createHash, createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureFlags, gameRounds } from '@hash-play/database';
import { authHeader, createTestApp, loginTelegram, type AuthedUser, type TestContext } from './helpers';

function rollFor(serverSeed: string, clientSeed: string, nonce: number): number {
  return (
    parseInt(
      createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`).digest('hex').slice(0, 8),
      16,
    ) % 10000
  );
}
const hashFor = (serverSeed: string) => createHash('sha256').update(serverSeed).digest('hex');

describe('V1.0 M4-B22 补齐 M2 verify / trace 篡改 false 分支集成测试', () => {
  let ctx: TestContext;
  let alice: AuthedUser;

  const call = (url: string, token?: string) =>
    ctx.bundle.app.inject({
      method: 'GET',
      url,
      headers: token ? authHeader(token) : {},
    });

  async function insertForged(input: {
    nonce: number;
    gameCode?: string;
    option?: string;
    serverSeed: string;
    serverSeedHash: string;
    clientSeed: string;
    roll: number;
    hit: boolean;
  }): Promise<string> {
    const [row] = await ctx.bundle.db
      .insert(gameRounds)
      .values({
        userId: alice.userId,
        gameCode: input.gameCode ?? 'parity',
        rulesVersion: 1,
        option: input.option ?? 'even',
        roll: input.roll,
        hit: input.hit,
        clientSeed: input.clientSeed,
        serverSeed: input.serverSeed,
        serverSeedHash: input.serverSeedHash,
        nonce: input.nonce,
        idempotencyKey: null,
      })
      .returning();
    return row!.id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 630001, username: 'tamper', first_name: 'Tamper' });
    // 打开赛车 flag 以覆盖 trace 篡改分支
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled: true, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.games.racing'));
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('篡改 serverSeedHash：hashMatches=false、rollMatches/resultMatches 仍按字段复算、valid=false', async () => {
    const serverSeed = 'a'.repeat(64);
    const clientSeed = 'seed';
    const nonce = 101;
    const roll = rollFor(serverSeed, clientSeed, nonce);
    const hit = roll % 2 === 0;
    const id = await insertForged({
      nonce,
      serverSeed,
      serverSeedHash: 'b'.repeat(64),
      clientSeed,
      roll,
      hit,
    });
    const res = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      hashMatches: false,
      rollMatches: true,
      resultMatches: true,
      valid: false,
      computedRoll: roll,
    });
  });

  it('篡改 serverSeed（clientSeed 不变）：hashMatches=false 且 rollMatches=false', async () => {
    const serverSeed = 'c'.repeat(64);
    const clientSeed = 'seed';
    const nonce = 102;
    const originalRoll = rollFor(serverSeed, clientSeed, nonce);
    const id = await insertForged({
      nonce,
      serverSeed: 'd'.repeat(64),
      serverSeedHash: hashFor('d'.repeat(64)),
      clientSeed,
      roll: originalRoll,
      hit: originalRoll % 2 === 0,
    });
    const res = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(res.json()).toMatchObject({ hashMatches: true, rollMatches: false, valid: false });
  });

  it('篡改 roll：hashMatches=true、rollMatches=false、valid=false', async () => {
    const serverSeed = 'e'.repeat(64);
    const clientSeed = 'seed';
    const nonce = 103;
    const computed = rollFor(serverSeed, clientSeed, nonce);
    const id = await insertForged({
      nonce,
      serverSeed,
      serverSeedHash: hashFor(serverSeed),
      clientSeed,
      roll: (computed + 1) % 10000,
      hit: computed % 2 === 0,
    });
    const res = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(res.json()).toMatchObject({ hashMatches: true, rollMatches: false, valid: false });
  });

  it('篡改 hit：hash/roll 一致但 resultMatches=false、valid=false', async () => {
    const serverSeed = 'f'.repeat(64);
    const clientSeed = 'seed';
    const nonce = 104;
    const computed = rollFor(serverSeed, clientSeed, nonce);
    const id = await insertForged({
      nonce,
      serverSeed,
      serverSeedHash: hashFor(serverSeed),
      clientSeed,
      roll: computed,
      hit: computed % 2 !== 0,
    });
    const res = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(res.json()).toMatchObject({ hashMatches: true, rollMatches: true, resultMatches: false, valid: false });
  });

  it('篡改 clientSeed：rollMatches=false、valid=false', async () => {
    const serverSeed = '1'.repeat(64);
    const nonce = 105;
    const originalRoll = rollFor(serverSeed, 'seed', nonce);
    const id = await insertForged({
      nonce,
      serverSeed,
      serverSeedHash: hashFor(serverSeed),
      clientSeed: 'tampered-seed',
      roll: originalRoll,
      hit: originalRoll % 2 === 0,
    });
    const res = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(res.json()).toMatchObject({ hashMatches: true, rollMatches: false, valid: false });
  });

  it('哈希赛车 trace 篡改：valid=false（hash/roll 不一致）', async () => {
    const serverSeed = '2'.repeat(64);
    const clientSeed = 'seed';
    const nonce = 106;
    const roll = rollFor(serverSeed, clientSeed, nonce);
    const id = await insertForged({
      nonce,
      gameCode: 'hash-racing',
      option: 'track_1',
      serverSeed,
      serverSeedHash: hashFor(serverSeed),
      clientSeed,
      roll: (roll + 1) % 10000,
      hit: false,
    });
    const trace = await call(`/api/games/racing/rounds/${id}/trace`, alice.token);
    expect(trace.statusCode).toBe(200);
    expect(trace.json()).toMatchObject({ valid: false });
    const verify = await call(`/api/games/rounds/${id}/verify`, alice.token);
    expect(verify.json().valid).toBe(false);
  });
});
