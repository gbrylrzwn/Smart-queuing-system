export const formatIls = (value: number) => {
  const amount = Math.abs(Number(value) || 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `-₪${amount}` : `₪${amount}`;
};

export const receiptHtml = (currentReceipt: any) => {
  if (currentReceipt?.htmlSnapshot) return String(currentReceipt.htmlSnapshot);
  const rows = (currentReceipt?.lines || [])
    .map(
      (line: any) =>
        `<tr><td style="padding:6px 0">${line.label || ''}</td><td dir="ltr" style="padding:6px 0;text-align:left">${formatIls(Number(line.amount || 0))}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>קבלה ${currentReceipt?.number || ''}</title></head><body style="font-family:Arial,sans-serif;padding:24px"><h1>קבלה ${currentReceipt?.number || ''}</h1><p>${currentReceipt?.businessName || ''}</p><table style="width:100%;border-collapse:collapse">${rows}</table><p dir="ltr"><strong>סה״כ ${formatIls(Number(currentReceipt?.amount || 0))}</strong></p></body></html>`;
};

export const downloadReceipt = (currentReceipt: any) => {
  if (!currentReceipt) return;
  const blob = new Blob([receiptHtml(currentReceipt)], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `receipt-${currentReceipt.number || 'smartqueue'}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export const printReceiptPdf = (currentReceipt: any) => {
  if (!currentReceipt) return;
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) {
    downloadReceipt(currentReceipt);
    return;
  }
  win.document.write(receiptHtml(currentReceipt));
  win.document.close();
  win.focus();
  win.print();
};

export const whatsappReceiptLink = (receipt: any, phone?: string | null) => {
  if (receipt?.whatsappUrl) return String(receipt.whatsappUrl);
  const digits = String(phone || receipt?.payerPhone || '').replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `972${digits.slice(1)}` : digits;
  const link = receipt?.viewUrl || `${window.location.origin}/receipt/${encodeURIComponent(receipt?.number || '')}`;
  const text = `קבלה דיגיטלית ${receipt?.number || ''} על סך ${formatIls(Number(receipt?.amount || 0))}. לצפייה ולהורדה: ${link}`;
  return intl ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
};
