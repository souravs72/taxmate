export const operations = {
  Quotation: ["sales", "quotations", "عرض سعر"],
  "Sales Order": ["sales", "orders", "أمر بيع"],
  "Delivery Note": ["sales", "delivery-notes", "إذن تسليم"],
  "Material Request": ["buy", "material-requests", "طلب مواد"],
  "Request for Quotation": ["buy", "request-for-quotations", "طلب عرض سعر"],
  "Supplier Quotation": ["buy", "supplier-quotations", "عرض سعر المورد"],
  "Purchase Order": ["buy", "purchase-orders", "أمر شراء"],
  "Purchase Receipt": ["buy", "purchase-receipts", "إيصال شراء"],
  "Pick List": ["stock", "pick-lists", "قائمة الالتقاط"],
  "Stock Entry": ["stock", "stock-entries", "قيد مخزون"],
} as const;
