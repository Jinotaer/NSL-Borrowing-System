import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { inventoryItemsApi, useChemicals } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useTransactionStore, cartKey } from '../../stores/transactionStore';
import type { Chemical, InventoryItem } from '../../types';
import { isUnitCode } from '../../lib/scan';
import { isLendable } from '../../components/registry/types';
import { Button } from '../../components/ui/controls';
import { useBarcodeScannerFocus, useBarcodeSubmit, useGlobalScanFallback } from '../../hooks/useBarcodeScanner';
import { ItemCatalogPanel } from './ItemCatalogPanel';
import { BorrowCartPanel } from './BorrowCartPanel';

export function ItemsStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const items = useTransactionStore((s) => s.items);
  const addItem = useTransactionStore((s) => s.addItem);
  const setQuantity = useTransactionStore((s) => s.setQuantity);
  const setAmount = useTransactionStore((s) => s.setAmount);
  const removeItem = useTransactionStore((s) => s.removeItem);
  const [localErr, setLocalErr] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [lastAdded, setLastAdded] = useState<{ code: string; name: string; quantity: number } | null>(null);
  const inputRef = useBarcodeScannerFocus<HTMLInputElement>();

  const catalog = useQuery({
    queryKey: ['inventory', 'items', { q: query }],
    queryFn: () => inventoryItemsApi.list({ limit: 25, ...(query ? { search: query } : {}) }),
  });
  const chemicalCatalog = useChemicals({
    limit: 25,
    ...(query ? { search: query } : {}),
  });
  const totalLendableUnits = items.reduce(
    (n, i) => n + (i.itemKind === 'CHEMICAL' ? 0 : i.quantity),
    0,
  );
  const chemicalLineCount = items.reduce(
    (n, i) => n + (i.itemKind === 'CHEMICAL' ? 1 : 0),
    0,
  );

  const unavailableReason = (row: InventoryItem) => {
    if (row.itemKind === 'APPARATUS' && row.openingVerified === false) {
      return 'its opening count has not been verified';
    }
    if ((row.availableQuantity ?? 0) <= 0) return 'it has no available units';
    return `its status is ${row.status.toLowerCase().replace(/_/g, ' ')}`;
  };

  const handleAddItem = (row: InventoryItem) => {
    if (!isLendable(row)) {
      setLocalErr(`${row.code} cannot be borrowed — ${unavailableReason(row)}.`);
      setLastAdded(null);
      return;
    }
    const res = addItem({
      key: cartKey(row.itemKind, row.itemId, row.unitId),
      itemKind: row.itemKind,
      itemId: row.itemId,
      unitId: row.unitId,
      code: row.code,
      name: row.name,
      quantity: 1,
      maxQuantity: row.itemKind === 'APPARATUS' ? row.availableQuantity : 1,
      conditionBefore: row.condition === 'FAIR' ? 'FAIR' : 'GOOD',
    });
    if (!res.ok) {
      setLocalErr(res.reason ?? 'Could not add item.');
      setLastAdded(null);
    } else {
      const line = useTransactionStore.getState().items.find((i) => i.key === cartKey(row.itemKind, row.itemId, row.unitId));
      setLocalErr('');
      setLastAdded({
        code: row.code,
        name: row.name,
        quantity: line && line.itemKind !== 'CHEMICAL' ? line.quantity : 1,
      });
    }
    inputRef.current?.focus();
  };

  const handleAddChemical = (chemical: Chemical) => {
    if (!chemical.active) {
      setLocalErr(`${chemical.code} is archived and cannot be used.`);
      setLastAdded(null);
      return;
    }
    if (chemical.remainingAmount <= 0) {
      setLocalErr(`${chemical.code} has no stock remaining.`);
      setLastAdded(null);
      return;
    }
    const key = cartKey('CHEMICAL', chemical.chemicalId, chemical.chemicalId);
    const res = addItem({
      key,
      itemKind: 'CHEMICAL',
      chemicalId: chemical.chemicalId,
      code: chemical.code,
      name: chemical.name,
      unit: chemical.unit,
      remainingAmount: chemical.remainingAmount,
      amount: '',
    });
    if (!res.ok) {
      setLocalErr(res.reason ?? 'Could not add chemical.');
      setLastAdded(null);
    } else {
      setLocalErr('');
      setLastAdded({ code: chemical.code, name: chemical.name, quantity: 1 });
      setQuery('');
    }
    inputRef.current?.focus();
  };

  const handleBarcodeOrCodeSubmit = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    // A complete item/group code is a scan, not a search. Clear it before the
    // lookup so the next scan starts clean even if this one fails.
    if (isUnitCode(code)) setQuery('');
    setLastAdded(null);
    setScanning(true);
    setLocalErr('');
    try {
      const r = await inventoryItemsApi.lookupBarcode(code);
      if (r.kind === 'CHEMICAL') {
        if (!r.chemical) {
          setLocalErr('That code has no matching record.');
          return;
        }
        handleAddChemical(r.chemical);
        return;
      }
      const item = r.kind === 'EQUIPMENT' ? r.equipment : r.apparatus;
      if (!item) {
        setLocalErr('That code has no matching record.');
        return;
      }
      if (!r.borrowable) {
        const unverified = r.kind === 'APPARATUS' && r.apparatus?.openingVerified === false;
        const why = r.retired
          ? 'it is retired'
          : unverified
            ? 'its opening count has not been verified'
            : (item.availableQuantity ?? 0) <= 0
              ? 'it has no available pieces'
              : `its status is ${item.status.toLowerCase().replace(/_/g, ' ')}`;
        setLocalErr(`${item.code} cannot be borrowed — ${why}.`);
        return;
      }
      const catalogId = r.kind === 'EQUIPMENT' ? r.equipment?.equipmentId : r.apparatus?.apparatusId;
      if (!catalogId) {
        setLocalErr('That barcode is missing its inventory record.');
        return;
      }
      const key = cartKey(r.kind, catalogId, item.unitId);
      const res = addItem({
        key,
        itemKind: r.kind,
        itemId: catalogId,
        unitId: item.unitId,
        code: item.code,
        name: item.name,
        quantity: 1,
        maxQuantity: r.kind === 'APPARATUS' ? item.availableQuantity : 1,
        conditionBefore: item.condition === 'FAIR' ? 'FAIR' : 'GOOD',
      });
      if (!res.ok) {
        setLocalErr(res.reason ?? 'Could not add item.');
      } else {
        const line = useTransactionStore.getState().items.find((i) => i.key === key);
        setLocalErr('');
        setLastAdded({
          code: item.code,
          name: item.name,
          quantity: line && line.itemKind !== 'CHEMICAL' ? line.quantity : 1,
        });
        setQuery('');
      }
    } catch (e) {
      // If barcode lookup fails, check if an exact match exists in the currently loaded items
      const match = (catalog.data?.items ?? []).find(
        (it) => it.code.toUpperCase() === code || it.serialNumber?.toUpperCase() === code,
      );
      if (match) {
        handleAddItem(match);
        setQuery('');
      } else {
        const n = toError(e);
        setLocalErr(friendlyError(n.code, n.message));
      }
    } finally {
      setScanning(false);
      inputRef.current?.focus();
    }
  };

  const scan = useBarcodeSubmit((code) => { void handleBarcodeOrCodeSubmit(code); });
  // A scan can land while focus is on Add/Remove/Review instead of the input.
  useGlobalScanFallback(scan.submit);


  const handleRemoveItem = (key: string) => {
    removeItem(key);
    setLastAdded(null);
    inputRef.current?.focus();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <ItemCatalogPanel
          query={query}
          onQueryChange={setQuery}
          inputRef={inputRef}
          scan={scan}
          scanning={scanning}
          localErr={localErr}
          onClearLocalErr={() => setLocalErr('')}
          lastAdded={lastAdded}
          catalog={catalog}
          chemicalCatalog={chemicalCatalog}
          items={items}
          onAddItem={handleAddItem}
          onAddChemical={handleAddChemical}
        />
        <BorrowCartPanel
          items={items}
          totalLendableUnits={totalLendableUnits}
          chemicalLineCount={chemicalLineCount}
          onSetQuantity={setQuantity}
          onSetAmount={setAmount}
          onRemove={handleRemoveItem}
        />
      </div>

      {/* Modal bottom actions - spans full modal width */}
      <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <Button onClick={onNext} disabled={items.length === 0}>
          Review ({items.length})
        </Button>
      </div>
    </div>
  );
}
