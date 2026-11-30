import { formatSats, formatUsdCents } from "./engine.mjs";

const DISCLAIMER =
  "PREPARATION WORKPAPER DISCLAIMER: 100% offline local calculation utility — NOT a CPA firm, enrolled agent, or personalized tax or legal advice. Review all Form 8949, Form 1099-DA, and Schedule 1/C figures with a qualified US digital-asset tax advisor before filing.";

function centsToFixed(cents) {
  return (Math.round(cents) / 100).toFixed(2);
}

function escapeCsv(val) {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(cells) {
  return cells.map(escapeCsv).join(",");
}

function scopeLabel(scope) {
  return scope === "per_wallet"
    ? "Per-Wallet / Per-Account (Treas. Reg. §1.1012-1(h) & Rev. Proc. 2024-28)"
    : "Legacy Universal Pooling (Pre-2025 Comparison)";
}

/**
 * BigInt-safe JSON serializer (preserves exact 8-decimal integer satoshis as strings).
 */
export function toJsonString(value) {
  return JSON.stringify(
    value,
    (_key, val) => (typeof val === "bigint" ? val.toString() : val),
    2
  );
}

/**
 * TurboTax / Drake / UltraTax TXF-Ready CSV Export (exact parity with CryptoCostBasisSheet).
 * TXF Codes: 321 = ST covered (G), 711 = ST non-covered (H), 712 = ST not reported (I),
 *            323 = LT covered (J), 713 = LT non-covered (K), 714 = LT not reported (L).
 */
export function txfCodeForBox(box) {
  switch (box) {
    case "G":
      return "321";
    case "H":
      return "711";
    case "I":
      return "712";
    case "J":
      return "323";
    case "K":
      return "713";
    default:
      return "714";
  }
}

export function formatTxfCsv(result) {
  const lines = [
    csvRow([
      "Currency Name",
      "Purchase Date",
      "Cost Basis",
      "Date Sold",
      "Proceeds",
      "Form 8949 Box",
      "Term",
      "TXF Code",
      "Adjustment Code",
      "Adjustment Amount",
      "Gain or Loss",
      "Wallet",
      "1099-DA Status",
    ]),
    ...result.allDisposals.map((d) =>
      csvRow([
        d.description,
        d.acquiredDate,
        centsToFixed(d.costBasisCents),
        d.disposedDate,
        centsToFixed(d.proceedsCents),
        `Box ${d.box}`,
        d.term === "long" ? "Long-Term" : "Short-Term",
        txfCodeForBox(d.box),
        d.adjustmentCode,
        centsToFixed(d.adjustmentCents),
        centsToFixed(d.gainLossCents),
        d.wallet,
        d.broker1099DAStatus,
      ])
    ),
  ];
  return lines.join("\n");
}

export function formatForm8949Csv(result) {
  const lines = [
    csvRow([
      "Disposal ID",
      "Part",
      "Form 8949 Box",
      "(a) Description",
      "(b) Date Acquired",
      "(c) Date Disposed",
      "Holding Days",
      "(d) Proceeds ($)",
      "(e) Cost Basis ($)",
      "(f) Code",
      "(g) Adjustment ($)",
      "(h) Gain or Loss ($)",
      "Wallet",
      "Origin Wallet",
      "1099-DA Status",
      "Tx Type",
      "Self-Transfer",
      "Missing Lot",
    ]),
    ...result.allDisposals.map((d) =>
      csvRow([
        d.id,
        d.term === "long" ? "Part II (LT)" : "Part I (ST)",
        `Box ${d.box}`,
        d.description,
        d.acquiredDate,
        d.disposedDate,
        d.holdingDays,
        centsToFixed(d.proceedsCents),
        centsToFixed(d.costBasisCents),
        d.adjustmentCode,
        centsToFixed(d.adjustmentCents),
        centsToFixed(d.gainLossCents),
        d.wallet,
        d.originalLotWallet,
        d.broker1099DAStatus,
        d.txType,
        d.fromSelfTransfer ? "YES" : "NO",
        d.missingLotWarning ? "YES" : "NO",
      ])
    ),
  ];
  return lines.join("\n");
}

export function formatCompareCsv(result) {
  const lines = [
    csvRow([
      "Accounting Scope",
      "Method",
      "Label",
      "Short-Term Gain/Loss ($)",
      "Long-Term Gain/Loss ($)",
      "Net Capital Gain/Loss ($)",
      "Estimated Fed Tax ($)",
      "Disposals",
      "Missing Lot Warnings",
    ]),
    ...result.comparisonMatrix.map((m) =>
      csvRow([
        m.scope === "per_wallet" ? "Per-Wallet (2025/2026)" : "Universal (Legacy)",
        m.method,
        m.label,
        centsToFixed(m.shortTermGainLossCents),
        centsToFixed(m.longTermGainLossCents),
        centsToFixed(m.netCapitalGainLossCents),
        centsToFixed(m.estimatedTaxCents),
        m.disposalCount,
        m.missingLotCount,
      ])
    ),
  ];
  return lines.join("\n");
}

export function format1099DaCsv(result) {
  const lines = [
    csvRow([
      "Alert Code",
      "Severity",
      "Wallet",
      "Asset",
      "Tx ID",
      "Title",
      "Dollar Impact ($)",
      "Detail",
    ]),
    ...result.alerts.map((a) =>
      csvRow([
        a.code,
        a.severity.toUpperCase(),
        a.wallet,
        a.asset,
        a.txId,
        a.title,
        centsToFixed(a.dollarImpactCents),
        a.detail,
      ])
    ),
  ];
  return lines.join("\n");
}

export function formatLotsCsv(result) {
  const lines = [
    csvRow([
      "Lot ID",
      "Current Wallet",
      "Original Acquisition Wallet",
      "Asset",
      "Acquired Date",
      "Remaining Qty",
      "Remaining Cost Basis ($)",
      "Unit Cost ($)",
      "Source Type",
      "Self-Transfer Hops",
    ]),
    ...result.openLots.map((l) => {
      const qtyNum = Number(l.remainingSats) / 1e8;
      const unitCost = qtyNum > 0 ? l.remainingBasisCents / 100 / qtyNum : 0;
      return csvRow([
        l.lotId,
        l.wallet,
        l.originalWallet,
        l.asset,
        l.acquiredDate,
        formatSats(l.remainingSats, 8),
        centsToFixed(l.remainingBasisCents),
        unitCost.toFixed(2),
        l.sourceType,
        l.transferredCount,
      ]);
    }),
  ];
  return lines.join("\n");
}

export function formatSampleGenericCsv(preset) {
  const lines = [
    csvRow([
      "date",
      "wallet",
      "type",
      "asset",
      "qty",
      "fmv_usd",
      "fee_usd",
      "to_wallet",
      "received_asset",
      "received_qty",
      "broker_1099da",
      "broker_proceeds_usd",
      "notes",
    ]),
    ...preset.transactions.map((tx) =>
      csvRow([
        tx.date,
        tx.wallet,
        tx.type,
        tx.asset,
        tx.quantity,
        centsToFixed(tx.fiatValueCents || 0),
        centsToFixed(tx.feeCents || 0),
        tx.toWallet || "",
        tx.receivedAsset || "",
        tx.receivedQuantity || "",
        tx.broker1099DA || "",
        tx.brokerReportedProceedsCents !== undefined &&
        tx.brokerReportedProceedsCents !== null
          ? centsToFixed(tx.brokerReportedProceedsCents)
          : "",
        tx.notes || "",
      ])
    ),
  ];
  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/* Markdown Report Formatters                                                 */
/* -------------------------------------------------------------------------- */

function renderHeaderMeta(result) {
  const { config, totals } = result;
  return [
    `- **Taxpayer:** ${config.taxpayerName} | **Tax Year:** \`${config.taxYear}\` | **Filing Status:** \`${config.filingStatus === "mfs" ? "MFS ($1,500 loss cap)" : "Single / MFJ ($3,000 loss cap)"}\``,
    `- **Accounting Scope:** **${scopeLabel(config.accountingScope)}** | **Cost-Basis Method:** **${config.costBasisMethod}**`,
    `- **Wash-Sale Stress-Test (30-Day):** \`${config.washSaleStressTest ? "ON (Hypothetical Code W)" : "OFF (Current US Law: $0 Spot Crypto)"}\` | **Reconciliation Variance:** **${formatUsdCents(totals.reconciliationVarianceCents)}**`,
    `- **Net Capital Gain / (Loss):** **${formatUsdCents(totals.netCapitalGainLossCents)}** (ST ${formatUsdCents(totals.shortTermGainLossCents)} · LT ${formatUsdCents(totals.longTermGainLossCents)}) | **Est. Cap Gains Tax (${config.shortTermTaxRatePct}% ST / ${config.longTermTaxRatePct}% LT):** **${formatUsdCents(totals.estimatedCapitalGainsTaxCents)}**`,
    `- **Ordinary Income (Sched 1 / C):** **${formatUsdCents(totals.totalOrdinaryIncomeCents)}** | **Per-Wallet HIFO vs FIFO Gain Reduction:** **${formatUsdCents(totals.hifoVsFifoGainReductionCents)}** (Est. Tax Saved: **${formatUsdCents(totals.hifoVsFifoTaxSavingsCents)}**)`,
  ].join("\n");
}

function renderBoxSummaryTable(result) {
  const { boxSummaries, totals } = result;
  const rows = boxSummaries.map(
    (b) =>
      `| **Box ${b.box}** | ${b.part} | ${b.count} | ${formatUsdCents(b.proceedsCents)} | ${formatUsdCents(b.costBasisCents)} | ${formatUsdCents(b.adjustmentCents)} | **${formatUsdCents(b.gainLossCents)}** |`
  );
  const totalAdj = boxSummaries.reduce((s, b) => s + b.adjustmentCents, 0);
  rows.push(
    `| **TOTAL** | **All Boxes (G–L)** | **${result.allDisposals.length}** | **${formatUsdCents(totals.totalProceedsCents)}** | **${formatUsdCents(totals.totalBasisCents)}** | **${formatUsdCents(totalAdj)}** | **${formatUsdCents(totals.netCapitalGainLossCents)}** |`
  );
  return [
    "| Box | Form 8949 Part | Disposals | (d) Proceeds | (e) Cost Basis | (g) Adjustments | (h) Gain / (Loss) |",
    "| :---: | --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
  ].join("\n");
}

function renderDisposalTable(items, emptyMessage) {
  if (items.length === 0) {
    return `_${emptyMessage}_`;
  }
  const rows = items.map(
    (d) =>
      `| \`${d.id}\` | **Box ${d.box}** | ${d.description} | ${d.acquiredDate} | ${d.disposedDate} | ${d.holdingDays}d | ${d.wallet} | ${d.originalLotWallet} | ${formatUsdCents(d.proceedsCents)} | ${formatUsdCents(d.costBasisCents)} | ${d.adjustmentCode || "—"} | ${formatUsdCents(d.adjustmentCents)} | **${formatUsdCents(d.gainLossCents)}** |`
  );
  return [
    "| ID | Box | (a) Property | (b) Acquired | (c) Disposed | Days | Wallet | Origin Wallet | (d) Proceeds | (e) Basis | (f) Code | (g) Adj | (h) Gain / (Loss) |",
    "| --- | :---: | --- | :---: | :---: | ---: | --- | --- | ---: | ---: | :---: | ---: | ---: |",
    ...rows,
  ].join("\n");
}

function renderScheduleDLossSummary(result) {
  const { totals, config } = result;
  const capLabel = config.filingStatus === "mfs" ? "$1,500 (MFS)" : "$3,000 (Single/MFJ)";
  return [
    "| Schedule D / IRC §1211(b) Metric | Amount |",
    "| --- | ---: |",
    `| Part I Short-Term Net Gain / (Loss) (<= 365 days) | ${formatUsdCents(totals.shortTermGainLossCents)} |`,
    `| Part II Long-Term Net Gain / (Loss) (> 365 days) | ${formatUsdCents(totals.longTermGainLossCents)} |`,
    `| Combined Net Capital Gain / (Loss) | **${formatUsdCents(totals.netCapitalGainLossCents)}** |`,
    `| IRC §1211(b) Current-Year Capital Loss Deduction (${capLabel}) | ${formatUsdCents(totals.capitalLossDeductionCents)} |`,
    `| Indefinite Capital Loss Carryforward (ST ${formatUsdCents(totals.carryforwardShortTermCents)} · LT ${formatUsdCents(totals.carryforwardLongTermCents)}) | **${formatUsdCents(totals.capitalLossCarryforwardCents)}** |`,
    `| Reconciliation Tie-Out Variance (Proceeds - Basis + Adj - Net) | **${formatUsdCents(totals.reconciliationVarianceCents)}** |`,
  ].join("\n");
}

function renderComparisonTable(result) {
  const { comparisonMatrix, config, totals } = result;
  const pwFifo = comparisonMatrix.find(
    (m) => m.scope === "per_wallet" && m.method === "FIFO"
  );
  const rows = comparisonMatrix.map((m) => {
    const isActive =
      m.scope === config.accountingScope && m.method === config.costBasisMethod;
    const taxDelta = m.estimatedTaxCents - pwFifo.estimatedTaxCents;
    const scopeStr =
      m.scope === "per_wallet" ? "Per-Wallet (2025/2026)" : "Universal (Legacy)";
    const activeMark = isActive ? " ← ACTIVE" : "";
    return `| ${scopeStr} | **${m.method}**${activeMark} | ${formatUsdCents(m.shortTermGainLossCents)} | ${formatUsdCents(m.longTermGainLossCents)} | **${formatUsdCents(m.netCapitalGainLossCents)}** | **${formatUsdCents(m.estimatedTaxCents)}** | ${formatUsdCents(taxDelta)} | ${m.disposalCount} | ${m.missingLotCount} |`;
  });
  return [
    "| Accounting Scope | Method | ST Gain/(Loss) | LT Gain/(Loss) | Net Capital | Est. Fed Tax | Tax Δ vs PW FIFO | Disposals | Missing Lots |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
    "",
    `- **Per-Wallet HIFO vs Per-Wallet FIFO:** Gain reduction **${formatUsdCents(totals.hifoVsFifoGainReductionCents)}** · Est. Federal Tax Savings **${formatUsdCents(totals.hifoVsFifoTaxSavingsCents)}**`,
    `- **Per-Wallet vs Legacy Universal (${config.costBasisMethod}):** Gain delta **${formatUsdCents(totals.perWalletVsUniversalGainDeltaCents)}** · Tax delta **${formatUsdCents(totals.perWalletVsUniversalTaxDeltaCents)}**`,
  ].join("\n");
}

function render1099DaSection(result) {
  const { totals, alerts, washSaleTriggers, transfers } = result;
  const parts = [
    "| Form 1099-DA & Compliance Reconciliation Metric | Value |",
    "| --- | ---: |",
    `| Non-Covered 1099-DA Disposals (Box H / K — Box 1g Blank) | ${totals.nonCovered1099DACount} |`,
    `| Non-Covered 1099-DA Gross Proceeds | ${formatUsdCents(totals.nonCovered1099DAProceedsCents)} |`,
    `| Substantiated Cost Basis Protected Against $0 CP2000 Default | **${formatUsdCents(totals.nonCovered1099DABasisProtectedCents)}** |`,
    `| Est. Phantom Zero-Basis Overpayment Avoided | **${formatUsdCents(totals.phantomZeroBasisTaxSavedCents)}** |`,
    `| Missing Acquisition Lot Disposals ($0 Fallback Warnings) | **${totals.missingLotDisposalCount}** |`,
    `| Tax-Free Self-Transfer Preserved Basis (${transfers.length} transfers, gas ${formatUsdCents(totals.totalTransferGasFeesCents)}) | ${formatUsdCents(totals.preservedTransferBasisCents)} |`,
    `| 30-Day Wash-Sale Triggers (Current Law $0 · Stress-Test Disallowed) | ${washSaleTriggers.length} (${formatUsdCents(totals.stressTestWashSaleDisallowedCents)}) |`,
  ];

  if (alerts.length > 0) {
    parts.push("", "### Reconciliation & Audit Alerts", "");
    parts.push("| Severity | Code | Wallet | Asset | Impact | Detail |");
    parts.push("| :---: | --- | --- | :---: | ---: | --- |");
    for (const a of alerts) {
      parts.push(
        `| **${a.severity.toUpperCase()}** | \`${a.code}\` | ${a.wallet} | ${a.asset} | ${formatUsdCents(a.dollarImpactCents)} | ${a.detail} |`
      );
    }
  } else {
    parts.push("", "_No Form 1099-DA or missing-lot reconciliation alerts._");
  }

  if (washSaleTriggers.length > 0) {
    parts.push("", "### 30-Day Wash-Sale Stress-Test Triggers", "");
    parts.push(
      "| Disposal | Disposed Date | Asset | Wallet | Realized Loss | Replacement Date | Days Apart | Hypothetical Disallowed (Code W) |"
    );
    parts.push("| --- | :---: | :---: | --- | ---: | :---: | ---: | ---: |");
    for (const w of washSaleTriggers) {
      parts.push(
        `| \`${w.disposalId}\` | ${w.disposalDate} | ${w.asset} | ${w.wallet} | ${formatUsdCents(w.lossCents)} | ${w.replacementDate} | ${w.daysApart}d | **${formatUsdCents(w.hypotheticalDisallowedCents)}** |`
      );
    }
  }

  return parts.join("\n");
}

function renderOpenLotsAndIncome(result) {
  const parts = [];

  parts.push("### Ending Wallet-by-Wallet Tax Lot Inventory", "");
  if (result.openLots.length === 0) {
    parts.push("_No remaining open tax lots._");
  } else {
    parts.push(
      "| Lot ID | Current Wallet | Origin Wallet | Asset | Acquired | Remaining Qty | Remaining Basis | Unit Cost | Source | Hops |"
    );
    parts.push("| --- | --- | --- | :---: | :---: | ---: | ---: | ---: | :---: | ---: |");
    for (const l of result.openLots) {
      const qtyNum = Number(l.remainingSats) / 1e8;
      const unitCostCents =
        qtyNum > 0 ? Math.round(l.remainingBasisCents / qtyNum) : 0;
      parts.push(
        `| \`${l.lotId}\` | ${l.wallet} | ${l.originalWallet} | ${l.asset} | ${l.acquiredDate} | ${formatSats(l.remainingSats, 8)} | ${formatUsdCents(l.remainingBasisCents)} | ${formatUsdCents(unitCostCents)} | ${l.sourceType} | ${l.transferredCount} |`
      );
    }
  }

  if (result.ordinaryIncome.length > 0) {
    parts.push("", "### Staking, Airdrop & Mining Ordinary Income (Rev. Rul. 2023-14)", "");
    parts.push(
      "| Date | Wallet | Type | Asset | Qty | FMV Income | New Lot Basis | IRS Schedule |"
    );
    parts.push("| :---: | --- | :---: | :---: | ---: | ---: | ---: | --- |");
    for (const i of result.ordinaryIncome) {
      parts.push(
        `| ${i.date} | ${i.wallet} | ${i.type} | ${i.asset} | ${formatSats(i.quantitySats, 8)} | **${formatUsdCents(i.fmvCents)}** | ${formatUsdCents(i.createdLotBasisCents)} | ${i.irsSchedule} |`
      );
    }
  }

  if (result.transfers.length > 0) {
    parts.push("", "### Tax-Free Wallet-to-Wallet Self-Transfer Audit Trail", "");
    parts.push(
      "| Date | Asset | Qty | From Wallet | To Wallet | Earliest Orig. Date | Preserved Basis | Gas Fee | Status |"
    );
    parts.push("| :---: | :---: | ---: | --- | --- | :---: | ---: | ---: | :---: |");
    for (const t of result.transfers) {
      parts.push(
        `| ${t.date} | ${t.asset} | ${formatSats(t.quantitySats, 8)} | ${t.fromWallet} | ${t.toWallet} | ${t.earliestAcquiredDate} | **${formatUsdCents(t.preservedBasisCents)}** | ${formatUsdCents(t.gasFeeCents)} | ${t.holdingPeriodPreserved ? "PRESERVED" : "MISSING SOURCE"} |`
      );
    }
  }

  return parts.join("\n");
}

export function formatForm8949Markdown(result) {
  return [
    `# IRS Form 8949 & Schedule D Summary — ${result.config.taxpayerName} (${result.config.taxYear})`,
    "",
    renderHeaderMeta(result),
    "",
    "## 1. Form 8949 Boxes G–L Summary",
    "",
    renderBoxSummaryTable(result),
    "",
    "## 2. Form 8949 Part I — Short-Term Disposals (Held <= 365 Days)",
    "",
    renderDisposalTable(result.partIShortTerm, "No Short-Term disposals in this tax year."),
    "",
    "## 3. Form 8949 Part II — Long-Term Disposals (Held > 365 Days)",
    "",
    renderDisposalTable(result.partIILongTerm, "No Long-Term disposals in this tax year."),
    "",
    "## 4. Schedule D & IRC §1211(b) Capital Loss Limitation",
    "",
    renderScheduleDLossSummary(result),
    "",
    `> *${DISCLAIMER}*`,
  ].join("\n");
}

export function formatCompareMarkdown(result) {
  return [
    `# 6-Way Cost-Basis & Scope Comparison Matrix — ${result.config.taxpayerName} (${result.config.taxYear})`,
    "",
    renderHeaderMeta(result),
    "",
    "## Per-Wallet (2025/2026 IRS Mandate) vs. Legacy Universal Pooling × FIFO / HIFO / LIFO",
    "",
    renderComparisonTable(result),
    "",
    `> *${DISCLAIMER}*`,
  ].join("\n");
}

export function format1099DaMarkdown(result) {
  return [
    `# IRS Form 1099-DA Broker Reconciliation & Audit — ${result.config.taxpayerName} (${result.config.taxYear})`,
    "",
    renderHeaderMeta(result),
    "",
    "## Form 1099-DA Non-Covered Basis Gap & Compliance Audit",
    "",
    render1099DaSection(result),
    "",
    `> *${DISCLAIMER}*`,
  ].join("\n");
}

export function formatLotsMarkdown(result) {
  return [
    `# Wallet-by-Wallet Open Tax Lots, Staking Income & Transfers — ${result.config.taxpayerName} (${result.config.taxYear})`,
    "",
    renderHeaderMeta(result),
    "",
    renderOpenLotsAndIncome(result),
    "",
    `> *${DISCLAIMER}*`,
  ].join("\n");
}

export function formatFullReportMarkdown(result) {
  return [
    `# IRS Form 1099-DA & Form 8949 Crypto Cost-Basis Report — ${result.config.taxpayerName} (${result.config.taxYear})`,
    "",
    renderHeaderMeta(result),
    "",
    "## 1. Form 8949 Boxes G–L Summary",
    "",
    renderBoxSummaryTable(result),
    "",
    "## 2. Form 8949 Part I — Short-Term Disposals (<= 365 Days)",
    "",
    renderDisposalTable(result.partIShortTerm, "No Short-Term disposals in this tax year."),
    "",
    "## 3. Form 8949 Part II — Long-Term Disposals (> 365 Days)",
    "",
    renderDisposalTable(result.partIILongTerm, "No Long-Term disposals in this tax year."),
    "",
    "## 4. 6-Way Method & Scope Comparison (Per-Wallet vs. Universal × FIFO/HIFO/LIFO)",
    "",
    renderComparisonTable(result),
    "",
    "## 5. Form 1099-DA Reconciliation, Phantom Zero-Basis Trap & Wash-Sale Audit",
    "",
    render1099DaSection(result),
    "",
    "## 6. Schedule D & IRC §1211(b) Capital Loss Limitation",
    "",
    renderScheduleDLossSummary(result),
    "",
    "## 7. Open Tax Lots, Staking / Airdrop Ordinary Income & Self-Transfers",
    "",
    renderOpenLotsAndIncome(result),
    "",
    `> *${DISCLAIMER}*`,
  ].join("\n");
}
