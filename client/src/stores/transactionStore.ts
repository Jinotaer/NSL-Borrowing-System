import { create } from 'zustand';
import type { Condition, ItemKind } from '../types';

export interface CartItem {
  // One physical item per line. `itemId` is the catalog the unit belongs to and
  // `unitId` the exact item — an equipmentId and an apparatusId can never
  // collide but must not be conflated either, and two units of one catalog are
  // distinct objects that may both be borrowed on the same transaction.
  key: string;
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  code: string;
  name: string;
  quantity: 1;
  conditionBefore: Exclude<Condition, 'DAMAGED' | 'MISSING'>;
  notes?: string;
}

interface TxnState {
  items: CartItem[];
  addItem: (item: CartItem) => { ok: boolean; reason?: string };
  removeItem: (key: string) => void;
  clear: () => void;
}

/** Catalog id plus unit id: what uniquely identifies a physical item. */
export const cartKey = (itemKind: ItemKind, itemId: string, unitId: string) =>
  `${itemKind}:${itemId}:${unitId}`;

// Guards mirror backend rules so mistakes surface before submit: each physical
// unit can appear at most once per transaction, whichever registry it is in.
// Units are keyed by unitId, not itemId, so borrowing two beakers from the same
// catalog in one visit is allowed.
export const useTransactionStore = create<TxnState>()((set, get) => ({
  items: [],
  addItem: (item) => {
    const { items } = get();
    if (items.some((i) => i.key === item.key)) {
      return { ok: false, reason: 'This item is already in the transaction.' };
    }
    set({ items: [...items, item] });
    return { ok: true };
  },
  removeItem: (key) => set({ items: get().items.filter((i) => i.key !== key) }),
  clear: () => set({ items: [] }),
}));
