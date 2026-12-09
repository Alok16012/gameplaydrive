import test from "node:test";
import assert from "node:assert/strict";
import { calculateGameCommission, calculatePrivateTableFee } from "../app/lib/commissionEngine.ts";

test("Part 3 Example: Teen Patti with 4 admins (100/200/300/400 -> 10/20/30/40, winner 900)", () => {
  const res = calculateGameCommission({
    gameId: "tp-ex-1",
    gameType: "teen-patti",
    commissionRate: 10,
    participants: [
      { playerId: "p1", adminId: "adminA", adminName: "Admin A", contribution: 100 },
      { playerId: "p2", adminId: "adminB", adminName: "Admin B", contribution: 200 },
      { playerId: "p3", adminId: "adminC", adminName: "Admin C", contribution: 300 },
      { playerId: "p4", adminId: "adminD", adminName: "Admin D", contribution: 400 },
    ],
  });

  assert.equal(res.totalEligiblePot, 1000);
  assert.equal(res.totalCommission, 100);
  assert.equal(res.grossWinnerPayout, 1000);
  assert.equal(res.netWinnerPayout, 900);

  const byAdmin = new Map(res.distributions.map((d) => [d.adminId, d.commissionAmount]));
  assert.equal(byAdmin.get("adminA"), 10);
  assert.equal(byAdmin.get("adminB"), 20);
  assert.equal(byAdmin.get("adminC"), 30);
  assert.equal(byAdmin.get("adminD"), 40);
  assert.equal(
    res.distributions.reduce((s, d) => s + d.commissionAmount, 0),
    res.totalCommission
  );
});

test("Players from a single admin: 100% of commission goes to that admin", () => {
  const res = calculateGameCommission({
    gameId: "r13-single",
    gameType: "rummy13",
    commissionRate: 10,
    participants: [
      { playerId: "p1", adminId: "adminA", contribution: 250 },
      { playerId: "p2", adminId: "adminA", contribution: 250 },
    ],
  });

  assert.equal(res.totalEligiblePot, 500);
  assert.equal(res.totalCommission, 50);
  assert.equal(res.netWinnerPayout, 450);
  assert.equal(res.distributions.length, 1);
  assert.equal(res.distributions[0].adminId, "adminA");
  assert.equal(res.distributions[0].commissionAmount, 50);
});

test("Multiple players from same admin + bots excluded + non-participating admin gets 0", () => {
  const res = calculateGameCommission({
    gameId: "r21-multi",
    gameType: "rummy21",
    commissionRate: 10,
    participants: [
      { playerId: "p1", adminId: "adminA", contribution: 150 },
      { playerId: "p2", adminId: "adminA", contribution: 250 },
      { playerId: "p3", adminId: "adminB", contribution: 600 },
      { playerId: "bot1", adminId: "botPool", contribution: 500, isBot: true },
      { playerId: "p4", adminId: "adminC", contribution: 0 },
    ],
  });

  assert.equal(res.totalEligiblePot, 1000);
  assert.equal(res.totalCommission, 100);
  const byAdmin = new Map(res.distributions.map((d) => [d.adminId, d.commissionAmount]));
  assert.equal(byAdmin.get("adminA"), 40);
  assert.equal(byAdmin.get("adminB"), 60);
  assert.equal(byAdmin.get("adminC"), undefined); // 0 contribution -> not credited
  assert.equal(byAdmin.get("botPool"), undefined);
});

test("Cancelled and refunded games generate zero commission", () => {
  const cancelled = calculateGameCommission({
    gameId: "tp-cancel",
    gameType: "teen-patti",
    commissionRate: 10,
    status: "cancelled",
    participants: [{ playerId: "p1", adminId: "adminA", contribution: 500 }],
  });
  assert.equal(cancelled.totalCommission, 0);
  assert.equal(cancelled.distributions.length, 0);

  const refunded = calculateGameCommission({
    gameId: "r13-refund",
    gameType: "rummy13",
    commissionRate: 10,
    status: "refunded",
    participants: [{ playerId: "p1", adminId: "adminA", contribution: 500 }],
  });
  assert.equal(refunded.totalCommission, 0);
  assert.equal(refunded.distributions.length, 0);
});

test("Rounding accuracy: Largest Remainder method preserves exact total commission", () => {
  const res = calculateGameCommission({
    gameId: "tp-round",
    gameType: "teen-patti",
    commissionRate: 10,
    participants: [
      { playerId: "p1", adminId: "adminA", contribution: 33 },
      { playerId: "p2", adminId: "adminB", contribution: 33 },
      { playerId: "p3", adminId: "adminC", contribution: 34 },
    ],
  });

  assert.equal(res.totalEligiblePot, 100);
  assert.equal(res.totalCommission, 10);
  const sumDistributed = res.distributions.reduce((s, d) => s + d.commissionAmount, 0);
  assert.equal(sumDistributed, 10);
});

test("Private Table Fees: fixed fee charged once on start, 0 if cancelled before start, percentage supported", () => {
  assert.equal(calculatePrivateTableFee({ mode: "fixed", value: 50, tableStarted: true }), 50);
  assert.equal(calculatePrivateTableFee({ mode: "fixed", value: 50, tableStarted: false }), 0);
  assert.equal(calculatePrivateTableFee({ mode: "percent", value: 5, baseStake: 1000, tableStarted: true }), 50);
});
