import clsx from 'clsx';
import type {ReactElement} from 'react';
import Heading from '@theme/Heading';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import styles from './index.module.css';

const topics = [
  {
    title: '시작하기',
    description: '유통 시스템 전체 흐름과 시스템 경계를 잡고, 풀필먼트·금액·연동 메시지를 한 건으로 끝까지 따라갑니다.',
    to: '/docs/intro',
  },
  {
    title: '기준정보',
    description: '상품, 바코드, 단위, 가격, 거래처, 창고처럼 모든 업무의 기준이 되는 데이터를 정리합니다.',
    to: '/docs/master-data/overview',
  },
  {
    title: '주문·판매',
    description: 'OMS, 주문 상태, 재고 예약, 취소·부분 취소, POS, 판매 확정 흐름을 봅니다.',
    to: '/docs/order-sales/oms',
  },
  {
    title: '구매·재고',
    description: '발주서, 재발주 수량, 발주에서 입고까지, 수불부, 가용재고, 안전재고, 재고 마감을 다룹니다.',
    to: '/docs/ordering/overview',
  },
  {
    title: '물류',
    description: 'WMS 입출고·피킹·실사, PDA 스캔, TMS·송장·배송 추적, 반품·교환·환불까지 이어 봅니다.',
    to: '/docs/wms/overview',
  },
  {
    title: '정산·마감',
    description: '매출/매입 정산, 결제 대사, 미수금, 수수료, 세금계산서, 일·월마감, ERP 회계를 정리합니다.',
    to: '/docs/settlement-closing/settlement',
  },
  {
    title: '연동',
    description: 'ERP-WMS, OMS-WMS, 외부몰, 택배사, PG, EDI 연동과 인터페이스 테이블·멱등성·재처리 설계를 설명합니다.',
    to: '/docs/integration/overview',
  },
  {
    title: '개발자노트',
    description: '상태값, 테이블, API, 재고 차감 시점, 동시성, 배치, 성능, RAG처럼 구현에서 흔들리는 지점을 모았습니다.',
    to: '/docs/dev-notes/status-design',
  },
];

const recommendations = [
  {label: '풀필먼트 전체 흐름', to: '/docs/scenarios/fulfillment-flow'},
  {label: '주문·결제·정산 금액 맞추기', to: '/docs/scenarios/order-payment-settlement'},
  {label: '연동 데이터 명세', to: '/docs/scenarios/integration-data-spec'},
  {label: 'SCM이란', to: '/docs/scm/overview'},
  {label: '재고 수불부', to: '/docs/inventory/stock-ledger'},
  {label: '재고 차감 타이밍', to: '/docs/dev-notes/inventory-deduction-timing'},
  {label: '상태값 설계', to: '/docs/dev-notes/status-design'},
  {label: '시스템 경계', to: '/docs/system-boundaries'},
  {label: '업데이트 노트', to: '/docs/update-notes/overview'},
];

function TopicCard({title, description, to}: (typeof topics)[number]) {
  return (
    <Link className={styles.card} to={to}>
      <strong>{title}</strong>
      <span>{description}</span>
    </Link>
  );
}

export default function Home(): ReactElement {
  return (
    <Layout
      title="DistFlow - 유통흐름"
      description="ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산까지 유통 시스템의 흐름을 실무 개발자 관점에서 정리하는 문서 사이트">
      <main>
        <section className={styles.hero}>
          <div className={styles.heroInner}>
            <p className={styles.eyebrow}>실무 개발자를 위한 유통 시스템 문서</p>
            <Heading as="h1" className={styles.title}>
              DistFlow
            </Heading>
            <p className={styles.kicker}>유통흐름</p>
            <p className={styles.subtitle}>
              ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산의 흐름을 화면, API, 테이블,
              상태값 관점에서 정리합니다.
            </p>
            <div className={styles.actions}>
              <Link className="button button--primary button--lg" to="/docs/intro">
                유통 시스템 전체 흐름부터 읽기
              </Link>
              <Link className="button button--secondary button--lg" to="/docs/system-boundaries">
                시스템 경계 이해하기
              </Link>
            </div>
          </div>
        </section>

        <section className={styles.section}>
          <div className="container">
            <div className={styles.sectionHeader}>
              <Heading as="h2">다루는 영역</Heading>
              <p>
                업무 용어를 설명하는 데서 멈추지 않고, 개발자가 실제로 화면과 API, 데이터베이스를 설계할 때
                헷갈리는 지점을 중심으로 정리합니다.
              </p>
            </div>
            <div className={clsx(styles.grid)}>
              {topics.map((topic) => (
                <TopicCard key={topic.title} {...topic} />
              ))}
            </div>
          </div>
        </section>

        <section className={styles.recommendBand}>
          <div className="container">
            <Heading as="h2">추천 문서</Heading>
            <div className={styles.recommendList}>
              {recommendations.map((item) => (
                <Link key={item.to} to={item.to}>
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
    </Layout>
  );
}
