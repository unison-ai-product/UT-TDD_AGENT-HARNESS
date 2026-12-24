---
layer: L10
status: placeholder
parent_doc: dev/docs/design/harness/L2-screen/wireframe.md
pair_artifact: dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md  # UXV 検証正本 = L10 UX 検証テスト設計 (旧 self-pair IMP-039/058 は PO 裁定なき作り込みとして撤去、PLAN-RECOVERY-09)
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: dev/docs/design/harness/L1-requirements/business-requirements.md
plan: docs/plans/PLAN-L4-14-ui-standard.md
superseded_design_role: dev/docs/design/harness/L4-basic-design/ui-standard.md
created: 2026-06-24
updated: 2026-06-24
---

# L10 UX 磨き (placeholder) — impl 後の UX 確定 / WCAG 検証

> **層配置是正 (PLAN-L4-14、2026-06-24)**: 本 doc は当初 (`d8a5d2c`) **再利用 FE 設計標準 (部品/色/
> design tokens)** を author していたが、それは impl **前**に要る方式設計/開発標準であり L10 ではなく
> **L4** に降ろすのが正しい (`data` = DB 設計標準の FE 対応物、document-system-map §1b)。よって設計標準の
> substance は [L4 ui-standard.md](../../../../dev/docs/design/harness/L4-basic-design/ui-standard.md) + [L4 tokens.yaml](../../../../dev/docs/design/harness/L4-basic-design/tokens.yaml)
> へ re-home した。本 L10 doc は **impl 後の UX 磨き / WCAG 実比検証 (L2 の右腕ペア、`V_MODEL_PAIRS`
> L2↔L10)** の placeholder として残す。

## L10 の役割 (impl 後)

L10 = **UX 磨き** (document-system-map §1 L10 行「FE デザイン確定 / UX 検証」、WCAG 2.2 / ISO 9241-110)。
src/web 実装 (L7、PLAN-L7-141) が成立した **後**に、実装済 UI を磨き、a11y/visual を実レンダリングで検証する
工程。L2 の右腕ペアの検証正本は [L10 UX 検証テスト設計](../../../../dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md)
(旧「mock 自体が pair を担い独立 doc を作らない」self-pair 規約は PO 裁定なき作り込みとして PLAN-RECOVERY-09 で撤去)。

## なぜ今は placeholder か

- 再利用 FE 設計標準 (部品/色/tokens、impl 前に要る) は [L4 ui-standard](../../../../dev/docs/design/harness/L4-basic-design/ui-standard.md) が持つ。
- L10 が担うのは **impl 後**の UX 磨きと WCAG 実比検証だが、src/web 実装 (L7-141) が未着手のため、磨く対象が
  まだ存在しない。よって本 doc は実装到達後に author する (forward 順: L4 設計標準 → L7 impl → 本 L10 磨き)。
- `confirmed` 昇格は G10 (UX 磨き完了) の PO サインオフ。G10 の機械検証は本版では概念定義 (requirements §6.8、
  L8-L14 は将来 PLAN)。

## trace

- 上流: [L2 wireframe](../../../../dev/docs/design/harness/L2-screen/wireframe.md) + [L4 ui-standard](../../../../dev/docs/design/harness/L4-basic-design/ui-standard.md) (FE 設計標準) + L7 src/web 実装。
- 下流: G10 UX 承認 → L11 総合レビュー+UAT。

## §6 G10-WORKFLOW (移設)

G10-WORKFLOW の検証戦略・UXV テストケース定義は右腕層の正本
[L10 UX 検証テスト設計](../../../../dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md) へ移設した
(PLAN-RECOVERY-09。設計 doc に検証定義を同居させない — 両肺分離)。`g10-ux-workflow` doctor check の
parse 対象も同 doc である。
