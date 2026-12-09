import { describe, it, expect } from 'vitest';
import {
  generateZatcaQR,
  generateUblXml,
  calculateZatcaHash,
  processZatcaInvoice,
  sha256PureJsHex,
  ZatcaInvoicePayload,
} from './zatcaPhase2Service';
import { RealZatcaEngine, hexSha256ToBase64 } from './realZatcaEngine';

const SAMPLE_PAYLOAD: ZatcaInvoicePayload = {
  invoiceNumber: 'SAF-INV-2026-0001',
  uuid: '123e4567-e89b-12d3-a456-426614174000',
  issueDate: '2026-08-17',
  issueTime: '14:30:00',
  sellerName: 'مجموعة خالد السليم التجارية',
  sellerVatNumber: '310928374100003',
  sellerAddress: 'طريق الملك فهد، الرياض، المملكة العربية السعودية',
  buyerName: 'بندر صالح الهويريني',
  buyerVatNumber: '300000000000003',
  lineItems: [
    {
      name: 'رسوم وساطة استقدام عاملة منزلية (الفلبين)',
      quantity: 1,
      unitPrice: 12000,
      vatRate: 0.15,
      total: 13800,
    },
  ],
  subtotal: 12000,
  vatAmount: 1800,
  grandTotal: 13800,
};

describe('ZATCA Phase 2 (Fatoorah) Compliance Engine', () => {
  it('should generate valid Base64 encoded TLV QR code string', () => {
    const qr = generateZatcaQR(
      'مجموعة خالد السليم',
      '310928374100003',
      '2026-08-17T14:30:00Z',
      13800,
      1800
    );

    expect(qr).toBeDefined();
    expect(typeof qr).toBe('string');
    expect(qr.length).toBeGreaterThan(20);
  });

  it('should generate compliant UBL 2.1 XML structure', () => {
    const xml = generateUblXml(SAMPLE_PAYLOAD);

    expect(xml).toContain('<cbc:ID>SAF-INV-2026-0001</cbc:ID>');
    expect(xml).toContain('<cbc:UUID>123e4567-e89b-12d3-a456-426614174000</cbc:UUID>');
    expect(xml).toContain('<cbc:CompanyID>310928374100003</cbc:CompanyID>');
    expect(xml).toContain('<cbc:RegistrationName>مجموعة خالد السليم التجارية</cbc:RegistrationName>');
    expect(xml).toContain('<cbc:TaxExclusiveAmount currencyID="SAR">12000.00</cbc:TaxExclusiveAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="SAR">13800.00</cbc:PayableAmount>');
  });

  it('should compute cryptographic SHA-256 hash for invoice XML', async () => {
    const xml = generateUblXml(SAMPLE_PAYLOAD);
    const hash = await calculateZatcaHash(xml);

    expect(hash).toBeDefined();
    expect(hash).toHaveLength(64); // SHA-256 hexadecimal string length
  });

  it('should complete end-to-end ZATCA compliance processing', async () => {
    const result = await processZatcaInvoice(SAMPLE_PAYLOAD);

    expect(result.phase2Status).toBe('COMPLIANT');
    expect(result.clearanceStatus).toBe('REPORTED');
    expect(result.qrCodeBase64).toBeDefined();
    expect(result.invoiceHash).toHaveLength(64);
    expect(result.errors).toHaveLength(0);
  });

  it('RealZatcaEngine preserves 0% zero-rated VAT, aligns ProfileID/InvoiceTypeCode, and safely clamps >255B TLV tags', () => {
    const zeroRatedXml = RealZatcaEngine.generateUblXml(
      {
        invoiceNumber: 'INV-ZERO-01',
        invoiceType: 'SIMPLIFIED',
        issueDate: '2026-11-20',
        issueTime: '10:00:00',
        sellerName: RealZatcaEngine.DEFAULT_SELLER.name,
        sellerVatNumber: RealZatcaEngine.DEFAULT_SELLER.vatNumber,
        buyerName: 'عميل أفراد',
        subtotal: 5000,
        vatRate: 0,
        vatAmount: 0,
        grandTotal: 5000,
        items: [
          {
            name: 'خدمة معفاة / صفرية الضريبة',
            quantity: 1,
            unitPrice: 5000,
            totalPrice: 5000,
            vatAmount: 0,
            totalWithVat: 5000,
          },
        ],
      },
      '123e4567-e89b-12d3-a456-426614174099'
    );
    expect(zeroRatedXml).toContain('<cbc:ProfileID>reporting:1.0</cbc:ProfileID>');
    expect(zeroRatedXml).toContain('name="0200000"');
    expect(zeroRatedXml).toContain('<cbc:Percent>0.00</cbc:Percent>');
    expect(zeroRatedXml).not.toContain('<cbc:Percent>15.00</cbc:Percent>');

    const stdXml = RealZatcaEngine.generateUblXml(
      {
        invoiceNumber: 'INV-STD-01',
        invoiceType: 'STANDARD',
        issueDate: '2026-11-20',
        sellerName: RealZatcaEngine.DEFAULT_SELLER.name,
        sellerVatNumber: RealZatcaEngine.DEFAULT_SELLER.vatNumber,
        buyerName: 'شركة تجارية',
        buyerVatNumber: '300000000000003',
        subtotal: 1000,
        vatRate: 15,
        vatAmount: 150,
        grandTotal: 1150,
        items: [
          { name: 'بند قياسي', quantity: 1, unitPrice: 1000, totalPrice: 1000, vatAmount: 150, totalWithVat: 1150 },
        ],
      },
      '123e4567-e89b-12d3-a456-426614174098'
    );
    expect(stdXml).toContain('<cbc:ProfileID>clearance:1.0</cbc:ProfileID>');
    expect(stdXml).toContain('name="0100000"');

    // Long >255 byte Arabic seller name must clamp cleanly to <=255 bytes in TLV tag 1
    const longSeller = 'شركة خالد السليم '.repeat(30);
    const qrB64 = RealZatcaEngine.generateZatcaQrCode(
      longSeller,
      '310284759200003',
      '2026-11-20T10:00:00Z',
      1150,
      150
    );
    const rawBytes = Uint8Array.from(atob(qrB64), (c) => c.charCodeAt(0));
    expect(rawBytes[0]).toBe(1);
    expect(rawBytes[1]).toBeLessThanOrEqual(255);
    expect(rawBytes[2 + rawBytes[1]]).toBe(2); // Next tag starts cleanly at offset 2 + length
  });

  it('supports ZATCA Credit Note (381) & Debit Note (383) with BillingReference, Base64 SHA-256 PIH, and pure-JS FIPS 180-4 SHA-256', async () => {
    // Known NIST FIPS 180-4 SHA-256 vector for "abc"
    const abcBytes = new TextEncoder().encode('abc');
    expect(sha256PureJsHex(abcBytes)).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );

    // Base invoice followed by Credit Note (381) & Debit Note (383)
    const inv1 = await RealZatcaEngine.processInvoice({
      invoiceNumber: 'KAS-INV-2026-100',
      invoiceType: 'STANDARD',
      issueDate: '2026-11-21',
      issueTime: '09:15:00',
      sellerName: RealZatcaEngine.DEFAULT_SELLER.name,
      sellerVatNumber: RealZatcaEngine.DEFAULT_SELLER.vatNumber,
      buyerName: 'شركة المقاولات الحديثة',
      buyerVatNumber: '310123456700003',
      subtotal: 10000,
      vatRate: 15,
      vatAmount: 1500,
      grandTotal: 11500,
      items: [
        { name: 'توريد معدات', quantity: 1, unitPrice: 10000, totalPrice: 10000, vatAmount: 1500, totalWithVat: 11500 },
      ],
    });
    expect(inv1.invoiceHash).toHaveLength(64);
    expect(inv1.invoiceHashBase64).toHaveLength(44);
    expect(inv1.invoiceHashBase64).toBe(hexSha256ToBase64(inv1.invoiceHash));
    expect(inv1.cryptographicStamp).toHaveLength(44);

    // Credit Note passing 64-char hex previousInvoiceHash -> auto-converted to 44-char Base64 in PIH
    const cn = await RealZatcaEngine.processInvoice({
      invoiceNumber: 'KAS-CN-2026-001',
      invoiceType: 'CREDIT_NOTE',
      originalInvoiceNumber: 'KAS-INV-2026-100',
      previousInvoiceHash: inv1.invoiceHash,
      issueDate: '2026-11-22',
      issueTime: '11:00:00',
      sellerName: RealZatcaEngine.DEFAULT_SELLER.name,
      sellerVatNumber: RealZatcaEngine.DEFAULT_SELLER.vatNumber,
      buyerName: 'شركة المقاولات الحديثة',
      buyerVatNumber: '310123456700003',
      subtotal: 2000,
      vatRate: 15,
      vatAmount: 300,
      grandTotal: 2300,
      items: [
        { name: 'مرتجع توريد معدات', quantity: 1, unitPrice: 2000, totalPrice: 2000, vatAmount: 300, totalWithVat: 2300 },
      ],
    });
    expect(cn.ublXml).toContain('>381</cbc:InvoiceTypeCode>');
    expect(cn.ublXml).toContain('<cac:BillingReference>');
    expect(cn.ublXml).toContain('<cbc:ID>KAS-INV-2026-100</cbc:ID>');
    expect(cn.ublXml).toContain(inv1.invoiceHashBase64);

    const dnXml = RealZatcaEngine.generateUblXml(
      {
        invoiceNumber: 'KAS-DN-2026-001',
        invoiceType: 'DEBIT_NOTE',
        originalInvoiceNumber: 'KAS-INV-2026-100',
        issueDate: '2026-11-22',
        sellerName: RealZatcaEngine.DEFAULT_SELLER.name,
        sellerVatNumber: RealZatcaEngine.DEFAULT_SELLER.vatNumber,
        buyerName: 'شركة المقاولات الحديثة',
        buyerVatNumber: '310123456700003',
        subtotal: 500,
        vatRate: 15,
        vatAmount: 75,
        grandTotal: 575,
        items: [{ name: 'فرق سعر توريد', quantity: 1, unitPrice: 500, totalPrice: 500, vatAmount: 75, totalWithVat: 575 }],
      },
      '123e4567-e89b-12d3-a456-426614174077'
    );
    expect(dnXml).toContain('>383</cbc:InvoiceTypeCode>');
    expect(dnXml).toContain('<cac:BillingReference>');

    // zatcaPhase2Service: B2B clearance:1.0, AccountingCustomerParty, TaxTotal, zero-rated TaxCategory Z, and >255B TLV clamping
    const b2bZero = await processZatcaInvoice({
      ...SAMPLE_PAYLOAD,
      invoiceNumber: 'SAF-B2B-ZERO-01',
      invoiceType: 'STANDARD',
      buyerName: 'شركة المدار التجارية',
      buyerVatNumber: '310555666700003',
      subtotal: 4000,
      vatAmount: 0,
      grandTotal: 4000,
      lineItems: [{ name: 'توريد صفري الضريبة', quantity: 1, unitPrice: 4000, vatRate: 0, total: 4000 }],
    });
    expect(b2bZero.clearanceStatus).toBe('CLEARED');
    expect(b2bZero.invoiceHash).toHaveLength(64);
    expect(b2bZero.invoiceHashBase64).toHaveLength(44);
    expect(b2bZero.xmlUbl21).toContain('<cbc:ProfileID>clearance:1.0</cbc:ProfileID>');
    expect(b2bZero.xmlUbl21).toContain('<cac:AccountingCustomerParty>');
    expect(b2bZero.xmlUbl21).toContain('<cac:TaxTotal>');
    expect(b2bZero.xmlUbl21).toContain('<cbc:ID>Z</cbc:ID>');

    const clampedQr = generateZatcaQR('مجموعة خالد السليم '.repeat(30), '310928374100003', '2026-11-22T10:00:00Z', 1150, 150);
    const clampedBytes = Uint8Array.from(atob(clampedQr), (c) => c.charCodeAt(0));
    expect(clampedBytes[0]).toBe(1);
    expect(clampedBytes[1]).toBeLessThanOrEqual(255);
    expect(clampedBytes[2 + clampedBytes[1]]).toBe(2);
  });
});
