import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';

/**
 * 목차 구조: 대분류(상단 메뉴 = 사이드바 1개) → 중분류(사이드바 카테고리) → 문서
 *
 * - 대분류는 업무 흐름 기준으로 나눕니다. 시스템 이름(ERP, WMS, TMS)은 대분류로 쓰지 않습니다.
 * - 중분류는 항상 한 단계만 둡니다. 카테고리 안에 카테고리를 넣지 않습니다.
 * - 한 문서는 한 사이드바에만 속합니다. 다른 대분류의 문서를 보여줄 때는 `ref`를 씁니다.
 */
type Item = string | {type: 'doc' | 'ref'; id: string; label?: string};

const group = (label: string, items: Item[]) => ({
  type: 'category' as const,
  label,
  collapsible: true,
  collapsed: false,
  items,
});

const sidebars: SidebarsConfig = {
  startSidebar: [
    group('개요', ['intro', 'system-boundaries', 'scm/overview']),
    group('흐름 시나리오', [
      'scenarios/fulfillment-flow',
      'scenarios/order-payment-settlement',
      'scenarios/integration-data-spec',
    ]),
    group('시스템별 역할', [
      'erp/overview',
      {type: 'ref', id: 'order-sales/oms', label: 'OMS'},
      {type: 'ref', id: 'wms/overview', label: 'WMS'},
      {type: 'ref', id: 'pda/overview', label: 'PDA'},
      {type: 'ref', id: 'delivery-return/tms', label: 'TMS'},
    ]),
  ],

  masterDataSidebar: [
    group('공통', [
      'master-data/overview',
      {type: 'doc', id: 'erp/master-data', label: 'ERP 기준정보 배포'},
      'master-data/external-code-mapping',
    ]),
    group('상품', [
      'master-data/product-master',
      'master-data/barcode',
      'master-data/unit',
      'master-data/price',
    ]),
    group('거래처·창고', ['master-data/partner-master', 'master-data/warehouse-location']),
  ],

  orderSalesSidebar: [
    group('주문', [
      'order-sales/oms',
      'order-sales/order-process',
      'order-sales/order-status',
      'order-sales/order-inventory-reservation',
      'order-sales/order-split',
      'order-sales/fulfillment-sourcing',
      'order-sales/combined-shipping',
    ]),
    group('취소', ['order-sales/order-cancel', 'order-sales/partial-cancel']),
    group('판매', ['order-sales/pos', 'order-sales/sales-confirmation']),
  ],

  purchaseInventorySidebar: [
    group('발주', [
      'ordering/overview',
      'ordering/ordering-process',
      'ordering/purchase-order',
      'ordering/reorder-quantity',
      'ordering/minimum-order-unit',
      'ordering/lead-time',
      'ordering/demand-forecast',
      'ordering/ordering-to-inbound',
    ]),
    group('재고', [
      'inventory/overview',
      'inventory/stock-ledger',
      'inventory/book-stock-vs-actual-stock',
      'inventory/available-stock',
      'inventory/beginning-ending-stock',
      'inventory/adjustment',
      'inventory/safety-stock',
      'inventory/channel-allocation',
      'inventory/stock-closing',
    ]),
  ],

  logisticsSidebar: [
    group('창고(WMS)', [
      'wms/overview',
      'wms/inbound',
      'wms/outbound',
      'wms/picking-packing-inspection',
      'wms/location',
      'wms/inventory-move',
      'wms/stock-taking',
      'wms/confirmation-cancel',
    ]),
    group('PDA', [
      'pda/overview',
      'pda/barcode-scan',
      'pda/inbound-scan',
      'pda/outbound-scan',
      'pda/stock-taking-scan',
      'pda/offline-first',
      'pda/sync-queue',
      'pda/duplicate-scan',
    ]),
    group('배송', [
      'delivery-return/tms',
      'delivery-return/delivery-process',
      'delivery-return/invoice-waybill',
      {type: 'ref', id: 'integration/courier', label: '택배사 연동'},
      'delivery-return/delivery-tracking',
      'delivery-return/partial-delivery',
    ]),
    group('반품', [
      'delivery-return/return-process',
      {type: 'doc', id: 'wms/return-process', label: '반품 입고(WMS)'},
      'delivery-return/exchange-process',
      'delivery-return/refund-process',
      'delivery-return/return-management',
    ]),
  ],

  settlementSidebar: [
    group('정산', [
      'settlement-closing/settlement',
      'settlement-closing/sales-settlement',
      'settlement-closing/purchase-settlement',
      'settlement-closing/payment-reconciliation',
      'settlement-closing/platform-fee',
      'settlement-closing/receivables',
      'settlement-closing/tax-invoice',
      'settlement-closing/settlement-cycle',
    ]),
    group('마감', ['settlement-closing/daily-closing', 'settlement-closing/monthly-closing']),
    group('ERP 회계', [
      'erp/purchase-sales',
      'erp/credit-limit',
    ]),
  ],

  integrationSidebar: [
    group('시스템 연동', [
      'integration/overview',
      'integration/erp-wms',
      'integration/oms-wms',
      'integration/pos-erp',
      'integration/external-mall',
      'integration/courier',
      'integration/payment-gateway',
      'integration/edi',
    ]),
    group('연동 설계', [
      'integration/interface-table',
      'integration/idempotency',
      'integration/retry',
    ]),
  ],

  devNotesSidebar: [
    group('설계', [
      'dev-notes/data-dictionary',
      'dev-notes/status-design',
      'dev-notes/table-design',
      'dev-notes/api-design',
    ]),
    group('재고·트랜잭션', [
      'dev-notes/inventory-deduction-timing',
      'dev-notes/concurrency',
      {type: 'ref', id: 'wms/confirmation-cancel', label: '확정 취소'},
    ]),
    group('운영', ['dev-notes/batch', 'dev-notes/performance']),
    group('AI', ['dev-notes/rag-ai-guide']),
  ],

  infoSidebar: [
    group('안내', ['update-notes/overview', 'contact/contact', 'privacy/privacy-policy']),
  ],
};

export default sidebars;
