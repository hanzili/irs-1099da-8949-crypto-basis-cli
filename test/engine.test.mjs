import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEMO_PRESETS,
  formatSats,
  formatUsdCents,
  getPresetById,
  normalizeLedgerInput,
  parseCryptoCsvText,
  resolveAccountingScope,
  resolveCostBasisMethod,
  resolveFilingStatus,
  resolveTaxYear,
  runCryptoBasisEngine,
  toCents,
  toSats,
} from "../src/engine.mjs";
import {
  formatForm8949Csv,
  formatSampleGenericCsv,
  formatTxfCsv,
  toJsonString,
  txfCodeForBox,
} from "../src/formatters.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "cli.mjs");

const baseConfig = {
  taxpayerName: "Test Taxpayer",
  taxYear: 2025,
  accountingScope: "per_wallet",
  costBasisMethod: "HIFO",
  filingStatus: "single_or_mfj",
  shortTermTaxRatePct: 32,
  longTermTaxRatePct: 15,
  washSaleStressTest: false,
  safeHarborMethod: "global_allocation",
};

function runCli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

describe("1. Integer-Cent & 8-Decimal BigInt Satoshi Precision Math", () => {
  it("parses exact 8-decimal satoshis via string parsing without float drift", () => {
    assert.equal(toSats("0.12345678"), 12_345_678n);
    assert.equal(toSats(1.00000001), 100_000_001n);
    assert.equal(toSats("21000000"), 2_100_000_000_000_000n);
    assert.equal(formatSats(12_345_678n, 8), "0.12345678");
    assert.equal(toSats("-1.5"), 0n);
  });

  it("formats USD cents cleanly for positive and negative values", () => {
    assert.equal(toCents("11400.00"), 1_140_000);
    assert.equal(formatUsdCents(1_140_000), "$11,400.00");
    assert.equal(formatUsdCents(-300_000), "-$3,000.00");
  });

  it("conserves exact pennies across uneven 3-way partial lot disposals", () => {
    const txs = [
      {
        id: "B1",
        date: "2025-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.3,
        fiatValueCents: 1_000_001, // $10,000.01 (not divisible by 3)
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-02-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.1,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "S2",
        date: "2025-03-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.1,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "S3",
        date: "2025-04-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.1,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.totals.totalBasisCents, 1_000_001);
    assert.equal(res.totals.totalProceedsCents, 1_200_000);
    assert.equal(res.totals.netCapitalGainLossCents, 199_999);
    assert.equal(res.totals.reconciliationVarianceCents, 0);
    assert.equal(res.openLots.length, 0);
  });

  it("compares exact rational HIFO unit cost via BigInt without float rounding collisions", () => {
    const txs = [
      {
        id: "B1",
        date: "2025-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.3,
        fiatValueCents: 3_000_000,
        feeCents: 0,
      },
      {
        id: "B2",
        date: "2025-01-02",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.3,
        fiatValueCents: 3_000_001, // 1 cent higher total basis!
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-02-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.3,
        fiatValueCents: 3_100_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, {
      ...baseConfig,
      costBasisMethod: "HIFO",
    });
    assert.equal(res.allDisposals[0].costBasisCents, 3_000_001);
    assert.equal(res.allDisposals[0].gainLossCents, 99_999);
  });
});

describe("2. Per-Wallet vs Universal Pooling Isolation (Treas. Reg. §1.1012-1(h))", () => {
  it("isolates Coinbase lots from untouched Ledger Cold high-basis lots in Per-Wallet mode", () => {
    const preset = getPresetById("trader");
    const pwRes = runCryptoBasisEngine(preset.transactions, {
      ...preset.config,
      accountingScope: "per_wallet",
      costBasisMethod: "HIFO",
    });
    const univRes = runCryptoBasisEngine(preset.transactions, {
      ...preset.config,
      accountingScope: "universal",
      costBasisMethod: "HIFO",
    });

    const pwBtcDisp = pwRes.allDisposals.find((d) => d.asset === "BTC");
    assert.equal(pwBtcDisp.costBasisCents, 2_080_000);
    assert.equal(pwBtcDisp.originalLotWallet, "Coinbase");

    const univBtcDisp = univRes.allDisposals.find((d) => d.asset === "BTC");
    assert.equal(univBtcDisp.costBasisCents, 3_840_000);
    assert.equal(univBtcDisp.originalLotWallet, "Ledger Cold");

    assert.equal(pwRes.totals.perWalletVsUniversalGainDeltaCents, 1_760_000);
  });

  it("flags Missing Acquisition Lot ($0 fallback) when Per-Wallet sells asset held only in another wallet", () => {
    const txs = [
      {
        id: "B1",
        date: "2024-01-01",
        wallet: "Ledger Cold",
        type: "BUY",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 4_000_000,
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-05-01",
        wallet: "Kraken",
        type: "SELL",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 4_500_000,
        feeCents: 0,
      },
    ];
    const pwRes = runCryptoBasisEngine(txs, {
      ...baseConfig,
      accountingScope: "per_wallet",
    });
    assert.equal(pwRes.totals.missingLotDisposalCount, 1);
    assert.equal(pwRes.allDisposals[0].missingLotWarning, true);
    assert.equal(pwRes.allDisposals[0].costBasisCents, 0);
    assert.ok(pwRes.alerts.some((a) => a.code === "MISSING_ACQUISITION_LOT"));
  });
});

describe("3. FIFO vs HIFO vs LIFO 6-Way Matrix & Fee Rules", () => {
  it("computes exact $11,400.00 Per-Wallet HIFO vs FIFO gain reduction on Trader preset", () => {
    const preset = getPresetById("trader");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);
    assert.equal(res.totals.hifoVsFifoGainReductionCents, 1_140_000);
    assert.equal(res.comparisonMatrix.length, 6);
    assert.equal(res.totals.reconciliationVarianceCents, 0);
  });

  it("selects oldest lot for FIFO, highest unit cost for HIFO, and newest lot for LIFO", () => {
    const txs = [
      {
        id: "L1",
        date: "2024-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 200_000,
        feeCents: 0,
      },
      {
        id: "L2",
        date: "2024-06-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "L3",
        date: "2024-12-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 300_000,
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-03-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 350_000,
        feeCents: 0,
      },
    ];

    const fifo = runCryptoBasisEngine(txs, { ...baseConfig, costBasisMethod: "FIFO" });
    const hifo = runCryptoBasisEngine(txs, { ...baseConfig, costBasisMethod: "HIFO" });
    const lifo = runCryptoBasisEngine(txs, { ...baseConfig, costBasisMethod: "LIFO" });

    assert.equal(fifo.allDisposals[0].costBasisCents, 200_000);
    assert.equal(fifo.totals.netCapitalGainLossCents, 150_000);

    assert.equal(hifo.allDisposals[0].costBasisCents, 400_000);
    assert.equal(hifo.totals.netCapitalGainLossCents, -50_000);

    assert.equal(lifo.allDisposals[0].costBasisCents, 300_000);
    assert.equal(lifo.totals.netCapitalGainLossCents, 50_000);
  });

  it("includes BUY fee in cost basis and deducts SELL fee from net proceeds", () => {
    const txs = [
      {
        id: "B1",
        date: "2025-01-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 4_000_000,
        feeCents: 25_000,
      },
      {
        id: "S1",
        date: "2025-04-10",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 4_500_000,
        feeCents: 15_000,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.allDisposals[0].costBasisCents, 4_025_000);
    assert.equal(res.allDisposals[0].proceedsCents, 4_485_000);
    assert.equal(res.allDisposals[0].gainLossCents, 460_000);
  });
});

describe("4. Tax-Free Self-Transfers, Swaps & Holding Period Boundaries", () => {
  it("preserves 2021 acquisition date & basis across Coinbase -> Ledger -> Kraken transfers", () => {
    const preset = getPresetById("coldstorage");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);

    assert.equal(res.transfers.length, 4);
    assert.ok(res.transfers.every((t) => t.holdingPeriodPreserved));
    assert.equal(res.totals.totalTransferGasFeesCents, 5_400);

    assert.equal(res.allDisposals.length, 2);
    assert.equal(res.partIShortTerm.length, 0);
    assert.equal(res.partIILongTerm.length, 2);

    const btcSale = res.partIILongTerm.find((d) => d.asset === "BTC");
    assert.equal(btcSale.acquiredDate, "2021-05-20");
    assert.equal(btcSale.originalLotWallet, "Coinbase");
    assert.equal(btcSale.wallet, "Kraken");
    assert.equal(btcSale.box, "K");
    assert.equal(btcSale.fromSelfTransfer, true);
    assert.equal(btcSale.costBasisCents, 2_289_000);
    assert.equal(btcSale.proceedsCents, 5_385_000);
    assert.equal(btcSale.gainLossCents, 3_096_000);
  });

  it("handles partial wallet transfer leaving remaining lot in origin wallet", () => {
    const txs = [
      {
        id: "B1",
        date: "2022-05-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 4_000_000,
        feeCents: 0,
      },
      {
        id: "T1",
        date: "2025-02-01",
        wallet: "Coinbase",
        toWallet: "Ledger Cold",
        type: "TRANSFER",
        asset: "BTC",
        quantity: 0.4,
        fiatValueCents: 0,
        feeCents: 1_000,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.openLots.length, 2);
    const cbLot = res.openLots.find((l) => l.wallet === "Coinbase");
    const ldgLot = res.openLots.find((l) => l.wallet === "Ledger Cold");
    assert.equal(cbLot.remainingSats, 60_000_000n);
    assert.equal(cbLot.remainingBasisCents, 2_400_000);
    assert.equal(ldgLot.remainingSats, 40_000_000n);
    assert.equal(ldgLot.remainingBasisCents, 1_600_000);
    assert.equal(ldgLot.acquiredDate, "2022-05-01");
  });

  it("enforces exact <= 365 days Short-Term vs > 365 days Long-Term boundary", () => {
    const txs = [
      {
        id: "B1",
        date: "2024-03-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 2.0,
        fiatValueCents: 10_000_000,
        feeCents: 0,
      },
      {
        id: "S_365",
        date: "2025-03-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 6_000_000,
        feeCents: 0,
      },
      {
        id: "S_366",
        date: "2025-03-02",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 6_000_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.partIShortTerm.length, 1);
    assert.equal(res.partIShortTerm[0].holdingDays, 365);
    assert.equal(res.partIShortTerm[0].term, "short");
    assert.equal(res.partIILongTerm.length, 1);
    assert.equal(res.partIILongTerm[0].holdingDays, 366);
    assert.equal(res.partIILongTerm[0].term, "long");
  });

  it("handles crypto-to-crypto SWAP as taxable disposal + fresh FMV lot", () => {
    const txs = [
      {
        id: "B1",
        date: "2024-01-01",
        wallet: "MetaMask DeFi",
        type: "BUY",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "SW1",
        date: "2025-06-01",
        wallet: "MetaMask DeFi",
        type: "SWAP",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 700_000,
        feeCents: 2_000,
        receivedAsset: "SOL",
        receivedQuantity: 35.0,
        broker1099DA: "none",
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.allDisposals.length, 1);
    assert.equal(res.allDisposals[0].box, "L");
    assert.equal(res.allDisposals[0].gainLossCents, 298_000);
    const solLot = res.openLots.find((l) => l.asset === "SOL");
    assert.ok(solLot);
    assert.equal(solLot.remainingBasisCents, 700_000);
    assert.equal(solLot.remainingSats, 3_500_000_000n);
  });
});

describe("5. Staking / Airdrop / Mining Ordinary Income & Zero Double Taxation", () => {
  it("records Staking & Airdrop on Schedule 1 and prevents double taxation on disposal", () => {
    const preset = getPresetById("staker");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);

    assert.equal(res.totals.ordinaryIncomeSchedule1Cents, 471_000);
    assert.equal(res.totals.ordinaryIncomeScheduleCCents, 0);

    const jupDisp = res.allDisposals.find((d) => d.asset === "JUP");
    assert.equal(jupDisp.costBasisCents, 120_000);
    assert.equal(jupDisp.proceedsCents, 164_800);
    assert.equal(jupDisp.gainLossCents, 44_800);
  });

  it("classifies business MINING as Schedule C and hobby MINING as Schedule 1", () => {
    const txs = [
      {
        id: "M1",
        date: "2025-04-01",
        wallet: "Foundry Pool",
        type: "MINING",
        asset: "BTC",
        quantity: 0.05,
        fiatValueCents: 450_000,
        feeCents: 0,
        isBusinessMining: true,
      },
      {
        id: "M2",
        date: "2025-05-01",
        wallet: "Home Miner",
        type: "MINING",
        asset: "BTC",
        quantity: 0.01,
        fiatValueCents: 90_000,
        feeCents: 0,
        isBusinessMining: false,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.totals.ordinaryIncomeScheduleCCents, 450_000);
    assert.equal(res.totals.ordinaryIncomeSchedule1Cents, 90_000);
    assert.equal(res.openLots.length, 2);
  });
});

describe("6. Form 1099-DA 2025 vs 2026 Boxes G–L & Phantom Zero-Basis Alerts", () => {
  it("maps 2025 broker sales to Box H/K, flags phantom zero-basis & proceeds variance", () => {
    const preset = getPresetById("trader");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);

    assert.equal(res.totals.nonCovered1099DACount, 2);
    assert.equal(res.totals.nonCovered1099DABasisProtectedCents, 2_840_000);
    assert.ok(res.totals.phantomZeroBasisTaxSavedCents > 0);
    assert.ok(res.alerts.some((a) => a.code === "PHANTOM_ZERO_BASIS_1099DA"));
    assert.ok(res.alerts.some((a) => a.code === "PROCEEDS_1099DA_VARIANCE"));
  });

  it("maps 2026 same-broker post-2026 buys to Covered Box G and pre-2026 buys to Box K", () => {
    const txs = [
      {
        id: "OLD",
        date: "2024-06-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1.0,
        fiatValueCents: 300_000,
        feeCents: 0,
      },
      {
        id: "NEW26",
        date: "2026-02-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 5_000_000,
        feeCents: 0,
      },
      {
        id: "S_OLD",
        date: "2026-07-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 1.0,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "S_NEW",
        date: "2026-08-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 5_500_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, { ...baseConfig, taxYear: 2026 });
    const ethDisp = res.allDisposals.find((d) => d.asset === "ETH");
    const btcDisp = res.allDisposals.find((d) => d.asset === "BTC");

    assert.equal(ethDisp.broker1099DAStatus, "non_covered");
    assert.equal(ethDisp.box, "K");
    assert.equal(btcDisp.broker1099DAStatus, "covered");
    assert.equal(btcDisp.box, "G");
  });

  it("classifies 2026 transferred-in lot sold on Coinbase as Non-Covered Box H", () => {
    const txs = [
      {
        id: "B1",
        date: "2026-01-15",
        wallet: "Kraken",
        type: "BUY",
        asset: "BTC",
        quantity: 0.2,
        fiatValueCents: 2_000_000,
        feeCents: 0,
      },
      {
        id: "T1",
        date: "2026-02-01",
        wallet: "Kraken",
        toWallet: "Coinbase",
        type: "TRANSFER",
        asset: "BTC",
        quantity: 0.2,
        fiatValueCents: 0,
        feeCents: 500,
      },
      {
        id: "S1",
        date: "2026-04-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.2,
        fiatValueCents: 2_300_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, { ...baseConfig, taxYear: 2026 });
    assert.equal(res.allDisposals.length, 1);
    assert.equal(res.allDisposals[0].broker1099DAStatus, "non_covered");
    assert.equal(res.allDisposals[0].box, "H");
    assert.equal(res.allDisposals[0].fromSelfTransfer, true);
  });

  it("maps DeFi / self-custody sales exclusively to Box I (ST) and Box L (LT)", () => {
    const preset = getPresetById("staker");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);
    assert.ok(res.allDisposals.every((d) => d.box === "I" || d.box === "L"));
    assert.equal(res.totals.nonCovered1099DACount, 0);
  });

  it("respects explicit broker1099DA override even on non-broker wallet names", () => {
    const txs = [
      {
        id: "B1",
        date: "2025-01-01",
        wallet: "Custom Custody LLC",
        type: "BUY",
        asset: "BTC",
        quantity: 0.1,
        fiatValueCents: 900_000,
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-06-01",
        wallet: "Custom Custody LLC",
        type: "SELL",
        asset: "BTC",
        quantity: 0.1,
        fiatValueCents: 1_000_000,
        feeCents: 0,
        broker1099DA: "non_covered",
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.allDisposals[0].box, "H");
    assert.equal(res.allDisposals[0].is1099DABasisGap, true);
  });
});

describe("7. IRC §1211(b) $3,000 Loss Limit, Carryforward & 30-Day Wash-Sale Toggle", () => {
  it("applies $3,000 Single/MFJ cap and $1,500 MFS cap with exact carryforward", () => {
    const preset = getPresetById("tlh");
    const singleRes = runCryptoBasisEngine(preset.transactions, preset.config);
    assert.equal(singleRes.totals.netCapitalGainLossCents, -1_340_000);
    assert.equal(singleRes.totals.capitalLossDeductionCents, 300_000);
    assert.equal(singleRes.totals.capitalLossCarryforwardCents, 1_040_000);

    const mfsRes = runCryptoBasisEngine(preset.transactions, {
      ...preset.config,
      filingStatus: "mfs",
    });
    assert.equal(mfsRes.totals.capitalLossDeductionCents, 150_000);
    assert.equal(mfsRes.totals.capitalLossCarryforwardCents, 1_190_000);
  });

  it("enforces $0 spot wash-sale disallowance by default and models Code W when toggled ON", () => {
    const preset = getPresetById("tlh");
    const offRes = runCryptoBasisEngine(preset.transactions, {
      ...preset.config,
      washSaleStressTest: false,
    });
    assert.equal(offRes.totals.currentLawWashSaleDisallowedCents, 0);
    assert.equal(offRes.totals.stressTestWashSaleDisallowedCents, 880_000);
    assert.equal(offRes.washSaleTriggers.length, 1);
    assert.ok(offRes.allDisposals.every((d) => d.adjustmentCode === ""));

    const onRes = runCryptoBasisEngine(preset.transactions, {
      ...preset.config,
      washSaleStressTest: true,
    });
    const ethDisp = onRes.allDisposals.find((d) => d.asset === "ETH");
    assert.equal(ethDisp.adjustmentCode, "W");
    assert.equal(ethDisp.adjustmentCents, 880_000);
    assert.equal(ethDisp.gainLossCents, 0);
    assert.equal(onRes.totals.netCapitalGainLossCents, -460_000);
    assert.equal(onRes.totals.reconciliationVarianceCents, 0);
  });

  it("does NOT trigger 30-day wash-sale when replacement buy occurs 31 days later", () => {
    const txs = [
      {
        id: "B1",
        date: "2025-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 2,
        fiatValueCents: 700_000,
        feeCents: 0,
      },
      {
        id: "S1",
        date: "2025-06-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 2,
        fiatValueCents: 500_000,
        feeCents: 0,
      },
      {
        id: "B2",
        date: "2025-07-02", // 31 days later
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 2,
        fiatValueCents: 510_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, {
      ...baseConfig,
      washSaleStressTest: true,
    });
    assert.equal(res.washSaleTriggers.length, 0);
    assert.equal(res.totals.stressTestWashSaleDisallowedCents, 0);
    assert.equal(res.totals.netCapitalGainLossCents, -200_000);
  });

  it("nets Short-Term loss against Long-Term gain when estimating federal tax", () => {
    const txs = [
      {
        id: "B_LT",
        date: "2023-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1,
        fiatValueCents: 2_000_000,
        feeCents: 0,
      },
      {
        id: "S_LT",
        date: "2025-06-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1,
        fiatValueCents: 3_000_000,
        feeCents: 0,
      },
      {
        id: "B_ST",
        date: "2025-02-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 2,
        fiatValueCents: 800_000,
        feeCents: 0,
      },
      {
        id: "S_ST",
        date: "2025-07-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 2,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.totals.longTermGainLossCents, 1_000_000);
    assert.equal(res.totals.shortTermGainLossCents, -400_000);
    assert.equal(res.totals.netCapitalGainLossCents, 600_000);
    assert.equal(res.totals.estimatedCapitalGainsTaxCents, 90_000);
  });

  it("preserves exact ST-first vs LT carryforward split when both losses exist", () => {
    const txs = [
      {
        id: "B_LT",
        date: "2023-01-01",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1,
        fiatValueCents: 5_000_000,
        feeCents: 0,
      },
      {
        id: "S_LT",
        date: "2025-05-01",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1,
        fiatValueCents: 4_500_000,
        feeCents: 0,
      },
      {
        id: "B_ST",
        date: "2025-01-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 400_000,
        feeCents: 0,
      },
      {
        id: "S_ST",
        date: "2025-06-10",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 1,
        fiatValueCents: 200_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.totals.capitalLossDeductionCents, 300_000);
    assert.equal(res.totals.capitalLossCarryforwardCents, 400_000);
    assert.equal(res.totals.carryforwardShortTermCents, 0);
    assert.equal(res.totals.carryforwardLongTermCents, 400_000);
  });
});

describe("8. Chronological Edge Cases & All 4 Preset Zero-Drift Invariants", () => {
  it("orders same-day BUY before SELL regardless of input array order", () => {
    const txs = [
      {
        id: "SELL-FIRST",
        date: "2025-05-10",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 1.0,
        fiatValueCents: 350_000,
        feeCents: 0,
      },
      {
        id: "BUY-SECOND",
        date: "2025-05-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 1.0,
        fiatValueCents: 300_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.totals.missingLotDisposalCount, 0);
    assert.equal(res.totals.netCapitalGainLossCents, 50_000);
  });

  it("consumes prior-year disposals to build accurate 2025 opening lots", () => {
    const txs = [
      {
        id: "B2023",
        date: "2023-01-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 2_000_000,
        feeCents: 0,
      },
      {
        id: "B2024",
        date: "2024-01-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 4_500_000,
        feeCents: 0,
      },
      {
        id: "S2024",
        date: "2024-06-10",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 6_500_000,
        feeCents: 0,
      },
      {
        id: "S2025",
        date: "2025-06-10",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 9_500_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, {
      ...baseConfig,
      costBasisMethod: "FIFO",
      taxYear: 2025,
    });
    assert.equal(res.allDisposals.length, 1);
    assert.equal(res.allDisposals[0].disposedDate, "2025-06-10");
    assert.equal(res.allDisposals[0].costBasisCents, 4_500_000);
    assert.equal(res.allDisposals[0].gainLossCents, 5_000_000);
  });

  it("ignores future-year transactions when computing Tax Year 2025", () => {
    const txs = [
      {
        id: "B25",
        date: "2025-01-05",
        wallet: "Coinbase",
        type: "BUY",
        asset: "SOL",
        quantity: 10,
        fiatValueCents: 200_000,
        feeCents: 0,
      },
      {
        id: "S26",
        date: "2026-02-05",
        wallet: "Coinbase",
        type: "SELL",
        asset: "SOL",
        quantity: 10,
        fiatValueCents: 300_000,
        feeCents: 0,
      },
    ];
    const res25 = runCryptoBasisEngine(txs, { ...baseConfig, taxYear: 2025 });
    assert.equal(res25.allDisposals.length, 0);
    assert.equal(res25.openLots.length, 1);
  });

  it("splits a single disposal across ST and LT tax lots with exact tie-out", () => {
    const txs = [
      {
        id: "B1",
        date: "2023-05-01",
        wallet: "Kraken",
        type: "BUY",
        asset: "ETH",
        quantity: 1.5,
        fiatValueCents: 270_000,
        feeCents: 0,
      },
      {
        id: "B2",
        date: "2025-02-01",
        wallet: "Kraken",
        type: "BUY",
        asset: "ETH",
        quantity: 1.5,
        fiatValueCents: 480_000,
        feeCents: 0,
      },
      {
        id: "S_ALL",
        date: "2025-08-01",
        wallet: "Kraken",
        type: "SELL",
        asset: "ETH",
        quantity: 3.0,
        fiatValueCents: 1_050_000,
        feeCents: 0,
      },
    ];
    const res = runCryptoBasisEngine(txs, baseConfig);
    assert.equal(res.allDisposals.length, 2);
    assert.equal(res.partIShortTerm.length, 1);
    assert.equal(res.partIILongTerm.length, 1);
    assert.equal(res.totals.totalProceedsCents, 1_050_000);
    assert.equal(res.totals.totalBasisCents, 750_000);
    assert.equal(res.totals.netCapitalGainLossCents, 300_000);
    assert.equal(res.totals.reconciliationVarianceCents, 0);
  });

  it("handles empty ledger gracefully with zero NaN and $0.00 variance", () => {
    const res = runCryptoBasisEngine([], baseConfig);
    assert.equal(res.allDisposals.length, 0);
    assert.equal(res.openLots.length, 0);
    assert.equal(res.totals.netCapitalGainLossCents, 0);
    assert.equal(res.totals.reconciliationVarianceCents, 0);
    assert.equal(res.comparisonMatrix.length, 6);
  });

  for (const preset of DEMO_PRESETS) {
    it(`maintains exact $0.00 Form 8949 reconciliation & Box G-L tie-out for preset: ${preset.alias}`, () => {
      const res = runCryptoBasisEngine(preset.transactions, preset.config);
      assert.equal(res.totals.reconciliationVarianceCents, 0);
      assert.equal(res.comparisonMatrix.length, 6);
      const sumProceeds = res.boxSummaries.reduce((s, b) => s + b.proceedsCents, 0);
      const sumBasis = res.boxSummaries.reduce((s, b) => s + b.costBasisCents, 0);
      const sumGain = res.boxSummaries.reduce((s, b) => s + b.gainLossCents, 0);
      assert.equal(sumProceeds, res.totals.totalProceedsCents);
      assert.equal(sumBasis, res.totals.totalBasisCents);
      assert.equal(sumGain, res.totals.netCapitalGainLossCents);
    });
  }
});

describe("9. Multi-Exchange CSV Parser & Input Normalization", () => {
  it("parses Coinbase CSV with preamble metadata lines", () => {
    const csv = [
      "You can use this transaction report to inform your likely tax obligations",
      "Transactions",
      "User,Alex,12345",
      "Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes",
      "2025-02-10T14:22:00Z,Buy,BTC,0.25,80000,20000,20100,100,Bought 0.25 BTC",
      "2025-08-15T10:00:00Z,Sell,BTC,0.25,96000,24000,23900,100,Sold 0.25 BTC",
    ].join("\n");
    const out = parseCryptoCsvText(csv);
    assert.equal(out.format, "Coinbase");
    assert.equal(out.transactions.length, 2);
    assert.equal(out.transactions[0].type, "BUY");
    assert.equal(out.transactions[0].fiatValueCents, 2_000_000);
    assert.equal(out.transactions[0].feeCents, 10_000);
    assert.equal(out.transactions[1].type, "SELL");
  });

  it("parses Kraken CSV and normalizes XXBT / ETH.S tickers", () => {
    const csv = [
      "txid,refid,time,type,subtype,aclass,asset,amount,fee,balance,usd",
      "T1,R1,2025-03-01 12:00:00,trade,,currency,XXBT,0.5,25,0.5,42000",
      "T2,R2,2025-04-01 12:00:00,staking,,currency,ETH.S,0.2,0,0.2,600",
    ].join("\n");
    const out = parseCryptoCsvText(csv);
    assert.equal(out.format, "Kraken");
    assert.equal(out.transactions.length, 2);
    assert.equal(out.transactions[0].asset, "BTC");
    assert.equal(out.transactions[0].type, "BUY");
    assert.equal(out.transactions[1].asset, "ETH");
    assert.equal(out.transactions[1].type, "STAKING");
  });

  it("parses Binance.US CSV format", () => {
    const csv = [
      "Time,Category,Operation,Base Asset,Realized Amount For Base Asset,Quote Asset,Realized Amount For Quote Asset,Fee Asset,Realized Amount For Fee Asset",
      "2025-01-20 08:00:00,Spot Trading,Buy,SOL,50,USD,9000,USD,15",
    ].join("\n");
    const out = parseCryptoCsvText(csv);
    assert.equal(out.format, "Binance.US");
    assert.equal(out.transactions.length, 1);
    assert.equal(out.transactions[0].wallet, "Binance.US");
    assert.equal(out.transactions[0].asset, "SOL");
    assert.equal(out.transactions[0].fiatValueCents, 900_000);
  });

  it("parses Ledger Live CSV format", () => {
    const csv = [
      "Operation Date,Status,Currency Ticker,Operation Type,Operation Amount,Operation Fees,Account Name,Countervalue Ticker,Countervalue at Operation Date",
      "2025-03-10T10:00:00Z,Confirmed,BTC,OUT,0.5,0.0001,Ledger Cold Vault,USD,45000",
    ].join("\n");
    const out = parseCryptoCsvText(csv);
    assert.equal(out.format, "Ledger Live");
    assert.equal(out.transactions.length, 1);
    assert.equal(out.transactions[0].type, "TRANSFER");
    assert.equal(out.transactions[0].wallet, "Ledger Cold Vault");
  });

  it("parses Generic CSV with SWAP, TRANSFER & 1099-DA columns and round-trips preset CSV", () => {
    const preset = getPresetById("staker");
    const csv = formatSampleGenericCsv(preset);
    const out = parseCryptoCsvText(csv);
    assert.equal(out.format, "Generic CSV");
    assert.equal(out.transactions.length, preset.transactions.length);
    const swap = out.transactions.find((t) => t.type === "SWAP" && t.asset === "ETH");
    assert.equal(swap.receivedAsset, "USDC");
    assert.equal(swap.receivedQuantity, 7175);
  });

  it("returns warning and empty list on header-only CSV", () => {
    const out = parseCryptoCsvText("date,wallet,type,asset,qty,fmv_usd");
    assert.equal(out.transactions.length, 0);
    assert.ok(out.warnings.length > 0);
  });

  it("normalizes JSON arrays and dollar convenience fields (fiatValueUsd/feeUsd)", () => {
    const normalized = normalizeLedgerInput([
      {
        date: "2025-01-10",
        wallet: "Coinbase",
        type: "buy",
        asset: "btc",
        qty: 0.5,
        fiatValueUsd: 40000,
        feeUsd: 50,
      },
    ]);
    assert.equal(normalized.transactions[0].type, "BUY");
    assert.equal(normalized.transactions[0].asset, "BTC");
    assert.equal(normalized.transactions[0].fiatValueCents, 4_000_000);
    assert.equal(normalized.transactions[0].feeCents, 5_000);
    assert.equal(resolveCostBasisMethod("fifo"), "FIFO");
    assert.equal(resolveAccountingScope("wallet"), "per_wallet");
    assert.equal(resolveTaxYear("2026"), 2026);
    assert.equal(resolveFilingStatus("mfs"), "mfs");
  });
});

describe("10. Formatters (BigInt-Safe JSON, Form 8949 CSV & TXF-CSV)", () => {
  it("serializes BigInt satoshis safely via toJsonString without TypeError", () => {
    const preset = getPresetById("trader");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);
    const jsonStr = toJsonString(res);
    const parsed = JSON.parse(jsonStr);
    assert.equal(parsed.allDisposals[0].quantitySats, "40000000");
    assert.equal(parsed.totals.hifoVsFifoGainReductionCents, 1_140_000);
  });

  it("maps Form 8949 Boxes G-L to TurboTax/Drake TXF codes 321/711/712/323/713/714", () => {
    assert.equal(txfCodeForBox("G"), "321");
    assert.equal(txfCodeForBox("H"), "711");
    assert.equal(txfCodeForBox("I"), "712");
    assert.equal(txfCodeForBox("J"), "323");
    assert.equal(txfCodeForBox("K"), "713");
    assert.equal(txfCodeForBox("L"), "714");

    const preset = getPresetById("coldstorage");
    const res = runCryptoBasisEngine(preset.transactions, preset.config);
    const txf = formatTxfCsv(res);
    assert.match(txf, /Currency Name,Purchase Date,Cost Basis/);
    assert.match(txf, /Box K,Long-Term,713/);

    const csv8949 = formatForm8949Csv(res);
    assert.match(csv8949, /Disposal ID,Part,Form 8949 Box/);
    assert.match(csv8949, /Part II \(LT\),Box K/);
  });
});

describe("11. End-to-End CLI Subcommands, Formats & Exit-Code-2 CI Guardrails", () => {
  it("prints version with --version and usage help with --help", () => {
    const ver = runCli(["--version"]);
    assert.equal(ver.status, 0);
    assert.equal(ver.stdout.trim(), "1.0.0");

    const help = runCli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /cryptobasis\.hanzilla\.co/);
    assert.match(help.stdout, /--fail-on-phantom-1099da/);
  });

  it("runs --demo --json cleanly with valid BigInt-safe JSON output", () => {
    const out = runCli(["--demo", "--json"]);
    assert.equal(out.status, 0);
    const parsed = JSON.parse(out.stdout);
    assert.equal(parsed.config.costBasisMethod, "HIFO");
    assert.equal(parsed.totals.hifoVsFifoGainReductionCents, 1_140_000);
    assert.equal(parsed.totals.reconciliationVarianceCents, 0);
  });

  it("supports subcommands 8949, compare, 1099da, lots & sample in Markdown/CSV/TXF-CSV", () => {
    const r8949 = runCli(["8949", "--preset", "trader", "--txf-csv"]);
    assert.equal(r8949.status, 0);
    assert.match(r8949.stdout, /Box H,Short-Term,711/);

    const rCmp = runCli(["compare", "--preset", "trader", "--method", "fifo", "--scope", "universal"]);
    assert.equal(rCmp.status, 0);
    assert.match(rCmp.stdout, /6-Way Cost-Basis & Scope Comparison Matrix/);
    assert.match(rCmp.stdout, /\*\*FIFO\*\* ← ACTIVE/);

    const r1099 = runCli(["1099da", "--preset", "coldstorage", "--csv"]);
    assert.equal(r1099.status, 0);
    assert.match(r1099.stdout, /PHANTOM_ZERO_BASIS_1099DA/);

    const rLots = runCli(["lots", "--preset", "staker", "--json"]);
    assert.equal(rLots.status, 0);
    const lotsJson = JSON.parse(rLots.stdout);
    assert.equal(lotsJson.totalOrdinaryIncomeCents, 471_000);

    const rSample = runCli(["sample", "--preset", "tlh", "--csv"]);
    assert.equal(rSample.status, 0);
    assert.match(rSample.stdout, /^date,wallet,type,asset,qty,fmv_usd/m);
  });

  it("loads --input JSON and Coinbase CSV sample files and writes -o output file", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crypto-basis-test-"));
    const outFile = path.join(tmpDir, "coinbase-report.json");
    try {
      const csvRun = runCli([
        "--input",
        "samples/coinbase-2025-export.csv",
        "--method",
        "hifo",
        "--year",
        "2025",
        "--json",
        "-o",
        outFile,
      ]);
      assert.equal(csvRun.status, 0);
      assert.ok(fs.existsSync(outFile));
      const parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
      assert.equal(parsed.totals.ordinaryIncomeSchedule1Cents, 98_000);
      assert.equal(parsed.totals.reconciliationVarianceCents, 0);

      const jsonRun = runCli([
        "--input",
        "samples/active-btc-eth-trader.json",
        "--json",
      ]);
      assert.equal(jsonRun.status, 0);
      assert.equal(
        JSON.parse(jsonRun.stdout).totals.hifoVsFifoGainReductionCents,
        1_140_000
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("triggers exit code 2 for --fail-on-phantom-1099da on Trader (and 0 on DeFi Staker)", () => {
    const failRun = runCli(["--preset", "trader", "--fail-on-phantom-1099da"]);
    assert.equal(failRun.status, 2);

    const passRun = runCli(["--preset", "staker", "--fail-on-phantom-1099da"]);
    assert.equal(passRun.status, 0);
  });

  it("triggers exit code 2 for --fail-on-wash-sale on TLH (and 0 on Trader)", () => {
    const failRun = runCli(["--preset", "tlh", "--wash-sale", "--fail-on-wash-sale"]);
    assert.equal(failRun.status, 2);

    const passRun = runCli(["--preset", "trader", "--fail-on-wash-sale"]);
    assert.equal(passRun.status, 0);
  });

  it("triggers exit code 2 for --fail-on-missing-basis when Per-Wallet sells unsubstantiated asset", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crypto-basis-miss-"));
    const missFile = path.join(tmpDir, "missing-lot.json");
    try {
      fs.writeFileSync(
        missFile,
        JSON.stringify({
          config: { taxYear: 2025, accountingScope: "per_wallet" },
          transactions: [
            {
              id: "B1",
              date: "2024-01-01",
              wallet: "Ledger Cold",
              type: "BUY",
              asset: "BTC",
              quantity: 1,
              fiatValueCents: 4_000_000,
              feeCents: 0,
            },
            {
              id: "S1",
              date: "2025-05-01",
              wallet: "Kraken",
              type: "SELL",
              asset: "BTC",
              quantity: 0.5,
              fiatValueCents: 4_500_000,
              feeCents: 0,
            },
          ],
        })
      );
      const failRun = runCli(["--input", missFile, "--fail-on-missing-basis"]);
      assert.equal(failRun.status, 2);

      // Under Universal Pooling, Ledger lot covers Kraken -> exit 0!
      const univPass = runCli([
        "--input",
        missFile,
        "--scope",
        "universal",
        "--fail-on-missing-basis",
      ]);
      assert.equal(univPass.status, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
