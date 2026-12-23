/** U-VMSRC-006 が読む、契約の相互参照の例外の形。 */
export interface PairExceptionWorkflow {
  pair_reciprocity_exceptions: string[];
  pair_reciprocity_exception_contracts: Array<{
    layer: string;
    reason: string;
    allowed_pair_layers: string[];
  }>;
}
