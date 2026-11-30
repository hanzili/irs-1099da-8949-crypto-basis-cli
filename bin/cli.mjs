#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_CONFIG,
  getPresetById,
  normalizeLedgerInput,
  parseCryptoCsvText,
  resolveAccountingScope,
  resolveCostBasisMethod,
  resolveFilingStatus,
  resolveTaxYear,
  runCryptoBasisEngine,
} from "../src/engine.mjs";
import {
  format1099DaCsv,
  format1099DaMarkdown,
  formatCompareCsv,
  formatCompareMarkdown,
  formatForm8949Csv,
  formatForm8949Markdown,
  formatFullReportMarkdown,
  formatLotsCsv,
  formatLotsMarkdown,
  formatSampleGenericCsv,
  formatTxfCsv,
  toJsonString,
} from "../src/formatters.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`crypto-basis v${VERSION}
Zero-dependency, 100% offline Node.js CLI for 2025/2026 IRS Form 1099-DA &
Form 8949 Crypto Cost-Basis Accounting (exact integer-cent & 8-decimal BigInt
satoshi math): Treas. Reg. §1.1012-1(h) & Rev. Proc. 2024-28 Per-Wallet lot
isolation vs legacy Universal Pooling, 6-way FIFO / HIFO / LIFO comparison
matrix, tax-free self-transfers preserving acquisition date & cost basis,
crypto-to-crypto swaps, Rev. Rul. 2023-14 staking/airdrop/mining Schedule 1/C
ordinary income, Form 8949 Part I/II Boxes G–L, 2025 non-covered 1099-DA
phantom zero-basis trap audit, IRC §1211(b) $3,000 ($1,500 MFS) loss cap &
carryforward, optional 30-day wash-sale stress-test, and multi-exchange CSV
parser (Coinbase, Kraken, Binance.US, Ledger Live, Generic CSV).

USAGE:
  crypto-basis --demo [options]
  crypto-basis --input <file.json|csv> [options]
  crypto-basis [command] [file.json|csv] [options]

COMMANDS (optional; defaults to report):
  report [file]             Full IRS Form 8949, 6-Way Compare, 1099-DA, Schedule D & Lots
  8949 [file]               Form 8949 Boxes G–L Summary, Part I (ST) & Part II (LT)
  compare [file]            6-Way Per-Wallet vs Universal × FIFO / HIFO / LIFO Matrix
  1099da [file]             Form 1099-DA Broker Reconciliation, Phantom Zero-Basis & Wash-Sale Audit
  lots [file]               Ending Wallet-by-Wallet Open Tax Lots, Staking Income & Transfers
  sample                    Output a built-in synthetic preset (JSON default, or --csv)

INPUT & OVERRIDE OPTIONS:
  --demo                    Run built-in Active BTC/ETH Trader (HIFO saves $11,400 gain) demo
  --preset <name>           Built-in synthetic preset:
                            trader (default) | staker | coldstorage | tlh
  -i, --input <file>        Load ledger JSON file or exchange CSV (Coinbase/Kraken/Binance.US/Ledger/Generic)
  --method <m>              Cost-basis method override: hifo | fifo | lifo
  --scope <s>               Accounting scope override: wallet (per_wallet) | universal
  --year <yyyy>             Tax year override: 2025 | 2026
  --filing-status <st>      Filing status override: single | mfj | mfs ($1,500 loss cap)
  --st-rate <pct>           Short-term federal marginal tax rate % override (e.g. 32)
  --lt-rate <pct>           Long-term federal LTCG tax rate % override (e.g. 15)
  --wash-sale               Enable hypothetical 30-day crypto wash-sale stress-test (Code W)
  --no-wash-sale            Disable wash-sale stress-test (current US law = $0 spot crypto)

OUTPUT OPTIONS:
  --json                    Output structured BigInt-safe JSON
  --csv                     Output CSV table for the active command
  --txf-csv                 Output TurboTax / Drake / UltraTax TXF-ready CSV (codes 321/711–714)
  --format <fmt>            Output format: markdown (default), json, csv, txf-csv
  -o, --output <path>       Write output to file instead of stdout

CI / AUDIT GUARDRAILS (exit code 2 on trigger):
  --fail-on-missing-basis   Exit 2 if any disposal has missing acquisition lot ($0 basis fallback)
  --fail-on-phantom-1099da  Exit 2 if any disposal is 2025/non-covered 1099-DA (Box H/K blank 1g)
  --fail-on-wash-sale       Exit 2 if any loss disposal triggers the 30-day wash-sale window

GENERAL OPTIONS:
  -h, --help                Show help
  -v, --version             Show version

EXAMPLES:
  crypto-basis --demo
  crypto-basis --demo --json
  crypto-basis 8949 --preset trader --txf-csv -o out/form8949-txf.csv
  crypto-basis compare --preset trader --method fifo
  crypto-basis 1099da --preset coldstorage
  crypto-basis lots --preset staker
  crypto-basis report --preset tlh --wash-sale --fail-on-wash-sale
  crypto-basis --input samples/coinbase-2025-export.csv --method hifo --year 2025
  crypto-basis sample --preset trader --csv > my-ledger.csv

Web workbench (100% browser-local): https://cryptobasis.hanzilla.co
Offline finance toolkit:            https://tools.hanzilla.co`);
}

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  const booleanKeys = new Set([
    "help",
    "version",
    "demo",
    "json",
    "csv",
    "txf-csv",
    "wash-sale",
    "no-wash-sale",
    "fail-on-missing-basis",
    "fail-on-phantom-1099da",
    "fail-on-wash-sale",
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-o" || token === "--output") {
      flags.output = argv[++i];
    } else if (token === "-i" || token === "--input") {
      flags.input = argv[++i];
    } else if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const rawVal = token.slice(eqIdx + 1);
        flags[key] = booleanKeys.has(key)
          ? ["true", "1", "yes"].includes(rawVal.toLowerCase())
          : rawVal;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (booleanKeys.has(key)) {
          if (
            next !== undefined &&
            ["true", "false", "1", "0", "yes", "no"].includes(next.toLowerCase())
          ) {
            flags[key] = ["true", "1", "yes"].includes(next.toLowerCase());
            i += 1;
          } else {
            flags[key] = true;
          }
        } else if (next === undefined || next.startsWith("-")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function resolveFormat(flags) {
  if (flags["txf-csv"]) return "txf-csv";
  if (flags.json) return "json";
  if (flags.csv) return "csv";
  const fmt = String(flags.format || "markdown").toLowerCase();
  if (fmt === "md") return "markdown";
  if (fmt === "txf" || fmt === "txf_csv") return "txf-csv";
  if (!["markdown", "json", "csv", "txf-csv"].includes(fmt)) {
    throw new Error(
      `Unsupported --format "${flags.format}". Expected markdown, json, csv, or txf-csv.`
    );
  }
  return fmt;
}

function readExistingFile(filePath, label) {
  const abs = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`${label} not found: ${abs}`);
  }
  return { abs, content: fs.readFileSync(abs, "utf8") };
}

function loadInputFile(filePath) {
  const { abs, content } = readExistingFile(filePath, "Input file");
  const ext = path.extname(abs).toLowerCase();

  if (ext === ".csv") {
    const parsed = parseCryptoCsvText(content);
    if (parsed.transactions.length === 0) {
      throw new Error(
        `No valid transactions parsed from CSV "${abs}" (${parsed.format}). ${parsed.warnings.join(" ")}`
      );
    }
    return {
      config: {
        ...DEFAULT_CONFIG,
        taxpayerName: `${path.basename(abs, ext)} (${parsed.format} CSV)`,
      },
      transactions: parsed.transactions,
      csvMeta: {
        format: parsed.format,
        skippedRows: parsed.skippedRows,
        warnings: parsed.warnings,
      },
    };
  }

  try {
    const raw = JSON.parse(content);
    return normalizeLedgerInput(raw);
  } catch (err) {
    throw new Error(
      `Failed to parse JSON input "${abs}": ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

function loadLedger(fileArg, flags) {
  const resolvedInput = fileArg || flags.input;
  let ledger;

  if (resolvedInput) {
    ledger = loadInputFile(resolvedInput);
  } else {
    const preset = getPresetById(flags.preset || "trader");
    ledger = normalizeLedgerInput(preset);
  }

  if (flags.method) {
    ledger.config.costBasisMethod = resolveCostBasisMethod(flags.method);
  }
  if (flags.scope) {
    ledger.config.accountingScope = resolveAccountingScope(flags.scope);
  }
  if (flags.year) {
    ledger.config.taxYear = resolveTaxYear(flags.year);
  }
  if (flags["filing-status"]) {
    ledger.config.filingStatus = resolveFilingStatus(flags["filing-status"]);
  }
  if (flags["st-rate"] !== undefined) {
    const rate = Number(flags["st-rate"]);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error(`Invalid --st-rate "${flags["st-rate"]}". Expected 0–100.`);
    }
    ledger.config.shortTermTaxRatePct = rate;
  }
  if (flags["lt-rate"] !== undefined) {
    const rate = Number(flags["lt-rate"]);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error(`Invalid --lt-rate "${flags["lt-rate"]}". Expected 0–100.`);
    }
    ledger.config.longTermTaxRatePct = rate;
  }
  if (flags["wash-sale"]) {
    ledger.config.washSaleStressTest = true;
  }
  if (flags["no-wash-sale"]) {
    ledger.config.washSaleStressTest = false;
  }

  return ledger;
}

function emitOutput(content, outputPath) {
  if (outputPath) {
    const abs = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      content.endsWith("\n") ? content : `${content}\n`,
      "utf8"
    );
    console.error(`Wrote output to ${abs}`);
  } else {
    process.stdout.write(content.endsWith("\n") ? content : `${content}\n`);
  }
}

function main() {
  const { flags, positionals } = parseFlags(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }

  const knownCommands = new Set([
    "report",
    "8949",
    "compare",
    "1099da",
    "lots",
    "sample",
  ]);

  const hasExplicitInput = Boolean(flags.demo || flags.input || flags.preset);

  if (flags.help || (positionals.length === 0 && !hasExplicitInput)) {
    printHelp();
    return;
  }

  let command = "report";
  let fileArg = undefined;

  if (positionals.length > 0) {
    const firstLower = positionals[0].toLowerCase();
    if (knownCommands.has(firstLower)) {
      command = firstLower;
      fileArg = positionals[1];
    } else if (
      positionals[0].endsWith(".json") ||
      positionals[0].endsWith(".csv") ||
      fs.existsSync(path.resolve(process.cwd(), positionals[0]))
    ) {
      command = "report";
      fileArg = positionals[0];
    } else {
      throw new Error(
        `Unknown command or file "${positionals[0]}". Run "crypto-basis --help" for usage.`
      );
    }
  }

  if (command === "sample") {
    const preset = getPresetById(flags.preset || "trader");
    if (flags.csv || String(flags.format || "").toLowerCase() === "csv") {
      emitOutput(formatSampleGenericCsv(preset), flags.output);
    } else {
      const payload = {
        id: preset.id,
        alias: preset.alias,
        name: preset.name,
        summary: preset.summary,
        config: preset.config,
        transactions: preset.transactions,
      };
      emitOutput(toJsonString(payload), flags.output);
    }
    return;
  }

  const format = resolveFormat(flags);
  const ledger = loadLedger(fileArg, flags);
  const result = runCryptoBasisEngine(ledger.transactions, ledger.config);

  let output = "";
  if (format === "txf-csv") {
    output = formatTxfCsv(result);
  } else if (format === "json") {
    if (command === "8949") {
      output = toJsonString({
        config: result.config,
        boxSummaries: result.boxSummaries,
        partIShortTerm: result.partIShortTerm,
        partIILongTerm: result.partIILongTerm,
        totals: {
          shortTermProceedsCents: result.totals.shortTermProceedsCents,
          shortTermBasisCents: result.totals.shortTermBasisCents,
          shortTermGainLossCents: result.totals.shortTermGainLossCents,
          longTermProceedsCents: result.totals.longTermProceedsCents,
          longTermBasisCents: result.totals.longTermBasisCents,
          longTermGainLossCents: result.totals.longTermGainLossCents,
          totalProceedsCents: result.totals.totalProceedsCents,
          totalBasisCents: result.totals.totalBasisCents,
          netCapitalGainLossCents: result.totals.netCapitalGainLossCents,
          capitalLossDeductionCents: result.totals.capitalLossDeductionCents,
          capitalLossCarryforwardCents: result.totals.capitalLossCarryforwardCents,
          carryforwardShortTermCents: result.totals.carryforwardShortTermCents,
          carryforwardLongTermCents: result.totals.carryforwardLongTermCents,
          reconciliationVarianceCents: result.totals.reconciliationVarianceCents,
        },
      });
    } else if (command === "compare") {
      output = toJsonString({
        config: result.config,
        comparisonMatrix: result.comparisonMatrix,
        hifoVsFifoGainReductionCents: result.totals.hifoVsFifoGainReductionCents,
        hifoVsFifoTaxSavingsCents: result.totals.hifoVsFifoTaxSavingsCents,
        perWalletVsUniversalGainDeltaCents:
          result.totals.perWalletVsUniversalGainDeltaCents,
        perWalletVsUniversalTaxDeltaCents:
          result.totals.perWalletVsUniversalTaxDeltaCents,
      });
    } else if (command === "1099da") {
      output = toJsonString({
        config: result.config,
        boxSummaries: result.boxSummaries,
        nonCovered1099DACount: result.totals.nonCovered1099DACount,
        nonCovered1099DAProceedsCents: result.totals.nonCovered1099DAProceedsCents,
        nonCovered1099DABasisProtectedCents:
          result.totals.nonCovered1099DABasisProtectedCents,
        phantomZeroBasisTaxSavedCents:
          result.totals.phantomZeroBasisTaxSavedCents,
        missingLotDisposalCount: result.totals.missingLotDisposalCount,
        alerts: result.alerts,
        washSaleTriggers: result.washSaleTriggers,
      });
    } else if (command === "lots") {
      output = toJsonString({
        config: result.config,
        openLots: result.openLots,
        ordinaryIncome: result.ordinaryIncome,
        transfers: result.transfers,
        totalOrdinaryIncomeCents: result.totals.totalOrdinaryIncomeCents,
        preservedTransferBasisCents: result.totals.preservedTransferBasisCents,
        totalTransferGasFeesCents: result.totals.totalTransferGasFeesCents,
      });
    } else {
      output = toJsonString(result);
    }
  } else if (format === "csv") {
    if (command === "compare") {
      output = formatCompareCsv(result);
    } else if (command === "1099da") {
      output = format1099DaCsv(result);
    } else if (command === "lots") {
      output = formatLotsCsv(result);
    } else {
      output = formatForm8949Csv(result);
    }
  } else {
    if (command === "8949") {
      output = formatForm8949Markdown(result);
    } else if (command === "compare") {
      output = formatCompareMarkdown(result);
    } else if (command === "1099da") {
      output = format1099DaMarkdown(result);
    } else if (command === "lots") {
      output = formatLotsMarkdown(result);
    } else {
      output = formatFullReportMarkdown(result);
    }
  }

  emitOutput(output, flags.output);

  // CI / Audit Guardrails (exit code 2 on trigger)
  if (
    (flags["fail-on-missing-basis"] &&
      result.totals.missingLotDisposalCount > 0) ||
    (flags["fail-on-phantom-1099da"] &&
      result.totals.nonCovered1099DACount > 0) ||
    (flags["fail-on-wash-sale"] && result.washSaleTriggers.length > 0)
  ) {
    process.exitCode = 2;
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
