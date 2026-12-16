const CIS_CATEGORIES = [
  {
    id: "opening-stories",
    name: "어떤 이야기로 시작할까요?",
    children: [
      { id: "insurance-value", name: "보험의가치", aliases: ["보험의가치"] },
      { id: "financial-career", name: "토탈금융", aliases: ["토탈금융"] },
      { id: "income-potential", name: "소득 한계를 넘어", aliases: ["소득의 한계를 넘어", "한계 넘어"] },
      { id: "career-restart", name: "다시,커리어" },
    ],
  },
  {
    id: "insurance-and-fa",
    name: "인카를 어떻게 소개할까요?",
    children: [
      { id: "fa-definition", name: "FA란" },
      { id: "ga-definition", name: "GA란" },
      { id: "what-is-media", name: "언론에서 본 인카" },
      { id: "incar-numbers", name: "숫자로 보는 인카" },
    ],
  },
  {
    id: "in-car-advantages",
    name: "어떤 경쟁력을 강조할까요?",
    children: [
      { id: "company-scale", name: "규모" },
      { id: "hexagon", name: "헥사곤" },
      { id: "ains", name: "에인스" },
      { id: "ai-sales-tools", name: "AI 영업지원툴", aliases: ["AI 영업지원툴"] },
    ],
  },
  {
    id: "sales-support",
    name: "어떤 지원을 소개할까요?",
    children: [
      { id: "education", name: "교육시스템", aliases: ["교육시스템"] },
      { id: "product-strategy", name: "상품전략", aliases: ["상품전략"] },
      { id: "db-support", name: "DB지원", aliases: ["DB지원"] },
      { id: "iims", name: "IIMS" },
      { id: "wm-center", name: "WM센터" },
      { id: "promotions", name: "프로모션" },
    ],
  },
];

if (typeof window !== "undefined") window.CIS_CATEGORIES = CIS_CATEGORIES;
if (typeof module !== "undefined" && module.exports) module.exports = CIS_CATEGORIES;
