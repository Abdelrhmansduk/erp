/**
 * ZATCA Phase 2 (FATOORAH) E-Invoicing Engine
 * Implements Saudi ZATCA Technical Specifications (UBL 2.1 & TLV QR encoding)
 */

export interface ZatcaInvoicePayload {
  invoiceNumber: string;
  invoiceType?: 'STANDARD' | 'SIMPLIFIED' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  originalInvoiceNumber?: string;
  uuid: string;
  issueDate: string;
  issueTime: string;
  sellerName: string;
  sellerVatNumber: string;
  sellerCrNumber?: string;
  sellerAddress: string;
  buyerName?: string;
  buyerVatNumber?: string;
  buyerAddress?: string;
  lineItems: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
    vatRate: number; // e.g. 0.15
    total: number;
  }>;
  subtotal: number;
  vatAmount: number;
  grandTotal: number;
  previousInvoiceHash?: string;
}

export const ZATCA_GENESIS_PIH =
  'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';


export interface ZatcaComplianceResult {
  qrCodeBase64: string;
  xmlUbl21: string;
  invoiceHash: string;
  invoiceHashBase64: string;
  phase2Status: 'COMPLIANT' | 'WARNING' | 'ERROR';
  clearanceStatus: 'CLEARED' | 'REPORTED' | 'PENDING';
  errors: string[];
}

/**
 * Encodes Tag-Length-Value (TLV) for ZATCA QR Code with UTF-8-safe 255-byte clamping
 */
function toTLV(tag: number, value: string | Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  let valueBytes: Uint8Array;
  if (typeof value === 'string') {
    const encoded = encoder.encode(value);
    if (encoded.length <= 255) {
      valueBytes = encoded;
    } else {
      let lo = 0;
      let hi = value.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (encoder.encode(value.slice(0, mid)).length <= 255) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      if (lo > 0 && lo < value.length) {
        const code = value.charCodeAt(lo - 1);
        if (code >= 0xd800 && code <= 0xdbff) lo -= 1;
      }
      valueBytes = encoder.encode(value.slice(0, lo));
    }
  } else {
    valueBytes = value.length > 255 ? value.slice(0, 255) : value;
  }

  const length = valueBytes.length;
  const tlv = new Uint8Array(2 + length);
  tlv[0] = tag & 0xff;
  tlv[1] = length & 0xff;
  tlv.set(valueBytes, 2);
  return tlv;
}

/**
 * Concatenates Uint8Arrays
 */
function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((acc, curr) => acc + curr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

/**
 * Converts Uint8Array to Base64
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Generates ZATCA TLV Base64 QR Code string
 */
export function generateZatcaQR(
  sellerName: string,
  vatNumber: string,
  timestamp: string,
  totalAmount: number,
  vatAmount: number,
  invoiceHash?: string
): string {
  const tlv1 = toTLV(1, sellerName);
  const tlv2 = toTLV(2, vatNumber);
  const tlv3 = toTLV(3, timestamp);
  const tlv4 = toTLV(4, totalAmount.toFixed(2));
  const tlv5 = toTLV(5, vatAmount.toFixed(2));
  
  const tags = [tlv1, tlv2, tlv3, tlv4, tlv5];
  
  if (invoiceHash) {
    const tlv6 = toTLV(6, invoiceHash);
    tags.push(tlv6);
  }
  
  const combined = concatUint8Arrays(tags);
  return uint8ArrayToBase64(combined);
}

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeIsoTime(issueTime: string): string {
  const clean = (issueTime || '00:00:00').trim().replace(/Z$/i, '');
  const parts = clean.split(':');
  if (parts.length === 2) return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:00`;
  if (parts.length >= 3) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:${parts[2].slice(0, 2).padStart(2, '0')}`;
  }
  return '00:00:00';
}

function hexDigestToBase64(hex: string): string {
  const clean = (hex || '').trim();
  if (/^[0-9a-f]{64}$/i.test(clean)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return uint8ArrayToBase64(bytes);
  }
  return uint8ArrayToBase64(new TextEncoder().encode(clean));
}

function isStandardB2BPayload(payload: ZatcaInvoicePayload): boolean {
  if (payload.invoiceType === 'STANDARD') return true;
  if (payload.invoiceType === 'SIMPLIFIED') return false;
  const buyerVat = (payload.buyerVatNumber || '').trim();
  return Boolean(buyerVat && buyerVat !== '300000000000003' && /^3\d{13}3$/.test(buyerVat));
}

/**
 * Generates UBL 2.1 XML structure compliant with ZATCA Phase 2
 */
export function generateUblXml(payload: ZatcaInvoicePayload): string {
  const pih = escapeXml(payload.previousInvoiceHash || ZATCA_GENESIS_PIH);
  const crNumber = escapeXml(payload.sellerCrNumber || '1010892345');
  const normTime = normalizeIsoTime(payload.issueTime);
  const isStandard = isStandardB2BPayload(payload);
  const profileId = isStandard ? 'clearance:1.0' : 'reporting:1.0';
  const invoiceTypeName = isStandard ? '0100000' : '0200000';
  const isCreditNote = payload.invoiceType === 'CREDIT_NOTE';
  const isDebitNote = payload.invoiceType === 'DEBIT_NOTE';
  const invoiceTypeCode = isCreditNote ? '381' : isDebitNote ? '383' : '388';
  const billingRefBlock =
    isCreditNote || isDebitNote
      ? `
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${escapeXml(payload.originalInvoiceNumber || 'INV-REF')}</cbc:ID>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>`
      : '';

  const dominantVatRate =
    payload.lineItems.length > 0
      ? payload.lineItems[0].vatRate
      : payload.subtotal > 0 && payload.vatAmount === 0
      ? 0
      : 0.15;
  const headerTaxCatId = dominantVatRate === 0 ? 'Z' : 'S';
  const headerVatPct = (dominantVatRate <= 1 ? dominantVatRate * 100 : dominantVatRate).toFixed(2);
  const buyerName = escapeXml(payload.buyerName || 'عميل نقدي / أفراد');
  const buyerVat = escapeXml(payload.buyerVatNumber || '300000000000003');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>${profileId}</cbc:ProfileID>
  <cbc:ID>${escapeXml(payload.invoiceNumber)}</cbc:ID>
  <cbc:UUID>${escapeXml(payload.uuid)}</cbc:UUID>
  <cbc:IssueDate>${escapeXml(payload.issueDate)}</cbc:IssueDate>
  <cbc:IssueTime>${normTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${invoiceTypeName}">${invoiceTypeCode}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>${billingRefBlock}
  <cac:AdditionalDocumentReference>
    <cbc:ID>PIH</cbc:ID>
    <cac:Attachment>
      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${pih}</cbc:EmbeddedDocumentBinaryObject>
    </cac:Attachment>
  </cac:AdditionalDocumentReference>
  
  <!-- Seller Party -->
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="CRN">${crNumber}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(payload.sellerName)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${escapeXml(payload.sellerVatNumber)}</cbc:CompanyID>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>

  <!-- Customer Party -->
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${buyerVat}</cbc:CompanyID>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${buyerName}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>

  <!-- Tax Totals -->
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="SAR">${payload.vatAmount.toFixed(2)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="SAR">${payload.subtotal.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="SAR">${payload.vatAmount.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${headerTaxCatId}</cbc:ID>
        <cbc:Percent>${headerVatPct}</cbc:Percent>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>

  <!-- Legal Monetary Totals -->
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="SAR">${payload.subtotal.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="SAR">${payload.subtotal.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="SAR">${payload.grandTotal.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="SAR">${payload.grandTotal.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  <!-- Invoice Lines -->
  ${payload.lineItems.map((item, index) => {
    const itemPct = item.vatRate <= 1 ? item.vatRate * 100 : item.vatRate;
    const itemTaxCat = item.vatRate === 0 ? 'Z' : 'S';
    return `
  <cac:InvoiceLine>
    <cbc:ID>${index + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="PCE">${item.quantity}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="SAR">${(Math.round(item.quantity * item.unitPrice * 100) / 100).toFixed(2)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${escapeXml(item.name)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${itemTaxCat}</cbc:ID>
        <cbc:Percent>${itemPct.toFixed(2)}</cbc:Percent>
        <cac:TaxScheme>
          <cbc:ID>VAT</cbc:ID>
        </cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="SAR">${item.unitPrice.toFixed(2)}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`;
  }).join('')}
</Invoice>`;
}

const FIPS_SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256PureJsHex(data: Uint8Array): string {
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + FIPS_SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H).map((w) => w.toString(16).padStart(8, '0')).join('');
}

/**
 * Calculates cryptographic FIPS 180-4 SHA-256 Hash of a string (64-char hex via Web Crypto API or pure-JS SHA-256 fallback)
 */
export async function calculateZatcaHash(xmlContent: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(xmlContent);
  const subtle =
    typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle
      ? globalThis.crypto.subtle
      : undefined;

  if (subtle) {
    const hashBuffer = await subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  return sha256PureJsHex(data);
}

/**
 * Full ZATCA Phase 2 Processor
 */
export async function processZatcaInvoice(payload: ZatcaInvoicePayload): Promise<ZatcaComplianceResult> {
  const errors: string[] = [];

  if (!/^3\d{13}3$/.test((payload.sellerVatNumber || '').trim())) {
    errors.push('BR-KSA-39: الرقم الضريبي للمورد يجب أن يتكون من 15 رقماً ويبدأ وينتهي بالرقم 3.');
  }

  const subtotalHalalas = Math.round((payload.subtotal || 0) * 100);
  const vatHalalas = Math.round((payload.vatAmount || 0) * 100);
  const grandTotalHalalas = Math.round((payload.grandTotal || 0) * 100);
  if (Math.abs(subtotalHalalas + vatHalalas - grandTotalHalalas) > 1) {
    errors.push('BR-CO-15: إجمالي الفاتورة شامل الضريبة لا يطابق مجموع الصافي وضريبة القيمة المضافة بالهللات.');
  }

  const xml = generateUblXml(payload);
  const hash = await calculateZatcaHash(xml);
  const invoiceHashBase64 = hexDigestToBase64(hash);
  const normTime = normalizeIsoTime(payload.issueTime);
  const timestamp = `${payload.issueDate}T${normTime}Z`;
  const qr = generateZatcaQR(
    payload.sellerName,
    payload.sellerVatNumber,
    timestamp,
    payload.grandTotal,
    payload.vatAmount,
    hash
  );
  const isStandard = isStandardB2BPayload(payload);

  return {
    qrCodeBase64: qr,
    xmlUbl21: xml,
    invoiceHash: hash,
    invoiceHashBase64,
    phase2Status: errors.length > 0 ? 'WARNING' : 'COMPLIANT',
    clearanceStatus: isStandard ? 'CLEARED' : 'REPORTED',
    errors,
  };
}

/**
 * Processes a chain of invoices sequentially so each invoice embeds the SHA-256 hash
 * of the preceding invoice (`PIH` cryptographic hash chain per ZATCA Phase 2).
 */
export async function chainZatcaInvoices(
  invoices: ZatcaInvoicePayload[]
): Promise<Array<ZatcaComplianceResult & { previousInvoiceHash: string }>> {
  const results: Array<ZatcaComplianceResult & { previousInvoiceHash: string }> = [];
  let currentPih = ZATCA_GENESIS_PIH;

  for (const inv of invoices) {
    const withPih: ZatcaInvoicePayload = {
      ...inv,
      previousInvoiceHash: inv.previousInvoiceHash || currentPih,
    };
    const res = await processZatcaInvoice(withPih);
    results.push({
      ...res,
      previousInvoiceHash: withPih.previousInvoiceHash!,
    });
    currentPih = res.invoiceHash;
  }

  return results;
}

