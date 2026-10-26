import { create } from 'zustand';
import type { Condition, ItemKind } from '../types';

interface CartBase {
  key: string;
  code: string;
  name: string;
}

export interface LendableCartItem extends CartBase {
  // A line points at one equipment unit or one apparatus group. `itemId` is the
  // catalog the unit/group belongs to and `unitId` is the exact item or group.
  // Equipment lines stay at 1; apparatus lines carry the number of pieces.
  itemKind: ItemKind;
  itemId: string;
  unitId: string;
  quantity: number;
  /** Upper bound for an apparatus group; equipment is always 1. */
  maxQuantity?: number;
  conditionBefore: Exclude<Condition, 'DAMAGED' | 'MISSING'>;
  notes?: string;
}

export interface ChemicalCartItem extends CartBase {
  // Consumables never come back: `amount` is the mL/g taken, entered by staff.
  itemKind: 'CHEMICAL';
  chemicalId: string;
  unit: 'ML' | 'G';
  remainingAmount: number;
  amount: string;
}

export type CartItem = LendableCartItem | ChemicalCartItem;

interface TxnState {
  items: CartItem[];
  addItem: (item: CartItem) => { ok: boolean; reason?: string };
  setQuantity: (key: string, quantity: number) => { ok: boolean; reason?: string };
  setAmount: (key: string, amount: string) => { ok: boolean; reason?: string };
  removeItem: (key: string) => void;
  clear: () => void;
}

/** Catalog id plus unit/group id: what uniquely identifies a lendable line. */
export const cartKey = (itemKind: ItemKind | 'CHEMICAL', itemId: string, unitId: string) =>
  `${itemKind}:${itemId}:${unitId}`;

// Guards mirror backend rules so mistakes surface before submit. Equipment is
// one physical item per line. Apparatus is one group line: scanning the same
// group again increments its quantity, capped at the available balance.
// A chemical is one line with an amount, never a quantity.
export const useTransactionStore = create<TxnState>()((set, get) => ({
  items: [],
  addItem: (item) => {
    const { items } = get();
    const existing = items.find((i) => i.key === item.key);
    if (existing) {
      if (item.itemKind === 'CHEMICAL') {
        return { ok: false, reason: 'This chemical is already in the transaction.' };
      }
      if (existing.itemKind !== 'APPARATUS') {
        return { ok: false, reason: 'This item is already in the transaction.' };
      }
      const max = existing.maxQuantity ?? 500;
      const next = Math.min(max, existing.quantity + Math.max(1, item.quantity));
      if (next === existing.quantity) {
        return { ok: false, reason: `Only ${max} available for this group.` };
      }
      set({
        items: items.map((i) => (i.key === item.key ? { ...i, quantity: next } : i)),
      });
      return { ok: true };
    }
    set({ items: [...items, item] });
    return { ok: true };
  },
  setQuantity: (key, quantity) => {
    const existing = get().items.find((i) => i.key === key);
    if (!existing) return { ok: false, reason: 'This item is not in the transaction.' };
    if (existing.itemKind === 'EQUIPMENT') {
      return { ok: false, reason: 'Equipment is borrowed one item at a time.' };
    }
    if (existing.itemKind === 'CHEMICAL') {
      return { ok: false, reason: 'Enter an amount for a chemical.' };
    }
    const max = existing.maxQuantity ?? 500;
    const next = Math.max(1, Math.min(max, Math.floor(quantity)));
    set({
      items: get().items.map((i) => (i.key === key ? { ...i, quantity: next } : i)),
    });
    return next === quantity ? { ok: true } : { ok: false, reason: `Quantity must be between 1 and ${max}.` };
  },
  setAmount: (key, amount) => {
    const existing = get().items.find((i) => i.key === key);
    if (!existing || existing.itemKind !== 'CHEMICAL') {
      return { ok: false, reason: 'That line is not a chemical.' };
    }
    set({
      items: get().items.map((i) =>
        i.key === key && i.itemKind === 'CHEMICAL' ? { ...i, amount } : i,
      ),
    });
    return { ok: true };
  },
  removeItem: (key) => set({ items: get().items.filter((i) => i.key !== key) }),
  clear: () => set({ items: [] }),
}));
