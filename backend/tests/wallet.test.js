import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { JsonStore } from './support/jsonStore.js';
import { WalletRepository } from '../src/modules/wallet/wallet.repository.js';
import { WalletService } from '../src/modules/wallet/wallet.service.js';
import { WALLET_REASONS } from '../src/constants/rescue.js';

let tempDir;
let wallet;

before(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-wallet-'));
  const store = new JsonStore(tempDir);
  wallet = new WalletService(new WalletRepository(store));
});

after(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('Zaykaa Credits ledger', () => {
  test('starts empty for a new customer', async () => {
    const result = await wallet.getWallet('usr_empty');
    assert.equal(result.balance, 0);
    assert.deepEqual(result.transactions, []);
  });

  test('credits and debits keep an auditable running balance', async () => {
    const credited = await wallet.credit({
      userId: 'usr_ledger',
      amount: 15000,
      reason: WALLET_REASONS.CANCELLATION_REFUND,
      orderId: 'ord_1',
    });
    assert.equal(credited.balance, 15000);
    assert.equal(credited.transaction.direction, 'credit');
    assert.equal(credited.transaction.balanceAfter, 15000);

    const debited = await wallet.debit({
      userId: 'usr_ledger',
      amount: 4000,
      reason: WALLET_REASONS.CHECKOUT_REDEMPTION,
      orderId: 'ord_2',
    });
    assert.equal(debited.balance, 11000);

    const snapshot = await wallet.getWallet('usr_ledger');
    assert.equal(snapshot.balance, 11000);
    assert.equal(snapshot.transactions.length, 2);
    // Newest first, and every entry carries the balance after it was applied.
    assert.equal(snapshot.transactions[0].direction, 'debit');
    assert.equal(snapshot.transactions[0].balanceAfter, 11000);
    assert.equal(snapshot.transactions[1].balanceAfter, 15000);
  });

  test('an idempotency key is never applied twice', async () => {
    const first = await wallet.credit({
      userId: 'usr_idem',
      amount: 10000,
      reason: WALLET_REASONS.RESCUE_BONUS,
      rescueOfferId: 'rso_1',
      idempotencyKey: 'rescue_bonus:rso_1',
    });
    const replay = await wallet.credit({
      userId: 'usr_idem',
      amount: 10000,
      reason: WALLET_REASONS.RESCUE_BONUS,
      rescueOfferId: 'rso_1',
      idempotencyKey: 'rescue_bonus:rso_1',
    });

    assert.equal(first.replayed, false);
    assert.equal(replay.replayed, true);
    assert.equal(replay.balance, 10000);

    const snapshot = await wallet.getWallet('usr_idem');
    assert.equal(snapshot.balance, 10000);
    assert.equal(snapshot.transactions.length, 1);
  });

  test('refuses to overdraw the balance', async () => {
    await wallet.credit({
      userId: 'usr_overdraw',
      amount: 5000,
      reason: WALLET_REASONS.CANCELLATION_REFUND,
    });

    await assert.rejects(
      () => wallet.debit({
        userId: 'usr_overdraw',
        amount: 6000,
        reason: WALLET_REASONS.CHECKOUT_REDEMPTION,
      }),
      (err) => err.code === 'INSUFFICIENT_CREDITS' && err.statusCode === 402
    );

    assert.equal(await wallet.getBalance('usr_overdraw'), 5000);
  });

  test('two simultaneous debits cannot spend the same credits', async () => {
    await wallet.credit({
      userId: 'usr_race',
      amount: 10000,
      reason: WALLET_REASONS.CANCELLATION_REFUND,
    });

    const results = await Promise.allSettled([
      wallet.debit({
        userId: 'usr_race',
        amount: 8000,
        reason: WALLET_REASONS.CHECKOUT_REDEMPTION,
        orderId: 'ord_a',
      }),
      wallet.debit({
        userId: 'usr_race',
        amount: 8000,
        reason: WALLET_REASONS.CHECKOUT_REDEMPTION,
        orderId: 'ord_b',
      }),
    ]);

    const fulfilled = results.filter((row) => row.status === 'fulfilled');
    const rejected = results.filter((row) => row.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'INSUFFICIENT_CREDITS');
    assert.equal(await wallet.getBalance('usr_race'), 2000);
  });

  test('rejects non-integer and non-positive amounts', async () => {
    await assert.rejects(
      () => wallet.credit({ userId: 'usr_bad', amount: 10.5, reason: WALLET_REASONS.RESCUE_BONUS }),
      (err) => err.code === 'VALIDATION_ERROR'
    );
    await assert.rejects(
      () => wallet.credit({ userId: 'usr_bad', amount: 0, reason: WALLET_REASONS.RESCUE_BONUS }),
      (err) => err.code === 'VALIDATION_ERROR'
    );
  });
});

// Tests: Credit balance, ledger audit trail, idempotency and race safety.
