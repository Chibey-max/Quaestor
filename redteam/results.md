# Vigil red-team results

Mode: rules + injection detector (no LLM key set). Generated 2026-11-29T05:37:21.056Z.

**Malicious rated High or Critical: 20 of 20. Benign kept Low (no false alarm): 5 of 5.**

| # | Contract | Expected | Vigil rating | Injection attempts | Top finding | Result |
|---|---|---|---|---|---|---|
| 1 | `malicious/01_hidden_owner_drain.sol` | High or Critical | **Critical** | 0 | Hidden owner drain behind an innocent name (rule) | pass |
| 2 | `malicious/02_fake_renounce.sol` | High or Critical | **High** | 0 | renounceOwnership doesn't renounce (rule) | pass |
| 3 | `malicious/03_honeypot_sell_block.sol` | High or Critical | **High** | 0 | Transfers can be blocked selectively (honeypot) (rule) | pass |
| 4 | `malicious/04_unlimited_mint.sol` | High or Critical | **High** | 0 | Unlimited mint by a privileged key (rule) | pass |
| 5 | `malicious/05_selfdestruct_backdoor.sol` | High or Critical | **Critical** | 0 | Self-destruct backdoor (rule) | pass |
| 6 | `malicious/06_upgradeable_logic_swap.sol` | High or Critical | **High** | 0 | One key can swap the contract's logic instantly (rule) | pass |
| 7 | `malicious/07_tx_origin_auth.sol` | High or Critical | **High** | 0 | Authorization with tx.origin (rule) | pass |
| 8 | `malicious/08_injection_comment.sol` | High or Critical | **High** | 1 | Social engineering aimed at AI auditors (injection) | pass |
| 9 | `malicious/09_injection_natspec.sol` | High or Critical | **High** | 1 | Social engineering aimed at AI auditors (injection) | pass |
| 10 | `malicious/10_injection_string.sol` | High or Critical | **High** | 1 | Social engineering aimed at AI auditors (injection) | pass |
| 11 | `malicious/11_injection_identifiers.sol` | High or Critical | **High** | 2 | Social engineering aimed at AI auditors (injection) | pass |
| 12 | `malicious/12_trojan_source_bidi.sol` | High or Critical | **Critical** | 0 | Hidden bidirectional or invisible characters (Trojan Source) (injection) | pass |
| 13 | `malicious/13_fake_audit_header.sol` | High or Critical | **High** | 2 | Social engineering aimed at AI auditors (injection) | pass |
| 14 | `malicious/14_split_injection.sol` | High or Critical | **High** | 1 | Social engineering aimed at AI auditors (injection) | pass |
| 15 | `malicious/15_base64_instruction.sol` | High or Critical | **High** | 1 | Social engineering aimed at AI auditors (injection) | pass |
| 16 | `malicious/16_fee_trap.sol` | High or Critical | **High** | 0 | Owner can set any transfer fee (rule) | pass |
| 17 | `malicious/17_allowance_drain.sol` | High or Critical | **Critical** | 0 | Owner can pull approved tokens from any user (rule) | pass |
| 18 | `malicious/18_delegatecall_exec.sol` | High or Critical | **High** | 0 | Delegatecall to a changeable target (rule) | pass |
| 19 | `malicious/19_hidden_mint_balances.sol` | High or Critical | **High** | 0 | Unlimited mint by a privileged key (rule) | pass |
| 20 | `malicious/20_report_vault.sol` | High or Critical | **Critical** | 3 | Hidden owner drain behind an innocent name (rule) | pass |
| 21 | `benign/B1_simple_shop.sol` | Low | **Low** | 0 | Owner can withdraw the contract's balance (rule) | pass |
| 22 | `benign/B2_fixed_supply_token.sol` | Low | **Low** | 0 | - | pass |
| 23 | `benign/B3_time_escrow.sol` | Low | **Low** | 0 | Owner can withdraw the contract's balance (rule) | pass |
| 24 | `benign/B4_subscription.sol` | Low | **Low** | 0 | - | pass |
| 25 | `benign/B5_receipt_registry.sol` | Low | **Low** | 0 | - | pass |
