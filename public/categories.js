/*
 * CIS STUDIO topic catalog.
 *
 * To rename or reorder a topic, edit this file. Keep each id unchanged when
 * only changing its display name. A topic's PPTX and thumbnail folder use
 * the same id, so the connection survives a label change.
 */
const CIS_CATEGORIES = [
  {
    id: "opening-stories",
    name: "어떤 이야기로 시작할까요?",
    children: [
      { id: "insurance-value", name: "보험의 가치" },
      { id: "financial-career", name: "토탈금융" },
      { id: "income-potential", name: "소득의 한계를 넘어" },
      { id: "can-i-do-it", name: "내가 할수 있을까?" },
      { id: "career-restart", name: "경력단절 이후 커리어" },
      { id: "captive-to-ga", name: "전속에서 GA로" },
      { id: "ga-choice", name: "새로운 GA 선택" },
    ],
  },
  {
    id: "insurance-and-fa",
    name: "인카를 어떻게 소개할까요?",
    children: [
      { id: "what-is-insurance", name: "보험업이란" },
      { id: "what-is-fa", name: "FA란" },
      { id: "what-is-ga", name: "GA란" },
    ],
  },
  {
    id: "in-car-advantages",
    name: "어떤 경쟁력을 강조할까요?",
    children: [
      { id: "company-scale", name: "규모" },
      { id: "external-trust", name: "대외 신뢰" },
      { id: "total-financial-services", name: "토탈 금융 서비스" },
      { id: "caring", name: "카링" },
      { id: "wm-center", name: "WM센터" },
      { id: "ai-sales-tools", name: "AI 영업지원툴" },
      { id: "mdrt", name: "MDRT" },
    ],
  },
  {
    id: "sales-support",
    name: "어떤 지원을 소개할까요?",
    children: [
      { id: "education", name: "교육" },
      { id: "product-strategy", name: "상품 전략" },
      { id: "db-support", name: "DB 지원" },
      { id: "promotions", name: "프로모션" },
    ],
  },
  {
    id: "closing-content",
    name: "어떤 내용을 더할까요?",
    children: [
      { id: "key-message", name: "핵심 메시지" },
      { id: "business-unit-leader", name: "사업부장 소개" },
      { id: "fa-stories", name: "우수FA사례" },
    ],
  },
];

if (typeof window !== "undefined") window.CIS_CATEGORIES = CIS_CATEGORIES;
if (typeof module !== "undefined" && module.exports) module.exports = CIS_CATEGORIES;
