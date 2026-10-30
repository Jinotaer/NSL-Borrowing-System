import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, X, RotateCcw, Filter, Check, Printer, Upload } from 'lucide-react';
import { useChemicals, useInventoryItems, chemicalApi } from '../../features/queries';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, TextInput } from '../../components/ui/controls';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { InventoryItemsTable } from '../../components/registry/InventoryItemsTable';
import { PrintLabelSheet, type PrintTarget } from '../../components/registry/PrintLabelSheet';
import { NewEquipmentDialog } from '../../components/registry/NewEquipmentDialog';
import { NewApparatusDialog } from '../../components/registry/NewApparatusDialog';
import { AddUnitsDialog } from '../../components/registry/AddUnitsDialog';
import { EditItemDialog } from '../../components/registry/EditItemDialog';
import { EquipmentDetailsDialog } from '../../components/registry/EquipmentDetailsDialog';
import { ImportInventoryDialog } from '../../components/registry/ImportInventoryDialog';
import { VerifyOpeningDialog } from '../../components/registry/VerifyOpeningDialog';
import { ChemicalsTable } from '../../components/chemicals/ChemicalsTable';
import {
  AdjustChemicalDialog, EditChemicalDialog, NewChemicalDialog, ReceiveChemicalDialog,
} from '../../components/chemicals/ChemicalDialogs';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { useAuthStore } from '../../stores/authStore';
import { friendlyError } from '../../constants';
import { toError } from '../../services/api/client';
import {
  STATUS_OPTIONS, REGISTRY_META,
  type RegistryKind, type SortField, type SortOrder,
} from '../../components/registry/types';
import type { Apparatus, Chemical, InventoryItem, RegistryUnit } from '../../types';

const PAGE_SIZES = [10, 25, 50, 100];

// Equipment and Apparatus are peers with different vocabularies, so the page
// works inside one registry at a time: the segmented switch is the context, and
// every label on screen follows it, including the button that registers the next
// catalog. Picking a registry is never a "filter" to reset. Chemicals are
// consumables, so they share the page but have their own stock rows.
type Kind = RegistryKind | 'CHEMICAL';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'EQUIPMENT', label: 'Equipment' },
  { value: 'APPARATUS', label: 'Apparatus' },
  { value: 'CHEMICAL', label: 'Chemicals' },
];

const CHEMICAL_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const CHEMICAL_META = {
  label: 'Chemical',
  plural: 'chemicals',
  definition: 'Consumable liquids and powders tracked by remaining amount, not by loan.',
  examples: 'hydrochloric acid, sodium chloride',
};

export function InventoryPage() {
  const [searchParams] = useSearchParams();
  const urlSearch = searchParams.get('search') ?? '';
  const urlKind = searchParams.get('kind')?.toUpperCase();
  const initialKind: Kind =
    urlKind === 'APPARATUS' ? 'APPARATUS' : urlKind === 'CHEMICAL' ? 'CHEMICAL' : 'EQUIPMENT';

  const [search, setSearch] = useState(urlSearch);
  const [debounced, setDebounced] = useState(urlSearch);
  const [kind, setKind] = useState<Kind>(initialKind);
  const [status, setStatus] = useState('');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<SortField>('code');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [labels, setLabels] = useState<PrintTarget[] | null>(null);
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [addKind, setAddKind] = useState<RegistryKind | null>(null);
  const [addUnitsTo, setAddUnitsTo] = useState<{
    itemKind: RegistryKind;
    itemId: string;
    code: string;
    name: string;
  } | null>(null);
  const [editTarget, setEditTarget] = useState<InventoryItem | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<InventoryItem | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<{ itemId: string; code: string; name: string; pendingQuantity: number } | null>(null);
  const [addChemicalOpen, setAddChemicalOpen] = useState(false);
  const [editChemical, setEditChemical] = useState<Chemical | null>(null);
  const [receiveChemical, setReceiveChemical] = useState<Chemical | null>(null);
  const [adjustChemical, setAdjustChemical] = useState<Chemical | null>(null);
  const [archiveChemical, setArchiveChemical] = useState<Chemical | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const statusMenuRef = useRef<HTMLDivElement>(null);
  const statusButtonRef = useRef<HTMLButtonElement>(null);

  const push = useUiStore((s) => s.push);
  const role = useAuthStore((s) => s.user?.role);
  const isChemical = kind === 'CHEMICAL';
  const meta = isChemical ? CHEMICAL_META : REGISTRY_META[kind];
  const statusOptions = isChemical ? CHEMICAL_STATUS_OPTIONS : STATUS_OPTIONS;
  const statusLabel = statusOptions.find((o) => o.value === status)?.label;

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null && q !== search) {
      setSearch(q);
      setDebounced(q);
    }
    const k = searchParams.get('kind')?.toUpperCase();
    if (k === 'EQUIPMENT' || k === 'APPARATUS' || k === 'CHEMICAL') {
      setKind(k as Kind);
    }
  }, [searchParams]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Selections belong to the rows currently on screen. Paging, filtering or
  // switching registries must not leave hidden barcodes queued for printing.
  useEffect(() => {
    setSelectedCodes((prev) => (prev.size === 0 ? prev : new Set()));
  }, [kind, page, pageSize, debounced, status]);

  useEffect(() => {
    if (!statusMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setStatusMenuOpen(false);
      statusButtonRef.current?.focus();
    };
    window.addEventListener('click', onClickOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onClickOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [statusMenuOpen]);

  const list = useInventoryItems({
    page,
    limit: pageSize,
    kind,
    sort: sortField,
    dir: sortOrder,
    ...(debounced ? { search: debounced } : {}),
    ...(status ? { status } : {}),
  }, !isChemical);

  const chemicalList = useChemicals({
    page,
    limit: pageSize,
    ...(debounced ? { search: debounced } : {}),
    ...(status ? { status } : {}),
  }, isChemical);

  // The server filters, sorts AND pages, so the rows already arrive in the order
  // the header claims. Re-sorting here would only shuffle the current page and
  // make `aria-sort` report a table-wide order it never applied.
  const pageRows = isChemical ? [] : list.data?.items ?? [];
  const chemicalRows = chemicalList.data?.items ?? [];
  const selectableRows = isChemical ? chemicalRows : pageRows;
  const selectedRows = selectableRows.filter((row) => selectedCodes.has(row.code));

  const total = (isChemical ? chemicalList.data?.total : list.data?.total) ?? 0;
  const activeQuery = isChemical ? chemicalList : list;

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  // Switching registry starts that registry from its own first page.
  const switchKind = (next: Kind) => {
    setKind(next);
    setStatus('');
    setPage(1);
  };

  const toggleRow = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedCodes((prev) => {
      const all = selectableRows.length > 0 && selectableRows.every((row) => prev.has(row.code));
      return all ? new Set() : new Set(selectableRows.map((row) => row.code));
    });
  };

  const printRows = (rows: InventoryItem[]) => {
    if (rows.length === 0) return;
    setLabels(rows.map((row) => ({
      code: row.code,
      name: row.name,
      serialNumber: row.serialNumber,
    })));
  };

  const printSelected = () => {
    if (!isChemical) {
      printRows(pageRows.filter((row) => selectedCodes.has(row.code)));
      return;
    }
    const rows = chemicalRows.filter((row) => selectedCodes.has(row.code));
    if (rows.length === 0) return;
    setLabels(rows.map((row) => ({ code: row.code, name: row.name })));
  };

  const restoreChemical = async (chemical: Chemical) => {
    try {
      await chemicalApi.restore(chemical.chemicalId);
      push({ kind: 'success', title: `${chemical.code} restored to active stock.` });
      chemicalList.refetch();
    } catch (e) {
      const n = toError(e);
      push({ kind: 'error', title: friendlyError(n.code, n.message) });
    }
  };

  // Search and status are filters the staff can undo. The registry is the
  // context they are standing in, so Reset leaves it where it is.
  const activeFiltersCount = (search ? 1 : 0) + (status ? 1 : 0);

  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setPage(1);
  };

  function afterEquipmentCreate(r: { itemId: string; code: string; name: string; units: RegistryUnit[] }) {
    setAddKind(null);
    list.refetch();
    if (r.units.length === 0) {
      setAddUnitsTo({ itemKind: 'EQUIPMENT', itemId: r.itemId, code: r.code, name: r.name });
      return;
    }
    push({
      kind: 'info',
      title: 'Label ready. Stock is available to borrow.',
    });
    setLabels(r.units.map((u) => ({ code: u.code, name: r.name, serialNumber: u.serialNumber })));
  }

  function afterApparatusCreate(r: {
    itemId: string;
    code: string;
    name: string;
    groupCode: string;
    initialQuantity: number;
  }) {
    setAddKind(null);
    list.refetch();
    push({
      kind: 'info',
      title: `${r.groupCode} needs an opening count check.`,
      body: 'Verify the physical count before this group can be borrowed.',
    });
    setVerifyTarget({
      itemId: r.itemId,
      code: r.groupCode,
      name: r.name,
      pendingQuantity: r.initialQuantity,
    });
  }

  function afterAddUnits(result: RegistryUnit[] | Apparatus, target: { itemKind: RegistryKind; itemId: string; code: string; name: string }) {
    setAddUnitsTo(null);
    list.refetch();
    if (Array.isArray(result)) {
      if (result.length === 0) return;
      push({ kind: 'info', title: 'Label ready. Stock is available to borrow.' });
      setLabels(result.map((u) => ({ code: u.code, name: target.name, serialNumber: u.serialNumber })));
      return;
    }
    const pending = result.group.quantities.pending;
    if (pending > 0) {
      setVerifyTarget({
        itemId: result.apparatusId,
        code: result.group.code,
        name: result.name,
        pendingQuantity: pending,
      });
    }
  }

  const filtered = activeFiltersCount > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={meta.label}
        subtitle={meta.definition}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5"
            >
              <Upload className="h-4 w-4" aria-hidden />
              <span>Import</span>
            </Button>
            {isChemical ? (
              <Button
                onClick={() => setAddChemicalOpen(true)}
                className="inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                <span>Add chemical</span>
              </Button>
            ) : (
              <Button
                onClick={() => setAddKind(kind)}
                className="inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                <span>Add {meta.label.toLowerCase()}</span>
              </Button>
            )}
          </div>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
        <div className="border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
                <TextInput
                  type="text"
                  aria-label={`Search ${meta.plural.toLowerCase()}`}
                  placeholder={
                    isChemical
                      ? 'Search name, code or specification…'
                      : `Search name, code, item code or ${kind === 'APPARATUS' ? 'category' : 'serial'}…`
                  }
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-xl border-slate-200 py-2.5 pl-10 pr-8"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-600 transition-colors hover:text-slate-900"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
              <div
                className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200/80"
                role="radiogroup"
                aria-label="Choose registry"
              >
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    role="radio"
                    aria-checked={kind === k.value}
                    onClick={() => switchKind(k.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      kind === k.value ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              {/* Icon-only, exactly like the role filter on the users table:
                  the label lives in the popover, the button stays a square. */}
              <div className="relative inline-block" ref={statusMenuRef}>
                <button
                  ref={statusButtonRef}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setStatusMenuOpen((v) => !v);
                  }}
                  className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
                    statusMenuOpen || status
                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  title="Filter by status"
                  aria-label={status ? `Filter by status: ${statusLabel} selected` : 'Filter by status'}
                  aria-expanded={statusMenuOpen}
                >
                  <Filter className="h-4 w-4" aria-hidden />
                  {status && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white tnum" aria-hidden="true">
                      1
                    </span>
                  )}
                </button>

                {statusMenuOpen && (
                  <div
                    className="absolute right-0 z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5"
                    role="radiogroup"
                    aria-label="Filter by status"
                  >
                    <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Status
                    </p>
                    {statusOptions.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={status === o.value}
                        onClick={() => {
                          setStatus(o.value);
                          setPage(1);
                          setStatusMenuOpen(false);
                          statusButtonRef.current?.focus();
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                          status === o.value ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{o.label}</span>
                        {status === o.value && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {!activeQuery.isPending && !activeQuery.isError && selectedRows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-lab-50/60 px-4 py-3">
            <p className="text-xs font-semibold text-slate-700">
              <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-lab-600 px-1.5 text-[10px] font-bold text-white tnum">
                {selectedRows.length}
              </span>
              {selectedRows.length === 1 ? 'label selected' : 'labels selected'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedCodes(new Set())}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
              >
                Clear
              </button>
              <Button
                onClick={printSelected}
                className="inline-flex items-center gap-1.5 text-xs"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden />
                <span>Print selected ({selectedRows.length})</span>
              </Button>
            </div>
          </div>
        )}

        {activeQuery.isPending ? (
          <div className="p-4"><TableSkeleton cols={kind === 'APPARATUS' ? 8 : 7} rows={6} /></div>
        ) : activeQuery.isError ? (
          <div className="p-4">
            <ErrorBanner message={`Cannot load ${meta.plural.toLowerCase()} from the local service.`} onRetry={() => activeQuery.refetch()} />
          </div>
        ) : isChemical ? (
          <ChemicalsTable
            rows={chemicalRows}
            canArchive={role === 'ADMIN'}
            selectedCodes={selectedCodes}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            onAdd={() => setAddChemicalOpen(true)}
            onPrint={(c) => setLabels([{ code: c.code, name: c.name }])}
            onReceive={setReceiveChemical}
            onAdjust={setAdjustChemical}
            onEdit={setEditChemical}
            onArchive={setArchiveChemical}
            onRestore={restoreChemical}
          />
        ) : pageRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={
                filtered
                  ? 'No matching items'
                  : `No ${meta.plural.toLowerCase()} registered yet`
              }
              body={
                filtered
                  ? `Try a different name, code, ${kind === 'APPARATUS' ? 'category' : 'serial number'}, or status.`
                  : `${meta.definition} Register one, then add the items: ${meta.examples}.`
              }
              action={
                filtered ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear filters
                  </Button>
                ) : (
                  <Button onClick={() => setAddKind(kind)} className="mt-2 text-xs">
                    Register {meta.label.toLowerCase()}
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <InventoryItemsTable
            rows={pageRows}
            kind={kind}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onPrint={printRows}
            selectedCodes={selectedCodes}
            onToggleRow={toggleRow}
            onToggleAll={toggleAll}
            onAddItems={(row) =>
              setAddUnitsTo({
                itemKind: row.itemKind,
                itemId: row.itemId,
                code: row.catalogCode,
                name: row.name,
              })
            }
            onEdit={setEditTarget}
            onEditDetails={setDetailsTarget}
            onVerify={(row) =>
              setVerifyTarget({
                itemId: row.itemId,
                code: row.code,
                name: row.name,
                pendingQuantity: row.pendingQuantity ?? 0,
              })
            }
          />
        )}

        <Pagination
          currentPage={page}
          totalItems={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={PAGE_SIZES}
        />
      </div>

      {addKind === 'EQUIPMENT' && (
        <NewEquipmentDialog
          onClose={() => setAddKind(null)}
          onDone={afterEquipmentCreate}
        />
      )}
      {addKind === 'APPARATUS' && (
        <NewApparatusDialog
          onClose={() => setAddKind(null)}
          onDone={afterApparatusCreate}
        />
      )}

      {addUnitsTo && (
        <AddUnitsDialog
          itemKind={addUnitsTo.itemKind}
          itemId={addUnitsTo.itemId}
          code={addUnitsTo.code}
          name={addUnitsTo.name}
          onClose={() => setAddUnitsTo(null)}
          onDone={(result) => afterAddUnits(result, addUnitsTo)}
        />
      )}

      {verifyTarget && (
        <VerifyOpeningDialog
          target={verifyTarget}
          onClose={() => setVerifyTarget(null)}
          onDone={() => {
            const done = verifyTarget;
            setVerifyTarget(null);
            list.refetch();
            setLabels([{ code: done.code, name: done.name }]);
          }}
        />
      )}

      {editTarget && (
        <EditItemDialog
          item={editTarget}
          onClose={() => setEditTarget(null)}
          onDone={(result) => {
            setEditTarget(null);
            list.refetch();
            // A move mints a new unit code, so the old sticker is dead. Offer
            // the replacement label while the staff member is still here.
            if (result.moved) {
              setLabels([{
                code: result.code,
                name: result.name,
                serialNumber: result.serialNumber,
              }]);
            }
          }}
        />
      )}

      {detailsTarget && (
        <EquipmentDetailsDialog
          item={detailsTarget}
          onClose={() => setDetailsTarget(null)}
          onDone={() => {
            setDetailsTarget(null);
            list.refetch();
          }}
        />
      )}

      {importOpen && (
        <ImportInventoryDialog
          kind={kind}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setSelectedCodes(new Set());
            setPage(1);
            if (kind === 'CHEMICAL') chemicalList.refetch();
            else list.refetch();
          }}
        />
      )}

      {labels && labels.length > 0 && (
        <PrintLabelSheet items={labels} onClose={() => setLabels(null)} />
      )}

      {addChemicalOpen && (
        <NewChemicalDialog
          onClose={() => setAddChemicalOpen(false)}
          onDone={() => {
            setAddChemicalOpen(false);
            chemicalList.refetch();
          }}
        />
      )}

      {editChemical && (
        <EditChemicalDialog
          chemical={editChemical}
          onClose={() => setEditChemical(null)}
          onDone={() => {
            setEditChemical(null);
            chemicalList.refetch();
          }}
        />
      )}

      {receiveChemical && (
        <ReceiveChemicalDialog
          chemical={receiveChemical}
          onClose={() => setReceiveChemical(null)}
          onDone={() => {
            setReceiveChemical(null);
            chemicalList.refetch();
          }}
        />
      )}

      {adjustChemical && (
        <AdjustChemicalDialog
          chemical={adjustChemical}
          onClose={() => setAdjustChemical(null)}
          onDone={() => {
            setAdjustChemical(null);
            chemicalList.refetch();
          }}
        />
      )}

      {archiveChemical && (
        <ConfirmDialog
          title={`Archive ${archiveChemical.code}?`}
          body={`${archiveChemical.name} will no longer be available for usage or restocking. Its usage history and past reports stay intact.`}
          confirmLabel="Archive chemical"
          danger
          busy={archiveBusy}
          onCancel={() => setArchiveChemical(null)}
          onConfirm={async () => {
            setArchiveBusy(true);
            try {
              await chemicalApi.archive(archiveChemical.chemicalId);
              push({ kind: 'success', title: `${archiveChemical.code} archived.` });
              setArchiveChemical(null);
              chemicalList.refetch();
            } catch (e) {
              const n = toError(e);
              push({ kind: 'error', title: friendlyError(n.code, n.message) });
            } finally {
              setArchiveBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}