/**
 * PersonaGenerator backed by the configured LLM (Gemini Pro model when
 * GEMINI_PERSONA_MODEL is set). The deterministic interview mapping is the base,
 * and the LLM only tidies wording and splits facts; output is validated with zod
 * and retried, and every fact keeps a source.
 */
import "server-only";
import { z } from "zod";
import { complete } from "../../llm";
import { personaSchema, personaUpdateSchema, type Persona, type PersonaUpdateProposal } from "../persona";
import { MockPersonaGenerator, buildPersonaFromAnswers, type PersonaGenerator, type PersonaInput } from "./persona-generator";

const MAX_ATTEMPTS = 3;

function stripFence(raw: string): string {
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(raw.trim());
  return m?.[1] ?? raw.trim();
}

function personaModel(): string | undefined {
  return process.env.GEMINI_PERSONA_MODEL?.trim() || undefined;
}

async function jsonCall<S extends z.ZodTypeAny>(prompt: string, schema: S): Promise<z.output<S> | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const { content } = await complete({
        messages: [
          { role: "system", content: "You structure interview answers into JSON. Output only valid JSON. Never invent facts." },
          { role: "user", content: prompt },
        ],
        json: true,
        temperature: 0.2,
        maxTokens: 1500,
        timeoutMs: 45_000,
        geminiModel: personaModel(),
      });
      const parsed = schema.safeParse(JSON.parse(stripFence(content)));
      if (parsed.success) return parsed.data as z.output<S>;
      console.warn("[family] persona JSON failed validation, retrying", parsed.error.issues.slice(0, 3));
    } catch (e) {
      console.warn("[family] persona generation attempt failed", e instanceof Error ? e.message : e);
    }
  }
  return null;
}

function buildPersonaPrompt(input: PersonaInput, base: Persona): string {
  const qa = input.answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join("\n\n");
  return `家族へのインタビューの答えから、AIキャラクターの設定をJSONで作ります。

# 決まり
- 事実（facts, sharedMemories）は、答えに書かれていることだけ。推測で足さない。
- 答えから読み取れるが明言されていないこと（例: 性格の印象）は facts に source "inferred" として入れてよい。会話では事実として扱われない。
- それ以外の facts / sharedMemories の source は必ず "family_interview"。
- 1つの事実は短い1文にする。sharedMemories は最大3個。
- displayName は「村の{calledAs}」。calledAs と callsUserAs は答えのとおり。
- speechStyle.politeness は "casual" か "polite"。catchphrases は答えに出てきた口癖だけ。
- 健康・住所・勤務先の固有名など、キャラクターに不要な個人情報は入れない。

# たたき台（このキー構成で出力。内容は答えに合わせて直す）
${JSON.stringify(base)}

# インタビュー（続柄: ${input.relation}）
${qa}`;
}

export class LlmPersonaGenerator implements PersonaGenerator {
  readonly name = "llm" as const;
  private readonly fallback = new MockPersonaGenerator();

  async generate(input: PersonaInput): Promise<Persona> {
    const base = buildPersonaFromAnswers(input);
    const out = await jsonCall(buildPersonaPrompt(input, base), personaSchema);
    if (!out) return base;
    // Names come from the family member's own answers, never from the model.
    return { ...out, calledAs: base.calledAs, callsUserAs: base.callsUserAs, displayName: base.displayName, relation: base.relation };
  }

  async proposeUpdate(persona: Persona, updateText: string): Promise<PersonaUpdateProposal> {
    const prompt = `家族から届いた近況をもとに、キャラクター設定の更新案をJSONで作ります。
- recentNews.text: 近況の要約（1〜2文）
- addFacts: 近況から分かる新しい事実（短い1文、最大3つ。書かれていないことは足さない）
- removeFactIds: 近況と矛盾して古くなった既存の事実のid
出力形式: {"recentNews":{"text":"..."},"addFacts":[{"text":"..."}],"removeFactIds":["f1"]}

# 既存の事実
${persona.facts.map((f) => `${f.id}: ${f.text}`).join("\n") || "（なし）"}

# 届いた近況
${updateText}`;
    return (await jsonCall(prompt, personaUpdateSchema)) ?? this.fallback.proposeUpdate(persona, updateText);
  }
}
