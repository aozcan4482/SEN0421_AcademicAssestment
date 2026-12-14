'use strict';

const config = require('../../src/config/env');
const { suggestCapa } = require('../../src/services/ai/capaSuggester');

const items = [
  {
    ref: '7',
    clause_no: '3',
    clause_text: 'Projenin danışmanı, kendi projesinin jürisinde yer alamaz.',
    question: 'Danışmanlar jüride mi?',
    description: '1 kayıt uygun değil.',
  },
  {
    ref: '8',
    clause_no: '5',
    clause_text: 'Scores are submitted within 3 days.',
    question: 'Were scores on time?',
    description: 'Late scores.',
  },
];

describe('CAPA suggestions', () => {
  const saved = { ...config.ai };
  afterEach(() => Object.assign(config.ai, saved));

  test('the built-in generator suggests a root cause and an action in the language of the clause', async () => {
    const out = await suggestCapa(items);
    expect(out.get('7')).toMatchObject({
      suggested_by: 'mock',
      root_cause: expect.stringMatching(/Madde 3/),
    });
    expect(out.get('8').action).toMatch(/clause 5/);
  });

  test('only clause, question and finding texts are sent to an external provider', async () => {
    Object.assign(config.ai, {
      provider: 'openai_compatible',
      model: 'm',
      apiKey: '',
      baseUrl: 'http://x.test/v1',
    });
    let sent;
    const fetchImpl = async (url, init) => {
      sent = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      ref: '7',
                      root_cause: 'Jüri atama adımında kontrol yok.',
                      action: 'Atama ekranına danışman kontrolü eklenmeli.',
                    },
                  ],
                }),
              },
            },
          ],
        }),
      };
    };
    const out = await suggestCapa(items, { fetchImpl });
    expect(out.get('7')).toEqual({
      root_cause: 'Jüri atama adımında kontrol yok.',
      action: 'Atama ekranına danışman kontrolü eklenmeli.',
      suggested_by: 'openai_compatible',
    });
    // Missing items fall back to the template.
    expect(out.get('8').suggested_by).toBe('template');
    expect(sent.messages[1].content).toContain('Clause 3');
  });

  test('provider failures fall back to the template', async () => {
    Object.assign(config.ai, {
      provider: 'gemini',
      model: 'g',
      apiKey: 'k',
      baseUrl: 'http://x.test',
    });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const out = await suggestCapa(items, {
      fetchImpl: async () => ({ ok: false, status: 503 }),
      sleep: async () => {},
    });
    expect([...out.values()].every((v) => v.suggested_by === 'template')).toBe(true);
    spy.mockRestore();
  });
});
