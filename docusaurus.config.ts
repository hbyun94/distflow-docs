import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const siteDescription =
  'ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산까지 유통 시스템의 흐름을 실무 개발자 관점에서 정리하는 문서 사이트';

const config: Config = {
  title: 'DistFlow',
  tagline: '유통흐름',
  url: 'https://distflow.dev',
  baseUrl: '/',

  organizationName: 'distflow',
  projectName: 'distflow-docs',
  trailingSlash: false,
  clientModules: [require.resolve('./src/clientModules/scrollActiveSidebar.ts')],

  onBrokenLinks: 'throw',
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'warn',
    },
  },
  themes: ['@docusaurus/theme-mermaid'],

  i18n: {
    defaultLocale: 'ko',
    locales: ['ko'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: 'docs',
          sidebarPath: './sidebars.ts',
          editUrl: undefined,
          showLastUpdateAuthor: false,
          showLastUpdateTime: false,
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
        sitemap: {
          changefreq: 'weekly',
          priority: 0.5,
          ignorePatterns: ['/tags/**'],
          filename: 'sitemap.xml',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    metadata: [
      {name: 'description', content: siteDescription},
      {property: 'og:title', content: 'DistFlow - 유통흐름'},
      {property: 'og:description', content: siteDescription},
      {property: 'og:type', content: 'website'},
    ],
    navbar: {
      title: 'DistFlow',
      items: [
        {to: '/ai-guide', label: 'AI Guide', position: 'left'},
        {to: '/docs/intro', label: '개요', position: 'left', activeBaseRegex: '/docs/intro'},
        {to: '/docs/erp/overview', label: 'ERP', position: 'left', activeBasePath: 'docs/erp'},
        {to: '/docs/master-data/overview', label: '기준정보', position: 'left', activeBasePath: 'docs/master-data'},
        {to: '/docs/order-sales/oms', label: '주문·판매', position: 'left', activeBasePath: 'docs/order-sales'},
        {to: '/docs/wms/overview', label: '물류·창고', position: 'left', activeBaseRegex: '/docs/(wms|pda)/'},
        {to: '/docs/inventory/overview', label: '재고·발주', position: 'left', activeBaseRegex: '/docs/(inventory|ordering)/'},
        {to: '/docs/scm/overview', label: 'SCM', position: 'left', activeBasePath: 'docs/scm'},
        {to: '/docs/delivery-return/tms', label: '배송·반품', position: 'left', activeBasePath: 'docs/delivery-return'},
        {to: '/docs/settlement-closing/settlement', label: '정산·마감', position: 'left', activeBasePath: 'docs/settlement-closing'},
        {to: '/docs/integration/overview', label: '연동', position: 'left', activeBasePath: 'docs/integration'},
        {to: '/docs/dev-notes/status-design', label: '개발자노트', position: 'left', activeBasePath: 'docs/dev-notes'},
        {to: '/docs/update-notes/overview', label: '업데이트', position: 'left', activeBasePath: 'docs/update-notes'},
        {to: '/docs/contact/contact', label: '문의', position: 'left', activeBaseRegex: '/docs/(contact|privacy)/'},
      ],
    },
    footer: {
      style: 'light',
      links: [
        {
          title: 'DistFlow',
          items: [
            {label: 'DistFlow', to: '/'},
            {label: '유통흐름', to: '/docs/intro'},
            {label: '업데이트 노트', to: '/docs/update-notes/overview'},
          ],
        },
        {
          title: '문서',
          items: [
            {label: 'ERP 개요', to: '/docs/erp/overview'},
            {label: '배송 프로세스', to: '/docs/delivery-return/delivery-process'},
            {label: '반품 프로세스', to: '/docs/delivery-return/return-process'},
            {label: '인터페이스 테이블', to: '/docs/integration/interface-table'},
            {label: '멱등성', to: '/docs/integration/idempotency'},
          ],
        },
        {
          title: '안내',
          items: [
            {label: '문의', to: '/docs/contact/contact'},
            {label: '개인정보처리방침', to: '/docs/privacy/privacy-policy'},
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} DistFlow.`,
    },
    prism: {
      theme: require('prism-react-renderer').themes.github,
      darkTheme: require('prism-react-renderer').themes.dracula,
      additionalLanguages: ['sql', 'java', 'bash'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
