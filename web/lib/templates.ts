import type { Address } from "viem";

/**
 * Ready-made setups for the wallet wizard (/app/new). Each is a line of fuses with real-world limits, and a Fusebox
 * team wallet on X Layer mainnet that runs exactly that fuse mix (made in the Dec 7 test campaign, at test size: its
 * amounts count in 0.001 USD₮0 steps, where a wallet made here counts in 1 USD₮0 steps). Picking a template only
 * fills the form; every value stays editable.
 *
 * Fuse keys and their v2 registry ids: daily-cap 1, payee-guard 2, breaker 3, approval-2of3 4, repeat-guard 5, and the
 * rival designs per-payment-cap 6, strict-payee-book 7, two-strike-breaker 8, lead-approver 9.
 * Settings are 8-bit: at the app's 1 USD₮0 step an amount tops out at 254 USD₮0, a window at 254 hours.
 */
export type FuseKey = "daily-cap" | "payee-guard" | "breaker" | "approval-2of3" | "repeat-guard"
  | "per-payment-cap" | "strict-payee-book" | "two-strike-breaker" | "lead-approver";

export interface Limits {
  /** Daily Cap: USD₮0 per UTC day */
  cap?: number;
  /** Per-Payment Cap: USD₮0 in any one payment */
  perPayment?: number;
  /** Payee Guard (and Strict Payee Book): hours before a newly saved payee is trusted */
  coolingOff?: number;
  /** Payee Guard: USD₮0 a payee still cooling off can get in one payment */
  trial?: number;
  /** Two of Three (and Lead Approver): payments above this many USD₮0 need approvals */
  approvalsAbove?: number;
  /** Repeat Guard: hours in which the same payee and amount is paid once */
  repeatHours?: number;
}

export interface Template {
  id: string;
  name: string; nameZh: string;
  /** who it's for, in one line */
  who: string; whoZh: string;
  /** what stops what */
  stops: string; stopsZh: string;
  /** the fuses, in the order the live wallet has them */
  fuses: FuseKey[];
  limits: Limits;
  /** agents the live wallet runs; setup names one, the owner console adds more */
  agents: number;
  /** the team wallet on X Layer mainnet with exactly these fuses, run at test size */
  live: Address;
  /** the live wallet's agent only signs; FuseboxRelay sends its payments and pays the gas */
  gasless?: boolean;
}

export const TEMPLATES: Template[] = [
  {
    id: "invoice", name: "Invoice agent", nameZh: "发票智能体",
    who: "For an agent that pays supplier invoices.", whoZh: "适合支付供应商发票的智能体。",
    stops: "200 USD₮0 a day. A new payee gets at most 10 on its first day, a stranger blows the Breaker, over 100 needs two of three people, and the same invoice twice is paid once.",
    stopsZh: "每天最多 200 USD₮0。新收款方第一天最多收到 10，付给陌生地址会让 Breaker 熔断，超过 100 需要三人中两人同意，同一张发票发两次只付一次。",
    fuses: ["daily-cap", "payee-guard", "breaker", "approval-2of3", "repeat-guard"],
    limits: { cap: 200, coolingOff: 24, trial: 10, approvalsAbove: 100, repeatHours: 24 },
    agents: 1, live: "0xA0Fc8353C3c715435C216B8B1c54c63c315DE6e6",
  },
  {
    id: "procure", name: "Procurement bot", nameZh: "采购机器人",
    who: "For an agent that places larger, less frequent orders with vendors.", whoZh: "适合向供应商下单的智能体：金额较大，频率较低。",
    stops: "250 USD₮0 a day. A new vendor gets at most 20 for three days, a stranger blows the Breaker, over 150 needs two of three people, and the same order twice in 72 hours is paid once.",
    stopsZh: "每天最多 250 USD₮0。新供应商三天内最多收到 20，付给陌生地址会让 Breaker 熔断，超过 150 需要三人中两人同意，72 小时内同一订单发两次只付一次。",
    fuses: ["daily-cap", "payee-guard", "breaker", "approval-2of3", "repeat-guard"],
    limits: { cap: 250, coolingOff: 72, trial: 20, approvalsAbove: 150, repeatHours: 72 },
    agents: 1, live: "0x5E7F3a8b819eB75db27972E29E86B112994535A2",
  },
  {
    id: "refund", name: "Refund desk", nameZh: "退款台",
    who: "For an agent that refunds customers it has never paid before.", whoZh: "适合给从未付过款的客户退款的智能体。",
    stops: "No payee book, so the limits do the work: 150 USD₮0 a day, two of three people over 25, and one refund per customer and amount a day.",
    stopsZh: "没有收款方名单，全靠限额把关：每天最多 150 USD₮0，超过 25 需要三人中两人同意，同一客户同一金额每天只退一次。",
    fuses: ["daily-cap", "approval-2of3", "repeat-guard"],
    limits: { cap: 150, approvalsAbove: 25, repeatHours: 24 },
    agents: 1, live: "0x98DA90Cd31eA0C8F8571B8A124F85968f3B5a836",
  },
  {
    id: "allowance", name: "Small allowance", nameZh: "小额额度",
    who: "For a new or experimental agent.", whoZh: "适合新上线或试验中的智能体。",
    stops: "20 USD₮0 a day, saved payees only, at most 2 to a new payee on its first day, and one stranger blows the Breaker.",
    stopsZh: "每天最多 20 USD₮0，只付给已保存的收款方，新收款方第一天最多 2，一次付给陌生地址就让 Breaker 熔断。",
    fuses: ["daily-cap", "payee-guard", "breaker"],
    limits: { cap: 20, coolingOff: 24, trial: 2 },
    agents: 1, live: "0x9e726ADF1dA0C4d76b7Ede86042db48DCDD8D2dC",
  },
  {
    id: "payroll", name: "Payroll runner", nameZh: "发薪助手",
    who: "For an agent that pays staff and contractors on a schedule.", whoZh: "适合按时给员工和外包人员发薪的智能体。",
    stops: "No payment over 100 USD₮0 and 250 a day in all. Over 60 needs you (seat 1) and one more approver, and the same pay to the same person twice in a day is stopped.",
    stopsZh: "单笔不超过 100 USD₮0，每天合计不超过 250。超过 60 需要你（1 号席位）和另一位审批人签名；同一天给同一人发同样的金额两次会被拦截。",
    fuses: ["daily-cap", "per-payment-cap", "lead-approver", "repeat-guard"],
    limits: { cap: 250, perPayment: 100, approvalsAbove: 60, repeatHours: 24 },
    agents: 1, live: "0xf05d6B916eECe610C8AE151b7c5e3cB5B9262C13",
  },
  {
    id: "desk", name: "Shared desk", nameZh: "共享工作台",
    who: "For two agents on one wallet with one set of limits. Setup names the first; add the second under People in the owner console.",
    whoZh: "适合两个智能体共用一个钱包、一套限额。设置时先填第一个；第二个在所有者控制台的“人员”里添加。",
    stops: "Both share 100 USD₮0 a day and the saved payees. A stranger blows the Breaker for both, and the same payment twice in a day is stopped, whichever agent sends it.",
    stopsZh: "两个智能体共用每天 100 USD₮0 的上限和已保存的收款方。任何一个付给陌生地址，Breaker 都会为两者一起熔断；同一笔付款一天内发两次会被拦截，不管是哪个智能体发的。",
    fuses: ["daily-cap", "payee-guard", "breaker", "repeat-guard"],
    limits: { cap: 100, coolingOff: 24, trial: 5, repeatHours: 24 },
    agents: 2, live: "0xd453f9D9A8F62992dE13eD4A6DE11E13294b6682",
  },
  {
    id: "subs", name: "Subscriptions", nameZh: "订阅付费",
    who: "For an agent that pays software and API subscriptions.", whoZh: "适合支付软件和 API 订阅费的智能体。",
    stops: "No charge over 25 USD₮0 and 60 a day in all. The same charge to the same service twice in 24 hours is stopped.",
    stopsZh: "单笔扣费不超过 25 USD₮0，每天合计不超过 60。24 小时内向同一服务扣同样的金额两次会被拦截。",
    fuses: ["daily-cap", "per-payment-cap", "repeat-guard"],
    limits: { cap: 60, perPayment: 25, repeatHours: 24 },
    agents: 1, live: "0x7Ea90a8ba5b7117d2C9605728417C05679C5C703",
  },
  {
    id: "grants", name: "Grant desk", nameZh: "资助发放",
    who: "For an agent that pays grants in tranches to approved recipients.", whoZh: "适合向已批准的受助方分批发放资助款的智能体。",
    stops: "200 USD₮0 a day. A new recipient gets at most 10 for two days, the first stranger is refused and a second blows the breaker, and over 50 needs you (seat 1) and one more approver.",
    stopsZh: "每天最多 200 USD₮0。新受助方两天内最多收到 10；第一次付给陌生地址被拒绝，第二次让断路器熔断；超过 50 需要你（1 号席位）和另一位审批人签名。",
    fuses: ["daily-cap", "payee-guard", "two-strike-breaker", "lead-approver"],
    limits: { cap: 200, coolingOff: 48, trial: 10, approvalsAbove: 50 },
    agents: 1, live: "0x2867BB719dF17bE84AAb9DdFb4dc334dc570b5f8",
  },
  {
    id: "ads", name: "Ad-spend bot", nameZh: "广告投放机器人",
    who: "For an agent that tops up ad accounts and marketing tools.", whoZh: "适合给广告账户和营销工具充值的智能体。",
    stops: "No top-up over 40 USD₮0 and 150 a day in all. The same top-up twice in 24 hours is stopped.",
    stopsZh: "单次充值不超过 40 USD₮0，每天合计不超过 150。24 小时内同样的充值两次会被拦截。",
    fuses: ["daily-cap", "per-payment-cap", "repeat-guard"],
    limits: { cap: 150, perPayment: 40, repeatHours: 24 },
    agents: 1, live: "0xb12d06855A849962B8011EBC02f218f3FE44B454",
  },
  {
    id: "field", name: "Field ops", nameZh: "外勤付款",
    who: "For an agent that pays field crews and local suppliers.", whoZh: "适合给外勤团队和本地供应商付款的智能体。",
    stops: "Saved payees only, at most 10 USD₮0 to a new payee on its first day. The first stranger is refused and a second blows the breaker, and over 50 needs two of three people.",
    stopsZh: "只付给已保存的收款方，新收款方第一天最多 10 USD₮0。第一次付给陌生地址被拒绝，第二次让断路器熔断；超过 50 需要三人中两人同意。",
    fuses: ["payee-guard", "approval-2of3", "two-strike-breaker"],
    limits: { coolingOff: 24, trial: 10, approvalsAbove: 50 },
    agents: 1, live: "0x6A33a0d8DFBd466C741736Ca4b90a9bB2575e35d",
  },
  {
    id: "circle", name: "Savings circle", nameZh: "储蓄互助会（标会）",
    who: "For an agent that runs a rotating savings circle (ajo, esusu, tontine): members pay in each round and the pot goes to one member in turn.",
    whoZh: "适合管理轮转储蓄互助会（标会、ajo、esusu）的智能体：成员每轮存入，奖金池按顺序轮流付给一位成员。",
    stops: "One pot a day (up to 200 USD₮0), members only, and nobody takes the pot in their first day as a member. A stranger posing as a new member blows the Breaker, and the same pot to the same member twice in a week is stopped. Gasless: the agent key never needs OKB.",
    stopsZh: "每天最多付出一个奖金池（最多 200 USD₮0），只付给成员，入会第一天的成员拿不到奖金池。冒充新成员的陌生地址会让 Breaker 熔断，一周内同一奖金池付给同一成员两次会被拦截。免 Gas：智能体密钥永远不需要 OKB。",
    fuses: ["daily-cap", "strict-payee-book", "breaker", "repeat-guard"],
    limits: { cap: 200, coolingOff: 24, repeatHours: 168 },
    agents: 1, live: "0xbCFDfa68eCe971Dc6760A1397c3E399B00E49Fc8", gasless: true,
  },
];

/** The template a live team wallet runs, if it is one: a visitor's "Make one like it" starts from it. */
export const templateOf = (wallet: string) => TEMPLATES.find((x) => x.live.toLowerCase() === wallet.toLowerCase());
export const likeHref = (wallet: string) => { const x = templateOf(wallet); return x ? `/app/new?template=${x.id}` : "/app/new"; };
