import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { chemicalApi, qk } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Button, Field, TextInput, Select } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { Chemical, ChemicalForm } from '../../types';

const unitFor = (form: ChemicalForm) => (form === 'LIQUID' ? 'mL' : 'g');

const OTHER_LABEL = 'Other…';
const PACKAGE_PRESETS = ['Bottle', 'Set'];
const initialPackageChoice = (label: string) =>
  PACKAGE_PRESETS.includes(label) ? label : OTHER_LABEL;

function errorText(e: unknown) {
  const n = toError(e);
  return friendlyError(n.code, n.message);
}

function useInvalidateChemicals() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.chemicals });
    qc.invalidateQueries({ queryKey: ['reports'] });
  };
}

export function NewChemicalDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (chemical: Chemical) => void;
}) {
  const push = useUiStore((s) => s.push);
  const invalidate = useInvalidateChemicals();
  const [form, setForm] = useState<ChemicalForm>('LIQUID');
  const [name, setName] = useState('');
  const [specification, setSpecification] = useState('');
  const [packageChoice, setPackageChoice] = useState('Bottle');
  const [customPackageLabel, setCustomPackageLabel] = useState('');
  const [casNumber, setCasNumber] = useState('');
  const [supplier, setSupplier] = useState('');
  const [dateIn, setDateIn] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [packageSize, setPackageSize] = useState('500');
  const [packageCount, setPackageCount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const size = Number(packageSize);
    const count = Number(packageCount);
    const packageLabel = packageChoice === OTHER_LABEL ? customPackageLabel.trim() : packageChoice;
    if (!name.trim()) { setError('Name is required.'); return; }
    if (!packageLabel) { setError('Package label is required.'); return; }
    if (!(size > 0)) { setError('Amount per package must be greater than zero.'); return; }
    if (!Number.isInteger(count) || count < 1) { setError('Number of packages must be a whole number.'); return; }
    setBusy(true);
    setError('');
    try {
      const chemical = await chemicalApi.create({
        name: name.trim(),
        specification: specification.trim() || undefined,
        form,
        packageLabel,
        packageSize: size,
        packageCount: count,
        casNumber: casNumber.trim() || undefined,
        supplier: supplier.trim() || undefined,
        dateIn: dateIn || undefined,
        expirationDate: expirationDate || undefined,
      });
      invalidate();
      push({ kind: 'success', title: `${chemical.code} registered.`, body: `${chemical.remainingAmount} ${unitFor(form)} on hand.` });
      onDone(chemical);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} aria-label="New chemical form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Register Chemical</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>
          <DialogBody className="pt-2">
            <div className="space-y-4 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
              <Field label="Name">
                <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hydrochloric Acid" autoFocus />
              </Field>
              <Field label="Specification (optional)" hint="Concentration or grade, e.g. 0.1 M or AR grade.">
                <TextInput value={specification} onChange={(e) => setSpecification(e.target.value)} placeholder="e.g. 0.1 M" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Form">
                  <Select value={form} onChange={(e) => setForm(e.target.value as ChemicalForm)}>
                    <option value="LIQUID">Liquid (mL)</option>
                    <option value="POWDER">Powder (g)</option>
                  </Select>
                </Field>
                <Field label={`Package label`} hint="Bottle, pack, jar, sachet...">
                  <Select value={packageChoice} onChange={(e) => setPackageChoice(e.target.value)}>
                    {PACKAGE_PRESETS.map((label) => (
                      <option key={label} value={label}>{label}</option>
                    ))}
                    <option value={OTHER_LABEL}>{OTHER_LABEL}</option>
                  </Select>
                </Field>
                {packageChoice === OTHER_LABEL && (
                  <Field label="Custom package label">
                    <TextInput
                      value={customPackageLabel}
                      onChange={(e) => setCustomPackageLabel(e.target.value)}
                      placeholder="e.g. Sachet"
                    />
                  </Field>
                )}
                <Field label={`${unitFor(form)} per package`}>
                  <TextInput type="number" min="0.001" step="any" value={packageSize} onChange={(e) => setPackageSize(e.target.value)} className="tnum" />
                </Field>
                <Field label="Number of packages">
                  <TextInput type="number" min="1" step="1" value={packageCount} onChange={(e) => setPackageCount(e.target.value)} className="tnum" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="CAS No. (optional)">
                  <TextInput value={casNumber} onChange={(e) => setCasNumber(e.target.value)} placeholder="e.g. 7647-01-0" />
                </Field>
                <Field label="Supplier (optional)">
                  <TextInput value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier name" />
                </Field>
                <Field label="Date in (optional)">
                  <TextInput type="date" value={dateIn} onChange={(e) => setDateIn(e.target.value)} />
                </Field>
                <Field label="Expiration date (optional)">
                  <TextInput type="date" value={expirationDate} onChange={(e) => setExpirationDate(e.target.value)} />
                </Field>
              </div>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{error}</p>}
            </div>
          </DialogBody>
          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Registering…' : 'Register Chemical'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditChemicalDialog({
  chemical,
  onClose,
  onDone,
}: {
  chemical: Chemical;
  onClose: () => void;
  onDone: (chemical: Chemical) => void;
}) {
  const push = useUiStore((s) => s.push);
  const invalidate = useInvalidateChemicals();
  const [name, setName] = useState(chemical.name);
  const [specification, setSpecification] = useState(chemical.specification ?? '');
  const [packageChoice, setPackageChoice] = useState(initialPackageChoice(chemical.packageLabel));
  const [customPackageLabel, setCustomPackageLabel] = useState(
    PACKAGE_PRESETS.includes(chemical.packageLabel) ? '' : chemical.packageLabel,
  );
  const [casNumber, setCasNumber] = useState(chemical.casNumber ?? '');
  const [supplier, setSupplier] = useState(chemical.supplier ?? '');
  const [dateIn, setDateIn] = useState(chemical.dateIn ?? '');
  const [expirationDate, setExpirationDate] = useState(chemical.expirationDate ?? '');
  const [packageSize, setPackageSize] = useState(String(chemical.packageSize));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const size = Number(packageSize);
    const packageLabel = packageChoice === OTHER_LABEL ? customPackageLabel.trim() : packageChoice;
    if (!name.trim()) { setError('Name is required.'); return; }
    if (!packageLabel) { setError('Package label is required.'); return; }
    if (!(size > 0)) { setError('Amount per package must be greater than zero.'); return; }
    setBusy(true);
    setError('');
    try {
      const updated = await chemicalApi.update(chemical.chemicalId, {
        name: name.trim(),
        specification: specification.trim() || undefined,
        packageLabel,
        packageSize: size,
        casNumber: casNumber.trim(),
        supplier: supplier.trim(),
        dateIn,
        expirationDate,
      });
      invalidate();
      push({ kind: 'success', title: `${updated.code} updated.` });
      onDone(updated);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} aria-label="Edit chemical form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Edit {chemical.code}</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>
          <DialogBody className="pt-2">
            <div className="space-y-4 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
              <Field label="Name">
                <TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              </Field>
              <Field label="Specification (optional)">
                <TextInput value={specification} onChange={(e) => setSpecification(e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Package label">
                  <Select value={packageChoice} onChange={(e) => setPackageChoice(e.target.value)}>
                    {PACKAGE_PRESETS.map((label) => (
                      <option key={label} value={label}>{label}</option>
                    ))}
                    <option value={OTHER_LABEL}>{OTHER_LABEL}</option>
                  </Select>
                </Field>
                {packageChoice === OTHER_LABEL && (
                  <Field label="Custom package label">
                    <TextInput
                      value={customPackageLabel}
                      onChange={(e) => setCustomPackageLabel(e.target.value)}
                      placeholder="e.g. Sachet"
                    />
                  </Field>
                )}
                <Field label={`${chemical.unit === 'ML' ? 'mL' : 'g'} per package`}>
                  <TextInput type="number" min="0.001" step="any" value={packageSize} onChange={(e) => setPackageSize(e.target.value)} className="tnum" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="CAS No. (optional)">
                  <TextInput value={casNumber} onChange={(e) => setCasNumber(e.target.value)} placeholder="e.g. 7647-01-0" />
                </Field>
                <Field label="Supplier (optional)">
                  <TextInput value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier name" />
                </Field>
                <Field label="Date in (optional)">
                  <TextInput type="date" value={dateIn} onChange={(e) => setDateIn(e.target.value)} />
                </Field>
                <Field label="Expiration date (optional)">
                  <TextInput type="date" value={expirationDate} onChange={(e) => setExpirationDate(e.target.value)} />
                </Field>
              </div>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{error}</p>}
            </div>
          </DialogBody>
          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReceiveChemicalDialog({
  chemical,
  onClose,
  onDone,
}: {
  chemical: Chemical;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const invalidate = useInvalidateChemicals();
  const [packageCount, setPackageCount] = useState('1');
  const [packageSize, setPackageSize] = useState(String(chemical.packageSize));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const unit = chemical.unit === 'ML' ? 'mL' : 'g';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const count = Number(packageCount);
    const size = Number(packageSize);
    if (!Number.isInteger(count) || count < 1) { setError('Number of packages must be a whole number.'); return; }
    if (!(size > 0)) { setError('Amount per package must be greater than zero.'); return; }
    setBusy(true);
    setError('');
    try {
      await chemicalApi.receive(chemical.chemicalId, {
        packageCount: count,
        packageSize: size,
        notes: notes.trim() || undefined,
      });
      invalidate();
      push({ kind: 'success', title: `${chemical.code} stock received.`, body: `${count * size} ${unit} added.` });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} aria-label="Receive chemical stock form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Receive stock — {chemical.code}</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>
          <DialogBody className="pt-2">
            <div className="space-y-4 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
              <p className="text-sm text-slate-600">
                {chemical.name} · {chemical.remainingAmount} {unit} on hand
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Number of packages">
                  <TextInput type="number" min="1" step="1" value={packageCount} onChange={(e) => setPackageCount(e.target.value)} className="tnum" autoFocus />
                </Field>
                <Field label={`${unit} per package`}>
                  <TextInput type="number" min="0.001" step="any" value={packageSize} onChange={(e) => setPackageSize(e.target.value)} className="tnum" />
                </Field>
              </div>
              <Field label="Notes (optional)">
                <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Supplier, delivery reference..." />
              </Field>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{error}</p>}
            </div>
          </DialogBody>
          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Receiving…' : 'Receive stock'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AdjustChemicalDialog({
  chemical,
  onClose,
  onDone,
}: {
  chemical: Chemical;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const invalidate = useInvalidateChemicals();
  const [direction, setDirection] = useState<'IN' | 'OUT'>('OUT');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const unit = chemical.unit === 'ML' ? 'mL' : 'g';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) { setError('Enter an amount greater than zero.'); return; }
    if (!reason.trim()) { setError('Reason is required.'); return; }
    setBusy(true);
    setError('');
    try {
      await chemicalApi.adjust(chemical.chemicalId, {
        direction,
        amount: value,
        reason: reason.trim(),
      });
      invalidate();
      push({ kind: 'success', title: `${chemical.code} stock adjusted.` });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} aria-label="Adjust chemical stock form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Adjust stock — {chemical.code}</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>
          <DialogBody className="pt-2">
            <div className="space-y-4 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
              <p className="text-sm text-slate-600">
                {chemical.name} · {chemical.remainingAmount} {unit} on hand
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Direction">
                  <Select value={direction} onChange={(e) => setDirection(e.target.value as 'IN' | 'OUT')}>
                    <option value="OUT">Remove from stock</option>
                    <option value="IN">Add to stock</option>
                  </Select>
                </Field>
                <Field label={`Amount (${unit})`}>
                  <TextInput type="number" min="0.001" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="tnum" autoFocus />
                </Field>
              </div>
              <Field label="Reason" hint="Written to the stock ledger, e.g. spillage or correction.">
                <TextInput value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Spillage during transfer" />
              </Field>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{error}</p>}
            </div>
          </DialogBody>
          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Adjusting…' : 'Apply adjustment'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
