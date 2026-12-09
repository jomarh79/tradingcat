import { describe, it, expect } from 'vitest';
import { mostrarSinRecompras, tresTpLlenos } from './marca-sin-recompras';

describe('marca sin recompras', () => {
  it('solo con los tres TP llenos', () => {
    expect(tresTpLlenos({ take_profit_1: 116.5, take_profit_2: '130', take_profit_3: 150 })).toBe(true);
    expect(tresTpLlenos({ take_profit_1: 116.5, take_profit_2: 130, take_profit_3: null })).toBe(false);
    expect(tresTpLlenos({ take_profit_1: 0, take_profit_2: 130, take_profit_3: 150 })).toBe(false);
    expect(tresTpLlenos({})).toBe(false);
  });
  it('aplica a PCP y PMP, no a los demás', () => {
    const tp = { take_profit_1: 1, take_profit_2: 2, take_profit_3: 3 };
    expect(mostrarSinRecompras(tp, 'PMP')).toBe(true);
    expect(mostrarSinRecompras(tp, 'pcp')).toBe(true);
    expect(mostrarSinRecompras(tp, 'PLP')).toBe(false);
    expect(mostrarSinRecompras(tp, null)).toBe(false);
  });
});
