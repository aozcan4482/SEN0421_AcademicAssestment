'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../../src/config/env');
const { parseClauses } = require('../../src/services/audit/clauseParser');
const {
  generateQuestions,
  normaliseOutput,
  validateParameters,
} = require('../../src/services/ai/questionGenerator');

const clauses = parseClauses(
  fs.readFileSync(path.join(__dirname, '../fixtures/sample-directive.txt'), 'utf8')
).map((c, i) => ({ ...c, clause_id: 100 + i }));
const regulation = { title: 'Test Directive', version: '1.0' };

const AI_OUTPUT = {
  sections: [
    {
      title: 'Jury',
      questions: [
        {
          clause_no: '3',
          text: 'Does every project have two jury members?',
          mode: 'auto',
          check_type: 'MIN_JURY_PER_PROJECT',
          parameters: { min_count: 2 },
        },
        { clause_no: '99', text: 'A question about a clause that does not exist', mode: 'manual' },
        {
          clause_no: '4',
          text: 'Is the jury allowed to run this query?',
          mode: 'auto',
          check_type: 'DROP_TABLES',
          parameters: {},
        },
        {
          clause_no: '5',
          text: 'Deadline with an out-of-range parameter?',
          mode: 'auto',
          check_type: 'SUBMISSION_DEADLINE',
          parameters: { days_after_exam: 999 },
        },
        { clause_no: '6', text: 'short' },
      ],
    },
  ],
};

function fakeFetch(body, { status = 200 } = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return { ok: status < 400, status, json: async () => body };
  };
  return { impl, calls };
}

describe('validation of AI output', () => {
  test('keeps valid questions, drops unknown clauses and downgrades unknown checks', () => {
    const out = normaliseOutput(AI_OUTPUT, clauses);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({
      clause_id: 102,
      mode: 'auto',
      check_type: 'MIN_JURY_PER_PROJECT',
      parameters: { min_count: 2 },
    });
    expect(out[1]).toMatchObject({
      clause_id: 103,
      mode: 'manual',
      check_type: null,
      parameters: {},
    });
    expect(out[2]).toMatchObject({ clause_id: 104, mode: 'manual', check_type: null });
  });

  test('checks parameters against the catalogue', () => {
    expect(validateParameters('MIN_JURY_PER_PROJECT', { min_count: 3, extra: 1 })).toEqual({
      min_count: 3,
    });
    expect(validateParameters('MIN_JURY_PER_PROJECT', {})).toBeNull();
    expect(validateParameters('MIN_JURY_PER_PROJECT', { min_count: '3' })).toBeNull();
    expect(validateParameters('ADVISOR_NOT_JURY', undefined)).toEqual({});
    expect(validateParameters('UNKNOWN', {})).toBeNull();
  });

  test('handles output that is not JSON in the expected shape', () => {
    expect(normaliseOutput(null, clauses)).toEqual([]);
    expect(normaliseOutput({ sections: 'x' }, clauses)).toEqual([]);
  });
});

describe('providers', () => {
  const saved = { ...config.ai };
  afterEach(() => Object.assign(config.ai, saved));

  test('the built-in generator finds the automatic checks of the sample directive', async () => {
    const result = await generateQuestions(regulation, clauses);
    expect(result).toMatchObject({ provider: 'mock', promptVersion: 'qs-1.0' });
    const checks = result.questions.filter((q) => q.mode === 'auto').map((q) => q.check_type);
    expect(checks).toEqual(
      expect.arrayContaining([
        'MIN_JURY_PER_PROJECT',
        'ADVISOR_NOT_JURY',
        'WEIGHTS_SUM_TO_ONE',
        'ALL_STUDENTS_SCORED',
        'SUBMISSION_DEADLINE',
        'SCORE_CHANGES_LOGGED',
      ])
    );
    const deadline = result.questions.find((q) => q.check_type === 'SUBMISSION_DEADLINE');
    expect(deadline.parameters).toEqual({ days_after_exam: 3 });
    // Purpose, scope and entry-into-force clauses produce no questions.
    expect(result.questions.map((q) => q.clause_id)).not.toEqual(
      expect.arrayContaining([100, 101, 106])
    );
  });

  test('Gemini: key in a header, JSON response requested, only clause text sent', async () => {
    Object.assign(config.ai, {
      provider: 'gemini',
      model: 'gemini-test',
      apiKey: 'test-key',
      baseUrl: 'https://ai.example.test/v1beta',
    });
    const { impl, calls } = fakeFetch({
      candidates: [
        { content: { parts: [{ text: '```json\n' + JSON.stringify(AI_OUTPUT) + '\n```' }] } },
      ],
    });
    const result = await generateQuestions(regulation, clauses, { fetchImpl: impl });
    expect(result).toMatchObject({ provider: 'gemini', model: 'gemini-test' });
    expect(result.questions).toHaveLength(3);
    expect(calls[0].url).toBe('https://ai.example.test/v1beta/models/gemini-test:generateContent');
    expect(calls[0].url).not.toContain('test-key');
    expect(calls[0].init.headers['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(calls[0].init.body);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig).not.toHaveProperty('thinkingConfig');
    expect(body.contents[0].parts[0].text).toContain('[3] Jüri oluşturulması:');
  });

  test('Gemini: optional thinking level for faster answers', async () => {
    Object.assign(config.ai, {
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'k',
      baseUrl: 'https://ai.example.test/v1beta',
      thinking: 'low',
    });
    const { impl, calls } = fakeFetch({
      candidates: [{ content: { parts: [{ text: JSON.stringify(AI_OUTPUT) }] } }],
    });
    await generateQuestions(regulation, clauses, { fetchImpl: impl });
    const body = JSON.parse(calls[0].init.body);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  test('OpenAI-compatible: bearer token and chat completions endpoint', async () => {
    Object.assign(config.ai, {
      provider: 'openai_compatible',
      model: 'llama-test',
      apiKey: 'k',
      baseUrl: 'http://localhost:11434/v1',
    });
    const { impl, calls } = fakeFetch({
      choices: [{ message: { content: JSON.stringify(AI_OUTPUT) } }],
    });
    const result = await generateQuestions(regulation, clauses, { fetchImpl: impl });
    expect(result.questions).toHaveLength(3);
    expect(calls[0].url).toBe('http://localhost:11434/v1/chat/completions');
    expect(calls[0].init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(calls[0].init.body).response_format).toEqual({ type: 'json_object' });
  });

  test('provider failures become 502 without leaking details', async () => {
    Object.assign(config.ai, {
      provider: 'openai_compatible',
      model: 'm',
      apiKey: 'secret-key',
      baseUrl: 'http://x.test/v1',
    });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { impl } = fakeFetch({}, { status: 429 });
    await expect(
      generateQuestions(regulation, clauses, { fetchImpl: impl, sleep: async () => {} })
    ).rejects.toMatchObject({
      status: 502,
      message: expect.not.stringContaining('secret-key'),
    });
    spy.mockRestore();
  });

  test('unusable output becomes 502', async () => {
    Object.assign(config.ai, {
      provider: 'openai_compatible',
      model: 'm',
      apiKey: '',
      baseUrl: 'http://x.test/v1',
    });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { impl } = fakeFetch({ choices: [{ message: { content: 'I cannot help with that.' } }] });
    await expect(generateQuestions(regulation, clauses, { fetchImpl: impl })).rejects.toMatchObject(
      { status: 502 }
    );
    // The start of the unusable reply is logged on the server for diagnosis.
    expect(spy.mock.calls[0][1]).toContain('I cannot help');
    spy.mockRestore();
  });
});

describe('retries when the service is busy', () => {
  const { withRetry } = require('../../src/services/ai/retry');
  const fail = (status) => Object.assign(new Error(`status ${status}`), { status });

  test('a temporary 503 is retried with growing waits', async () => {
    const waits = [];
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw fail(503);
        return 'ok';
      },
      { sleep: async (ms) => waits.push(ms) }
    );
    expect(result).toBe('ok');
    expect(waits).toEqual([2000, 4000]);
  });

  test('wrong key or unknown model is not retried', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw fail(404);
        },
        { sleep: async () => {} }
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(calls).toBe(1);
  });

  test('gives up after the last retry', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw fail(429);
        },
        { sleep: async () => {} }
      )
    ).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(3);
  });
});

describe('clause references written by models', () => {
  const { findClause } = require('../../src/services/ai/questionGenerator');
  const byNo = new Map([
    ['3', { clause_id: 3 }],
    ['12A', { clause_id: 12 }],
  ]);

  test.each([
    ['3'],
    ['3(1)'],
    ['3 (2)'],
    ['3.2'],
    ['Madde 3'],
    ['MADDE 3 – (1)'],
    ['Article 3'],
    [3],
  ])('%s points to clause 3', (ref) => {
    expect(findClause(byNo, ref)).toEqual({ clause_id: 3 });
  });

  test('other references are not guessed', () => {
    expect(findClause(byNo, '12A')).toEqual({ clause_id: 12 });
    expect(findClause(byNo, '33')).toBeNull();
    expect(findClause(byNo, '4(1)')).toBeNull();
    expect(findClause(byNo, 'P1')).toBeNull();
    expect(findClause(byNo, '')).toBeNull();
  });
});
