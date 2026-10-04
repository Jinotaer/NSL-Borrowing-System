import QRCode from 'qrcode';

// Printable label payload. Keep the QR content EXACTLY the unit qrCode string
// so any generic HID scanner works (keyboard wedge, no driver needed).
export async function qrPng(qrCode: string): Promise<Buffer> {
  return QRCode.toBuffer(qrCode, { width: 300, margin: 2 });
}
export async function qrDataUrl(qrCode: string): Promise<string> {
  return QRCode.toDataURL(qrCode, { width: 300, margin: 2 });
}
