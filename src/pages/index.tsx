import clsx from 'clsx';
import type {ReactElement} from 'react';
import Heading from '@theme/Heading';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import styles from './index.module.css';

const topics = [
  {
    title: 'ERP',
    description: '기준정보, 매입·매출, 정산, 여신, 마감, WMS 연동까지 ERP의 역할을 정리합니다.',
    to: '/docs/erp/overview',
  },
  {
    title: '기준정보',
    description: '상품, 거래처, 창고, 바코드, 단위, 가격처럼 모든 업무의 기준이 되는 데이터를 정리합니다.',
    to: '/docs/master-data/overview',
  },
  {
    title: '주문·판매',
    description: 'OMS, 주문 상태, 취소, 부분 취소, 재고 예약, POS, 판매 확정 흐름을 봅니다.',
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
    title: 'SCM',
    description: '수요예측, S&OP, 공급계획·MRP, 다중 창고 배치, 리드타임·서비스 레벨, 공급사 협업, KPI를 다룹니다.',
    to: '/docs/scm/overview',
  },
  {
    title: '배송·반품',
    description: 'TMS, 송장, 택배사 연동, 배송 추적, 반품 검수, 교환, 환불, 반품 관리를 다룹니다.',
    to: '/docs/delivery-return/tms',
  },
  {
    title: '정산·마감',
    description: '매출/매입 정산, 결제 대사, 미수금, 수수료, 세금계산서, 일마감과 월마감을 정리합니다.',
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
  {label: 'ERP 개요', to: '/docs/erp/overview'},
  {label: 'WMS 출고 프로세스', to: '/docs/wms/outbound'},
  {label: '재고 수불부', to: '/docs/inventory/stock-ledger'},
  {label: '재고 차감 타이밍', to: '/docs/dev-notes/inventory-deduction-timing'},
  {label: '상태값 설계', to: '/docs/dev-notes/status-design'},
  {label: 'SCM 개요', to: '/docs/scm/overview'},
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
              <Link className="button button--secondary button--lg" to="/docs/erp/overview">
                ERP 개요 보기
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
