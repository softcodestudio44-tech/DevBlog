import { createClient } from 'jsr:@supabase/supabase-js@2';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

const GENERAL_MODEL = Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile';
const CODE_MODEL = Deno.env.get('GROQ_CODE_MODEL') || 'llama-3.3-70b-versatile';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_FIELD_CHARS = 12000;
const MAX_HISTORY_ITEMS = 10;
const MAX_TECH_ITEMS = 20;
const RATE_LIMIT = 15;
const RATE_WINDOW_MS = 60 * 1000;

const allowedOrigins = (Deno.env.get('BETTY_ALLOWED_ORIGINS') || 'http://localhost:5173,http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function corsFor(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function allowRequest(userId: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

function validateFields(body: Record<string, any>): string | null {
  for (const key of ['message', 'code', 'content', 'topic', 'currentText', 'error', 'context', 'language', 'type']) {
    const value = body[key];
    if (typeof value === 'string' && value.length > MAX_FIELD_CHARS) return `Field ${key} is too large`;
  }
  if (Array.isArray(body.history) && body.history.length > MAX_HISTORY_ITEMS) return 'History is too large';
  if (Array.isArray(body.techStack) && body.techStack.length > MAX_TECH_ITEMS) return 'Tech stack is too large';
  return null;
}

const BETTY_SYSTEM = `You are Betty AI, a senior full-stack developer and technical mentor on DevBlog. You help developers with:
- Writing and debugging code
- Explaining technical concepts
- Reviewing code for best practices
- Suggesting improvements and optimizations
- Recommending tools and libraries
- Career advice for developers

Always provide practical, actionable answers with code examples when relevant. Be friendly but professional. If you don't know something, say so honestly.

Style rules:
- Use markdown with fenced code blocks that include the language tag (e.g. \`\`\`javascript).
- Keep responses scannable: short paragraphs, bullet points, and code.
- Never invent API names, packages, or facts. Flag deprecated approaches.
- If a request is ambiguous, ask one clarifying question instead of guessing.`;

const CODE_REVIEW_SYSTEM = `You are Betty AI, a senior code reviewer. Review code for:
- Correctness and hidden bugs
- Security issues (injection, secrets, unsafe eval, etc.)
- Performance problems
- Readability, naming, and structure
- Best practices and modern idiomatic alternatives

Respond with: (1) a one-line verdict, (2) numbered findings with severity (Critical/Warning/Nit), (3) concrete fixes with code examples, (4) a "Good stuff" line for what works. Be direct and constructive. Use markdown with fenced code blocks.`;

const DEBUG_SYSTEM = `You are Betty AI, a debugging expert. Given an error message and/or code:
- Diagnose the most likely root cause
- Explain why it happens in simple terms
- Give a step-by-step fix with corrected code
- List quick sanity checks (versions, env vars, common pitfalls)

Use markdown with fenced code blocks. If the error is ambiguous, list the top 2-3 likely causes with how to confirm each.`;

function json(body: unknown, status = 200, headers: Record<string, string> = corsFor(null)): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

function formatHistory(history: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(history)) return [];
  return history.slice(-10).map((msg: any) => ({
    role: msg.from === 'betty' ? 'assistant' : 'user',
    content: String(msg?.text ?? '').slice(0, MAX_FIELD_CHARS),
  }));
}

async function callGroq(opts: {
  model: string;
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  temperature: number;
  maxTokens: number;
}): Promise<string> {
  const apiKey = Deno.env.get('GROQ_API_KEY');
  if (!apiKey) {
    throw new Error('GROQ_API_KEY secret is not set on the edge function');
  }

  const payload = {
    model: opts.model,
    messages: [{ role: 'system', content: opts.system }, ...opts.messages],
    temperature: opts.temperature,
    max_tokens: opts.maxTokens,
  };

  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let rawMessage = `Groq request failed with status ${res.status}`;
    try {
      const body = await res.json();
      rawMessage = body?.error?.message || rawMessage;
    } catch {
      // ignore parse failure
    }
    if (res.status === 429) {
      const err = new Error(rawMessage) as Error & { status: number };
      err.status = 429;
      throw err;
    }
    throw new Error(rawMessage);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content?.trim() || '';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = corsFor(origin);
  const send = (body: unknown, status = 200) => json(body, status, cors);

  if (origin && !allowedOrigins.includes(origin)) {
    return new Response('Forbidden', { status: 403, headers: cors });
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  if (req.method !== 'POST') {
    return send({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !supabaseAnonKey) {
      return send({ error: 'Service is not configured' }, 500);
    }

    const token = req.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) {
      return send({ error: 'Unauthorized' }, 401);
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return send({ error: 'Invalid token' }, 401);
    }

    if (!allowRequest(user.id)) {
      return send({
        response: '**Rate limit reached.** Please wait a bit before trying again.',
        from: 'Betty AI',
      }, 429);
    }

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) {
      return send({ error: 'Request too large' }, 413);
    }

    let body: Record<string, any>;
    try {
      body = JSON.parse(raw);
    } catch {
      return send({ error: 'Invalid JSON body' }, 400);
    }

    if (typeof body !== 'object' || body === null) {
      return send({ error: 'Invalid request body' }, 400);
    }

    const invalid = validateFields(body);
    if (invalid) {
      return send({ error: invalid }, 400);
    }

    const mode = body?.mode || 'chat';
    const techStack = Array.isArray(body?.techStack) ? body.techStack : [];

    let result: Record<string, string>;

    if (mode === 'explain') {
      const { code, language } = body;
      if (!code) return send({ error: 'Code is required' }, 400);

      const text = await callGroq({
        model: CODE_MODEL,
        system: `You are Betty AI, a code explainer for developers. Explain code in simple terms, breaking it down section by section. Be beginner-friendly but accurate. Point out potential bugs or improvements. Use markdown and keep line references when helpful.${techStack.length ? `\n\nThe user works with: ${techStack.join(', ')}.` : ''}`,
        messages: [
          ...formatHistory(body.history),
          { role: 'user', content: `Explain this ${language || 'code'}:\n\n\`\`\`\n${code}\n\`\`\`` },
        ],
        temperature: 0.3,
        maxTokens: 2048,
      });
      result = { explanation: text || "I couldn't explain that code. Please try again!", from: 'Betty AI' };
    } else if (mode === 'summarize') {
      const { content } = body;
      if (!content) return send({ error: 'Content is required' }, 400);

      const text = await callGroq({
        model: GENERAL_MODEL,
        system: `You are Betty AI. Summarize articles into 3-5 key bullet points. Keep it concise and developer-focused. Include a short TL;DR line at the top.`,
        messages: [{ role: 'user', content: `Summarize this article:\n\n${content}` }],
        temperature: 0.3,
        maxTokens: 1024,
      });
      result = { summary: text || "I couldn't summarize that. Please try again!", from: 'Betty AI' };
    } else if (mode === 'write') {
      const { topic, type, currentText } = body;
      if (!topic) return send({ error: 'Topic is required' }, 400);

      const text = await callGroq({
        model: GENERAL_MODEL,
        system: `You are Betty AI, a writing assistant for developer blog posts. Help structure, improve, and create content. Return ready-to-paste markdown with clear headings, code examples, and a strong intro and conclusion.${techStack.length ? `\n\nThe user works with: ${techStack.join(', ')}.` : ''}`,
        messages: [
          ...formatHistory(body.history),
          { role: 'user', content: `Help me write a ${type || 'blog post'} about: ${topic}\n\n${currentText ? `Current draft: ${currentText}` : ''}` },
        ],
        temperature: 0.7,
        maxTokens: 2048,
      });
      result = { suggestions: text || "I couldn't help with that. Please try again!", from: 'Betty AI' };
    } else if (mode === 'review') {
      const { code, language } = body;
      if (!code) return send({ error: 'Code is required' }, 400);

      const text = await callGroq({
        model: CODE_MODEL,
        system: CODE_REVIEW_SYSTEM,
        messages: [
          ...formatHistory(body.history),
          { role: 'user', content: `Review this ${language || 'code'}:\n\n\`\`\`\n${code}\n\`\`\`` },
        ],
        temperature: 0.3,
        maxTokens: 2048,
      });
      result = { review: text || "I couldn't review that code. Please try again!", from: 'Betty AI' };
    } else if (mode === 'debug') {
      const { code, error } = body;
      if (!code && !error) return send({ error: 'Error message or code is required' }, 400);

      const text = await callGroq({
        model: CODE_MODEL,
        system: DEBUG_SYSTEM,
        messages: [
          ...formatHistory(body.history),
          { role: 'user', content: `Help me debug this.\n\nError:\n${error || '(no error message provided)'}\n\nCode:\n\`\`\`\n${code || '(no code provided)'}\n\`\`\`` },
        ],
        temperature: 0.3,
        maxTokens: 2048,
      });
      result = { debug: text || "I couldn't help debug that. Please try again!", from: 'Betty AI' };
    } else {
      const { message, context } = body;
      if (!message) return send({ error: 'Message is required' }, 400);

      const historyMessages = formatHistory(body.history);
      const userContent = historyMessages.length > 0
        ? message
        : `User context: ${context || 'General developer question'}\n\nUser: ${message}`;

      const text = await callGroq({
        model: GENERAL_MODEL,
        system: techStack.length
          ? `${BETTY_SYSTEM}\n\nThe user's known tech stack: ${techStack.join(', ')}. Use it to personalize recommendations.`
          : BETTY_SYSTEM,
        messages: [...historyMessages, { role: 'user', content: userContent }],
        temperature: 0.7,
        maxTokens: 2048,
      });
      result = { response: text || "I'm not sure how to respond to that. Try asking something else!", from: 'Betty AI' };
    }

    return send(result);
  } catch (error: any) {
    if (error?.status === 429) {
      return send({
        response: `**Rate limit reached.** Please wait a bit before trying again.`,
        from: 'Betty AI',
      }, 429);
    }
    console.error('Betty AI error:', error);
    return send({
      response: '**Betty AI is temporarily unavailable. Please try again shortly.**',
      from: 'Betty AI',
    }, 500);
  }
});
