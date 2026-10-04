import { create } from 'zustand';
import type { Condition } from '../types';

export interface CartItem {
  key: string; // unitId (prevents duplicate individual units)
  equipmentId: string;
  equipmentName: string;
  unitId: string;
  qrCode?: string;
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

// Guards mirror backend rules so mistakes surface before submit:
// no duplicate units, one QR-tracked unit per line.
export const useTransactionStore = create<TxnState>()((set, get) => ({
  items: [],
  addItem: (item) => {
    const { items } = get();
    if (items.some((i) => i.unitId === item.unitId)) {
      return { ok: false, reason: 'This unit is already in the transaction.' };
    }
    set({ items: [...items, item] });
    return { ok: true };
  },
  removeItem: (key) => set({ items: get().items.filter((i) => i.key !== key) }),
  clear: () => set({ items: [] }),
}));
