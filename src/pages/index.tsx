import clsx from 'clsx';
import Heading from '@theme/Heading';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import styles from './index.module.css';

const topics = [
  {
    title: '개요',
    description: '유통 시스템의 전체 흐름과 ERP, WMS, OMS, TMS, POS의 역할을 먼저 잡습니다.',
    to: '/docs/intro',
  },
  {
    title: '기준정보',
    description: '상품, 거래처, 창고, 바코드, 단위, 가격처럼 모든 업무의 기준이 되는 데이터를 정리합니다.',
    to: '/docs/master-data/overview',
  },
  {
    title: '주문·판매',
    description: 'OMS, 주문 상태, 취소, 부분 취소, 재고 예약, POS, 매출 확정 흐름을 봅니다.',
    to: '/docs/order-sales/oms',
  },
  {
    title: '물류·창고',
    description: 'WMS 입고, 출고, 피킹, 검수, 패킹, 로케이션, PDA 작업을 실무 관점으로 설명합니다.',
    to: '/docs/wms/overview',
  },
  {
    title: '재고·발주',
    description: '수불부, 장부재고, 가용재고, 실사, 마감, 안전재고, 발주 수량의 연결을 이해합니다.',
    to: '/docs/inventory/overview',
  },
  {
    title: '배송·반품',
    description: 'TMS, 송장, 택배사 연동, 배송 추적, 반품 검수, 교환, 환불, 반품 관리를 다룹니다.',
    to: '/docs/delivery-return/tms',
  },
  {
    title: '정산·마감',
    description: '매출/매입 정산, 결제 대사, 미수금, 플랫폼 수수료, 세금계산서, 일마감과 월마감을 정리합니다.',
    to: '/docs/settlement-closing/settlement',
  },
  {
    title: '연동',
    description: 'ERP-WMS, OMS-WMS, 외부몰, 택배사, PG, EDI, 인터페이스 테이블과 재처리 설계를 설명합니다.',
    to: '/docs/integration/overview',
  },
  {
    title: '개발자노트',
    description: '상태값, 테이블, API, 트랜잭션, 동시성, 배치, 성능처럼 구현에서 흔들리는 지점을 모았습니다.',
    to: '/docs/dev-notes/status-design',
  },
];

const recommendations = [
  {label: 'WMS 출고 프로세스', to: '/docs/wms/outbound'},
  {label: '재고 수불부', to: '/docs/inventory/stock-ledger'},
  {label: '재고 차감 타이밍', to: '/docs/dev-notes/inventory-deduction-timing'},
  {label: '상태값 설계', to: '/docs/dev-notes/status-design'},
  {label: '배송 프로세스', to: '/docs/delivery-return/delivery-process'},
  {label: '멱등성', to: '/docs/integration/idempotency'},
];

const updates = [
  {
    month: '2026년 6월',
    title: '문서 UI와 업데이트 노트 추가',
    description: '문서 본문, Mermaid, callout, 사이드바 포커스를 다듬고 월별 업데이트 노트를 추가했습니다.',
    to: '/docs/update-notes/2026-06',
  },
  {
    month: '2026년 5월',
    title: '상품코드, 주문 취소, POS 보강',
    description: '상품코드/바코드, 주문 취소, 부분 취소, POS, 피킹·검수·패킹 문서를 실무형으로 보강했습니다.',
    to: '/docs/update-notes/2026-05',
  },
  {
    month: '2026년 4월',
    title: '출고와 재고 설계 심화',
    description: 'WMS 출고, 재고 수불부, PDA 오프라인, 상태 설계, 재고 차감 타이밍을 깊게 정리했습니다.',
    to: '/docs/update-notes/2026-04',
  },
];

function TopicCard({title, description, to}: (typeof topics)[number]) {
  return (
    <Link className={styles.card} to={to}>
      <strong>{title}</strong>
      <span>{description}</span>
    </Link>
  );
}

function UpdateCard({month, title, description, to}: (typeof updates)[number]) {
  return (
    <Link className={styles.updateCard} to={to}>
      <span className={styles.updateMonth}>{month}</span>
      <strong>{title}</strong>
      <p>{description}</p>
    </Link>
  );
}

export default function Home(): JSX.Element {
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
              <Link className="button button--secondary button--lg" to="/docs/update-notes/overview">
                업데이트 노트 보기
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

        <section className={styles.updateBand}>
          <div className="container">
            <div className={styles.sectionHeader}>
              <Heading as="h2">최근 업데이트</Heading>
              <p>문서 구조, 실무 설명, 다이어그램, UI 개선 내역을 월별로 기록합니다.</p>
            </div>
            <div className={styles.updateGrid}>
              {updates.map((item) => (
                <UpdateCard key={item.to} {...item} />
              ))}
            </div>
            <Link className={styles.updateMore} to="/docs/update-notes/overview">
              전체 업데이트 노트 보기
            </Link>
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
