import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const siteDescription =
  'ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산까지 유통 시스템의 흐름을 실무 개발자 관점에서 정리하는 문서 사이트';

const config: Config = {
  title: 'DistFlow',
  tagline: '유통흐름',
  url: 'https://distflow.dev',
  favicon: 'img/favicon.svg',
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
    image: 'img/og-image.png',
    metadata: [
      {name: 'description', content: siteDescription},
      {property: 'og:title', content: 'DistFlow - 유통흐름'},
      {property: 'og:description', content: siteDescription},
      {property: 'og:type', content: 'website'},
    ],
    navbar: {
      title: 'DistFlow',
      logo: {alt: 'DistFlow', src: 'img/favicon.svg', width: 28, height: 28},
      items: [
        {type: 'docSidebar', sidebarId: 'startSidebar', label: '시작하기', position: 'left'},
        {type: 'docSidebar', sidebarId: 'masterDataSidebar', label: '기준정보', position: 'left'},
        {type: 'docSidebar', sidebarId: 'orderSalesSidebar', label: '주문·판매', position: 'left'},
        {type: 'docSidebar', sidebarId: 'purchaseInventorySidebar', label: '구매·재고', position: 'left'},
        {type: 'docSidebar', sidebarId: 'logisticsSidebar', label: '물류', position: 'left'},
        {type: 'docSidebar', sidebarId: 'settlementSidebar', label: '정산·마감', position: 'left'},
        {type: 'docSidebar', sidebarId: 'integrationSidebar', label: '연동', position: 'left'},
        {type: 'docSidebar', sidebarId: 'devNotesSidebar', label: '개발자노트', position: 'left'},
        {to: '/ai-guide', label: 'AI Guide', position: 'right'},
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
            {label: '유통 시스템 전체 흐름', to: '/docs/intro'},
            {label: '시스템 경계', to: '/docs/system-boundaries'},
            {label: 'SCM이란', to: '/docs/scm/overview'},
            {label: '재고 수불부', to: '/docs/inventory/stock-ledger'},
            {label: '인터페이스 테이블', to: '/docs/integration/interface-table'},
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
