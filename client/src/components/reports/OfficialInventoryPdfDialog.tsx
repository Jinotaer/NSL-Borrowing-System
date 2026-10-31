import { useState, useRef } from 'react';
import { Printer, X, FileText, Check, Settings2 } from 'lucide-react';
import { useChemicals, useInventoryItems } from '../../features/queries';
import { useAuthStore } from '../../stores/authStore';
import { Button, TextInput, Select } from '../ui/controls';
import { Dialog, DialogContent, DialogClose } from '../ui/dialog';
import buksuLogo from '../../assets/buksu.png';

export type InventoryFormType = 'CHEMICALS' | 'APPARATUS' | 'EQUIPMENT';

const FORM_CONFIG: Record<
  InventoryFormType,
  {
    code: string;
    title: string;
    subtitle: string;
    issueDate: string;
    defaultRoom: string;
  }
> = {
  CHEMICALS: {
    code: 'NSD-F-03L',
    title: 'Inventory of Laboratory Chemicals',
    subtitle: 'Consumable chemicals, CAS numbers, quantities, suppliers, and expiration dates',
    issueDate: 'June 13, 2018',
    defaultRoom: 'B-2-10 (Stockroom)',
  },
  APPARATUS: {
    code: 'NSD-F-04L',
    title: 'Inventory of Laboratory Apparatus Form',
    subtitle: 'Glassware, containers, tools grouped by category (Biology, Chemistry, etc.)',
    issueDate: 'June 13, 2018',
    defaultRoom: 'B-2-09 & B-2-10 (stockroom)',
  },
  EQUIPMENT: {
    code: 'NSD-F-05L',
    title: 'Inventory of Science Laboratory Equipment Form',
    subtitle: 'Instruments and machines grouped by category with supplier and date acquired',
    issueDate: 'July 23, 2019',
    defaultRoom: 'NEW CAS BUILDING/ B-2-9, B-2-10',
  },
};

function formatCurrentDate() {
  const d = new Date();
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function OfficialInventoryPdfDialog({
  initialType = 'CHEMICALS',
  onClose,
}: {
  initialType?: InventoryFormType;
  onClose: () => void;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const [formType, setFormType] = useState<InventoryFormType>(initialType);
  const [roomNo, setRoomNo] = useState(FORM_CONFIG[initialType].defaultRoom);
  const [inspectionDate, setInspectionDate] = useState(formatCurrentDate());
  const [preparedBy, setPreparedBy] = useState(currentUser?.fullName ?? '');
  const [approvedBy, setApprovedBy] = useState('');
  const [showConfig, setShowConfig] = useState(false);

  // Load all items (up to 2000 items) for complete reporting
  const chemicalsQuery = useChemicals({ limit: 2000 });
  const apparatusQuery = useInventoryItems({ kind: 'APPARATUS', limit: 2000 });
  const equipmentQuery = useInventoryItems({ kind: 'EQUIPMENT', limit: 2000 });

  const chemicals = chemicalsQuery.data?.items ?? [];
  const apparatus = apparatusQuery.data?.items ?? [];
  const equipment = equipmentQuery.data?.items ?? [];

  const handleTypeChange = (next: InventoryFormType) => {
    setFormType(next);
    setRoomNo(FORM_CONFIG[next].defaultRoom);
  };

  const handlePrint = () => {
    window.print();
  };

  const cfg = FORM_CONFIG[formType];

  // Group apparatus by category
  const apparatusByCategory = apparatus.reduce<Record<string, typeof apparatus>>((acc, item) => {
    const cat = (item.category || 'GENERAL LABORATORY').toUpperCase();
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  // Group equipment by category
  const equipmentByCategory = equipment.reduce<Record<string, typeof equipment>>((acc, item) => {
    const cat = (item.category || 'GENERAL LABORATORY EQUIPMENT').toUpperCase();
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-5xl h-[92vh] flex flex-col p-0 overflow-hidden bg-neutral-100">
        {/* Screen Header Controls (Hidden on Print) */}
        <div className="flex items-center justify-between border-b border-neutral-200 bg-white px-5 py-3.5 print:hidden">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-neutral-900">{cfg.code} — {cfg.title}</h2>
                <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-600">
                  Official BukSU Template
                </span>
              </div>
              <p className="text-xs text-neutral-500">{cfg.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowConfig(!showConfig)}
              className="inline-flex items-center gap-1.5 text-xs"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Configure Header</span>
            </Button>
            <Button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
            >
              <Printer className="h-4 w-4" />
              <span>Print / Save as PDF</span>
            </Button>
            <DialogClose onClose={onClose} />
          </div>
        </div>

        {/* Configuration Drawer (Hidden on Print) */}
        {showConfig && (
          <div className="border-b border-neutral-200 bg-white px-6 py-4 print:hidden animate-in fade-in duration-150">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700">Official Document Form</label>
                <Select value={formType} onChange={(e) => handleTypeChange(e.target.value as InventoryFormType)}>
                  <option value="CHEMICALS">NSD-F-03L (Chemicals)</option>
                  <option value="APPARATUS">NSD-F-04L (Apparatus)</option>
                  <option value="EQUIPMENT">NSD-F-05L (Equipment)</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700">Room No.</label>
                <TextInput value={roomNo} onChange={(e) => setRoomNo(e.target.value)} placeholder="e.g. B-2-10 (Stockroom)" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700">Inspection Date</label>
                <TextInput value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} placeholder="e.g. December 26, 2025" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 mt-3 pt-3 border-t border-neutral-100">
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700">Prepared by</label>
                <TextInput value={preparedBy} onChange={(e) => setPreparedBy(e.target.value)} placeholder="e.g. Juan Dela Cruz" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700">Approved by</label>
                <TextInput value={approvedBy} onChange={(e) => setApprovedBy(e.target.value)} placeholder="e.g. Dr. Jane Doe" />
              </div>
            </div>
          </div>
        )}

        {/* Document Printable Viewport */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 print:p-0 print:overflow-visible">
          <div className="mx-auto max-w-[210mm] rounded-lg bg-white p-8 sm:p-12 shadow-sm border border-neutral-200/80 print:max-w-none print:border-none print:p-0 print:shadow-none text-black">
            
            {/* Header Letterhead */}
            <div className="flex items-center justify-center gap-4 text-center pb-4">
              <img
                src={buksuLogo}
                alt="BukSU Logo"
                className="h-20 w-20 object-contain print:h-20 print:w-20"
              />
              <div className="leading-tight">
                <h1 className="text-sm font-bold tracking-wider uppercase font-serif">BUKIDNON STATE UNIVERSITY</h1>
                <p className="text-xs text-neutral-700 font-serif">Malaybalay City, Bukidnon 8700</p>
                <p className="text-[11px] text-neutral-600 font-serif">
                  Tel (088) 813-5661 to 5663; TeleFax (088) 813-2717,{' '}
                  <span className="text-blue-700 underline">www.buksu.edu.ph</span>
                </p>
                <h2 className="mt-2 text-xs font-bold uppercase tracking-wider font-serif">COLLEGE OF ARTS AND SCIENCES</h2>
                <h3 className="text-xs font-bold uppercase tracking-wider font-serif">NATURAL SCIENCE DEPARTMENT</h3>
              </div>
            </div>

            {/* Document Title */}
            <div className="my-3 text-center">
              <span className="border-b border-black text-xs font-medium italic font-serif">
                {cfg.title}
              </span>
            </div>

            {/* Document Metadata Line */}
            <div className="flex justify-between items-baseline text-xs font-serif uppercase tracking-wide my-3 font-semibold">
              <div>
                <span>ROOM NO.: </span>
                <span className="underline">{roomNo || 'Not specified'}</span>
              </div>
              <div>
                <span>INSPECTION DATE: </span>
                <span className="underline">{inspectionDate || formatCurrentDate()}</span>
              </div>
            </div>

            {/* Table Content According to Chosen Form */}
            {formType === 'CHEMICALS' && (
              <table className="w-full border-collapse border border-black text-[11px] font-serif">
                <thead>
                  <tr className="bg-neutral-100 text-center font-bold tracking-wide">
                    <th className="border border-black px-1.5 py-1.5 w-10">NO.</th>
                    <th className="border border-black px-2 py-1.5 text-left">CHEMICAL NAME</th>
                    <th className="border border-black px-2 py-1.5 w-24">CAS NO.</th>
                    <th className="border border-black px-2 py-1.5 w-24">QUANTITY / UNIT</th>
                    <th className="border border-black px-2 py-1.5 w-36">SUPPLIER</th>
                    <th className="border border-black px-2 py-1.5 w-28">DATE IN</th>
                    <th className="border border-black px-2 py-1.5 w-32">EXPIRATION DATE</th>
                  </tr>
                </thead>
                <tbody>
                  {chemicals.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="border border-black text-center py-6 text-neutral-500 italic">
                        No chemical inventory records found.
                      </td>
                    </tr>
                  ) : (
                    chemicals.map((ch, idx) => {
                      const displayQty = `${ch.approximatePackages || 1} ${ch.packageLabel?.toLowerCase() || 'bottle'}${ch.approximatePackages > 1 ? 's' : ''}`;
                      return (
                        <tr key={ch.chemicalId} className="align-middle">
                          <td className="border border-black text-center px-1.5 py-1">{idx + 1}.</td>
                          <td className="border border-black px-2 py-1 font-bold italic">
                            {ch.name}{ch.specification ? `, ${ch.specification}` : ''}
                          </td>
                          <td className="border border-black text-center px-2 py-1">{ch.casNumber || '-'}</td>
                          <td className="border border-black text-center px-2 py-1">{displayQty}</td>
                          <td className="border border-black px-2 py-1">{ch.supplier || 'Not available'}</td>
                          <td className="border border-black px-2 py-1 text-center">{ch.dateIn || 'Not available'}</td>
                          <td className="border border-black px-2 py-1 text-center">{ch.expirationDate || 'No mention of expiry date'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {formType === 'APPARATUS' && (
              <table className="w-full border-collapse border border-black text-[11px] font-serif">
                <thead>
                  <tr className="bg-neutral-100 text-center font-bold tracking-wide">
                    <th className="border border-black px-1.5 py-1.5 w-10">NO.</th>
                    <th className="border border-black px-2 py-1.5 text-left">APPARATUS NAME</th>
                    <th className="border border-black px-2 py-1.5 w-28">QUANTITY</th>
                    <th className="border border-black px-2 py-1.5 w-44">SUPPLIER</th>
                    <th className="border border-black px-2 py-1.5 w-28">DATE IN</th>
                    <th className="border border-black px-2 py-1.5 w-28">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(apparatusByCategory).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="border border-black text-center py-6 text-neutral-500 italic">
                        No apparatus records found.
                      </td>
                    </tr>
                  ) : (
                    Object.entries(apparatusByCategory).map(([catName, items]) => (
                      <React.Fragment key={catName}>
                        <tr className="bg-neutral-200/90 font-bold">
                          <td colSpan={6} className="border border-black px-2 py-1 uppercase tracking-wide">
                            {catName}
                          </td>
                        </tr>
                        {items.map((ap, idx) => {
                          const unit = ap.unitLabel || 'pieces';
                          const status = ap.condition === 'DAMAGED' ? 'Damaged' : 'Serviceable';
                          return (
                            <tr key={ap.itemId} className="align-middle">
                              <td className="border border-black text-center px-1.5 py-1">{idx + 1}.</td>
                              <td className="border border-black px-2 py-1">{ap.name}</td>
                              <td className="border border-black text-center px-2 py-1">
                                <span className="font-semibold">{ap.totalQuantity ?? ap.quantity ?? 1}</span> {unit}
                              </td>
                              <td className="border border-black px-2 py-1">{ap.supplier || 'Old supplies/stocks'}</td>
                              <td className="border border-black px-2 py-1 text-center">{ap.dateIn || 'Not available'}</td>
                              <td className="border border-black px-2 py-1 text-center">{status}</td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {formType === 'EQUIPMENT' && (
              <table className="w-full border-collapse border border-black text-[11px] font-serif">
                <thead>
                  <tr className="bg-neutral-100 text-center font-bold tracking-wide">
                    <th className="border border-black px-2 py-1.5 text-left">EQUIPMENT NAME</th>
                    <th className="border border-black px-2 py-1.5 w-24">QUANTITY / UNIT</th>
                    <th className="border border-black px-2 py-1.5 w-44">SUPPLIER</th>
                    <th className="border border-black px-2 py-1.5 w-28">DATE IN</th>
                    <th className="border border-black px-2 py-1.5 w-28">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(equipmentByCategory).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="border border-black text-center py-6 text-neutral-500 italic">
                        No equipment records found.
                      </td>
                    </tr>
                  ) : (
                    Object.entries(equipmentByCategory).map(([catName, items]) => (
                      <React.Fragment key={catName}>
                        <tr className="bg-neutral-200/90 font-bold">
                          <td colSpan={5} className="border border-black px-2 py-1 uppercase tracking-wide">
                            {catName}
                          </td>
                        </tr>
                        {items.map((eq, idx) => {
                          const status = eq.condition === 'DAMAGED' ? 'For repair' : 'Serviceable';
                          return (
                            <tr key={eq.itemId} className="align-middle">
                              <td className="border border-black px-2 py-1">
                                <span className="mr-1">{idx + 1}.</span> {eq.name}
                              </td>
                              <td className="border border-black text-center px-2 py-1">
                                {eq.totalQuantity ?? eq.quantity ?? 1}
                              </td>
                              <td className="border border-black px-2 py-1">{eq.supplier || 'Old supplies/stocks'}</td>
                              <td className="border border-black px-2 py-1 text-center">{eq.dateIn || 'Not available'}</td>
                              <td className="border border-black px-2 py-1 text-center">{status}</td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {/* Signature Block */}
            <div className="mt-8 pt-4 grid grid-cols-2 gap-12 font-serif text-xs">
              <div>
                <p className="font-bold mb-8">Prepared by:</p>
                <div className="border-b border-black w-48 text-center pb-1">
                  <span className="font-semibold">{preparedBy || ''}</span>
                </div>
                <p className="text-[10px] italic text-neutral-600 mt-1">{currentUser?.position || '(Signature over Printed Name)'}</p>
              </div>
              <div>
                <p className="font-bold mb-8">Approved by:</p>
                <div className="border-b border-black w-48 text-center pb-1">
                  <span className="font-semibold">{approvedBy || ''}</span>
                </div>
                <p className="text-[10px] italic text-neutral-600 mt-1">Lab-in-charge</p>
              </div>
            </div>

            {/* Official Running Document Footer */}
            <div className="mt-8 pt-4 border-t border-neutral-300 flex justify-between items-center text-[10px] text-neutral-700 font-serif">
              <div>
                Document Code: <span className="font-semibold">{cfg.code}</span> &nbsp;&nbsp;|&nbsp;&nbsp;
                Revision No.: <span className="font-semibold">00</span> &nbsp;&nbsp;|&nbsp;&nbsp;
                Issue No.: <span className="font-semibold">01</span> &nbsp;&nbsp;|&nbsp;&nbsp;
                Issue Date: <span className="font-semibold">{cfg.issueDate}</span>
              </div>
              <div>
                Natural Science Department
              </div>
            </div>

          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// React import needed for Fragment
import React from 'react';

