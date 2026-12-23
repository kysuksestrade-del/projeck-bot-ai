import OpenAI from 'openai';
import config from '../config/env.js';
import { logActivity } from './activityLogService.js';

let client = null;

export function isAiEnabled() {
  return Boolean(config.openai.enabled && config.openai.apiKey);
}

function getClient() {
  if (!isAiEnabled()) {
    throw new Error('OpenAI belum dikonfigurasi. Isi OPENAI_API_KEY di .env atau gunakan mode lokal.');
  }
  if (!client) {
    client = new OpenAI({
      apiKey: config.openai.apiKey,
      timeout: 120000,
      maxRetries: 2,
    });
  }
  return client;
}

/**
 * Menjalankan loop Function Calling OpenAI sampai model memberi jawaban akhir
 * atau batas iterasi tercapai. Semua eksekusi tool diserahkan ke callback executeTool.
 */
export async function runToolLoop({
  agent = 'client_support',
  systemPrompt,
  messages = [],
  tools = [],
  executeTool,
  maxIterations = config.openai.maxIterations,
  projectId = null,
  clientId = null,
  conversationId = null,
  temperature = 0.3,
}) {
  const openai = getClient();
  const loopMessages = [{ role: 'system', content: systemPrompt }, ...messages];
  let lastContent = '';
  let totalToolCalls = 0;
  const startedAt = Date.now();

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    let completion;
    try {
      completion = await openai.chat.completions.create({
        model: config.openai.model,
        messages: loopMessages,
        temperature,
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
      });
    } catch (error) {
      const message = error?.error?.message || error?.message || 'Panggilan OpenAI gagal.';
      await logActivity({
        projectId,
        clientId,
        conversationId,
        agent,
        action: 'openai_request',
        status: 'failed',
        input: { iteration, message_count: loopMessages.length },
        output: { error: message },
        summary: `OpenAI gagal: ${message}`,
        durationMs: Date.now() - startedAt,
      });
      throw new Error(`OpenAI API error: ${message}`);
    }

    const choice = completion.choices?.[0];
    const assistant = choice?.message;
    if (!assistant) throw new Error('Respons OpenAI tidak berisi pilihan jawaban.');

    lastContent = assistant.content || lastContent;

    if (!assistant.tool_calls || assistant.tool_calls.length === 0) {
      return {
        content: assistant.content || '',
        iterations: iteration,
        totalToolCalls,
        exhausted: false,
        finishReason: choice.finish_reason,
      };
    }

    loopMessages.push({
      role: 'assistant',
      content: assistant.content ?? null,
      tool_calls: assistant.tool_calls,
    });

    for (const toolCall of assistant.tool_calls) {
      totalToolCalls += 1;
      const toolName = toolCall.function?.name || '';
      let args = {};
      let result;

      try {
        const rawArgs = toolCall.function?.arguments;
        args = rawArgs ? JSON.parse(rawArgs) : {};
        if (args === null || typeof args !== 'object' || Array.isArray(args)) {
          throw new Error('Argumen tool harus berupa objek JSON.');
        }
        if (typeof executeTool !== 'function') throw new Error('Executor tool tidak tersedia.');
        result = await executeTool(toolName, args, toolCall);
      } catch (error) {
        result = { error: error?.message || 'Argumen tool tidak valid.' };
        await logActivity({
          projectId,
          clientId,
          conversationId,
          agent,
          action: 'tool_call',
          toolName,
          status: 'failed',
          input: { raw_arguments: toolCall.function?.arguments ?? null },
          output: result,
          summary: result.error.slice(0, 300),
        });
      }

      loopMessages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(result ?? {}),
      });
    }
  }

  return {
    content: lastContent || 'Batas iterasi agen tercapai sebelum pekerjaan selesai.',
    iterations: maxIterations,
    totalToolCalls,
    exhausted: true,
    finishReason: 'max_iterations',
  };
}
