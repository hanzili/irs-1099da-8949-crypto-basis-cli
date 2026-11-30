/**
 * Zero-dependency, 100% offline 2025/2026 IRS Form 1099-DA & Form 8949
 * Crypto Cost-Basis Engine (ESM).
 *
 * Exact integer-cent & 8-decimal BigInt satoshi mirror of CryptoCostBasisSheet
 * (https://cryptobasis.hanzilla.co):
 *  - Treas. Reg. §1.1012-1(h) & Rev. Proc. 2024-28 Per-Wallet / Per-Account isolation
 *    + legacy Universal Pooling comparison toggle
 *  - Simultaneous 6-way FIFO / HIFO (Specific ID) / LIFO comparison matrix
 *  - Tax-free wallet-to-wallet self-transfers preserving original acquisition date & basis
 *  - Crypto-to-crypto swaps (taxable disposal + new FMV lot)
 *  - Staking, Airdrop & Mining ordinary income (Schedule 1 Line 8z / Schedule C) + new lot
 *  - Form 8949 Part I (ST <= 365d) & Part II (LT > 365d), Boxes G–L
 *  - 2025 non-covered Form 1099-DA phantom zero-basis trap detector & proceeds variance audit
 *  - IRC §1211(b) $3,000 ($1,500 MFS) capital loss cap & ST-first carryforward split
 *  - Optional 30-day crypto wash-sale stress-test toggle (Code W)
 *  - Multi-exchange CSV parser (Coinbase, Kraken, Binance.US, Ledger Live, Generic CSV)
 */

export const SATS_PER_UNIT = 100_000_000n;
export const MS_PER_DAY = 86_400_000;

export const BROKER_WALLET_PATTERNS = [
  "coinbase",
  "kraken",
  "binance",
  "gemini",
  "robinhood",
  "paypal",
  "venmo",
  "cash app",
  "cashapp",
  "uphold",
  "bitstamp",
  "crypto.com",
  "river",
  "swan",
  "fidelity",
];

export const DEFAULT_CONFIG = Object.freeze({
  taxpayerName: "Individual Taxpayer (Form 1040)",
  taxYear: 2025,
  accountingScope: "per_wallet",
  costBasisMethod: "HIFO",
  filingStatus: "single_or_mfj",
  shortTermTaxRatePct: 32,
  longTermTaxRatePct: 15,
  washSaleStressTest: false,
  safeHarborMethod: "global_allocation",
});

/**
 * Exact string-based decimal parser into 8-decimal integer satoshis (BigInt).
 * Zero floating-point drift.
 */
export function toSats(qty) {
  if (typeof qty === "bigint") {
    return qty > 0n ? qty : 0n;
  }
  if (typeof qty === "number") {
    if (!Number.isFinite(qty) || qty <= 0) return 0n;
    const fixed = qty.toFixed(8);
    return toSats(fixed);
  }
  const clean = String(qty || "")
    .trim()
    .replace(/,/g, "");
  if (!clean || clean.startsWith("-")) return 0n;
  const parts = clean.split(".");
  const wholeStr = (parts[0] || "0").replace(/\D/g, "") || "0";
  const fracRaw = (parts[1] || "").replace(/\D/g, "");
  const fracPadded = (fracRaw + "00000000").slice(0, 8);
  return BigInt(wholeStr) * SATS_PER_UNIT + BigInt(fracPadded);
}

export function fromSats(sats) {
  return Number(sats) / 1e8;
}

export function formatSats(sats, maxDecimals = 6) {
  const big = typeof sats === "bigint" ? sats : toSats(sats);
  const neg = big < 0n;
  const abs = neg ? -big : big;
  const whole = abs / SATS_PER_UNIT;
  const frac = (abs % SATS_PER_UNIT).toString().padStart(8, "0");
  const sliced = frac.slice(0, Math.min(8, Math.max(2, maxDecimals)));
  const trimmed = sliced.replace(/0+$/, "");
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const out = trimmed.length > 0 ? `${formattedWhole}.${trimmed}` : formattedWhole;
  return neg ? `-${out}` : out;
}

export function toCents(usd) {
  const num =
    typeof usd === "number"
      ? usd
      : parseFloat(String(usd || "0").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function formatUsdCents(cents) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const dStr = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const cStr = rem.toString().padStart(2, "0");
  return `${neg ? "-" : ""}$${dStr}.${cStr}`;
}

export function parseDateMs(dateStr) {
  const trimmed = String(dateStr || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return Date.parse(`${trimmed}T12:00:00Z`);
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Date.parse("2025-01-01T12:00:00Z");
}

export function extractIsoDate(dateStr) {
  const ms = parseDateMs(dateStr);
  return new Date(ms).toISOString().slice(0, 10);
}

export function extractYear(dateStr) {
  return Number(extractIsoDate(dateStr).slice(0, 4));
}

export function normalizeWallet(wallet) {
  const w = String(wallet || "").trim();
  return w || "Default Wallet";
}

export function normalizeAsset(asset) {
  const a = String(asset || "")
    .trim()
    .toUpperCase();
  return a || "BTC";
}

export function isBrokeredWallet(wallet) {
  const lower = String(wallet || "").toLowerCase();
  return BROKER_WALLET_PATTERNS.some((p) => lower.includes(p));
}

export function resolveCostBasisMethod(raw) {
  const s = String(raw || "HIFO").trim().toUpperCase();
  if (s === "FIFO" || s === "HIFO" || s === "LIFO") return s;
  throw new Error(`Unsupported --method "${raw}". Expected fifo, hifo, or lifo.`);
}

export function resolveAccountingScope(raw) {
  const s = String(raw || "per_wallet")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  if (s === "wallet" || s === "per_wallet" || s === "perwallet") {
    return "per_wallet";
  }
  if (s === "universal" || s === "pool" || s === "universal_pooling") {
    return "universal";
  }
  throw new Error(
    `Unsupported --scope "${raw}". Expected wallet (per_wallet) or universal.`
  );
}

export function resolveTaxYear(raw) {
  const n = Number(raw);
  if (n === 2025 || n === 2026) return n;
  throw new Error(`Unsupported --year "${raw}". Expected 2025 or 2026.`);
}

export function resolveFilingStatus(raw) {
  const s = String(raw || "single_or_mfj")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  if (s === "mfs" || s === "married_filing_separately") return "mfs";
  if (s === "single" || s === "mfj" || s === "single_or_mfj") {
    return "single_or_mfj";
  }
  throw new Error(
    `Unsupported --filing-status "${raw}". Expected single, mfj, single_or_mfj, or mfs.`
  );
}

/**
 * Proportional BigInt allocation with half-up integer rounding.
 * Guarantees exact cent conservation when combined with remainder assignment on final consume.
 */
function allocateCents(partSats, totalSats, totalCents) {
  if (totalSats <= 0n || partSats <= 0n) return 0;
  if (partSats >= totalSats) return totalCents;
  const sign = totalCents < 0 ? -1n : 1n;
  const absTotal = BigInt(Math.abs(totalCents));
  const num = partSats * absTotal + totalSats / 2n;
  return Number(sign * (num / totalSats));
}

/**
 * Exact BigInt unit-cost comparison: returns positive if lotB has higher unit cost than lotA.
 */
function compareUnitCostDesc(a, b) {
  const left = BigInt(a.remainingBasisCents) * b.remainingSats;
  const right = BigInt(b.remainingBasisCents) * a.remainingSats;
  if (right > left) return 1;
  if (right < left) return -1;
  return a.acquiredMs - b.acquiredMs;
}

function txOrderRank(type) {
  if (
    type === "BUY" ||
    type === "STAKING" ||
    type === "AIRDROP" ||
    type === "MINING"
  ) {
    return 1;
  }
  if (type === "TRANSFER") return 2;
  return 3; // SWAP, SELL
}

function resolve1099DAStatus(tx, lotOriginalWallet, lotAcquiredDate, taxYear) {
  const mode = tx.broker1099DA || "auto";
  if (mode === "covered" || mode === "non_covered" || mode === "none") {
    return mode;
  }
  const wallet = normalizeWallet(tx.wallet);
  if (!isBrokeredWallet(wallet)) {
    return "none";
  }
  // 2025 is IRS Form 1099-DA Transition Year: brokers report Gross Proceeds ONLY (Box 1g blank / non-covered).
  // 2026+: brokered acquisitions purchased on/after 2026-01-01 at the same broker are covered.
  if (
    taxYear >= 2026 &&
    lotAcquiredDate >= "2026-01-01" &&
    lotOriginalWallet.toLowerCase() === wallet.toLowerCase()
  ) {
    return "covered";
  }
  return "non_covered";
}

function mapForm8949Box(term, status) {
  if (term === "short") {
    if (status === "covered") return "G";
    if (status === "non_covered") return "H";
    return "I";
  }
  if (status === "covered") return "J";
  if (status === "non_covered") return "K";
  return "L";
}

function estimateTaxOnGains(stGainCents, ltGainCents, stRatePct, ltRatePct) {
  const net = stGainCents + ltGainCents;
  if (net <= 0) return 0;
  // Netting rules: ST losses offset LT gains, LT losses offset ST gains
  let taxableSt = stGainCents;
  let taxableLt = ltGainCents;
  if (taxableSt < 0 && taxableLt > 0) {
    taxableLt = Math.max(0, taxableLt + taxableSt);
    taxableSt = 0;
  } else if (taxableLt < 0 && taxableSt > 0) {
    taxableSt = Math.max(0, taxableSt + taxableLt);
    taxableLt = 0;
  }
  const stTax = Math.round(Math.max(0, taxableSt) * (stRatePct / 100));
  const ltTax = Math.round(Math.max(0, taxableLt) * (ltRatePct / 100));
  return stTax + ltTax;
}

function executeSinglePass(transactions, config, scope, method) {
  // Filter transactions up to config.taxYear and sort chronologically with deterministic tie-breaking
  const indexed = transactions
    .map((tx, idx) => ({
      tx,
      idx,
      ms: parseDateMs(tx.date),
      dateIso: extractIsoDate(tx.date),
      year: extractYear(tx.date),
    }))
    .filter((entry) => entry.year <= config.taxYear)
    .sort((a, b) => {
      if (a.ms !== b.ms) return a.ms - b.ms;
      const rA = txOrderRank(a.tx.type);
      const rB = txOrderRank(b.tx.type);
      if (rA !== rB) return rA - rB;
      return a.idx - b.idx;
    });

  const lots = [];
  const disposals = [];
  const ordinaryIncome = [];
  const transfers = [];
  const alerts = [];
  const acquisitionEvents = [];

  let lotSeq = 1;
  let dispSeq = 1;

  const selectCandidateLots = (wallet, asset) => {
    const matching = lots.filter(
      (l) =>
        l.remainingSats > 0n &&
        l.asset === asset &&
        (scope === "universal" ||
          l.wallet.toLowerCase() === wallet.toLowerCase())
    );
    if (method === "FIFO") {
      return matching.sort((a, b) => a.acquiredMs - b.acquiredMs);
    }
    if (method === "LIFO") {
      return matching.sort((a, b) => b.acquiredMs - a.acquiredMs);
    }
    // HIFO: Highest unit cost first
    return matching.sort(compareUnitCostDesc);
  };

  for (const entry of indexed) {
    const { tx, ms, dateIso, year } = entry;
    const wallet = normalizeWallet(tx.wallet);
    const asset = normalizeAsset(tx.asset);
    const qtySats = toSats(tx.quantity);
    const fiatCents = Math.max(0, Math.round(tx.fiatValueCents || 0));
    const feeCents = Math.max(0, Math.round(tx.feeCents || 0));

    if (qtySats <= 0n) continue;

    if (tx.type === "BUY") {
      const totalBasis = fiatCents + feeCents;
      lots.push({
        lotId: `LOT-${lotSeq++}`,
        wallet,
        originalWallet: wallet,
        asset,
        acquiredDate: dateIso,
        acquiredMs: ms,
        originalSats: qtySats,
        remainingSats: qtySats,
        originalBasisCents: totalBasis,
        remainingBasisCents: totalBasis,
        sourceType: "BUY",
        sourceTxId: tx.id,
        transferredCount: 0,
      });
      acquisitionEvents.push({
        txId: tx.id,
        asset,
        wallet,
        dateIso,
        ms,
        sats: qtySats,
      });
      continue;
    }

    if (
      tx.type === "STAKING" ||
      tx.type === "AIRDROP" ||
      tx.type === "MINING"
    ) {
      // FMV at receipt = Ordinary Income AND new cost basis lot (prevents double taxation!)
      const basisCents = fiatCents;
      lots.push({
        lotId: `LOT-${lotSeq++}`,
        wallet,
        originalWallet: wallet,
        asset,
        acquiredDate: dateIso,
        acquiredMs: ms,
        originalSats: qtySats,
        remainingSats: qtySats,
        originalBasisCents: basisCents,
        remainingBasisCents: basisCents,
        sourceType: tx.type,
        sourceTxId: tx.id,
        transferredCount: 0,
      });
      acquisitionEvents.push({
        txId: tx.id,
        asset,
        wallet,
        dateIso,
        ms,
        sats: qtySats,
      });
      if (year === config.taxYear) {
        const isSchedC = tx.type === "MINING" && tx.isBusinessMining !== false;
        ordinaryIncome.push({
          id: `INC-${tx.id}`,
          txId: tx.id,
          date: dateIso,
          wallet,
          asset,
          quantitySats: qtySats,
          type: tx.type,
          fmvCents: basisCents,
          createdLotBasisCents: basisCents,
          irsSchedule: isSchedC ? "Schedule C" : "Schedule 1 (Line 8z)",
          notes: tx.notes || `${tx.type} receipt FMV creates new tax lot basis`,
        });
      }
      continue;
    }

    if (tx.type === "TRANSFER") {
      // Tax-Free Wallet-to-Wallet Transfer: preserves original acquisition date & cost basis!
      const destWallet = normalizeWallet(tx.toWallet || `${wallet} Cold`);
      const candidates = selectCandidateLots(wallet, asset);
      let remToMove = qtySats;
      let preservedBasis = 0;
      let earliestDate = dateIso;
      let lotsMoved = 0;

      for (const lot of candidates) {
        if (remToMove <= 0n) break;
        const takeSats =
          lot.remainingSats <= remToMove ? lot.remainingSats : remToMove;
        const movedBasis =
          takeSats === lot.remainingSats
            ? lot.remainingBasisCents
            : allocateCents(takeSats, lot.remainingSats, lot.remainingBasisCents);

        lot.remainingSats -= takeSats;
        lot.remainingBasisCents -= movedBasis;
        remToMove -= takeSats;
        preservedBasis += movedBasis;
        if (lot.acquiredDate < earliestDate) {
          earliestDate = lot.acquiredDate;
        }
        lotsMoved++;

        lots.push({
          lotId: `LOT-${lotSeq++}`,
          wallet: destWallet,
          originalWallet: lot.originalWallet,
          asset,
          acquiredDate: lot.acquiredDate,
          acquiredMs: lot.acquiredMs,
          originalSats: takeSats,
          remainingSats: takeSats,
          originalBasisCents: movedBasis,
          remainingBasisCents: movedBasis,
          sourceType: lot.sourceType,
          sourceTxId: lot.sourceTxId,
          transferredCount: lot.transferredCount + 1,
        });
      }

      const missingSourceLots = remToMove > 0n;
      if (missingSourceLots) {
        // Record unsubstantiated transferred quantity with $0 basis so wallet inventory matches
        lots.push({
          lotId: `LOT-${lotSeq++}`,
          wallet: destWallet,
          originalWallet: wallet,
          asset,
          acquiredDate: dateIso,
          acquiredMs: ms,
          originalSats: remToMove,
          remainingSats: remToMove,
          originalBasisCents: 0,
          remainingBasisCents: 0,
          sourceType: "TRANSFER",
          sourceTxId: tx.id,
          transferredCount: 1,
        });
      }

      transfers.push({
        id: `XFER-${tx.id}`,
        txId: tx.id,
        date: dateIso,
        asset,
        quantitySats: qtySats,
        fromWallet: wallet,
        toWallet: destWallet,
        preservedBasisCents: preservedBasis,
        earliestAcquiredDate: earliestDate,
        gasFeeCents: feeCents,
        lotsTransferred: lotsMoved,
        holdingPeriodPreserved: !missingSourceLots && lotsMoved > 0,
        missingSourceLots,
      });

      if (!missingSourceLots && lotsMoved > 0) {
        alerts.push({
          id: `ALT-XFER-${tx.id}`,
          severity: "info",
          code: "SELF_TRANSFER_PRESERVED",
          wallet: destWallet,
          asset,
          txId: tx.id,
          title: `Tax-Free Transfer Preserved (${wallet} → ${destWallet})`,
          detail: `Moved ${formatSats(qtySats)} ${asset} with ${formatUsdCents(
            preservedBasis
          )} original basis and earliest acquired date ${earliestDate} intact (gas fee ${formatUsdCents(
            feeCents
          )} logged).`,
          dollarImpactCents: preservedBasis,
        });
      }
      continue;
    }

    if (tx.type === "SELL" || tx.type === "SWAP") {
      // Net proceeds = FMV - disposal fee (IRS Pub. 551 selling expense deduction)
      const totalNetProceedsCents = Math.max(0, fiatCents - feeCents);
      const candidates = selectCandidateLots(wallet, asset);
      let remToDispose = qtySats;
      let proceedsRemaining = totalNetProceedsCents;

      // Broker 1099-DA variance check if user supplied brokerReportedProceedsCents
      if (
        year === config.taxYear &&
        typeof tx.brokerReportedProceedsCents === "number" &&
        Math.abs(tx.brokerReportedProceedsCents - totalNetProceedsCents) > 100
      ) {
        const diff = tx.brokerReportedProceedsCents - totalNetProceedsCents;
        alerts.push({
          id: `ALT-VAR-${tx.id}`,
          severity: "warning",
          code: "PROCEEDS_1099DA_VARIANCE",
          wallet,
          asset,
          txId: tx.id,
          title: `Form 1099-DA Gross Proceeds Variance on ${wallet}`,
          detail: `Broker 1099-DA reported ${formatUsdCents(
            tx.brokerReportedProceedsCents
          )} vs ledger net proceeds ${formatUsdCents(
            totalNetProceedsCents
          )} (variance ${formatUsdCents(diff)} — often caused by exchange trading fees).`,
          dollarImpactCents: Math.abs(diff),
        });
      }

      for (const lot of candidates) {
        if (remToDispose <= 0n) break;
        const takeSats =
          lot.remainingSats <= remToDispose ? lot.remainingSats : remToDispose;
        const basisAllocated =
          takeSats === lot.remainingSats
            ? lot.remainingBasisCents
            : allocateCents(takeSats, lot.remainingSats, lot.remainingBasisCents);

        const proceedsAllocated =
          takeSats === remToDispose
            ? proceedsRemaining
            : allocateCents(takeSats, qtySats, totalNetProceedsCents);

        lot.remainingSats -= takeSats;
        lot.remainingBasisCents -= basisAllocated;
        remToDispose -= takeSats;
        proceedsRemaining -= proceedsAllocated;

        if (year === config.taxYear) {
          const holdingDays = Math.max(
            0,
            Math.floor((ms - lot.acquiredMs) / MS_PER_DAY)
          );
          // IRS Rule: Held 1 year or less (<= 365 days) = Short-Term; More than 1 year (> 365 days) = Long-Term
          const term = holdingDays > 365 ? "long" : "short";
          const status1099DA = resolve1099DAStatus(
            tx,
            lot.originalWallet,
            lot.acquiredDate,
            config.taxYear
          );
          const box = mapForm8949Box(term, status1099DA);
          const gainLossCents = proceedsAllocated - basisAllocated;
          const is1099DABasisGap =
            status1099DA === "non_covered" && basisAllocated > 0;
          const applicableRate =
            term === "long"
              ? config.longTermTaxRatePct / 100
              : config.shortTermTaxRatePct / 100;
          const phantomTaxSaved = is1099DABasisGap
            ? Math.round(basisAllocated * applicableRate)
            : 0;

          const dispId = `D8949-${dispSeq++}`;
          disposals.push({
            id: dispId,
            txId: tx.id,
            wallet,
            originalLotWallet: lot.originalWallet,
            asset,
            description: `${formatSats(takeSats)} ${asset}`,
            quantitySats: takeSats,
            acquiredDate: lot.acquiredDate,
            disposedDate: dateIso,
            holdingDays,
            term,
            box,
            broker1099DAStatus: status1099DA,
            proceedsCents: proceedsAllocated,
            costBasisCents: basisAllocated,
            adjustmentCode: "",
            adjustmentCents: 0,
            gainLossCents,
            is1099DABasisGap,
            phantomZeroBasisTaxSavedCents: phantomTaxSaved,
            missingLotWarning: false,
            fromSelfTransfer: lot.transferredCount > 0,
            txType: tx.type,
            washSaleHypotheticalDisallowedCents: 0,
          });
        }
      }

      // If disposal exceeded available lots in this wallet (Missing Basis / Negative Inventory)
      if (remToDispose > 0n && year === config.taxYear) {
        const proceedsAllocated = proceedsRemaining;
        const status1099DA = resolve1099DAStatus(
          tx,
          wallet,
          dateIso,
          config.taxYear
        );
        const box = mapForm8949Box("short", status1099DA);
        const dispId = `D8949-${dispSeq++}`;
        disposals.push({
          id: dispId,
          txId: tx.id,
          wallet,
          originalLotWallet: "UNKNOWN (MISSING LOT)",
          asset,
          description: `${formatSats(remToDispose)} ${asset} [MISSING BASIS]`,
          quantitySats: remToDispose,
          acquiredDate: "VARIOUS",
          disposedDate: dateIso,
          holdingDays: 0,
          term: "short",
          box,
          broker1099DAStatus: status1099DA,
          proceedsCents: proceedsAllocated,
          costBasisCents: 0,
          adjustmentCode: "",
          adjustmentCents: 0,
          gainLossCents: proceedsAllocated,
          is1099DABasisGap: true,
          phantomZeroBasisTaxSavedCents: 0,
          missingLotWarning: true,
          fromSelfTransfer: false,
          txType: tx.type,
          washSaleHypotheticalDisallowedCents: 0,
        });

        alerts.push({
          id: `ALT-MISS-${tx.id}`,
          severity: "critical",
          code: "MISSING_ACQUISITION_LOT",
          wallet,
          asset,
          txId: tx.id,
          title: `Missing Acquisition Lot on ${wallet} (${formatSats(
            remToDispose
          )} ${asset})`,
          detail: `Wallet "${wallet}" had insufficient ${asset} lots on ${dateIso} under ${
            scope === "per_wallet" ? "Per-Wallet" : "Universal"
          } accounting. Defaulted to $0 basis (${formatUsdCents(
            proceedsAllocated
          )} phantom gain). Import missing BUY or self-transfer history before filing.`,
          dollarImpactCents: proceedsAllocated,
        });
      }

      // If SWAP: also create the newly acquired crypto lot at FMV!
      if (tx.type === "SWAP" && tx.receivedAsset && Number(tx.receivedQuantity || 0) > 0) {
        const recAsset = normalizeAsset(tx.receivedAsset);
        const recSats = toSats(tx.receivedQuantity || 0);
        if (recSats > 0n) {
          lots.push({
            lotId: `LOT-${lotSeq++}`,
            wallet,
            originalWallet: wallet,
            asset: recAsset,
            acquiredDate: dateIso,
            acquiredMs: ms,
            originalSats: recSats,
            remainingSats: recSats,
            originalBasisCents: fiatCents,
            remainingBasisCents: fiatCents,
            sourceType: "SWAP",
            sourceTxId: tx.id,
            transferredCount: 0,
          });
          acquisitionEvents.push({
            txId: tx.id,
            asset: recAsset,
            wallet,
            dateIso,
            ms,
            sats: recSats,
          });
        }
      }
    }
  }

  // Generate 1099-DA Non-Covered Basis Gap alerts (Phantom Zero-Basis Overpayment Trap)
  const nonCoveredByWallet = new Map();
  for (const d of disposals) {
    if (d.is1099DABasisGap && !d.missingLotWarning) {
      const key = `${d.wallet}::${d.asset}`;
      const cur = nonCoveredByWallet.get(key) || {
        count: 0,
        basis: 0,
        taxSaved: 0,
        asset: d.asset,
        txId: d.txId,
      };
      cur.count += 1;
      cur.basis += d.costBasisCents;
      cur.taxSaved += d.phantomZeroBasisTaxSavedCents;
      nonCoveredByWallet.set(key, cur);
    }
  }
  for (const [key, info] of nonCoveredByWallet.entries()) {
    const wallet = key.split("::")[0];
    alerts.push({
      id: `ALT-1099DA-${key}`,
      severity: "warning",
      code: "PHANTOM_ZERO_BASIS_1099DA",
      wallet,
      asset: info.asset,
      txId: info.txId,
      title: `Form 1099-DA Non-Covered Basis Trap Avoided on ${wallet} (${info.asset})`,
      detail: `${info.count} disposal(s) have broker 1099-DA Gross Proceeds ONLY (Box 1g blank -> Form 8949 Box H/K). Reporting your substantiated ${formatUsdCents(
        info.basis
      )} basis avoids ~${formatUsdCents(
        info.taxSaved
      )} in phantom zero-basis IRS CP2000 tax overpayment.`,
      dollarImpactCents: info.taxSaved,
    });
  }

  // Scan for 30-day Wash-Sale Stress-Test triggers on loss disposals
  for (const d of disposals) {
    if (d.gainLossCents >= 0) continue;
    const dispMs = parseDateMs(d.disposedDate);
    const windowMs = 30 * MS_PER_DAY;
    const match = acquisitionEvents.find(
      (a) =>
        a.asset === d.asset &&
        a.txId !== d.txId &&
        a.dateIso !== d.acquiredDate &&
        Math.abs(a.ms - dispMs) <= windowMs
    );
    if (match) {
      const disallowed = Math.abs(d.gainLossCents);
      d.washSaleHypotheticalDisallowedCents = disallowed;
      d.washSaleMatchedAcqDate = match.dateIso;
    }
  }

  // Apply hypothetical Code W adjustment ONLY when washSaleStressTest toggle is ON
  if (config.washSaleStressTest) {
    for (const d of disposals) {
      if (d.washSaleHypotheticalDisallowedCents > 0) {
        d.adjustmentCode = "W";
        d.adjustmentCents = d.washSaleHypotheticalDisallowedCents;
        d.gainLossCents =
          d.proceedsCents - d.costBasisCents + d.adjustmentCents;
      }
    }
  }

  let stGain = 0;
  let ltGain = 0;
  let missingLotCount = 0;
  for (const d of disposals) {
    if (d.term === "short") stGain += d.gainLossCents;
    else ltGain += d.gainLossCents;
    if (d.missingLotWarning) missingLotCount++;
  }
  const netCapital = stGain + ltGain;
  const estTax = estimateTaxOnGains(
    stGain,
    ltGain,
    config.shortTermTaxRatePct,
    config.longTermTaxRatePct
  );

  return {
    disposals,
    openLots: lots.filter((l) => l.remainingSats > 0n),
    ordinaryIncome,
    transfers,
    alerts,
    shortTermGainLossCents: stGain,
    longTermGainLossCents: ltGain,
    netCapitalGainLossCents: netCapital,
    estimatedTaxCents: estTax,
    missingLotCount,
  };
}

export const BOX_METADATA = [
  {
    box: "G",
    part: "Part I (Short-Term)",
    label: "Box G — 1099-DA Received, Basis Reported to IRS (2026+ Covered)",
  },
  {
    box: "H",
    part: "Part I (Short-Term)",
    label: "Box H — 1099-DA Received, Basis NOT Reported (2025 / Non-Covered)",
  },
  {
    box: "I",
    part: "Part I (Short-Term)",
    label: "Box I — Not Reported on Form 1099-DA (DeFi / Self-Custody)",
  },
  {
    box: "J",
    part: "Part II (Long-Term)",
    label: "Box J — 1099-DA Received, Basis Reported to IRS (2026+ Covered)",
  },
  {
    box: "K",
    part: "Part II (Long-Term)",
    label: "Box K — 1099-DA Received, Basis NOT Reported (2025 / Non-Covered)",
  },
  {
    box: "L",
    part: "Part II (Long-Term)",
    label: "Box L — Not Reported on Form 1099-DA (DeFi / Self-Custody)",
  },
];

export function runCryptoBasisEngine(transactions, rawConfig = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    ...rawConfig,
  };

  const activeRun = executeSinglePass(
    transactions,
    config,
    config.accountingScope,
    config.costBasisMethod
  );

  // Compute full 6-way side-by-side comparison matrix (Per-Wallet vs Universal × FIFO/HIFO/LIFO)
  const combos = [
    {
      scope: "per_wallet",
      method: "HIFO",
      label: "Per-Wallet HIFO (2025/2026 IRS Mandate · Specific ID)",
    },
    {
      scope: "per_wallet",
      method: "FIFO",
      label: "Per-Wallet FIFO (2025/2026 IRS Default)",
    },
    {
      scope: "per_wallet",
      method: "LIFO",
      label: "Per-Wallet LIFO (2025/2026 Specific ID)",
    },
    {
      scope: "universal",
      method: "HIFO",
      label: "Legacy Universal Pooling HIFO (Pre-2025 Comparison)",
    },
    {
      scope: "universal",
      method: "FIFO",
      label: "Legacy Universal Pooling FIFO (Pre-2025 Comparison)",
    },
    {
      scope: "universal",
      method: "LIFO",
      label: "Legacy Universal Pooling LIFO (Pre-2025 Comparison)",
    },
  ];

  const comparisonMatrix = combos.map((c) => {
    const run =
      c.scope === config.accountingScope && c.method === config.costBasisMethod
        ? activeRun
        : executeSinglePass(transactions, config, c.scope, c.method);
    return {
      scope: c.scope,
      method: c.method,
      label: c.label,
      shortTermGainLossCents: run.shortTermGainLossCents,
      longTermGainLossCents: run.longTermGainLossCents,
      netCapitalGainLossCents: run.netCapitalGainLossCents,
      estimatedTaxCents: run.estimatedTaxCents,
      disposalCount: run.disposals.length,
      missingLotCount: run.missingLotCount,
    };
  });

  const pwFifo = comparisonMatrix.find(
    (r) => r.scope === "per_wallet" && r.method === "FIFO"
  );
  const pwHifo = comparisonMatrix.find(
    (r) => r.scope === "per_wallet" && r.method === "HIFO"
  );
  const activePerWallet = comparisonMatrix.find(
    (r) => r.scope === "per_wallet" && r.method === config.costBasisMethod
  );
  const activeUniversal = comparisonMatrix.find(
    (r) => r.scope === "universal" && r.method === config.costBasisMethod
  );

  const partIShortTerm = activeRun.disposals.filter((d) => d.term === "short");
  const partIILongTerm = activeRun.disposals.filter((d) => d.term === "long");

  const boxSummaries = BOX_METADATA.map((meta) => {
    const matching = activeRun.disposals.filter((d) => d.box === meta.box);
    return {
      box: meta.box,
      part: meta.part,
      label: meta.label,
      count: matching.length,
      proceedsCents: matching.reduce((s, d) => s + d.proceedsCents, 0),
      costBasisCents: matching.reduce((s, d) => s + d.costBasisCents, 0),
      adjustmentCents: matching.reduce((s, d) => s + d.adjustmentCents, 0),
      gainLossCents: matching.reduce((s, d) => s + d.gainLossCents, 0),
    };
  });

  const stProceeds = partIShortTerm.reduce((s, d) => s + d.proceedsCents, 0);
  const stBasis = partIShortTerm.reduce((s, d) => s + d.costBasisCents, 0);
  const stGain = partIShortTerm.reduce((s, d) => s + d.gainLossCents, 0);

  const ltProceeds = partIILongTerm.reduce((s, d) => s + d.proceedsCents, 0);
  const ltBasis = partIILongTerm.reduce((s, d) => s + d.costBasisCents, 0);
  const ltGain = partIILongTerm.reduce((s, d) => s + d.gainLossCents, 0);

  const totalProceeds = stProceeds + ltProceeds;
  const totalBasis = stBasis + ltBasis;
  const totalAdjustments = activeRun.disposals.reduce(
    (s, d) => s + d.adjustmentCents,
    0
  );
  const netCapitalGainLossCents = stGain + ltGain;

  // IRC §1211(b) Capital Loss Limitation ($3,000 single/MFJ, $1,500 MFS) & Carryforward
  const lossLimitCents = config.filingStatus === "mfs" ? 150_000 : 300_000;
  let capitalLossDeductionCents = 0;
  let capitalLossCarryforwardCents = 0;
  let carryforwardShortTermCents = 0;
  let carryforwardLongTermCents = 0;

  if (netCapitalGainLossCents < 0) {
    const absLoss = Math.abs(netCapitalGainLossCents);
    capitalLossDeductionCents = Math.min(absLoss, lossLimitCents);
    capitalLossCarryforwardCents = Math.max(0, absLoss - lossLimitCents);
    // Short-term loss is consumed first against the $3,000 deduction per IRS Schedule D Capital Loss Carryover Worksheet
    const netStLoss = Math.max(0, -(stGain + Math.max(0, ltGain)));
    const netLtLoss = Math.max(0, -(ltGain + Math.max(0, stGain)));
    const stUsedForDeduction = Math.min(netStLoss, capitalLossDeductionCents);
    const remDeduction = capitalLossDeductionCents - stUsedForDeduction;
    const ltUsedForDeduction = Math.min(netLtLoss, remDeduction);
    carryforwardShortTermCents = Math.max(0, netStLoss - stUsedForDeduction);
    carryforwardLongTermCents = Math.max(0, netLtLoss - ltUsedForDeduction);
  }

  const ordinaryIncomeSchedule1Cents = activeRun.ordinaryIncome
    .filter((i) => i.irsSchedule === "Schedule 1 (Line 8z)")
    .reduce((s, i) => s + i.fmvCents, 0);
  const ordinaryIncomeScheduleCCents = activeRun.ordinaryIncome
    .filter((i) => i.irsSchedule === "Schedule C")
    .reduce((s, i) => s + i.fmvCents, 0);

  const nonCoveredDisposals = activeRun.disposals.filter(
    (d) => d.broker1099DAStatus === "non_covered"
  );
  const nonCovered1099DAProceedsCents = nonCoveredDisposals.reduce(
    (s, d) => s + d.proceedsCents,
    0
  );
  const nonCovered1099DABasisProtectedCents = nonCoveredDisposals.reduce(
    (s, d) => s + d.costBasisCents,
    0
  );
  const phantomZeroBasisTaxSavedCents = nonCoveredDisposals.reduce(
    (s, d) => s + d.phantomZeroBasisTaxSavedCents,
    0
  );

  const totalTransferGasFeesCents = activeRun.transfers.reduce(
    (s, t) => s + t.gasFeeCents,
    0
  );
  const preservedTransferBasisCents = activeRun.transfers.reduce(
    (s, t) => s + t.preservedBasisCents,
    0
  );

  // Build Wash-Sale Stress-Test triggers list
  const washSaleTriggers = [];
  for (const d of activeRun.disposals) {
    if (d.washSaleHypotheticalDisallowedCents > 0 && d.washSaleMatchedAcqDate) {
      const daysApart = Math.abs(
        Math.round(
          (parseDateMs(d.washSaleMatchedAcqDate) -
            parseDateMs(d.disposedDate)) /
            MS_PER_DAY
        )
      );
      washSaleTriggers.push({
        disposalId: d.id,
        disposalDate: d.disposedDate,
        asset: d.asset,
        wallet: d.wallet,
        lossCents: d.proceedsCents - d.costBasisCents,
        replacementTxId: "ACQ-30D",
        replacementDate: d.washSaleMatchedAcqDate,
        replacementWallet: d.wallet,
        daysApart,
        hypotheticalDisallowedCents: d.washSaleHypotheticalDisallowedCents,
      });
    }
  }
  const stressTestWashSaleDisallowedCents = washSaleTriggers.reduce(
    (s, w) => s + w.hypotheticalDisallowedCents,
    0
  );
  const unadjustedNetGainLoss = totalProceeds - totalBasis;
  const stressTestAdjustedNetGainLossCents =
    unadjustedNetGainLoss + stressTestWashSaleDisallowedCents;

  // Reconciliation invariant: Proceeds - CostBasis + Adjustments - NetGainLoss === 0
  const reconciliationVarianceCents =
    totalProceeds - totalBasis + totalAdjustments - netCapitalGainLossCents;

  return {
    config,
    partIShortTerm,
    partIILongTerm,
    allDisposals: activeRun.disposals,
    boxSummaries,
    openLots: activeRun.openLots,
    ordinaryIncome: activeRun.ordinaryIncome,
    transfers: activeRun.transfers,
    alerts: activeRun.alerts,
    comparisonMatrix,
    washSaleTriggers,
    totals: {
      shortTermProceedsCents: stProceeds,
      shortTermBasisCents: stBasis,
      shortTermGainLossCents: stGain,
      longTermProceedsCents: ltProceeds,
      longTermBasisCents: ltBasis,
      longTermGainLossCents: ltGain,
      totalProceedsCents: totalProceeds,
      totalBasisCents: totalBasis,
      netCapitalGainLossCents,
      capitalLossDeductionCents,
      capitalLossCarryforwardCents,
      carryforwardShortTermCents,
      carryforwardLongTermCents,
      ordinaryIncomeSchedule1Cents,
      ordinaryIncomeScheduleCCents,
      totalOrdinaryIncomeCents:
        ordinaryIncomeSchedule1Cents + ordinaryIncomeScheduleCCents,
      estimatedCapitalGainsTaxCents: activeRun.estimatedTaxCents,
      hifoVsFifoGainReductionCents:
        pwFifo.netCapitalGainLossCents - pwHifo.netCapitalGainLossCents,
      hifoVsFifoTaxSavingsCents:
        pwFifo.estimatedTaxCents - pwHifo.estimatedTaxCents,
      perWalletVsUniversalGainDeltaCents:
        activePerWallet.netCapitalGainLossCents -
        activeUniversal.netCapitalGainLossCents,
      perWalletVsUniversalTaxDeltaCents:
        activePerWallet.estimatedTaxCents - activeUniversal.estimatedTaxCents,
      nonCovered1099DACount: nonCoveredDisposals.length,
      nonCovered1099DAProceedsCents,
      nonCovered1099DABasisProtectedCents,
      phantomZeroBasisTaxSavedCents,
      missingLotDisposalCount: activeRun.missingLotCount,
      totalTransferGasFeesCents,
      preservedTransferBasisCents,
      currentLawWashSaleDisallowedCents: 0,
      stressTestWashSaleDisallowedCents,
      stressTestAdjustedNetGainLossCents,
      reconciliationVarianceCents,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Multi-Exchange Zero-Upload CSV Parser (Coinbase/Kraken/Binance.US/Ledger)  */
/* -------------------------------------------------------------------------- */

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseNumber(val) {
  if (val === undefined || val === null || val === "") return 0;
  const cleaned = String(val).replace(/[$,\s]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeKrakenAsset(raw) {
  const upper = String(raw || "").trim().toUpperCase();
  const map = {
    XXBT: "BTC",
    XBT: "BTC",
    XETH: "ETH",
    "ETH.S": "ETH",
    "ETH2.S": "ETH",
    "SOL.S": "SOL",
    ZUSD: "USD",
    XXRP: "XRP",
    XLTC: "LTC",
  };
  return map[upper] || upper.replace(/\.S$/, "");
}

function mapTxType(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s.includes("buy") || s === "purchase" || s === "advanced trade buy") {
    return "BUY";
  }
  if (s.includes("sell") || s === "sale" || s === "advanced trade sell") {
    return "SELL";
  }
  if (s.includes("convert") || s.includes("swap") || s.includes("trade")) {
    return "SWAP";
  }
  if (
    s.includes("transfer") ||
    s.includes("send") ||
    s.includes("withdraw") ||
    s === "out"
  ) {
    return "TRANSFER";
  }
  if (s.includes("staking") || s.includes("reward") || s.includes("interest")) {
    return "STAKING";
  }
  if (s.includes("airdrop") || s.includes("learning reward") || s.includes("drop")) {
    return "AIRDROP";
  }
  if (s.includes("mining") || s.includes("mine")) {
    return "MINING";
  }
  return null;
}

export function parseCryptoCsvText(csvText) {
  const rawLines = String(csvText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    return {
      format: "Generic CSV",
      transactions: [],
      skippedRows: 0,
      warnings: ["CSV contains fewer than 2 rows (header + data required)."],
    };
  }

  // Coinbase CSVs sometimes include 3–7 preamble metadata lines before "Timestamp,Transaction Type,..."
  let headerIdx = 0;
  for (let i = 0; i < Math.min(10, rawLines.length); i++) {
    const low = rawLines[i].toLowerCase();
    if (
      (low.includes("timestamp") && low.includes("transaction type")) ||
      (low.includes("txid") && low.includes("aclass")) ||
      (low.includes("operation date") && low.includes("currency ticker")) ||
      (low.includes("base asset") && low.includes("quote asset")) ||
      (low.includes("date") && low.includes("asset") && low.includes("type"))
    ) {
      headerIdx = i;
      break;
    }
  }

  const headers = parseCsvLine(rawLines[headerIdx]).map((h) =>
    h.toLowerCase().trim()
  );
  const idx = (names) => {
    for (const n of names) {
      const exact = headers.findIndex((h) => h === n);
      if (exact >= 0) return exact;
    }
    for (const n of names) {
      const partial = headers.findIndex((h) => h.includes(n));
      if (partial >= 0) return partial;
    }
    return -1;
  };

  let format = "Generic CSV";
  if (
    headers.some((h) => h.includes("transaction type")) &&
    headers.some((h) => h.includes("quantity transacted"))
  ) {
    format = "Coinbase";
  } else if (
    headers.includes("txid") &&
    headers.includes("refid") &&
    headers.includes("aclass")
  ) {
    format = "Kraken";
  } else if (
    headers.some((h) => h.includes("base asset")) &&
    headers.some((h) => h.includes("realized amount for base asset"))
  ) {
    format = "Binance.US";
  } else if (
    headers.some((h) => h.includes("operation date")) &&
    headers.some((h) => h.includes("currency ticker"))
  ) {
    format = "Ledger Live";
  }

  const transactions = [];
  const warnings = [];
  let skippedRows = 0;

  for (let r = headerIdx + 1; r < rawLines.length; r++) {
    const cols = parseCsvLine(rawLines[r]);
    if (cols.length < 3) {
      skippedRows++;
      continue;
    }

    if (format === "Coinbase") {
      const ts = cols[idx(["timestamp"])] || "";
      const rawType = cols[idx(["transaction type"])] || "";
      const asset = (cols[idx(["asset"])] || "").toUpperCase();
      const qty = Math.abs(parseNumber(cols[idx(["quantity transacted"])]));
      const subtotal = Math.abs(parseNumber(cols[idx(["subtotal"])]));
      const spot = Math.abs(parseNumber(cols[idx(["spot price"])]));
      const fee = Math.abs(parseNumber(cols[idx(["fees and/or spread", "fee"])]));
      const notes = cols[idx(["notes"])] || "";
      const mapped = mapTxType(rawType);
      if (!mapped || !asset || qty <= 0 || asset === "USD") {
        skippedRows++;
        continue;
      }
      const fmvUsd = subtotal > 0 ? subtotal : qty * spot;
      transactions.push({
        id: `CB-${r}`,
        date: ts.slice(0, 10) || "2025-01-01",
        wallet: "Coinbase",
        type: mapped,
        asset,
        quantity: qty,
        fiatValueCents: toCents(fmvUsd),
        feeCents: toCents(fee),
        toWallet: mapped === "TRANSFER" ? "Ledger Cold" : undefined,
        notes: notes || `Imported from Coinbase (${rawType})`,
      });
      continue;
    }

    if (format === "Kraken") {
      const ts = cols[idx(["time"])] || "";
      const rawType = cols[idx(["type"])] || "";
      const asset = normalizeKrakenAsset(cols[idx(["asset"])] || "");
      const amount = parseNumber(cols[idx(["amount"])]);
      const fee = Math.abs(parseNumber(cols[idx(["fee"])]));
      if (!asset || asset === "USD" || amount === 0) {
        skippedRows++;
        continue;
      }
      let mapped = mapTxType(rawType);
      if (rawType.toLowerCase() === "trade") {
        mapped = amount > 0 ? "BUY" : "SELL";
      } else if (rawType.toLowerCase() === "staking") {
        mapped = "STAKING";
      } else if (rawType.toLowerCase() === "withdrawal") {
        mapped = "TRANSFER";
      }
      if (!mapped) {
        skippedRows++;
        continue;
      }
      const fmvCol = idx(["usd", "value", "fmv"]);
      const fmvUsd = fmvCol >= 0 ? Math.abs(parseNumber(cols[fmvCol])) : 0;
      transactions.push({
        id: `KRK-${r}`,
        date: ts.slice(0, 10) || "2025-01-01",
        wallet: "Kraken",
        type: mapped,
        asset,
        quantity: Math.abs(amount),
        fiatValueCents: toCents(fmvUsd),
        feeCents: toCents(fee),
        toWallet: mapped === "TRANSFER" ? "Ledger Cold" : undefined,
        notes: `Imported from Kraken (${rawType})`,
      });
      continue;
    }

    if (format === "Binance.US") {
      const ts = cols[idx(["time"])] || "";
      const op = cols[idx(["operation", "category"])] || "";
      const baseAsset = (cols[idx(["base asset"])] || "").toUpperCase();
      const baseAmt = Math.abs(
        parseNumber(cols[idx(["realized amount for base asset"])])
      );
      const quoteAmt = Math.abs(
        parseNumber(cols[idx(["realized amount for quote asset"])])
      );
      const feeAmt = Math.abs(
        parseNumber(cols[idx(["realized amount for fee asset"])])
      );
      const mapped = mapTxType(op);
      if (!mapped || !baseAsset || baseAmt <= 0) {
        skippedRows++;
        continue;
      }
      transactions.push({
        id: `BNUS-${r}`,
        date: ts.slice(0, 10) || "2025-01-01",
        wallet: "Binance.US",
        type: mapped,
        asset: baseAsset,
        quantity: baseAmt,
        fiatValueCents: toCents(quoteAmt),
        feeCents: toCents(feeAmt),
        toWallet: mapped === "TRANSFER" ? "Ledger Cold" : undefined,
        notes: `Imported from Binance.US (${op})`,
      });
      continue;
    }

    if (format === "Ledger Live") {
      const ts = cols[idx(["operation date"])] || "";
      const status = (cols[idx(["status"])] || "confirmed").toLowerCase();
      if (status && status !== "confirmed") {
        skippedRows++;
        continue;
      }
      const asset = (cols[idx(["currency ticker"])] || "").toUpperCase();
      const opType = (cols[idx(["operation type"])] || "").toUpperCase();
      const qty = Math.abs(parseNumber(cols[idx(["operation amount"])]));
      const acct = cols[idx(["account name"])] || "Ledger Cold";
      const counterVal = Math.abs(
        parseNumber(cols[idx(["countervalue at operation date"])])
      );
      if (!asset || qty <= 0) {
        skippedRows++;
        continue;
      }
      const mapped =
        opType === "OUT"
          ? "TRANSFER"
          : opType === "REWARD" || opType === "DELEGATE"
          ? "STAKING"
          : "BUY";
      transactions.push({
        id: `LDG-${r}`,
        date: ts.slice(0, 10) || "2025-01-01",
        wallet: acct || "Ledger Cold",
        type: mapped,
        asset,
        quantity: qty,
        fiatValueCents: toCents(counterVal),
        feeCents: 0,
        toWallet: mapped === "TRANSFER" ? "Kraken" : undefined,
        notes: `Imported from Ledger Live (${opType})`,
      });
      continue;
    }

    // Generic CSV: date, wallet, type, asset, qty, fmv_usd, fee_usd, to_wallet, received_asset, received_qty, broker_1099da, notes
    const dateVal = cols[idx(["date", "timestamp", "time"])] || "2025-01-01";
    const walletVal = cols[idx(["wallet", "account", "exchange"])] || "Coinbase";
    const typeRaw = cols[idx(["type", "tx_type", "action"])] || "";
    const assetVal = (cols[idx(["asset", "currency", "symbol", "ticker"])] || "")
      .toUpperCase()
      .trim();
    const qtyVal = Math.abs(parseNumber(cols[idx(["qty", "quantity", "amount"])]));
    const fmvUsd = Math.abs(
      parseNumber(cols[idx(["fmv_usd", "fmv", "value_usd", "usd", "proceeds", "total"])])
    );
    const feeUsd = Math.abs(parseNumber(cols[idx(["fee_usd", "fee", "gas_usd"])]));
    const toWalletCol = idx(["to_wallet", "destination"]);
    const recAssetCol = idx(["received_asset", "buy_asset"]);
    const recQtyCol = idx(["received_qty", "buy_qty"]);
    const broker1099Col = idx(["broker_1099da", "1099da"]);
    const brokerProceedsCol = idx(["broker_proceeds_usd", "broker_reported_proceeds"]);
    const notesCol = idx(["notes", "memo"]);

    const mapped = mapTxType(typeRaw);
    if (!mapped || !assetVal || qtyVal <= 0) {
      skippedRows++;
      continue;
    }

    const rawBroker =
      broker1099Col >= 0 ? (cols[broker1099Col] || "").trim().toLowerCase() : "";
    const broker1099DA = ["auto", "covered", "non_covered", "none"].includes(
      rawBroker
    )
      ? rawBroker
      : undefined;
    const brokerProceedsUsd =
      brokerProceedsCol >= 0 && cols[brokerProceedsCol]
        ? Math.abs(parseNumber(cols[brokerProceedsCol]))
        : null;

    transactions.push({
      id: `CSV-${r}`,
      date: dateVal.slice(0, 10),
      wallet: walletVal || "Coinbase",
      type: mapped,
      asset: assetVal,
      quantity: qtyVal,
      fiatValueCents: toCents(fmvUsd),
      feeCents: toCents(feeUsd),
      toWallet: toWalletCol >= 0 ? cols[toWalletCol] || undefined : undefined,
      receivedAsset:
        recAssetCol >= 0 && cols[recAssetCol]
          ? cols[recAssetCol].toUpperCase()
          : undefined,
      receivedQuantity:
        recQtyCol >= 0
          ? Math.abs(parseNumber(cols[recQtyCol])) || undefined
          : undefined,
      broker1099DA,
      brokerReportedProceedsCents:
        brokerProceedsUsd !== null ? toCents(brokerProceedsUsd) : undefined,
      notes: notesCol >= 0 ? cols[notesCol] || undefined : undefined,
    });
  }

  if (transactions.length === 0) {
    warnings.push(
      `No valid crypto transactions parsed from ${format}. Check header names (date, wallet, type, asset, qty, fmv_usd).`
    );
  }

  return { format, transactions, skippedRows, warnings };
}

/* -------------------------------------------------------------------------- */
/* Built-in Realistic Synthetic Demo Presets (exact CryptoCostBasisSheet set) */
/* -------------------------------------------------------------------------- */

export const DEMO_PRESETS = [
  {
    id: "active_btc_eth_trader",
    alias: "trader",
    shortName: "1. Active BTC/ETH Trader (HIFO Saves $11.4k)",
    name: "Active BTC/ETH Trader — Per-Wallet HIFO vs FIFO ($11,400 Gain Reduction) + 1099-DA Basis Gap",
    summary:
      "Multi-wallet BTC & ETH trader across Coinbase, Kraken & Ledger Cold. Per-Wallet HIFO cuts taxable gains by $11,400 vs Per-Wallet FIFO while isolating untouched Ledger Cold lots from Universal Pooling and defending against 2025 Form 1099-DA zero-basis traps.",
    config: {
      taxpayerName: "Alex Morgan (Individual Form 1040)",
      taxYear: 2025,
      accountingScope: "per_wallet",
      costBasisMethod: "HIFO",
      filingStatus: "single_or_mfj",
      shortTermTaxRatePct: 32,
      longTermTaxRatePct: 15,
      washSaleStressTest: false,
      safeHarborMethod: "global_allocation",
    },
    transactions: [
      {
        id: "TX-101",
        date: "2023-06-15",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.4,
        fiatValueCents: 1_200_000,
        feeCents: 0,
        notes: "2023 Coinbase BTC accumulation lot",
      },
      {
        id: "TX-102",
        date: "2024-02-10",
        wallet: "Kraken",
        type: "BUY",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 500_000,
        feeCents: 0,
        notes: "2024 Kraken ETH lot",
      },
      {
        id: "TX-103",
        date: "2024-11-28",
        wallet: "Ledger Cold",
        type: "BUY",
        asset: "BTC",
        quantity: 0.5,
        fiatValueCents: 4_800_000,
        feeCents: 0,
        notes: "High-basis cold-storage lot (isolated under 2025 Per-Wallet rule)",
      },
      {
        id: "TX-104",
        date: "2024-12-02",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.4,
        fiatValueCents: 2_080_000,
        feeCents: 0,
        notes: "Late-2024 Coinbase BTC lot",
      },
      {
        id: "TX-105",
        date: "2024-12-14",
        wallet: "Kraken",
        type: "BUY",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 760_000,
        feeCents: 0,
        notes: "Late-2024 Kraken ETH lot",
      },
      {
        id: "TX-106",
        date: "2025-05-14",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.4,
        fiatValueCents: 4_120_000,
        feeCents: 20_000,
        broker1099DA: "non_covered",
        brokerReportedProceedsCents: 4_120_000,
        notes: "2025 Coinbase Form 1099-DA sale (Box 1g blank -> Box H/K)",
      },
      {
        id: "TX-107",
        date: "2025-08-22",
        wallet: "Kraken",
        type: "SELL",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 840_000,
        feeCents: 10_000,
        broker1099DA: "non_covered",
        brokerReportedProceedsCents: 830_000,
        notes: "2025 Kraken Form 1099-DA ETH sale (Box H/K)",
      },
    ],
  },
  {
    id: "eth_sol_staker_defi",
    alias: "staker",
    shortName: "2. ETH/SOL Staker & DeFi Swapper",
    name: "ETH/SOL Staker & DeFi Swapper — Schedule 1 Ordinary Income + Short/Long Form 8949",
    summary:
      "Native ETH & SOL staking rewards plus a JUP airdrop create Schedule 1 ordinary income and fresh tax lots (zero double taxation), paired with Uniswap/Jupiter DEX swaps reported on Form 8949 Box I/L.",
    config: {
      taxpayerName: "Jordan Patel (Staking & DeFi)",
      taxYear: 2025,
      accountingScope: "per_wallet",
      costBasisMethod: "HIFO",
      filingStatus: "single_or_mfj",
      shortTermTaxRatePct: 24,
      longTermTaxRatePct: 15,
      washSaleStressTest: false,
      safeHarborMethod: "specific_unit_allocation",
    },
    transactions: [
      {
        id: "TX-201",
        date: "2023-09-01",
        wallet: "MetaMask DeFi",
        type: "BUY",
        asset: "ETH",
        quantity: 5.0,
        fiatValueCents: 825_000,
        feeCents: 1_500,
        notes: "Initial ETH position for staking & Uniswap",
      },
      {
        id: "TX-202",
        date: "2024-03-10",
        wallet: "Phantom Solana",
        type: "BUY",
        asset: "SOL",
        quantity: 120.0,
        fiatValueCents: 1_680_000,
        feeCents: 500,
        notes: "SOL staked on validator",
      },
      {
        id: "TX-203",
        date: "2025-02-15",
        wallet: "MetaMask DeFi",
        type: "STAKING",
        asset: "ETH",
        quantity: 0.45,
        fiatValueCents: 135_000,
        feeCents: 0,
        notes: "Q1 ETH consensus staking rewards (FMV at receipt = basis)",
      },
      {
        id: "TX-204",
        date: "2025-03-20",
        wallet: "Phantom Solana",
        type: "STAKING",
        asset: "SOL",
        quantity: 12.0,
        fiatValueCents: 216_000,
        feeCents: 0,
        notes: "SOL epoch staking rewards (Schedule 1 Line 8z)",
      },
      {
        id: "TX-205",
        date: "2025-04-05",
        wallet: "Phantom Solana",
        type: "AIRDROP",
        asset: "JUP",
        quantity: 1500.0,
        fiatValueCents: 120_000,
        feeCents: 0,
        notes: "Jupiter JUP governance airdrop (Schedule 1 income + basis)",
      },
      {
        id: "TX-206",
        date: "2025-07-18",
        wallet: "MetaMask DeFi",
        type: "SWAP",
        asset: "ETH",
        quantity: 2.0,
        fiatValueCents: 720_000,
        feeCents: 2_500,
        receivedAsset: "USDC",
        receivedQuantity: 7175.0,
        broker1099DA: "none",
        notes: "Uniswap v3 ETH -> USDC swap (Form 8949 Box I/L)",
      },
      {
        id: "TX-207",
        date: "2025-09-10",
        wallet: "Phantom Solana",
        type: "SWAP",
        asset: "JUP",
        quantity: 1500.0,
        fiatValueCents: 165_000,
        feeCents: 200,
        receivedAsset: "SOL",
        receivedQuantity: 8.25,
        broker1099DA: "none",
        notes: "Jupiter DEX JUP -> SOL swap (zero double-taxation on airdrop)",
      },
      {
        id: "TX-208",
        date: "2025-11-04",
        wallet: "Phantom Solana",
        type: "SELL",
        asset: "SOL",
        quantity: 40.0,
        fiatValueCents: 880_000,
        feeCents: 1_000,
        broker1099DA: "none",
        notes: "Self-custody SOL off-ramp sale (Form 8949 Box I/L)",
      },
    ],
  },
  {
    id: "cold_storage_transfer",
    alias: "coldstorage",
    shortName: "3. Cold-Storage Transfer (2021 LTCG)",
    name: "Long-Term Cold-Storage Transfer — Coinbase → Ledger → Kraken Preserving 2021 LTCG",
    summary:
      "2021 BTC & ETH bought on Coinbase, self-transferred to Ledger Cold Storage, then moved to Kraken in 2025 and sold. Proves tax-free transfer basis & 2021 holding period preservation (>365d Part II Box K) versus a catastrophic zero-basis error.",
    config: {
      taxpayerName: "Taylor Chen (Cold-Storage HODLer)",
      taxYear: 2025,
      accountingScope: "per_wallet",
      costBasisMethod: "FIFO",
      filingStatus: "single_or_mfj",
      shortTermTaxRatePct: 35,
      longTermTaxRatePct: 15,
      washSaleStressTest: false,
      safeHarborMethod: "specific_unit_allocation",
    },
    transactions: [
      {
        id: "TX-301",
        date: "2021-05-20",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 3_800_000,
        feeCents: 15_000,
        notes: "Original 2021 BTC purchase on Coinbase",
      },
      {
        id: "TX-302",
        date: "2021-07-12",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 10.0,
        fiatValueCents: 2_100_000,
        feeCents: 10_000,
        notes: "Original 2021 ETH purchase on Coinbase",
      },
      {
        id: "TX-303",
        date: "2022-01-15",
        wallet: "Coinbase",
        toWallet: "Ledger Cold",
        type: "TRANSFER",
        asset: "BTC",
        quantity: 1.0,
        fiatValueCents: 0,
        feeCents: 1_200,
        notes: "Tax-free self-transfer Coinbase -> Ledger Cold (preserves 2021-05-20 date)",
      },
      {
        id: "TX-304",
        date: "2022-01-16",
        wallet: "Coinbase",
        toWallet: "Ledger Cold",
        type: "TRANSFER",
        asset: "ETH",
        quantity: 10.0,
        fiatValueCents: 0,
        feeCents: 1_800,
        notes: "Tax-free self-transfer Coinbase -> Ledger Cold (preserves 2021-07-12 date)",
      },
      {
        id: "TX-305",
        date: "2025-04-02",
        wallet: "Ledger Cold",
        toWallet: "Kraken",
        type: "TRANSFER",
        asset: "BTC",
        quantity: 0.6,
        fiatValueCents: 0,
        feeCents: 1_500,
        notes: "Tax-free self-transfer Ledger Cold -> Kraken for partial liquidation",
      },
      {
        id: "TX-306",
        date: "2025-04-05",
        wallet: "Kraken",
        type: "SELL",
        asset: "BTC",
        quantity: 0.6,
        fiatValueCents: 5_400_000,
        feeCents: 15_000,
        broker1099DA: "non_covered",
        brokerReportedProceedsCents: 5_400_000,
        notes: "Kraken 1099-DA has NO cost basis (transferred in) -> Box K Long-Term!",
      },
      {
        id: "TX-307",
        date: "2025-09-18",
        wallet: "Ledger Cold",
        toWallet: "Kraken",
        type: "TRANSFER",
        asset: "ETH",
        quantity: 4.0,
        fiatValueCents: 0,
        feeCents: 900,
        notes: "Tax-free self-transfer Ledger Cold -> Kraken",
      },
      {
        id: "TX-308",
        date: "2025-09-20",
        wallet: "Kraken",
        type: "SELL",
        asset: "ETH",
        quantity: 4.0,
        fiatValueCents: 1_520_000,
        feeCents: 6_000,
        broker1099DA: "non_covered",
        brokerReportedProceedsCents: 1_514_000,
        notes: "Long-Term ETH sale preserving 2021-07-12 acquisition date -> Box K!",
      },
    ],
  },
  {
    id: "tax_loss_harvesting",
    alias: "tlh",
    shortName: "4. Tax-Loss Harvesting ($3k + Wash-Sale)",
    name: "Tax-Loss Harvesting Portfolio — $3,000 IRC §1211(b) Cap + Carryforward + 30-Day Wash-Sale Stress-Test",
    summary:
      "Realized capital losses exceeding gains by $13,400 generate the $3,000 current-year ordinary income offset and $10,400 carryforward, plus a 12-day re-buy demonstrating current US law ($0 spot crypto wash-sale disallowance) vs proposed/ETF stress-test.",
    config: {
      taxpayerName: "Morgan Rivera (Tax-Loss Harvesting)",
      taxYear: 2025,
      accountingScope: "per_wallet",
      costBasisMethod: "HIFO",
      filingStatus: "single_or_mfj",
      shortTermTaxRatePct: 32,
      longTermTaxRatePct: 15,
      washSaleStressTest: false,
      safeHarborMethod: "global_allocation",
    },
    transactions: [
      {
        id: "TX-401",
        date: "2025-01-18",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 8.0,
        fiatValueCents: 2_880_000,
        feeCents: 10_000,
        notes: "Peak-price ETH buy",
      },
      {
        id: "TX-402",
        date: "2025-02-05",
        wallet: "Kraken",
        type: "BUY",
        asset: "SOL",
        quantity: 100.0,
        fiatValueCents: 2_400_000,
        feeCents: 5_000,
        notes: "Peak-price SOL buy",
      },
      {
        id: "TX-403",
        date: "2025-03-10",
        wallet: "Coinbase",
        type: "BUY",
        asset: "BTC",
        quantity: 0.25,
        fiatValueCents: 2_000_000,
        feeCents: 5_000,
        notes: "BTC position with realized gain",
      },
      {
        id: "TX-404",
        date: "2025-06-20",
        wallet: "Coinbase",
        type: "SELL",
        asset: "BTC",
        quantity: 0.25,
        fiatValueCents: 2_310_000,
        feeCents: 5_000,
        broker1099DA: "non_covered",
        notes: "BTC profit taking (+$3,000 ST gain)",
      },
      {
        id: "TX-405",
        date: "2025-11-12",
        wallet: "Coinbase",
        type: "SELL",
        asset: "ETH",
        quantity: 8.0,
        fiatValueCents: 2_015_000,
        feeCents: 5_000,
        broker1099DA: "non_covered",
        notes: "Year-end ETH tax-loss harvest (-$8,800 ST loss)",
      },
      {
        id: "TX-406",
        date: "2025-11-24",
        wallet: "Coinbase",
        type: "BUY",
        asset: "ETH",
        quantity: 8.0,
        fiatValueCents: 2_040_000,
        feeCents: 5_000,
        notes:
          "Re-bought ETH 12 days after harvest (legal under current spot law; triggers 30-day wash-sale stress-test)",
      },
      {
        id: "TX-407",
        date: "2025-12-08",
        wallet: "Kraken",
        type: "SELL",
        asset: "SOL",
        quantity: 100.0,
        fiatValueCents: 1_650_000,
        feeCents: 5_000,
        broker1099DA: "non_covered",
        notes: "SOL tax-loss harvest (-$7,600 ST loss; net portfolio loss -$13,400)",
      },
    ],
  },
];

export function getPresetById(id) {
  const key = String(id || "trader")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  const found = DEMO_PRESETS.find(
    (p) =>
      p.id === key ||
      p.alias === key ||
      (key === "cold_storage" && p.alias === "coldstorage") ||
      (key === "harvest" && p.alias === "tlh")
  );
  if (!found) {
    throw new Error(
      `Unknown --preset "${id}". Expected trader, staker, coldstorage, or tlh.`
    );
  }
  return structuredClone(found);
}

/**
 * Normalizes a JSON ledger object (or raw transaction array) into canonical
 * `{ config, transactions }` shape. Accepts either integer cents
 * (`fiatValueCents`, `feeCents`) or dollar convenience fields (`fiatValueUsd`, `feeUsd`).
 */
export function normalizeLedgerInput(raw) {
  const isArr = Array.isArray(raw);
  const rawConfig = isArr ? {} : raw?.config || {};
  const rawTxs = isArr ? raw : raw?.transactions;

  if (!Array.isArray(rawTxs)) {
    throw new Error(
      'Invalid ledger input: expected an object with a "transactions" array or a JSON array of transactions.'
    );
  }

  const config = {
    ...DEFAULT_CONFIG,
    ...rawConfig,
    taxYear: rawConfig.taxYear ? resolveTaxYear(rawConfig.taxYear) : DEFAULT_CONFIG.taxYear,
    accountingScope: rawConfig.accountingScope
      ? resolveAccountingScope(rawConfig.accountingScope)
      : DEFAULT_CONFIG.accountingScope,
    costBasisMethod: rawConfig.costBasisMethod
      ? resolveCostBasisMethod(rawConfig.costBasisMethod)
      : DEFAULT_CONFIG.costBasisMethod,
    filingStatus: rawConfig.filingStatus
      ? resolveFilingStatus(rawConfig.filingStatus)
      : DEFAULT_CONFIG.filingStatus,
    washSaleStressTest: Boolean(rawConfig.washSaleStressTest),
  };

  const transactions = rawTxs.map((tx, idx) => {
    const type = String(tx.type || "").trim().toUpperCase();
    const fiatValueCents =
      tx.fiatValueCents !== undefined
        ? Math.round(Number(tx.fiatValueCents))
        : toCents(tx.fiatValueUsd ?? tx.fmvUsd ?? tx.fmv_usd ?? 0);
    const feeCents =
      tx.feeCents !== undefined
        ? Math.round(Number(tx.feeCents))
        : toCents(tx.feeUsd ?? tx.fee_usd ?? 0);
    const brokerReportedProceedsCents =
      tx.brokerReportedProceedsCents !== undefined &&
      tx.brokerReportedProceedsCents !== null
        ? Math.round(Number(tx.brokerReportedProceedsCents))
        : tx.brokerReportedProceedsUsd !== undefined &&
          tx.brokerReportedProceedsUsd !== null
        ? toCents(tx.brokerReportedProceedsUsd)
        : undefined;

    return {
      id: String(tx.id || `TX-${idx + 1}`),
      date: String(tx.date || "2025-01-01"),
      wallet: normalizeWallet(tx.wallet),
      type,
      asset: normalizeAsset(tx.asset),
      quantity: tx.quantity ?? tx.qty ?? 0,
      fiatValueCents,
      feeCents,
      toWallet: tx.toWallet ?? tx.to_wallet ?? undefined,
      receivedAsset: tx.receivedAsset ?? tx.received_asset ?? undefined,
      receivedQuantity: tx.receivedQuantity ?? tx.received_qty ?? undefined,
      broker1099DA: tx.broker1099DA ?? tx.broker_1099da ?? undefined,
      brokerReportedProceedsCents,
      isBusinessMining: tx.isBusinessMining,
      notes: tx.notes,
    };
  });

  return { config, transactions };
}
