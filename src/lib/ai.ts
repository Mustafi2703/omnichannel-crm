import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { prisma } from "./prisma";
import { loadAlwaysInjectKnowledge, retrieveKnowledge, searchKnowledgeLexical, type KnowledgeSource } from "./knowledge";
import { CHAT_RETRIEVAL_CATEGORIES } from "./knowledge-categories";
import { getChatClient } from "./llm";
import { getOperationsSettings } from "./tenant-settings";
import {
  foldText,
  isBriefAck,
  isCommercialIntent,
  isDiseaseClaim,
  isOffTopicMessage,
  isOptOutMessage,
  isUngroundedOpening,
  keepsAssistant,
  normaliseKnowledgeQuery,
  requiresConfirmedAnswer,
  scopeReply,
  stripMarkdown,
} from "./ai-guards";
import { answerFitsQuestion, rankKnowledgeAnswers } from "./faq-rank";

export {
  foldText,
  isCommercialIntent,
  isDiseaseClaim,
  isOffTopicMessage,
  isOptOutMessage,
  isUngroundedOpening,
  stripMarkdown,
} from "./ai-guards";

export type AiReplyResult = {
  reply: string;
  handoff: boolean;
  qualification?: Record<string, string>;
  scoreDelta?: number;
  usedModel: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  sources?: KnowledgeSource[];
};

type ReplySafety = {
  forceHandoff: boolean;
  suppressHandoff?: boolean;
  replacement?: string;
  appendPolicyQualifier?: boolean;
  appendInstallationQualifier?: boolean;
  offTopic?: boolean;
  optOut?: boolean;
};

function replySafety(message: string, locale: "tr" | "en"): ReplySafety {
  const text = foldText(normaliseKnowledgeQuery(message));
  const isTurkish = locale === "tr";
  if (isOptOutMessage(message)) {
    return {
      forceHandoff: false,
      optOut: true,
      replacement: isTurkish
        ? "İsteğinizi kaydettim. Sizinle bir daha iletişime geçmeyeceğiz. İyi günler dilerim."
        : "I have recorded your request. We will not contact you again. Take care.",
    };
  }
  if (isOffTopicMessage(message)) {
    return {
      forceHandoff: false,
      offTopic: true,
      replacement: scopeReply(locale),
    };
  }
  const human = /\b(insan|temsilci|human|agent|adviser|advisor|sales)\b/.test(text);
  const commercial = isCommercialIntent(message);
  const health = isDiseaseClaim(message);
  const service = /\b(filtre|filter|bakim|maintenance|ariza|fault|replacement|degisim|degistir)\b/.test(text);
  const scheduledInstallation = /\b(schedule|tomorrow|appointment|randevu|planla)\b/.test(text) || /kurulum.*(?:ne zaman|yarin)/.test(text);
  const technical = /\b(pump|pompa|wifi|wi-fi)\b/.test(text);
  const policy = /\b(iade|refund|return|warranty|garanti)\b/.test(text);
  const answerableFaq = keepsAssistant(message);
  const unconfirmedCoverage = /\b(outside turkey|outside turkiye|international|abroad|yurt dis)\b/.test(text);
  const installationCoverage = /(kurulum.*(?:hangi il|81 il)|installation.*(?:where|which (?:city|cities)|81))/.test(text);
  const productFaq = /(what (?:kinds|types|products)|what do (?:you|u) have|hangi tur.*cihaz)/.test(text);

  if (unconfirmedCoverage) {
    return {
      forceHandoff: true,
      replacement: isTurkish
        ? "Türkiye dışındaki hizmet kapsamı hakkında onaylı bilgim yok. Güncel durumu teyit etmesi için sizi müşteri danışmanımıza aktarıyorum."
        : "I do not have confirmed information about service coverage outside Türkiye. I am connecting you with a customer adviser to confirm the current position.",
    };
  }
  if (/\b(wifi|wi-fi)\b/.test(text)) {
    return {
      forceHandoff: true,
      replacement: isTurkish
        ? "Wi-Fi özelliği hakkında onaylı bilgim yok. Doğrulamak için sizi yetkili temsilcimize aktarıyorum."
        : "I do not have confirmed information about Wi-Fi capability. I am connecting you with an authorised adviser to confirm it.",
    };
  }
  if (health) {
    return {
      forceHandoff: true,
      replacement: isTurkish
        ? "Tıbbi tavsiye veremem veya sağlık sonucu vaat edemem. Sağlıkla ilgili sorular için bir sağlık uzmanına danışmanızı öneririm; ürün bilgisi için sizi müşteri danışmanımıza aktarıyorum."
        : "I cannot provide medical advice or promise health outcomes. Please consult a healthcare professional; I am connecting you with a customer adviser for product information.",
    };
  }
  // Pump: keep KB answer when available; only force adviser confirmation.
  if (/(pump|pompa)/.test(text)) {
    return {
      forceHandoff: true,
      appendPolicyQualifier: false,
    };
  }
  const hardHandoff = human || commercial || service || scheduledInstallation || technical || policy;
  return {
    forceHandoff: hardHandoff && !answerableFaq,
    suppressHandoff: answerableFaq || (productFaq && !hardHandoff),
    appendPolicyQualifier: policy && !answerableFaq,
    appendInstallationQualifier: installationCoverage,
  };
}

export function applyReplySafety(params: { message: string; locale: "tr" | "en"; reply: string; handoff: boolean; hasSources?: boolean; cannedReply?: boolean }) {
  const safety = replySafety(params.message, params.locale);
  // A canned rule-fallback reply answers nothing, so a forced handoff has to say so.
  const announceHandoff = params.cannedReply && safety.forceHandoff && !params.handoff;
  let reply = stripMarkdown(
    safety.replacement ||
      (announceHandoff
        ? params.locale === "tr"
          ? "Bu konuda sizi müşteri danışmanımıza aktarıyorum. Kısa süre içinde dönüş yapacağız."
          : "I am connecting you with a customer adviser on this. We will get back to you shortly."
        : params.reply),
  );
  const briefReply = isBriefAck(params.message);
  if (safety.offTopic || safety.optOut) {
    return { reply, handoff: false, optOut: Boolean(safety.optOut) };
  }
  if (!params.hasSources && !briefReply && !safety.replacement && requiresConfirmedAnswer(params.message)) {
    reply = params.locale === "tr"
      ? "Bu konuda onaylı bilgiye ulaşamadım. Güncel bilgiyi teyit etmesi için sizi müşteri danışmanımıza aktarıyorum."
      : "I do not have confirmed information on that topic. I am connecting you with a customer adviser to confirm the current position.";
    safety.forceHandoff = true;
  }
  if (safety.appendPolicyQualifier && !/(current.*policy|approved.*policy|güncel.*politika|onaylı.*politika)/i.test(reply)) {
    reply += params.locale === "tr"
      ? " Güncel onaylı satış politikası için müşteri danışmanımız teyit sağlayacaktır."
      : " A customer adviser will confirm the current approved sales policy.";
  }
  if (safety.appendInstallationQualifier && !/(ücretsiz|free installation|current.*policy|güncel.*politika)/i.test(reply)) {
    reply += params.locale === "tr"
      ? " Kurulum, güncel onaylı satış politikası kapsamında 81 ilde ücretsiz olarak sunulur; yetkili ekip uygulamayı teyit eder."
      : " Installation availability is confirmed by the authorised team under the current approved sales policy.";
  }
  const handoff = safety.forceHandoff ? true : safety.suppressHandoff ? false : params.handoff;
  if (handoff && !/danışman|adviser|aktarıyorum|connecting you|bağlıyorum|temsilci/i.test(reply)) {
    reply = `${reply.trim()} ${
      params.locale === "tr"
        ? "Sizi müşteri danışmanımıza aktarıyorum. Kısa süre içinde dönüş yapacağız."
        : "I am connecting you with a customer adviser. We will get back to you shortly."
    }`.trim();
  }
  return {
    reply: stripMarkdown(reply),
    handoff,
    optOut: false,
  };
}

export async function generateBotReply(params: {
  tenantId: string;
  contactName: string;
  channelType: string;
  history: { role: "user" | "assistant"; content: string }[];
  locale: "tr" | "en";
}): Promise<AiReplyResult> {
  const startedAt = Date.now();
  const tenant = await prisma.tenant.findUnique({ where: { id: params.tenantId }, select: { settings: true } });
  const operations = getOperationsSettings(tenant?.settings);
  const lastUserMessage = params.history.filter((message) => message.role === "user").at(-1)?.content || "";
  const userTurns = params.history.filter((message) => message.role === "user").length;
  if (isOptOutMessage(lastUserMessage) || isOffTopicMessage(lastUserMessage)) {
    const safe = applyReplySafety({
      message: lastUserMessage,
      locale: params.locale,
      reply: "",
      handoff: false,
      hasSources: false,
    });
    return {
      reply: safe.reply,
      handoff: false,
      scoreDelta: 0,
      usedModel: safe.optOut ? "opt-out" : "scope-guard",
      latencyMs: Date.now() - startedAt,
      sources: [],
      qualification: safe.optOut ? { optOut: "true" } : undefined,
    };
  }
  let sources: KnowledgeSource[] = [];
  let foundation = "";
  try {
    const always = await loadAlwaysInjectKnowledge(params.tenantId);
    foundation = always
      .map((doc, index) => `[F${index + 1}] ${doc.title}\n${doc.content}`)
      .join("\n\n")
      .slice(0, 8_000);
    sources = await retrieveKnowledge({
      tenantId: params.tenantId,
      query: normaliseKnowledgeQuery(lastUserMessage),
      limit: 4,
      categories: [...CHAT_RETRIEVAL_CATEGORIES],
    });
    // Fall back to non-IBAN KB if category-scoped retrieval misses (legacy docs).
    if (!sources.length) {
      sources = await retrieveKnowledge({
        tenantId: params.tenantId,
        query: normaliseKnowledgeQuery(lastUserMessage),
        limit: 4,
      });
    }
    // Drop weak matches so random questions cannot ride noisy FAQ similarity.
    sources = sources.filter((source) => source.score >= 0.28);
    const rankedNow = rankKnowledgeAnswers(lastUserMessage, sources, 1);
    if (!rankedNow.length || !answerFitsQuestion(lastUserMessage, rankedNow[0].content)) {
      const lexical = await searchKnowledgeLexical({
        tenantId: params.tenantId,
        query: normaliseKnowledgeQuery(lastUserMessage),
        limit: 4,
        categories: [...CHAT_RETRIEVAL_CATEGORIES],
      });
      const seen = new Set(sources.map((source) => source.content));
      sources = [...sources, ...lexical.filter((source) => !seen.has(source.content))];
    }
  } catch (error) {
    console.error("Knowledge retrieval failed", error);
  }
  if (isUngroundedOpening(lastUserMessage, { userTurns, hasSources: sources.length > 0 })) {
    return {
      reply: scopeReply(params.locale),
      handoff: false,
      scoreDelta: 0,
      usedModel: "scope-guard",
      latencyMs: Date.now() - startedAt,
      sources: [],
    };
  }
  const ranked = rankKnowledgeAnswers(lastUserMessage, sources);
  const kb = ranked
    .map((source, index) => `[${index + 1}] ${source.title}\n${source.content}`)
    .join("\n\n");

  const system =
    params.locale === "tr"
      ? `Sen Biohidrogen / EA Global su arıtma satış asistanısın.
SADECE su arıtma cihazları, filtreler, kurulum, garanti, canlı/alkali su ve onaylı KB konuları hakkında konuş.
Konu dışı (hava, siyaset, kod, şaka, kripto vb.) sorularda ürün kapsamına yönlendir; uydurma cevap verme.
Yalnızca kullanıcının son mesajını yanıtla. Önceki cevabı tekrarlama. KB maddeleri en uygun eşleşmeden başlayarak sıralıdır. İlk eşleşen maddenin cevabını kullan; başka konudaki sonraki maddeleri kullanma. Ardından gerekiyorsa en fazla bir nitelendirme sorusu sor.
Yalnızca KB'de desteklenen ürün gerçeklerini söyle; KB yeterli değilse insan desteğine yönlendir.
Kesin fiyat, indirim oranı, IBAN, banka, sözleşme veya teslimat sözü uydurma. Fiyat/teklif/ödeme/IBAN sorulduğunda handoff=true yap. Havale indirimi KB'de %5 ise %5 de; %7 deme.
Hastalık, tedavi, şifa veya kür iddiası yapma; bu sorularda handoff=true yap. KB'de onaylanmış sağlık ifadelerini olduğu gibi aktarabilirsin.
Yanıtları düz metin yaz; markdown (**kalın**, listeler) kullanma. Kısa, açık yanıtlar ver.
Kullanıcı selam verirse veya kısa bir evet/hayır yanıtı yazarsa, konuşma geçmişini dikkate al. Genel selamı tekrarlama.
${operations.aiInstructions ? `Yönetici tarafından onaylanan ek talimatlar:\n${operations.aiInstructions}` : ""}
JSON dön: {"reply":"...","handoff":false,"qualification":{"city":"","need":"","timeline":""},"scoreDelta":0}`
      : `You are the Biohidrogen / EA Global water-treatment sales assistant.
ONLY discuss water-treatment devices, filters, installation, warranty, living/alkaline water, and approved KB topics.
For off-topic requests (weather, politics, code, jokes, crypto, etc.), steer back to product scope; do not invent answers.
Answer only the user's latest message. Do not repeat an earlier answer. Knowledge entries are sorted with the best match first. Use that entry's answer. Do not use a later entry about a different topic. Then optionally ask at most one qualifying question.
Only state product facts supported by the KB; hand off if the KB is insufficient.
Never invent pricing, IBAN/bank details, contracts, or delivery promises. The bank-transfer discount in the KB is 5%; never say 7%. Hand off price, quote, payment, and IBAN questions.
Do not claim to treat, cure, or heal a disease. You may repeat health wording the knowledge base already states.
If the user asks for a person, pricing/quotes, or payment/IBAN details, set handoff=true.
Reply in plain text only — no markdown. Keep replies concise.
For a greeting or a brief yes/no reply, use the conversation history. Do not repeat a generic greeting.
${operations.aiInstructions ? `Administrator-approved additional instructions:\n${operations.aiInstructions}` : ""}
Return JSON: {"reply":"...","handoff":false,"qualification":{"city":"","need":"","timeline":""},"scoreDelta":0}`;

  const configuredClient = getChatClient();
  const budget = await isAiBudgetExceeded(params.tenantId);
  if (!configuredClient || budget.exceeded) {
    if (budget.exceeded) console.warn("AI monthly budget exceeded; using rule fallback", budget);
    const fallback = ruleBasedFallback(params, kb || foundation);
    const safe = applyReplySafety({ message: lastUserMessage, locale: params.locale, reply: fallback.reply, handoff: fallback.handoff, hasSources: sources.length > 0 || Boolean(foundation), cannedReply: true });
    return { ...fallback, ...safe, sources, latencyMs: Date.now() - startedAt, usedModel: budget.exceeded ? "budget-fallback" : fallback.usedModel };
  }

  try {
    const request: ChatCompletionCreateParamsNonStreaming & {
      reasoning_effort?: "none" | "low" | "high";
    } = {
      model: configuredClient.config.model,
      temperature: 0.2,
      max_tokens: 320,
      // The widget awaits one JSON reply; do not request NVIDIA's SSE default.
      stream: false,
      messages: [
        {
          role: "system",
          content: `${system}\n\nFOUNDATION (always apply):\n${foundation || "(none)"}\n\nRETRIEVED KB:\n${kb.slice(0, 3500) || "(none)"}`,
        },
        {
          role: "user",
          content: `Contact: ${params.contactName}\nChannel: ${params.channelType}`,
        },
        ...params.history.slice(-8),
      ],
    };
    // A CRM reply needs the requested JSON in the final content channel, not a
    // long reasoning trace. This is NVIDIA's current documented control.
    if (configuredClient.config.provider === "nvidia") {
      request.reasoning_effort = "none";
      request.response_format = { type: "json_object" };
    }
    const completion = await configuredClient.client.chat.completions.create(request);
    const raw = completion.choices[0]?.message?.content || "{}";
    const parsed = parseReply(raw);
    const safe = applyReplySafety({
      message: lastUserMessage,
      locale: params.locale,
      reply: parsed.reply || (params.locale === "tr" ? "Size nasıl yardımcı olabilirim?" : "How can I help?"),
      handoff: Boolean(parsed.handoff),
      hasSources: sources.length > 0,
    });
    return {
      reply: safe.reply,
      handoff: safe.handoff,
      qualification: parsed.qualification,
      scoreDelta: Number(parsed.scoreDelta || 0),
      usedModel: completion.model || configuredClient.config.model,
      tokensIn: completion.usage?.prompt_tokens,
      tokensOut: completion.usage?.completion_tokens,
      latencyMs: Date.now() - startedAt,
      sources,
    };
  } catch (err) {
    console.error("LLM completion failed; using rule fallback", err);
    const fallback = ruleBasedFallback(params, kb);
    const safe = applyReplySafety({ message: lastUserMessage, locale: params.locale, reply: fallback.reply, handoff: fallback.handoff, hasSources: sources.length > 0, cannedReply: true });
    return { ...fallback, ...safe, sources, latencyMs: Date.now() - startedAt };
  }
}

function parseReply(raw: string): Partial<AiReplyResult> {
  const withoutFence = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const json = withoutFence.match(/\{[\s\S]*\}/)?.[0];
  // Providers occasionally return useful plain text despite a JSON instruction.
  // Preserve it instead of turning it into an empty object and a generic reply.
  if (!json) return withoutFence ? { reply: withoutFence } : {};
  try {
    return JSON.parse(json) as Partial<AiReplyResult>;
  } catch {
    return withoutFence ? { reply: withoutFence } : {};
  }
}

function ruleBasedFallback(
  params: { locale: "tr" | "en"; history: { role: string; content: string }[] },
  kb: string,
): AiReplyResult {
  const last = params.history.filter((m) => m.role === "user").at(-1)?.content?.toLowerCase() || "";
  const briefReply = /^(?:yes|no|evet|hayır|hayir|merhaba|selam|hello|hi)$/i.test(last.trim());
  const wantsHuman = /insan|agent|temsilci|human|sales|fiyat|price|teklif/.test(last);
  if (wantsHuman) {
    return {
      reply:
        params.locale === "tr"
          ? "Sizi bir satış uzmanına bağlıyorum. Kısa süre içinde dönüş yapacağız."
          : "Connecting you to a sales specialist shortly.",
      handoff: true,
      scoreDelta: 10,
      usedModel: "rule-fallback",
    };
  }
  if (briefReply) {
    return {
      reply:
        params.locale === "tr"
          ? "Anladım. Ev, ofis ya da işletmeniz için nasıl bir su arıtma çözümü arıyorsunuz?"
          : "Got it. Are you looking for a water-treatment solution for your home, office, or business?",
      handoff: false,
      scoreDelta: 5,
      usedModel: "rule-fallback",
      qualification: {},
    };
  }
  const faqHit = kb.toLowerCase().includes("demo") && /demo|görüşme|meeting/.test(last);
  return {
    reply: faqHit
      ? params.locale === "tr"
        ? "Size uygun bilgiyi paylaşabilmem için yetkili bir müşteri danışmanımız yönlendirme yapabilir."
        : "A customer adviser can share the information that is right for your needs."
      : params.locale === "tr"
        ? "Merhaba! Size ürünlerimiz hakkında bilgi verebilirim. Daha önce su arıtma cihazı kullandınız mı?"
        : "Hello! I can share information about our products. Have you used a water treatment device before?",
    handoff: false,
    scoreDelta: 5,
    usedModel: "rule-fallback",
    qualification: {},
  };
}

export async function getAiSpendThisMonth(tenantId: string) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const agg = await prisma.usageEvent.aggregate({
    where: { tenantId, category: "ai", occurredAt: { gte: start } },
    _sum: { totalCost: true },
  });
  return Number(agg._sum?.totalCost || 0);
}

/** Soft monthly OpenAI budget. When exceeded, generateBotReply uses rule fallback only. */
export function getAiMonthlyBudgetUsd() {
  const raw = Number(process.env.AI_MONTHLY_BUDGET_USD ?? "40");
  return Number.isFinite(raw) && raw > 0 ? raw : 40;
}

export async function isAiBudgetExceeded(tenantId: string) {
  const spent = await getAiSpendThisMonth(tenantId);
  return { exceeded: spent >= getAiMonthlyBudgetUsd(), spent, budget: getAiMonthlyBudgetUsd() };
}

export async function logAiUsage(params: {
  tenantId: string;
  leadId?: string;
  tokensIn?: number;
  tokensOut?: number;
  model: string;
}) {
  const card = await prisma.rateCard.findUnique({ where: { tenantId: params.tenantId } });
  // GPT-4o mini is priced at $0.15/$0.60 per *million* input/output tokens.
  // These defaults are expressed per 1K to match the RateCard field names.
  // Do not invent a token estimate for a rule fallback: it made non-provider
  // replies appear billable and overstated staging costs.
  const inputTokens = params.tokensIn ?? 0;
  const outputTokens = params.tokensOut ?? 0;
  // NVIDIA staging calls and local rule fallbacks are not OpenAI billable
  // usage. Only apply the OpenAI rate card to OpenAI model identifiers.
  const isOpenAiModel = /^(gpt-|o\d|chatgpt-)/i.test(params.model);
  const inCost = isOpenAiModel ? (inputTokens / 1000) * (card?.openaiPer1kIn ?? 0.00015) : 0;
  const outCost = isOpenAiModel ? (outputTokens / 1000) * (card?.openaiPer1kOut ?? 0.0006) : 0;
  const total = Number((inCost + outCost).toFixed(4));
  await prisma.usageEvent.create({
    data: {
      tenantId: params.tenantId,
      category: "ai",
      eventType: "completion",
      quantity: 1,
      unitCost: total,
      totalCost: total,
      leadId: params.leadId,
      meta: { model: params.model, tokensIn: params.tokensIn, tokensOut: params.tokensOut },
    },
  });
}
