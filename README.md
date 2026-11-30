# irs-1099da-8949-crypto-basis-cli

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)
[![Tests: 50 Passing](https://img.shields.io/badge/Tests-50%20passing-brightgreen.svg)](test/engine.test.mjs)

A zero-dependency, 100% offline Node.js CLI & ESM library (`crypto-basis`) for US crypto investors, DeFi traders, CPAs, and digital-asset tax preparers modeling **2025/2026 IRS Form 1099-DA & Form 8949 Cost Basis** using **exact integer-cent USD & 8-decimal `BigInt` satoshi arithmetic** — with **zero exchange CSVs, wallet addresses, API keys, or transaction ledgers ever leaving your machine**:

1. **Mandatory 2025/2026 Per-Wallet / Per-Account Lot Isolation (`Treas. Reg. §1.1012-1(h)` & `Rev. Proc. 2024-28`):** Strictly isolates lots inside each broker account or self-custody wallet, plus an optional legacy `--scope universal` toggle to quantify the exact pre-2025 Universal Pooling audit distortion.
2. **Simultaneous 6-Way Method & Scope Comparison Matrix:** Evaluates **Per-Wallet HIFO / FIFO / LIFO** alongside **Legacy Universal HIFO / FIFO / LIFO** in a single deterministic run with exact Short-Term / Long-Term gain and federal tax deltas.
3. **Tax-Free Self-Transfers, Crypto-to-Crypto Swaps & Exact Holding-Period Cutoff:** Moves lots wallet-to-wallet (`Coinbase → Ledger Cold → Kraken`) preserving original acquisition date, original wallet provenance, and cost basis while logging network gas fees; treats crypto-to-crypto swaps as taxable disposals plus fresh FMV lots; enforces exact IRS `<= 365 days` Short-Term (Part I) vs. `> 365 days` Long-Term (Part II) boundaries.
4. **Form 1099-DA Broker Reconciliation (`Boxes G–L`) & 2025 Phantom Zero-Basis Trap Audit:** Automatically routes disposals across **Form 8949 Part I (`Boxes G, H, I`)** and **Part II (`Boxes J, K, L`)**, detects 2025 gross-proceeds-only non-covered 1099-DA statements (`Box 1g` blank → `Box H/K`), quantifies phantom `$0`-basis IRS CP2000 overpayment avoided, flags broker gross-proceeds vs. net-proceeds fee variances, and catches missing acquisition lots.
5. **Staking / Airdrop / Mining Ordinary Income (`Rev. Rul. 2023-14`), `IRC §1211(b)` `$3,000` Loss Cap & 30-Day Wash-Sale Stress-Test:** Books staking/airdrop rewards to **Schedule 1 (Line 8z)** (and business mining to **Schedule C**) while creating matching FMV tax lots to eliminate double taxation; enforces `$3,000` (`$1,500` MFS) annual capital loss limits with ST-first carryforward splitting; models current US law (`$0` spot crypto wash-sale disallowance) with an optional `--wash-sale` hypothetical `Code W` stress-test.
6. **Multi-Exchange Zero-Upload CSV Parser, TXF-Ready CSV & CI Guardrails:** Auto-detects **Coinbase** (including preamble lines), **Kraken** (`XXBT`/`XETH`/`ETH.S`), **Binance.US**, **Ledger Live**, and **Generic CSV**; exports **TurboTax / Drake / UltraTax TXF-ready CSV** (`321`, `711`–`714`); supports exit-code-`2` CI/audit guardrails (`--fail-on-missing-basis`, `--fail-on-phantom-1099da`, `--fail-on-wash-sale`).

> **Prefer an interactive browser-local IRS Form 1099-DA & Form 8949 Workbench with drag-and-drop multi-exchange CSV import, live 6-way FIFO/HIFO/LIFO comparison, 7-tab Excel (`.xlsx`) audit workpapers, PDF reconciliation memos, and TXF exports (100% browser RAM, zero uploads)?**
> Use **[CryptoCostBasisSheet (`https://cryptobasis.hanzilla.co`)](https://cryptobasis.hanzilla.co)** · Explore the full offline finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.

## Quickstart

Requires Node.js `>= 18.0.0` (zero runtime dependencies — no `npm install` needed).

```bash
# 1. Run built-in Active BTC/ETH Trader demo (Full IRS Form 8949 + 6-Way Matrix + 1099-DA Audit)
node bin/cli.mjs --demo

# 2. Structured BigInt-safe JSON, Form 8949 CSV, or TurboTax/Drake TXF-ready CSV
node bin/cli.mjs --demo --json
node bin/cli.mjs 8949 --preset trader --csv -o out/form8949.csv
node bin/cli.mjs 8949 --preset trader --txf-csv -o out/turbotax-txf.csv

# 3. Explore all 4 realistic presets & focused subcommands
node bin/cli.mjs compare --preset trader                         # 6-way Per-Wallet vs Universal × FIFO/HIFO/LIFO
node bin/cli.mjs lots --preset staker                            # ETH/SOL staking + JUP airdrop + DeFi Box I/L
node bin/cli.mjs 1099da --preset coldstorage                     # 2021 Coinbase -> Ledger -> Kraken LTCG Box K
node bin/cli.mjs report --preset tlh --wash-sale                 # -$13.4K TLH ($3k cap + $10.4k CF) + Code W stress-test
node bin/cli.mjs report --preset tlh --filing-status mfs         # $1,500 MFS cap + $11,900 carryforward

# 4. Run against JSON or Exchange CSV exports (Coinbase, Kraken, Binance.US, Ledger Live, Generic)
node bin/cli.mjs --input samples/active-btc-eth-trader.json
node bin/cli.mjs --input samples/coinbase-2025-export.csv --method hifo --year 2025

# 5. Run CI / compliance guardrails (exit code 2 on trigger)
node bin/cli.mjs --preset trader --fail-on-phantom-1099da        # Exits 2 (2 non-covered 2025 1099-DA Box H sales)
node bin/cli.mjs --preset staker --fail-on-phantom-1099da        # Exits 0 (pure DeFi Box I/L)
node bin/cli.mjs --preset tlh --wash-sale --fail-on-wash-sale    # Exits 2 (12-day ETH re-buy triggers 30d window)
node bin/cli.mjs --input my-ledger.json --fail-on-missing-basis  # Exits 2 if any wallet lacks source lots ($0 fallback)

# 6. Export starter JSON or Generic CSV templates
node bin/cli.mjs sample --preset trader > my-ledger.json
node bin/cli.mjs sample --preset trader --csv > my-ledger.csv

# 7. Show all flags and options
node bin/cli.mjs --help
```

## Verified Example Output (`crypto-basis 8949 --demo` & `compare --demo`)

### 1. IRS Form 8949 Boxes G–L Summary & Part I Disposals

```markdown
# IRS Form 8949 & Schedule D Summary — Alex Morgan (Individual Form 1040) (2025)

- **Taxpayer:** Alex Morgan (Individual Form 1040) | **Tax Year:** `2025` | **Filing Status:** `Single / MFJ ($3,000 loss cap)`
- **Accounting Scope:** **Per-Wallet / Per-Account (Treas. Reg. §1.1012-1(h) & Rev. Proc. 2024-28)** | **Cost-Basis Method:** **HIFO**
- **Wash-Sale Stress-Test (30-Day):** `OFF (Current US Law: $0 Spot Crypto)` | **Reconciliation Variance:** **$0.00**
- **Net Capital Gain / (Loss):** **$20,900.00** (ST $20,900.00 · LT $0.00) | **Est. Cap Gains Tax (32% ST / 15% LT):** **$6,688.00**
- **Ordinary Income (Sched 1 / C):** **$0.00** | **Per-Wallet HIFO vs FIFO Gain Reduction:** **$11,400.00** (Est. Tax Saved: **-$1,843.00**)

| Box | Form 8949 Part | Disposals | (d) Proceeds | (e) Cost Basis | (g) Adjustments | (h) Gain / (Loss) |
| :---: | --- | ---: | ---: | ---: | ---: | ---: |
| **Box G** | Part I (Short-Term) | 0 | $0.00 | $0.00 | $0.00 | **$0.00** |
| **Box H** | Part I (Short-Term) | 2 | $49,300.00 | $28,400.00 | $0.00 | **$20,900.00** |
| **Box I** | Part I (Short-Term) | 0 | $0.00 | $0.00 | $0.00 | **$0.00** |
| **Box J** | Part II (Long-Term) | 0 | $0.00 | $0.00 | $0.00 | **$0.00** |
| **Box K** | Part II (Long-Term) | 0 | $0.00 | $0.00 | $0.00 | **$0.00** |
| **Box L** | Part II (Long-Term) | 0 | $0.00 | $0.00 | $0.00 | **$0.00** |
| **TOTAL** | **All Boxes (G–L)** | **2** | **$49,300.00** | **$28,400.00** | **$0.00** | **$20,900.00** |
```

### 2. 6-Way Per-Wallet vs. Legacy Universal × FIFO / HIFO / LIFO Matrix (`crypto-basis compare --demo`)

```markdown
| Accounting Scope | Method | ST Gain/(Loss) | LT Gain/(Loss) | Net Capital | Est. Fed Tax | Tax Δ vs PW FIFO | Disposals | Missing Lots |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Per-Wallet (2025/2026) | **HIFO** ← ACTIVE | $20,900.00 | $0.00 | **$20,900.00** | **$6,688.00** | $1,843.00 | 2 | 0 |
| Per-Wallet (2025/2026) | **FIFO** | $0.00 | $32,300.00 | **$32,300.00** | **$4,845.00** | $0.00 | 2 | 0 |
| Per-Wallet (2025/2026) | **LIFO** | $20,900.00 | $0.00 | **$20,900.00** | **$6,688.00** | $1,843.00 | 2 | 0 |
| Universal (Legacy) | **HIFO** | $3,300.00 | $0.00 | **$3,300.00** | **$1,056.00** | -$3,789.00 | 2 | 0 |
| Universal (Legacy) | **FIFO** | $0.00 | $32,300.00 | **$32,300.00** | **$4,845.00** | $0.00 | 2 | 0 |
| Universal (Legacy) | **LIFO** | $20,900.00 | $0.00 | **$20,900.00** | **$6,688.00** | $1,843.00 | 2 | 0 |

- **Per-Wallet HIFO vs Per-Wallet FIFO:** Gain reduction **$11,400.00** · Est. Federal Tax Savings **-$1,843.00**
- **Per-Wallet vs Legacy Universal (HIFO):** Gain delta **$17,600.00** · Tax delta **$5,632.00**
```

*(Note why the 6-way matrix is so revealing: on this dataset, Per-Wallet HIFO reduces total capital gain by `$11,400.00`, yet Per-Wallet FIFO actually yields a lower estimated federal tax (`$4,845.00` vs `$6,688.00`) because FIFO sells Long-Term `15%` lots whereas HIFO sells Short-Term `32%` lots — and Legacy Universal HIFO improperly reaches into untouched Ledger Cold storage to produce an invalid `-$17,600.00` gain distortion!)*

## Included Sample Datasets (`samples/`)

| Sample File | Preset Flag | Highlights |
| --- | --- | --- |
| [`samples/active-btc-eth-trader.json`](samples/active-btc-eth-trader.json) | `--preset trader` | Multi-wallet BTC & ETH across Coinbase, Kraken & Ledger Cold; **`$11,400.00`** Per-Wallet HIFO vs FIFO gain delta, **`$17,600.00`** Per-Wallet vs Universal isolation delta, **`$28,400.00`** non-covered 2025 1099-DA basis protected (`$9,088.00` phantom tax avoided) & `$200.00` gross-vs-net proceeds variance alert |
| [`samples/eth-sol-staker-defi.json`](samples/eth-sol-staker-defi.json) | `--preset staker` | **`$4,710.00`** Schedule 1 Line 8z ordinary income (ETH/SOL staking + JUP airdrop) creating matching basis lots (zero double taxation on JUP→SOL swap), plus Uniswap/Jupiter DeFi disposals routed to **Form 8949 Boxes I & L** |
| [`samples/cold-storage-transfer.json`](samples/cold-storage-transfer.json) | `--preset coldstorage` | 2021 BTC & ETH bought on Coinbase → self-transferred to Ledger Cold → transferred to Kraken in 2025 and sold; preserves 2021 acquisition dates & basis across 4 tax-free hops (`$54.00` gas logged), qualifying for **Part II Long-Term Box K** |
| [`samples/tax-loss-harvesting.json`](samples/tax-loss-harvesting.json) | `--preset tlh` | **`-$13,400.00`** net capital loss → **`$3,000.00`** current-year IRC §1211(b) deduction (`$1,500.00` MFS) + **`$10,400.00`** indefinite carryforward, plus 12-day ETH re-buy comparing current US law (`$0` wash-sale) vs `--wash-sale` hypothetical **`$8,800.00` Code W** adjustment |
| [`samples/coinbase-2025-export.csv`](samples/coinbase-2025-export.csv) | `--input samples/coinbase-2025-export.csv` | Realistic Coinbase CSV export with 3 preamble lines, BTC buys/sells, and ETH staking reward (`$980.00` Schedule 1 income + basis) |

## Programmatic ESM Library API

```js
import fs from "node:fs";
import {
  normalizeLedgerInput,
  parseCryptoCsvText,
  runCryptoBasisEngine,
} from "./src/engine.mjs";
import { formatTxfCsv, toJsonString } from "./src/formatters.mjs";

// 1. Run from JSON ledger
const raw = JSON.parse(
  fs.readFileSync("samples/active-btc-eth-trader.json", "utf8")
);
const { config, transactions } = normalizeLedgerInput(raw);
const result = runCryptoBasisEngine(transactions, {
  ...config,
  accountingScope: "per_wallet",
  costBasisMethod: "HIFO",
});

console.log(result.totals.netCapitalGainLossCents);      // 2090000 ($20,900.00)
console.log(result.totals.hifoVsFifoGainReductionCents); // 1140000 ($11,400.00)
console.log(result.totals.reconciliationVarianceCents);  // 0 ($0.00 exact tie-out)

// 2. Parse exchange CSV (auto-detects Coinbase, Kraken, Binance.US, Ledger Live, Generic)
const csv = fs.readFileSync("samples/coinbase-2025-export.csv", "utf8");
const parsed = parseCryptoCsvText(csv);
const csvResult = runCryptoBasisEngine(parsed.transactions, { taxYear: 2025 });

// 3. Export BigInt-safe JSON or TurboTax / Drake TXF-ready CSV
const jsonOut = toJsonString(csvResult);
const txfCsv = formatTxfCsv(csvResult);
```

## CLI Subcommands, Flags & Exit Codes

- **Subcommands:** `report` (default), `8949`, `compare`, `1099da`, `lots`, `sample`
- **Overrides:** `--method fifo|hifo|lifo`, `--scope wallet|universal`, `--year 2025|2026`, `--filing-status single|mfj|mfs`, `--st-rate <pct>`, `--lt-rate <pct>`, `--wash-sale`, `--no-wash-sale`
- **Formats:** Markdown (default), `--json` (BigInt-safe), `--csv`, `--txf-csv` (TurboTax/Drake/UltraTax), `-o/--output <path>`
- **Exit codes:** `0` success, `1` input/argument error, `2` CI/audit guardrail triggered (`--fail-on-missing-basis`, `--fail-on-phantom-1099da`, `--fail-on-wash-sale`)

## Testing

```bash
npm test
# or directly:
node --test
```

All **50 tests** across 11 suites run in `< 3s` with zero external packages.

## Technical Disclaimer & License

- **Disclaimer:** This software is a 100% offline calculation and workpaper utility for U.S. IRS `Form 1099-DA`, `Form 8949` (`Boxes G`–`L`), `Treas. Reg. §1.1012-1(h)`, `Rev. Proc. 2024-28`, `Rev. Rul. 2023-14`, and `IRC §1211(b)` — **not** CPA, enrolled agent, tax, or legal advice. Verify contemporaneous Specific Identification records, standing broker instructions, Net Investment Income Tax (`Form 8960`), and state conformity with a qualified digital-asset tax advisor before filing.
- **License:** [MIT](LICENSE) © 2026 hanzili
